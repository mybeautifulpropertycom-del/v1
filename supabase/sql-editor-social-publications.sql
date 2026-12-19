-- Existing installation. Future first publications only; no historical backfill.
-- Does not post to social media. Dispatch requires explicit activation in Vercel.
begin;
-- Queue only future first publications. Existing published properties are not backfilled.
create table if not exists public.social_publication_jobs (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null unique references public.properties(id) on delete cascade,
  status text not null default 'queued' check (status in
    ('queued','preparing','sending','accepted','rejected','uncertain','skipped')),
  payload jsonb,
  attempts integer not null default 0 check (attempts >= 0),
  available_at timestamptz not null default now(),
  lease_token uuid,
  lease_expires_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  accepted_at timestamptz
);
alter table public.social_publication_jobs enable row level security;
revoke all on public.social_publication_jobs from public,anon,authenticated;
grant select,insert,update,delete on public.social_publication_jobs to service_role;
create index if not exists social_publication_jobs_due
  on public.social_publication_jobs(available_at,created_at)
  where status='queued';

create or replace function public.queue_first_social_publication() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status<>'published' or new.first_published_at is null then return new; end if;
  if tg_op='UPDATE' and old.first_published_at is not null then return new; end if;
  insert into public.social_publication_jobs(property_id) values(new.id)
    on conflict(property_id) do nothing;
  return new;
end;
$$;
revoke all on function public.queue_first_social_publication() from public,anon,authenticated;
drop trigger if exists queue_first_social_publication on public.properties;
create trigger queue_first_social_publication after insert or update on public.properties
  for each row execute function public.queue_first_social_publication();

create or replace function public.claim_social_publications(batch_size integer default 2)
returns setof public.social_publication_jobs
language plpgsql security definer set search_path='' as $$
begin
  -- Preparing is recoverable: the worker has not been authorized to send yet.
  update public.social_publication_jobs set status='queued',lease_token=null,
    lease_expires_at=null,updated_at=now()
    where status='preparing' and lease_expires_at<now();
  -- Sending is NOT automatically replayed: Make may already have accepted it.
  update public.social_publication_jobs set status='uncertain',
    last_error='delivery_acknowledgement_missing',updated_at=now()
    where status='sending' and lease_expires_at<now();
  return query
    update public.social_publication_jobs j set status='preparing',
      lease_token=gen_random_uuid(),lease_expires_at=now()+interval '2 minutes',updated_at=now()
    from (select id from public.social_publication_jobs where status='queued' and available_at<=now()
      order by available_at,created_at,id limit greatest(1,least(coalesce(batch_size,2),2))
      for update skip locked) due
    where j.id=due.id returning j.*;
end;
$$;
revoke all on function public.claim_social_publications(integer) from public,anon,authenticated;
grant execute on function public.claim_social_publications(integer) to service_role;

create or replace function public.begin_social_publication_delivery(
  job_id uuid,job_lease uuid,delivery_payload jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare job public.social_publication_jobs; frozen jsonb;
begin
  select * into job from public.social_publication_jobs where id=job_id for update;
  if not found or job.status<>'preparing' or job.lease_token is distinct from job_lease
    or job.lease_expires_at<now() then return null; end if;
  frozen:=coalesce(job.payload,delivery_payload);
  if jsonb_typeof(frozen) is distinct from 'object'
    or frozen->>'event_id' is distinct from job.id::text
    or frozen->>'property_id' is distinct from job.property_id::text
    or frozen->>'event_type' is distinct from 'property.published'
    or frozen->'is_test' is distinct from 'false'::jsonb
    or jsonb_typeof(frozen->'images') is distinct from 'array'
    or jsonb_typeof(frozen->'post_text') is distinct from 'string'
    or jsonb_typeof(frozen->'post_text_json') is distinct from 'string' then
    raise exception 'Invalid social publication payload';
  end if;
  if jsonb_array_length(frozen->'images') not between 1 and 40
    or (frozen->>'image_count')::integer<>jsonb_array_length(frozen->'images')
    or (frozen->>'post_text_json')::jsonb is distinct from to_jsonb(frozen->>'post_text') then
    raise exception 'Invalid social publication content';
  end if;
  update public.social_publication_jobs set payload=frozen,status='sending',
    attempts=attempts+1,lease_expires_at=now()+interval '2 minutes',updated_at=now()
    where id=job.id;
  return frozen;
end;
$$;
revoke all on function public.begin_social_publication_delivery(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.begin_social_publication_delivery(uuid,uuid,jsonb) to service_role;

create or replace function public.finish_social_publication_delivery(
  job_id uuid,job_lease uuid,outcome text,failure_code text default null
) returns boolean language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
  if outcome not in ('accepted','rejected','uncertain','queued','skipped')
    or (failure_code is not null and failure_code !~ '^[a-z0-9_]{1,80}$') then
    raise exception 'Invalid social publication outcome';
  end if;
  update public.social_publication_jobs set status=outcome,last_error=failure_code,
    accepted_at=case when outcome='accepted' then now() else accepted_at end,
    available_at=case when outcome='queued' then now()+interval '1 minute' else available_at end,
    lease_expires_at=null,updated_at=now()
    where id=job_id and lease_token=job_lease
      and ((status='preparing' and outcome in ('queued','skipped'))
        or (status='sending' and outcome in ('accepted','rejected','uncertain'))
        or (status='uncertain' and outcome='accepted'));
  get diagnostics changed=row_count;
  return changed=1;
end;
$$;
revoke all on function public.finish_social_publication_delivery(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.finish_social_publication_delivery(uuid,uuid,text,text) to service_role;

-- Reuse the existing notification scheduler and its Vault credentials.
create or replace function pg_temp.ensure_social_publication_scheduler() returns boolean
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
notify pgrst,'reload schema';
commit;
select 'MBP_SOCIAL_PUBLICATIONS_READY' as status, pg_temp.ensure_social_publication_scheduler() as worker_programat;
