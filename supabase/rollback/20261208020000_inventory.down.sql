-- Rollback of phase 2. Run on the local DB with:
--   docker exec -i supabase_db_Rou7-perfume psql -U postgres -v ON_ERROR_STOP=1 < supabase/rollback/20261208020000_inventory.down.sql
-- Loses: source bottles, packaging, stock movement history.
-- Orders in the new statuses are mapped back: packing -> confirmed, returned -> cancelled.
begin;
drop trigger if exists rou7_orders_stock on public.orders;
drop trigger if exists rou7_bottle_log on public.source_bottles;
drop trigger if exists rou7_packaging_log on public.packaging_items;
drop function if exists public.rooh_admin_variant_margins(uuid);
drop function if exists public.rooh_admin_inventory_alerts();
drop function if exists public.rou7_orders_stock_trigger();
drop function if exists public.rou7_bottle_log_trigger();
drop function if exists public.rou7_packaging_log_trigger();
drop function if exists public.rou7_restore_order_stock(uuid);
drop function if exists public.rou7_deduct_order_stock(uuid);
create or replace function public.get_public_catalog(p_in_stock_only boolean default true)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  SELECT COALESCE(
    jsonb_agg(clean_row ORDER BY sort_val ASC NULLS LAST, created_val DESC NULLS LAST),
    '[]'::jsonb
  )
  FROM (
    SELECT
      p.sort_order AS sort_val,
      p.created_at AS created_val,
      (
        (to_jsonb(p) - 'cost_price' - 'supplier_source' - 'supplier')
        || jsonb_build_object(
          'notes', public.rooh_strip_sensitive_notes(p.notes),
          'variants', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object(
              'id', v.id, 'label', v.label, 'size_ml', v.size_ml, 'kind', v.kind,
              'price', v.price, 'sale_price', v.sale_price, 'meta_content_id', v.meta_content_id
            ) ORDER BY v.sort_order), '[]'::jsonb)
            FROM public.product_variants v
            WHERE v.product_id = p.id AND v.status = 'active'
          ),
          'category_ids', (
            SELECT COALESCE(jsonb_agg(pc.category_id), '[]'::jsonb)
            FROM public.product_categories pc
            WHERE pc.product_id = p.id
          )
        )
      ) AS clean_row
    FROM public.products p
    WHERE p.name NOT IN ('__system_announcements__', '__system_brands__', '__system_orders_meta__')
      AND p.name NOT LIKE '\_\_system\_%' ESCAPE '\'
      AND (NOT COALESCE(p_in_stock_only, true) OR p.in_stock IS DISTINCT FROM false)
      -- a product whose sizes are all hidden cannot be bought, so it is not listed
      AND EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = p.id AND v.status = 'active')
  ) sub;
$function$;
create or replace function public.create_public_order(p_customer_name text, p_phone text, p_address text, p_items jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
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
  v_variant_id uuid;
  v_variant_status text;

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

      -- Resolve the variant row for this size; hidden/archived sizes cannot be bought.
      v_variant_id := NULL;
      v_variant_status := NULL;
      SELECT v.id, v.status INTO v_variant_id, v_variant_status
      FROM public.product_variants v
      WHERE v.product_id::text = v_prod_row.id_text
        AND v.label = btrim(coalesce(v_selected_size, 'إزازة كاملة'))
      LIMIT 1;
      IF v_variant_status IS NOT NULL AND v_variant_status <> 'active' THEN
        RAISE EXCEPTION 'SIZE_UNAVAILABLE';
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
        'selectedSize', v_selected_size,
        'variant_id', v_variant_id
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
$function$;
drop function if exists public.rou7_variant_in_stock(text, numeric, uuid);
drop function if exists public.rou7_product_ml(uuid);
drop function if exists public.rou7_unit_cost(text, text);
drop table if exists public.stock_movements;
drop table if exists public.packaging_rules;
drop table if exists public.packaging_items;
drop table if exists public.source_bottles;
alter table public.products drop column if exists low_stock_ml;
update public.orders set status = 'confirmed' where status = 'packing';
update public.orders set status = 'cancelled' where status = 'returned';
alter table public.orders drop constraint orders_status_check;
alter table public.orders add constraint orders_status_check
  check ((status = any (array['pending'::text, 'confirmed'::text, 'shipped'::text, 'delivered'::text, 'cancelled'::text])));
delete from supabase_migrations.schema_migrations where version = '20261208020000';
commit;
