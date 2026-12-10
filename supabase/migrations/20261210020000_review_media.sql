-- Reviews with photos and videos, and store-wide reviews (screenshots of customer messages the admin adds).
-- media: [{path, type}] where path is a file in the public review-media bucket and type is image or video.
-- product_id null = a review of the store, shown in the homepage "what customers say" section.
-- Rollback: supabase/rollback/20261210020000_review_media.down.sql

alter table public.product_reviews alter column product_id drop not null;
alter table public.product_reviews add column media jsonb not null default '[]'::jsonb
  check (jsonb_typeof(media) = 'array' and jsonb_array_length(media) <= 5);
-- A customer review is always of one perfume.
alter table public.product_reviews add constraint product_reviews_customer_product check (source = 'admin' or product_id is not null);
create index product_reviews_store_idx on public.product_reviews (created_at desc) where status = 'approved';

-- Public bucket: file names carry a random part, so a pending review's files are not guessable.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('review-media', 'review-media', true, 52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy rou7_admin_review_media on storage.objects for all to authenticated
  using (bucket_id = 'review-media' and (select public.is_rooh_admin()))
  with check (bucket_id = 'review-media' and (select public.is_rooh_admin()));
-- A signed-in (not anonymous) customer uploads only into their own folder.
create policy rou7_customer_review_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'review-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false);

drop function public.submit_product_review(uuid, uuid, integer, text);
create function public.submit_product_review(p_order_id uuid, p_product_id uuid, p_rating integer, p_body text default '', p_media jsonb default '[]'::jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  o public.orders%rowtype;
  v_body text := btrim(coalesce(p_body, ''));
  v_name text;
  v_media jsonb := '[]'::jsonb;
  m jsonb;
  v_path text;
  r public.product_reviews%rowtype;
begin
  if v_uid is null or rou7_notify.is_admin_jwt() or not rou7_notify.is_confirmed_customer(v_uid) then
    raise exception 'UNAUTHORIZED';
  end if;
  if p_rating is null or p_rating not between 1 and 5 or char_length(v_body) > 1000 then raise exception 'INVALID_REVIEW'; end if;
  -- Up to 4 photos and 1 video, each a file this customer uploaded into their own folder.
  if jsonb_typeof(coalesce(p_media, '[]'::jsonb)) <> 'array' then raise exception 'INVALID_MEDIA'; end if;
  for m in select * from jsonb_array_elements(coalesce(p_media, '[]'::jsonb)) loop
    v_path := m ->> 'path';
    if v_path is null or v_path !~ ('^' || v_uid::text || '/[A-Za-z0-9_-]{8,80}\.(jpe?g|png|webp|mp4|mov|webm)$')
       or not exists (select 1 from storage.objects s where s.bucket_id = 'review-media' and s.name = v_path) then
      raise exception 'INVALID_MEDIA';
    end if;
    v_media := v_media || jsonb_build_array(jsonb_build_object('path', v_path,
      'type', case when v_path ~ '\.(mp4|mov|webm)$' then 'video' else 'image' end));
  end loop;
  if (select count(*) from jsonb_array_elements(v_media) e where e ->> 'type' = 'image') > 4
     or (select count(*) from jsonb_array_elements(v_media) e where e ->> 'type' = 'video') > 1 then
    raise exception 'INVALID_MEDIA';
  end if;
  select * into o from public.orders where id = p_order_id and user_id = v_uid;
  if not found or o.status <> 'delivered' then raise exception 'ORDER_NOT_REVIEWABLE'; end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) i where i->>'id' = p_product_id::text)
     or not exists (select 1 from public.products p where p.id = p_product_id) then
    raise exception 'PRODUCT_NOT_IN_ORDER';
  end if;
  v_name := split_part(btrim(coalesce(o.customer_name, '')), ' ', 1);
  if char_length(v_name) < 2 then v_name := 'عميل رُوح'; end if;
  begin
    insert into public.product_reviews (product_id, order_id, user_id, author_name, rating, body, source, media)
    values (p_product_id, o.id, v_uid, left(v_name, 60), p_rating, v_body, 'customer', v_media)
    returning * into r;
  exception when unique_violation then raise exception 'REVIEW_EXISTS';
  end;
  return jsonb_build_object('id', r.id, 'order_id', r.order_id, 'product_id', r.product_id, 'rating', r.rating, 'status', r.status);
end;
$function$;

create or replace function public.get_product_reviews(p_product_id uuid)
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select jsonb_build_object(
    'count', count(*),
    'average', round(avg(r.rating), 1),
    'reviews', coalesce((select jsonb_agg(x order by x.created_at desc) from (
      select r2.author_name, r2.rating, r2.body, r2.created_at, r2.source = 'customer' as verified, r2.media
      from public.product_reviews r2 where r2.product_id = p_product_id and r2.status = 'approved'
      order by r2.created_at desc limit 30) x), '[]'::jsonb))
  from public.product_reviews r where r.product_id = p_product_id and r.status = 'approved';
$function$;

-- Store: the homepage section. Approved reviews of the store, and approved perfume reviews with photos or video.
create function public.get_store_reviews()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) from (
    select r.author_name, r.rating, r.body, r.created_at, r.source = 'customer' as verified, r.media,
      r.product_id, p.name as product_name, p.latin as product_latin
    from public.product_reviews r left join public.products p on p.id = r.product_id
    where r.status = 'approved' and jsonb_array_length(r.media) > 0
    order by r.created_at desc limit 40) x;
$function$;

revoke all on function public.submit_product_review(uuid, uuid, integer, text, jsonb), public.get_store_reviews() from public, anon;
grant execute on function public.submit_product_review(uuid, uuid, integer, text, jsonb) to authenticated;
grant execute on function public.get_store_reviews() to anon, authenticated;
