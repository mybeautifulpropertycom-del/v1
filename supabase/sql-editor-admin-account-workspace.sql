-- Existing project with MBP_ADMIN_PROPERTY_WORKSPACE_READY. Run the entire file.
begin;
-- Account-scoped contact and inbox changes keep the administrator as the actor.
grant select on public.inquiries to service_role;

create or replace function public.lock_managed_account(p_actor uuid,p_owner uuid)
returns public.profiles language plpgsql security definer set search_path='' as $$
declare target public.profiles;
begin
  perform 1 from public.platform_admins where user_id=p_actor for share;
  if not found then
    raise exception using errcode='42501',message='Administrator access required';
  end if;
  select * into target from public.profiles where id=p_owner and id<>p_actor for update;
  if not found or exists(
    select 1 from public.account_cleanup_jobs where kind='account' and owner_id=p_owner
  ) then
    raise exception using errcode='P0404',message='Managed account unavailable';
  end if;
  return target;
end;
$$;
revoke all on function public.lock_managed_account(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.admin_save_managed_profile(
  p_actor uuid,p_owner uuid,p_fields jsonb,p_expected jsonb
) returns public.profiles language plpgsql security definer set search_path='' as $$
declare previous public.profiles; incoming public.profiles; saved public.profiles;
begin
  previous:=public.lock_managed_account(p_actor,p_owner);
  if p_expected is null or not to_jsonb(previous) @> p_expected then
    raise exception using errcode='P0409',message='Profile changed';
  end if;
  incoming:=jsonb_populate_record(previous,p_fields);
  update public.profiles set
    name=incoming.name,email=incoming.email,phone=incoming.phone,
    agency=case when incoming.profile_role='owner' then '' else incoming.agency end,
    profile_role=incoming.profile_role,bio=incoming.bio,avatar_url=incoming.avatar_url
  where id=p_owner returning * into saved;
  insert into public.account_lifecycle_audit(actor_id,target_id,action)
  values(p_actor,p_owner,'edit_managed_profile');
  return saved;
end;
$$;
revoke all on function public.admin_save_managed_profile(uuid,uuid,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.admin_save_managed_profile(uuid,uuid,jsonb,jsonb) to service_role;

create or replace function public.admin_change_managed_inquiry(
  p_actor uuid,p_owner uuid,p_inquiry uuid,p_action text,
  p_stage text default null,p_day date default null,p_time time default null
) returns public.inquiries language plpgsql security definer set search_path='' as $$
declare target public.profiles; lead public.inquiries;
begin
  target:=public.lock_managed_account(p_actor,p_owner);
  select * into lead from public.inquiries where id=p_inquiry and owner_id=p_owner for update;
  if not found then
    raise exception using errcode='P0404',message='Inquiry not available for this account';
  end if;
  if p_action='read' then
    if lead.read_at is not null then return lead; end if;
    update public.inquiries set read_at=now() where id=lead.id returning * into lead;
  elsif p_action='delete' then
    delete from public.inquiries where id=lead.id returning * into lead;
  elsif p_action in ('move','schedule','remove_crm') then
    if target.profile_role is distinct from 'agent' then
      raise exception using errcode='42501',message='Agent profile required for CRM';
    end if;
    if p_action='move' then
      if coalesce(p_stage,'') not in ('new','scheduled','followup','closed','lost')
        or (p_stage='scheduled' and lead.viewing_scheduled_on is null)
        or lead.crm_removed_at is not null then
        raise exception using errcode='22023',message='Invalid stage';
      end if;
      update public.inquiries set crm_stage=p_stage where id=lead.id returning * into lead;
    elsif p_action='schedule' then
      if p_day is null or p_time is null or not isfinite(p_day)
        or p_day<timezone('Europe/Bucharest',now())::date or p_time>=time '24:00'
        or lead.crm_removed_at is not null then
        raise exception using errcode='22023',message='Invalid appointment';
      end if;
      update public.inquiries set crm_stage='scheduled',viewing_scheduled_on=p_day,viewing_scheduled_time=p_time
      where id=lead.id returning * into lead;
    else
      if lead.crm_stage<>'lost' then
        raise exception using errcode='22023',message='Only lost inquiries may be removed from CRM';
      end if;
      if lead.crm_removed_at is not null then return lead; end if;
      update public.inquiries set crm_removed_at=now() where id=lead.id returning * into lead;
    end if;
  else
    raise exception using errcode='22023',message='Invalid inquiry action';
  end if;
  insert into public.account_lifecycle_audit(actor_id,target_id,action)
  values(p_actor,lead.id,'managed_inquiry_'||p_action);
  return lead;
end;
$$;
revoke all on function public.admin_change_managed_inquiry(uuid,uuid,uuid,text,text,date,time) from public,anon,authenticated,service_role;
grant execute on function public.admin_change_managed_inquiry(uuid,uuid,uuid,text,text,date,time) to service_role;

create or replace function public.admin_can_upload_managed_avatar(p_name text) returns boolean
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
  if not public.is_platform_admin() or p_name !~
    '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}[.]webp$'
  then return false; end if;
  target:=split_part(p_name,'/',1)::uuid;
  perform 1 from public.profiles where id=target for key share;
  return found and not exists(
    select 1 from public.account_cleanup_jobs where kind='account' and owner_id=target
  );
end;
$$;
revoke all on function public.admin_can_upload_managed_avatar(text) from public,anon,service_role;
grant execute on function public.admin_can_upload_managed_avatar(text) to authenticated;
drop policy if exists "Administrators upload managed account portraits" on storage.objects;
create policy "Administrators upload managed account portraits" on storage.objects
  for insert to authenticated with check(
    bucket_id='agent-avatars' and public.admin_can_upload_managed_avatar(name)
  );

notify pgrst,'reload schema';
commit;
select 'MBP_ADMIN_ACCOUNT_WORKSPACE_READY' as status;
