-- Coupons against the local DB. Everything runs in one transaction that is rolled back.
begin;
insert into public.coupons (code, kind, value, min_subtotal, max_uses, max_uses_per_phone) values
  ('TEN', 'percent', 10, 0, 2, 1), ('BIG', 'fixed', 100, 100000, null, null), ('PREV', 'percent', 10, 0, null, null);
insert into public.coupons (code, kind, value, ends_at, starts_at) values ('OLD', 'fixed', 50, now() - interval '1 day', now() - interval '2 day');
do $$
declare
  items jsonb := '[{"id":"5643bd83-8f44-45b8-adc4-ff480a7581c8","qty":1,"selectedSize":"10 مل"}]';
  r jsonb; plain jsonb; o public.orders%rowtype; code text;
begin
  plain := public.create_public_order('Plain', '01000000001', '1 شارع التجربة', items);
  r := public.create_public_order('Coupon', '01000000002', '1 شارع التجربة', items, ' ten ');
  assert (r->>'subtotal')::numeric = (plain->>'total')::numeric, 'subtotal is the price before the coupon';
  assert (r->>'discount')::numeric = round((plain->>'total')::numeric * 0.1), 'ten percent off';
  assert (r->>'total')::numeric = (r->>'subtotal')::numeric - (r->>'discount')::numeric;
  select * into o from public.orders where order_number = r->>'order_number';
  assert o.coupon_code = 'TEN' and o.discount = (r->>'discount')::numeric and o.total = (r->>'total')::numeric, 'order row';

  code := coalesce(public.create_public_order('Again', '+20 100 000 0002', '1 شارع التجربة', items, 'TEN')->>'error', 'none');
  assert code = 'COUPON_ALREADY_USED', 'one use per phone in any format: ' || code;

  perform public.create_public_order('Other', '01000000003', '1 شارع التجربة', items, 'TEN');
  code := coalesce(public.create_public_order('Late', '01000000004', '1 شارع التجربة', items, 'TEN')->>'error', 'none');
  assert code = 'COUPON_USED_UP', 'max uses: ' || code;

  update public.orders set status = 'cancelled' where order_number = r->>'order_number';
  perform public.create_public_order('Late', '01000000004', '1 شارع التجربة', items, 'TEN');

  code := coalesce(public.create_public_order('Xy Test', '01000000005', '1 شارع التجربة', items, 'BIG')->>'error', 'none');
  assert code = 'COUPON_MIN_SUBTOTAL', code;
  code := coalesce(public.create_public_order('Xy Test', '01000000005', '1 شارع التجربة', items, 'OLD')->>'error', 'none');
  assert code = 'COUPON_EXPIRED', code;
  code := coalesce(public.create_public_order('Xy Test', '01000000005', '1 شارع التجربة', items, 'NOPE')->>'error', 'none');
  assert code = 'COUPON_INVALID', code;
  assert (public.check_coupon('prev', 1000)->>'discount')::numeric = 100, 'preview';
  assert public.check_coupon('nope', 1000)->>'error' = 'COUPON_INVALID', 'wrong code is an error result';
  assert (select count(*) from public.coupon_attempts) >= 5, 'wrong tries are counted';
  -- after 10 wrong tries from one visitor, even a right code waits
  for i in 1..10 loop perform public.check_coupon('nope' || i, 1000); end loop;
  assert public.check_coupon('prev', 1000)->>'error' = 'RATE_LIMITED', 'limited';
  assert (select count(*) from public.orders where customer_name = 'Xy Test') = 0, 'no order for a wrong code';
end $$;

-- The store (anon) can preview a code but cannot read the coupon list.
set local role anon;
select (public.check_coupon('prev', 500)->>'discount');
do $$ begin
  perform 1 from public.coupons;
  raise exception 'anon read coupons';
exception when insufficient_privilege then null; end $$;
reset role;
select 'COUPONS_DB_OK';
rollback;
