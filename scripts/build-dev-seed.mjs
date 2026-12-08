// Builds supabase/seed.sql from the PUBLIC production catalog (same data any visitor gets).
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { SUPABASE_URL, SUPABASE_ANON } = require(process.argv[2] + '/constants.js');
const rpc = (fn, body) => fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
  method: 'POST', headers: { apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(body) }).then(r => { if (!r.ok) throw new Error(fn + ' ' + r.status); return r.json(); });
const products = await rpc('get_public_catalog', { p_in_stock_only: false });
const sys = [];
for (const name of ['__system_announcements__', '__system_brands__']) {
  const c = await rpc('get_public_config', { p_name: name });
  if (c.found) sys.push({ id: crypto.randomUUID(), name, price: 0, in_stock: false, notes: JSON.stringify(c.data) });
}
sys.push({ id: crypto.randomUUID(), name: '__system_orders_meta__', price: 0, in_stock: false, notes: '{}' });
const cols = ['id','name','latin','price','category','notes','image_url','tag','is_featured','in_stock','sort_order','created_at','box_items','is_custom_box','extra_item_price','max_box_items'];
const rows = products.map(p => Object.fromEntries(cols.filter(c => p[c] !== undefined).map(c => [c, p[c]])));
const json = JSON.stringify([...rows, ...sys]).replaceAll("'", "''");
writeFileSync(process.argv[2] + '/supabase/seed.sql',
`-- DEV ONLY seed for the local Supabase (npx supabase db reset). Never run on production.
-- Products come from the public catalog (cost/supplier already stripped). No orders, no customers.
insert into public.products
select * from jsonb_populate_recordset(null::public.products, '${json}'::jsonb);
`);
console.log('products', rows.length, 'system', sys.length);
