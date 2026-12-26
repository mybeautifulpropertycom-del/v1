-- Existing featured listings installation. Paid promotions are unchanged.
begin;
-- Three-minute checkout holds; paid promotions retain their full 24 hours.
alter table public.featured_orders
  alter column reserved_until set default now()+interval '3 minutes';
update public.featured_orders
  set reserved_until=least(reserved_until,created_at+interval '3 minutes')
  where state='pending' and reserved_until>created_at+interval '3 minutes';
notify pgrst,'reload schema';
commit;
select 'MBP_FEATURED_RESERVATION_READY' as status;
