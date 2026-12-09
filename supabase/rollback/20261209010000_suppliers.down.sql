-- Rollback of suppliers. Drops every saved supplier and each perfume's supplier link.
begin;
drop index if exists public.products_supplier_idx;
alter table public.products drop column if exists supplier_id;
drop table if exists public.suppliers;
delete from supabase_migrations.schema_migrations where version = '20261209010000';
commit;
