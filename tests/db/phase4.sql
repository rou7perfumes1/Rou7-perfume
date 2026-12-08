-- Admin writes made the way /admin makes them: role authenticated with an aal2 admin JWT. Rolled back.
\set ON_ERROR_STOP on
begin;
-- The admin check reads roles from auth.users, so the test admin is a real (rolled back) user.
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000ad999', 'authenticated', 'authenticated', 'test-admin@rou7.test', now(), '{"role":"admin"}', '{}', now(), now());
-- No other write as postgres before this point: plpgsql caches the trigger plan (and its permission check) per session.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000ad999","role":"authenticated","aal":"aal2","app_metadata":{"role":"admin"}}';

do $$
declare pid uuid := '5643bd83-8f44-45b8-adc4-ff480a7581c8';
begin
  -- saving notes runs the attrs + variants triggers as the admin
  update public.products set notes = '{"brand":"Afnan","concentration":"edp","main_accord":"Woody","sizes":[{"size":"100 مل","price":950},{"size":"10 مل","price":160},{"size":"5 مل","price":90},{"size":"30 مل","price":400}]}'
   where id = pid;
  assert (select brand_id from public.products where id = pid) = 'afnan', 'brand from notes';
  assert (select concentration from public.products where id = pid) = 'edp', 'concentration';
  assert (select count(*) from public.product_variants where product_id = pid and status <> 'archived') = 4, 'new size became a variant';
  assert (select price from public.product_variants where product_id = pid and label = '10 مل') = 160, 'price synced';

  update public.product_variants set status = 'hidden', weight_g = 30 where product_id = pid and label = '5 مل';
  assert (select status from public.product_variants where product_id = pid and label = '5 مل') = 'hidden', 'hide size';

  delete from public.product_categories where product_id = pid;
  insert into public.product_categories (product_id, category_id) select pid, id from public.categories limit 1;
  assert (select count(*) from public.product_categories where product_id = pid) = 1, 'category link';
end $$;

-- a signed-in customer (no admin role) cannot change products
set local request.jwt.claims = '{"role":"authenticated","aal":"aal2","app_metadata":{}}';
do $$
begin
  update public.products set price = 1 where id = '5643bd83-8f44-45b8-adc4-ff480a7581c8';
  assert not found, 'non-admin update is filtered by RLS';
end $$;

select 'PHASE4_DB_OK';
rollback;
