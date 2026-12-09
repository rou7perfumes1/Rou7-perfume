// One-off generator: limits wrong coupon tries. Patches create_public_order and rooh_begin_bosta_checkout
// from the coupons migration verbatim, so the rest of both functions stays byte-for-byte the same.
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
  return text.split(from).join(to);
};

const coupons = read('migrations/20261208040000_coupons.sql');
const oldOrder = fn(coupons, 'create_public_order');
const oldBegin = fn(coupons, 'rooh_begin_bosta_checkout');
const oldCheck = fn(coupons, 'check_coupon');

const order = swap(oldOrder,
  `  -- Coupon last, on the final item prices. Raises COUPON_* when the code does not apply.
  IF nullif(btrim(coalesce(p_coupon, '')), '') IS NOT NULL THEN
    v_coupon := public.rou7_coupon_discount(p_coupon, v_total, v_phone, true);
    v_discount := (v_coupon ->> 'discount')::numeric;
  END IF;
`,
  `  -- Coupon last, on the final item prices. A code that does not apply returns {"error": "COUPON_*"}
  -- instead of raising, so the wrong try is kept for the limit. Nothing was written before this point.
  IF nullif(btrim(coalesce(p_coupon, '')), '') IS NOT NULL THEN
    v_coupon := public.rou7_coupon_try(p_coupon, v_total, v_phone, true);
    IF v_coupon ? 'error' THEN
      RETURN jsonb_build_object('error', v_coupon ->> 'error');
    END IF;
    v_discount := (v_coupon ->> 'discount')::numeric;
  END IF;
`);
const begin = swap(oldBegin,
  "p_order->>'address', p_order->'items', p_order->>'coupon');\n",
  "p_order->>'address', p_order->'items', p_order->>'coupon');\n  if receipt ? 'error' then raise exception '%', receipt->>'error'; end if;\n");
const check = swap(oldCheck, 'return public.rou7_coupon_discount(p_code, p_subtotal, null, false);',
  'return public.rou7_coupon_try(p_code, p_subtotal, null, false);');

const head = read('coupon-limit/up.head.sql');
writeFileSync(new URL('migrations/20261208090000_coupon_try_limit.sql', dir), `${head}
${check}

${order}

${begin}
`);
writeFileSync(new URL('rollback/20261208090000_coupon_try_limit.down.sql', dir), `-- Rollback of the coupon try limit: wrong codes raise again, nothing is counted.
begin;
${oldCheck}

${oldOrder}

${oldBegin}
drop function if exists public.rou7_coupon_try(text, numeric, text, boolean);
drop function if exists public.rou7_coupon_source();
drop table if exists public.coupon_attempts;
delete from supabase_migrations.schema_migrations where version = '20261208090000';
commit;
`);
console.log('ok');
