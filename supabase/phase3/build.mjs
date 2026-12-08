// One-off generator: phase 3 up/down migrations patch the phase 2 create_public_order verbatim.
import { readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('../', import.meta.url);
const prev = readFileSync(new URL('migrations/20261208020000_inventory.sql', dir), 'utf8').replace(/\r\n/g, '\n');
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
order = swap(order, '  v_variant_status text;\n', '  v_variant_status text;\n  v_meta_id text;\n');
order = swap(order, 'SELECT v.id, v.status INTO v_variant_id, v_variant_status\n',
  'SELECT v.id, v.status, v.meta_content_id INTO v_variant_id, v_variant_status, v_meta_id\n');
order = swap(order, "        'variant_id', v_variant_id\n",
  "        'variant_id', v_variant_id,\n        -- the id Meta knows this size by (base size = product id)\n        'meta_content_id', v_meta_id\n");

const head = readFileSync(new URL('phase3/up.head.sql', dir), 'utf8').replace(/\r\n/g, '\n');
writeFileSync(new URL('migrations/20261208030000_bosta_meta.sql', dir),
  `${head}-- ── Order items carry the Meta content id of the size ─────────────────\n${order}\n`);
writeFileSync(new URL('rollback/20261208030000_bosta_meta.down.sql', dir),
`-- Rollback of phase 3. Run on the local DB with:
--   docker exec -i supabase_db_Rou7-perfume psql -U postgres -v ON_ERROR_STOP=1 < supabase/rollback/20261208030000_bosta_meta.down.sql
-- Loses: the last Bosta state code per order. Order items keep meta_content_id (harmless extra key).
begin;
drop function if exists public.rooh_bosta_webhook_update(text, text, integer, text);
${fn('create_public_order')}
alter table public.orders drop column if exists bosta_status_code, drop column if exists bosta_status_at;
delete from supabase_migrations.schema_migrations where version = '20261208030000';
commit;
`);
console.log('ok');
