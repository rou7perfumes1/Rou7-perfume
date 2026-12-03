begin;
set local lock_timeout = '5s';
set local statement_timeout = '15s';

alter table public.orders
  add column if not exists bosta_state text check (bosta_state in ('creating', 'created', 'needs_review')),
  add column if not exists bosta_delivery_id text,
  add column if not exists bosta_tracking_number text;

create unique index if not exists rou7_orders_bosta_tracking
  on public.orders (bosta_tracking_number)
  where bosta_tracking_number is not null;

commit;
