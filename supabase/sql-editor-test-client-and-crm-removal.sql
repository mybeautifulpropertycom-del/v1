-- Existing installations with MBP_AGENT_INQUIRIES_CRM_READY. Run the whole file.
begin;
alter table public.inquiries
  add column if not exists is_demo boolean not null default false,
  add column if not exists crm_removed_at timestamptz
    check(crm_removed_at is null or crm_stage='lost');

alter table public.inquiries drop constraint if exists inquiries_message_check;
alter table public.inquiries add constraint inquiries_message_check
  check(char_length(message) between 10 and case when is_demo then 4000 else 2000 end);

-- Only accounts created after installation receive a pending example. Consuming
-- the row in the publication transaction prevents duplicates across retries,
-- concurrent publications and the later deletion of an inquiry or a listing.
create table if not exists public.pending_demo_inquiries (
  owner_id uuid primary key references public.profiles(id) on delete cascade
);
alter table public.pending_demo_inquiries enable row level security;
revoke all on public.pending_demo_inquiries from public,anon,authenticated;

create or replace function public.enrol_demo_inquiry() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.pending_demo_inquiries(owner_id) values(new.id) on conflict do nothing;
  return new;
end;
$$;
revoke all on function public.enrol_demo_inquiry() from public,anon,authenticated;
drop trigger if exists enrol_demo_inquiry on public.profiles;
create trigger enrol_demo_inquiry after insert on public.profiles
for each row execute function public.enrol_demo_inquiry();

-- Sample contact information must never enter the email delivery queues.
drop trigger if exists inquiry_email_notification on public.inquiries;
create trigger inquiry_email_notification after insert on public.inquiries
for each row when (not new.is_demo) execute function public.enqueue_lead_email();

create or replace function public.add_demo_inquiry_on_publication() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and old.status='published' then return new; end if;
  delete from public.pending_demo_inquiries where owner_id=new.owner_id;
  if not found then return new; end if;

  insert into public.inquiries(property_id,owner_id,name,email,phone,message,is_demo,viewing_requested_on)
  values(new.id,new.owner_id,'Client Test','client@test.ro','0740 100 100',
    concat_ws(E'\n',
      'Bună ziua! Aș vrea să programez o vizionare pentru proprietatea de mai jos.',
      '', new.title,
      'Adresă: ' || new.location,
      'Tipul proprietății: ' || case new.type
        when 'Condo' then 'Apartament' when 'Studio' then 'Garsonieră'
        when 'House' then 'Casă' when 'Town House' then 'Casă'
        when 'Land' then 'Teren' else new.type end,
      'Oferta: ' || case when new.transaction='rent' then 'Închiriere' else 'Vânzare' end,
      'Preț: ' || trim_scale(new.price) || ' ' || new.currency ||
        case when new.transaction='rent' then ' / lună' else '' end,
      case when new.construction_year is not null then 'Anul construcției: ' || new.construction_year end,
      'Suprafață utilă: ' || trim_scale(new.area) || case when new.area_unit='sqm' then ' m²' else ' ft²' end,
      case when new.land_area is not null then 'Suprafață teren: ' || trim_scale(new.land_area) || ' m²' end,
      case when new.floor is not null then 'Etaj: ' ||
        case new.floor when -1 then 'Demisol' when 0 then 'Parter' else new.floor::text end ||
        case when new.total_floors > 0 then ' din ' || new.total_floors else '' end end,
      case when new.type<>'Land' then 'Dormitoare: ' || new.bedrooms || ' · Băi: ' || trim_scale(new.bathrooms) end,
      case when cardinality(new.amenities)>0 then 'Dotări și facilități: ' || array_to_string(new.amenities, ', ') end
    ), true, timezone('Europe/Bucharest',now())::date + 1
  );
  return new;
end;
$$;
revoke all on function public.add_demo_inquiry_on_publication() from public,anon,authenticated;
drop trigger if exists add_demo_inquiry_on_publication on public.properties;
create trigger add_demo_inquiry_on_publication after insert or update of status on public.properties
for each row when (new.status='published') execute function public.add_demo_inquiry_on_publication();

create or replace function public.remove_lost_crm_inquiry(inquiry_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or not exists (
    select 1 from public.profiles where id=actor and profile_role='agent'
  ) then
    raise exception 'AGENT_REQUIRED' using errcode='42501';
  end if;
  update public.inquiries set crm_removed_at=now()
  where id=inquiry_id and owner_id=actor and crm_stage='lost' and crm_removed_at is null;
  return found;
end;
$$;
revoke all on function public.remove_lost_crm_inquiry(uuid) from public,anon,authenticated;
grant execute on function public.remove_lost_crm_inquiry(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
select 'MBP_TEST_CLIENT_AND_CRM_REMOVAL_READY' as status;
