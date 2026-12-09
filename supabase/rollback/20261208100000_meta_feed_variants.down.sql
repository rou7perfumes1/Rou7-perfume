-- Rollback of the Meta feed variants function. The feed falls back to the sizes get_public_catalog returns.
begin;
drop function if exists public.get_meta_feed_variants();
delete from supabase_migrations.schema_migrations where version = '20261208100000';
commit;
