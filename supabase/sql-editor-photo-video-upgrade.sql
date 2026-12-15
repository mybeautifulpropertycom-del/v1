-- Existing installations after MBP_FREE_PHOTO_PUBLICATION_READY. Run the entire file.
begin;
-- Retain free photo access while a separate video entitlement awaits payment.
alter table public.property_orders drop constraint if exists property_orders_package_check;
alter table public.property_orders add constraint property_orders_package_check check (
  (includes_video and ((amount=24900 and currency='ron') or (amount=9700 and currency='usd')))
  or (not includes_video and free_photos_granted_at is null and amount=14900 and currency='ron')
  or (not includes_video and free_photos_granted_at is not null and amount=0 and currency='ron'
    and status='pending' and checkout_session_id is null and payment_intent_id is null and paid_at is null)
);

create or replace function public.property_order_fulfilled(purchase_id uuid) returns boolean
language sql volatile security definer set search_path='' as $$
  select exists(select 1 from public.property_orders o where o.id=purchase_id and
    (o.status='paid' or (o.free_photos_granted_at is not null and not o.includes_video) or exists(
      select 1 from public.property_admin_grants g
      where g.order_id=o.id and g.property_id=o.property_id and g.owner_id=o.owner_id)));
$$;

create or replace function public.property_has_live_access(listing_id uuid,agent_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.property_legacy_access where property_id=listing_id and owner_id=agent_id)
    or exists(select 1 from public.property_orders where property_id=listing_id and owner_id=agent_id
      and (free_photos_granted_at is not null or public.property_order_fulfilled(id)));
$$;

create or replace function public.property_has_video_access(listing_id uuid,agent_id uuid) returns boolean
language sql volatile security definer set search_path='' as $$
  select exists(select 1 from public.property_orders where property_id=listing_id and owner_id=agent_id
    and includes_video and public.property_order_fulfilled(id));
$$;
revoke all on function public.property_has_video_access(uuid,uuid) from public,anon,authenticated;
grant execute on function public.property_has_video_access(uuid,uuid) to service_role;

create or replace function public.prepare_property_video_upgrade(listing_id uuid,agent_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare purchase public.property_orders;
begin
  perform 1 from public.properties where id=listing_id and owner_id=agent_id for update;
  if not found then raise exception 'Property not available' using errcode='P0404'; end if;
  select * into purchase from public.property_orders where property_id=listing_id and owner_id=agent_id for update;
  if not found or purchase.includes_video then return; end if;
  if purchase.free_photos_granted_at is null or purchase.amount<>0 or purchase.status<>'pending'
    or purchase.checkout_session_id is not null or purchase.payment_intent_id is not null
    or exists(select 1 from public.property_admin_grants where order_id=purchase.id)
    or exists(select 1 from public.property_video_jobs where order_id=purchase.id) then
    raise exception 'Review the existing publication package before adding video' using errcode='P0409';
  end if;
  update public.property_orders set includes_video=true,amount=24900,currency='ron',video_status='pending',
    attempt=attempt+1,expires_at=now()+interval '1 hour' where id=purchase.id;
end;
$$;
revoke all on function public.prepare_property_video_upgrade(uuid,uuid) from public,anon,authenticated;
grant execute on function public.prepare_property_video_upgrade(uuid,uuid) to service_role;

-- Refunds cancel video work while retaining any pre-existing free photo access.
create or replace function public.apply_property_payment(order_id uuid,intent_id text,new_status text,event_created bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare purchase public.property_orders;
begin
  select * into purchase from public.property_orders where id=order_id;
  if not found then raise exception 'Order not found'; end if;
  -- Use the same property -> order lock order as a publication update.
  if purchase.property_id is not null then perform 1 from public.properties where id=purchase.property_id for update; end if;
  select * into purchase from public.property_orders where id=order_id for update;
  if new_status not in ('paid','refunded','disputed') or intent_id !~ '^pi_' then raise exception 'Invalid payment'; end if;
  if purchase.payment_intent_id is not null and purchase.payment_intent_id<>intent_id then raise exception 'Payment identity mismatch'; end if;
  if (event_created<purchase.last_event_created and new_status<>'refunded') or purchase.status='refunded' then return purchase.status; end if;
  if event_created=purchase.last_event_created and purchase.status='disputed' and new_status='paid' then return purchase.status; end if;
  update public.property_orders set status=new_status,payment_intent_id=intent_id,
    paid_at=case when new_status='paid' then coalesce(paid_at,now()) else paid_at end,
    last_event_created=greatest(event_created,last_event_created),
    video_status=case when new_status<>'paid' and not exists(select 1 from public.property_admin_grants g where g.order_id=purchase.id) then 'cancelled' when video_status='delivered' then 'delivered' else 'pending' end
    where id=order_id;
  if new_status<>'paid' and purchase.property_id is not null and not public.property_has_live_access(purchase.property_id,purchase.owner_id) then
    update public.properties set status='draft' where id=purchase.property_id and owner_id=purchase.owner_id;
  end if;
  return new_status;
end;
$$;
notify pgrst, 'reload schema';
commit;
select 'MBP_PHOTO_VIDEO_UPGRADE_READY' as status;
