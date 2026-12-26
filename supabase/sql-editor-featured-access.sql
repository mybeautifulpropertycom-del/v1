-- Existing featured listings installation. Does not change properties, payments or promotions.
begin;
-- Match the existing publication/workspace registration rule: submitted email
-- registration is usable while its confirmation is pending. A bare anonymous
-- draft session still cannot promote. Ownership/agency/admin checks stay intact.
create or replace function public.featured_actor_allowed(actor uuid,listing uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.properties p where p.id=listing and (
    p.owner_id=actor or exists(select 1 from public.platform_admins a where a.user_id=actor)
    or exists(select 1 from public.white_label_agencies a join public.white_label_members m on m.agency_id=a.id
      where a.owner_id=actor and a.active and m.account_id=p.owner_id)
  ) and not exists(select 1 from public.account_cleanup_jobs j where j.kind='account' and j.owner_id in (p.owner_id,actor)))
  and exists(select 1 from auth.users u where u.id=actor and (
    (to_jsonb(u)->>'is_anonymous') is distinct from 'true'
    or nullif(btrim(to_jsonb(u)->>'email_change'),'') is not null
  ));
$$;
revoke all on function public.featured_actor_allowed(uuid,uuid) from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
select 'MBP_FEATURED_ACCESS_READY' as status;
