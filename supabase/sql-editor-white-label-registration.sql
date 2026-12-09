-- Existing project with White Label enabled. Run the entire file.
begin;
-- Self-registration creates only the caller's own agency. An existing grant,
-- membership or platform role cannot be replaced by submitting the form again.
create or replace function public.white_label_signup_ready()
returns boolean language sql stable set search_path='' as $$
  select true
$$;
revoke all on function public.white_label_signup_ready() from public,anon,authenticated,service_role;
grant execute on function public.white_label_signup_ready() to anon,authenticated;

create or replace function public.white_label_register()
returns void
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  account jsonb;
  registration jsonb;
  agency public.white_label_agencies;
  contact_name text;
  agency_name text;
  path text;
begin
  perform 1 from public.profiles p where p.id=actor for update;
  if not found or public.is_platform_admin()
    or exists(select 1 from public.account_cleanup_jobs j where j.kind='account' and j.owner_id=actor)
  then
    raise exception 'Agency registration unavailable for this account' using errcode='42501';
  end if;

  select to_jsonb(u) into account from auth.users u where u.id=actor;
  if public.white_label_verified_email(actor) is null and not coalesce(
    account->>'is_anonymous'='true' and nullif(btrim(account->>'email_change'),'') is not null,
    false
  ) then
    raise exception 'An email registration is required' using errcode='42501';
  end if;

  select * into agency from public.white_label_agencies a where a.owner_id=actor;
  if agency.id is not null then
    if not agency.active then
      raise exception 'Agency access is suspended' using errcode='P0423';
    end if;
    return;
  end if;
  if exists(select 1 from public.white_label_members m where m.account_id=actor) then
    raise exception 'Account already belongs to an agency' using errcode='23505';
  end if;

  registration := account->'raw_user_meta_data'->'white_label_signup';
  contact_name := btrim(account->'raw_user_meta_data'->>'name');
  agency_name := btrim(registration->>'name');
  path := registration->>'logo_path';
  if coalesce(char_length(contact_name),0) not between 2 and 100
    or coalesce(char_length(agency_name),0) not between 2 and 120 then
    raise exception 'Invalid agency registration' using errcode='22023';
  end if;
  if path is not null and (
    path !~ ('^'||actor::text||'/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.webp$')
    or not exists(select 1 from storage.objects o where o.bucket_id='agent-avatars' and o.name=path)
  ) then
    raise exception 'Invalid agency logo' using errcode='22023';
  end if;

  insert into public.white_label_agencies(owner_id,name,logo_path) values(actor,agency_name,path);
  update public.profiles set name=contact_name,profile_role='agent' where id=actor;
  insert into public.account_lifecycle_audit(actor_id,target_id,action)
    values(actor,actor,'register_white_label');
end
$$;
revoke all on function public.white_label_register() from public,anon,authenticated,service_role;
grant execute on function public.white_label_register() to authenticated;

notify pgrst,'reload schema';
commit;
select 'MBP_WHITE_LABEL_REGISTRATION_READY' as status;
