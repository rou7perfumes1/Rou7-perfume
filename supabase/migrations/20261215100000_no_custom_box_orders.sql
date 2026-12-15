-- The old "pick your own perfumes" gift box (items with is_custom_box) is gone from the store:
-- gift boxes are normal products with variants now. place_order still priced that legacy row at a
-- fixed tier price (2800/3900/4900) for ANY in-stock perfumes, without taking their stock, so a
-- hand-made request could order four of the dearest perfumes for 4900. Storefront orders can no
-- longer carry such a row. A trigger, so the prod order functions (which differ from this repo) stay untouched.
create or replace function public.rou7_orders_no_custom_box()
 returns trigger language plpgsql set search_path to ''
as $function$
begin
  if jsonb_typeof(new.items) = 'array' and exists (
       select 1 from jsonb_array_elements(new.items) i
       where jsonb_typeof(i) = 'object' and i ? 'is_custom_box'
         and lower(btrim(i ->> 'is_custom_box')) not in ('false', 'f', 'no', 'n', 'off', '0'))
     and not public.is_rooh_admin() then
    raise exception 'INVALID_PRODUCT';
  end if;
  return new;
end;
$function$;
revoke all on function public.rou7_orders_no_custom_box() from public, anon, authenticated;

drop trigger if exists rou7_orders_no_custom_box on public.orders;
create trigger rou7_orders_no_custom_box before insert on public.orders
  for each row execute function public.rou7_orders_no_custom_box();
