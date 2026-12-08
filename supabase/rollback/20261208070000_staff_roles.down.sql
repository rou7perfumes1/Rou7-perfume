-- Rollback of the staff roles migration. Run on the local DB with:
--   docker exec -i supabase_db_Rou7-perfume psql -U postgres -v ON_ERROR_STOP=1 < supabase/rollback/20261208070000_staff_roles.down.sql
-- Loses: the activity log. Roles stay in app_metadata; packer and support simply stop working, admins keep access.
begin;
do $$
declare t text;
begin
  foreach t in array array['orders', 'products', 'product_variants', 'brands', 'categories', 'coupons', 'shipping_rates',
                           'product_reviews', 'customer_messages', 'source_bottles', 'packaging_items', 'packaging_rules'] loop
    execute format('drop trigger if exists rou7_log_staff_change on public.%I', t);
  end loop;
end $$;
drop function if exists public.rooh_admin_set_staff_roles(text, text[]);
drop function if exists public.rooh_admin_list_staff();
drop function if exists public.rou7_log_staff_change();
drop table if exists public.admin_activity;
drop trigger if exists rou7_orders_staff_guard on public.orders;
drop function if exists public.rou7_orders_staff_guard();
drop policy if exists rou7_staff_orders_select on public.orders;
drop policy if exists rou7_staff_orders_update on public.orders;
drop policy if exists rou7_support_customer_messages_select on public.customer_messages;

-- Previous bodies, from the baseline.
create or replace function public.is_rooh_admin()
 returns boolean language sql stable set search_path to ''
as $function$
  select coalesce(auth.jwt() ->> 'aal' = 'aal2', false)
    and (
      coalesce(lower(auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
      or exists (
        select 1
        from jsonb_array_elements_text(
          case when jsonb_typeof(auth.jwt() -> 'app_metadata' -> 'roles') = 'array'
               then auth.jwt() -> 'app_metadata' -> 'roles'
               else '[]'::jsonb end
        ) role_entry(name)
        where lower(role_entry.name) = 'admin'
      )
    );
$function$;

create or replace function public.rooh_admin_list_customers()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_deleted jsonb;
begin
  if not public.is_rooh_admin() then
    raise exception 'ADMIN_REQUIRED';
  end if;

  v_deleted := rou7_notify.deleted_order_refs();

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', u.id,
          'email', u.email,
          'full_name', nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', '')), ''),
          'created_at', u.created_at,
          'last_sign_in_at', u.last_sign_in_at,
          'order_count', (
            select count(*)::int
            from public.orders o
            where o.user_id = u.id
              and not (v_deleted @> to_jsonb(array[o.id::text]))
              and (o.order_number is null or not (v_deleted @> to_jsonb(array[o.order_number])))
          ),
          'unread_count', (
            select count(*)::int
            from public.customer_messages m
            where m.user_id = u.id
              and m.is_read = false
          )
        )
        order by u.created_at desc nulls last, u.id
      )
      from auth.users u
      where rou7_notify.is_confirmed_customer(u.id)
    ),
    '[]'::jsonb
  );
end;
$function$;

drop function if exists public.rou7_is_staff();
drop function if exists public.rou7_has_role(text);
delete from supabase_migrations.schema_migrations where version = '20261208070000';
commit;
