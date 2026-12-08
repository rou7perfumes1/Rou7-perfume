// One-off generator: phase 1 up/down migrations reuse create_public_order / get_public_catalog
// from the baseline verbatim, so the patch stays small and reviewable.
import { readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('../', import.meta.url);
const base = readFileSync(new URL('migrations/20261208000000_baseline.sql', dir), 'utf8').replace(/\r\n/g, '\n');
const fn = name => {
  const start = base.indexOf(`create or replace function public.${name}(`);
  const end = base.indexOf('$function$;', base.indexOf('$function$', start) + 10) + '$function$;'.length;
  if (start < 0) throw new Error(name);
  return base.slice(start, end);
};
const swap = (text, from, to) => {
  if (!text.includes(from)) throw new Error('patch anchor missing: ' + from.slice(0, 60));
  return text.replace(from, to);
};
let order = fn('create_public_order');
order = swap(order, '  v_matched_size jsonb;\n', '  v_matched_size jsonb;\n  v_variant_id uuid;\n  v_variant_status text;\n');
order = swap(order, '      -- Determine original & sale prices identically to storefront pricing engine\n',
`      -- Resolve the variant row for this size; hidden/archived sizes cannot be bought.
      v_variant_id := NULL;
      v_variant_status := NULL;
      SELECT v.id, v.status INTO v_variant_id, v_variant_status
      FROM public.product_variants v
      WHERE v.product_id::text = v_prod_row.id_text
        AND v.label = btrim(coalesce(v_selected_size, 'إزازة كاملة'))
      LIMIT 1;
      IF v_variant_status IS NOT NULL AND v_variant_status <> 'active' THEN
        RAISE EXCEPTION 'SIZE_UNAVAILABLE';
      END IF;

      -- Determine original & sale prices identically to storefront pricing engine
`);
order = swap(order, "        'selectedSize', v_selected_size\n", "        'selectedSize', v_selected_size,\n        'variant_id', v_variant_id\n");
const head = readFileSync(new URL('phase1/up.head.sql', dir), 'utf8').replace(/\r\n/g, '\n');
writeFileSync(new URL('migrations/20261208010000_variants_categories.sql', dir), `${head}${order}\n`);
writeFileSync(new URL('rollback/20261208010000_variants_categories.down.sql', dir),
`-- Rollback of phase 1. Run on the local DB with:
--   docker exec -i supabase_db_Rou7-perfume psql -U postgres -v ON_ERROR_STOP=1 < supabase/rollback/20261208010000_variants_categories.down.sql
-- Data in products (name, price, notes JSON) is untouched by phase 1, so nothing is lost.
begin;
drop trigger if exists rou7_products_attrs on public.products;
drop trigger if exists rou7_products_variants on public.products;
drop trigger if exists rou7_brands_sync on public.products;
drop function if exists public.get_public_categories();
drop function if exists public.rou7_brands_trigger();
drop function if exists public.rou7_sync_brands();
drop function if exists public.rou7_products_variants_trigger();
drop function if exists public.rou7_sync_product_variants(uuid);
drop function if exists public.rou7_products_attrs_from_notes();
drop table if exists public.product_variants;
drop table if exists public.product_categories;
drop table if exists public.categories;
alter table public.products
  drop column if exists brand_id, drop column if exists concentration, drop column if exists family,
  drop column if exists notes_top, drop column if exists notes_heart, drop column if exists notes_base,
  drop column if exists season_list, drop column if exists longevity_score, drop column if exists sillage_score;
drop table if exists public.brands;
drop function if exists public.rou7_size_ml(text);
drop function if exists public.rou7_num(text);
${fn('get_public_catalog')}
${fn('create_public_order')}
delete from supabase_migrations.schema_migrations where version = '20261208010000';
commit;
`);
console.log('ok');
