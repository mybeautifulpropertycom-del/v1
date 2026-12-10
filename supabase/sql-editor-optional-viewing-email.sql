-- Existing project. Run the entire file in one Supabase SQL Editor query.
begin;
-- Allow appointment requests from the Editorial form without collecting an email.
-- Agent notifications still go through lead_email_jobs; visitor email receipts
-- are queued only when the visitor supplied an address.

alter table public.inquiries drop constraint if exists inquiries_email_check;
alter table public.inquiries add constraint inquiries_email_check check (
  char_length(email) <= 254 and (
    email = '' or email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  )
);

create index if not exists inquiries_phone_rate_limit
  on public.inquiries(property_id, phone, created_at desc)
  where email = '';

create or replace function public.record_property_inquiry(
  property_slug text, sender_name text, sender_email text, sender_phone text, sender_message text,
  send_confirmation boolean, viewing_date date, wants_followup boolean
) returns text language plpgsql security definer set search_path='' as $$
declare
  listing public.properties;
  public_contact public.profiles;
  new_inquiry uuid;
  normalized_email text := lower(trim(sender_email));
  rate_key text;
begin
  if sender_name is null or sender_email is null or sender_phone is null or sender_message is null
    or char_length(trim(sender_name)) not between 2 and 100
    or char_length(normalized_email) > 254
    or (normalized_email <> '' and normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
    or (normalized_email = '' and viewing_date is null)
    or char_length(sender_phone) > 30
    or char_length(trim(sender_message)) not between 10 and 2000 then
    return 'invalid';
  end if;
  if send_confirmation and (
    (normalized_email <> '' and normalized_email !~ '^[^[:space:]@<>,;\"]+@[^[:space:]@<>,;\"]+\.[^[:space:]@<>,;\"]+$')
    or (viewing_date is not null and (
      viewing_date < timezone('UTC',now())::date - 1
      or viewing_date > timezone('UTC',now())::date + 366
      or char_length(regexp_replace(sender_phone,'[^0-9]','','g')) < 8
    ))
  ) then return 'invalid'; end if;

  select * into listing from public.properties where slug=property_slug and status='published' for share;
  if not found then return 'unavailable'; end if;
  rate_key := coalesce(nullif(normalized_email,''),regexp_replace(sender_phone,'[^0-9]','','g'));
  perform pg_advisory_xact_lock(hashtextextended(listing.id::text || rate_key,0));
  if (select count(*) from public.inquiries
    where property_id=listing.id and created_at>now()-interval '1 hour'
      and ((normalized_email <> '' and email=normalized_email)
        or (normalized_email='' and email='' and phone=trim(sender_phone)))) >= 3 then
    return 'rate_limited';
  end if;

  if send_confirmation and normalized_email <> '' then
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
  if send_confirmation and normalized_email <> '' then
    insert into public.inquiry_email_sequences(inquiry_id,recipient,preferred_date,cancel_token,details)
    values (new_inquiry,normalized_email,viewing_date,
      case when wants_followup and viewing_date is not null then gen_random_uuid() end,
      public.inquiry_email_details(listing,public_contact));
  end if;
  return 'received';
end;
$$;
revoke all on function public.record_property_inquiry(text,text,text,text,text,boolean,date,boolean) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
select 'MBP_OPTIONAL_VIEWING_EMAIL_READY' as status;
