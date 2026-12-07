-- Storefront anonymous traffic analytics table + hardened admin-only read RLS
begin;
set local lock_timeout = '5s';
set local statement_timeout = '10s';

create table if not exists public.traffic_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (event_type in ('page_view', 'product_view', 'checkout_visit', 'add_to_cart', 'order_placed')),
  session_id text not null check (char_length(btrim(session_id)) between 1 and 128),
  "timestamp" timestamptz not null default now(),
  path text check (path is null or char_length(path) <= 500),
  product_id text check (product_id is null or char_length(product_id) <= 160),
  product_name text check (product_name is null or char_length(product_name) <= 300),
  product_price numeric,
  price numeric,
  quantity integer check (quantity is null or quantity >= 0),
  cart_value numeric,
  item_count integer check (item_count is null or item_count >= 0),
  order_value numeric,
  items jsonb check (items is null or jsonb_typeof(items) = 'array')
);

create index if not exists idx_traffic_events_order
  on public.traffic_events ("timestamp" desc, session_id asc, event_type asc);

revoke all on public.traffic_events from public, anon, authenticated;
grant insert (
  "timestamp", event_type, session_id, path,
  product_id, product_name, product_price,
  price, quantity, cart_value, item_count, order_value, items
) on public.traffic_events to anon;
grant select, insert, delete on public.traffic_events to authenticated;

alter table public.traffic_events enable row level security;

drop policy if exists rou7_traffic_anon_insert on public.traffic_events;
create policy rou7_traffic_anon_insert on public.traffic_events
  for insert to anon
  with check (
    event_type in ('page_view', 'product_view', 'checkout_visit', 'add_to_cart', 'order_placed')
    and char_length(btrim(session_id)) between 1 and 128
    and (path is null or char_length(path) <= 500)
  );

drop policy if exists rou7_admin_traffic_events on public.traffic_events;
create policy rou7_admin_traffic_events on public.traffic_events
  for all to authenticated
  using ((select public.is_rooh_admin()))
  with check ((select public.is_rooh_admin()));

commit;
