-- Existing installations with lead notifications. Run the whole file. No previous inquiries are emailed.
begin;
-- The confirmation and optional follow-up are private to the delivery worker.
create table if not exists public.inquiry_email_sequences (
  inquiry_id uuid primary key references public.inquiries(id) on delete cascade,
  recipient text not null,
  preferred_date date,
  consented_at timestamptz,
  cancel_token uuid unique,
  sequence_step text not null default 'confirmation' check (sequence_step in ('confirmation','followup')),
  status text not null default 'pending' check (status in ('pending','processing','sent','failed','canceled')),
  details jsonb not null,
  email_payload jsonb,
  available_at timestamptz not null default now(),
  attempts integer not null default 0,
  first_attempt_at timestamptz,
  locked_until timestamptz,
  lease_token uuid,
  confirmed_at timestamptz,
  followup_sent_at timestamptz,
  provider_id text,
  last_error text,
  created_at timestamptz not null default now()
);
alter table public.inquiry_email_sequences enable row level security;
revoke all on public.inquiry_email_sequences from public,anon,authenticated;
grant select,update on public.inquiry_email_sequences to service_role;
create index if not exists inquiry_email_sequences_due on public.inquiry_email_sequences(available_at)
  where status in ('pending','processing');
create index if not exists inquiry_email_sequences_recipient on public.inquiry_email_sequences(recipient,created_at);

create or replace function public.inquiry_email_details(listing public.properties, contact public.profiles)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object(
    'property', jsonb_build_object(
      'title',listing.title, 'slug',listing.slug, 'address_slug',to_jsonb(listing)->>'address_slug',
      'location',listing.location, 'city',to_jsonb(listing)->>'city',
      'type',listing.type, 'transaction',listing.transaction, 'price',listing.price, 'currency',listing.currency,
      'area',listing.area, 'area_unit',listing.area_unit, 'land_area',listing.land_area,
      'floor',listing.floor, 'total_floors',listing.total_floors, 'construction_year',listing.construction_year,
      'bedrooms',listing.bedrooms, 'bathrooms',listing.bathrooms, 'amenities',listing.amenities
    ),
    'contact', jsonb_build_object('name',contact.name,'agency',contact.agency,'phone',contact.phone,'email',contact.email,'role',contact.profile_role)
  );
$$;
revoke all on function public.inquiry_email_details(public.properties,public.profiles) from public,anon,authenticated;

-- Both RPC entry points share validation, locking and the existing inquiry insert.
create or replace function public.record_property_inquiry(
  property_slug text, sender_name text, sender_email text, sender_phone text, sender_message text,
  send_confirmation boolean, viewing_date date, wants_followup boolean
) returns text language plpgsql security definer set search_path='' as $$
declare
  listing public.properties;
  public_contact public.profiles;
  new_inquiry uuid;
  normalized_email text := lower(trim(sender_email));
begin
  if sender_name is null or sender_email is null or sender_phone is null or sender_message is null
    or char_length(trim(sender_name)) not between 2 and 100
    or char_length(normalized_email) > 254 or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or char_length(sender_phone) > 30 or char_length(trim(sender_message)) not between 10 and 2000 then
    return 'invalid';
  end if;
  if send_confirmation and (
    normalized_email !~ '^[^[:space:]@<>,;"]+@[^[:space:]@<>,;"]+\.[^[:space:]@<>,;"]+$'
    or (viewing_date is not null and (
      viewing_date < timezone('UTC',now())::date - 1
      or viewing_date > timezone('UTC',now())::date + 366
      or char_length(regexp_replace(sender_phone,'[^0-9]','','g')) < 8
    ))
  ) then return 'invalid'; end if;
  select * into listing from public.properties where slug=property_slug and status='published' for share;
  if not found then return 'unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended(listing.id::text || normalized_email,0));
  if (select count(*) from public.inquiries
    where property_id=listing.id and email=normalized_email and created_at>now()-interval '1 hour') >= 3 then
    return 'rate_limited';
  end if;

  if send_confirmation then
    -- Bound mail sent to the same address even across several properties.
    perform pg_advisory_xact_lock(hashtextextended(normalized_email,1));
    if (select count(*) from public.inquiry_email_sequences
        where recipient=normalized_email and created_at>now()-interval '1 hour') >= 5 then
      return 'rate_limited';
    end if;
    select * into strict public_contact from public.profiles where id=listing.owner_id;
  end if;
  insert into public.inquiries(property_id,owner_id,name,email,phone,message)
  values (listing.id,listing.owner_id,trim(sender_name),normalized_email,trim(sender_phone),trim(sender_message))
  returning id into new_inquiry;
  if send_confirmation then
    insert into public.inquiry_email_sequences(inquiry_id,recipient,preferred_date,consented_at,cancel_token,details)
    values (new_inquiry,normalized_email,viewing_date,
      case when wants_followup then now() end,
      case when wants_followup then gen_random_uuid() end,
      public.inquiry_email_details(listing,public_contact));
  end if;
  return 'received';
end;
$$;
revoke all on function public.record_property_inquiry(text,text,text,text,text,boolean,date,boolean) from public,anon,authenticated;

create or replace function public.submit_property_inquiry(
  property_slug text, sender_name text, sender_email text, sender_phone text, sender_message text
) returns text language sql security definer set search_path='' as $$
  select public.record_property_inquiry(property_slug,sender_name,sender_email,sender_phone,sender_message,false,null,false);
$$;

create or replace function public.submit_property_inquiry_with_confirmation(
  property_slug text, sender_name text, sender_email text, sender_phone text, sender_message text,
  viewing_date date, wants_followup boolean
) returns text language sql security definer set search_path='' as $$
  select public.record_property_inquiry(property_slug,sender_name,sender_email,sender_phone,sender_message,true,viewing_date,wants_followup);
$$;
revoke all on function public.submit_property_inquiry_with_confirmation(text,text,text,text,text,date,boolean) from public,anon,authenticated;
grant execute on function public.submit_property_inquiry_with_confirmation(text,text,text,text,text,date,boolean) to anon,authenticated;

create or replace function public.claim_inquiry_emails(batch_size integer default 2)
returns setof public.inquiry_email_sequences language plpgsql security definer set search_path='' as $$
begin
  update public.inquiry_email_sequences set status='failed',last_error='retry_window_expired',lease_token=null,locked_until=null,email_payload=null
  where status in ('pending','processing') and (attempts>=8 or first_attempt_at<now()-interval '20 hours')
    and (locked_until is null or locked_until<now());

  update public.inquiry_email_sequences j set status='canceled',last_error='property_unavailable',lease_token=null,locked_until=null,email_payload=null
  where j.sequence_step='followup' and j.status in ('pending','processing')
    and (j.locked_until is null or j.locked_until<now())
    and not exists (select 1 from public.inquiries i join public.properties p on p.id=i.property_id
      where i.id=j.inquiry_id and p.status='published');

  return query
  with due as (
    select j.inquiry_id, case when j.sequence_step='followup' and j.email_payload is null
      then public.inquiry_email_details(p,c) else j.details end as details
    from public.inquiry_email_sequences j
    join public.inquiries i on i.id=j.inquiry_id
    left join public.properties p on p.id=i.property_id
    join public.profiles c on c.id=i.owner_id
    where ((j.status='pending' and j.available_at<=now()) or (j.status='processing' and j.locked_until<now()))
      and (j.sequence_step='confirmation' or (p.status='published' and j.cancel_token is not null))
    order by j.available_at,j.created_at
    for update of j skip locked
    limit greatest(1,least(coalesce(batch_size,2),5))
  )
  update public.inquiry_email_sequences j set status='processing', attempts=j.attempts+1, details=due.details,
    first_attempt_at=coalesce(j.first_attempt_at,now()), locked_until=now()+interval '2 minutes', lease_token=gen_random_uuid()
  from due where j.inquiry_id=due.inquiry_id returning j.*;
end;
$$;
revoke all on function public.claim_inquiry_emails(integer) from public,anon,authenticated;
grant execute on function public.claim_inquiry_emails(integer) to service_role;

create or replace function public.finish_inquiry_email(
  job_id uuid, job_lease uuid, delivered_id text, failure_code text, retryable boolean
) returns boolean language plpgsql security definer set search_path='' as $$
declare
  job public.inquiry_email_sequences;
begin
  select * into job from public.inquiry_email_sequences
    where inquiry_id=job_id and lease_token=job_lease and status='processing' and locked_until>now() for update;
  if not found then return false; end if;
  if delivered_id is not null and job.sequence_step='confirmation' and job.cancel_token is not null then
    update public.inquiry_email_sequences set
      sequence_step='followup',status='pending',available_at=now()+interval '16 hours',confirmed_at=now(),
      attempts=0,first_attempt_at=null,locked_until=null,lease_token=null,last_error=null,provider_id=delivered_id,email_payload=null
    where inquiry_id=job_id;
  else
    update public.inquiry_email_sequences set
      status=case when delivered_id is not null then 'sent' when retryable and attempts<8 then 'pending' else 'failed' end,
      available_at=now()+make_interval(secs=>least(3600,60*power(2,attempts-1))::integer),
      confirmed_at=case when delivered_id is not null and sequence_step='confirmation' then now() else confirmed_at end,
      followup_sent_at=case when delivered_id is not null and sequence_step='followup' then now() else followup_sent_at end,
      provider_id=coalesce(delivered_id,provider_id),last_error=left(failure_code,80),locked_until=null,lease_token=null,
      email_payload=case when delivered_id is null and retryable and attempts<8 then email_payload end
    where inquiry_id=job_id;
  end if;
  return true;
end;
$$;
revoke all on function public.finish_inquiry_email(uuid,uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.finish_inquiry_email(uuid,uuid,text,text,boolean) to service_role;

create or replace function public.cancel_inquiry_followup(token uuid)
returns void language sql security definer set search_path='' as $$
  update public.inquiry_email_sequences set cancel_token=null,
    status=case when sequence_step='followup' and status in ('pending','processing') then 'canceled' else status end,
    locked_until=case when sequence_step='confirmation' then locked_until end,
    lease_token=case when sequence_step='confirmation' then lease_token end,
    email_payload=case when sequence_step='confirmation' then email_payload end
  where cancel_token=token;
$$;
revoke all on function public.cancel_inquiry_followup(uuid) from public,anon,authenticated;
grant execute on function public.cancel_inquiry_followup(uuid) to service_role;
notify pgrst,'reload schema';
commit;
select 'MBP_INQUIRY_EMAIL_SEQUENCE_READY' as status;
