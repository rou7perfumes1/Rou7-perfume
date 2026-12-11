-- Runs inside a transaction that is rolled back (see tests/db-boxes.test.mjs).
\set ON_ERROR_STOP on
begin;
-- The admin check reads roles from auth.users, so the test admin is a real (rolled back) user.
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000ad999', 'authenticated', 'authenticated', 'test-admin@rou7.test', now(), '{"role":"admin"}', '{}', now(), now());
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000ad999","aal":"aal2","app_metadata":{"role":"admin"}}';
do $$
declare
  pid uuid;
  r jsonb;
  oid uuid;
  st text;
  m jsonb;
  failed boolean;
begin
  insert into public.products (name, price, notes) values ('__test بوكس', 3000, jsonb_build_object(
    'product_type', 'box', 'stock_quantity', 1,
    'cost_price', jsonb_build_object('sizes', jsonb_build_object('البوكس كامل', 1200)),
    'sizes', jsonb_build_array(
      jsonb_build_object('size', 'البوكس كامل', 'price', 3000, 'kind', 'box'),
      jsonb_build_object('size', 'مون 20 مل', 'price', 700, 'kind', 'piece'),
      jsonb_build_object('size', 'ليل 20 مل', 'price', 600, 'kind', 'piece'),
      jsonb_build_object('size', 'عينة 5 مل', 'kind', 'piece')))::text)
  returning id into pid;

  -- before opening: box sellable, pieces hidden
  select status into st from public.product_variants where product_id = pid and label = 'البوكس كامل';
  assert st = 'active', 'box active: ' || st;
  assert not exists (select 1 from public.product_variants where product_id = pid and kind = 'piece' and status = 'active'), 'pieces hidden before open';

  -- piece cost = box cost / 3 pieces
  select e into m from jsonb_array_elements(public.rooh_admin_variant_margins(pid)) e where e ->> 'label' = 'مون 20 مل';
  assert (m ->> 'ml_cost')::numeric = 400, 'piece cost ' || m::text;

  -- open the last sealed box: pieces with a price become sellable, the product stays in stock
  r := public.rooh_admin_open_box(pid);
  assert (r ->> 'stock')::int = 0 and (r ->> 'pieces')::int = 3, 'open result ' || r::text;
  assert (select status from public.product_variants where product_id = pid and label = 'البوكس كامل') = 'hidden', 'box hidden at 0';
  assert (select status from public.product_variants where product_id = pid and label = 'مون 20 مل') = 'active', 'priced piece active';
  assert (select status from public.product_variants where product_id = pid and label = 'عينة 5 مل') = 'hidden', 'unpriced piece hidden';
  assert (select in_stock from public.products where id = pid), 'product still in stock';

  -- no sealed box left
  failed := false;
  begin perform public.rooh_admin_open_box(pid); exception when raise_exception then failed := sqlerrm = 'NO_SEALED_BOX'; end;
  assert failed, 'open with no sealed box refused';

  -- sell the piece: loose goes to 0, the piece hides
  r := public.create_public_order('Test Buyer', '01000000000', 'Cairo test address',
    jsonb_build_array(jsonb_build_object('id', pid, 'qty', 1, 'selectedSize', 'مون 20 مل')));
  select id into oid from public.orders where order_number = r ->> 'order_number';
  assert (select loose_qty from public.product_variants where product_id = pid and label = 'مون 20 مل') = 0, 'loose deducted';
  assert (select status from public.product_variants where product_id = pid and label = 'مون 20 مل') = 'hidden', 'sold-out piece hidden';
  assert (select notes::jsonb ->> 'stock_quantity' from public.products where id = pid) = '0', 'sealed count untouched';

  -- the same piece cannot be sold again, nor the box
  failed := false;
  begin
    perform public.create_public_order('Test Buyer', '01000000000', 'Cairo test address',
      jsonb_build_array(jsonb_build_object('id', pid, 'qty', 1, 'selectedSize', 'مون 20 مل')));
  exception when others then failed := true; end;
  assert failed, 'sold-out piece refused';
  failed := false;
  begin
    perform public.create_public_order('Test Buyer', '01000000000', 'Cairo test address',
      jsonb_build_array(jsonb_build_object('id', pid, 'qty', 1, 'selectedSize', 'البوكس كامل')));
  exception when others then failed := true; end;
  assert failed, 'sold-out box refused';
  failed := false;
  begin
    perform public.create_public_order('Test Buyer', '01000000000', 'Cairo test address',
      jsonb_build_array(jsonb_build_object('id', pid, 'qty', 1, 'selectedSize', 'عينة 5 مل')));
  exception when others then failed := true; end;
  assert failed, 'unpriced piece refused';

  -- cancelling gives the piece back to the loose count, not to the sealed boxes
  update public.orders set status = 'cancelled' where id = oid;
  assert (select loose_qty from public.product_variants where product_id = pid and label = 'مون 20 مل') = 1, 'loose restored';
  assert (select status from public.product_variants where product_id = pid and label = 'مون 20 مل') = 'active', 'piece back on sale';
  assert (select notes::jsonb ->> 'stock_quantity' from public.products where id = pid) = '0', 'sealed count unchanged by restore';

  -- the Meta feed never lists pieces
  assert not exists (select 1 from jsonb_array_elements(public.get_meta_feed_variants()) e
                     where e ->> 'product_id' = pid::text and e ->> 'label' <> 'البوكس كامل'), 'pieces not in Meta feed';

  -- swapping a piece for a new one: the new row must not take the removed row's SKU
  update public.products set notes = jsonb_set(notes::jsonb, '{sizes}', jsonb_build_array(
    notes::jsonb -> 'sizes' -> 0, jsonb_build_object('size', 'قطعة أ', 'kind', 'piece', 'price', null)))::text where id = pid;
  update public.products set notes = jsonb_set(notes::jsonb, '{sizes}', jsonb_build_array(
    notes::jsonb -> 'sizes' -> 0, jsonb_build_object('size', 'قطعة ب', 'kind', 'piece', 'price', null)))::text where id = pid;
  assert (select status from public.product_variants where product_id = pid and label = 'قطعة ب') = 'hidden', 'swapped piece saved';

  -- nothing left to sell (no sealed box, no loose piece): out of stock, but the box page still opens
  update public.product_variants set loose_qty = 0 where product_id = pid;
  perform public.rou7_refresh_box(pid);
  assert not (select in_stock from public.products where id = pid), 'empty box out of stock';
  assert (select status from public.product_variants where product_id = pid and kind = 'box') = 'active', 'empty box row listed';
  assert exists (select 1 from jsonb_array_elements(public.get_public_catalog(false)) e where e ->> 'id' = pid::text), 'empty box in catalog';
  -- turning a perfume into a box and renaming its row keeps the row and its Meta id
  insert into public.products (name, price, notes) values ('__test عطر بقى بوكس', 1900, jsonb_build_object('stock_quantity', 2)::text)
  returning id into pid;
  update public.products set notes = jsonb_build_object('product_type', 'box', 'stock_quantity', 2,
    'sizes', jsonb_build_array(
      jsonb_build_object('size', 'البوكس كامل', 'price', 1900, 'kind', 'box'),
      jsonb_build_object('size', 'قطعة 20 مل', 'price', 500, 'kind', 'piece')))::text
  where id = pid;
  assert (select count(*) from public.product_variants where product_id = pid and kind in ('full', 'box')) = 1, 'one whole-box row, none archived';
  assert (select meta_content_id from public.product_variants where product_id = pid and label = 'البوكس كامل') = pid::text, 'box keeps the product Meta id';
  assert (select kind from public.product_variants where product_id = pid and label = 'البوكس كامل') = 'box', 'renamed row is the box';
end $$;
select 'BOXES_DB_OK';
rollback;
