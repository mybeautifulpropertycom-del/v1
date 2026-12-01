-- Existing installations with MBP_INQUIRY_EMAIL_SEQUENCE_READY. Run the whole file.
begin;
-- Retire pending promotional follow-ups. Keep confirmations and delivery history.
update public.inquiry_email_sequences
set cancel_token=null,
  status=case when sequence_step='followup' then 'canceled' else status end,
  last_error=case when sequence_step='followup' then 'followup_replaced' else last_error end,
  locked_until=case when sequence_step='confirmation' then locked_until end,
  lease_token=case when sequence_step='confirmation' then lease_token end,
  email_payload=case when sequence_step='confirmation' then email_payload end
where consented_at is not null and status in ('pending','processing');

-- Queue a transactional follow-up for both public form types.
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
    insert into public.inquiry_email_sequences(inquiry_id,recipient,preferred_date,cancel_token,details)
    values (new_inquiry,normalized_email,viewing_date,
      case when wants_followup then gen_random_uuid() end,
      public.inquiry_email_details(listing,public_contact));
  end if;
  return 'received';
end;
$$;
revoke all on function public.record_property_inquiry(text,text,text,text,text,boolean,date,boolean) from public,anon,authenticated;

create or replace function public.submit_property_inquiry_with_confirmation(
  property_slug text, sender_name text, sender_email text, sender_phone text, sender_message text,
  viewing_date date, wants_followup boolean
) returns text language sql security definer set search_path='' as $$
  select public.record_property_inquiry(property_slug,sender_name,sender_email,sender_phone,sender_message,true,viewing_date,false);
$$;

create or replace function public.submit_property_inquiry_with_viewing_reminder(
  property_slug text, sender_name text, sender_email text, sender_phone text, sender_message text,
  viewing_date date
) returns text language sql security definer set search_path='' as $$
  select public.record_property_inquiry(property_slug,sender_name,sender_email,sender_phone,sender_message,true,viewing_date,viewing_date is not null);
$$;
revoke all on function public.submit_property_inquiry_with_viewing_reminder(text,text,text,text,text,date) from public,anon,authenticated;
grant execute on function public.submit_property_inquiry_with_viewing_reminder(text,text,text,text,text,date) to anon,authenticated;
create or replace function public.submit_property_inquiry_with_automatic_followup(
  property_slug text, sender_name text, sender_email text, sender_phone text, sender_message text,
  viewing_date date
) returns text language sql security definer set search_path='' as $$
  select public.record_property_inquiry(property_slug,sender_name,sender_email,sender_phone,sender_message,true,viewing_date,true);
$$;
revoke all on function public.submit_property_inquiry_with_automatic_followup(text,text,text,text,text,date) from public,anon,authenticated;
grant execute on function public.submit_property_inquiry_with_automatic_followup(text,text,text,text,text,date) to anon,authenticated;
notify pgrst,'reload schema';

-- Reuse the production scheduler and the credentials already in Supabase Vault.
create or replace function pg_temp.ensure_inquiry_email_scheduler() returns boolean
language plpgsql as $$
declare scheduled_job bigint;
begin
  if to_regclass('cron.job') is null or to_regclass('vault.secrets') is null
    or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
    return false;
  end if;
  if not exists(select 1 from vault.secrets where name='mbp_higgsfield_site')
    or not exists(select 1 from vault.secrets where name='mbp_higgsfield_worker') then
    return false;
  end if;
  scheduled_job := cron.schedule('mbp-lead-email-worker','* * * * *', $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name='mbp_higgsfield_site') || '/api/notifications/worker',
      headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='mbp_higgsfield_worker')),
      body := '{}'::jsonb, timeout_milliseconds := 60000
    );
  $job$);
  perform cron.alter_job(scheduled_job, active := true);
  return true;
end;
$$;
commit;
select 'MBP_AUTOMATIC_INQUIRY_FOLLOWUP_READY' as status, pg_temp.ensure_inquiry_email_scheduler() as worker_programat;
