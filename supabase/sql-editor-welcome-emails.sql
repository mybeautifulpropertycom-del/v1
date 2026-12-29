-- Welcome emails for future registrations: five hours after the initial confirmation email.
-- Uses the existing verified Resend sender and minute notification worker. No historical enrollment.
begin;
-- One welcome per account, five hours after its first signup confirmation email.
-- Confirmation is optional for delivery; ordinary email changes do not enroll old accounts.
create table if not exists public.welcome_email_jobs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null unique references auth.users(id) on delete cascade,
  recipient text not null,
  initial_email_sent_at timestamptz not null,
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
  check(available_at>=initial_email_sent_at+interval '5 hours')
);
alter table public.welcome_email_jobs enable row level security;
revoke all on public.welcome_email_jobs from public,anon,authenticated,service_role;
grant select on public.welcome_email_jobs to service_role;
create index if not exists welcome_email_jobs_due on public.welcome_email_jobs(available_at,created_at)
  where status in ('pending','processing');

-- Both signup flows use private Auth data, never profiles.email.
create or replace function public.welcome_email_recipient(account uuid) returns text
language sql stable security definer set search_path='' as $$
  select nullif(lower(btrim(case when to_jsonb(u)->>'is_anonymous'='true'
    then to_jsonb(u)->>'email_change' else u.email end)),'')
  from auth.users u where u.id=account
$$;
revoke all on function public.welcome_email_recipient(uuid) from public,anon,authenticated,service_role;

create or replace function public.welcome_email_details(account uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'fullName',coalesce(nullif(btrim(p.name),''),
      nullif(btrim(to_jsonb(u)->'raw_user_meta_data'->>'name'),''),
      nullif(btrim(to_jsonb(u)->'raw_user_meta_data'->>'full_name'),''),''),
    'emailConfirmed',(to_jsonb(u)->>'is_anonymous') is distinct from 'true'
      and nullif(to_jsonb(u)->>'email_confirmed_at','') is not null)
  from auth.users u left join public.profiles p on p.id=u.id where u.id=account
$$;
revoke all on function public.welcome_email_details(uuid) from public,anon,authenticated,service_role;

create or replace function public.queue_welcome_email() returns trigger
language plpgsql security definer set search_path='' as $$
declare account jsonb:=to_jsonb(new); previous jsonb:='{}';
  recipient_email text; old_recipient text; sent_value text; old_sent_value text;
  first_send boolean; sent_time timestamptz; full_name text; existing public.welcome_email_jobs;
begin
  if tg_op='UPDATE' then previous:=to_jsonb(old); end if;
  -- Only the initial, still-unconfirmed registration can create a job.
  if (account->>'is_anonymous') is distinct from 'true'
    and nullif(account->>'email_confirmed_at','') is not null then return new; end if;
  if account->>'is_anonymous'='true' then
    recipient_email:=nullif(lower(btrim(account->>'email_change')),'');
    sent_value:=nullif(account->>'email_change_sent_at','');
  else
    recipient_email:=nullif(lower(btrim(account->>'email')),'');
    sent_value:=nullif(account->>'confirmation_sent_at','');
  end if;
  if recipient_email is null or length(recipient_email)>254 or sent_value is null
    or recipient_email !~ '^[^[:space:]@<>,;"]+@[^[:space:]@<>,;"]+\.[^[:space:]@<>,;"]+$' then
    return new;
  end if;
  if previous->>'is_anonymous'='true' then
    old_recipient:=nullif(lower(btrim(previous->>'email_change')),'');
    old_sent_value:=nullif(previous->>'email_change_sent_at','');
  else
    old_recipient:=nullif(lower(btrim(previous->>'email')),'');
    old_sent_value:=nullif(previous->>'confirmation_sent_at','');
  end if;
  first_send:=tg_op='INSERT' or old_sent_value is null or old_recipient is null;
  if not first_send then
    select * into existing from public.welcome_email_jobs where account_id=new.id;
    -- A resend to the same address never changes the original deadline.
    -- A correction before the first attempt follows the first email to the corrected address.
    if not found or existing.recipient=recipient_email
      or sent_value is not distinct from old_sent_value then return new; end if;
  end if;
  sent_time:=sent_value::timestamptz;
  select nullif(btrim(p.name),'') into full_name from public.profiles p where p.id=new.id;
  full_name:=coalesce(full_name,nullif(btrim(account->'raw_user_meta_data'->>'name'),''),
    nullif(btrim(account->'raw_user_meta_data'->>'full_name'),''),'');
  insert into public.welcome_email_jobs(account_id,recipient,initial_email_sent_at,available_at,details)
    values(new.id,recipient_email,sent_time,sent_time+interval '5 hours',
      jsonb_build_object('fullName',full_name,'emailConfirmed',false))
    on conflict(account_id) do update set recipient=excluded.recipient,
      initial_email_sent_at=excluded.initial_email_sent_at,available_at=excluded.available_at,
      details=excluded.details,status='pending',last_error=null
      where public.welcome_email_jobs.recipient is distinct from excluded.recipient
        and public.welcome_email_jobs.status in ('pending','skipped')
        and public.welcome_email_jobs.attempts=0 and public.welcome_email_jobs.email_payload is null;
  return new;
end;
$$;
revoke all on function public.queue_welcome_email() from public,anon,authenticated,service_role;
drop trigger if exists queue_welcome_email_on_signup on auth.users;
create trigger queue_welcome_email_on_signup after insert or update on auth.users
  for each row execute function public.queue_welcome_email();

create or replace function public.welcome_email_job_allowed(job_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.welcome_email_jobs j join auth.users u on u.id=j.account_id
    where j.id=job_id and public.welcome_email_recipient(j.account_id)=j.recipient
      and nullif(to_jsonb(u)->>'deleted_at','') is null
      and (nullif(to_jsonb(u)->>'banned_until','') is null or (to_jsonb(u)->>'banned_until')::timestamptz<=now())
      and not exists(select 1 from public.account_cleanup_jobs c where c.kind='account' and c.owner_id=j.account_id))
$$;
revoke all on function public.welcome_email_job_allowed(uuid) from public,anon,authenticated,service_role;

create or replace function public.claim_welcome_emails(batch_size integer default 2)
returns setof public.welcome_email_jobs
language plpgsql security definer set search_path='' as $$
begin
  update public.welcome_email_jobs set status='failed',last_error='retry_window_expired',lease_token=null,locked_until=null
    where status in ('pending','processing') and (locked_until is null or locked_until<now())
      and (first_attempt_at<now()-interval '20 hours' or attempts>=8);
  update public.welcome_email_jobs j set status='skipped',last_error='recipient_unavailable',lease_token=null,locked_until=null
    where status in ('pending','processing') and (locked_until is null or locked_until<now())
      and not public.welcome_email_job_allowed(j.id);
  return query
    with due as (select j.id from public.welcome_email_jobs j
      where ((j.status='pending' and j.available_at<=now()) or (j.status='processing' and j.locked_until<now()))
        and j.initial_email_sent_at<=now()-interval '5 hours' and j.attempts<8
      order by j.available_at,j.created_at,j.id for update skip locked
      limit greatest(1,least(coalesce(batch_size,2),2)))
    update public.welcome_email_jobs j set status='processing',attempts=j.attempts+1,
      details=case when j.email_payload is null then coalesce(public.welcome_email_details(j.account_id),j.details) else j.details end,
      first_attempt_at=coalesce(j.first_attempt_at,now()),locked_until=now()+interval '2 minutes',lease_token=gen_random_uuid()
      from due where j.id=due.id returning j.*;
end;
$$;
revoke all on function public.claim_welcome_emails(integer) from public,anon,authenticated,service_role;
grant execute on function public.claim_welcome_emails(integer) to service_role;

create or replace function public.begin_welcome_email(job_id uuid,job_lease uuid,delivery_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job public.welcome_email_jobs; frozen jsonb;
begin
  select * into job from public.welcome_email_jobs where id=job_id for update;
  if not found or job.status<>'processing' or job.lease_token is distinct from job_lease
    or job.locked_until<=now() or job.initial_email_sent_at>now()-interval '5 hours' then return null; end if;
  if not public.welcome_email_job_allowed(job.id) then
    update public.welcome_email_jobs set status='skipped',last_error='recipient_unavailable',lease_token=null,locked_until=null where id=job.id;
    return null;
  end if;
  frozen:=coalesce(job.email_payload,delivery_payload);
  if jsonb_typeof(frozen) is distinct from 'object' or frozen->'to' is distinct from jsonb_build_array(job.recipient)
    or jsonb_typeof(frozen->'from') is distinct from 'string' or jsonb_typeof(frozen->'subject') is distinct from 'string'
    or jsonb_typeof(frozen->'html') is distinct from 'string' or jsonb_typeof(frozen->'text') is distinct from 'string' then
    raise exception 'Invalid welcome email payload';
  end if;
  update public.welcome_email_jobs set email_payload=frozen where id=job.id;
  return frozen;
end;
$$;
revoke all on function public.begin_welcome_email(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.begin_welcome_email(uuid,uuid,jsonb) to service_role;

create or replace function public.finish_welcome_email(job_id uuid,job_lease uuid,delivered_id text default null,failure_code text default null,retryable boolean default true)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  update public.welcome_email_jobs set
    status=case when delivered_id is not null then 'sent' when retryable and attempts<8 then 'pending' else 'failed' end,
    sent_at=case when delivered_id is not null then now() else null end,provider_id=delivered_id,last_error=left(failure_code,80),
    available_at=greatest(initial_email_sent_at+interval '5 hours',now()+make_interval(secs=>least(3600,60*power(2,attempts-1))::integer)),
    lease_token=null,locked_until=null
    where id=job_id and lease_token=job_lease and status='processing' and locked_until>now();
  return found;
end;
$$;
revoke all on function public.finish_welcome_email(uuid,uuid,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.finish_welcome_email(uuid,uuid,text,text,boolean) to service_role;
notify pgrst,'reload schema';

create or replace function pg_temp.ensure_welcome_email_scheduler() returns boolean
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
select 'MBP_WELCOME_EMAILS_READY' as status, pg_temp.ensure_welcome_email_scheduler() as worker_programat;
