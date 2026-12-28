-- Existing project with White Label and managed account administration enabled.
-- Run this entire file in a new Supabase SQL Editor query.
begin;
-- The administrator remains the signed-in actor; no user session is replaced.
create or replace function public.admin_white_label_workspace(
  p_owner uuid,p_method text,p_params jsonb default '{}'
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  agency public.white_label_agencies;
  target uuid;
  action text;
  email_address text;
  agency_name text;
  logo text;
begin
  perform public.lock_managed_account(actor,p_owner);
  if jsonb_typeof(p_params) is distinct from 'object' then
    raise exception using errcode='22023',message='Invalid agency parameters';
  end if;

  if p_method='white_label_access' then
    agency:=public.white_label_for_account(p_owner);
    return jsonb_build_object('agency',case when agency.id is not null then jsonb_build_object(
      'id',agency.id,'name',agency.name,'logo_path',agency.logo_path,
      'public_slug',to_jsonb(agency)->>'public_slug',
      'role',case when agency.owner_id=p_owner then 'manager' else 'agent' end
    ) end,'invitations','[]'::jsonb);
  end if;

  select * into agency from public.white_label_agencies
    where owner_id=p_owner and active for update;
  if agency.id is null then
    raise exception using errcode='42501',message='Active agency owner required';
  end if;
  if p_method='white_label_team' then
    return jsonb_build_object(
      'members',(select coalesce(jsonb_agg(jsonb_build_object(
        'id',p.id,'name',p.name,'email',public.white_label_verified_email(p.id)
      ) order by m.joined_at,p.id),'[]')
        from public.white_label_members m join public.profiles p on p.id=m.account_id
        where m.agency_id=agency.id),
      'invitations',(select coalesce(jsonb_agg(jsonb_build_object(
        'id',i.id,'email',i.email,'expires_at',i.expires_at
      ) order by i.expires_at desc),'[]') from public.white_label_invitations i where i.agency_id=agency.id),
      'properties',(select coalesce(jsonb_agg(jsonb_build_object(
        'id',p.id,'title',p.title,'status',p.status,'agent_name',a.name,
        'public_path',case when p.status='published' then coalesce('/'||p.address_slug,'/p/'||p.slug) end
      ) order by p.created_at desc,p.id),'[]') from public.properties p join public.profiles a on a.id=p.owner_id
        where p.owner_id=p_owner or p.owner_id in (
          select m.account_id from public.white_label_members m where m.agency_id=agency.id
        ))
    );
  end if;
  if p_method is distinct from 'white_label_manage' then
    raise exception using errcode='22023',message='Invalid agency method';
  end if;
  action:=p_params->>'p_action';
  target:=(p_params->>'p_target')::uuid;
  case action
    when 'invite' then
      email_address:=lower(btrim(p_params->>'p_email'));
      if email_address is null or char_length(email_address)>254
        or email_address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        or email_address=public.white_label_verified_email(p_owner) then
        raise exception using errcode='22023',message='Invalid agent email';
      end if;
      if exists(select 1 from public.white_label_members m where m.agency_id=agency.id
        and public.white_label_verified_email(m.account_id)=email_address) then
        raise exception using errcode='23505',message='Agent already belongs to this team';
      end if;
      insert into public.white_label_invitations(agency_id,email,expires_at)
        values(agency.id,email_address,now()+interval '7 days')
        on conflict(agency_id,email) do update set expires_at=excluded.expires_at;
    when 'cancel_invitation' then
      delete from public.white_label_invitations i where i.id=target and i.agency_id=agency.id;
      if not found then
        raise exception using errcode='P0404',message='Invitation unavailable';
      end if;
    when 'remove_member' then
      delete from public.white_label_members m where m.account_id=target and m.agency_id=agency.id;
      if not found then
        raise exception using errcode='P0404',message='Agency member unavailable';
      end if;
    when 'brand' then
      agency_name:=btrim(p_params->>'p_name');
      logo:=p_params->>'p_logo_path';
      if agency_name is null or char_length(agency_name) not between 2 and 120 then
        raise exception using errcode='22023',message='Invalid agency name';
      end if;
      if logo is not null and (
        logo !~ ('^'||p_owner::text||'/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.webp$') or
        not exists(select 1 from storage.objects o where o.bucket_id='agent-avatars' and o.name=logo)
      ) then
        raise exception using errcode='22023',message='Invalid agency logo';
      end if;
      update public.white_label_agencies set name=agency_name,logo_path=logo where id=agency.id;
    else raise exception using errcode='22023',message='Invalid agency action';
  end case;
  insert into public.account_lifecycle_audit(actor_id,target_id,action)
    values(actor,p_owner,'admin_white_label_'||action);
  return 'null'::jsonb;
end;
$$;
revoke all on function public.admin_white_label_workspace(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.admin_white_label_workspace(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
select 'MBP_ADMIN_WHITE_LABEL_WORKSPACE_READY' as status;
