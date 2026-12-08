-- Existing project with White Label enabled. Run the entire file.
begin;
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
select 'MBP_WHITE_LABEL_INVITE_LINK_READY' as status;
