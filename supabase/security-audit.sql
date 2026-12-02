-- Run in the project SQL Editor to inspect configuration and privileges.
-- The result contains metadata and counts, without customer records.
begin read only;
set local statement_timeout = '10s';

with inspected_tables as (
  select c.oid, n.nspname as schema_name, c.relname as table_name,
         c.relrowsecurity as rls_enabled
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where (n.nspname = 'public' and c.relname in ('products', 'orders', 'newsletter', 'traffic_events'))
     or (n.nspname = 'storage' and c.relname = 'objects')
), grants as (
  select t.schema_name, t.table_name, t.rls_enabled, roles.role_name,
         has_any_column_privilege(roles.role_name, t.oid, 'SELECT') as can_select,
         has_any_column_privilege(roles.role_name, t.oid, 'INSERT') as can_insert,
         has_any_column_privilege(roles.role_name, t.oid, 'UPDATE') as can_update,
         has_table_privilege(roles.role_name, t.oid, 'DELETE') as can_delete
  from inspected_tables t
  cross join (values ('anon'), ('authenticated')) as roles(role_name)
), policies as (
  select p.schemaname, p.tablename, p.policyname, p.permissive, p.roles, p.cmd, p.qual, p.with_check
  from pg_catalog.pg_policies p
  join inspected_tables t on t.schema_name = p.schemaname and t.table_name = p.tablename
), public_functions as (
  select p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
         p.prosecdef as security_definer, p.proconfig as function_settings,
         has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f'
), required_insert_columns as (
  select t.table_name, a.attname as column_name
  from inspected_tables t
  join pg_catalog.pg_attribute a on a.attrelid = t.oid
  where t.schema_name = 'public' and t.table_name in ('newsletter', 'traffic_events')
    and a.attnum > 0 and not a.attisdropped and a.attnotnull and not a.atthasdef
    and a.attidentity = '' and a.attgenerated = ''
)
select jsonb_build_object(
  'table_grants', (select jsonb_agg(to_jsonb(g) order by schema_name, table_name, role_name) from grants g),
  'rls_policies', (select jsonb_agg(to_jsonb(p) order by schemaname, tablename, policyname) from policies p),
  'public_schema_functions', (select jsonb_agg(to_jsonb(f) order by proname, arguments) from public_functions f),
  'required_insert_columns', (select jsonb_agg(to_jsonb(c) order by table_name, column_name) from required_insert_columns c),
  'product_bucket',
    (select to_jsonb(b) from (select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'products') b),
  'admin_mfa',
    (select jsonb_build_object(
       'accounts', count(*),
       'accounts_with_verified_factor', count(*) filter (
         where exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified')
       )
     )
     from auth.users u
     where lower(coalesce(u.raw_app_meta_data->>'role', '')) = 'admin'
        or exists (
          select 1
          from jsonb_array_elements_text(
            case when jsonb_typeof(u.raw_app_meta_data->'roles') = 'array'
                 then u.raw_app_meta_data->'roles' else '[]'::jsonb end
          ) role_name(value)
          where lower(role_name.value) = 'admin'
        ))
) as rou7_security_configuration;

rollback;
