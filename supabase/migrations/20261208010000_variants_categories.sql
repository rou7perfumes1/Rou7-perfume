-- Phase 1: brands, categories, product variants and perfume attributes.
-- Reversible: see supabase/rollback/20261208010000_variants_categories.down.sql
--
-- Transition rule: products.notes JSON stays the source the current admin and storefront
-- write and read. Triggers copy it into the new columns and tables on every write, so both
-- stay in step until the new admin (phase 4) writes the tables directly.

-- ── Brands (copied from the __system_brands__ row) ────────────────────
create table public.brands (
  id text primary key,
  name_ar text not null,
  name_en text not null,
  logo_url text,
  description text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- ── Categories (tree) ─────────────────────────────────────────────────
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.categories(id) on delete set null,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_ar text not null,
  name_en text not null,
  description_ar text,
  description_en text,
  image_url text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (parent_id is distinct from id)
);
create index categories_parent_idx on public.categories (parent_id);

create table public.product_categories (
  product_id uuid not null references public.products(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  primary key (product_id, category_id)
);
create index product_categories_category_idx on public.product_categories (category_id);

-- ── Perfume attributes on products ────────────────────────────────────
-- Names differ from the notes JSON keys on purpose: the storefront reads p.<key> before the JSON.
alter table public.products
  add column brand_id text references public.brands(id) on delete set null,
  add column concentration text check (concentration in ('edc', 'edt', 'edp', 'parfum', 'extrait', 'oil')),
  add column family text,
  add column notes_top text,
  add column notes_heart text,
  add column notes_base text,
  add column season_list text[] not null default '{}',
  add column longevity_score smallint check (longevity_score between 1 and 5),
  add column sillage_score smallint check (sillage_score between 1 and 5);
create index products_brand_idx on public.products (brand_id);
create index products_family_idx on public.products (family);

-- ── Variants ──────────────────────────────────────────────────────────
create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  label text not null,
  size_ml numeric(6,1) check (size_ml > 0),
  kind text not null default 'full' check (kind in ('full', 'decant')),
  price numeric(10,2) not null check (price >= 0),
  sale_price numeric(10,2) check (sale_price >= 0),
  sku text not null unique,
  weight_g integer check (weight_g > 0),
  status text not null default 'active' check (status in ('active', 'hidden', 'archived')),
  sort_order integer not null default 0,
  meta_content_id text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, label)
);
create index product_variants_product_idx on public.product_variants (product_id, sort_order);

-- ── Helpers ───────────────────────────────────────────────────────────
create or replace function public.rou7_size_ml(p_label text)
 returns numeric language sql immutable set search_path to ''
as $function$
  select (m[1])::numeric
  from regexp_match(
    replace(translate(btrim(coalesce(p_label, '')), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹٫', '01234567890123456789.'), ',', '.'),
    '^([0-9]+(?:\.[0-9]{1,2})?)\s*(?:ml|مل|ملي|مللي|مليلتر|ملليلتر|ملليتر)?$',
    'i'
  ) m;
$function$;

create or replace function public.rou7_num(p_value text)
 returns numeric language sql immutable set search_path to ''
as $function$
  select case when btrim(coalesce(p_value, '')) ~ '^[0-9]+(\.[0-9]+)?$' then btrim(p_value)::numeric end;
$function$;

-- Copies notes JSON attributes into the new product columns (BEFORE trigger).
create or replace function public.rou7_products_attrs_from_notes()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare
  n jsonb;
begin
  new.season_list := coalesce(new.season_list, '{}');
  if new.name like '\_\_system\_%' escape '\' then
    return new;
  end if;
  n := public.rooh_safe_jsonb(new.notes);
  if n = '{}'::jsonb then
    return new;
  end if;
  new.brand_id := coalesce(
    (select b.id from public.brands b
      where lower(b.name_en) = lower(btrim(n ->> 'brand')) or b.name_ar = btrim(n ->> 'brand') or b.id = lower(btrim(n ->> 'brand'))
      limit 1),
    case when tg_op = 'UPDATE' and nullif(btrim(n ->> 'brand'), '') is null then null else new.brand_id end
  );
  if n ? 'concentration' then
    new.concentration := nullif(lower(btrim(n ->> 'concentration')), '');
  end if;
  new.family := nullif(btrim(n ->> 'main_accord'), '');
  new.notes_top := nullif(btrim(coalesce(n ->> 'top_notes_ar', n ->> 'top_notes')), '');
  new.notes_heart := nullif(btrim(coalesce(n ->> 'middle_notes_ar', n ->> 'middle_notes')), '');
  new.notes_base := nullif(btrim(coalesce(n ->> 'base_notes_ar', n ->> 'base_notes')), '');
  new.season_list := coalesce(
    (select array_agg(distinct lower(btrim(s))) from unnest(string_to_array(coalesce(n ->> 'seasons', ''), ',')) s where btrim(s) <> ''),
    '{}'
  );
  new.longevity_score := case when public.rou7_num(n ->> 'longevity') between 1 and 5 then (n ->> 'longevity')::smallint end;
  new.sillage_score := case when public.rou7_num(n ->> 'sillage') between 1 and 5 then (n ->> 'sillage')::smallint end;
  return new;
end;
$function$;

-- Upserts one variant per notes.sizes entry (or one "إزازة كاملة" when there are none).
-- Variants are never deleted here: a size removed from the JSON is archived, so its id,
-- SKU and Meta content id survive for old orders and stock history.
create or replace function public.rou7_sync_product_variants(p_product_id uuid)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  p public.products%rowtype;
  n jsonb;
  v_sizes jsonb;
  v_entry jsonb;
  v_i integer := 0;
  v_label text;
  v_ml numeric;
  v_kind text;
  v_price numeric;
  v_sale numeric;
  v_labels text[] := '{}';
  v_sku text;
  v_meta text;
  v_code text;
begin
  select * into p from public.products where id = p_product_id;
  if not found or p.name like '\_\_system\_%' escape '\' then
    return;
  end if;
  n := public.rooh_safe_jsonb(p.notes);
  v_sizes := case when jsonb_typeof(n -> 'sizes') = 'array' then n -> 'sizes' else '[]'::jsonb end;
  if jsonb_array_length(v_sizes) = 0 then
    v_sizes := jsonb_build_array(jsonb_build_object('size', 'إزازة كاملة', 'price', p.price, 'sale_price', n ->> 'sale_price'));
  end if;
  v_code := upper(left(replace(p.id::text, '-', ''), 8));

  for v_entry in select value from jsonb_array_elements(v_sizes)
  loop
    v_label := btrim(coalesce(v_entry ->> 'size', ''));
    v_price := public.rou7_num(v_entry ->> 'price');
    if v_label = '' or v_price is null or v_label = any(v_labels) then
      continue;
    end if;
    v_labels := array_append(v_labels, v_label);
    v_ml := public.rou7_size_ml(v_label);
    v_kind := coalesce(
      nullif(v_entry ->> 'kind', ''),
      case when v_ml in (5, 10, 30, 50) then 'decant' else 'full' end
    );
    v_sale := public.rou7_num(v_entry ->> 'sale_price');
    if v_sale is not null and (v_sale <= 0 or v_sale >= v_price) then
      v_sale := null;
    end if;

    update public.product_variants
    set size_ml = v_ml, kind = v_kind, price = v_price, sale_price = v_sale, sort_order = v_i,
        status = case when status = 'archived' then 'active' else status end,
        updated_at = now()
    where product_id = p.id and label = v_label;

    if not found then
      v_sku := 'R7-' || v_code || '-' || coalesce(trim(to_char(v_ml, 'FM9999.9'), '.') || 'ML', 'FULL');
      if exists (select 1 from public.product_variants where sku = v_sku) then
        v_sku := v_sku || '-' || (v_i + 1);
      end if;
      -- The first variant keeps the product UUID: it is the id Meta already knows.
      v_meta := case
        when not exists (select 1 from public.product_variants where meta_content_id = p.id::text) then p.id::text
        else p.id::text || '_' || coalesce(trim(to_char(v_ml, 'FM9999.9'), '.') || 'ml', 'v' || (v_i + 1))
      end;
      if exists (select 1 from public.product_variants where meta_content_id = v_meta) then
        v_meta := p.id::text || '_v' || substr(md5(v_label), 1, 6);
      end if;
      insert into public.product_variants (product_id, label, size_ml, kind, price, sale_price, sku, sort_order, meta_content_id)
      values (p.id, v_label, v_ml, v_kind, v_price, v_sale, v_sku, v_i, v_meta);
    end if;
    v_i := v_i + 1;
  end loop;

  update public.product_variants
  set status = 'archived', updated_at = now()
  where product_id = p.id and status <> 'archived' and not (label = any(v_labels));
end;
$function$;

create or replace function public.rou7_products_variants_trigger()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  perform public.rou7_sync_product_variants(new.id);
  return null;
end;
$function$;

-- Mirrors the __system_brands__ JSON row into public.brands.
create or replace function public.rou7_sync_brands()
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  v_list jsonb;
  v_keys text[];
begin
  select public.rooh_safe_jsonb(notes) into v_list from public.products where name = '__system_brands__' limit 1;
  if v_list is null or jsonb_typeof(v_list) <> 'array' then
    return;
  end if;
  insert into public.brands as b (id, name_ar, name_en, logo_url, description, sort_order, created_at)
  select lower(btrim(e ->> 'id')), coalesce(nullif(btrim(e ->> 'name_ar'), ''), e ->> 'name_en'),
         coalesce(nullif(btrim(e ->> 'name_en'), ''), e ->> 'name_ar'), nullif(e ->> 'logo_url', ''),
         nullif(e ->> 'description', ''), (ord - 1)::int,
         coalesce((e ->> 'created_at')::timestamptz, now())
  from jsonb_array_elements(v_list) with ordinality t(e, ord)
  where nullif(btrim(e ->> 'id'), '') is not null
    and coalesce(nullif(btrim(e ->> 'name_ar'), ''), nullif(btrim(e ->> 'name_en'), '')) is not null
  on conflict (id) do update
    set name_ar = excluded.name_ar, name_en = excluded.name_en, logo_url = excluded.logo_url,
        description = excluded.description, sort_order = excluded.sort_order;
  select array_agg(lower(btrim(e ->> 'id'))) into v_keys from jsonb_array_elements(v_list) e;
  delete from public.brands where not (id = any(coalesce(v_keys, '{}')));
end;
$function$;

create or replace function public.rou7_brands_trigger()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  perform public.rou7_sync_brands();
  -- Re-link products whose brand name now matches (attrs trigger runs on notes updates).
  update public.products set notes = notes
  where name not like '\_\_system\_%' escape '\' and brand_id is null;
  return null;
end;
$function$;

create trigger rou7_products_attrs before insert or update of notes on public.products
  for each row execute function public.rou7_products_attrs_from_notes();
create trigger rou7_products_variants after insert or update of notes, price on public.products
  for each row when (new.name not like '\_\_system\_%') execute function public.rou7_products_variants_trigger();
create trigger rou7_brands_sync after insert or update of notes on public.products
  for each row when (new.name = '__system_brands__') execute function public.rou7_brands_trigger();

-- ── Backfill ──────────────────────────────────────────────────────────
select public.rou7_sync_brands();
update public.products set notes = notes where name not like '\_\_system\_%' escape '\';

-- ── Security ──────────────────────────────────────────────────────────
alter table public.brands enable row level security;
alter table public.categories enable row level security;
alter table public.product_categories enable row level security;
alter table public.product_variants enable row level security;
create policy rou7_admin_brands on public.brands for all to authenticated using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
create policy rou7_admin_categories on public.categories for all to authenticated using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
create policy rou7_admin_product_categories on public.product_categories for all to authenticated using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
create policy rou7_admin_product_variants on public.product_variants for all to authenticated using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
revoke all on public.brands, public.categories, public.product_categories, public.product_variants from anon, authenticated;
grant select, insert, update, delete on public.brands, public.categories, public.product_categories, public.product_variants to authenticated;
revoke all on function public.rou7_size_ml(text), public.rou7_num(text), public.rou7_products_attrs_from_notes(),
  public.rou7_sync_product_variants(uuid), public.rou7_products_variants_trigger(), public.rou7_sync_brands(),
  public.rou7_brands_trigger() from public, anon, authenticated;

-- ── Public read functions ─────────────────────────────────────────────
create or replace function public.get_public_categories()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'parent_id', c.parent_id, 'slug', c.slug, 'name_ar', c.name_ar, 'name_en', c.name_en,
    'description_ar', c.description_ar, 'description_en', c.description_en, 'image_url', c.image_url
  ) order by c.sort_order, c.name_ar), '[]'::jsonb)
  from public.categories c
  where c.is_active;
$function$;
revoke all on function public.get_public_categories() from public;
grant execute on function public.get_public_categories() to anon, authenticated;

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

-- ── Orders: resolve the variant, refuse hidden or archived sizes ──────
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
