-- Undo 20261215120000_guest_reviews. Guest reviews are deleted: the old checks do not allow them.
drop function if exists public.submit_guest_review(uuid, text, integer, text);
drop function if exists public.rou7_guest_reviews_open();
delete from public.product_reviews where source = 'guest';
drop index if exists public.product_reviews_guest_idx;
alter table public.product_reviews drop column if exists submitted_from;
alter table public.product_reviews drop constraint product_reviews_check;
alter table public.product_reviews add constraint product_reviews_check
  check (source = 'admin' or (order_id is not null and user_id is not null));
alter table public.product_reviews drop constraint product_reviews_source_check;
alter table public.product_reviews add constraint product_reviews_source_check check (source in ('customer', 'admin'));
