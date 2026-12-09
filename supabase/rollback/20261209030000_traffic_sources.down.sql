-- Rollback of 20261209030000_traffic_sources: the visitor detail columns go (their data with them).
begin;
revoke insert (source, campaign, device, visitor_id, is_returning) on public.traffic_events from anon;
alter table public.traffic_events
  drop column if exists source,
  drop column if exists campaign,
  drop column if exists device,
  drop column if exists visitor_id,
  drop column if exists is_returning;
delete from supabase_migrations.schema_migrations where version = '20261209030000' or name = 'traffic_sources';
commit;
