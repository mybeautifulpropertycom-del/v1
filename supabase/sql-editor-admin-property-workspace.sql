-- Existing project with platform administration enabled. Run the entire file.
begin;
-- Manage listings with the administrator's identity and the selected account's ownership.
create or replace function public.admin_save_managed_property(
  p_actor uuid, p_owner uuid, p_fields jsonb, p_expected_updated_at timestamptz
) returns public.properties
language plpgsql security definer set search_path='' as $$
declare
  incoming public.properties;
  saved public.properties;
begin
  perform 1 from public.platform_admins where user_id=p_actor for share;
  if not found then
    raise exception using errcode='42501', message='Administrator access required';
  end if;
  if p_owner is null or p_owner=p_actor then
    raise exception using errcode='P0404', message='Managed account unavailable';
  end if;
  if not exists(select 1 from public.profiles where id=p_owner) or exists(
    select 1 from public.account_cleanup_jobs where kind='account' and owner_id=p_owner
  ) then
    raise exception using errcode='P0404', message='Managed account unavailable';
  end if;

  incoming:=jsonb_populate_record(null::public.properties,p_fields);
  if p_expected_updated_at is null then
    insert into public.properties(
      id,owner_id,slug,title,description,location,city,county,google_place_id,
      price,currency,transaction,type,area,area_unit,land_area,floor,total_floors,
      construction_year,bedrooms,bathrooms,amenities,images,template,website_copy,status
    ) values (
      incoming.id,p_owner,incoming.slug,incoming.title,incoming.description,
      incoming.location,incoming.city,incoming.county,incoming.google_place_id,
      incoming.price,incoming.currency,incoming.transaction,incoming.type,incoming.area,
      incoming.area_unit,incoming.land_area,incoming.floor,incoming.total_floors,
      incoming.construction_year,incoming.bedrooms,incoming.bathrooms,incoming.amenities,
      incoming.images,incoming.template,incoming.website_copy,'draft'
    ) on conflict(id) do nothing returning * into saved;
  else
    update public.properties p set
      title=incoming.title,description=incoming.description,location=incoming.location,
      city=incoming.city,county=incoming.county,google_place_id=incoming.google_place_id,
      price=incoming.price,currency=incoming.currency,transaction=incoming.transaction,
      type=incoming.type,area=incoming.area,area_unit=incoming.area_unit,
      land_area=incoming.land_area,floor=incoming.floor,total_floors=incoming.total_floors,
      construction_year=incoming.construction_year,bedrooms=incoming.bedrooms,
      bathrooms=incoming.bathrooms,amenities=incoming.amenities,images=incoming.images,
      template=incoming.template,website_copy=incoming.website_copy,
      status=case when incoming.status='draft' then 'draft' else p.status end
    where p.id=incoming.id and p.owner_id=p_owner and p.updated_at=p_expected_updated_at
    returning p.* into saved;
  end if;
  if saved.id is null then
    raise exception using errcode='P0409', message='Property changed or is no longer available';
  end if;
  insert into public.platform_admin_audit(actor_id,property_id,action,details)
  values(p_actor,saved.id,
    case when p_expected_updated_at is null then 'create_managed_property' else 'edit_managed_property' end,
    jsonb_build_object('owner_id',p_owner));
  return saved;
end;
$$;
revoke all on function public.admin_save_managed_property(uuid,uuid,jsonb,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.admin_save_managed_property(uuid,uuid,jsonb,timestamptz)
  to service_role;

-- Only new marketing photos, in the selected account's actual property folder.
create or replace function public.admin_can_upload_managed_photo(p_name text) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  target_owner uuid;
  target_property uuid;
begin
  if not public.is_platform_admin() or p_name !~
    '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}/[a-f0-9-]+[.]webp$'
  then return false; end if;
  target_owner:=split_part(p_name,'/',1)::uuid;
  target_property:=split_part(p_name,'/',2)::uuid;
  perform 1 from public.profiles where id=target_owner for key share;
  return found
    and not exists(select 1 from public.properties where id=target_property and owner_id<>target_owner)
    and not exists(
      select 1 from public.account_cleanup_jobs
      where (kind='account' and owner_id=target_owner)
         or (kind='property' and target_id=target_property)
    );
end;
$$;
revoke all on function public.admin_can_upload_managed_photo(text) from public,anon;
grant execute on function public.admin_can_upload_managed_photo(text) to authenticated;
drop policy if exists "Administrators upload managed property photos" on storage.objects;
create policy "Administrators upload managed property photos" on storage.objects
  for insert to authenticated with check(
    bucket_id='property-images' and public.admin_can_upload_managed_photo(name)
  );

-- Managed generation uses the signed-in administrator's own generation budget.
create or replace function public.reserve_managed_property_story(property_id uuid, property_owner uuid) returns text
language plpgsql security definer set search_path='' as $$
declare agent_id uuid := auth.uid();
declare today date := (now() at time zone 'UTC')::date;
declare usage public.property_story_usage;
begin
  if not public.is_platform_admin() or not exists (
    select 1 from public.properties p where p.id=property_id and p.owner_id=property_owner
  ) then return 'unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended('property-story:' || agent_id::text,0));
  select * into usage from public.property_story_usage where owner_id=agent_id;
  if found then
    if usage.last_started_at>now()-interval '1 minute' then return 'cooldown'; end if;
    if usage.usage_day=today and usage.attempts>=5 then return 'daily_limit'; end if;
  end if;
  insert into public.property_story_usage(owner_id,usage_day,attempts,last_started_at)
  values(agent_id,today,1,now())
  on conflict(owner_id) do update set
    attempts=case when property_story_usage.usage_day=today then property_story_usage.attempts+1 else 1 end,
    usage_day=today,last_started_at=now();
  return 'reserved';
end;
$$;
revoke all on function public.reserve_managed_property_story(uuid,uuid) from public,anon;
grant execute on function public.reserve_managed_property_story(uuid,uuid) to authenticated;

notify pgrst, 'reload schema';
-- Increase the per-account daily budget without resetting existing usage.
alter table public.property_story_usage
  drop constraint if exists property_story_usage_attempts_check,
  add constraint property_story_usage_attempts_check check (attempts between 0 and 20);

create or replace function public.reserve_property_story(property_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare agent_id uuid := auth.uid();
declare today date := (now() at time zone 'UTC')::date;
declare usage public.property_story_usage;
begin
  if agent_id is null or not exists (
    select 1 from public.properties p where p.id = property_id and p.owner_id = agent_id
  ) then return 'unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended('property-story:' || agent_id::text, 0));
  select * into usage from public.property_story_usage where owner_id = agent_id;
  if found then
    if usage.last_started_at > now() - interval '1 minute'
      then return 'cooldown'; end if;
    if usage.usage_day = today and usage.attempts >= 20
      then return 'daily_limit'; end if;
  end if;
  insert into public.property_story_usage(owner_id, usage_day, attempts, last_started_at)
  values (agent_id, today, 1, now())
  on conflict (owner_id) do update set
    attempts = case when property_story_usage.usage_day = today then property_story_usage.attempts + 1 else 1 end,
    usage_day = today, last_started_at = now();
  return 'reserved';
end;
$$;

revoke all on function public.reserve_property_story(uuid) from public, anon;
grant execute on function public.reserve_property_story(uuid) to authenticated;

notify pgrst, 'reload schema';
-- Use the same daily budget for generations made from the administrator workspace.
create or replace function public.reserve_managed_property_story(property_id uuid, property_owner uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare agent_id uuid := auth.uid();
declare today date := (now() at time zone 'UTC')::date;
declare usage public.property_story_usage;
begin
  if not public.is_platform_admin() or not exists (
    select 1 from public.properties p where p.id = property_id and p.owner_id = property_owner
  ) then return 'unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended('property-story:' || agent_id::text, 0));
  select * into usage from public.property_story_usage where owner_id = agent_id;
  if found then
    if usage.last_started_at > now() - interval '1 minute'
      then return 'cooldown'; end if;
    if usage.usage_day = today and usage.attempts >= 20
      then return 'daily_limit'; end if;
  end if;
  insert into public.property_story_usage(owner_id, usage_day, attempts, last_started_at)
  values (agent_id, today, 1, now())
  on conflict (owner_id) do update set
    attempts = case when property_story_usage.usage_day = today then property_story_usage.attempts + 1 else 1 end,
    usage_day = today, last_started_at = now();
  return 'reserved';
end;
$$;

revoke all on function public.reserve_managed_property_story(uuid,uuid) from public, anon;
grant execute on function public.reserve_managed_property_story(uuid,uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
select 'MBP_ADMIN_PROPERTY_WORKSPACE_READY' as status;
