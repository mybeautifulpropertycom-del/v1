-- Publication confirmations for future publications only. No historical emails.
-- Uses the existing verified Resend sender and the existing notification worker.
begin;
-- Transactional confirmations for future draft -> published transitions only.
-- No historical backfill and no emails for ordinary edits or video upgrades.
create table if not exists public.publication_email_jobs (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  property_id uuid not null references public.properties(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  agency_id uuid references public.white_label_agencies(id) on delete cascade,
  kind text not null check(kind in ('confirmation','agency_notice')),
  recipient text not null,
  details jsonb not null,
  email_payload jsonb,
  status text not null default 'pending' check(status in ('pending','processing','sent','failed','skipped')),
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  first_attempt_at timestamptz,
  locked_until timestamptz,
  lease_token uuid,
  sent_at timestamptz,
  provider_id text,
  last_error text,
  created_at timestamptz not null default now(),
  unique(event_id,recipient_id)
);
alter table public.publication_email_jobs enable row level security;
revoke all on public.publication_email_jobs from public,anon,authenticated,service_role;
grant select on public.publication_email_jobs to service_role;
create index if not exists publication_email_jobs_due on public.publication_email_jobs(available_at,created_at)
  where status in ('pending','processing');

-- Use the private login address, never the editable public contact email.
-- A submitted anonymous registration can publish before email verification.
create or replace function public.publication_email_address(account uuid) returns text
language sql stable security definer set search_path='' as $$
  select lower(btrim(case when to_jsonb(u)->>'is_anonymous'='true'
    then to_jsonb(u)->>'email_change' else u.email end))
  from auth.users u where u.id=account
$$;
revoke all on function public.publication_email_address(uuid) from public,anon,authenticated,service_role;

create or replace function public.queue_publication_emails() returns trigger
language plpgsql security definer set search_path='' as $$
declare contact public.profiles; agency public.white_label_agencies; manager public.profiles;
  recipient_email text; manager_email text; event uuid:=gen_random_uuid(); snapshot jsonb;
begin
  if new.status<>'published' then
    update public.publication_email_jobs set status='skipped',last_error='property_unpublished',
      lease_token=null,locked_until=null
      where property_id=new.id and status in ('pending','processing');
    return new;
  end if;
  if tg_op='UPDATE' and old.status='published' then return new; end if;

  select * into contact from public.profiles where id=new.owner_id;
  if contact.id is null then return new; end if;
  agency:=public.white_label_for_account(new.owner_id);
  recipient_email:=public.publication_email_address(new.owner_id);
  snapshot:=jsonb_build_object(
    'property',jsonb_build_object('id',new.id,'slug',new.slug,'address_slug',new.address_slug,
      'title',new.title,'description',new.description,'location',new.location,'city',new.city,'county',new.county,
      'type',new.type,'transaction',new.transaction,'price',new.price,'currency',new.currency,
      'area',new.area,'area_unit',new.area_unit,'land_area',new.land_area,'floor',new.floor,
      'total_floors',new.total_floors,'construction_year',new.construction_year,
      'bedrooms',new.bedrooms,'bathrooms',new.bathrooms,'amenities',new.amenities,
      'images',new.images,'template',new.template),
    'contact',jsonb_build_object('name',contact.name,'agency',coalesce(agency.name,contact.agency),
      'phone',contact.phone,'email',contact.email,'role',contact.profile_role),
    'agencyName',agency.name,'publishedAt',now()
  );
  if length(recipient_email)<=254 and recipient_email ~ '^[^[:space:]@<>,;"]+@[^[:space:]@<>,;"]+\.[^[:space:]@<>,;"]+$' then
    insert into public.publication_email_jobs(event_id,property_id,owner_id,recipient_id,kind,recipient,details)
      values(event,new.id,new.owner_id,new.owner_id,'confirmation',recipient_email,
        snapshot||jsonb_build_object('recipientName',contact.name));
  end if;
  if agency.id is not null and agency.owner_id<>new.owner_id then
    select * into manager from public.profiles where id=agency.owner_id;
    manager_email:=public.publication_email_address(agency.owner_id);
    if manager.id is not null and length(manager_email)<=254
      and manager_email ~ '^[^[:space:]@<>,;"]+@[^[:space:]@<>,;"]+\.[^[:space:]@<>,;"]+$' then
      begin
        insert into public.publication_email_jobs(event_id,property_id,owner_id,recipient_id,agency_id,kind,recipient,details)
          values(event,new.id,new.owner_id,agency.owner_id,agency.id,'agency_notice',manager_email,
            snapshot||jsonb_build_object('recipientName',manager.name));
      exception when foreign_key_violation then
        -- Concurrent agency/account removal must not undo the owner's publication.
        null;
      end;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.queue_publication_emails() from public,anon,authenticated,service_role;
drop trigger if exists queue_publication_emails on public.properties;
create trigger queue_publication_emails after insert or update of status on public.properties
  for each row execute function public.queue_publication_emails();

create or replace function public.publication_email_job_allowed(job_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.publication_email_jobs j
    join public.properties p on p.id=j.property_id and p.owner_id=j.owner_id and p.status='published'
    where j.id=job_id and public.publication_email_address(j.recipient_id)=j.recipient
      and not exists(select 1 from public.account_cleanup_jobs c
        where (c.kind='account' and c.owner_id in (j.owner_id,j.recipient_id))
          or (c.kind='property' and c.target_id=j.property_id))
      and ((j.kind='confirmation' and j.recipient_id=j.owner_id)
        or (j.kind='agency_notice' and exists(
          select 1 from public.white_label_agencies a join public.white_label_members m on m.agency_id=a.id
          where a.id=j.agency_id and a.active and a.owner_id=j.recipient_id and m.account_id=j.owner_id)))
  )
$$;
revoke all on function public.publication_email_job_allowed(uuid) from public,anon,authenticated,service_role;

create or replace function public.claim_publication_emails(batch_size integer default 2)
returns setof public.publication_email_jobs
language plpgsql security definer set search_path='' as $$
begin
  update public.publication_email_jobs set status='failed',last_error='retry_window_expired',lease_token=null,locked_until=null
    where status in ('pending','processing') and (locked_until is null or locked_until<now())
      and (first_attempt_at<now()-interval '20 hours' or attempts>=8);
  update public.publication_email_jobs j set status='skipped',last_error='publication_or_recipient_unavailable',lease_token=null,locked_until=null
    where status in ('pending','processing') and (locked_until is null or locked_until<now())
      and not public.publication_email_job_allowed(j.id);
  return query
    with due as (select j.id from public.publication_email_jobs j
      where ((j.status='pending' and j.available_at<=now()) or (j.status='processing' and j.locked_until<now()))
        and j.attempts<8
      order by j.available_at,j.created_at,j.id for update skip locked
      limit greatest(1,least(coalesce(batch_size,2),2)))
    update public.publication_email_jobs j set status='processing',attempts=j.attempts+1,
      first_attempt_at=coalesce(j.first_attempt_at,now()),locked_until=now()+interval '2 minutes',lease_token=gen_random_uuid()
      from due where j.id=due.id returning j.*;
end;
$$;
revoke all on function public.claim_publication_emails(integer) from public,anon,authenticated,service_role;
grant execute on function public.claim_publication_emails(integer) to service_role;

-- Recheck access and freeze exactly one provider payload under the current lease.
create or replace function public.begin_publication_email(job_id uuid,job_lease uuid,delivery_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job public.publication_email_jobs; frozen jsonb;
begin
  select * into job from public.publication_email_jobs where id=job_id for update;
  if not found or job.status<>'processing' or job.lease_token is distinct from job_lease or job.locked_until<=now() then return null; end if;
  if not public.publication_email_job_allowed(job.id) then
    update public.publication_email_jobs set status='skipped',last_error='publication_or_recipient_unavailable',lease_token=null,locked_until=null where id=job.id;
    return null;
  end if;
  frozen:=coalesce(job.email_payload,delivery_payload);
  if jsonb_typeof(frozen) is distinct from 'object' or frozen->'to' is distinct from jsonb_build_array(job.recipient)
    or jsonb_typeof(frozen->'from') is distinct from 'string' or jsonb_typeof(frozen->'subject') is distinct from 'string'
    or jsonb_typeof(frozen->'html') is distinct from 'string' or jsonb_typeof(frozen->'text') is distinct from 'string' then
    raise exception 'Invalid publication email payload';
  end if;
  update public.publication_email_jobs set email_payload=frozen where id=job.id;
  return frozen;
end;
$$;
revoke all on function public.begin_publication_email(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.begin_publication_email(uuid,uuid,jsonb) to service_role;

create or replace function public.finish_publication_email(job_id uuid,job_lease uuid,delivered_id text default null,failure_code text default null,retryable boolean default true)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  update public.publication_email_jobs set
    status=case when delivered_id is not null then 'sent' when retryable and attempts<8 then 'pending' else 'failed' end,
    sent_at=case when delivered_id is not null then now() else null end,provider_id=delivered_id,last_error=left(failure_code,80),
    available_at=now()+make_interval(secs=>least(3600,60*power(2,attempts-1))::integer),lease_token=null,locked_until=null
    where id=job_id and lease_token=job_lease and status='processing' and locked_until>now();
  return found;
end;
$$;
revoke all on function public.finish_publication_email(uuid,uuid,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.finish_publication_email(uuid,uuid,text,text,boolean) to service_role;
notify pgrst,'reload schema';

create or replace function pg_temp.ensure_publication_email_scheduler() returns boolean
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
select 'MBP_PUBLICATION_EMAILS_READY' as status, pg_temp.ensure_publication_email_scheduler() as worker_programat;
