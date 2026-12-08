-- Existing project with White Label enabled. Run the entire file.
begin;
-- Authorize and lock the agency and membership together with the property action.
create or replace function public.white_label_lock_managed_agent(p_agent uuid)
returns jsonb
language sql security definer set search_path='' as $$
  select jsonb_build_object('name',a.name,'logo_path',a.logo_path)
  from public.white_label_agencies a
  join public.white_label_members m on m.agency_id=a.id
  where a.owner_id=auth.uid() and a.active and m.account_id=p_agent
    and not exists(
      select 1 from public.account_cleanup_jobs j
      where j.kind='account' and j.owner_id in (a.owner_id,p_agent)
    )
  for share of a,m
$$;
revoke all on function public.white_label_lock_managed_agent(uuid) from public,anon,authenticated,service_role;

create or replace function public.white_label_manage_property(
  p_agent uuid,p_id uuid,p_action text,p_fields jsonb default null,p_revision timestamptz default null
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  brand jsonb;
  listing public.properties;
  incoming public.properties;
  contact public.profiles;
begin
  brand:=public.white_label_lock_managed_agent(p_agent);
  if brand is null then
    raise exception using errcode='42501',message='Agency manager access required';
  end if;
  if p_action='check' then return 'true'::jsonb; end if;
  if p_action='read' then
    select * into listing from public.properties where id=p_id and owner_id=p_agent;
    if not found then
      raise exception using errcode='P0404',message='Property unavailable';
    end if;
    select * into contact from public.profiles where id=p_agent;
    return jsonb_build_object('property',to_jsonb(listing),'profile',to_jsonb(contact),'brand',brand);
  end if;

  select * into listing from public.properties where id=p_id and owner_id=p_agent for update;
  if not found then
    raise exception using errcode='P0404',message='Property unavailable';
  end if;
  if p_action='delete' then
    if exists(
      select 1 from public.property_orders o
      where o.property_id=p_id and o.status='pending' and o.expires_at>now()
        and not public.property_order_fulfilled(o.id)
    ) then
      raise exception using errcode='P0410',message='A checkout is still active';
    end if;
    delete from public.properties where id=p_id and owner_id=p_agent;
    insert into public.account_lifecycle_audit(actor_id,target_id,action)
      values(auth.uid(),p_id,'agency_delete_property');
    return 'true'::jsonb;
  elsif p_action='save' then
    if p_revision is distinct from listing.updated_at then
      raise exception using errcode='P0409',message='Property revision changed';
    end if;
    incoming:=jsonb_populate_record(listing,p_fields);
    update public.properties set
      title=incoming.title,description=incoming.description,location=incoming.location,
      city=incoming.city,county=incoming.county,google_place_id=incoming.google_place_id,
      price=incoming.price,currency=incoming.currency,transaction=incoming.transaction,
      type=incoming.type,area=incoming.area,area_unit=incoming.area_unit,
      land_area=incoming.land_area,floor=incoming.floor,total_floors=incoming.total_floors,
      construction_year=incoming.construction_year,bedrooms=incoming.bedrooms,bathrooms=incoming.bathrooms,
      amenities=incoming.amenities,images=incoming.images,template=incoming.template,website_copy=incoming.website_copy
    where id=p_id and owner_id=p_agent
    returning * into listing;
    insert into public.account_lifecycle_audit(actor_id,target_id,action)
      values(auth.uid(),p_id,'agency_edit_property');
    return to_jsonb(listing);
  end if;
  raise exception using errcode='22023',message='Invalid property action';
end;
$$;
revoke all on function public.white_label_manage_property(uuid,uuid,text,jsonb,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.white_label_manage_property(uuid,uuid,text,jsonb,timestamptz) to authenticated;

create or replace function public.white_label_can_upload_managed_photo(p_name text) returns boolean
language plpgsql security definer set search_path='' as $$
declare agent uuid;
begin
  if p_name is null or p_name !~ '^([a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}/){2}[a-f0-9-]+[.]webp$'
    then return false; end if;
  agent:=split_part(p_name,'/',1)::uuid;
  if public.white_label_lock_managed_agent(agent) is null then return false; end if;
  perform 1 from public.properties
    where id=split_part(p_name,'/',2)::uuid and owner_id=agent for key share;
  return found;
end;
$$;
revoke all on function public.white_label_can_upload_managed_photo(text) from public,anon,authenticated,service_role;
grant execute on function public.white_label_can_upload_managed_photo(text) to authenticated;
drop policy if exists "Agency managers upload team property photos" on storage.objects;
create policy "Agency managers upload team property photos" on storage.objects for insert to authenticated
  with check(bucket_id='property-images' and public.white_label_can_upload_managed_photo(name));

notify pgrst, 'reload schema';
commit;
select 'MBP_WHITE_LABEL_PROPERTY_MANAGEMENT_READY' as status;
