-- Undo 20261212130000_direct_order_guard: drop the gate and put the order function back where it was.
begin;
drop function public.create_public_order(text, text, text, jsonb, text);
alter function rou7_shipping.place_order(text, text, text, jsonb, text) set schema public;
alter function public.place_order(text, text, text, jsonb, text) rename to create_public_order;
grant execute on function public.create_public_order(text, text, text, jsonb, text) to anon, authenticated;
commit;
