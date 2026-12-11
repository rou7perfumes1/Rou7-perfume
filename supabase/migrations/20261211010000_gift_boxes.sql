-- Gift boxes: a product with notes.product_type = 'box' sells one sealed box (variant kind 'box', counted in
-- notes.stock_quantity) and, after the admin opens a box, its pieces one by one (variant kind 'piece', counted
-- in product_variants.loose_qty). rou7_refresh_box keeps each box/piece variant active only while it can be
-- sold, so the catalog, checkout and Meta feed need no change of their own.
-- Rollback: supabase/rollback/20261211010000_gift_boxes.down.sql

alter table public.product_variants drop constraint product_variants_kind_check;
alter table public.product_variants add constraint product_variants_kind_check check (kind in ('full', 'decant', 'box', 'piece'));
alter table public.product_variants add column loose_qty integer not null default 0 check (loose_qty >= 0);

-- Box and piece variants are active only while they can be sold: the box while sealed boxes are left
-- (or the count is not tracked), a piece while loose pieces are left and it has a price. The product stays
-- in stock while anything in it can be sold, so the last box can be opened and its pieces still sold.
create or replace function public.rou7_refresh_box(p_product_id uuid)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  n jsonb;
  sealed int;
begin
  select public.rooh_safe_jsonb(notes) into n from public.products where id = p_product_id;
  if n is null or n ->> 'product_type' is distinct from 'box' then
    return;
  end if;
  sealed := case when coalesce(n ->> 'stock_quantity', '') ~ '^-?[0-9]+$' then (n ->> 'stock_quantity')::int end;
  update public.product_variants v
  set status = s.want, updated_at = now()
  from (
    select id, case when (kind = 'box' and coalesce(sealed, 1) > 0) or (kind = 'piece' and loose_qty > 0 and price > 0)
                    then 'active' else 'hidden' end as want
    from public.product_variants
    where product_id = p_product_id and status <> 'archived' and kind in ('box', 'piece')
  ) s
  where v.id = s.id and v.status <> s.want;
  update public.products
  set in_stock = exists (select 1 from public.product_variants where product_id = p_product_id and status = 'active')
  where id = p_product_id
    and in_stock is distinct from exists (select 1 from public.product_variants where product_id = p_product_id and status = 'active');
end;
$function$;

-- Cost of one piece: the cost typed for it, else the box cost shared over its pieces.
create or replace function public.rou7_piece_cost(p_notes text, p_label text, p_product_id uuid)
 returns numeric language sql stable set search_path to ''
as $function$
  select coalesce(
    public.rou7_num(public.rooh_safe_jsonb(p_notes) -> 'cost_price' -> 'sizes' ->> p_label),
    round(public.rou7_unit_cost(p_notes, (
        select label from public.product_variants
        where product_id = p_product_id and kind = 'box' and status <> 'archived' order by sort_order limit 1))
      / nullif((select count(*) from public.product_variants
                where product_id = p_product_id and kind = 'piece' and status <> 'archived'), 0), 2),
    0);
$function$;

-- Opens one sealed box: one box fewer, one more loose piece of each kind inside.
create or replace function public.rooh_admin_open_box(p_product_id uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
  prod public.products%rowtype;
  n jsonb;
  sealed int;
  pieces int;
begin
  if not public.is_rooh_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  select * into prod from public.products where id = p_product_id for update;
  if not found then raise exception 'NOT_A_BOX'; end if;
  n := public.rooh_safe_jsonb(prod.notes);
  if n ->> 'product_type' is distinct from 'box' or left(btrim(prod.notes), 1) <> '{' then raise exception 'NOT_A_BOX'; end if;
  sealed := case when coalesce(n ->> 'stock_quantity', '') ~ '^-?[0-9]+$' then (n ->> 'stock_quantity')::int else 0 end;
  if sealed <= 0 then raise exception 'NO_SEALED_BOX'; end if;

  with opened as (
    update public.product_variants set loose_qty = loose_qty + 1, updated_at = now()
    where product_id = p_product_id and kind = 'piece' and status <> 'archived'
    returning id
  )
  insert into public.stock_movements (kind, product_id, variant_id, qty_units, note)
  select 'adjust', p_product_id, id, 1, 'فتح بوكس' from opened;
  get diagnostics pieces = row_count;
  if pieces = 0 then raise exception 'NO_PIECES'; end if;

  update public.products set notes = jsonb_set(n, '{stock_quantity}', to_jsonb(sealed - 1))::text where id = p_product_id;
  insert into public.stock_movements (kind, product_id, variant_id, qty_units, note)
  values ('adjust', p_product_id, (select id from public.product_variants
                                   where product_id = p_product_id and kind = 'box' and status <> 'archived'
                                   order by sort_order limit 1), -1, 'فتح بوكس');
  perform public.rou7_refresh_box(p_product_id);
  return jsonb_build_object('stock', sealed - 1, 'pieces', pieces);
end;
$function$;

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
    -- A box piece with no price is listed in the box but never sold alone (rou7_refresh_box hides it).
    v_price := coalesce(public.rou7_num(v_entry ->> 'price'), case when v_entry ->> 'kind' = 'piece' then 0 end);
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
  perform public.rou7_refresh_box(new.id);
  return null;
end;
$function$;

create or replace function public.rou7_deduct_order_stock(p_order_id uuid)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  o public.orders%rowtype;
  it jsonb;
  idx bigint;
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
  pre int;
  preorder_items text[] := '{}';
begin
  select * into o from public.orders where id = p_order_id;
  if not found or jsonb_typeof(o.items) <> 'array' then
    return;
  end if;
  perform set_config('rou7.stock_tx', '1', true);

  for it, idx in select value, ordinality - 1 from jsonb_array_elements(o.items) with ordinality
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

    if v.kind = 'piece' then
      -- A piece from an opened box: taken from the variant's loose count, row locked.
      select * into v from public.product_variants where id = v.id for update;
      if v.loose_qty < v_qty then
        raise exception 'INSUFFICIENT_STOCK';
      end if;
      update public.product_variants set loose_qty = loose_qty - v_qty where id = v.id;
      insert into public.stock_movements (kind, order_id, order_number, product_id, variant_id, qty_units, cost)
      values ('sale', o.id, o.order_number, pid, v.id, -v_qty, round(v_qty * public.rou7_piece_cost(prod.notes, v.label, pid), 2));
      perform public.rou7_refresh_box(pid);
    elsif v.kind = 'decant' and v.size_ml is not null and public.rou7_product_ml(pid) is not null then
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
      pre := public.rou7_preorder_days(n);
      if coalesce(n ->> 'stock_quantity', '') ~ '^-?[0-9]+$' then
        stock := (n ->> 'stock_quantity')::int;
        if stock < v_qty then
          if pre is null then
            raise exception 'INSUFFICIENT_STOCK';
          end if;
          preorder_items := preorder_items || idx::text;
        end if;
        update public.products
        set in_stock = (stock - v_qty > 0) or pre is not null,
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

  -- Items bought beyond the stock wait for the bottles to arrive.
  if array_length(preorder_items, 1) > 0 then
    update public.orders
    set items = (select jsonb_agg(case when (e.ord - 1)::text = any(preorder_items)
                                       then e.value || jsonb_build_object('preorder', true) else e.value end order by e.ord)
                 from jsonb_array_elements(items) with ordinality as e(value, ord))
    where id = o.id;
  end if;

  perform set_config('rou7.stock_tx', '', true);
end;
$function$;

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
    elsif m.units <> 0 and exists (select 1 from public.product_variants where id = m.variant_id and kind = 'piece') then
      update public.product_variants set loose_qty = loose_qty - m.units where id = m.variant_id;
      perform public.rou7_refresh_box(m.product_id);
    elsif m.product_id is not null and m.units <> 0 then
      select * into prod from public.products where id = m.product_id for update;
      n := public.rooh_safe_jsonb(prod.notes);
      if found and coalesce(n ->> 'stock_quantity', '') ~ '^-?[0-9]+$' and left(btrim(prod.notes), 1) = '{' then
        stock := (n ->> 'stock_quantity')::int - m.units;
        update public.products
        set notes = jsonb_set(n, '{stock_quantity}', to_jsonb(stock))::text,
            in_stock = (stock > 0) or public.rou7_preorder_days(n) is not null
        where id = m.product_id;
      end if;
    end if;
    insert into public.stock_movements (kind, order_id, order_number, product_id, variant_id, source_bottle_id, packaging_item_id, qty_ml, qty_units, cost)
    values ('restore', p_order_id, m.order_number, m.product_id, m.variant_id, m.source_bottle_id, m.packaging_item_id, -m.ml, -m.units, -m.cost);
  end loop;
  perform set_config('rou7.stock_tx', '', true);
end;
$function$;

create or replace function public.rooh_admin_variant_margins(p_product_id uuid default null)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if not public.is_rooh_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.product_name, x.sort_order)
    from (
      select v.id as variant_id, v.product_id, v.loose_qty, p.name as product_name, v.label, v.kind, v.size_ml, v.sort_order,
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
          when v.kind = 'piece' then public.rou7_piece_cost(p.notes, v.label, v.product_id)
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

create or replace function public.get_meta_feed_variants()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'product_id', v.product_id, 'label', v.label, 'size_ml', v.size_ml, 'meta_content_id', v.meta_content_id,
    'sellable', v.status = 'active' and public.rou7_variant_in_stock(v.kind, v.size_ml, v.product_id)
  ) order by v.product_id, v.sort_order), '[]'::jsonb)
  from public.product_variants v
  where v.status <> 'archived' and v.kind <> 'piece';
$function$;

revoke all on function public.rou7_refresh_box(uuid), public.rou7_piece_cost(text, text, uuid) from public, anon, authenticated;
revoke all on function public.rooh_admin_open_box(uuid) from public, anon;
grant execute on function public.rooh_admin_open_box(uuid) to authenticated;
