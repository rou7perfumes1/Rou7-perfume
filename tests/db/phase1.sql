-- Runs inside a transaction that is rolled back (see tests/db-phase1.test.mjs).
\set ON_ERROR_STOP on
begin;
set local role postgres;

do $$
declare
  pid uuid;
  v record;
  r jsonb;
  base_id uuid;
  ten_id uuid;
  cat jsonb;
begin
  insert into public.products (name, latin, price, category, notes)
  values ('اختبار', 'Test Scent', 3000, 'unisex', jsonb_build_object(
    'brand', 'Afnan', 'main_accord', 'Woody', 'seasons', 'winter,night', 'longevity', '4', 'sillage', '3',
    'stock_quantity', 5,
    'sizes', jsonb_build_array(
      jsonb_build_object('size', '100 مل', 'price', 3000, 'sale_price', 2700),
      jsonb_build_object('size', '١٠ مل', 'price', 450),
      jsonb_build_object('size', '5 ml', 'price', 250)))::text)
  returning id into pid;

  -- attributes copied from notes
  select * into v from public.products where id = pid;
  assert v.brand_id = 'afnan', 'brand linked';
  assert v.family = 'Woody' and v.longevity_score = 4 and v.season_list = '{night,winter}', 'attrs copied';

  -- variants created, decant sizes detected, base keeps product UUID for Meta
  assert (select count(*) from public.product_variants where product_id = pid and status = 'active') = 3, '3 variants';
  select id into base_id from public.product_variants where product_id = pid and label = '100 مل';
  assert (select meta_content_id from public.product_variants where id = base_id) = pid::text, 'base meta id = product id';
  assert (select kind from public.product_variants where id = base_id) = 'full', '100 ml is full';
  select id into ten_id from public.product_variants where product_id = pid and label = '١٠ مل';
  assert (select kind || size_ml from public.product_variants where id = ten_id) = 'decant10.0', '10 ml decant';
  assert (select meta_content_id from public.product_variants where id = ten_id) = pid::text || '_10ml', 'decant meta id';

  -- removing a size archives it; adding it back revives the same row
  update public.products set notes = jsonb_set(notes::jsonb, '{sizes}', (notes::jsonb -> 'sizes') - 1)::text where id = pid;
  assert (select status from public.product_variants where id = ten_id) = 'archived', 'removed size archived';
  select e into cat from jsonb_array_elements(public.get_public_catalog(false)) e where e ->> 'id' = pid::text;
  assert jsonb_array_length(cat -> 'variants') = 2, 'catalog hides archived variants';
  update public.products set notes = jsonb_set(notes::jsonb, '{sizes}', (notes::jsonb -> 'sizes') || jsonb_build_array(jsonb_build_object('size', '١٠ مل', 'price', 500)))::text where id = pid;
  assert (select status || price from public.product_variants where id = ten_id) = 'active500.00', 'size revived with new price';

  -- order carries variant_id and server price
  r := public.create_public_order('Test Buyer', '01000000000', 'Cairo test address', jsonb_build_array(
    jsonb_build_object('id', pid, 'qty', 2, 'selectedSize', '100 مل')));
  assert (r -> 'items' -> 0 ->> 'variant_id')::uuid = base_id, 'order item has variant_id';
  assert (r ->> 'total')::numeric = 5400, 'sale price used';

  -- product without sizes gets one full-bottle variant
  insert into public.products (name, price, notes) values ('بدون أحجام', 900, '{"stock_quantity": 2}') returning id into pid;
  assert (select label || kind from public.product_variants where product_id = pid) = 'إزازة كاملةfull', 'default full variant';
  r := public.create_public_order('Test Buyer', '01000000000', 'Cairo test address', jsonb_build_array(jsonb_build_object('id', pid, 'qty', 1)));
  assert r -> 'items' -> 0 ->> 'variant_id' is not null, 'default variant on order';

  -- hidden size cannot be ordered
  update public.product_variants set status = 'hidden' where product_id = pid;
  begin
    perform public.create_public_order('Test Buyer', '01000000000', 'Cairo test address', jsonb_build_array(jsonb_build_object('id', pid, 'qty', 1)));
    assert false, 'hidden variant must be refused';
  exception when raise_exception then
    assert sqlerrm = 'SIZE_UNAVAILABLE', 'got ' || sqlerrm;
  end;

  -- brands row edits mirror into public.brands
  update public.products set notes = (public.rooh_safe_jsonb(notes) || '[{"id":"newb","name_ar":"جديد","name_en":"Newb"}]'::jsonb)::text
  where name = '__system_brands__';
  assert exists (select 1 from public.brands where id = 'newb'), 'brand mirrored';

  -- categories visible publicly, nested
  assert exists (select 1 from jsonb_array_elements(public.get_public_categories()) e where e ->> 'parent_id' is not null), 'nested categories';
end $$;

-- anon cannot touch the new tables directly
set local role anon;
do $$ begin
  perform 1 from public.product_variants;
  assert false, 'anon must not read product_variants';
exception when insufficient_privilege then null;
end $$;

rollback;
\echo PHASE1_DB_OK
