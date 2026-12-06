-- Customer accounts order linking, real-time inbox messaging, and isolated customer Web Push.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '20s';

create schema if not exists rou7_notify;
revoke all on schema rou7_notify from public, anon, authenticated;

-- 1. Optional customer ownership on public.orders (preserve rou7_admin_orders RLS on public.orders)
alter table public.orders
  add column if not exists user_id uuid references auth.users(id) on delete set null;

create index if not exists orders_user_id_idx
  on public.orders (user_id)
  where user_id is not null;

-- 2. Private helpers in rou7_notify (unexposed schema)
create or replace function rou7_notify.is_admin_jwt()
returns boolean
language sql
stable
set search_path = ''
as $$
  select
    coalesce(lower(auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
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

create or replace function rou7_notify.is_confirmed_customer(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_uid is not null and exists (
    select 1
    from auth.users u
    where u.id = p_uid
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
      and u.email_confirmed_at is not null
      and coalesce(u.is_anonymous, false) is false
      and lower(coalesce(u.raw_app_meta_data ->> 'role', '')) <> 'admin'
      and not exists (
        select 1
        from jsonb_array_elements_text(
          case when jsonb_typeof(u.raw_app_meta_data -> 'roles') = 'array'
               then u.raw_app_meta_data -> 'roles'
               else '[]'::jsonb end
        ) as role_entry(name)
        where lower(role_entry.name) = 'admin'
      )
  );
$$;

create or replace function rou7_notify.normalize_egyptian_phone(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when d ~ '^(0020|20)1[0125][0-9]{8}$' then regexp_replace(d, '^(0020|20)', '0')
    else d
  end
  from (
    select regexp_replace(
      translate(coalesce(p_phone, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
      '[^0-9]',
      '',
      'g'
    ) as d
  ) norm;
$$;

create or replace function rou7_notify.deleted_order_refs()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select case
        when jsonb_typeof(public.rooh_safe_jsonb(p.notes) -> 'deleted') = 'array'
          then public.rooh_safe_jsonb(p.notes) -> 'deleted'
        else '[]'::jsonb
      end
      from public.products p
      where p.name = '__system_orders_meta__'
      limit 1
    ),
    '[]'::jsonb
  );
$$;

-- 3. Preserve create_public_order(text, text, text, jsonb) pricing/stock logic verbatim + bind verified customer user_id
create or replace function public.create_public_order(
  p_customer_name text,
  p_phone text,
  p_address text,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
DECLARE
  v_name text := btrim(coalesce(p_customer_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_address text := btrim(coalesce(p_address, ''));
  v_phone_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');

  v_has_stock_col boolean := false;
  v_campaign jsonb := '{}'::jsonb;
  v_is_global_active boolean := false;
  v_global_pct numeric := 0;
  v_global_scope text := 'only_no_custom';
  v_spotlight_active boolean := false;
  v_spotlight_id text := '';
  v_spotlight_price numeric := 0;
  v_first_avail_id text := '';

  v_item jsonb;
  v_qty numeric;
  v_qty_int int;
  v_is_box boolean;
  v_tier_id int;
  v_tier_max int;
  v_tier_price numeric;
  v_tier_name text;
  v_tier_latin text;
  v_perfume_ids jsonb;
  v_perfume_id text;
  v_box_names text[];
  v_card_msg text;

  v_prod_id text;
  v_prod_row record;
  v_prod_json jsonb;
  v_notes_json jsonb;
  v_selected_size text;
  v_sizes jsonb;
  v_size_elem jsonb;
  v_matched_size jsonb;

  v_orig_price numeric;
  v_raw_sale numeric;
  v_unit_price numeric;
  v_global_calc numeric;
  v_stock_raw text;
  v_stock_int int;
  v_new_stock int;
  v_new_in_stock boolean;
  v_new_notes text;

  v_total numeric := 0;
  v_order_items jsonb := '[]'::jsonb;
  v_order_number text;
  v_customer_id uuid := NULL;
BEGIN
  -- Input validation
  IF length(v_name) < 2 OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'INVALID_CUSTOMER_NAME';
  END IF;
  IF length(v_phone_digits) < 7 OR length(v_phone_digits) > 20 THEN
    RAISE EXCEPTION 'INVALID_PHONE';
  END IF;
  IF length(v_address) < 4 OR length(v_address) > 400 THEN
    RAISE EXCEPTION 'INVALID_ADDRESS';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_ITEMS';
  END IF;
  IF jsonb_array_length(p_items) < 1 OR jsonb_array_length(p_items) > 25 THEN
    RAISE EXCEPTION 'INVALID_ITEM_COUNT';
  END IF;

  -- Detect optional stock_quantity column once
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'stock_quantity'
  ) INTO v_has_stock_col;

  -- Load authoritative campaign/spotlight config from server
  SELECT public.rooh_safe_jsonb(p.notes)
  INTO v_campaign
  FROM public.products p
  WHERE p.name = '__system_announcements__'
  LIMIT 1;

  v_campaign := coalesce(v_campaign, '{}'::jsonb);
  v_is_global_active := coalesce((v_campaign ->> 'storewide_discount_active')::boolean, false);
  IF coalesce(v_campaign ->> 'storewide_discount_percent', '') ~ '^[0-9]+(\.[0-9]+)?$' THEN
    v_global_pct := (v_campaign ->> 'storewide_discount_percent')::numeric;
  END IF;
  IF v_global_pct < 0 OR v_global_pct >= 100 THEN
    v_global_pct := 0;
  END IF;
  v_global_scope := coalesce(nullif(v_campaign ->> 'storewide_discount_scope', ''), 'only_no_custom');
  v_spotlight_active := coalesce((v_campaign ->> 'spotlight_active')::boolean, true);
  v_spotlight_id := coalesce(v_campaign ->> 'spotlight_perfume_id', '');
  IF coalesce(v_campaign ->> 'spotlight_price', '') ~ '^[0-9]+(\.[0-9]+)?$' THEN
    v_spotlight_price := (v_campaign ->> 'spotlight_price')::numeric;
  END IF;

  SELECT p.id::text
  INTO v_first_avail_id
  FROM public.products p
  WHERE p.name NOT IN ('__system_announcements__', '__system_brands__', '__system_orders_meta__')
    AND p.in_stock IS DISTINCT FROM false
  ORDER BY p.sort_order ASC NULLS LAST, p.created_at DESC NULLS LAST
  LIMIT 1;

  IF v_spotlight_id = '' THEN
    v_spotlight_id := coalesce(v_first_avail_id, '');
  END IF;

  -- Compute authoritative prices & lock/validate inventory per cart item
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'INVALID_ITEM_OBJECT';
    END IF;

    -- Strict integer quantity check (rejects 0, negatives, fractions like 0.5, huge values)
    IF jsonb_typeof(v_item -> 'qty') <> 'number' THEN
      RAISE EXCEPTION 'INVALID_QUANTITY';
    END IF;
    v_qty := (v_item ->> 'qty')::numeric;
    IF v_qty <> floor(v_qty) OR v_qty < 1 OR v_qty > 50 THEN
      RAISE EXCEPTION 'INVALID_QUANTITY';
    END IF;
    v_qty_int := v_qty::int;

    v_is_box := coalesce((v_item ->> 'is_custom_box')::boolean, false);

    IF v_is_box THEN
      -- Custom Gift Box: resolve authoritative server tier price
      IF coalesce(v_item ->> 'tier_id', '') !~ '^[0-9]+$' THEN
        RAISE EXCEPTION 'INVALID_GIFT_TIER';
      END IF;
      v_tier_id := (v_item ->> 'tier_id')::int;
      IF v_tier_id = 2 THEN
        v_tier_max := 2; v_tier_price := 2800;
        v_tier_name := 'بوكس الثنائيات الملكي (عطرين ٥٠ مل)';
        v_tier_latin := 'Royal Duo Box (2 Perfumes 50ml)';
      ELSIF v_tier_id = 3 THEN
        v_tier_max := 3; v_tier_price := 3900;
        v_tier_name := 'بوكس الترويكا الملكي (٣ عطور ٥٠ مل)';
        v_tier_latin := 'Elite Trio Box (3 Perfumes 50ml)';
      ELSIF v_tier_id = 4 THEN
        v_tier_max := 4; v_tier_price := 4900;
        v_tier_name := 'بوكس النخبة الملكي (٤ عطور ٥٠ مل)';
        v_tier_latin := 'Masterpiece Box (4 Perfumes 50ml)';
      ELSE
        RAISE EXCEPTION 'INVALID_GIFT_TIER';
      END IF;

      v_perfume_ids := v_item -> 'perfume_ids';
      IF v_perfume_ids IS NULL OR jsonb_typeof(v_perfume_ids) <> 'array' OR jsonb_array_length(v_perfume_ids) <> v_tier_max THEN
        RAISE EXCEPTION 'INVALID_GIFT_PERFUMES';
      END IF;

      v_box_names := ARRAY[]::text[];
      FOR v_perfume_id IN SELECT value FROM jsonb_array_elements_text(v_perfume_ids)
      LOOP
        SELECT p.id::text AS id_text, p.name, p.in_stock
        INTO v_prod_row
        FROM public.products p
        WHERE p.id::text = v_perfume_id
          AND p.name NOT IN ('__system_announcements__', '__system_brands__', '__system_orders_meta__')
        FOR UPDATE;

        IF NOT FOUND OR v_prod_row.in_stock IS FALSE THEN
          RAISE EXCEPTION 'INVALID_GIFT_PRODUCT';
        END IF;
        v_box_names := array_append(v_box_names, v_prod_row.name);
      END LOOP;

      v_card_msg := left(btrim(coalesce(v_item ->> 'card_message', '')), 300);
      v_total := v_total + (v_tier_price * v_qty_int);
      v_order_items := v_order_items || jsonb_build_array(jsonb_build_object(
        'id', 'gift_tier_' || v_tier_id::text,
        'name', v_tier_name,
        'latin', v_tier_latin,
        'price', v_tier_price,
        'qty', v_qty_int,
        'is_custom_box', true,
        'tier_id', v_tier_id,
        'perfume_ids', v_perfume_ids,
        'box_items', to_jsonb(v_box_names),
        'card_message', v_card_msg
      ));

    ELSE
      -- Standard Fragrance / Multi-Size Item
      v_prod_id := btrim(coalesce(v_item ->> 'product_id', v_item ->> 'id', ''));
      IF v_prod_id = '' THEN
        RAISE EXCEPTION 'INVALID_PRODUCT';
      END IF;

      SELECT p.id::text AS id_text, p.name, p.latin, p.price, p.in_stock, p.notes, to_jsonb(p) AS p_json
      INTO v_prod_row
      FROM public.products p
      WHERE p.id::text = v_prod_id
        AND p.name NOT IN ('__system_announcements__', '__system_brands__', '__system_orders_meta__')
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_PRODUCT';
      END IF;
      IF v_prod_row.in_stock IS FALSE THEN
        RAISE EXCEPTION 'NOT_IN_STOCK';
      END IF;

      v_prod_json := coalesce(v_prod_row.p_json, '{}'::jsonb);
      v_notes_json := public.rooh_safe_jsonb(v_prod_row.notes);
      v_selected_size := nullif(btrim(coalesce(v_item ->> 'selected_size', v_item ->> 'selectedSize', '')), '');

      -- Resolve sizes array safely (top-level column or packed inside notes)
      v_sizes := CASE
        WHEN jsonb_typeof(v_prod_json -> 'sizes') = 'array' AND jsonb_array_length(v_prod_json -> 'sizes') > 0
          THEN v_prod_json -> 'sizes'
        WHEN jsonb_typeof(v_notes_json -> 'sizes') = 'array' AND jsonb_array_length(v_notes_json -> 'sizes') > 0
          THEN v_notes_json -> 'sizes'
        ELSE '[]'::jsonb
      END;

      v_matched_size := NULL;
      IF v_selected_size IS NOT NULL AND jsonb_array_length(v_sizes) > 0 THEN
        FOR v_size_elem IN SELECT * FROM jsonb_array_elements(v_sizes)
        LOOP
          IF lower(btrim(coalesce(v_size_elem ->> 'size', ''))) = lower(v_selected_size) THEN
            v_matched_size := v_size_elem;
            v_selected_size := v_size_elem ->> 'size';
            EXIT;
          END IF;
        END LOOP;
        IF v_matched_size IS NULL THEN
          RAISE EXCEPTION 'INVALID_SIZE';
        END IF;
      ELSIF v_selected_size IS NULL AND jsonb_array_length(v_sizes) > 0 THEN
        v_matched_size := v_sizes -> 0;
        v_selected_size := v_matched_size ->> 'size';
      END IF;

      -- Determine original & sale prices identically to storefront pricing engine
      IF v_matched_size IS NOT NULL AND coalesce(v_matched_size ->> 'price', '') ~ '^[0-9]+(\.[0-9]+)?$' THEN
        v_orig_price := (v_matched_size ->> 'price')::numeric;
        IF coalesce(v_matched_size ->> 'sale_price', '') ~ '^[0-9]+(\.[0-9]+)?$' THEN
          v_raw_sale := (v_matched_size ->> 'sale_price')::numeric;
        ELSE
          v_raw_sale := NULL;
        END IF;
      ELSE
        v_orig_price := coalesce(v_prod_row.price, 0);
        IF coalesce(v_prod_json ->> 'sale_price', v_notes_json ->> 'sale_price', '') ~ '^[0-9]+(\.[0-9]+)?$' THEN
          v_raw_sale := coalesce(v_prod_json ->> 'sale_price', v_notes_json ->> 'sale_price')::numeric;
        ELSE
          v_raw_sale := NULL;
        END IF;
      END IF;

      v_unit_price := v_orig_price;
      IF v_raw_sale IS NOT NULL AND v_raw_sale > 0 AND v_raw_sale < v_orig_price THEN
        IF v_is_global_active AND v_global_pct > 0 AND v_global_scope = 'all' THEN
          v_global_calc := round(v_orig_price * (1 - v_global_pct / 100.0));
          IF v_global_calc < v_raw_sale THEN
            v_unit_price := v_global_calc;
          ELSE
            v_unit_price := v_raw_sale;
          END IF;
        ELSE
          v_unit_price := v_raw_sale;
        END IF;
      ELSIF v_is_global_active AND v_global_pct > 0 THEN
        v_unit_price := round(v_orig_price * (1 - v_global_pct / 100.0));
      END IF;

      -- Apply active Daily Spotlight offer price if product is currently spotlighted
      IF v_spotlight_active AND v_prod_row.id_text = v_spotlight_id AND v_spotlight_price > 0 AND v_spotlight_price < v_orig_price THEN
        IF v_matched_size IS NULL OR lower(coalesce(v_selected_size, '')) = lower(coalesce((v_sizes -> 0 ->> 'size'), '')) THEN
          v_unit_price := v_spotlight_price;
        END IF;
      END IF;

      IF v_unit_price IS NULL OR v_unit_price <= 0 THEN
        RAISE EXCEPTION 'INVALID_PRODUCT_PRICE';
      END IF;

      -- Check & atomically decrement inventory if stock_quantity is tracked
      v_stock_raw := coalesce(
        nullif(btrim(coalesce(v_prod_json ->> 'stock_quantity', '')), ''),
        nullif(btrim(coalesce(v_notes_json ->> 'stock_quantity', '')), '')
      );
      IF v_stock_raw IS NOT NULL AND v_stock_raw ~ '^-?[0-9]+$' THEN
        v_stock_int := v_stock_raw::int;
        IF v_stock_int < v_qty_int THEN
          RAISE EXCEPTION 'INSUFFICIENT_STOCK';
        END IF;
        v_new_stock := v_stock_int - v_qty_int;
        v_new_in_stock := (v_new_stock > 0);
        v_new_notes := CASE
          WHEN jsonb_typeof(v_notes_json) = 'object' AND v_prod_row.notes IS NOT NULL AND left(btrim(v_prod_row.notes), 1) = '{'
            THEN jsonb_set(v_notes_json, '{stock_quantity}', to_jsonb(v_new_stock))::text
          ELSE v_prod_row.notes
        END;

        IF v_has_stock_col THEN
          EXECUTE 'UPDATE public.products SET stock_quantity = $1, in_stock = $2, notes = $3 WHERE id::text = $4'
          USING v_new_stock, v_new_in_stock, v_new_notes, v_prod_row.id_text;
        ELSE
          UPDATE public.products
          SET in_stock = v_new_in_stock,
              notes = v_new_notes
          WHERE id::text = v_prod_row.id_text;
        END IF;
      END IF;

      v_total := v_total + (v_unit_price * v_qty_int);
      v_order_items := v_order_items || jsonb_build_array(jsonb_build_object(
        'id', v_prod_row.id_text,
        'name', v_prod_row.name,
        'latin', v_prod_row.latin,
        'price', v_unit_price,
        'qty', v_qty_int,
        'selectedSize', v_selected_size
      ));
    END IF;
  END LOOP;

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'INVALID_ORDER_TOTAL';
  END IF;

  IF auth.uid() IS NOT NULL
     AND NOT rou7_notify.is_admin_jwt()
     AND rou7_notify.is_confirmed_customer(auth.uid()) THEN
    v_customer_id := auth.uid();
  END IF;

  v_order_number := public.rooh_generate_order_number();

  -- Always enforce status = 'pending' regardless of caller
  INSERT INTO public.orders (order_number, customer_name, phone, address, items, total, status, user_id)
  VALUES (v_order_number, v_name, v_phone, v_address, v_order_items, v_total, 'pending', v_customer_id);

  RETURN jsonb_build_object(
    'order_number', v_order_number,
    'status', 'pending',
    'total', v_total,
    'items', v_order_items
  );
END;
$$;

-- 4. Preserve rooh_begin_bosta_checkout verbatim + suppress duplicate confirmation status message
create or replace function public.rooh_begin_bosta_checkout(
  p_secret text,
  p_request_id uuid,
  p_source text,
  p_order jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing public.orders%rowtype;
  receipt jsonb;
  customer_hash text;
  whatsapp_language text;
begin
  if not public.rooh_bosta_checkout_status(p_secret) then raise exception 'CHECKOUT_SHIPPING_DISABLED'; end if;
  if p_request_id is null or p_source is null or p_source !~ '^[0-9a-f]{64}$' then raise exception 'INVALID_REQUEST'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 410));
  select o.* into existing from rou7_shipping.checkout_requests r
    join public.orders o on o.order_number = r.order_number where r.request_id = p_request_id;
  if found then
    return jsonb_build_object('order_number', existing.order_number, 'total', existing.total,
      'trackingNumber', existing.bosta_tracking_number, 'shipping_fee', existing.bosta_checkout_fee);
  end if;
  if p_order is null then return null; end if;
  if not coalesce(p_order->>'phone', '') ~ '^01[0125][0-9]{8}$' then raise exception 'INVALID_PHONE'; end if;
  if coalesce((p_order->>'fee')::numeric, -1) < 0 then raise exception 'INVALID_COD'; end if;
  customer_hash := encode(sha256(convert_to(p_secret || ':' || (p_order->>'phone'), 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(p_source, 411));
  perform pg_advisory_xact_lock(hashtextextended(customer_hash, 412));
  if (select count(*) from rou7_shipping.checkout_requests r
        where r.source_hash = p_source and r.created_at > now() - interval '10 minutes') >= 5
    or (select count(*) from rou7_shipping.checkout_requests r
        where r.phone_hash = customer_hash and r.created_at > now() - interval '1 hour') >= 3 then
    raise exception 'RATE_LIMITED';
  end if;

  receipt := public.create_public_order(p_order->>'name', p_order->>'phone', p_order->>'address', p_order->'items');
  if (receipt->>'total')::numeric is distinct from (p_order->>'subtotal')::numeric then
    raise exception 'CHECKOUT_TOTAL_CHANGED';
  end if;
  if p_order->>'whatsapp_language' in ('ar', 'en_US') then
    whatsapp_language := p_order->>'whatsapp_language';
  end if;
  perform set_config('rou7.skip_auto_status_msg', '1', true);
  update public.orders set status = 'confirmed', bosta_state = 'creating', bosta_checkout_fee = (p_order->>'fee')::numeric,
    whatsapp_confirmation_language = whatsapp_language,
    whatsapp_confirmation_state = case when whatsapp_language is not null then 'pending' end
    where order_number = receipt->>'order_number' and status = 'pending' returning * into existing;
  perform set_config('rou7.skip_auto_status_msg', '', true);
  if not found then raise exception 'SHIPPING_STORE_UNAVAILABLE'; end if;
  insert into rou7_shipping.checkout_requests(request_id, order_number, source_hash, phone_hash)
    values (p_request_id, existing.order_number, p_source, customer_hash);
  return jsonb_build_object('order_number', existing.order_number, 'total', existing.total, 'items', existing.items,
    'customer_name', existing.customer_name, 'phone', existing.phone, 'address', existing.address,
    'shipping_fee', existing.bosta_checkout_fee, 'reserved', true);
end;
$$;

-- 5. Customer inbox table + strict RLS + Realtime publication
create table if not exists public.customer_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  order_number text,
  category text not null check (category in ('order_update', 'support', 'promo', 'announcement')),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists customer_messages_user_created_idx
  on public.customer_messages (user_id, created_at desc);

create index if not exists customer_messages_user_unread_idx
  on public.customer_messages (user_id, created_at desc)
  where is_read = false;

create index if not exists customer_messages_order_id_idx
  on public.customer_messages (order_id);

alter table public.customer_messages enable row level security;

revoke all on public.customer_messages from public, anon, authenticated;
grant select, insert, update, delete on public.customer_messages to authenticated;

drop policy if exists rou7_customer_messages_select on public.customer_messages;
create policy rou7_customer_messages_select on public.customer_messages
  for select to authenticated
  using ((select auth.uid()) = user_id or (select public.is_rooh_admin()));

drop policy if exists rou7_customer_messages_insert on public.customer_messages;
create policy rou7_customer_messages_insert on public.customer_messages
  for insert to authenticated
  with check ((select public.is_rooh_admin()));

drop policy if exists rou7_customer_messages_update on public.customer_messages;
create policy rou7_customer_messages_update on public.customer_messages
  for update to authenticated
  using ((select public.is_rooh_admin()))
  with check ((select public.is_rooh_admin()));

drop policy if exists rou7_customer_messages_delete on public.customer_messages;
create policy rou7_customer_messages_delete on public.customer_messages
  for delete to authenticated
  using ((select public.is_rooh_admin()));

do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'customer_messages'
     ) then
    alter publication supabase_realtime add table public.customer_messages;
  end if;
end $$;

-- 6. Automated order status message triggers on public.orders
create or replace function rou7_notify.on_order_insert_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_num text := nullif(btrim(new.order_number), '');
  v_order_ref text := coalesce(v_order_num, new.id::text);
begin
  if new.user_id is null then
    return new;
  end if;

  insert into public.customer_messages (
    user_id, order_id, order_number, category, title, body
  )
  values (
    new.user_id,
    new.id,
    v_order_num,
    'order_update',
    left('تم استلام طلبك ' || v_order_ref, 160),
    left('تم تسجيل طلبك رقم ' || v_order_ref || ' بنجاح، وسنوافيك هنا بكل تحديثات التجهيز والشحن أولاً بأول.', 2000)
  );

  return new;
end;
$$;

create or replace function rou7_notify.on_order_update_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_num text := nullif(btrim(new.order_number), '');
  v_order_ref text := coalesce(v_order_num, new.id::text);
  v_tracking text := nullif(btrim(new.bosta_tracking_number), '');
  v_old_tracking text := nullif(btrim(old.bosta_tracking_number), '');
  v_title text;
  v_body text;
begin
  if new.user_id is null then
    return new;
  end if;

  if old.status is distinct from new.status
     and coalesce(current_setting('rou7.skip_auto_status_msg', true), '') <> '1' then
    case new.status
      when 'confirmed' then
        v_title := 'تم تأكيد طلبك ' || v_order_ref;
        v_body := 'تم تأكيد طلبك رقم ' || v_order_ref || ' وجارٍ تجهيزه للشحن.'
          || case when v_tracking is not null then ' رقم التتبع: ' || v_tracking else '' end;
      when 'shipped' then
        v_title := 'تم شحن طلبك ' || v_order_ref;
        v_body := 'خرج طلبك رقم ' || v_order_ref || ' مع شركة الشحن وهو في الطريق إليك.'
          || case when v_tracking is not null then ' رقم التتبع: ' || v_tracking else '' end;
      when 'delivered' then
        v_title := 'تم تسليم طلبك ' || v_order_ref;
        v_body := 'تم تسليم طلبك رقم ' || v_order_ref || ' بنجاح. نتمنى لك تجربة عطرية مميزة مع رُوح.';
      when 'cancelled' then
        v_title := 'تم إلغاء طلبك ' || v_order_ref;
        v_body := 'تم إلغاء الطلب رقم ' || v_order_ref || '. إذا كان لديك أي استفسار يمكنك مراسلتنا.';
      else
        v_title := null;
        v_body := null;
    end case;

    if v_title is not null and v_body is not null then
      insert into public.customer_messages (
        user_id, order_id, order_number, category, title, body
      )
      values (
        new.user_id, new.id, v_order_num, 'order_update', left(v_title, 160), left(v_body, 2000)
      );
    end if;

  elsif old.status is not distinct from new.status
     and v_tracking is not null
     and v_tracking is distinct from v_old_tracking then
    insert into public.customer_messages (
      user_id, order_id, order_number, category, title, body
    )
    values (
      new.user_id,
      new.id,
      v_order_num,
      'order_update',
      left('تم إصدار بوليصة الشحن لطلبك ' || v_order_ref, 160),
      left('تم إصدار بوليصة الشحن لطلبك رقم ' || v_order_ref || '. رقم التتبع: ' || v_tracking, 2000)
    );
  end if;

  return new;
end;
$$;

drop trigger if exists rou7_customer_order_insert_msg on public.orders;
create trigger rou7_customer_order_insert_msg
  after insert on public.orders
  for each row
  when (new.user_id is not null)
  execute function rou7_notify.on_order_insert_message();

drop trigger if exists rou7_customer_order_update_msg on public.orders;
create trigger rou7_customer_order_update_msg
  after update of status, bosta_tracking_number on public.orders
  for each row
  when (new.user_id is not null)
  execute function rou7_notify.on_order_update_message();

-- 7. Customer RPCs
create or replace function public.get_customer_orders()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_deleted jsonb;
begin
  if v_uid is null or rou7_notify.is_admin_jwt() or not rou7_notify.is_confirmed_customer(v_uid) then
    raise exception 'UNAUTHORIZED';
  end if;

  v_deleted := rou7_notify.deleted_order_refs();

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', o.id,
          'order_number', o.order_number,
          'status', coalesce(nullif(o.status, ''), 'pending'),
          'items', coalesce(o.items, '[]'::jsonb),
          'total', o.total,
          'created_at', o.created_at,
          'bosta_state', o.bosta_state,
          'bosta_tracking_number', o.bosta_tracking_number,
          'bosta_checkout_fee', o.bosta_checkout_fee,
          'customer_name', o.customer_name,
          'phone', o.phone,
          'address', o.address
        )
        order by o.created_at desc nulls last, o.id desc
      )
      from public.orders o
      where o.user_id = v_uid
        and not (v_deleted @> to_jsonb(array[o.id::text]))
        and (o.order_number is null or not (v_deleted @> to_jsonb(array[o.order_number])))
    ),
    '[]'::jsonb
  );
end;
$$;

create table if not exists rou7_notify.claim_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  attempted_at timestamptz not null default now()
);

create index if not exists rou7_claim_attempts_user_time_idx
  on rou7_notify.claim_attempts (user_id, attempted_at desc);

alter table rou7_notify.claim_attempts enable row level security;

create or replace function public.claim_customer_order(p_order_number text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order_num text;
  v_phone text;
  v_deleted jsonb;
  v_order record;
begin
  if v_uid is null or rou7_notify.is_admin_jwt() or not rou7_notify.is_confirmed_customer(v_uid) then
    raise exception 'UNAUTHORIZED';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 911));

  delete from rou7_notify.claim_attempts
  where attempted_at < now() - interval '1 day';

  if (
    select count(*)
    from rou7_notify.claim_attempts a
    where a.user_id = v_uid
      and a.attempted_at > now() - interval '15 minutes'
  ) >= 10 then
    raise exception 'RATE_LIMITED';
  end if;

  insert into rou7_notify.claim_attempts (user_id) values (v_uid);

  v_order_num := regexp_replace(
    upper(btrim(translate(coalesce(p_order_number, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'))),
    '^#+',
    ''
  );
  v_phone := rou7_notify.normalize_egyptian_phone(p_phone);

  if v_order_num !~ '^RO-[A-Z0-9]{4,16}$' or v_phone !~ '^01[0125][0-9]{8}$' then
    return jsonb_build_object('linked', false);
  end if;

  v_deleted := rou7_notify.deleted_order_refs();

  select o.id, o.order_number, o.phone, o.user_id
  into v_order
  from public.orders o
  where upper(btrim(o.order_number)) = v_order_num
  limit 1
  for update;

  if not found then
    return jsonb_build_object('linked', false);
  end if;

  if v_deleted @> to_jsonb(array[v_order.id::text])
     or (v_order.order_number is not null and v_deleted @> to_jsonb(array[v_order.order_number])) then
    return jsonb_build_object('linked', false);
  end if;

  if v_order.user_id is not null then
    return jsonb_build_object('linked', false);
  end if;

  if rou7_notify.normalize_egyptian_phone(v_order.phone) <> v_phone then
    return jsonb_build_object('linked', false);
  end if;

  update public.orders
  set user_id = v_uid
  where id = v_order.id
    and user_id is null;

  if not found then
    return jsonb_build_object('linked', false);
  end if;

  insert into public.customer_messages (
    user_id, order_id, order_number, category, title, body
  )
  values (
    v_uid,
    v_order.id,
    nullif(btrim(v_order.order_number), ''),
    'order_update',
    left('تم ربط الطلب ' || v_order.order_number || ' بحسابك', 160),
    left('تم ربط طلبك رقم ' || v_order.order_number || ' بحسابك بنجاح. يمكنك متابعة حالته وتفاصيل الشحن من قائمة طلباتك.', 2000)
  );

  return jsonb_build_object('linked', true, 'order_number', v_order.order_number);
end;
$$;

create or replace function public.mark_customer_messages_read(p_message_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer := 0;
begin
  if v_uid is null or rou7_notify.is_admin_jwt() or not rou7_notify.is_confirmed_customer(v_uid) then
    raise exception 'UNAUTHORIZED';
  end if;

  update public.customer_messages
  set is_read = true,
      read_at = now()
  where user_id = v_uid
    and is_read = false
    and (p_message_ids is null or id = any(p_message_ids));

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 8. Admin messaging RPCs
create or replace function public.rooh_admin_list_customers()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
$$;

create or replace function public.rooh_admin_send_customer_message(
  p_user_id uuid default null,
  p_broadcast boolean default false,
  p_order_id uuid default null,
  p_category text default null,
  p_title text default null,
  p_body text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_order record;
  v_order_id uuid := null;
  v_order_number text := null;
  v_user_ids uuid[];
begin
  if not public.is_rooh_admin() then
    raise exception 'ADMIN_REQUIRED';
  end if;

  if p_category is null or p_category not in ('order_update', 'support', 'promo', 'announcement') then
    raise exception 'INVALID_CATEGORY';
  end if;

  if char_length(v_title) < 1 or char_length(v_title) > 160 then
    raise exception 'INVALID_TITLE';
  end if;

  if char_length(v_body) < 1 or char_length(v_body) > 2000 then
    raise exception 'INVALID_BODY';
  end if;

  if coalesce(p_broadcast, false) then
    with inserted as (
      insert into public.customer_messages (user_id, order_id, order_number, category, title, body)
      select u.id, null, null, p_category, v_title, v_body
      from auth.users u
      where rou7_notify.is_confirmed_customer(u.id)
      returning user_id
    )
    select array_agg(user_id) into v_user_ids from inserted;

    return jsonb_build_object(
      'sent', coalesce(array_length(v_user_ids, 1), 0),
      'userIds', to_jsonb(coalesce(v_user_ids, '{}'::uuid[]))
    );
  end if;

  if p_user_id is null or not rou7_notify.is_confirmed_customer(p_user_id) then
    raise exception 'INVALID_RECIPIENT';
  end if;

  if p_order_id is not null then
    select o.id, o.order_number, o.user_id
    into v_order
    from public.orders o
    where o.id = p_order_id;

    if not found or (v_order.user_id is not null and v_order.user_id <> p_user_id) then
      raise exception 'INVALID_ORDER';
    end if;

    v_order_id := v_order.id;
    v_order_number := nullif(btrim(v_order.order_number), '');
  end if;

  insert into public.customer_messages (user_id, order_id, order_number, category, title, body)
  values (p_user_id, v_order_id, v_order_number, p_category, v_title, v_body);

  return jsonb_build_object(
    'sent', 1,
    'userIds', jsonb_build_array(p_user_id)
  );
end;
$$;

-- 9. Isolated customer Web Push table & RPCs
create table if not exists rou7_notify.customer_devices (
  endpoint text primary key check (length(endpoint) between 1 and 2048),
  user_id uuid not null references auth.users(id) on delete cascade,
  keys jsonb not null,
  language text not null default 'ar' check (language in ('ar', 'en')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists rou7_customer_devices_user_updated_idx
  on rou7_notify.customer_devices (user_id, updated_at desc, endpoint);

alter table rou7_notify.customer_devices enable row level security;
revoke all on rou7_notify.customer_devices from public, anon, authenticated;

create or replace function public.rooh_save_customer_push(
  p_endpoint text,
  p_keys jsonb,
  p_language text default 'ar'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_lang text;
begin
  if v_uid is null or rou7_notify.is_admin_jwt() or not rou7_notify.is_confirmed_customer(v_uid) then
    raise exception 'UNAUTHORIZED';
  end if;

  if p_endpoint is null or length(p_endpoint) > 2048 or p_endpoint not like 'https://%'
     or coalesce(p_keys ->> 'p256dh', '') !~ '^[A-Za-z0-9_-]{87}$'
     or coalesce(p_keys ->> 'auth', '') !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception 'INVALID_SUBSCRIPTION';
  end if;

  v_lang := coalesce(nullif(btrim(p_language), ''), 'ar');
  if v_lang not in ('ar', 'en') then
    raise exception 'INVALID_LANGUAGE';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 822));

  insert into rou7_notify.customer_devices (endpoint, user_id, keys, language)
  values (
    p_endpoint,
    v_uid,
    jsonb_build_object('p256dh', p_keys ->> 'p256dh', 'auth', p_keys ->> 'auth'),
    v_lang
  )
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        keys = excluded.keys,
        language = excluded.language,
        updated_at = now();

  delete from rou7_notify.customer_devices d
  where d.endpoint in (
    select endpoint
    from rou7_notify.customer_devices
    where user_id = v_uid
    order by updated_at desc, endpoint
    offset 10
  );

  return true;
end;
$$;

create or replace function public.rooh_remove_customer_push(p_endpoint text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or rou7_notify.is_admin_jwt() or not rou7_notify.is_confirmed_customer(v_uid) then
    raise exception 'UNAUTHORIZED';
  end if;

  delete from rou7_notify.customer_devices
  where endpoint = p_endpoint
    and user_id = v_uid;

  return true;
end;
$$;

create or replace function public.rooh_get_customer_push_targets(
  p_secret text,
  p_user_id uuid default null,
  p_broadcast boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform rou7_notify.require_server(p_secret);

  if coalesce(p_broadcast, false) then
    return coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'endpoint', d.endpoint,
            'keys', d.keys,
            'language', d.language
          )
        )
        from rou7_notify.customer_devices d
        where rou7_notify.is_confirmed_customer(d.user_id)
      ),
      '[]'::jsonb
    );
  end if;

  if p_user_id is null then
    return '[]'::jsonb;
  end if;

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'endpoint', d.endpoint,
          'keys', d.keys,
          'language', d.language
        )
      )
      from rou7_notify.customer_devices d
      where d.user_id = p_user_id
        and rou7_notify.is_confirmed_customer(d.user_id)
    ),
    '[]'::jsonb
  );
end;
$$;

create or replace function public.rooh_purge_stale_customer_push(
  p_secret text,
  p_endpoints text[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer := 0;
begin
  perform rou7_notify.require_server(p_secret);

  if p_endpoints is null or coalesce(array_length(p_endpoints, 1), 0) = 0 then
    return 0;
  end if;

  delete from rou7_notify.customer_devices
  where endpoint = any(p_endpoints);

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

-- 10. Explicit function execute privileges (PostgREST post-Oct-2026 rules)
revoke all on all functions in schema rou7_notify from public, anon, authenticated;

revoke all on function
  public.create_public_order(text, text, text, jsonb),
  public.rooh_begin_bosta_checkout(text, uuid, text, jsonb),
  public.get_customer_orders(),
  public.claim_customer_order(text, text),
  public.mark_customer_messages_read(uuid[]),
  public.rooh_admin_list_customers(),
  public.rooh_admin_send_customer_message(uuid, boolean, uuid, text, text, text),
  public.rooh_save_customer_push(text, jsonb, text),
  public.rooh_remove_customer_push(text),
  public.rooh_get_customer_push_targets(text, uuid, boolean),
  public.rooh_purge_stale_customer_push(text, text[])
  from public, anon, authenticated;

grant execute on function
  public.create_public_order(text, text, text, jsonb),
  public.rooh_begin_bosta_checkout(text, uuid, text, jsonb)
  to anon, authenticated;

grant execute on function
  public.get_customer_orders(),
  public.claim_customer_order(text, text),
  public.mark_customer_messages_read(uuid[]),
  public.rooh_admin_list_customers(),
  public.rooh_admin_send_customer_message(uuid, boolean, uuid, text, text, text),
  public.rooh_save_customer_push(text, jsonb, text),
  public.rooh_remove_customer_push(text),
  public.rooh_get_customer_push_targets(text, uuid, boolean),
  public.rooh_purge_stale_customer_push(text, text[])
  to authenticated;

commit;
