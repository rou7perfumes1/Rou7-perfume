-- Suppliers (name, phone, a short note) and which supplier each perfume comes from. Admin only, like brands.
create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  phone text check (phone is null or phone ~ '^[0-9+() -]{5,30}$'),
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now()
);

alter table public.products
  add column supplier_id uuid references public.suppliers(id) on delete set null;
create index products_supplier_idx on public.products (supplier_id);

alter table public.suppliers enable row level security;
create policy rou7_admin_suppliers on public.suppliers for all to authenticated
  using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
revoke all on public.suppliers from anon, authenticated;
grant select, insert, update, delete on public.suppliers to authenticated;

create trigger rou7_log_staff_change after insert or update or delete on public.suppliers
  for each row execute function public.rou7_log_staff_change();
