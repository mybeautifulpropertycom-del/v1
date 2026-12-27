-- Repair editing access for free photo presentations and legacy public listings.
begin;
-- Restore only baseline photo access to already-public legacy listings.
-- Orders, payments, video entitlements and promotion deadlines are untouched.
create or replace function public.property_has_live_access(listing_id uuid,agent_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.property_legacy_access where property_id=listing_id and owner_id=agent_id)
    or exists(select 1 from public.property_orders where property_id=listing_id and owner_id=agent_id
      and (free_photos_granted_at is not null or public.property_order_fulfilled(id)));
$$;
revoke all on function public.property_has_live_access(uuid,uuid) from public,anon,authenticated;
grant execute on function public.property_has_live_access(uuid,uuid) to service_role;

insert into public.property_legacy_access(property_id,owner_id)
  select p.id,p.owner_id from public.properties p
  where p.status='published'
    and not public.property_has_live_access(p.id,p.owner_id)
    and not exists(select 1 from public.account_cleanup_jobs j
      where (j.kind='account' and j.owner_id=p.owner_id)
         or (j.kind='property' and j.target_id=p.id))
  on conflict(property_id) do nothing;

-- A pending/refunded video does not revoke the free photo presentation.
-- Drafts still acquire photo access through the authenticated publication flow.
create or replace function public.require_property_payment() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status='published'
    and coalesce((select enabled from public.property_billing_settings where singleton),false)
    and not public.property_has_live_access(new.id,new.owner_id) then
    raise exception 'PHOTO_PUBLICATION_REQUIRED: Publish the free photo presentation first' using errcode='P0402';
  end if;
  return new;
end;
$$;
revoke all on function public.require_property_payment() from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
select 'MBP_PHOTO_EDITING_READY' as status;
