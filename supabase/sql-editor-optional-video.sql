-- Existing free-photo publication and video upgrade installation. Historical payments are preserved.
begin;
-- New video purchases are 175 RON. Historical receipts keep their exact amount.
alter table public.property_orders drop constraint if exists property_orders_package_check;
alter table public.property_orders add constraint property_orders_package_check check (
  (includes_video and ((amount in (17500,24900) and currency='ron') or (amount=9700 and currency='usd')))
  or (not includes_video and free_photos_granted_at is null and amount=14900 and currency='ron')
  or (not includes_video and free_photos_granted_at is not null and amount=0 and currency='ron'
    and status='pending' and checkout_session_id is null and payment_intent_id is null and paid_at is null)
);
alter table public.stripe_test_orders drop constraint if exists stripe_test_orders_package_check;
alter table public.stripe_test_orders add constraint stripe_test_orders_package_check check (
  (includes_video and ((amount in (17500,24900) and currency='ron') or (amount=9700 and currency='usd')))
  or (not includes_video and amount=14900 and currency='ron')
);
alter table public.property_orders alter column amount set default 17500;
alter table public.stripe_test_orders alter column amount set default 17500;
create or replace function public.reserve_property_order(listing_id uuid,agent_id uuid,include_video boolean)
returns public.property_orders language plpgsql security definer set search_path='' as $$
declare result public.property_orders;
begin
  if include_video is null then raise exception 'Alege o variantă de publicare'; end if;
  perform 1 from public.properties where id=listing_id and owner_id=agent_id for update;
  if not found then raise exception 'Property not available'; end if;
  perform pg_advisory_xact_lock(hashtextextended('stripe-live:'||listing_id::text,0));
  insert into public.property_orders(property_id,owner_id,includes_video,amount,currency)
    values(listing_id,agent_id,include_video,case when include_video then 17500 else 14900 end,'ron')
    on conflict(property_id) do nothing;
  select * into result from public.property_orders where property_id=listing_id for update;
  if result.status='pending' and result.checkout_session_id is null and result.payment_intent_id is null
    and not public.property_order_fulfilled(result.id) and not exists(select 1 from public.property_video_jobs where order_id=result.id)
    and result.includes_video is distinct from include_video then
    update public.property_orders set includes_video=include_video,amount=case when include_video then 17500 else 14900 end,
      currency='ron',attempt=attempt+1,expires_at=now()+interval '1 hour' where id=result.id returning * into result;
  elsif result.status='pending' and result.expires_at<now() then
    update public.property_orders set attempt=attempt+1,expires_at=now()+interval '1 hour'
      where id=result.id returning * into result;
  end if;
  return result;
end;
$$;

create or replace function public.reserve_stripe_test_order(listing_id uuid,agent_id uuid,include_video boolean)
returns public.stripe_test_orders language plpgsql security definer set search_path='' as $$
declare result public.stripe_test_orders;
begin
  if include_video is null then raise exception 'Alege o variantă de publicare'; end if;
  perform 1 from public.properties where id=listing_id and owner_id=agent_id for update;
  if not found then raise exception 'Property not available'; end if;
  perform pg_advisory_xact_lock(hashtextextended('stripe-test:'||listing_id::text,0));
  insert into public.stripe_test_orders(property_id,owner_id,includes_video,amount,currency)
    values(listing_id,agent_id,include_video,case when include_video then 17500 else 14900 end,'ron')
    on conflict(property_id) do nothing;
  select * into result from public.stripe_test_orders where property_id=listing_id for update;
  if result.status='pending' and result.checkout_session_id is null and result.stripe_session_id is null
    and result.includes_video is distinct from include_video then
    update public.stripe_test_orders set includes_video=include_video,amount=case when include_video then 17500 else 14900 end,
      currency='ron',attempt=attempt+1,expires_at=now()+interval '1 hour' where id=result.id returning * into result;
  elsif result.status='pending' and result.expires_at<now() then
    update public.stripe_test_orders set attempt=attempt+1,expires_at=now()+interval '1 hour'
      where id=result.id returning * into result;
  end if;
  return result;
end;
$$;

create or replace function public.change_publication_package(listing_id uuid,agent_id uuid,include_video boolean,
  expected_attempt integer,expected_session text,test_mode boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare purchase public.property_orders; sandbox public.stripe_test_orders;
begin
  if include_video is null or test_mode is null or expected_attempt is null then raise exception 'Invalid package'; end if;
  perform 1 from public.properties where id=listing_id and owner_id=agent_id for update;
  if not found then raise exception 'Property not available'; end if;
  if test_mode then
    select * into sandbox from public.stripe_test_orders where property_id=listing_id and owner_id=agent_id for update;
    if not found or sandbox.status<>'pending' or sandbox.stripe_session_id is not null
      or sandbox.attempt<>expected_attempt or sandbox.checkout_session_id is distinct from expected_session then
      raise exception 'Sesiunea de plată s-a schimbat.' using errcode='P0409';
    end if;
    update public.stripe_test_orders set includes_video=include_video,amount=case when include_video then 17500 else 14900 end,
      currency='ron',attempt=attempt+1,checkout_session_id=null,expires_at=now()+interval '1 hour'
      where id=sandbox.id returning * into sandbox;
    return to_jsonb(sandbox);
  end if;
  select * into purchase from public.property_orders where property_id=listing_id and owner_id=agent_id for update;
  if not found or purchase.status<>'pending' or purchase.payment_intent_id is not null
    or public.property_order_fulfilled(purchase.id) or purchase.attempt<>expected_attempt
    or purchase.checkout_session_id is distinct from expected_session then
    raise exception 'Sesiunea de plată s-a schimbat.' using errcode='P0409';
  end if;
  update public.property_orders set includes_video=include_video,amount=case when include_video then 17500 else 14900 end,
    currency='ron',attempt=attempt+1,checkout_session_id=null,expires_at=now()+interval '1 hour'
    where id=purchase.id returning * into purchase;
  return to_jsonb(purchase);
end;
$$;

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
  update public.property_orders set includes_video=true,amount=17500,currency='ron',video_status='pending',
    attempt=attempt+1,expires_at=now()+interval '1 hour' where id=purchase.id;
end;
$$;

create or replace function public.admin_publish_property(listing_id uuid,actor_id uuid,grant_reason text,
  expected_session text,expected_attempt integer,include_video boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare listing public.properties; purchase public.property_orders; done boolean; is_free boolean;
begin
  perform 1 from public.platform_admins where user_id=actor_id for share;
  if not found then raise exception 'Administrator access required' using errcode='42501'; end if;
  if grant_reason is null or length(btrim(grant_reason))<1 or length(grant_reason)>500 then raise exception 'Add a reason for this publication'; end if;
  select * into listing from public.properties where id=listing_id for update;
  if not found then raise exception 'Property not available'; end if;
  if include_video is null then raise exception 'Alege o variantă de publicare'; end if;
  insert into public.property_orders(property_id,owner_id,includes_video,amount,currency)
    values(listing.id,listing.owner_id,include_video,case when include_video then 17500 else 14900 end,'ron') on conflict(property_id) do nothing;
  select * into purchase from public.property_orders where property_id=listing.id for update;
  -- The server expires an existing open Stripe session before this transaction.
  -- Fence in-flight session creation by rotating the attempt under the same lock.
  if purchase.checkout_session_id is distinct from expected_session or
    (expected_attempt is not null and purchase.attempt<>expected_attempt) then
    raise exception 'Checkout changed. Refresh this property and try again' using errcode='P0409';
  end if;
  if purchase.includes_video is distinct from include_video then
    if public.property_order_fulfilled(purchase.id) then
      raise exception 'Pachetul confirmat nu poate fi schimbat din publicare.' using errcode='P0409';
    end if;
    update public.property_orders set includes_video=include_video,amount=case when include_video then 17500 else 14900 end,currency='ron'
      where id=purchase.id returning * into purchase;
  end if;
  is_free:=purchase.status<>'paid';
  if is_free then
    insert into public.property_admin_grants(order_id,property_id,owner_id,granted_by,reason)
      values(purchase.id,listing.id,listing.owner_id,actor_id,btrim(grant_reason)) on conflict(order_id) do nothing;
  end if;
  update public.property_orders set attempt=attempt+1,publication_requested_at=now(),publication_completed_at=null,
    publication_error=null,video_status=case when video_status='delivered' then 'delivered' else 'pending' end
    where id=purchase.id;
  done:=public.finish_property_publication(purchase.id);
  if not done then raise exception 'Complete the property and agent contact details before publishing'; end if;
  insert into public.platform_admin_audit(actor_id,property_id,action,details)
    values(actor_id,listing.id,'publish',jsonb_build_object('complimentary',is_free,'reason',btrim(grant_reason),'title',listing.title,'includes_video',purchase.includes_video));
  select * into listing from public.properties where id=listing_id;
  return jsonb_build_object('published',true,'videoIncluded',purchase.includes_video,'complimentary',is_free,'paid',purchase.status='paid','publicPath',coalesce('/'||listing.address_slug,'/p/'||listing.slug));
end;
$$;
create or replace function public.request_property_publication(listing_id uuid,agent_id uuid,include_video boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare purchase public.property_orders; done boolean;
begin
  perform 1 from public.properties where id=listing_id and owner_id=agent_id for update;
  if not found then raise exception 'Property not available'; end if;
  if not include_video and exists(select 1 from public.property_legacy_access where property_id=listing_id and owner_id=agent_id) then
    update public.properties set status='published' where id=listing_id;
    return jsonb_build_object('published',true,'legacy',true,'videoIncluded',include_video);
  end if;
  purchase:=public.reserve_property_order(listing_id,agent_id,include_video);
  if purchase.status in ('refunded','disputed') and not public.property_order_fulfilled(purchase.id) then
    raise exception 'Contact support about this payment before publishing';
  end if;
  update public.property_orders set publication_requested_at=now(),publication_completed_at=null,publication_error=null
    where id=purchase.id returning * into purchase;
  if public.property_order_fulfilled(purchase.id) then
    done:=public.finish_property_publication(purchase.id);
    select * into purchase from public.property_orders where id=purchase.id;
    return jsonb_build_object('published',done,'videoIncluded',purchase.includes_video,'paid',purchase.status='paid',
      'complimentary',purchase.status<>'paid','publicationError',purchase.publication_error);
  end if;
  return jsonb_build_object('published',false,'order',to_jsonb(purchase));
end;
$$;
notify pgrst,'reload schema';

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
select 'MBP_OPTIONAL_VIDEO_READY' as status;
