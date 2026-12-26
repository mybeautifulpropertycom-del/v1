-- Existing White Label installation. Run this entire file in one query.
begin;
-- Server-only WhatsApp lookup. Agency tables remain inaccessible to public clients.
grant select (owner_id, public_slug, active)
  on public.white_label_agencies to service_role;
notify pgrst, 'reload schema';
commit;
select 'MBP_AGENCY_PUBLIC_CONTACT_READY' as status;
