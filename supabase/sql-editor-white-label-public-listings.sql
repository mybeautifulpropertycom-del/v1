-- Existing project with White Label and property discovery installed.
-- Run the entire file in one Supabase SQL Editor query.
begin;
-- Agency-owned, stable public paths. The existing private agency tables stay private.
alter table public.white_label_agencies add column if not exists public_slug text;
create unique index if not exists white_label_agencies_public_slug
  on public.white_label_agencies(public_slug);

create or replace function public.assign_agency_public_slug() returns trigger
language plpgsql security definer set search_path='' as $$
declare base text; candidate text; suffix integer:=1;
begin
  if tg_op='UPDATE' and old.public_slug is not null then
    new.public_slug:=old.public_slug;
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('agency-public-slug',0));
  base:=public.address_slug_base(new.name);
  if base in ('de-vanzare','de-inchiriat') then base:='agentia-'||base; end if;
  candidate:=base;
  while exists(select 1 from public.white_label_agencies a where a.public_slug=candidate and a.id<>new.id) loop
    suffix:=suffix+1;
    candidate:=base||'-'||suffix;
  end loop;
  new.public_slug:=candidate;
  return new;
end
$$;
revoke all on function public.assign_agency_public_slug() from public,anon,authenticated,service_role;
drop trigger if exists assign_agency_public_slug on public.white_label_agencies;
create trigger assign_agency_public_slug before insert or update on public.white_label_agencies
  for each row execute function public.assign_agency_public_slug();
update public.white_label_agencies set public_slug=null where public_slug is null;
alter table public.white_label_agencies alter column public_slug set not null;
alter table public.white_label_agencies drop constraint if exists white_label_public_slug_format;
alter table public.white_label_agencies add constraint white_label_public_slug_format
  check(char_length(public_slug)<=110 and public_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and public_slug not in ('de-vanzare','de-inchiriat'));

create or replace function public.white_label_access()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); agency public.white_label_agencies; invitations jsonb:='[]';
begin
  agency:=public.white_label_for_account(actor);
  if agency.id is null and not exists(select 1 from public.white_label_agencies a where a.owner_id=actor)
    and not exists(select 1 from public.white_label_members m where m.account_id=actor)
    and not public.is_platform_admin() then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',i.id,'agency_name',a.name,'expires_at',i.expires_at
    ) order by i.expires_at),'[]') into invitations
    from public.white_label_invitations i join public.white_label_agencies a on a.id=i.agency_id
    where i.email=public.white_label_verified_email(actor) and i.expires_at>now() and a.active
      and not exists(select 1 from public.account_cleanup_jobs j where j.kind='account' and j.owner_id=a.owner_id);
  end if;
  return jsonb_build_object('agency',case when agency.id is not null then jsonb_build_object(
    'id',agency.id,'name',agency.name,'logo_path',agency.logo_path,'public_slug',agency.public_slug,
    'role',case when agency.owner_id=actor then 'manager' else 'agent' end
  ) end,'invitations',invitations);
end
$$;
revoke all on function public.white_label_access() from public,anon,authenticated,service_role;
grant execute on function public.white_label_access() to authenticated;

create or replace function public.find_public_agency_listings(
  agency_slug text, offer text default null, kind_filter text default null, result_page integer default 1
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare agency public.white_label_agencies; result jsonb;
begin
  if agency_slug is null or char_length(agency_slug)>110 or agency_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or (offer is not null and offer not in ('sale','rent'))
    or (kind_filter is not null and kind_filter not in ('apartamente','case','garsoniere','penthouse-uri','terenuri'))
    or result_page is null or result_page not between 1 and 5000 then
    raise exception 'Invalid agency listing filters' using errcode='22023';
  end if;
  select a.* into agency from public.white_label_agencies a
    where a.public_slug=agency_slug and a.active
      and not exists(select 1 from public.account_cleanup_jobs j where j.kind='account' and j.owner_id=a.owner_id);
  if agency.id is null then return null; end if;
  with accounts as (
    select agency.owner_id as id
    union select m.account_id from public.white_label_members m where m.agency_id=agency.id
  ), matching as not materialized (
    select d.* from public.property_discovery d
      join public.properties p on p.id=d.id
      join accounts a on a.id=p.owner_id
      where p.status='published'
        and (offer is null or d.transaction=offer)
        and (kind_filter is null or d.kind=kind_filter)
        and not exists(select 1 from public.account_cleanup_jobs j
          where (j.kind='account' and j.owner_id=p.owner_id) or (j.kind='property' and j.target_id=p.id))
  )
  select jsonb_build_object(
    'agency',jsonb_build_object('slug',agency.public_slug,'name',agency.name,'logo_path',agency.logo_path),
    'total',(select count(*) from matching),
    'items',coalesce((select jsonb_agg(to_jsonb(page)-array['updated_at','id','bucharest_ilfov']
      order by page.updated_at desc,page.id)
      from (select * from matching order by updated_at desc,id limit 24 offset (result_page-1)*24) page),'[]'::jsonb)
  ) into result;
  return result;
end
$$;
revoke all on function public.find_public_agency_listings(text,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.find_public_agency_listings(text,text,text,integer) to anon,authenticated;
notify pgrst,'reload schema';

commit;
select 'MBP_AGENCY_PUBLIC_PAGES_READY' as status;
