-- Runs inside a transaction that is rolled back (see tests/db-phase3.test.mjs).
\set ON_ERROR_STOP on
begin;
delete from public.packaging_rules;
-- the server secret the API derives; only its hash is stored
insert into rou7_shipping.config values (true, true, encode(sha256(convert_to('test-secret', 'UTF8')), 'hex'))
  on conflict (singleton) do update set secret_hash = excluded.secret_hash;

do $$
declare
  pid uuid;
  b uuid;
  r jsonb;
  oid uuid;
  item jsonb;
begin
  insert into public.products (name, price, notes) values ('اختبار بوسطة', 3000, jsonb_build_object(
    'sizes', jsonb_build_array(jsonb_build_object('size', '100 مل', 'price', 3000), jsonb_build_object('size', '10 مل', 'price', 450)))::text)
  returning id into pid;
  insert into public.source_bottles (product_id, original_ml, remaining_ml, purchase_price) values (pid, 100, 50, 2000) returning id into b;

  r := public.create_public_order('Test Buyer', '01000000000', 'Cairo test address',
    jsonb_build_array(jsonb_build_object('id', pid, 'qty', 1, 'selectedSize', '10 مل'),
                      jsonb_build_object('id', pid, 'qty', 1, 'selectedSize', '100 مل')));
  select id into oid from public.orders where order_number = r ->> 'order_number';

  -- Meta content ids per size: base size = product id, others <id>_<ml>ml
  select it into item from public.orders o, jsonb_array_elements(o.items) it where o.id = oid and it ->> 'selectedSize' = '10 مل';
  assert item ->> 'meta_content_id' = pid::text || '_10ml', 'decant content id: ' || coalesce(item ->> 'meta_content_id', 'null');
  select it into item from public.orders o, jsonb_array_elements(o.items) it where o.id = oid and it ->> 'selectedSize' = '100 مل';
  assert item ->> 'meta_content_id' = pid::text, 'base content id';

  update public.orders set status = 'confirmed', bosta_tracking_number = '70990001', bosta_state = 'created' where id = oid;

  -- wrong secret is refused
  begin
    perform public.rooh_bosta_webhook_update('wrong', '70990001', 45, 'SEND');
    raise exception 'wrong secret accepted';
  exception when raise_exception then
    if sqlerrm <> 'CHECKOUT_SHIPPING_UNAVAILABLE' then raise; end if;
  end;

  assert public.rooh_bosta_webhook_update('test-secret', '00000000', 45, 'SEND') = false, 'unknown tracking';
  assert public.rooh_bosta_webhook_update('test-secret', '70990001', 24, 'SEND'), 'received at warehouse';
  assert (select status from public.orders where id = oid) = 'shipped', 'shipped';
  assert (select bosta_status_code from public.orders where id = oid) = 24, 'code recorded';
  -- exception only records the code
  perform public.rooh_bosta_webhook_update('test-secret', '70990001', 47, 'SEND');
  assert (select status from public.orders where id = oid) = 'shipped', 'exception keeps status';
  -- status never moves back
  perform public.rooh_bosta_webhook_update('test-secret', '70990001', 45, 'SEND');
  perform public.rooh_bosta_webhook_update('test-secret', '70990001', 21, 'SEND');
  assert (select status from public.orders where id = oid) = 'delivered', 'delivered stays';
  -- a return pickup does not move the order
  perform public.rooh_bosta_webhook_update('test-secret', '70990001', 46, 'CUSTOMER_RETURN_PICKUP');
  assert (select status from public.orders where id = oid) = 'delivered', 'return pickup only recorded';
  -- returned to business puts the ml back
  assert (select remaining_ml from public.source_bottles where id = b) = 40, 'ml taken';
  perform public.rooh_bosta_webhook_update('test-secret', '70990001', 46, 'SEND');
  assert (select status from public.orders where id = oid) = 'returned', 'returned';
  assert (select remaining_ml from public.source_bottles where id = b) = 50, 'ml restored on return';
  -- repeated webhook does not restore twice
  perform public.rooh_bosta_webhook_update('test-secret', '70990001', 46, 'SEND');
  assert (select remaining_ml from public.source_bottles where id = b) = 50, 'idempotent';
end $$;

select 'PHASE3_DB_OK';
rollback;
