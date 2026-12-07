-- Meta Commerce Sync: preserve item ids and custom-box perfume_ids in order notification claims.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '15s';

create or replace function public.rooh_claim_order_notifications(p_secret text, p_order text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

revoke all on function
  public.rooh_claim_order_notifications(text, text)
  from public, anon, authenticated;

grant execute on function
  public.rooh_claim_order_notifications(text, text)
  to anon;

commit;
