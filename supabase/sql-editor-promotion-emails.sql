-- Promotion follow-up: 24 hours after successful welcome email delivery.
-- Uses the existing verified Resend sender and minute notification worker. Includes only recent welcomes still within their 24-hour waiting period.
begin;
-- One follow-up 24 hours after the welcome email was successfully sent.
create table if not exists public.promotion_email_jobs (
  id uuid primary key default gen_random_uuid(),
  welcome_job_id uuid not null unique references public.welcome_email_jobs(id) on delete cascade,
  account_id uuid not null references auth.users(id) on delete cascade,
  recipient text not null,
  welcome_sent_at timestamptz not null,
  details jsonb not null,
  email_payload jsonb,
  status text not null default 'pending' check(status in ('pending','processing','sent','failed','skipped')),
  attempts integer not null default 0 check(attempts>=0),
  available_at timestamptz not null,
  first_attempt_at timestamptz,
  locked_until timestamptz,
  lease_token uuid,
  sent_at timestamptz,
  provider_id text,
  last_error text,
  created_at timestamptz not null default now(),
  check(available_at>=welcome_sent_at+interval '24 hours')
);
alter table public.promotion_email_jobs enable row level security;
revoke all on public.promotion_email_jobs from public,anon,authenticated,service_role;
grant select on public.promotion_email_jobs to service_role;
create index if not exists promotion_email_jobs_due on public.promotion_email_jobs(available_at,created_at)
  where status in ('pending','processing');

create or replace function public.queue_promotion_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status<>'sent' or new.sent_at is null or new.provider_id is null
    or not public.welcome_email_job_allowed(new.id) then return new; end if;
  insert into public.promotion_email_jobs(welcome_job_id,account_id,recipient,welcome_sent_at,available_at,details)
    values(new.id,new.account_id,new.recipient,new.sent_at,new.sent_at+interval '24 hours',
      coalesce(public.welcome_email_details(new.account_id),new.details))
    on conflict(welcome_job_id) do nothing;
  return new;
end;
$$;
revoke all on function public.queue_promotion_email() from public,anon,authenticated,service_role;
drop trigger if exists queue_promotion_email_after_welcome on public.welcome_email_jobs;
create trigger queue_promotion_email_after_welcome after insert or update of status,sent_at,provider_id
  on public.welcome_email_jobs for each row execute function public.queue_promotion_email();

-- Include welcomes sent in the last day, still before their follow-up deadline.
-- Older welcome emails do not generate a historical batch of promotional messages.
insert into public.promotion_email_jobs(welcome_job_id,account_id,recipient,welcome_sent_at,available_at,details)
  select w.id,w.account_id,w.recipient,w.sent_at,w.sent_at+interval '24 hours',
    coalesce(public.welcome_email_details(w.account_id),w.details)
  from public.welcome_email_jobs w
  where w.status='sent' and w.provider_id is not null and w.sent_at>=now()-interval '24 hours'
    and public.welcome_email_job_allowed(w.id)
  on conflict(welcome_job_id) do nothing;

create or replace function public.promotion_email_job_allowed(job_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.promotion_email_jobs j
    join public.welcome_email_jobs w on w.id=j.welcome_job_id
    where j.id=job_id and w.status='sent' and w.provider_id is not null
      and w.account_id=j.account_id and w.recipient=j.recipient and w.sent_at=j.welcome_sent_at
      and public.welcome_email_job_allowed(w.id))
$$;
revoke all on function public.promotion_email_job_allowed(uuid) from public,anon,authenticated,service_role;

create or replace function public.claim_promotion_emails(batch_size integer default 2)
returns setof public.promotion_email_jobs
language plpgsql security definer set search_path='' as $$
begin
  update public.promotion_email_jobs set status='failed',last_error='retry_window_expired',lease_token=null,locked_until=null
    where status in ('pending','processing') and (locked_until is null or locked_until<now())
      and (first_attempt_at<now()-interval '20 hours' or attempts>=8);
  update public.promotion_email_jobs j set status='skipped',last_error='recipient_unavailable',lease_token=null,locked_until=null
    where status in ('pending','processing') and (locked_until is null or locked_until<now())
      and not public.promotion_email_job_allowed(j.id);
  return query
    with due as (select j.id from public.promotion_email_jobs j
      where ((j.status='pending' and j.available_at<=now()) or (j.status='processing' and j.locked_until<now()))
        and j.welcome_sent_at<=now()-interval '24 hours' and j.attempts<8
      order by j.available_at,j.created_at,j.id for update skip locked
      limit greatest(1,least(coalesce(batch_size,2),2)))
    update public.promotion_email_jobs j set status='processing',attempts=j.attempts+1,
      details=case when j.email_payload is null then coalesce(public.welcome_email_details(j.account_id),j.details) else j.details end,
      first_attempt_at=coalesce(j.first_attempt_at,now()),locked_until=now()+interval '2 minutes',lease_token=gen_random_uuid()
      from due where j.id=due.id returning j.*;
end;
$$;
revoke all on function public.claim_promotion_emails(integer) from public,anon,authenticated,service_role;
grant execute on function public.claim_promotion_emails(integer) to service_role;

create or replace function public.begin_promotion_email(job_id uuid,job_lease uuid,delivery_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job public.promotion_email_jobs; frozen jsonb;
begin
  select * into job from public.promotion_email_jobs where id=job_id for update;
  if not found or job.status<>'processing' or job.lease_token is distinct from job_lease
    or job.locked_until<=now() or job.welcome_sent_at>now()-interval '24 hours' then return null; end if;
  if not public.promotion_email_job_allowed(job.id) then
    update public.promotion_email_jobs set status='skipped',last_error='recipient_unavailable',lease_token=null,locked_until=null where id=job.id;
    return null;
  end if;
  frozen:=coalesce(job.email_payload,delivery_payload);
  if jsonb_typeof(frozen) is distinct from 'object' or frozen->'to' is distinct from jsonb_build_array(job.recipient)
    or jsonb_typeof(frozen->'from') is distinct from 'string' or jsonb_typeof(frozen->'subject') is distinct from 'string'
    or jsonb_typeof(frozen->'html') is distinct from 'string' or jsonb_typeof(frozen->'text') is distinct from 'string' then
    raise exception 'Invalid promotion email payload';
  end if;
  update public.promotion_email_jobs set email_payload=frozen where id=job.id;
  return frozen;
end;
$$;
revoke all on function public.begin_promotion_email(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.begin_promotion_email(uuid,uuid,jsonb) to service_role;

create or replace function public.finish_promotion_email(job_id uuid,job_lease uuid,delivered_id text default null,failure_code text default null,retryable boolean default true)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  update public.promotion_email_jobs set
    status=case when delivered_id is not null then 'sent' when retryable and attempts<8 then 'pending' else 'failed' end,
    sent_at=case when delivered_id is not null then now() else null end,provider_id=delivered_id,last_error=left(failure_code,80),
    available_at=greatest(welcome_sent_at+interval '24 hours',now()+make_interval(secs=>least(3600,60*power(2,attempts-1))::integer)),
    lease_token=null,locked_until=null
    where id=job_id and lease_token=job_lease and status='processing' and locked_until>now();
  return found;
end;
$$;
revoke all on function public.finish_promotion_email(uuid,uuid,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.finish_promotion_email(uuid,uuid,text,text,boolean) to service_role;
notify pgrst,'reload schema';

create or replace function pg_temp.ensure_promotion_email_scheduler() returns boolean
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
select 'MBP_PROMOTION_EMAILS_READY' as status, pg_temp.ensure_promotion_email_scheduler() as worker_programat;
