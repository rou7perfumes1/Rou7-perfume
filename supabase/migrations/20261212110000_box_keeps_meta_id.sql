-- A product turned into a gift box keeps its Meta id: when the whole-box row gets a new name (for example
-- "إزازة كاملة" renamed "البوكس كامل"), the old row is renamed in place instead of archived and replaced.
-- Same function as 20261212090000_variant_sku_collision, plus that rename.
-- Rollback: supabase/rollback/20261212110000_box_keeps_meta_id.down.sql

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
  v_all text[];
  v_keep uuid;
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
  v_all := array(select btrim(coalesce(e ->> 'size', '')) from jsonb_array_elements(v_sizes) e);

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

    -- A box's whole-box row with a new name (a product turned into a box, its "إزازة كاملة" renamed):
    -- rename the product's old whole/box row in place, so its id and the Meta id customers and ads know stay.
    if not found and v_kind = 'box' then
      select id into v_keep from public.product_variants
      where product_id = p.id and kind in ('full', 'box') and not (label = any(v_all))
      order by (meta_content_id = p.id::text) desc, (status <> 'archived') desc, sort_order
      limit 1;
      if v_keep is not null then
        update public.product_variants
        set label = v_label, size_ml = v_ml, kind = v_kind, price = v_price, sale_price = v_sale, sort_order = v_i,
            status = case when status = 'archived' then 'active' else status end,
            updated_at = now()
        where id = v_keep;
      end if;
    end if;

    if not found then
      v_sku := 'R7-' || v_code || '-' || coalesce(trim(to_char(v_ml, 'FM9999.9'), '.') || 'ML', 'FULL');
      if exists (select 1 from public.product_variants where sku = v_sku) then
        v_sku := v_sku || '-' || (v_i + 1);
      end if;
      -- An archived row (a removed box piece) can hold that number too: fall back to the label's hash.
      if exists (select 1 from public.product_variants where sku = v_sku) then
        v_sku := v_sku || '-' || upper(substr(md5(v_label), 1, 6));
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
