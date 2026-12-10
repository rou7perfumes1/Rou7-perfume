-- Product reviews against the local DB. Everything runs in one transaction that is rolled back.
begin;
-- Start from no reviews, so rows already in the local DB do not change the counts below.
delete from public.product_reviews;
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000ae501', 'authenticated', 'authenticated', 'rev1@rou7.test', now(), '{}', '{}', now(), now()),
       ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000ae502', 'authenticated', 'authenticated', 'rev2@rou7.test', now(), '{}', '{}', now(), now());
insert into public.orders (id, order_number, customer_name, phone, address, items, total, status, user_id) values
  ('00000000-0000-4000-8000-0000000ae511', 'RO-REVTEST01', 'Mona Ali', '01000000099', '1 شارع التجربة',
   '[{"id":"6b68373e-7721-4507-adf7-9ad10dbb5ff3","qty":1,"name":"x"}]', 100, 'delivered', '00000000-0000-4000-8000-0000000ae501'),
  ('00000000-0000-4000-8000-0000000ae512', 'RO-REVTEST02', 'Mona Ali', '01000000099', '1 شارع التجربة',
   '[{"id":"6b68373e-7721-4507-adf7-9ad10dbb5ff3","qty":1,"name":"x"}]', 100, 'shipped', '00000000-0000-4000-8000-0000000ae501'),
  ('00000000-0000-4000-8000-0000000ae513', 'RO-REVTEST03', 'Mona Ali', '01000000099', '1 شارع التجربة',
   '[{"id":"6b68373e-7721-4507-adf7-9ad10dbb5ff3","qty":1,"name":"x"}]', 100, 'delivered', '00000000-0000-4000-8000-0000000ae501');
insert into storage.objects (bucket_id, name) values
  ('review-media', '00000000-0000-4000-8000-0000000ae501/photo-aaaa1111.jpg'),
  ('review-media', '00000000-0000-4000-8000-0000000ae501/clip-bbbb2222.mp4'),
  ('review-media', '00000000-0000-4000-8000-0000000ae501/clip-cccc3333.mp4'),
  ('review-media', '00000000-0000-4000-8000-0000000ae502/photo-dddd4444.jpg');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000ae501","role":"authenticated","app_metadata":{}}';
do $$
declare r jsonb; code text;
  delivered uuid := '00000000-0000-4000-8000-0000000ae511'; shipped uuid := '00000000-0000-4000-8000-0000000ae512';
  perfume uuid := '6b68373e-7721-4507-adf7-9ad10dbb5ff3'; other uuid := '55fe3cac-a0e0-4bc5-abbb-d7939e94d091';
begin
  r := public.submit_product_review(delivered, perfume, 5, '  ريحته تجنن  ');
  assert r->>'status' = 'pending', 'new review waits for the admin';
  begin perform public.submit_product_review(delivered, perfume, 4, ''); code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'REVIEW_EXISTS', 'one review per perfume per order: ' || code;
  begin perform public.submit_product_review(shipped, perfume, 4, ''); code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'ORDER_NOT_REVIEWABLE', 'only delivered orders: ' || code;
  begin perform public.submit_product_review(delivered, other, 4, ''); code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'PRODUCT_NOT_IN_ORDER', code;
  begin perform public.submit_product_review(delivered, perfume, 6, ''); code := 'none'; exception when others then code := sqlerrm; end;
  assert code = 'INVALID_REVIEW', code;
  assert jsonb_array_length(public.get_my_reviews()) = 1, 'my reviews';
  assert (select count(*) from public.product_reviews) = 0, 'customers cannot read the table directly';
end $$;

-- Photos and video: only files the customer uploaded into their own folder, at most 4 photos and 1 video.
do $$
declare r jsonb; code text; o3 uuid := '00000000-0000-4000-8000-0000000ae513'; perfume uuid := '6b68373e-7721-4507-adf7-9ad10dbb5ff3';
  me text := '00000000-0000-4000-8000-0000000ae501/';
begin
  begin perform public.submit_product_review(o3, perfume, 5, '', '[{"path":"00000000-0000-4000-8000-0000000ae502/photo-dddd4444.jpg"}]'); code := 'none';
  exception when others then code := sqlerrm; end;
  assert code = 'INVALID_MEDIA', 'another customer''s file: ' || code;
  begin perform public.submit_product_review(o3, perfume, 5, '', jsonb_build_array(jsonb_build_object('path', me || 'missing-eeee5555.jpg'))); code := 'none';
  exception when others then code := sqlerrm; end;
  assert code = 'INVALID_MEDIA', 'file never uploaded: ' || code;
  begin perform public.submit_product_review(o3, perfume, 5, '', jsonb_build_array(jsonb_build_object('path', me || 'clip-bbbb2222.mp4'), jsonb_build_object('path', me || 'clip-cccc3333.mp4'))); code := 'none';
  exception when others then code := sqlerrm; end;
  assert code = 'INVALID_MEDIA', 'two videos: ' || code;
  r := public.submit_product_review(o3, perfume, 5, 'بالصور', jsonb_build_array(jsonb_build_object('path', me || 'photo-aaaa1111.jpg', 'type', 'video'), jsonb_build_object('path', me || 'clip-bbbb2222.mp4')));
  assert r->>'status' = 'pending', 'media review waits for the admin';
end $$;

-- Uploads: a customer writes only into their own folder of review-media.
do $$ declare code text; begin
  insert into storage.objects (bucket_id, name) values ('review-media', '00000000-0000-4000-8000-0000000ae501/own-ffff6666.jpg');
  begin insert into storage.objects (bucket_id, name) values ('review-media', '00000000-0000-4000-8000-0000000ae502/not-mine-1234.jpg'); code := 'none';
  exception when insufficient_privilege then code := 'denied'; end;
  assert code = 'denied', 'another customer''s folder: ' || code;
  begin insert into storage.objects (bucket_id, name) values ('products', '00000000-0000-4000-8000-0000000ae501/x-12345678.jpg'); code := 'none';
  exception when insufficient_privilege then code := 'denied'; end;
  assert code = 'denied', 'product images bucket: ' || code;
end $$;

-- Another customer cannot review someone else's order.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000ae502","role":"authenticated","app_metadata":{}}';
do $$ declare code text; begin
  begin perform public.submit_product_review('00000000-0000-4000-8000-0000000ae511', '6b68373e-7721-4507-adf7-9ad10dbb5ff3', 5, ''); code := 'none';
  exception when others then code := sqlerrm; end;
  assert code = 'ORDER_NOT_REVIEWABLE', 'not their order: ' || code;
end $$;

-- The store sees nothing until the admin approves; the name is the first name only.
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ begin
  assert (public.get_product_reviews('6b68373e-7721-4507-adf7-9ad10dbb5ff3')->>'count')::int = 0, 'pending is hidden';
end $$;
set local role postgres;
update public.product_reviews set status = 'approved' where order_id = '00000000-0000-4000-8000-0000000ae511';
insert into public.product_reviews (product_id, author_name, rating, body, status, source, created_at)
values ('6b68373e-7721-4507-adf7-9ad10dbb5ff3', 'سارة', 4, 'حلو', 'approved', 'admin', now() + interval '1 minute');
set local role anon;
do $$ declare r jsonb := public.get_product_reviews('6b68373e-7721-4507-adf7-9ad10dbb5ff3'); begin
  assert (r->>'count')::int = 2 and (r->>'average')::numeric = 4.5, 'count and average: ' || r::text;
  assert jsonb_array_length(public.get_store_reviews()) = 0, 'pending media review and reviews without media stay off the homepage';
  assert r->'reviews'->1->>'author_name' = 'Mona' and r->'reviews'->1->>'body' = 'ريحته تجنن', 'first name, trimmed body: ' || r::text;
  assert (r->'reviews'->1->>'verified')::boolean and not (r->'reviews'->0->>'verified')::boolean, 'verified only for customer reviews';
  assert not (r->'reviews'->0 ? 'user_id') and not (r->'reviews'->0 ? 'order_id'), 'no private ids';
end $$;
set local role postgres;
update public.product_reviews set status = 'approved' where order_id = '00000000-0000-4000-8000-0000000ae513';
insert into public.product_reviews (product_id, author_name, rating, body, status, source, media)
values (null, 'عميل رُوح', 5, 'الأوردر وصل', 'approved', 'admin', '[{"path":"admin/shot-1.webp","type":"image"}]'),
       (null, 'عميل رُوح', 5, 'مخفي', 'hidden', 'admin', '[{"path":"admin/shot-2.webp","type":"image"}]');
do $$ declare code text; begin
  begin insert into public.product_reviews (product_id, order_id, user_id, author_name, rating, source)
    values (null, '00000000-0000-4000-8000-0000000ae511', '00000000-0000-4000-8000-0000000ae501', 'Mona', 5, 'customer'); code := 'none';
  exception when check_violation then code := 'check'; end;
  assert code = 'check', 'a customer review is always of a perfume';
end $$;
set local role anon;
do $$ declare s jsonb := public.get_store_reviews(); begin
  assert jsonb_array_length(s) = 2, 'approved store review and approved media review: ' || s::text;
  assert s->0->>'product_id' is null or s->1->>'product_id' is null, 'store-wide review listed';
  assert (select count(*) from jsonb_array_elements(s) e where e->'media'->0->>'type' = 'image' and e->'media'->1->>'type' = 'video') = 1,
    'type comes from the file name, not the client: ' || s::text;
  assert not (s->0 ? 'user_id') and not (s->0 ? 'order_id'), 'no private ids';
end $$;
select 'REVIEWS_DB_OK';
rollback;
