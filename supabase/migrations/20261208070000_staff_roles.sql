-- Phase 4 part 11: staff roles and the activity log.
-- Roles live in auth.users.raw_app_meta_data.roles: admin, packer, support. admin can do everything.
-- The legacy {"role":"admin"} still means admin. Roles are read from auth.users, not from the JWT,
-- so removing a role takes effect on the next request, not when the token expires.
-- packer: orders list and packing list, status confirmed/packing -> packing/shipped.
-- support: orders and customers, status pending -> confirmed/cancelled, reads customer messages.
-- Rollback: supabase/rollback/20261208070000_staff_roles.down.sql

create or replace function public.rou7_has_role(p_role text)
 returns boolean language sql stable security definer set search_path to ''
as $function$
  select coalesce(auth.jwt() ->> 'aal' = 'aal2', false) and exists (
    select 1 from auth.users u
    where u.id = auth.uid()
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
      and (lower(coalesce(u.raw_app_meta_data ->> 'role', '')) = 'admin'
        or exists (
          select 1 from jsonb_array_elements_text(
            case when jsonb_typeof(u.raw_app_meta_data -> 'roles') = 'array' then u.raw_app_meta_data -> 'roles' else '[]'::jsonb end
          ) r(name)
          where lower(r.name) in ('admin', lower(p_role))))
  );
$function$;

-- Same name and callers as before; now backed by auth.users.
create or replace function public.is_rooh_admin()
 returns boolean language sql stable set search_path to ''
as $function$
  select public.rou7_has_role('admin');
$function$;

create or replace function public.rou7_is_staff()
 returns boolean language sql stable set search_path to ''
as $function$
  select public.rou7_has_role('packer') or public.rou7_has_role('support');
$function$;

revoke all on function public.rou7_has_role(text), public.rou7_is_staff() from public, anon;
grant execute on function public.rou7_has_role(text), public.rou7_is_staff() to authenticated;

-- Orders: packer and support read and change the status, nothing else.
create policy rou7_staff_orders_select on public.orders for select to authenticated using ((select public.rou7_is_staff()));
create policy rou7_staff_orders_update on public.orders for update to authenticated
  using ((select public.rou7_is_staff())) with check ((select public.rou7_is_staff()));

create or replace function public.rou7_orders_staff_guard()
 returns trigger language plpgsql set search_path to ''
as $function$
begin
  if auth.uid() is null or public.is_rooh_admin() or not public.rou7_is_staff() then return new; end if;
  if (to_jsonb(new) - 'status') is distinct from (to_jsonb(old) - 'status') then raise exception 'STAFF_FIELD_NOT_ALLOWED'; end if;
  if new.status is distinct from old.status and not (
       (public.rou7_has_role('packer') and old.status in ('confirmed', 'packing') and new.status in ('packing', 'shipped'))
    or (public.rou7_has_role('support') and old.status = 'pending' and new.status in ('confirmed', 'cancelled'))) then
    raise exception 'STAFF_STATUS_NOT_ALLOWED';
  end if;
  return new;
end;
$function$;
create trigger rou7_orders_staff_guard before update on public.orders for each row execute function public.rou7_orders_staff_guard();

-- Support: customers list and their messages (read only).
create policy rou7_support_customer_messages_select on public.customer_messages for select to authenticated
  using ((select public.rou7_has_role('support')));

create or replace function public.rooh_admin_list_customers()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_deleted jsonb;
begin
  if not public.rou7_has_role('support') then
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

-- Activity log: who changed what from the admin. Written only by triggers and functions here; read by admins.
create table public.admin_activity (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid,
  email text,
  action text not null,
  target text not null,
  target_id text,
  label text,
  details jsonb not null default '{}'::jsonb
);
comment on table public.admin_activity is 'Changes made by staff from the admin. Rows come from rou7_log_staff_change and rooh_admin_set_staff_roles.';
create index admin_activity_created_idx on public.admin_activity (created_at desc);
alter table public.admin_activity enable row level security;
create policy rou7_admin_activity_read on public.admin_activity for select to authenticated using ((select public.is_rooh_admin()));
revoke all on public.admin_activity from anon, authenticated;
grant select on public.admin_activity to authenticated;

create or replace function public.rou7_log_staff_change()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  r jsonb;
  o jsonb;
  v_changed text[];
  d jsonb := '{}'::jsonb;
begin
  -- Customers, Bosta and stock side effects of a status change are not staff edits.
  if v_uid is null or coalesce(current_setting('rou7.stock_tx', true), '') = '1' or not public.rou7_is_staff() then return null; end if;
  r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  if tg_op = 'UPDATE' then
    o := to_jsonb(old);
    select array_agg(n.key order by n.key) into v_changed from jsonb_each(r) n where n.value is distinct from o -> n.key;
    if v_changed is null then return null; end if;
    d := jsonb_build_object('changed', to_jsonb(v_changed));
    if 'status' = any(v_changed) then d := d || jsonb_build_object('from', o -> 'status', 'to', r -> 'status'); end if;
  end if;
  insert into public.admin_activity (user_id, email, action, target, target_id, label, details)
  values (v_uid, (select u.email from auth.users u where u.id = v_uid), lower(tg_op), tg_table_name,
          coalesce(r ->> 'id', r ->> 'city_id'),
          left(coalesce(r ->> 'order_number', r ->> 'code', r ->> 'name', r ->> 'city_name', r ->> 'author_name', r ->> 'title'), 120), d);
  return null;
end;
$function$;

do $$
declare t text;
begin
  foreach t in array array['orders', 'products', 'product_variants', 'brands', 'categories', 'coupons', 'shipping_rates',
                           'product_reviews', 'customer_messages', 'source_bottles', 'packaging_items', 'packaging_rules'] loop
    execute format('create trigger rou7_log_staff_change after insert or update or delete on public.%I for each row execute function public.rou7_log_staff_change()', t);
  end loop;
end $$;

-- Staff list and roles, for the admin's users page.
create or replace function public.rooh_admin_list_staff()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if not public.is_rooh_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  return coalesce((select jsonb_agg(x order by x.email) from (
    select u.email, u.last_sign_in_at,
      (select coalesce(jsonb_agg(distinct lower(r.name)), '[]'::jsonb) from (
         select jsonb_array_elements_text(case when jsonb_typeof(u.raw_app_meta_data -> 'roles') = 'array' then u.raw_app_meta_data -> 'roles' else '[]'::jsonb end)
         union all select 'admin' where lower(coalesce(u.raw_app_meta_data ->> 'role', '')) = 'admin') r(name)
       where lower(r.name) in ('admin', 'packer', 'support')) as roles,
      exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified') as has_totp,
      u.id = auth.uid() as is_me
    from auth.users u
    where u.deleted_at is null
      and (lower(coalesce(u.raw_app_meta_data ->> 'role', '')) = 'admin' or jsonb_typeof(u.raw_app_meta_data -> 'roles') = 'array')) x
    where jsonb_array_length(x.roles) > 0), '[]'::jsonb);
end;
$function$;

-- Gives an existing account (signed up and confirmed its email) its roles; an empty list removes it from staff.
create or replace function public.rooh_admin_set_staff_roles(p_email text, p_roles text[])
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
  u auth.users%rowtype;
  v_roles text[];
  v_before jsonb;
begin
  if not public.is_rooh_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  select coalesce(array_agg(distinct lower(btrim(r)) order by lower(btrim(r))), '{}') into v_roles from unnest(coalesce(p_roles, '{}')) r;
  if not v_roles <@ array['admin', 'packer', 'support'] then raise exception 'INVALID_ROLE'; end if;
  select * into u from auth.users where lower(email) = lower(btrim(coalesce(p_email, ''))) and deleted_at is null;
  if not found then raise exception 'USER_NOT_FOUND'; end if;
  if u.email_confirmed_at is null then raise exception 'EMAIL_NOT_CONFIRMED'; end if;
  if u.id = auth.uid() and not 'admin' = any(v_roles) then raise exception 'CANNOT_REMOVE_OWN_ADMIN'; end if;
  v_before := coalesce(u.raw_app_meta_data, '{}'::jsonb);
  update auth.users set
    raw_app_meta_data = (case when lower(coalesce(v_before ->> 'role', '')) = 'admin' then v_before - 'role' else v_before end) - 'roles'
      || case when cardinality(v_roles) > 0 then jsonb_build_object('roles', to_jsonb(v_roles)) else '{}'::jsonb end,
    updated_at = now()
  where id = u.id;
  insert into public.admin_activity (user_id, email, action, target, target_id, label, details)
  values (auth.uid(), (select x.email from auth.users x where x.id = auth.uid()), 'roles', 'users', u.id::text, u.email,
          jsonb_build_object('to', to_jsonb(v_roles)));
  return jsonb_build_object('email', u.email, 'roles', to_jsonb(v_roles));
end;
$function$;

revoke all on function public.rooh_admin_list_staff(), public.rooh_admin_set_staff_roles(text, text[]) from public, anon;
revoke all on function public.rou7_orders_staff_guard(), public.rou7_log_staff_change() from public, anon, authenticated;
grant execute on function public.rooh_admin_list_staff(), public.rooh_admin_set_staff_roles(text, text[]) to authenticated;
