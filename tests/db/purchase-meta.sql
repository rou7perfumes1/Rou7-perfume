-- Checkout saves the buyer's Meta browser ids; the notification claim hands them over once and deletes them.
-- Runs in one transaction that is rolled back.
begin;
-- Stand-ins for the prod secrets, inside this transaction only.
insert into rou7_shipping.config (singleton, enabled, secret_hash) values (true, true, encode(sha256(convert_to('shipsecret', 'UTF8')), 'hex'))
  on conflict (singleton) do update set enabled = true, secret_hash = excluded.secret_hash;
create or replace function rou7_notify.secret() returns text language sql stable security definer set search_path to ''
  as $f$ select repeat('a', 64) $f$;
do $$
declare
  items jsonb := '[{"id":"5643bd83-8f44-45b8-adc4-ff480a7581c8","qty":1,"selectedSize":"10 مل"}]';
  subtotal numeric;
  r jsonb; job jsonb; plain jsonb;
begin
  subtotal := (public.create_public_order('Price', '01000000009', '1 شارع التجربة', items)->>'total')::numeric;
  r := public.rooh_begin_bosta_checkout('shipsecret', gen_random_uuid(), repeat('b', 64), jsonb_build_object(
    'name', 'Mona Ali', 'phone', '01000000008', 'address', '1 شارع التجربة', 'items', items, 'subtotal', subtotal, 'fee', 60,
    'meta', jsonb_build_object('fbp', 'fb.1.1.2', 'fbc', 'fb.1.1.IwAR', 'client_ip', '41.33.10.5', 'user_agent', repeat('u', 900))));
  assert (select count(*) from rou7_notify.order_meta_context where order_number = r->>'order_number') = 1, 'ids saved with the order';
  assert (select char_length(user_agent) from rou7_notify.order_meta_context where order_number = r->>'order_number') = 512, 'long input is cut, not refused';

  job := public.rooh_claim_order_notifications(repeat('a', 64), r->>'order_number');
  assert job->'order'->'meta' = jsonb_build_object('fbp', 'fb.1.1.2', 'fbc', 'fb.1.1.IwAR', 'client_ip', '41.33.10.5', 'user_agent', repeat('u', 512)), 'claim returns them';
  assert not exists (select 1 from rou7_notify.order_meta_context where order_number = r->>'order_number'), 'claim deletes them';

  -- No ids (old client or fallback path): empty object, nothing stored.
  r := public.rooh_begin_bosta_checkout('shipsecret', gen_random_uuid(), repeat('c', 64), jsonb_build_object(
    'name', 'No Ids', 'phone', '01000000007', 'address', '1 شارع التجربة', 'items', items, 'subtotal', subtotal, 'fee', 60));
  job := public.rooh_claim_order_notifications(repeat('a', 64), r->>'order_number');
  assert job->'order'->'meta' = '{}'::jsonb, 'no ids: empty meta';
end $$;
select 'PURCHASE_META_DB_OK';
rollback;
