-- Staff roles and the activity log against the local DB. One transaction, rolled back.
begin;
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000f0a01', 'authenticated', 'authenticated', 'st-admin@rou7.test', now(), '{"role":"admin"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000f0a02', 'authenticated', 'authenticated', 'st-packer@rou7.test', now(), '{"roles":["packer"]}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000f0a03', 'authenticated', 'authenticated', 'st-support@rou7.test', now(), '{"roles":["support"]}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000f0a04', 'authenticated', 'authenticated', 'st-new@rou7.test', now(), '{}', '{}', now(), now());
insert into public.orders (id, order_number, customer_name, phone, address, items, total, status) values
  ('00000000-0000-4000-8000-0000000f0b01', 'RO-STAFFT01', 'Test', '01000000077', 'x', '[]', 100, 'confirmed'),
  ('00000000-0000-4000-8000-0000000f0b02', 'RO-STAFFT02', 'Test', '01000000077', 'x', '[]', 100, 'pending');

set local role authenticated;
-- Packer.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000f0a02","role":"authenticated","aal":"aal2","app_metadata":{"roles":["packer"]}}';
do $$ declare code text; n int; begin
  assert (select count(*) from public.orders where order_number like 'RO-STAFFT%') = 2, 'packer reads orders';
  update public.orders set status = 'packing' where order_number = 'RO-STAFFT01';
  get diagnostics n = row_count; assert n = 1, 'packer: confirmed -> packing';
  begin update public.orders set status = 'confirmed' where order_number = 'RO-STAFFT02'; code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'STAFF_STATUS_NOT_ALLOWED', 'packer cannot confirm: ' || code;
  begin update public.orders set phone = '01111111111' where order_number = 'RO-STAFFT01'; code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'STAFF_FIELD_NOT_ALLOWED', 'packer cannot edit the order: ' || code;
  update public.products set name = name where name = '__system_announcements__';
  get diagnostics n = row_count; assert n = 0, 'packer cannot touch products';
  begin perform public.rooh_admin_list_customers(); code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'ADMIN_REQUIRED', 'packer has no customers list: ' || code;
  assert (select count(*) from public.admin_activity) = 0, 'packer cannot read the log';
end $$;
-- Without the authenticator step (aal1) a role gives nothing.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000f0a02","role":"authenticated","aal":"aal1","app_metadata":{"roles":["packer"]}}';
do $$ begin assert (select count(*) from public.orders) = 0, 'aal1 sees no orders'; end $$;
-- A JWT claiming admin means nothing if auth.users does not say so.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000f0a04","role":"authenticated","aal":"aal2","app_metadata":{"role":"admin"}}';
do $$ begin assert not public.is_rooh_admin(), 'roles come from auth.users'; end $$;

-- Support.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000f0a03","role":"authenticated","aal":"aal2","app_metadata":{"roles":["support"]}}';
do $$ declare code text; begin
  update public.orders set status = 'cancelled' where order_number = 'RO-STAFFT02';
  assert (select status from public.orders where order_number = 'RO-STAFFT02') = 'cancelled', 'support: pending -> cancelled';
  begin update public.orders set status = 'shipped' where order_number = 'RO-STAFFT01'; code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'STAFF_STATUS_NOT_ALLOWED', 'support cannot ship: ' || code;
  perform public.rooh_admin_list_customers();
  begin perform public.rooh_admin_list_staff(); code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'ADMIN_REQUIRED', 'support cannot manage staff: ' || code;
end $$;

-- Admin.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000f0a01","role":"authenticated","aal":"aal2","app_metadata":{"role":"admin"}}';
do $$ declare code text; begin
  perform public.rooh_admin_set_staff_roles(' ST-NEW@rou7.test ', array['support', 'packer', 'support']);
  assert (select x -> 'roles' from jsonb_array_elements(public.rooh_admin_list_staff()) x where x ->> 'email' = 'st-new@rou7.test') = '["packer", "support"]'::jsonb, 'roles saved';
  perform public.rooh_admin_set_staff_roles('st-packer@rou7.test', '{}');
  begin perform public.rooh_admin_set_staff_roles('st-admin@rou7.test', array['packer']); code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'CANNOT_REMOVE_OWN_ADMIN', code;
  begin perform public.rooh_admin_set_staff_roles('st-new@rou7.test', array['owner']); code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'INVALID_ROLE', code;
  begin perform public.rooh_admin_set_staff_roles('nobody@rou7.test', array['packer']); code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'USER_NOT_FOUND', code;
  assert exists (select 1 from public.admin_activity where email = 'st-packer@rou7.test' and target = 'orders' and label = 'RO-STAFFT01'
                 and details ->> 'to' = 'packing'), 'packer status change logged';
  assert exists (select 1 from public.admin_activity where email = 'st-admin@rou7.test' and action = 'roles' and label = 'st-new@rou7.test'), 'role change logged';
  assert not exists (select 1 from public.admin_activity where target = 'orders' and action = 'insert' and label like 'RO-STAFFT%'), 'postgres inserts are not staff edits';
end $$;

-- Removing a role works on the next request, without waiting for the token to expire.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000f0a02","role":"authenticated","aal":"aal2","app_metadata":{"roles":["packer"]}}';
do $$ begin assert (select count(*) from public.orders) = 0, 'removed packer sees nothing'; end $$;
reset role;
select 'STAFF_DB_OK';
rollback;
