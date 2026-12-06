-- Shopify-style admin alerts: enriched order claims, admin event queue, triggers, and test-target RPC.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '20s';

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_net with schema extensions;

create schema if not exists rou7_notify;
revoke all on schema rou7_notify from public, anon, authenticated;

-- 1. Internal admin alert event queue
create table if not exists rou7_notify.admin_alert_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (event_type in ('customer-signup', 'order-claimed', 'bosta-needs-review')),
  subject_id text not null,
  payload jsonb not null default '{}'::jsonb,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists rou7_admin_alert_events_created_idx
  on rou7_notify.admin_alert_events (created_at);

create index if not exists rou7_devices_user_id_idx
  on rou7_notify.devices (user_id);

alter table rou7_notify.admin_alert_events enable row level security;
revoke all on rou7_notify.admin_alert_events from public, anon, authenticated;

-- 2. Private admin helpers & non-blocking event enqueueing
create or replace function rou7_notify.is_admin_user_row(p_raw_app_meta_data jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    coalesce(lower(p_raw_app_meta_data ->> 'role') = 'admin', false)
    or exists (
      select 1
      from jsonb_array_elements_text(
        case when jsonb_typeof(p_raw_app_meta_data -> 'roles') = 'array'
             then p_raw_app_meta_data -> 'roles'
             else '[]'::jsonb end
      ) as role_entry(name)
      where lower(role_entry.name) = 'admin'
    );
$$;

create or replace function rou7_notify.admin_push_subscriptions()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'endpoint', d.endpoint,
        'keys', d.keys,
        'language', d.language
      )
    ),
    '[]'::jsonb
  )
  from rou7_notify.devices d
  join auth.users u on u.id = d.user_id
  where u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now())
    and rou7_notify.is_admin_user_row(u.raw_app_meta_data);
$$;

create or replace function rou7_notify.enqueue_admin_event(
  p_event_type text,
  p_subject_id text,
  p_payload jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
  v_subject_id text := nullif(btrim(coalesce(p_subject_id, '')), '');
  v_event_id uuid;
  v_sig text;
begin
  if p_event_type is null or p_event_type not in ('customer-signup', 'order-claimed', 'bosta-needs-review') then
    return;
  end if;
  if v_subject_id is null then
    return;
  end if;

  begin
    v_secret := rou7_notify.secret();
    if v_secret is null then
      return;
    end if;

    delete from rou7_notify.admin_alert_events
    where created_at < now() - interval '7 days';

    insert into rou7_notify.admin_alert_events (event_type, subject_id, payload)
    values (p_event_type, v_subject_id, coalesce(p_payload, '{}'::jsonb))
    returning id into v_event_id;

    v_sig := encode(
      extensions.hmac(p_event_type || ':' || v_event_id::text || ':' || v_subject_id, v_secret, 'sha256'),
      'hex'
    );

    perform net.http_post(
      url := 'https://rou7-perfumes.vercel.app/api/order-notifications',
      body := jsonb_build_object(
        'action', 'admin-event',
        'eventId', v_event_id,
        'eventType', p_event_type,
        'subjectId', v_subject_id,
        'signature', v_sig
      ),
      timeout_milliseconds := 18000
    );
  exception when others then
    raise warning 'Could not queue admin alert event [%]', sqlstate;
  end;
end;
$$;

-- 3. Enriched order notification claim RPC (preserves subscriptions & whatsapp keys, adds order summary)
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
        'name', elem ->> 'name',
        'latin', elem ->> 'latin',
        'selectedSize', coalesce(elem ->> 'selectedSize', elem ->> 'selected_size'),
        'selected_size', coalesce(elem ->> 'selected_size', elem ->> 'selectedSize'),
        'qty', elem -> 'qty',
        'price', elem -> 'price',
        'is_custom_box', ((elem -> 'is_custom_box') is not distinct from 'true'::jsonb),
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

-- 4. Atomic claim RPC for admin alert events
create or replace function public.rooh_claim_admin_alert_event(p_secret text, p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_row rou7_notify.admin_alert_events%rowtype;
begin
  perform rou7_notify.require_server(p_secret);
  if p_event_id is null then
    return null;
  end if;

  update rou7_notify.admin_alert_events
  set claimed_at = now()
  where id = p_event_id
    and claimed_at is null
    and created_at > now() - interval '1 day'
  returning * into event_row;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'event_id', event_row.id,
    'event_type', event_row.event_type,
    'subject_id', event_row.subject_id,
    'payload', event_row.payload,
    'subscriptions', rou7_notify.admin_push_subscriptions()
  );
end;
$$;

-- 5. Admin-scoped Web Push targets for one-click test-alert
create or replace function public.rooh_get_my_order_push_targets()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid := auth.uid();
begin
  if v_admin_id is null or not public.is_rooh_admin() then
    raise exception 'ADMIN_REQUIRED';
  end if;

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'endpoint', d.endpoint,
          'keys', d.keys,
          'language', d.language
        )
        order by d.updated_at desc, d.endpoint
      )
      from rou7_notify.devices d
      where d.user_id = v_admin_id
    ),
    '[]'::jsonb
  );
end;
$$;

-- 6. Trigger on auth.users for confirmed non-admin, non-anonymous customer signups
create or replace function rou7_notify.on_auth_user_confirmed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_provider text;
begin
  if new.deleted_at is not null
     or coalesce(new.is_anonymous, false)
     or new.email_confirmed_at is null then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.email_confirmed_at is not null then
    return new;
  end if;

  if rou7_notify.is_admin_user_row(new.raw_app_meta_data) then
    return new;
  end if;

  v_provider := coalesce(
    nullif(new.raw_app_meta_data ->> 'provider', ''),
    case
      when jsonb_typeof(new.raw_app_meta_data -> 'providers') = 'array'
           and (new.raw_app_meta_data -> 'providers') ? 'google'
        then 'google'
      else 'email'
    end
  );

  begin
    perform rou7_notify.enqueue_admin_event(
      'customer-signup',
      new.id::text,
      jsonb_build_object(
        'email', new.email,
        'provider', v_provider,
        'confirmed_at', new.email_confirmed_at
      )
    );
  exception when others then
    raise warning 'Could not queue customer-signup alert [%]', sqlstate;
  end;

  return new;
end;
$$;

drop trigger if exists rou7_admin_customer_signup_alert on auth.users;
create trigger rou7_admin_customer_signup_alert
  after insert or update of email_confirmed_at on auth.users
  for each row
  when (
    new.deleted_at is null
    and coalesce(new.is_anonymous, false) = false
    and new.email_confirmed_at is not null
  )
  execute function rou7_notify.on_auth_user_confirmed();

-- 7. Trigger on public.orders for Bosta needs_review / automatic-checkout rejection
create or replace function rou7_notify.on_order_bosta_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
begin
  if new.bosta_state = 'needs_review' and old.bosta_state is distinct from 'needs_review' then
    v_reason := 'needs_review';
  elsif old.bosta_state = 'creating' and new.bosta_state is null and new.bosta_checkout_fee is not null then
    v_reason := 'rejected';
  else
    return new;
  end if;

  begin
    perform rou7_notify.enqueue_admin_event(
      'bosta-needs-review',
      coalesce(nullif(btrim(new.order_number), ''), new.id::text),
      jsonb_build_object(
        'order_number', new.order_number,
        'customer_name', new.customer_name,
        'phone', new.phone,
        'total', new.total,
        'shipping_fee', coalesce(new.bosta_checkout_fee, 0),
        'reason', v_reason
      )
    );
  exception when others then
    raise warning 'Could not queue bosta-needs-review alert [%]', sqlstate;
  end;

  return new;
end;
$$;

drop trigger if exists rou7_admin_bosta_review_alert on public.orders;
create trigger rou7_admin_bosta_review_alert
  after update of bosta_state on public.orders
  for each row
  when (
    (new.bosta_state = 'needs_review' and old.bosta_state is distinct from 'needs_review')
    or (old.bosta_state = 'creating' and new.bosta_state is null and new.bosta_checkout_fee is not null)
  )
  execute function rou7_notify.on_order_bosta_review();

-- 8. Preserve claim_customer_order logic verbatim + enqueue non-blocking order-claimed alert
create or replace function public.claim_customer_order(p_order_number text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order_num text;
  v_phone text;
  v_deleted jsonb;
  v_order record;
  v_email text;
begin
  if v_uid is null or rou7_notify.is_admin_jwt() or not rou7_notify.is_confirmed_customer(v_uid) then
    raise exception 'UNAUTHORIZED';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 911));

  delete from rou7_notify.claim_attempts
  where attempted_at < now() - interval '1 day';

  if (
    select count(*)
    from rou7_notify.claim_attempts a
    where a.user_id = v_uid
      and a.attempted_at > now() - interval '15 minutes'
  ) >= 10 then
    raise exception 'RATE_LIMITED';
  end if;

  insert into rou7_notify.claim_attempts (user_id) values (v_uid);

  v_order_num := regexp_replace(
    upper(btrim(translate(coalesce(p_order_number, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'))),
    '^#+',
    ''
  );
  v_phone := rou7_notify.normalize_egyptian_phone(p_phone);

  if v_order_num !~ '^RO-[A-Z0-9]{4,16}$' or v_phone !~ '^01[0125][0-9]{8}$' then
    return jsonb_build_object('linked', false);
  end if;

  v_deleted := rou7_notify.deleted_order_refs();

  select o.id, o.order_number, o.phone, o.user_id, o.customer_name, o.total, o.bosta_checkout_fee
  into v_order
  from public.orders o
  where upper(btrim(o.order_number)) = v_order_num
  limit 1
  for update;

  if not found then
    return jsonb_build_object('linked', false);
  end if;

  if v_deleted @> to_jsonb(array[v_order.id::text])
     or (v_order.order_number is not null and v_deleted @> to_jsonb(array[v_order.order_number])) then
    return jsonb_build_object('linked', false);
  end if;

  if v_order.user_id is not null then
    return jsonb_build_object('linked', false);
  end if;

  if rou7_notify.normalize_egyptian_phone(v_order.phone) <> v_phone then
    return jsonb_build_object('linked', false);
  end if;

  update public.orders
  set user_id = v_uid
  where id = v_order.id
    and user_id is null;

  if not found then
    return jsonb_build_object('linked', false);
  end if;

  insert into public.customer_messages (
    user_id, order_id, order_number, category, title, body
  )
  values (
    v_uid,
    v_order.id,
    nullif(btrim(v_order.order_number), ''),
    'order_update',
    left('تم ربط الطلب ' || v_order.order_number || ' بحسابك', 160),
    left('تم ربط طلبك رقم ' || v_order.order_number || ' بحسابك بنجاح. يمكنك متابعة حالته وتفاصيل الشحن من قائمة طلباتك.', 2000)
  );

  begin
    select u.email
    into v_email
    from auth.users u
    where u.id = v_uid;

    perform rou7_notify.enqueue_admin_event(
      'order-claimed',
      v_order.order_number,
      jsonb_build_object(
        'order_number', v_order.order_number,
        'email', v_email,
        'customer_name', v_order.customer_name,
        'total', v_order.total + coalesce(v_order.bosta_checkout_fee, 0)
      )
    );
  exception when others then
    raise warning 'Could not queue order-claimed alert [%]', sqlstate;
  end;

  return jsonb_build_object('linked', true, 'order_number', v_order.order_number);
end;
$$;

-- 9. Strict function execute privileges
revoke all on all functions in schema rou7_notify from public, anon, authenticated;

revoke all on function
  public.rooh_claim_order_notifications(text, text),
  public.rooh_claim_admin_alert_event(text, uuid),
  public.rooh_get_my_order_push_targets(),
  public.claim_customer_order(text, text)
  from public, anon, authenticated;

grant execute on function
  public.rooh_claim_order_notifications(text, text),
  public.rooh_claim_admin_alert_event(text, uuid)
  to anon;

grant execute on function
  public.rooh_get_my_order_push_targets(),
  public.claim_customer_order(text, text)
  to authenticated;

commit;
