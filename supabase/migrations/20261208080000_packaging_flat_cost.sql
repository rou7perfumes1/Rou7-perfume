-- Packaging as one price per type (full bottle, each decant size), set from the inventory page.
-- Those per-type items carry no stock count, so they never raise a "running out" alert.
-- Rollback: supabase/rollback/20261208080000_packaging_flat_cost.down.sql

alter table public.packaging_items add column track_stock boolean not null default true;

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
      where i.is_active and i.track_stock and i.stock_qty <= i.low_stock_qty
    ), '[]'::jsonb)
  );
end;
$function$;
