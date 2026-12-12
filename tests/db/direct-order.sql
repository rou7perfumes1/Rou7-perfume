-- Direct orders (the browser calling /rpc/create_public_order) against the local DB. Rolled back at the end.
begin;
insert into rou7_shipping.config (singleton, enabled, secret_hash) values (true, true, repeat('a', 64))
  on conflict (singleton) do update set enabled = true;
set local role anon;
do $$
declare
  items jsonb := '[{"id":"5643bd83-8f44-45b8-adc4-ff480a7581c8","qty":1,"selectedSize":"10 مل"}]';
  msg text;
begin
  -- Called from SQL (as rooh_begin_bosta_checkout does): no gate.
  perform public.create_public_order('Inner Call', '01000000009', '1 شارع التجربة', items);
  perform set_config('request.path', '/rpc/create_public_order', true);
  begin
    perform public.create_public_order('Direct', '01000000001', '1 شارع التجربة', items);
    raise exception 'direct order allowed while Bosta checkout is on';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'CHECKOUT_SHIPPING_ENABLED', msg;
  end;
end $$;
reset role;
update rou7_shipping.config set enabled = false;
set local role anon;
do $$
declare
  items jsonb := '[{"id":"5643bd83-8f44-45b8-adc4-ff480a7581c8","qty":1,"selectedSize":"10 مل"}]';
  msg text;
begin
  perform set_config('request.path', '/rpc/create_public_order', true);
  for i in 1..3 loop perform public.create_public_order('Direct', '01000000001', '1 شارع التجربة', items); end loop;
  begin
    perform public.create_public_order('Direct', '+20 100 000 0001', '1 شارع التجربة', items);
    raise exception 'fourth order in an hour from one phone allowed';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'RATE_LIMITED', msg;
  end;
  perform public.create_public_order('Other', '01000000002', '1 شارع التجربة', items);
end $$;
-- The order logic itself is not reachable from the API.
do $$ begin
  perform rou7_shipping.place_order('x', '01000000003', 'addr', '[]');
  raise exception 'anon reached place_order';
exception when insufficient_privilege then null; end $$;
reset role;
select 'DIRECT_ORDER_DB_OK';
rollback;
