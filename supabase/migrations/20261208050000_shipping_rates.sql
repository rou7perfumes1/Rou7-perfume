-- Phase 4 part 7: delivery fee per governorate (Bosta city).
-- city_id is the Bosta city id; the row 'default' holds the fee for every city without its own row.
-- No row at all means the code default (constants.js DELIVERY_FEE). Rollback: supabase/rollback/20261208050000_shipping_rates.down.sql

create table public.shipping_rates (
  city_id text primary key check (city_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  city_name text not null default '',
  fee numeric(10,2) check (fee >= 0 and fee <= 1000),
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  check (city_id <> 'default' or (fee is not null and is_active))
);
comment on table public.shipping_rates is 'Delivery fee per Bosta city. fee null = the default fee; is_active false = no delivery there.';
comment on column public.shipping_rates.fee is 'EGP the customer pays for delivery. Null uses the default row.';

alter table public.shipping_rates enable row level security;
-- Fees are shown to every visitor at checkout; the checkout API reads them with the anon key.
create policy rou7_public_read_shipping_rates on public.shipping_rates for select to anon, authenticated using (true);
create policy rou7_admin_write_shipping_rates on public.shipping_rates for all to authenticated
  using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
revoke all on public.shipping_rates from anon, authenticated;
grant select on public.shipping_rates to anon;
grant select, insert, update, delete on public.shipping_rates to authenticated;
