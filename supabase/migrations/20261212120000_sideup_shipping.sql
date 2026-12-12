-- SideUp shipping beside Bosta: the admin picks one of the two per order (api/sideup.mjs).
-- SideUp has no status webhook, so sideup_status is refreshed when the admin syncs from the order pages.
-- Rollback: supabase/rollback/20261212120000_sideup_shipping.down.sql

alter table public.orders
  add column if not exists sideup_state text,
  add column if not exists sideup_order_id text,
  add column if not exists sideup_tracking_code text,
  add column if not exists sideup_status text,
  add column if not exists sideup_status_at timestamptz;

alter table public.orders drop constraint if exists orders_sideup_state_check;
alter table public.orders add constraint orders_sideup_state_check
  check (sideup_state is null or sideup_state = any (array['creating'::text, 'created'::text, 'needs_review'::text]));

-- One courier per order: an order booked with one cannot be claimed by the other.
alter table public.orders drop constraint if exists orders_one_courier_check;
alter table public.orders add constraint orders_one_courier_check
  check (sideup_state is null or bosta_state is null);

create index if not exists orders_sideup_open_idx on public.orders (created_at)
  where sideup_state = 'created' and status in ('confirmed', 'packing', 'shipped');
