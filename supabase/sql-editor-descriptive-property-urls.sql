-- Paste this entire file into a new Supabase SQL Editor query and run with no text selected.
-- Requires the descriptive property routes already deployed.
begin;
-- The URL registry stores both legacy single segments and new two-segment keys.
alter table public.properties drop constraint if exists properties_address_slug_check;
alter table public.properties add constraint properties_address_slug_check check (
  address_slug is null or (
    address_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)?$'
    and char_length(split_part(address_slug,'/',1)) <= 110
    and char_length(split_part(address_slug,'/',2)) <= 110
  )
);
alter table public.property_url_slugs drop constraint if exists property_url_slugs_slug_check;
alter table public.property_url_slugs add constraint property_url_slugs_slug_check
  check (slug ~ '^[a-z0-9-]{1,110}(/[a-z0-9-]{1,110})?$');

create or replace function public.assign_property_address_url() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  base text;
  candidate text;
  suffix integer := 1;
  kind text;
  room_count integer;
begin
  -- The existing lock also covers simultaneous publication at the same address.
  perform pg_advisory_xact_lock(hashtextextended('property-public-url-namespace',0));
  insert into public.property_url_slugs(slug,property_id) values(new.slug,new.id)
    on conflict(slug) do nothing;
  if not exists(select 1 from public.property_url_slugs where slug=new.slug and property_id=new.id) then
    raise exception 'Property URL is already in use';
  end if;

  if tg_op='INSERT' then
    new.address_slug := null;
  else
    new.address_slug := old.address_slug;
    -- Keep descriptive URLs stable and preserve old listings served at /p/{slug}.
    if strpos(old.address_slug,'/') > 0 or (
      old.address_slug is null and (old.first_published_at is not null or old.status='published')
    ) then return new; end if;
    if old.status='published' and old.address_slug is not null
      and new.location is not distinct from old.location then return new; end if;
  end if;
  if new.status<>'published' then return new; end if;

  base := public.address_slug_base(new.location);
  if new.address_slug is null then
    kind := case new.type
      when 'Condo' then 'apartament'
      when 'Studio' then 'garsoniera'
      when 'Penthouse' then 'penthouse'
      when 'Land' then 'teren'
      -- The property editor stores both houses and villas as House.
      else case when lower(new.title) ~ '(^|[^[:alnum:]])vil[ăa]([^[:alnum:]]|$)'
        then 'vila' else 'casa' end
    end;
    room_count := case
      when new.type='Land' then null
      when new.type='Studio' then 1
      else coalesce((to_jsonb(new)->>'rooms')::integer,
        nullif(new.bedrooms,0) + case when new.type in ('Condo','Penthouse') then 1 else 0 end)
    end;
    base := kind || case when new.transaction='rent' then '-de-inchiriat' else '-de-vanzare' end
      || coalesce('-'||room_count::text||case when room_count=1 then '-camera' else '-camere' end, '')
      || '/' || base;
  elsif base=any(array['admin','api','dashboard','login','reset-password','templates','preview','p','_next','favicon','robots','sitemap','icon','signup','register','auth','account','settings','pricing','contact','about','terms','privacy','support']) then
    -- Existing one-segment addresses keep their original address-edit behavior.
    base := base || '-property';
  end if;

  candidate := base;
  loop
    insert into public.property_url_slugs(slug,property_id) values(candidate,new.id)
      on conflict(slug) do nothing;
    exit when exists(select 1 from public.property_url_slugs where slug=candidate and property_id=new.id);
    suffix := suffix + 1;
    candidate := base || '-' || suffix::text;
  end loop;
  new.address_slug := candidate;
  return new;
end;
$$;
revoke all on function public.assign_property_address_url() from public,anon,authenticated;

create or replace function public.get_unavailable_property_offer(property_slug text) returns text
language sql stable security definer set search_path='' as $$
  select archived.offer
  from public.unavailable_property_links archived
  where property_slug ~ '^[a-z0-9-]{1,110}(/[a-z0-9-]{1,110})?$'
    and archived.slug_hash = sha256(convert_to(property_slug, 'UTF8'))
    and not exists (
      select 1
      from public.property_url_slugs u join public.properties p on p.id=u.property_id
      where u.slug = property_slug and (p.status = 'published' or p.address_slug is null)
    );
$$;
revoke all on function public.get_unavailable_property_offer(text) from public,anon,authenticated;
grant execute on function public.get_unavailable_property_offer(text) to anon,authenticated;
notify pgrst, 'reload schema';
commit;
select 'MBP_DESCRIPTIVE_PROPERTY_URLS_READY' as status;
