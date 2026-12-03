-- Run inside the same transaction that restores the Rou7 tables on the verified destination.
-- The product bucket is created separately through the Storage API.

create or replace function public.is_rooh_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(lower(auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
      or exists (
        select 1
        from jsonb_array_elements_text(
          case when jsonb_typeof(auth.jwt() -> 'app_metadata' -> 'roles') = 'array'
               then auth.jwt() -> 'app_metadata' -> 'roles'
               else '[]'::jsonb end
        ) as role_entry(name)
        where lower(role_entry.name) = 'admin'
      );
$$;

revoke create on schema public from public, anon, authenticated;
grant usage on schema public to anon, authenticated;

revoke all on public.products, public.orders, public.newsletter from public, anon, authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select, update, delete on public.orders to authenticated;
grant select, delete on public.newsletter to authenticated;
grant insert (email) on public.newsletter to anon;

alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.newsletter enable row level security;

-- The archive includes legacy policies. Replace them before the restored tables are visible.
do $$
declare
  existing_policy record;
  newsletter_sequence text;
begin
  for existing_policy in
    select tablename, policyname
    from pg_catalog.pg_policies
    where schemaname = 'public' and tablename in ('products', 'orders', 'newsletter')
  loop
    execute format('drop policy %I on public.%I', existing_policy.policyname, existing_policy.tablename);
  end loop;

  newsletter_sequence := pg_get_serial_sequence('public.newsletter', 'id');
  if newsletter_sequence is not null then
    execute format('grant usage on sequence %s to anon', newsletter_sequence);
  end if;
end $$;

create policy rou7_admin_products on public.products
  for all to authenticated using ((select public.is_rooh_admin()))
  with check ((select public.is_rooh_admin()));

create policy rou7_admin_orders on public.orders
  for all to authenticated using ((select public.is_rooh_admin()))
  with check ((select public.is_rooh_admin()));

create policy rou7_admin_newsletter on public.newsletter
  for all to authenticated using ((select public.is_rooh_admin()))
  with check ((select public.is_rooh_admin()));

create policy rou7_newsletter_signup on public.newsletter
  for insert to anon with check (email is not null and length(email) between 3 and 254);

revoke execute on function public.is_rooh_admin(), public.rls_auto_enable(),
  public.rooh_generate_order_number(), public.rooh_safe_jsonb(text),
  public.rooh_strip_sensitive_notes(text), public.create_public_order(text, text, text, jsonb),
  public.get_public_catalog(boolean), public.get_public_config(text), public.track_public_order(text, text)
  from public, anon, authenticated;

grant execute on function public.is_rooh_admin() to authenticated;
grant execute on function public.create_public_order(text, text, text, jsonb),
  public.get_public_catalog(boolean), public.get_public_config(text), public.track_public_order(text, text)
  to anon, authenticated;

create policy rou7_admin_product_images on storage.objects
  for all to authenticated
  using (bucket_id = 'products' and (select public.is_rooh_admin()))
  with check (bucket_id = 'products' and (select public.is_rooh_admin()));

do $$
declare
  table_name text;
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    foreach table_name in array array['products', 'orders'] loop
      if not exists (
        select 1 from pg_catalog.pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = table_name
      ) then
        execute format('alter publication supabase_realtime add table public.%I', table_name);
      end if;
    end loop;
  end if;
end $$;
