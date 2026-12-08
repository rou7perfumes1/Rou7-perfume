-- Rollback of the flat packaging price migration. Run on the local DB with:
--   docker exec -i supabase_db_Rou7-perfume psql -U postgres -v ON_ERROR_STOP=1 < supabase/rollback/20261208080000_packaging_flat_cost.down.sql
-- Loses nothing: per-type items stay as normal items; they may show as running out until their count is set.
begin;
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

alter table public.packaging_items drop column track_stock;
commit;
