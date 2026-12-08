-- Existing project with platform administration enabled. Run the entire file.
begin;
create table if not exists public.white_label_agencies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  logo_path text,
  active boolean not null default true
);

create table if not exists public.white_label_members (
  account_id uuid primary key references public.profiles(id) on delete cascade,
  agency_id uuid not null references public.white_label_agencies(id) on delete cascade,
  joined_at timestamptz not null default now()
);
create index if not exists white_label_members_agency on public.white_label_members(agency_id);

create table if not exists public.white_label_invitations (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.white_label_agencies(id) on delete cascade,
  email text not null check (email=lower(email) and char_length(email)<=254),
  expires_at timestamptz not null,
  unique(agency_id,email)
);
create index if not exists white_label_invitations_email on public.white_label_invitations(email);

alter table public.white_label_agencies enable row level security;
alter table public.white_label_members enable row level security;
alter table public.white_label_invitations enable row level security;
revoke all on public.white_label_agencies,public.white_label_members,public.white_label_invitations
  from public,anon,authenticated,service_role;

create or replace function public.white_label_for_account(p_account uuid)
returns public.white_label_agencies
language sql stable security definer set search_path='' as $$
  select a.* from public.white_label_agencies a
  where a.active and (
    a.owner_id=p_account or a.id=(select m.agency_id from public.white_label_members m where m.account_id=p_account)
  ) and not exists(
    select 1 from public.account_cleanup_jobs j where j.kind='account' and j.owner_id=a.owner_id
  )
  limit 1
$$;
revoke all on function public.white_label_for_account(uuid) from public,anon,authenticated,service_role;

create or replace function public.white_label_admin_account(
  p_owner uuid,p_active boolean default null,p_name text default null
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare agency public.white_label_agencies;
begin
  if not public.is_platform_admin() then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  perform 1 from public.profiles p where p.id=p_owner for update;
  if not found or exists(select 1 from public.platform_admins p where p.user_id=p_owner)
    or exists(select 1 from public.account_cleanup_jobs j where j.kind='account' and j.owner_id=p_owner) then
    raise exception 'Account unavailable' using errcode='P0404';
  end if;

  select * into agency from public.white_label_agencies a where a.owner_id=p_owner;
  if p_active is true then
    if exists(select 1 from public.white_label_members m where m.account_id=p_owner) then
      raise exception 'Account already belongs to an agency' using errcode='23505';
    end if;
    if char_length(coalesce(btrim(p_name),agency.name,'')) not between 2 and 120 then
      raise exception 'Invalid agency name' using errcode='22023';
    end if;
    insert into public.white_label_agencies(owner_id,name)
      values(p_owner,coalesce(btrim(p_name),agency.name))
      on conflict(owner_id) do update set active=true
      returning * into agency;
    update public.profiles set profile_role='agent' where id=p_owner and profile_role is distinct from 'agent';
  elsif p_active is false then
    update public.white_label_agencies set active=false where owner_id=p_owner returning * into agency;
  end if;
  if p_active is not null and agency.id is not null then
    insert into public.account_lifecycle_audit(actor_id,target_id,action)
      values(auth.uid(),p_owner,case when p_active then 'enable_white_label' else 'pause_white_label' end);
  end if;
  return case when agency.id is null then null else jsonb_build_object(
    'id',agency.id,'name',agency.name,'active',agency.active
  ) end;
end
$$;
revoke all on function public.white_label_admin_account(uuid,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.white_label_admin_account(uuid,boolean,text) to authenticated;

create or replace function public.white_label_verified_email(p_account uuid)
returns text
language sql stable security definer set search_path='' as $$
  select lower(btrim(u.email)) from auth.users u where u.id=p_account
    and nullif(to_jsonb(u)->>'email_confirmed_at','') is not null
    and (to_jsonb(u)->>'is_anonymous') is distinct from 'true'
$$;
revoke all on function public.white_label_verified_email(uuid) from public,anon,authenticated,service_role;

create or replace function public.white_label_access()
returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); agency public.white_label_agencies; invitations jsonb:='[]';
begin
  agency:=public.white_label_for_account(actor);
  if agency.id is null and not exists(select 1 from public.white_label_agencies a where a.owner_id=actor)
    and not exists(select 1 from public.white_label_members m where m.account_id=actor)
    and not public.is_platform_admin() then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',i.id,'agency_name',a.name,'expires_at',i.expires_at
    ) order by i.expires_at),'[]') into invitations
    from public.white_label_invitations i join public.white_label_agencies a on a.id=i.agency_id
    where i.email=public.white_label_verified_email(actor) and i.expires_at>now() and a.active
      and not exists(select 1 from public.account_cleanup_jobs j where j.kind='account' and j.owner_id=a.owner_id);
  end if;
  return jsonb_build_object('agency',case when agency.id is not null then jsonb_build_object(
    'id',agency.id,'name',agency.name,'logo_path',agency.logo_path,
    'role',case when agency.owner_id=actor then 'manager' else 'agent' end
  ) end,'invitations',invitations);
end
$$;
revoke all on function public.white_label_access() from public,anon,authenticated,service_role;
grant execute on function public.white_label_access() to authenticated;

create or replace function public.white_label_team()
returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); agency public.white_label_agencies;
begin
  agency:=public.white_label_for_account(actor);
  if agency.owner_id is distinct from actor or agency.id is null then
    raise exception 'Agency management access required' using errcode='42501';
  end if;
  return jsonb_build_object(
    'members',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',p.id,'name',p.name,'email',public.white_label_verified_email(p.id)
    ) order by m.joined_at,p.id),'[]')
      from public.white_label_members m join public.profiles p on p.id=m.account_id where m.agency_id=agency.id),
    'invitations',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',i.id,'email',i.email,'expires_at',i.expires_at
    ) order by i.expires_at desc),'[]') from public.white_label_invitations i where i.agency_id=agency.id),
    'properties',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',p.id,'title',p.title,'status',p.status,'agent_name',a.name,
      'public_path',case when p.status='published' then coalesce('/'||p.address_slug,'/p/'||p.slug) end
    ) order by p.created_at desc,p.id),'[]') from public.properties p join public.profiles a on a.id=p.owner_id
      where p.owner_id=actor or p.owner_id in (
        select m.account_id from public.white_label_members m where m.agency_id=agency.id
      ))
  );
end
$$;
revoke all on function public.white_label_team() from public,anon,authenticated,service_role;
grant execute on function public.white_label_team() to authenticated;

create or replace function public.white_label_manage(
  p_action text,p_target uuid default null,p_email text default null,p_name text default null,p_logo_path text default null
) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); agency public.white_label_agencies; email_address text:=lower(btrim(p_email));
begin
  select * into agency from public.white_label_agencies a
    where a.owner_id=actor and a.active and not exists(
      select 1 from public.account_cleanup_jobs j where j.kind='account' and j.owner_id=actor
    ) for update;
  if agency.id is null then
    raise exception 'Agency management access required' using errcode='42501';
  end if;

  case p_action
    when 'invite' then
      if email_address is null or char_length(email_address)>254
        or email_address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        or email_address=public.white_label_verified_email(actor) then
        raise exception 'Invalid agent email' using errcode='22023';
      end if;
      if exists(select 1 from public.white_label_members m where m.agency_id=agency.id
        and public.white_label_verified_email(m.account_id)=email_address) then
        raise exception 'Agent already belongs to this team' using errcode='23505';
      end if;
      insert into public.white_label_invitations(agency_id,email,expires_at)
        values(agency.id,email_address,now()+interval '7 days')
        on conflict(agency_id,email) do update set expires_at=excluded.expires_at;
    when 'cancel_invitation' then
      delete from public.white_label_invitations i where i.id=p_target and i.agency_id=agency.id;
    when 'remove_member' then
      delete from public.white_label_members m where m.account_id=p_target and m.agency_id=agency.id;
    when 'brand' then
      if p_name is null or char_length(btrim(p_name)) not between 2 and 120 then
        raise exception 'Invalid agency name' using errcode='22023';
      end if;
      if p_logo_path is not null and (
        p_logo_path !~ ('^'||actor::text||'/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.webp$') or
        not exists(select 1 from storage.objects o where o.bucket_id='agent-avatars' and o.name=p_logo_path)
      ) then
        raise exception 'Invalid agency logo' using errcode='22023';
      end if;
      update public.white_label_agencies set name=btrim(p_name),logo_path=p_logo_path where id=agency.id;
    else raise exception 'Unknown agency action' using errcode='22023';
  end case;
end
$$;
revoke all on function public.white_label_manage(text,uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.white_label_manage(text,uuid,text,text,text) to authenticated;

create or replace function public.white_label_accept(p_invitation uuid)
returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); invitation public.white_label_invitations; agency public.white_label_agencies;
begin
  perform 1 from public.profiles p where p.id=actor for update;
  if not found or public.is_platform_admin()
    or public.white_label_verified_email(actor) is null
    or exists(select 1 from public.account_cleanup_jobs j where j.kind='account' and j.owner_id=actor) then
    raise exception 'Verified agent account required' using errcode='42501';
  end if;
  if exists(select 1 from public.white_label_agencies a where a.owner_id=actor)
    or exists(select 1 from public.white_label_members m where m.account_id=actor) then
    raise exception 'Account already belongs to an agency' using errcode='23505';
  end if;
  select a.* into agency from public.white_label_invitations i
    join public.white_label_agencies a on a.id=i.agency_id
    where i.id=p_invitation and i.email=public.white_label_verified_email(actor) and a.active
      and not exists(select 1 from public.account_cleanup_jobs j where j.kind='account' and j.owner_id=a.owner_id)
    for update of a;
  select * into invitation from public.white_label_invitations i
    where i.id=p_invitation and i.agency_id=agency.id
      and i.email=public.white_label_verified_email(actor) and i.expires_at>now();
  if not found then
    raise exception 'Invitation unavailable' using errcode='P0404';
  end if;
  insert into public.white_label_members(account_id,agency_id) values(actor,agency.id);
  update public.profiles set profile_role='agent' where id=actor and profile_role is distinct from 'agent';
  delete from public.white_label_invitations where id=invitation.id;
end
$$;
revoke all on function public.white_label_accept(uuid) from public,anon,authenticated,service_role;
grant execute on function public.white_label_accept(uuid) to authenticated;

create or replace function public.white_label_keep_agent_role()
returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.profile_role is distinct from 'agent' and exists(
    select 1 from public.white_label_for_account(new.id) a where a.id is not null
  ) then
    raise exception 'Agency accounts use the agent profile' using errcode='42501';
  end if;
  return new;
end
$$;
revoke all on function public.white_label_keep_agent_role() from public,anon,authenticated,service_role;
drop trigger if exists white_label_keep_agent_role on public.profiles;
create trigger white_label_keep_agent_role before update of profile_role on public.profiles
  for each row execute function public.white_label_keep_agent_role();

create or replace function public.get_public_property(property_slug text) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'property',to_jsonb(p)-array['owner_id','created_at','updated_at'],
    'profile',jsonb_build_object(
      'name',a.name,'email',a.email,'phone',a.phone,'agency',a.agency,
      'bio',a.bio,'avatar_url',a.avatar_url,'profile_role',a.profile_role
    ),
    'brand',case when agency.id is not null then jsonb_build_object('name',agency.name,'logo_path',agency.logo_path) end,
    'videoIncluded',coalesce((select o.includes_video from public.property_orders o where o.property_id=p.id),true),
    'film',(select jsonb_build_object('src',v.video_url,'poster',coalesce(v.poster_url,p.images[1]))
      from public.property_video_jobs v join public.property_orders o on o.id=v.order_id
      where v.property_id=p.id and o.includes_video and v.video_url is not null and public.property_order_fulfilled(o.id))
  ) from public.property_url_slugs u join public.properties p on p.id=u.property_id
    join public.profiles a on a.id=p.owner_id
    left join lateral public.white_label_for_account(p.owner_id) agency on true
    where u.slug=property_slug and p.status='published' limit 1;
$$;
revoke all on function public.get_public_property(text) from public;
grant execute on function public.get_public_property(text) to anon,authenticated;
notify pgrst,'reload schema';
-- A private invitation link can prefill the form. Accepting the invitation
-- still requires the matching, verified account through white_label_accept.
create or replace function public.white_label_invitation_preview(p_invitation uuid)
returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'email',i.email,
    'agency_name',a.name,
    'existing_account',exists(
      select 1 from auth.users u
      where u.email=i.email and (to_jsonb(u)->>'is_anonymous') is distinct from 'true'
    )
  )
  from public.white_label_invitations i
  join public.white_label_agencies a on a.id=i.agency_id
  where i.id=p_invitation and i.expires_at>now() and a.active
    and not exists(
      select 1 from public.account_cleanup_jobs j where j.kind='account' and j.owner_id=a.owner_id
    )
$$;
revoke all on function public.white_label_invitation_preview(uuid) from public,anon,authenticated,service_role;
grant execute on function public.white_label_invitation_preview(uuid) to anon,authenticated;
notify pgrst,'reload schema';
commit;
select 'MBP_WHITE_LABEL_READY' as status;
