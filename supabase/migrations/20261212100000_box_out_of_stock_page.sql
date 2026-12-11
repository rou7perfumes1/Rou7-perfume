-- A box with no sealed box and no loose piece on sale hid its only row, so get_public_catalog dropped it and
-- its page said "not found". Now the box row stays listed when nothing can be sold; in_stock stays false.
-- Rollback: supabase/rollback/20261212100000_box_out_of_stock_page.down.sql

create or replace function public.rou7_refresh_box(p_product_id uuid)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  n jsonb;
  sealed int;
  sellable boolean;
begin
  select public.rooh_safe_jsonb(notes) into n from public.products where id = p_product_id;
  if n is null or n ->> 'product_type' is distinct from 'box' then
    return;
  end if;
  sealed := case when coalesce(n ->> 'stock_quantity', '') ~ '^-?[0-9]+$' then (n ->> 'stock_quantity')::int end;
  -- A piece is on sale while loose pieces are left and it has a price.
  update public.product_variants
  set status = case when loose_qty > 0 and price > 0 then 'active' else 'hidden' end, updated_at = now()
  where product_id = p_product_id and kind = 'piece' and status <> 'archived'
    and status is distinct from case when loose_qty > 0 and price > 0 then 'active' else 'hidden' end;
  sellable := coalesce(sealed, 1) > 0
    or exists (select 1 from public.product_variants where product_id = p_product_id and kind = 'piece' and status = 'active');
  -- The box row hides only while loose pieces are on sale without it. When nothing at all can be sold it stays
  -- listed, so the box page shows out of stock like any perfume instead of "not found".
  update public.product_variants
  set status = s.want, updated_at = now()
  from (select case when coalesce(sealed, 1) > 0 or not sellable then 'active' else 'hidden' end as want) s
  where product_id = p_product_id and kind = 'box' and status <> 'archived' and status <> s.want;
  update public.products set in_stock = sellable where id = p_product_id and in_stock is distinct from sellable;
end;
$function$;

-- Re-apply to the boxes already saved.
select public.rou7_refresh_box(id) from public.products where public.rooh_safe_jsonb(notes) ->> 'product_type' = 'box';
