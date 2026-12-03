-- Run before enabling anonymous sign-ins in Supabase Auth.
begin;
-- Supabase's anonymous session owns the drafts until the same user verifies
-- the submitted email. The verified account keeps the original UUID.
create or replace function public.sync_pending_registration_contact() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  old_user jsonb := to_jsonb(old);
  new_user jsonb := to_jsonb(new);
  requested_email text := nullif(new_user->>'email_change','');
begin
  if new_user->>'is_anonymous'='true'
    and requested_email is not null
    and requested_email is distinct from old_user->>'email_change'
  then
    update public.profiles set email=left(requested_email,254)
    where id=new.id and email in ('',coalesce(old_user->>'email_change',''));
  end if;
  return new;
end;
$$;
revoke all on function public.sync_pending_registration_contact() from public,anon,authenticated,service_role;
drop trigger if exists sync_pending_registration_contact on auth.users;
create trigger sync_pending_registration_contact after update on auth.users
for each row execute function public.sync_pending_registration_contact();

create or replace function public.require_verified_registration_for_publication() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status='published' and exists(
    select 1 from auth.users u where u.id=new.owner_id and to_jsonb(u)->>'is_anonymous'='true'
  ) then
    raise exception using errcode='P0403',message='Verify the registration before publishing';
  end if;
  return new;
end;
$$;
revoke all on function public.require_verified_registration_for_publication() from public,anon,authenticated,service_role;
drop trigger if exists require_verified_registration_for_publication on public.properties;
create trigger require_verified_registration_for_publication before insert or update of status on public.properties
for each row execute function public.require_verified_registration_for_publication();

notify pgrst,'reload schema';
commit;
select 'MBP_IMMEDIATE_SIGNUP_WORKSPACE_READY' as status;
