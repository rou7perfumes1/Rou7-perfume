-- Raise every perfume price and sale price by 5%, rounded up to the next 50 EGP (1586 -> 1600).
-- Prices live in products.price and in products.notes (sale_price, sizes[].price, sizes[].sale_price);
-- the rou7_products_variants trigger copies them into product_variants.
-- The old values are kept in backup_20261209.product_prices so the rollback restores them exactly.

create schema if not exists backup_20261209;

create table backup_20261209.product_prices as
  select id, price, notes from public.products;
alter table backup_20261209.product_prices enable row level security;

create function pg_temp.raise_price(v jsonb) returns jsonb language sql immutable as $$
  select case
    when public.rou7_num(v #>> '{}') is null or public.rou7_num(v #>> '{}') <= 0 then v
    when jsonb_typeof(v) = 'number' then to_jsonb((ceil(public.rou7_num(v #>> '{}') * 1.05 / 50) * 50)::int)
    else to_jsonb(((ceil(public.rou7_num(v #>> '{}') * 1.05 / 50) * 50)::int)::text)
  end
$$;

update public.products p
set price = case when p.price > 0 then ceil(p.price * 1.05 / 50) * 50 else p.price end,
    notes = (
      select (
        case when n ? 'sale_price' then jsonb_set(n, '{sale_price}', pg_temp.raise_price(n -> 'sale_price')) else n end
        || case when jsonb_typeof(n -> 'sizes') = 'array' then jsonb_build_object('sizes', (
             select coalesce(jsonb_agg(
               case when jsonb_typeof(e) <> 'object' then e else
                 e || jsonb_build_object('price', pg_temp.raise_price(e -> 'price'))
                   || case when e ? 'sale_price' then jsonb_build_object('sale_price', pg_temp.raise_price(e -> 'sale_price')) else '{}'::jsonb end
               end order by i), '[]'::jsonb)
             from jsonb_array_elements(n -> 'sizes') with ordinality as s(e, i)))
           else '{}'::jsonb end
      )::text
      from (select public.rooh_safe_jsonb(p.notes) as n) x
    )
where p.name not like '\_\_system\_%' escape '\'
  and jsonb_typeof(public.rooh_safe_jsonb(p.notes)) = 'object';
