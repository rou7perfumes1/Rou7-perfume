-- Rollback of SideUp shipping. Loses the SideUp shipment ids and last status on every order.
begin;
drop index if exists public.orders_sideup_open_idx;
alter table public.orders drop constraint if exists orders_one_courier_check;
alter table public.orders drop constraint if exists orders_sideup_state_check;
alter table public.orders
  drop column if exists sideup_status_at,
  drop column if exists sideup_status,
  drop column if exists sideup_tracking_code,
  drop column if exists sideup_order_id,
  drop column if exists sideup_state;
commit;
