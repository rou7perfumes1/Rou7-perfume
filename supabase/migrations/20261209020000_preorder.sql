-- Pre-order: a perfume whose notes carry "preorder_days" (1-90) stays orderable when its bottles run out.
-- The piece count may then go below zero (bottles promised to customers), the product stays in_stock,
-- and the order item gets "preorder": true so checkout holds the Bosta shipment until the stock arrives.
-- Only full bottles (notes.stock_quantity) are pre-ordered; decant sizes still lock when their ml runs out.

create or replace function public.rou7_preorder_days(p_notes jsonb)
 returns int language sql immutable set search_path to ''
as $function$
  select case when coalesce(p_notes ->> 'preorder_days', '') ~ '^[0-9]{1,2}$'
                and (p_notes ->> 'preorder_days')::int between 1 and 90
              then (p_notes ->> 'preorder_days')::int end;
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

revoke all on function public.rou7_preorder_days(jsonb) from public, anon, authenticated;
