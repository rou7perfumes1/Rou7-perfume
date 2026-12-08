-- Phase 4 part 9: product reviews. A signed-in customer reviews a perfume from an order of theirs that was
-- delivered; the admin can also add reviews. Nothing shows on the store until the admin approves it.
-- Rollback: supabase/rollback/20261208060000_product_reviews.down.sql

create table public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  author_name text not null check (char_length(btrim(author_name)) between 2 and 60),
  rating smallint not null check (rating between 1 and 5),
  body text not null default '' check (char_length(body) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'hidden')),
  source text not null check (source in ('customer', 'admin')),
  created_at timestamptz not null default now(),
  check (source = 'admin' or (order_id is not null and user_id is not null))
);
comment on table public.product_reviews is 'Shown on the product page only when status = approved. source customer = from a delivered order of theirs.';
-- One review per perfume per order.
create unique index product_reviews_order_product_key on public.product_reviews (order_id, product_id) where order_id is not null;
create index product_reviews_product_idx on public.product_reviews (product_id, created_at desc) where status = 'approved';

alter table public.product_reviews enable row level security;
create policy rou7_admin_product_reviews on public.product_reviews for all to authenticated
  using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
revoke all on public.product_reviews from anon, authenticated;
grant select, insert, update, delete on public.product_reviews to authenticated;

-- Customer: review one perfume of a delivered order of theirs. The name shown is the first name on the order.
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

-- Customer: their own reviews, so the account page shows what is reviewed already.
create or replace function public.get_my_reviews()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or rou7_notify.is_admin_jwt() or not rou7_notify.is_confirmed_customer(v_uid) then
    raise exception 'UNAUTHORIZED';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('order_id', r.order_id, 'product_id', r.product_id, 'rating', r.rating, 'status', r.status))
    from public.product_reviews r where r.user_id = v_uid), '[]'::jsonb);
end;
$function$;

-- Store: approved reviews of one perfume, newest first, with the average over all approved ones.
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

-- Supabase grants new functions to anon by default; customers-only functions are closed to it.
revoke all on function public.submit_product_review(uuid, uuid, integer, text), public.get_my_reviews(), public.get_product_reviews(uuid) from public, anon;
grant execute on function public.submit_product_review(uuid, uuid, integer, text), public.get_my_reviews() to authenticated;
grant execute on function public.get_product_reviews(uuid) to anon, authenticated;
