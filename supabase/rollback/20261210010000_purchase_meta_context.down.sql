-- Undo 20261210010000_purchase_meta_context: both functions go back to their prod definitions, the table goes.

create or replace function public.rooh_begin_bosta_checkout(p_secret text, p_request_id uuid, p_source text, p_order jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
  existing public.orders%rowtype;
  receipt jsonb;
  customer_hash text;
  whatsapp_language text;
begin
  if not public.rooh_bosta_checkout_status(p_secret) then raise exception 'CHECKOUT_SHIPPING_DISABLED'; end if;
  if p_request_id is null or p_source is null or p_source !~ '^[0-9a-f]{64}$' then raise exception 'INVALID_REQUEST'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 410));
  select o.* into existing from rou7_shipping.checkout_requests r
    join public.orders o on o.order_number = r.order_number where r.request_id = p_request_id;
  if found then
    return jsonb_build_object('order_number', existing.order_number, 'total', existing.total,
      'trackingNumber', existing.bosta_tracking_number, 'shipping_fee', existing.bosta_checkout_fee);
  end if;
  if p_order is null then return null; end if;
  if not coalesce(p_order->>'phone', '') ~ '^01[0125][0-9]{8}$' then raise exception 'INVALID_PHONE'; end if;
  if coalesce((p_order->>'fee')::numeric, -1) < 0 then raise exception 'INVALID_COD'; end if;
  customer_hash := encode(sha256(convert_to(p_secret || ':' || (p_order->>'phone'), 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(p_source, 411));
  perform pg_advisory_xact_lock(hashtextextended(customer_hash, 412));
  if (select count(*) from rou7_shipping.checkout_requests r
        where r.source_hash = p_source and r.created_at > now() - interval '10 minutes') >= 5
    or (select count(*) from rou7_shipping.checkout_requests r
        where r.phone_hash = customer_hash and r.created_at > now() - interval '1 hour') >= 3 then
    raise exception 'RATE_LIMITED';
  end if;

  receipt := public.create_public_order(p_order->>'name', p_order->>'phone', p_order->>'address', p_order->'items', p_order->>'coupon');
  if (receipt->>'total')::numeric is distinct from (p_order->>'subtotal')::numeric then
    raise exception 'CHECKOUT_TOTAL_CHANGED';
  end if;
  if p_order->>'whatsapp_language' in ('ar', 'en_US') then
    whatsapp_language := p_order->>'whatsapp_language';
  end if;
  perform set_config('rou7.skip_auto_status_msg', '1', true);
  update public.orders set status = 'confirmed', bosta_state = 'creating', bosta_checkout_fee = (p_order->>'fee')::numeric,
    whatsapp_confirmation_language = whatsapp_language,
    whatsapp_confirmation_state = case when whatsapp_language is not null then 'pending' end
    where order_number = receipt->>'order_number' and status = 'pending' returning * into existing;
  perform set_config('rou7.skip_auto_status_msg', '', true);
  if not found then raise exception 'SHIPPING_STORE_UNAVAILABLE'; end if;
  insert into rou7_shipping.checkout_requests(request_id, order_number, source_hash, phone_hash)
    values (p_request_id, existing.order_number, p_source, customer_hash);
  return jsonb_build_object('order_number', existing.order_number, 'total', existing.total, 'items', existing.items,
    'customer_name', existing.customer_name, 'phone', existing.phone, 'address', existing.address,
    'shipping_fee', existing.bosta_checkout_fee, 'reserved', true);
end;
$function$;

create or replace function public.rooh_claim_order_notifications(p_secret text, p_order text)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
  order_row public.orders%rowtype;
  subscriptions jsonb;
  order_items jsonb;
begin
  perform rou7_notify.require_server(p_secret);
  update public.orders
  set notification_claimed_at = now(),
      whatsapp_confirmation_state = case when whatsapp_confirmation_state = 'pending' then 'sending' else whatsapp_confirmation_state end
  where order_number = p_order
    and notification_claimed_at is null
    and created_at > now() - interval '1 day'
  returning * into order_row;
  if not found then return null; end if;

  subscriptions := rou7_notify.admin_push_subscriptions();

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', elem ->> 'id',
        'name', elem ->> 'name',
        'latin', elem ->> 'latin',
        'selectedSize', coalesce(elem ->> 'selectedSize', elem ->> 'selected_size'),
        'selected_size', coalesce(elem ->> 'selected_size', elem ->> 'selectedSize'),
        'qty', elem -> 'qty',
        'price', elem -> 'price',
        'is_custom_box', ((elem -> 'is_custom_box') is not distinct from 'true'::jsonb),
        'perfume_ids', case when jsonb_typeof(elem -> 'perfume_ids') = 'array' then elem -> 'perfume_ids' else null end,
        'box_items', case when jsonb_typeof(elem -> 'box_items') = 'array' then elem -> 'box_items' else null end
      )
      order by item_ord
    ),
    '[]'::jsonb
  )
  into order_items
  from (
    select elem, item_ord
    from jsonb_array_elements(
      case when jsonb_typeof(order_row.items) = 'array' then order_row.items else '[]'::jsonb end
    ) with ordinality as t(elem, item_ord)
    where jsonb_typeof(elem) = 'object'
    order by item_ord
    limit 25
  ) bounded_items;

  return jsonb_build_object(
    'subscriptions', subscriptions,
    'whatsapp', case
      when order_row.whatsapp_confirmation_state = 'sending' and order_row.whatsapp_confirmation_language is not null then
        jsonb_build_object(
          'phone', order_row.phone,
          'language', order_row.whatsapp_confirmation_language,
          'amount', order_row.total + coalesce(order_row.bosta_checkout_fee, 0)
        )
    end,
    'order', jsonb_build_object(
      'order_number', order_row.order_number,
      'customer_name', order_row.customer_name,
      'phone', order_row.phone,
      'address', order_row.address,
      'total', order_row.total,
      'shipping_fee', coalesce(order_row.bosta_checkout_fee, 0),
      'is_registered_customer', (order_row.user_id is not null),
      'items', order_items,
      'created_at', order_row.created_at
    )
  );
end;
$function$;

drop table if exists rou7_notify.order_meta_context;
