-- Rollback of the product reviews migration. Run on the local DB with:
--   docker exec -i supabase_db_Rou7-perfume psql -U postgres -v ON_ERROR_STOP=1 < supabase/rollback/20261208060000_product_reviews.down.sql
-- Loses: all reviews.
begin;
drop function if exists public.get_product_reviews(uuid);
drop function if exists public.get_my_reviews();
drop function if exists public.submit_product_review(uuid, uuid, integer, text);
drop table if exists public.product_reviews;
delete from supabase_migrations.schema_migrations where version = '20261208060000';
commit;
