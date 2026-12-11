-- Restores rou7_refresh_box as 20261211010000_gift_boxes left it.

create or replace function public.rou7_refresh_box(p_product_id uuid)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  n jsonb;
  sealed int;
begin
  select public.rooh_safe_jsonb(notes) into n from public.products where id = p_product_id;
  if n is null or n ->> 'product_type' is distinct from 'box' then
    return;
  end if;
  sealed := case when coalesce(n ->> 'stock_quantity', '') ~ '^-?[0-9]+$' then (n ->> 'stock_quantity')::int end;
  update public.product_variants v
  set status = s.want, updated_at = now()
  from (
    select id, case when (kind = 'box' and coalesce(sealed, 1) > 0) or (kind = 'piece' and loose_qty > 0 and price > 0)
                    then 'active' else 'hidden' end as want
    from public.product_variants
    where product_id = p_product_id and status <> 'archived' and kind in ('box', 'piece')
  ) s
  where v.id = s.id and v.status <> s.want;
  update public.products
  set in_stock = exists (select 1 from public.product_variants where product_id = p_product_id and status = 'active')
  where id = p_product_id
    and in_stock is distinct from exists (select 1 from public.product_variants where product_id = p_product_id and status = 'active');
end;
$function$;

-- Re-apply to the boxes already saved.
select public.rou7_refresh_box(id) from public.products where public.rooh_safe_jsonb(notes) ->> 'product_type' = 'box';

delete from supabase_migrations.schema_migrations where name = 'box_out_of_stock_page';
