-- Reviews from anyone, no account or order needed, while the admin keeps "guest reviews" open
-- (__system_announcements__ notes key guest_reviews_open = true). They wait for the admin like every other review.
-- Stars and words only: photos and video stay with signed-in customers (storage uploads need an account).
-- Limits: 3 reviews per visitor (IP) an hour, 40 guest reviews in all an hour, no links in the text.
-- Rollback: supabase/rollback/20261215120000_guest_reviews.down.sql

alter table public.product_reviews drop constraint product_reviews_source_check;
alter table public.product_reviews add constraint product_reviews_source_check check (source in ('customer', 'admin', 'guest'));
-- Only a customer review must come from an order of theirs.
alter table public.product_reviews drop constraint product_reviews_check;
alter table public.product_reviews add constraint product_reviews_check
  check (source <> 'customer' or (order_id is not null and user_id is not null));
-- md5 of the visitor's IP, for the hourly limit only.
alter table public.product_reviews add column submitted_from text;
create index product_reviews_guest_idx on public.product_reviews (created_at desc) where source = 'guest';

create or replace function public.rou7_guest_reviews_open()
 returns boolean language sql stable security definer set search_path to ''
as $function$
  select coalesce((select public.rooh_safe_jsonb(p.notes) ->> 'guest_reviews_open' = 'true'
    from public.products p where p.name = '__system_announcements__' limit 1), false);
$function$;

create or replace function public.submit_guest_review(p_product_id uuid, p_name text, p_rating integer, p_body text default '')
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_body text := btrim(coalesce(p_body, ''));
  v_source text := public.rou7_coupon_source();
  r public.product_reviews%rowtype;
begin
  if not public.rou7_guest_reviews_open() then raise exception 'REVIEWS_CLOSED'; end if;
  if p_rating is null or p_rating not between 1 and 5
     or char_length(v_name) not between 2 and 40 or char_length(v_body) > 1000
     or (v_name || ' ' || v_body) ~* '(https?://|www\.|\.(com|net|org|xyz|ru|link)\y|<[a-z/])' then
    raise exception 'INVALID_REVIEW';
  end if;
  if not exists (select 1 from public.products p where p.id = p_product_id and p.name not like '\_\_system\_%') then
    raise exception 'INVALID_REVIEW';
  end if;
  if (select count(*) from public.product_reviews where source = 'guest' and submitted_from = v_source and created_at > now() - interval '1 hour') >= 3
     or (select count(*) from public.product_reviews where source = 'guest' and created_at > now() - interval '1 hour') >= 40 then
    raise exception 'RATE_LIMITED';
  end if;
  insert into public.product_reviews (product_id, author_name, rating, body, source, status, submitted_from)
  values (p_product_id, v_name, p_rating, v_body, 'guest', 'pending', v_source)
  returning * into r;
  return jsonb_build_object('id', r.id, 'status', r.status);
end;
$function$;

revoke all on function public.rou7_guest_reviews_open(), public.submit_guest_review(uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.submit_guest_review(uuid, text, integer, text) to anon, authenticated;
