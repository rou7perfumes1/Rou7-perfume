-- Guest reviews (no account) against the local DB. Everything runs in one transaction that is rolled back.
begin;
delete from public.product_reviews;
select set_config('test.perfume', (select id::text from public.products where name not like '\_\_system\_%' order by name limit 1), true),
       set_config('test.sys', (select id::text from public.products where name = '__system_announcements__'), true);
update public.products set notes = '{"guest_reviews_open": false}' where name = '__system_announcements__';
set local role anon;
set local request.headers = '{"x-forwarded-for": "203.0.113.7"}';
do $$
declare r jsonb; code text;
  perfume uuid := current_setting('test.perfume')::uuid;
begin
  begin perform public.submit_guest_review(perfume, 'سارة', 5, 'حلو'); code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'REVIEWS_CLOSED', 'closed unless the admin opens it: ' || code;
end $$;
reset role;
update public.products set notes = '{"guest_reviews_open": true}' where name = '__system_announcements__';
set local role anon;
do $$
declare r jsonb; code text;
  perfume uuid := current_setting('test.perfume')::uuid;
  sys uuid := current_setting('test.sys')::uuid;
begin
  r := public.submit_guest_review(perfume, '  سارة   أحمد ', 5, ' ريحته حلوة ');
  assert r->>'status' = 'pending', 'a guest review waits for the admin';
  foreach code in array array['م', 'شوف www.x.com', 'http://spam'] loop
    begin perform public.submit_guest_review(perfume, code, 4, ''); code := 'none'; exception when others then code := sqlerrm; end;
    assert code = 'INVALID_REVIEW', 'short names and links are refused: ' || code;
  end loop;
  begin perform public.submit_guest_review(perfume, 'علي', 4, 'زورونا على example.com'); code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'INVALID_REVIEW', 'no links in the text: ' || code;
  begin perform public.submit_guest_review(sys, 'علي', 4, ''); code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'INVALID_REVIEW', 'only real perfumes: ' || code;
  begin perform public.submit_guest_review(perfume, 'علي', 0, ''); code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'INVALID_REVIEW', code;
  perform public.submit_guest_review(perfume, 'علي', 3, '');
  perform public.submit_guest_review(perfume, 'علي', 3, '');
  begin perform public.submit_guest_review(perfume, 'علي', 3, ''); code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'RATE_LIMITED', '3 an hour per visitor: ' || code;
end $$;
set local request.headers = '{"x-forwarded-for": "198.51.100.9"}';
do $$
declare perfume uuid := current_setting('test.perfume')::uuid;
begin
  perform public.submit_guest_review(perfume, 'منى', 4, '');
end $$;
reset role;
do $$
begin
  assert (select count(*) from public.product_reviews where source = 'guest' and status = 'pending') = 4, 'four waiting';
  assert (select author_name from public.product_reviews where body = 'ريحته حلوة') = 'سارة أحمد', 'name and text trimmed';
  assert (select count(*) from public.product_reviews where source = 'guest' and user_id is null and order_id is null) = 4, 'no account or order';
end $$;
select 'GUEST_REVIEWS_DB_OK';
rollback;
