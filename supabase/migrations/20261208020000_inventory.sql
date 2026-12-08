-- Phase 2: decant inventory from source bottles, packaging supplies, stock movement log.
-- Reversible: see supabase/rollback/20261208020000_inventory.down.sql
--
-- Rules:
-- * A product's decants are tracked in ml only once at least one source bottle is registered
--   for it. Until then it sells exactly as before (no ml check), so going live changes nothing.
-- * Every stock change made by an order is written to stock_movements. Cancelling or returning
--   the order reverses the net of its movements, back into the same bottle / item / product.
-- * Full bottles keep their piece count in notes.stock_quantity, as today.

-- ── Orders: new statuses used by the packing flow and returns ─────────
alter table public.orders drop constraint orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status = any (array['pending', 'confirmed', 'packing', 'shipped', 'delivered', 'cancelled', 'returned']));

-- ── Tables ────────────────────────────────────────────────────────────
alter table public.products add column low_stock_ml integer check (low_stock_ml >= 0);
comment on column public.products.low_stock_ml is 'Alert when the ml left in this perfume''s source bottles drops below this (default 50).';

create table public.source_bottles (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  original_ml numeric(7,1) not null check (original_ml > 0),
  remaining_ml numeric(7,1) not null check (remaining_ml >= 0),
  purchase_price numeric(10,2) not null check (purchase_price >= 0),
  batch text,
  purchased_at date not null default current_date,
  supplier text,
  status text not null default 'active' check (status in ('active', 'archived')),
  notes text,
  created_at timestamptz not null default now()
);
create index source_bottles_fifo_idx on public.source_bottles (product_id, purchased_at, created_at) where status = 'active';

create table public.packaging_items (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  kind text not null default 'other' check (kind in ('vial', 'atomizer', 'sticker', 'box', 'bag', 'other')),
  unit_cost numeric(10,2) not null default 0 check (unit_cost >= 0),
  stock_qty integer not null default 0,
  low_stock_qty integer not null default 0 check (low_stock_qty >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- What each sold unit uses: e.g. decant 10 ml → 1 vial 10 ml + 1 sticker.
-- size_ml null = every size of that kind.
create table public.packaging_rules (
  id uuid primary key default gen_random_uuid(),
  variant_kind text not null check (variant_kind in ('full', 'decant')),
  size_ml numeric(6,1) check (size_ml > 0),
  packaging_item_id uuid not null references public.packaging_items(id) on delete cascade,
  qty integer not null default 1 check (qty > 0),
  unique nulls not distinct (variant_kind, size_ml, packaging_item_id)
);

create table public.stock_movements (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('sale', 'restore', 'purchase', 'adjust')),
  order_id uuid references public.orders(id) on delete set null,
  order_number text,
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  source_bottle_id uuid references public.source_bottles(id) on delete set null,
  packaging_item_id uuid references public.packaging_items(id) on delete set null,
  qty_ml numeric(8,1) not null default 0,     -- negative = out of stock, positive = back in
  qty_units integer not null default 0,
  cost numeric(12,2) not null default 0,      -- cost of the goods moved (negative for restores)
  note text,
  created_by uuid default auth.uid()
);
create index stock_movements_order_idx on public.stock_movements (order_id);
create index stock_movements_product_idx on public.stock_movements (product_id, created_at desc);
create index stock_movements_bottle_idx on public.stock_movements (source_bottle_id);

-- ── Helpers ───────────────────────────────────────────────────────────
-- ml left for a product, or null while its decants are not tracked (no bottle registered yet).
create or replace function public.rou7_product_ml(p_product_id uuid)
 returns numeric language sql stable security definer set search_path to ''
as $function$
  select case when count(*) = 0 then null
              else coalesce(sum(remaining_ml) filter (where status = 'active'), 0) end
  from public.source_bottles where product_id = p_product_id;
$function$;

create or replace function public.rou7_variant_in_stock(p_kind text, p_size_ml numeric, p_product_id uuid)
 returns boolean language sql stable security definer set search_path to ''
as $function$
  select p_kind <> 'decant' or p_size_ml is null
    or coalesce(public.rou7_product_ml(p_product_id) >= p_size_ml, true);
$function$;

-- Full-bottle cost per unit from the cost the current admin stores in notes.cost_price.
create or replace function public.rou7_unit_cost(p_notes text, p_label text)
 returns numeric language sql immutable set search_path to ''
as $function$
  select coalesce(
    public.rou7_num(public.rooh_safe_jsonb(p_notes) -> 'cost_price' -> 'sizes' ->> p_label),
    public.rou7_num(public.rooh_safe_jsonb(p_notes) -> 'cost_price' ->> 'amount'),
    public.rou7_num(public.rooh_safe_jsonb(p_notes) ->> 'cost_price'),
    0
  );
$function$;

-- ── Order stock: deduct ───────────────────────────────────────────────
create or replace function public.rou7_deduct_order_stock(p_order_id uuid)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  o public.orders%rowtype;
  it jsonb;
  v_qty int;
  pid uuid;
  v public.product_variants%rowtype;
  prod public.products%rowtype;
  n jsonb;
  need numeric;
  take numeric;
  b public.source_bottles%rowtype;
  stock int;
  rule record;
begin
  select * into o from public.orders where id = p_order_id;
  if not found or jsonb_typeof(o.items) <> 'array' then
    return;
  end if;
  perform set_config('rou7.stock_tx', '1', true);

  for it in select value from jsonb_array_elements(o.items)
  loop
    continue when jsonb_typeof(it) <> 'object' or coalesce((it ->> 'is_custom_box')::boolean, false)
      or coalesce(it ->> 'id', '') !~ '^[0-9a-f-]{36}$';
    pid := (it ->> 'id')::uuid;
    v_qty := greatest(coalesce(public.rou7_num(it ->> 'qty'), 1), 1)::int;
    select * into prod from public.products where id = pid for update;
    continue when not found;
    v := null;
    if coalesce(it ->> 'variant_id', '') ~ '^[0-9a-f-]{36}$' then
      select * into v from public.product_variants where id = (it ->> 'variant_id')::uuid;
    end if;

    if v.kind = 'decant' and v.size_ml is not null and public.rou7_product_ml(pid) is not null then
      -- FIFO: oldest bottle first, rows locked so two orders cannot take the same ml.
      need := v.size_ml * v_qty;
      for b in
        select * from public.source_bottles
        where product_id = pid and status = 'active' and remaining_ml > 0
        order by purchased_at, created_at, id
        for update
      loop
        take := least(b.remaining_ml, need);
        update public.source_bottles set remaining_ml = remaining_ml - take where id = b.id;
        insert into public.stock_movements (kind, order_id, order_number, product_id, variant_id, source_bottle_id, qty_ml, cost)
        values ('sale', o.id, o.order_number, pid, v.id, b.id, -take, round(take * b.purchase_price / b.original_ml, 2));
        need := need - take;
        exit when need <= 0;
      end loop;
      if need > 0 then
        raise exception 'INSUFFICIENT_STOCK';
      end if;
    else
      -- Full bottles (and untracked decants): piece count in notes.stock_quantity, as before.
      n := public.rooh_safe_jsonb(prod.notes);
      if coalesce(n ->> 'stock_quantity', '') ~ '^-?[0-9]+$' then
        stock := (n ->> 'stock_quantity')::int;
        if stock < v_qty then
          raise exception 'INSUFFICIENT_STOCK';
        end if;
        update public.products
        set in_stock = (stock - v_qty > 0),
            notes = case when left(btrim(prod.notes), 1) = '{' then jsonb_set(n, '{stock_quantity}', to_jsonb(stock - v_qty))::text else notes end
        where id = pid;
        insert into public.stock_movements (kind, order_id, order_number, product_id, variant_id, qty_units, cost)
        values ('sale', o.id, o.order_number, pid, v.id, -v_qty, round(v_qty * public.rou7_unit_cost(prod.notes, coalesce(v.label, it ->> 'selectedSize')), 2));
      end if;
    end if;

    -- Packaging used by this size. Never blocks a sale: stock may go negative and raise an alert.
    if v.id is not null then
      for rule in
        select r.packaging_item_id, r.qty * v_qty as used, i.unit_cost
        from public.packaging_rules r join public.packaging_items i on i.id = r.packaging_item_id
        where r.variant_kind = v.kind and (r.size_ml is null or r.size_ml = v.size_ml) and i.is_active
      loop
        update public.packaging_items set stock_qty = stock_qty - rule.used where id = rule.packaging_item_id;
        insert into public.stock_movements (kind, order_id, order_number, product_id, variant_id, packaging_item_id, qty_units, cost)
        values ('sale', o.id, o.order_number, pid, v.id, rule.packaging_item_id, -rule.used, round(rule.used * rule.unit_cost, 2));
      end loop;
    end if;
  end loop;

  perform set_config('rou7.stock_tx', '', true);
end;
$function$;

-- ── Order stock: restore (cancel / return) ────────────────────────────
-- Reverses the NET of the order's movements, so running it twice changes nothing.
create or replace function public.rou7_restore_order_stock(p_order_id uuid)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  m record;
  prod public.products%rowtype;
  n jsonb;
  stock int;
begin
  perform set_config('rou7.stock_tx', '1', true);
  for m in
    select product_id, variant_id, source_bottle_id, packaging_item_id, max(order_number) as order_number,
           sum(qty_ml) as ml, sum(qty_units) as units, sum(cost) as cost
    from public.stock_movements
    where order_id = p_order_id
    group by product_id, variant_id, source_bottle_id, packaging_item_id
    having sum(qty_ml) <> 0 or sum(qty_units) <> 0
  loop
    if m.source_bottle_id is not null then
      update public.source_bottles set remaining_ml = remaining_ml - m.ml where id = m.source_bottle_id;
    elsif m.packaging_item_id is not null then
      update public.packaging_items set stock_qty = stock_qty - m.units where id = m.packaging_item_id;
    elsif m.product_id is not null and m.units <> 0 then
      select * into prod from public.products where id = m.product_id for update;
      n := public.rooh_safe_jsonb(prod.notes);
      if found and coalesce(n ->> 'stock_quantity', '') ~ '^-?[0-9]+$' and left(btrim(prod.notes), 1) = '{' then
        stock := (n ->> 'stock_quantity')::int - m.units;
        update public.products
        set notes = jsonb_set(n, '{stock_quantity}', to_jsonb(stock))::text, in_stock = (stock > 0)
        where id = m.product_id;
      end if;
    end if;
    insert into public.stock_movements (kind, order_id, order_number, product_id, variant_id, source_bottle_id, packaging_item_id, qty_ml, qty_units, cost)
    values ('restore', p_order_id, m.order_number, m.product_id, m.variant_id, m.source_bottle_id, m.packaging_item_id, -m.ml, -m.units, -m.cost);
  end loop;
  perform set_config('rou7.stock_tx', '', true);
end;
$function$;

create or replace function public.rou7_orders_stock_trigger()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare
  was_closed boolean := old.status in ('cancelled', 'returned');
  is_closed boolean := new.status in ('cancelled', 'returned');
begin
  if is_closed and not was_closed then
    perform public.rou7_restore_order_stock(new.id);
  elsif was_closed and not is_closed
    -- only orders this system deducted; legacy orders never had their stock returned
    and exists (select 1 from public.stock_movements where order_id = new.id) then
    perform public.rou7_deduct_order_stock(new.id);
  end if;
  return null;
end;
$function$;

create trigger rou7_orders_stock after update of status on public.orders
  for each row when (old.status is distinct from new.status) execute function public.rou7_orders_stock_trigger();

-- ── Manual changes are logged too (purchases and corrections) ─────────
create or replace function public.rou7_bottle_log_trigger()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce(current_setting('rou7.stock_tx', true), '') = '1' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    insert into public.stock_movements (kind, product_id, source_bottle_id, qty_ml, cost, note)
    values ('purchase', new.product_id, new.id, new.remaining_ml,
            round(new.purchase_price * new.remaining_ml / new.original_ml, 2), new.batch);
  elsif new.remaining_ml is distinct from old.remaining_ml then
    insert into public.stock_movements (kind, product_id, source_bottle_id, qty_ml, cost)
    values ('adjust', new.product_id, new.id, new.remaining_ml - old.remaining_ml,
            round((new.remaining_ml - old.remaining_ml) * new.purchase_price / new.original_ml, 2));
  end if;
  return null;
end;
$function$;

create or replace function public.rou7_packaging_log_trigger()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce(current_setting('rou7.stock_tx', true), '') = '1' then
    return null;
  end if;
  if tg_op = 'INSERT' and new.stock_qty <> 0 then
    insert into public.stock_movements (kind, packaging_item_id, qty_units, cost)
    values ('purchase', new.id, new.stock_qty, round(new.stock_qty * new.unit_cost, 2));
  elsif tg_op = 'UPDATE' and new.stock_qty is distinct from old.stock_qty then
    insert into public.stock_movements (kind, packaging_item_id, qty_units, cost)
    values ('adjust', new.id, new.stock_qty - old.stock_qty, round((new.stock_qty - old.stock_qty) * new.unit_cost, 2));
  end if;
  return null;
end;
$function$;

create trigger rou7_bottle_log after insert or update of remaining_ml on public.source_bottles
  for each row execute function public.rou7_bottle_log_trigger();
create trigger rou7_packaging_log after insert or update of stock_qty on public.packaging_items
  for each row execute function public.rou7_packaging_log_trigger();

-- ── Admin read functions (phase 4 panel) ──────────────────────────────
-- Cost and margin per active variant: ml from the next FIFO bottle + packaging.
create or replace function public.rooh_admin_variant_margins(p_product_id uuid default null)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if not public.is_rooh_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.product_name, x.sort_order)
    from (
      select v.id as variant_id, v.product_id, p.name as product_name, v.label, v.kind, v.size_ml, v.sort_order,
             coalesce(v.sale_price, v.price) as price, c.ml_cost, c.packaging_cost,
             c.ml_cost + c.packaging_cost as total_cost,
             coalesce(v.sale_price, v.price) - c.ml_cost - c.packaging_cost as margin,
             case when coalesce(v.sale_price, v.price) > 0
                  then round(100 * (coalesce(v.sale_price, v.price) - c.ml_cost - c.packaging_cost) / coalesce(v.sale_price, v.price), 1) end as margin_percent
      from public.product_variants v
      join public.products p on p.id = v.product_id
      cross join lateral (
        select
          case when v.kind = 'decant' and v.size_ml is not null then round(v.size_ml * coalesce((
            select b.purchase_price / b.original_ml from public.source_bottles b
            where b.product_id = v.product_id and b.status = 'active' and b.remaining_ml > 0
            order by b.purchased_at, b.created_at, b.id limit 1), 0), 2)
          else public.rou7_unit_cost(p.notes, v.label) end as ml_cost,
          coalesce((select sum(r.qty * i.unit_cost) from public.packaging_rules r
                    join public.packaging_items i on i.id = r.packaging_item_id
                    where i.is_active and r.variant_kind = v.kind and (r.size_ml is null or r.size_ml = v.size_ml)), 0) as packaging_cost
      ) c
      where v.status <> 'archived' and (p_product_id is null or v.product_id = p_product_id)
    ) x
  ), '[]'::jsonb);
end;
$function$;

create or replace function public.rooh_admin_inventory_alerts()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if not public.is_rooh_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  return jsonb_build_object(
    'perfumes', coalesce((
      select jsonb_agg(jsonb_build_object('product_id', p.id, 'name', p.name, 'remaining_ml', ml, 'threshold', coalesce(p.low_stock_ml, 50),
        'locked_sizes', (select coalesce(jsonb_agg(v.label order by v.sort_order), '[]'::jsonb) from public.product_variants v
                         where v.product_id = p.id and v.status = 'active' and v.kind = 'decant' and v.size_ml > ml))
        order by ml)
      from public.products p, lateral (select public.rou7_product_ml(p.id) as ml) t
      where ml is not null and ml < coalesce(p.low_stock_ml, 50)
    ), '[]'::jsonb),
    'packaging', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'stock_qty', i.stock_qty, 'threshold', i.low_stock_qty) order by i.stock_qty)
      from public.packaging_items i
      where i.is_active and i.stock_qty <= i.low_stock_qty
    ), '[]'::jsonb)
  );
end;
$function$;

-- ── Security ──────────────────────────────────────────────────────────
alter table public.source_bottles enable row level security;
alter table public.packaging_items enable row level security;
alter table public.packaging_rules enable row level security;
alter table public.stock_movements enable row level security;
create policy rou7_admin_source_bottles on public.source_bottles for all to authenticated using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
create policy rou7_admin_packaging_items on public.packaging_items for all to authenticated using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
create policy rou7_admin_packaging_rules on public.packaging_rules for all to authenticated using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
create policy rou7_admin_stock_movements_read on public.stock_movements for select to authenticated using ((select public.is_rooh_admin()));
revoke all on public.source_bottles, public.packaging_items, public.packaging_rules, public.stock_movements from anon, authenticated;
grant select, insert, update, delete on public.source_bottles, public.packaging_items, public.packaging_rules to authenticated;
-- the log is append-only and written by the functions above, never edited from the client
grant select on public.stock_movements to authenticated;
revoke all on function public.rou7_product_ml(uuid), public.rou7_variant_in_stock(text, numeric, uuid), public.rou7_unit_cost(text, text),
  public.rou7_deduct_order_stock(uuid), public.rou7_restore_order_stock(uuid), public.rou7_orders_stock_trigger(),
  public.rou7_bottle_log_trigger(), public.rou7_packaging_log_trigger() from public, anon, authenticated;
revoke all on function public.rooh_admin_variant_margins(uuid), public.rooh_admin_inventory_alerts() from public, anon;
grant execute on function public.rooh_admin_variant_margins(uuid), public.rooh_admin_inventory_alerts() to authenticated;

-- ── Catalog and orders use the stock rules ─────────────────────────────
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
              -- sizes without enough ml left are locked automatically
              AND public.rou7_variant_in_stock(v.kind, v.size_ml, p.id)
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
      AND EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = p.id AND v.status = 'active'
                  AND public.rou7_variant_in_stock(v.kind, v.size_ml, p.id))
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
  v_order_id uuid;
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

      -- Stock (ml from source bottles, or bottle pieces) is taken after the order row exists:
      -- see public.rou7_deduct_order_stock, called below in the same transaction.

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
  VALUES (v_order_number, v_name, v_phone, v_address, v_order_items, v_total, 'pending', v_customer_id)
  RETURNING id INTO v_order_id;

  -- Raises INSUFFICIENT_STOCK and rolls the whole order back when stock is short.
  PERFORM public.rou7_deduct_order_stock(v_order_id);

  RETURN jsonb_build_object(
    'order_number', v_order_number,
    'status', 'pending',
    'total', v_total,
    'items', v_order_items
  );
END;
$function$;
