-- Undo 20261210020000_review_media. Store-wide reviews (product_id null) and the review-media files are deleted.
drop function if exists public.get_store_reviews();
drop function if exists public.submit_product_review(uuid, uuid, integer, text, jsonb);
drop policy if exists rou7_customer_review_media_insert on storage.objects;
drop policy if exists rou7_admin_review_media on storage.objects;
-- Storage blocks deleting buckets in SQL: delete the review-media bucket and its files in the dashboard (Storage).
delete from public.product_reviews where product_id is null;
drop index if exists public.product_reviews_store_idx;
alter table public.product_reviews drop constraint if exists product_reviews_customer_product;
alter table public.product_reviews drop column if exists media;
alter table public.product_reviews alter column product_id set not null;

create or replace function public.submit_product_review(p_order_id uuid, p_product_id uuid, p_rating integer, p_body text default '')
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  o public.orders%rowtype;
  v_body text := btrim(coalesce(p_body, ''));
  v_name text;
  r public.product_reviews%rowtype;
begin
  if v_uid is null or rou7_notify.is_admin_jwt() or not rou7_notify.is_confirmed_customer(v_uid) then
    raise exception 'UNAUTHORIZED';
  end if;
  if p_rating is null or p_rating not between 1 and 5 or char_length(v_body) > 1000 then raise exception 'INVALID_REVIEW'; end if;
  select * into o from public.orders where id = p_order_id and user_id = v_uid;
  if not found or o.status <> 'delivered' then raise exception 'ORDER_NOT_REVIEWABLE'; end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) i where i->>'id' = p_product_id::text)
     or not exists (select 1 from public.products p where p.id = p_product_id) then
    raise exception 'PRODUCT_NOT_IN_ORDER';
  end if;
  v_name := split_part(btrim(coalesce(o.customer_name, '')), ' ', 1);
  if char_length(v_name) < 2 then v_name := 'عميل رُوح'; end if;
  begin
    insert into public.product_reviews (product_id, order_id, user_id, author_name, rating, body, source)
    values (p_product_id, o.id, v_uid, left(v_name, 60), p_rating, v_body, 'customer')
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
      select r2.author_name, r2.rating, r2.body, r2.created_at, r2.source = 'customer' as verified
      from public.product_reviews r2 where r2.product_id = p_product_id and r2.status = 'approved'
      order by r2.created_at desc limit 30) x), '[]'::jsonb))
  from public.product_reviews r where r.product_id = p_product_id and r.status = 'approved';
$function$;

revoke all on function public.submit_product_review(uuid, uuid, integer, text) from public, anon;
grant execute on function public.submit_product_review(uuid, uuid, integer, text) to authenticated;
