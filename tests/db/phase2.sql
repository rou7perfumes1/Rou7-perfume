-- Runs inside a transaction that is rolled back (see tests/db-phase2.test.mjs).
\set ON_ERROR_STOP on
begin;
-- The admin check reads roles from auth.users, so the test admin is a real (rolled back) user.
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000ad999', 'authenticated', 'authenticated', 'test-admin@rou7.test', now(), '{"role":"admin"}', '{}', now(), now());
-- packaging rules from the dev seed would change the numbers below (rolled back at the end)
delete from public.packaging_rules;

do $$
declare
  pid uuid;
  old_b uuid;
  new_b uuid;
  vial uuid;
  sticker uuid;
  box uuid;
  r jsonb;
  oid uuid;
  cat jsonb;
  full_pid uuid;
begin
  insert into public.products (name, price, notes) values ('اختبار مخزون', 3000, jsonb_build_object(
    'stock_quantity', 4, 'cost_price', jsonb_build_object('amount', 2000, 'sizes', jsonb_build_object('100 مل', 2000)),
    'sizes', jsonb_build_array(
      jsonb_build_object('size', '100 مل', 'price', 3000),
      jsonb_build_object('size', '10 مل', 'price', 450),
      jsonb_build_object('size', '5 مل', 'price', 250)))::text)
  returning id into pid;

  -- untracked: no bottle registered yet, decants sell as before
  assert public.rou7_product_ml(pid) is null, 'untracked before first bottle';

  -- two bottles: the older one is used first (FIFO)
  insert into public.source_bottles (product_id, original_ml, remaining_ml, purchase_price, purchased_at, batch)
  values (pid, 100, 12, 2000, '2026-01-01', 'A') returning id into old_b;
  insert into public.source_bottles (product_id, original_ml, remaining_ml, purchase_price, purchased_at, batch)
  values (pid, 100, 100, 2500, '2026-06-01', 'B') returning id into new_b;
  assert public.rou7_product_ml(pid) = 112, 'ml total';
  assert (select count(*) from public.stock_movements where kind = 'purchase' and product_id = pid) = 2, 'purchases logged';

  insert into public.packaging_items (name, kind, unit_cost, stock_qty, low_stock_qty) values ('__test vial 10', 'vial', 12, 50, 10) returning id into vial;
  insert into public.packaging_items (name, kind, unit_cost, stock_qty) values ('__test sticker', 'sticker', 1.5, 100) returning id into sticker;
  insert into public.packaging_items (name, kind, unit_cost, stock_qty) values ('__test box', 'box', 20, 30) returning id into box;
  insert into public.packaging_rules (variant_kind, size_ml, packaging_item_id, qty) values ('decant', 10, vial, 1), ('decant', null, sticker, 1), ('full', null, box, 1);

  -- 2 x 10 ml = 20 ml: 12 from bottle A, 8 from bottle B
  r := public.create_public_order('Test Buyer', '01000000000', 'Cairo test address',
    jsonb_build_array(jsonb_build_object('id', pid, 'qty', 2, 'selectedSize', '10 مل')));
  select id into oid from public.orders where order_number = r ->> 'order_number';
  assert (select remaining_ml from public.source_bottles where id = old_b) = 0, 'old bottle emptied first';
  assert (select remaining_ml from public.source_bottles where id = new_b) = 92, 'rest from new bottle';
  assert (select stock_qty from public.packaging_items where id = vial) = 48, 'vials used';
  assert (select stock_qty from public.packaging_items where id = sticker) = 98, 'stickers used';
  assert (select stock_qty from public.packaging_items where id = box) = 30, 'no box for decants';
  assert (public.rooh_safe_jsonb((select notes from public.products where id = pid)) ->> 'stock_quantity')::int = 4, 'decants do not touch bottle pieces';
  -- cost: 12 ml x 20 + 8 ml x 25 = 440 + packaging 2 x 13.5 = 467
  assert (select sum(cost) from public.stock_movements where order_id = oid) = 467, 'cost recorded';

  -- cancel puts the ml back into the SAME bottles, and packaging back
  update public.orders set status = 'cancelled' where id = oid;
  assert (select remaining_ml from public.source_bottles where id = old_b) = 12, 'restored to bottle A';
  assert (select remaining_ml from public.source_bottles where id = new_b) = 100, 'restored to bottle B';
  assert (select stock_qty from public.packaging_items where id = vial) = 50, 'vials restored';
  -- cancelling again or switching cancelled -> returned changes nothing
  update public.orders set status = 'returned' where id = oid;
  assert public.rou7_product_ml(pid) = 112, 'restore is idempotent';
  -- re-opening the order takes the stock again
  update public.orders set status = 'confirmed' where id = oid;
  assert public.rou7_product_ml(pid) = 92, 're-opened order deducts again';
  update public.orders set status = 'returned' where id = oid;
  assert public.rou7_product_ml(pid) = 112, 'return restores';

  -- full bottle: pieces from notes.stock_quantity, box used, restored on cancel
  r := public.create_public_order('Test Buyer', '01000000000', 'Cairo test address',
    jsonb_build_array(jsonb_build_object('id', pid, 'qty', 1, 'selectedSize', '100 مل')));
  select id into oid from public.orders where order_number = r ->> 'order_number';
  assert (public.rooh_safe_jsonb((select notes from public.products where id = pid)) ->> 'stock_quantity')::int = 3, 'piece taken';
  assert (select stock_qty from public.packaging_items where id = box) = 29, 'box used';
  assert (select sum(cost) from public.stock_movements where order_id = oid and packaging_item_id is null) = 2000, 'bottle cost from notes';
  update public.orders set status = 'cancelled' where id = oid;
  assert (public.rooh_safe_jsonb((select notes from public.products where id = pid)) ->> 'stock_quantity')::int = 4, 'piece restored';

  -- not enough ml: whole order refused, nothing changed
  begin
    perform public.create_public_order('Test Buyer', '01000000000', 'Cairo test address',
      jsonb_build_array(jsonb_build_object('id', pid, 'qty', 12, 'selectedSize', '10 مل')));
    assert false, 'must refuse 120 ml';
  exception when raise_exception then
    assert sqlerrm = 'INSUFFICIENT_STOCK', 'got ' || sqlerrm;
  end;
  assert public.rou7_product_ml(pid) = 112, 'refused order changed nothing';

  -- size lock: with 7 ml left the 10 ml size disappears from the catalog, 5 ml stays
  update public.source_bottles set remaining_ml = 0 where id = new_b;
  update public.source_bottles set remaining_ml = 7 where id = old_b;
  assert (select count(*) from public.stock_movements where kind = 'adjust' and product_id = pid) = 2, 'manual changes logged';
  select e into cat from jsonb_array_elements(public.get_public_catalog(false)) e where e ->> 'id' = pid::text;
  assert (select array_agg(v ->> 'label' order by v ->> 'label') from jsonb_array_elements(cat -> 'variants') v) = array['100 مل', '5 مل'], 'locked 10 ml';

  -- decant-only perfume with every size locked leaves the catalog
  insert into public.products (name, price, notes) values ('تقسيمات فقط', 300, '{"sizes":[{"size":"10 مل","price":300}]}') returning id into full_pid;
  insert into public.source_bottles (product_id, original_ml, remaining_ml, purchase_price) values (full_pid, 50, 4, 1000);
  assert not exists (select 1 from jsonb_array_elements(public.get_public_catalog(false)) e where e ->> 'id' = full_pid::text), 'fully locked product hidden';

  -- packaging shortage never blocks a sale
  update public.packaging_items set stock_qty = 0 where id = sticker;
  perform public.create_public_order('Test Buyer', '01000000000', 'Cairo test address',
    jsonb_build_array(jsonb_build_object('id', pid, 'qty', 1, 'selectedSize', '5 مل')));
  assert (select stock_qty from public.packaging_items where id = sticker) = -1, 'sticker went negative';
  assert (select stock_qty from public.packaging_items where id = vial) = 50, '5 ml uses no 10 ml vial';
end $$;

-- admin-only functions refuse anyone else
set local role authenticated;
do $$ begin
  perform public.rooh_admin_inventory_alerts();
  assert false, 'non-admin must be refused';
exception when raise_exception then
  assert sqlerrm = 'ADMIN_REQUIRED';
end $$;
do $$ begin
  insert into public.stock_movements (kind) values ('adjust');
  assert false, 'movement log must be read-only for clients';
exception when insufficient_privilege then null;
end $$;
reset role;

-- admin view: alerts and margins
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000ad999","aal":"aal2","app_metadata":{"role":"admin"}}';
do $$
declare a jsonb; m jsonb;
begin
  a := public.rooh_admin_inventory_alerts();
  assert jsonb_array_length(a -> 'perfumes') >= 1, 'low ml alert';
  assert exists (select 1 from jsonb_array_elements(a -> 'packaging') e where e ->> 'name' = '__test sticker'), 'low packaging alert';
  select e into m from jsonb_array_elements(public.rooh_admin_variant_margins()) e
  where e ->> 'product_name' = 'اختبار مخزون' and e ->> 'label' = '10 مل';
  -- next FIFO bottle A: 20 EGP/ml x 10 = 200, + vial 12 (sticker 1.5) = 213.5, price 450
  assert (m ->> 'total_cost')::numeric = 213.5 and (m ->> 'margin')::numeric = 236.5, 'margin ' || m::text;
end $$;

rollback;
\echo PHASE2_DB_OK
