-- Rollback of the shipping rates migration. Run on the local DB with:
--   docker exec -i supabase_db_Rou7-perfume psql -U postgres -v ON_ERROR_STOP=1 < supabase/rollback/20261208050000_shipping_rates.down.sql
-- Loses: the per-governorate fees. Checkout goes back to the fixed DELIVERY_FEE.
begin;
drop table if exists public.shipping_rates;
delete from supabase_migrations.schema_migrations where version = '20261208050000';
commit;
