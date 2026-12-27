-- Existing installation with property discovery, payments and White Label enabled.
-- Run the entire file in one query. No historical payments are modified.
begin;
-- Internal, capacity-limited platform advertising. White Label RPCs stay unchanged.
create table if not exists public.featured_orders (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties(id) on delete set null,
  owner_id uuid references public.profiles(id) on delete set null,
  payer_id uuid references public.profiles(id) on delete set null,
  source text not null check(source in ('paid','admin')),
  livemode boolean not null,
  amount integer not null,
  currency text not null default 'ron' check(currency='ron'),
  state text not null default 'pending' check(state in ('pending','active','ended','cancelled','stopped','refunded','disputed','unfulfilled')),
  segment_key text not null,
  segment jsonb not null,
  property_snapshot jsonb not null,
  payment_intent_id text unique,
  reserved_until timestamptz not null default now()+interval '10 minutes',
  creation_until timestamptz not null default now()+interval '2 minutes',
  created_at timestamptz not null default now(),
  starts_at timestamptz,
  ends_at timestamptz,
  last_event_created bigint not null default 0,
  refunded_amount integer not null default 0 check(refunded_amount between 0 and 9500),
  check ((source='paid' and amount=9500) or (source='admin' and amount=0)),
  check (ends_at is null or (starts_at is not null and ends_at=starts_at+interval '24 hours'))
);
alter table public.featured_orders enable row level security;
revoke all on public.featured_orders from public,anon,authenticated,service_role;
grant select on public.featured_orders to service_role;
create unique index if not exists featured_property_open on public.featured_orders(property_id,livemode)
  where state in ('pending','active','disputed');
create index if not exists featured_segment_inventory on public.featured_orders(segment_key,livemode,state,ends_at);

create or replace function public.featured_budget_bounds(offer text) returns numeric[]
language sql immutable set search_path='' as $$
  select case when offer='sale' then array[0,50000,100000,200000,500000,1000000]::numeric[]
    when offer='rent' then array[0,300,500,800,1000,1500,2000,3000]::numeric[] end;
$$;

create or replace function public.featured_segment_data(p public.properties) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare city text; city_key text; kind text; bounds numeric[]; lower_price numeric; upper_price numeric;
begin
  if p.price<=0 then return null; end if;
  city:=coalesce(nullif(btrim(p.city),''),public.discovery_legacy_city(p.location));
  if city is null then return null; end if;
  city_key:=public.address_slug_base(city);
  if city_key in ('bucuresti','bucharest') then city_key:='bucuresti'; city:='București'; end if;
  kind:=case p.type when 'Condo' then 'apartamente' when 'House' then 'case' when 'Town House' then 'case'
    when 'Studio' then 'garsoniere' when 'Penthouse' then 'penthouse-uri' when 'Land' then 'terenuri' end;
  if kind is null then return null; end if;
  bounds:=public.featured_budget_bounds(p.transaction);
  select max(n) into lower_price from unnest(bounds) n where n<=p.price;
  select min(n) into upper_price from unnest(bounds) n where n>p.price;
  return jsonb_build_object('key',city_key||'|'||p.transaction||'|'||kind||'|'||p.currency||'|'||lower_price::text,
    'city',city,'city_slug',city_key,'kind',kind,'offer',p.transaction,'currency',p.currency,'min',lower_price,'max',upper_price);
end $$;

create or replace function public.featured_actor_allowed(actor uuid,listing uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.properties p where p.id=listing and (
    p.owner_id=actor or exists(select 1 from public.platform_admins a where a.user_id=actor)
    or exists(select 1 from public.white_label_agencies a join public.white_label_members m on m.agency_id=a.id
      where a.owner_id=actor and a.active and m.account_id=p.owner_id)
  ) and not exists(select 1 from public.account_cleanup_jobs j where j.kind='account' and j.owner_id in (p.owner_id,actor)))
  and exists(select 1 from auth.users u where u.id=actor and (to_jsonb(u)->>'is_anonymous') is distinct from 'true');
$$;

create or replace function public.featured_lock_listing(listing uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.properties where id=listing for update;
  -- Tiny database-only critical sections share one ordering. No Stripe request
  -- is ever made while this lock is held.
  perform pg_advisory_xact_lock(hashtextextended('up-featured-inventory',0));
end $$;

create or replace function public.featured_quote(actor uuid,listing uuid,is_live boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare p public.properties; s jsonb; occupied integer; next_at timestamptz; active jsonb; pending jsonb;
begin
  if not public.featured_actor_allowed(actor,listing) then raise exception 'Property unavailable' using errcode='42501'; end if;
  select * into p from public.properties where id=listing;
  s:=public.featured_segment_data(p);
  select count(*),min(case when o.state='pending' and o.payment_intent_id is null and o.creation_until>now() then o.creation_until
    when o.state='pending' and o.reserved_until>now() then o.reserved_until
    when o.state in ('active','disputed') then o.ends_at end) into occupied,next_at
    from public.featured_orders o where o.segment_key=s->>'key' and o.livemode=is_live
      and (o.state='pending' or (o.state in ('active','disputed') and o.ends_at>now()));
  select jsonb_build_object('id',o.id,'endsAt',o.ends_at,'source',o.source) into active
    from public.featured_orders o where o.property_id=listing and o.livemode=is_live and o.state='active' and o.ends_at>now();
  select jsonb_build_object('id',o.id,'reservedUntil',case when o.payment_intent_id is null then o.creation_until else o.reserved_until end) into pending
    from public.featured_orders o where o.property_id=listing and o.livemode=is_live and o.state='pending' and o.payer_id=actor;
  return jsonb_build_object('serverNow',now(),'property',jsonb_build_object('id',p.id,'title',p.title,'location',p.location,
    'price',p.price,'currency',p.currency,'transaction',p.transaction,'type',p.type,'images',p.images,'status',p.status),
    'segment',s,'occupied',occupied,'nextAvailableAt',next_at,'active',active,'pending',pending,
    'isAdmin',exists(select 1 from public.platform_admins a where a.user_id=actor));
end $$;

create or replace function public.reserve_featured_order(actor uuid,listing uuid,is_live boolean) returns public.featured_orders
language plpgsql security definer set search_path='' as $$
declare p public.properties; s jsonb; result public.featured_orders;
begin
  perform public.featured_lock_listing(listing);
  if not public.featured_actor_allowed(actor,listing) then raise exception 'Property unavailable' using errcode='42501'; end if;
  select * into p from public.properties where id=listing;
  s:=public.featured_segment_data(p);
  if p.status<>'published' or s is null then raise exception 'A published property, locality and price are required' using errcode='22023'; end if;
  update public.featured_orders set state='ended' where property_id=listing and state in ('active','disputed') and ends_at<=now();
  update public.featured_orders set state='cancelled' where property_id=listing and state='pending' and payment_intent_id is null and creation_until<=now();
  select * into result from public.featured_orders where property_id=listing and livemode=is_live and state in ('pending','active','disputed') for update;
  if found then
    if result.state='pending' and result.payer_id=actor and result.segment_key=s->>'key' then return result; end if;
    raise exception 'This property already has a promotion or payment in progress' using errcode='P0509';
  end if;
  if (select count(*) from public.featured_orders o where o.segment_key=s->>'key' and o.livemode=is_live
    and (o.state='pending' or (o.state in ('active','disputed') and o.ends_at>now())))>=5
    then raise exception 'All five places are occupied' using errcode='P0505'; end if;
  insert into public.featured_orders(property_id,owner_id,payer_id,source,livemode,amount,segment_key,segment,property_snapshot)
    values(listing,p.owner_id,actor,'paid',is_live,9500,s->>'key',s,
      jsonb_build_object('id',p.id,'title',p.title,'location',p.location,'price',p.price,'currency',p.currency,
        'transaction',p.transaction,'type',p.type,'images',p.images,'status',p.status)) returning * into result;
  return result;
end $$;

create or replace function public.attach_featured_intent(order_id uuid,intent_id text) returns boolean
language plpgsql security definer set search_path='' as $$
declare item public.featured_orders;
begin
  select * into item from public.featured_orders where id=order_id;
  perform public.featured_lock_listing(item.property_id);
  select * into item from public.featured_orders where id=order_id for update;
  if item.state<>'pending' or item.property_id is null then return false; end if;
  if not public.featured_actor_allowed(item.payer_id,item.property_id)
    or not exists(select 1 from public.properties p where p.id=item.property_id and p.status='published'
      and public.featured_segment_data(p)->>'key'=item.segment_key) then return false; end if;
  if item.payment_intent_id=intent_id then return true; end if;
  if item.payment_intent_id is not null or item.creation_until<=now() then return false; end if;
  update public.featured_orders set payment_intent_id=intent_id where id=order_id;
  return true;
end $$;

create or replace function public.release_featured_order(order_id uuid,expected_intent text) returns boolean
language plpgsql security definer set search_path='' as $$
declare item public.featured_orders;
begin
  select * into item from public.featured_orders where id=order_id;
  perform public.featured_lock_listing(item.property_id);
  select * into item from public.featured_orders where id=order_id for update;
  if not found or item.state<>'pending' or item.payment_intent_id is distinct from expected_intent then return false; end if;
  if expected_intent is null and item.creation_until>now() then return false; end if;
  update public.featured_orders set state='cancelled' where id=order_id;
  return true;
end $$;

create or replace function public.apply_featured_payment(order_id uuid,intent_id text,new_status text,refund_amount integer,event_created bigint)
returns public.featured_orders language plpgsql security definer set search_path='' as $$
declare item public.featured_orders; p public.properties; eligible boolean;
begin
  select * into item from public.featured_orders where id=order_id;
  perform public.featured_lock_listing(item.property_id);
  select * into item from public.featured_orders where id=order_id for update;
  if not found or item.source<>'paid' or item.payment_intent_id is distinct from intent_id
    or new_status not in ('paid','refunded','disputed') or refund_amount not between 0 and 9500
    then raise exception 'Invalid featured payment'; end if;
  if event_created<item.last_event_created then return item; end if;
  if item.refunded_amount>0 and new_status<>'refunded' then return item; end if;
  select * into p from public.properties where id=item.property_id;
  eligible:=p.id is not null and p.status='published' and public.featured_segment_data(p)->>'key'=item.segment_key
    and not exists(select 1 from public.account_cleanup_jobs j where (j.kind='account' and j.owner_id=p.owner_id) or (j.kind='property' and j.target_id=p.id));
  if new_status in ('paid','disputed') and item.state='pending' then
    if eligible and public.featured_actor_allowed(item.payer_id,item.property_id) then item.state:='active'; item.starts_at:=clock_timestamp(); item.ends_at:=item.starts_at+interval '24 hours';
    else item.state:='unfulfilled'; end if;
    if new_status='disputed' then item.state:='disputed'; end if;
  elsif new_status='paid' and item.state='cancelled' then item.state:='unfulfilled';
  elsif new_status='refunded' then item.state:='refunded';
  elsif new_status='disputed' then item.state:='disputed';
  elsif new_status='paid' and item.state='disputed' then
    item.state:=case when eligible and item.ends_at>now() then 'active' else 'ended' end;
  end if;
  update public.featured_orders set state=item.state,starts_at=item.starts_at,ends_at=item.ends_at,
    last_event_created=greatest(event_created,item.last_event_created),refunded_amount=greatest(refund_amount,item.refunded_amount)
    where id=order_id returning * into item;
  return item;
end $$;

create or replace function public.grant_featured_order(actor uuid,listing uuid) returns public.featured_orders
language plpgsql security definer set search_path='' as $$
declare p public.properties; s jsonb; item public.featured_orders; activated timestamptz;
begin
  perform public.featured_lock_listing(listing);
  if not exists(select 1 from public.platform_admins where user_id=actor) then raise exception 'Administrator required' using errcode='42501'; end if;
  select * into p from public.properties where id=listing;
  s:=public.featured_segment_data(p);
  if p.id is null or p.status<>'published' or s is null or not public.featured_actor_allowed(actor,listing) then raise exception 'Published property unavailable'; end if;
  update public.featured_orders set state='ended' where property_id=listing and state in ('active','disputed') and ends_at<=now();
  select * into item from public.featured_orders where property_id=listing and livemode and state='active' and ends_at>now();
  if found then return item; end if;
  if (select count(*) from public.featured_orders o where o.segment_key=s->>'key' and o.livemode
    and (o.state='pending' or (o.state in ('active','disputed') and o.ends_at>now())))>=5
    then raise exception 'All five places are occupied' using errcode='P0505'; end if;
  if exists(select 1 from public.featured_orders where property_id=listing and livemode and state in ('pending','disputed'))
    then raise exception 'Payment in progress' using errcode='P0509'; end if;
  activated:=clock_timestamp();
  insert into public.featured_orders(property_id,owner_id,payer_id,source,livemode,amount,state,segment_key,segment,property_snapshot,starts_at,ends_at)
    values(listing,p.owner_id,actor,'admin',true,0,'active',s->>'key',s,
      jsonb_build_object('id',p.id,'title',p.title,'location',p.location,'price',p.price,'currency',p.currency,
        'transaction',p.transaction,'type',p.type,'images',p.images,'status',p.status),activated,activated+interval '24 hours') returning * into item;
  insert into public.platform_admin_audit(actor_id,property_id,action,details)
    values(actor,listing,'featured_grant',jsonb_build_object('order_id',item.id,'ends_at',item.ends_at,'segment',s));
  return item;
end $$;

create or replace function public.guard_featured_property() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('up-featured-inventory',0));
  if tg_op='UPDATE' and new.status='published' and old.status='published'
    and public.featured_segment_data(new)->>'key' is distinct from public.featured_segment_data(old)->>'key'
    and exists(select 1 from public.featured_orders where property_id=old.id and livemode
      and (state='pending' or (state in ('active','disputed') and ends_at>now())))
    then raise exception 'Orașul, categoria și segmentul de preț nu pot fi schimbate în timpul promovării sau al plății.' using errcode='P0509'; end if;
  if tg_op='DELETE' then
    update public.featured_orders set state='stopped' where property_id=old.id and state in ('active','disputed');
    return old;
  end if;
  if new.status<>'published' then
    update public.featured_orders set state='stopped' where property_id=old.id and state in ('active','disputed');
  end if;
  return new;
end $$;
drop trigger if exists guard_featured_property on public.properties;
create trigger guard_featured_property before update or delete on public.properties for each row execute function public.guard_featured_property();

revoke all on function public.featured_budget_bounds(text),public.featured_segment_data(public.properties),public.featured_actor_allowed(uuid,uuid),public.featured_lock_listing(uuid),public.guard_featured_property() from public,anon,authenticated,service_role;
revoke all on function public.featured_quote(uuid,uuid,boolean),public.reserve_featured_order(uuid,uuid,boolean),public.attach_featured_intent(uuid,text),public.release_featured_order(uuid,text),public.apply_featured_payment(uuid,text,text,integer,bigint),public.grant_featured_order(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.featured_quote(uuid,uuid,boolean),public.reserve_featured_order(uuid,uuid,boolean),public.attach_featured_intent(uuid,text),public.release_featured_order(uuid,text),public.apply_featured_payment(uuid,text,text,integer,bigint),public.grant_featured_order(uuid,uuid) to service_role;

create or replace function public.featured_statuses(actor uuid,listing_ids uuid[],is_live boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if cardinality(listing_ids)>200 then raise exception 'Too many properties'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('propertyId',p.id,'endsAt',o.ends_at,'state',o.state,'source',o.source))
    from public.properties p join public.featured_orders o on o.property_id=p.id and o.livemode=is_live
      and o.state='active' and o.ends_at>now()
    where p.id=any(listing_ids) and public.featured_actor_allowed(actor,p.id)),'[]'::jsonb);
end $$;
revoke all on function public.featured_statuses(uuid,uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function public.featured_statuses(uuid,uuid[],boolean) to service_role;


-- Keep individual cities exact and expose the combined region through the existing RPC.
create or replace function public.find_public_listings(
  offer text,
  kind_filter text default null,
  room_filter integer default null,
  city_filter text default null,
  budget_min numeric default null,
  budget_max numeric default null,
  budget_currency text default null,
  result_page integer default 1
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb; bands numeric[]; exact_segment_budget boolean;
begin
  if offer is null or offer not in ('sale', 'rent')
     or (kind_filter is not null and kind_filter not in ('apartamente', 'case', 'garsoniere', 'penthouse-uri', 'terenuri'))
     or (room_filter is not null and room_filter <> -8 and room_filter not between 1 and 100)
     or (city_filter is not null and city_filter !~ '^[a-z0-9]+(-[a-z0-9]+)*$')
     or char_length(city_filter) > 90
     or (budget_currency is not null and budget_currency not in ('EUR', 'RON', 'USD'))
     or ((budget_min is not null or budget_max is not null) and budget_currency is null)
     or (budget_min is not null and budget_min not between 0 and 999999999999)
     or (budget_max is not null and budget_max not between 0 and 999999999999)
     or budget_min > budget_max
     or result_page is null or result_page not between 1 and 5000
  then raise exception 'Invalid listing filters' using errcode = '22023'; end if;

  bands:=public.featured_budget_bounds(offer);
  select exists(select 1 from unnest(bands) with ordinality b(value,position)
    where b.value=coalesce(budget_min,0) and bands[b.position+1] is not distinct from budget_max)
    and budget_currency is not null into exact_segment_budget;
  with matching as materialized (
    select p.*,
      exists(select 1 from public.featured_orders o where o.property_id=p.id and o.livemode and o.state='active' and o.ends_at>now()
        and (not exact_segment_budget or ((o.segment->>'min')::numeric=coalesce(budget_min,0)
          and (o.segment->>'max')::numeric is not distinct from budget_max))) as has_promotion
    from public.property_discovery p
    where p.transaction=offer
      and (kind_filter is null or p.kind=kind_filter)
      and (room_filter is null or (room_filter=-8 and p.rooms>=8) or p.rooms=room_filter)
      and (city_filter is null or case when city_filter='bucuresti-ilfov' then p.bucharest_ilfov else p.city_slug=city_filter end)
      and (budget_currency is null or p.currency=budget_currency)
      and (budget_min is null or p.price>=budget_min)
      and (budget_max is null or p.price<=budget_max)
      and not exists(select 1 from public.account_cleanup_jobs j join public.properties source on source.id=p.id
        where (j.kind='account' and j.owner_id=source.owner_id) or (j.kind='property' and j.target_id=p.id))
  ), recommendations as (
    -- Exact city/type/budget segments have at most five paid places. Broader
    -- searches rotate a bounded five every five minutes and keep all filters.
    select m.id from matching m where m.has_promotion
    order by md5(m.id::text||floor(extract(epoch from now())/300)::text),m.id limit 5
  ), ranked as (
    select m.*,true as verified,exists(select 1 from recommendations r where r.id=m.id) as is_featured,
      row_number() over(order by exists(select 1 from recommendations r where r.id=m.id) desc,
        case when exists(select 1 from recommendations r where r.id=m.id) then md5(m.id::text||floor(extract(epoch from now())/300)::text) end,
        m.updated_at desc,m.id) as listing_rank
    from matching m
  )
  select jsonb_build_object(
    'total',(select count(*) from matching),
    'city',case when city_filter='bucuresti-ilfov' then 'București / Ilfov'
      else (select min(p.city) from public.property_discovery p where p.city_slug=city_filter) end,
    'items',coalesce((select jsonb_agg(to_jsonb(page)-array['updated_at','id','bucharest_ilfov','has_promotion','listing_rank'] order by page.listing_rank)
      from (select * from ranked order by listing_rank limit 24 offset (result_page-1)*24) page),'[]'::jsonb)
  ) into result;
  return result;
end;
$$;

notify pgrst,'reload schema';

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

-- Three-minute checkout holds; paid promotions retain their full 24 hours.
alter table public.featured_orders
  alter column reserved_until set default now()+interval '3 minutes';
update public.featured_orders
  set reserved_until=least(reserved_until,created_at+interval '3 minutes')
  where state='pending' and reserved_until>created_at+interval '3 minutes';
notify pgrst,'reload schema';
commit;
select 'MBP_FEATURED_LISTINGS_READY' as status;
