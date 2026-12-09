-- The Meta catalog feed lists every size that is not archived, also the hidden ones and the ones locked
-- for low ml, as "out of stock". get_public_catalog leaves those out, and an id missing from the feed is
-- deleted from the Meta catalog with its ad history.
-- Rollback: supabase/rollback/20261208100000_meta_feed_variants.down.sql

create or replace function public.get_meta_feed_variants()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'product_id', v.product_id, 'label', v.label, 'size_ml', v.size_ml, 'meta_content_id', v.meta_content_id,
    'sellable', v.status = 'active' and public.rou7_variant_in_stock(v.kind, v.size_ml, v.product_id)
  ) order by v.product_id, v.sort_order), '[]'::jsonb)
  from public.product_variants v
  where v.status <> 'archived';
$function$;
revoke all on function public.get_meta_feed_variants() from public;
grant execute on function public.get_meta_feed_variants() to anon, authenticated;
