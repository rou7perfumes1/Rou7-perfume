// One-off generator: the coupons up/down migrations patch create_public_order (phase 3) and
// rooh_begin_bosta_checkout (baseline) verbatim, so the rest of both functions stays byte-for-byte the same.
import { readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, dir), 'utf8').replace(/\r\n/g, '\n');
const fn = (text, name) => {
  const start = text.indexOf(`create or replace function public.${name}(`);
  if (start < 0) throw new Error(name);
  const end = text.indexOf('$function$;', text.indexOf('$function$', start) + 10) + '$function$;'.length;
  return text.slice(start, end);
};
const swap = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error('patch anchor: ' + from.slice(0, 70));
  return text.split(from).join(to); // split/join: no $-pattern surprises
};

const oldOrder = fn(read('migrations/20261208030000_bosta_meta.sql'), 'create_public_order');
const oldBegin = fn(read('migrations/20261208000000_baseline.sql'), 'rooh_begin_bosta_checkout');

let order = swap(oldOrder, 'p_address text, p_items jsonb)', 'p_address text, p_items jsonb, p_coupon text default null)');
order = swap(order, '  v_customer_id uuid := NULL;\n', '  v_customer_id uuid := NULL;\n  v_coupon jsonb;\n  v_discount numeric := 0;\n');
order = swap(order, '  IF v_total <= 0 THEN\n    RAISE EXCEPTION \'INVALID_ORDER_TOTAL\';\n  END IF;\n',
  `  IF v_total <= 0 THEN\n    RAISE EXCEPTION 'INVALID_ORDER_TOTAL';\n  END IF;\n
  -- Coupon last, on the final item prices. Raises COUPON_* when the code does not apply.
  IF nullif(btrim(coalesce(p_coupon, '')), '') IS NOT NULL THEN
    v_coupon := public.rou7_coupon_discount(p_coupon, v_total, v_phone, true);
    v_discount := (v_coupon ->> 'discount')::numeric;
  END IF;
`);
order = swap(order, 'INSERT INTO public.orders (order_number, customer_name, phone, address, items, total, status, user_id)\n  VALUES (v_order_number, v_name, v_phone, v_address, v_order_items, v_total, \'pending\', v_customer_id)',
  'INSERT INTO public.orders (order_number, customer_name, phone, address, items, total, status, user_id, coupon_code, discount)\n  VALUES (v_order_number, v_name, v_phone, v_address, v_order_items, v_total - v_discount, \'pending\', v_customer_id, v_coupon ->> \'code\', v_discount)');
order = swap(order, "    'total', v_total,\n", "    'total', v_total - v_discount,\n    'subtotal', v_total,\n    'discount', v_discount,\n    'coupon_code', v_coupon ->> 'code',\n");

const begin = swap(oldBegin, "p_order->>'address', p_order->'items');", "p_order->>'address', p_order->'items', p_order->>'coupon');");

const head = read('coupons/up.head.sql');
writeFileSync(new URL('migrations/20261208040000_coupons.sql', dir), `${head}-- ── create_public_order takes an optional coupon (same name, one more argument) ──
drop function public.create_public_order(text, text, text, jsonb);
${order}
revoke all on function public.create_public_order(text, text, text, jsonb, text) from public;
grant execute on function public.create_public_order(text, text, text, jsonb, text) to anon, authenticated;

-- ── The Bosta checkout passes the coupon on (its total check already compares the final total) ──
${begin}
`);
writeFileSync(new URL('rollback/20261208040000_coupons.down.sql', dir), `-- Rollback of the coupons migration. Run on the local DB with:
--   docker exec -i supabase_db_Rou7-perfume psql -U postgres -v ON_ERROR_STOP=1 < supabase/rollback/20261208040000_coupons.down.sql
-- Loses: all coupons, and which coupon each order used. Order totals stay as they were charged.
begin;
drop function public.create_public_order(text, text, text, jsonb, text);
${oldOrder}
grant execute on function public.create_public_order(text, text, text, jsonb) to anon, authenticated;
${oldBegin}
drop function if exists public.check_coupon(text, numeric);
drop function if exists public.rou7_coupon_discount(text, numeric, text, boolean);
drop function if exists public.rou7_phone_key(text);
alter table public.orders drop column if exists coupon_code, drop column if exists discount;
drop table if exists public.coupons;
delete from supabase_migrations.schema_migrations where version = '20261208040000';
commit;
`);
console.log('ok');
