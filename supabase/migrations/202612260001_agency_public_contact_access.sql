-- Server-only WhatsApp lookup. Agency tables remain inaccessible to public clients.
grant select (owner_id, public_slug, active)
  on public.white_label_agencies to service_role;
