// One-off generator: phase 2 up/down migrations patch the phase 1 functions verbatim.
import { readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('../', import.meta.url);
const prev = readFileSync(new URL('migrations/20261208010000_variants_categories.sql', dir), 'utf8').replace(/\r\n/g, '\n');
const fn = name => {
  const start = prev.indexOf(`create or replace function public.${name}(`);
  if (start < 0) throw new Error(name);
  const end = prev.indexOf('$function$;', prev.indexOf('$function$', start) + 10) + '$function$;'.length;
  return prev.slice(start, end);
};
const swap = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error('patch anchor: ' + from.slice(0, 70));
  return text.split(from).join(to); // split/join: no $-pattern surprises
};

let order = fn('create_public_order');
order = swap(order, '  v_customer_id uuid := NULL;\n', '  v_customer_id uuid := NULL;\n  v_order_id uuid;\n');
const stockStart = order.indexOf('      -- Check & atomically decrement inventory if stock_quantity is tracked\n');
const stockEnd = order.indexOf('      v_total := v_total + (v_unit_price * v_qty_int);\n', stockStart);
if (stockStart < 0 || stockEnd < 0) throw new Error('stock block');
order = order.slice(0, stockStart)
  + '      -- Stock (ml from source bottles, or bottle pieces) is taken after the order row exists:\n'
  + '      -- see public.rou7_deduct_order_stock, called below in the same transaction.\n\n'
  + order.slice(stockEnd);
order = swap(order,
  "  VALUES (v_order_number, v_name, v_phone, v_address, v_order_items, v_total, 'pending', v_customer_id);\n",
  "  VALUES (v_order_number, v_name, v_phone, v_address, v_order_items, v_total, 'pending', v_customer_id)\n  RETURNING id INTO v_order_id;\n\n  -- Raises INSUFFICIENT_STOCK and rolls the whole order back when stock is short.\n  PERFORM public.rou7_deduct_order_stock(v_order_id);\n");

let catalog = fn('get_public_catalog');
catalog = swap(catalog, "WHERE v.product_id = p.id AND v.status = 'active'\n          ),",
  "WHERE v.product_id = p.id AND v.status = 'active'\n              -- sizes without enough ml left are locked automatically\n              AND public.rou7_variant_in_stock(v.kind, v.size_ml, p.id)\n          ),");
catalog = swap(catalog, "AND EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = p.id AND v.status = 'active')",
  "AND EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = p.id AND v.status = 'active'\n                  AND public.rou7_variant_in_stock(v.kind, v.size_ml, p.id))");

const head = readFileSync(new URL('phase2/up.head.sql', dir), 'utf8').replace(/\r\n/g, '\n');
writeFileSync(new URL('migrations/20261208020000_inventory.sql', dir),
  `${head}-- ── Catalog and orders use the stock rules ─────────────────────────────\n${catalog}\n\n${order}\n`);
writeFileSync(new URL('rollback/20261208020000_inventory.down.sql', dir),
`-- Rollback of phase 2. Run on the local DB with:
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
${fn('get_public_catalog')}
${fn('create_public_order')}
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
`);
console.log('ok');
