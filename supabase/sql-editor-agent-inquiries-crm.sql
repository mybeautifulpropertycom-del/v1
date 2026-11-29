-- Existing installations with MBP_INQUIRY_EMAIL_SEQUENCE_READY. Run the whole file.
begin;
alter table public.inquiries
  add column if not exists crm_stage text not null default 'new'
    check(crm_stage in ('new','scheduled','followup','closed','lost')),
  add column if not exists viewing_requested_on date,
  add column if not exists viewing_scheduled_on date,
  add column if not exists viewing_scheduled_time time;

alter table public.inquiries drop constraint if exists inquiries_crm_appointment_check;
alter table public.inquiries add constraint inquiries_crm_appointment_check check(
    (viewing_scheduled_on is null) = (viewing_scheduled_time is null)
    and (crm_stage <> 'scheduled' or viewing_scheduled_on is not null)
  );

-- The published viewing form already stores the selected date atomically
-- with the inquiry. Copy it once into the agent's record, without granting
-- access to the private email queue or touching any email scheduling.
update public.inquiries i set viewing_requested_on=s.preferred_date
from public.inquiry_email_sequences s
where i.id=s.inquiry_id and i.viewing_requested_on is null and s.preferred_date is not null;

create or replace function public.copy_inquiry_viewing_date() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.inquiries set viewing_requested_on=new.preferred_date where id=new.inquiry_id;
  return new;
end;
$$;
revoke all on function public.copy_inquiry_viewing_date() from public,anon,authenticated;
drop trigger if exists store_inquiry_viewing_date on public.inquiry_email_sequences;
create trigger store_inquiry_viewing_date after insert on public.inquiry_email_sequences
for each row when (new.preferred_date is not null) execute function public.copy_inquiry_viewing_date();

create or replace function public.update_agent_inquiry(
  inquiry_id uuid, new_stage text default null, scheduled_day date default null,
  scheduled_time time default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  lead public.inquiries;
begin
  if actor is null or not exists (
    select 1 from public.profiles where id=actor and profile_role='agent'
  ) then
    raise exception 'AGENT_REQUIRED' using errcode='42501';
  end if;
  if ((scheduled_day is null) <> (scheduled_time is null))
    or (scheduled_day is null and coalesce(new_stage,'') not in ('new','scheduled','followup','closed','lost'))
    or (scheduled_day is not null and (
      new_stage is not null or not isfinite(scheduled_day)
      or scheduled_day < timezone('Europe/Bucharest',now())::date
      or scheduled_time >= time '24:00'
    ))
  then
    raise exception 'INVALID_INQUIRY_CHANGE' using errcode='22023';
  end if;

  select * into lead from public.inquiries where id=inquiry_id and owner_id=actor for update;
  if not found then raise exception 'INQUIRY_NOT_FOUND' using errcode='P0002'; end if;
  if new_stage='scheduled' and lead.viewing_scheduled_on is null then
    raise exception 'APPOINTMENT_REQUIRED' using errcode='22023';
  end if;

  update public.inquiries set
    crm_stage=case when scheduled_day is not null then 'scheduled' else new_stage end,
    viewing_scheduled_on=coalesce(scheduled_day,viewing_scheduled_on),
    viewing_scheduled_time=coalesce(scheduled_time,viewing_scheduled_time)
  where id=lead.id returning * into lead;
  return jsonb_build_object('id',lead.id,'crm_stage',lead.crm_stage,
    'viewing_scheduled_on',lead.viewing_scheduled_on,'viewing_scheduled_time',lead.viewing_scheduled_time);
end;
$$;
revoke all on function public.update_agent_inquiry(uuid,text,date,time) from public,anon,authenticated;
grant execute on function public.update_agent_inquiry(uuid,text,date,time) to authenticated;
notify pgrst,'reload schema';
commit;
select 'MBP_AGENT_INQUIRIES_CRM_READY' as status;
