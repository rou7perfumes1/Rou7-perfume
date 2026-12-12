-- Direct orders go through the same limits as checkout.
--
-- Before: anyone could call /rest/v1/rpc/create_public_order straight from the browser with the public
-- key. That skipped every limit of the Bosta checkout (5 orders / 10 min per visitor, 3 / hour per phone)
-- and each call reserved stock, so a script could empty the shop's stock with fake orders.
--
-- After: the order logic moves, unchanged, to rou7_shipping.place_order (not reachable from the API).
-- public.create_public_order becomes a small gate in front of it:
--   * called by rooh_begin_bosta_checkout (the normal checkout): passes straight through, that
--     function already applies its own limits;
--   * called directly from the browser (only the fallback when Bosta checkout is off):
--       - refused while Bosta checkout is on (the store never calls it then);
--       - at most 3 orders an hour per phone number and 20 direct orders per 10 minutes in all.
-- The body is moved with ALTER (not copied), so whatever version production runs is kept as is.

alter function public.create_public_order(text, text, text, jsonb, text) rename to place_order;
alter function public.place_order(text, text, text, jsonb, text) set schema rou7_shipping;
revoke all on function rou7_shipping.place_order(text, text, text, jsonb, text) from public, anon, authenticated;

create function public.create_public_order(p_customer_name text, p_phone text, p_address text, p_items jsonb, p_coupon text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  -- PostgREST names the endpoint that was called. Inside rooh_begin_bosta_checkout it is that function's path.
  if current_setting('request.path', true) = '/rpc/create_public_order' then
    if exists (select 1 from rou7_shipping.config c where c.enabled) then
      raise exception 'CHECKOUT_SHIPPING_ENABLED';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('rou7-direct-order', 413));
    if length(v_digits) >= 7 and (select count(*) from public.orders o
          where o.created_at > now() - interval '1 hour'
            and right(regexp_replace(coalesce(o.phone, ''), '[^0-9]', '', 'g'), 10) = right(v_digits, 10)) >= 3
      or (select count(*) from public.orders o
          where o.created_at > now() - interval '10 minutes' and o.status = 'pending') >= 20 then
      raise exception 'RATE_LIMITED';
    end if;
  end if;
  return rou7_shipping.place_order(p_customer_name, p_phone, p_address, p_items, p_coupon);
end;
$$;

revoke all on function public.create_public_order(text, text, text, jsonb, text) from public;
grant execute on function public.create_public_order(text, text, text, jsonb, text) to anon, authenticated;
