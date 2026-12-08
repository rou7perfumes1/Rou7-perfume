-- Baseline: schema of the production database (qnqawxaktgbxewhwiikr) as of 2026-12-08.
-- Rebuilt from the live catalog (tables, constraints, indexes, functions, triggers, RLS, grants).
-- No data, no secrets. Vault secret rooh_order_notification_secret is NOT created, so the
-- notification triggers stay no-ops locally (rou7_notify.secret() returns null).
-- The older supabase/*.sql files are already included here; they are kept only for history.

set check_function_bodies = off;

create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pg_net with schema extensions;

create schema if not exists rou7_shipping;
create schema if not exists rou7_notify;
revoke all on schema rou7_shipping from public, anon, authenticated;
revoke all on schema rou7_notify from public, anon, authenticated;

-- ── Tables ─────────────────────────────────────────────────────────────
create table public.newsletter (
  id uuid default gen_random_uuid() not null,
  email text not null,
  created_at timestamp with time zone default now()
);

create table public.orders (
  id uuid default gen_random_uuid() not null,
  order_number text not null,
  customer_name text not null,
  phone text not null,
  address text not null,
  items jsonb not null,
  total numeric(10,2) not null,
  status text default 'pending'::text,
  notes text,
  created_at timestamp with time zone default now(),
  bosta_state text,
  bosta_delivery_id text,
  bosta_tracking_number text,
  bosta_checkout_fee numeric(10,2),
  whatsapp_confirmation_language text,
  whatsapp_confirmation_state text,
  notification_claimed_at timestamp with time zone,
  user_id uuid
);

create table public.products (
  id uuid default gen_random_uuid() not null,
  name text not null,
  latin text,
  price numeric(10,2) not null,
  category text default 'unisex'::text,
  notes text,
  image_url text,
  tag text,
  is_featured boolean default false,
  in_stock boolean default true,
  sort_order integer default 0,
  created_at timestamp with time zone default now(),
  box_items jsonb,
  is_custom_box boolean default false,
  extra_item_price numeric default 0,
  max_box_items integer default 4
);

create table public.customer_messages (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  order_id uuid,
  order_number text,
  category text not null,
  title text not null,
  body text not null,
  is_read boolean default false not null,
  read_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);

create table public.traffic_events (
  id uuid default gen_random_uuid() not null,
  event_type text not null,
  session_id text not null,
  "timestamp" timestamp with time zone default now() not null,
  path text,
  product_id text,
  product_name text,
  product_price numeric,
  price numeric,
  quantity integer,
  cart_value numeric,
  item_count integer,
  order_value numeric,
  items jsonb
);

create table rou7_shipping.config (
  singleton boolean not null,
  enabled boolean default false not null,
  secret_hash text not null
);

create table rou7_shipping.checkout_requests (
  request_id uuid not null,
  order_number text not null,
  source_hash text not null,
  phone_hash text not null,
  created_at timestamp with time zone default now() not null
);

create table rou7_shipping.quote_limits (
  source_hash text not null,
  bucket timestamp with time zone not null,
  hits integer not null
);

create table rou7_notify.devices (
  endpoint text not null,
  user_id uuid not null,
  keys jsonb not null,
  language text not null,
  updated_at timestamp with time zone default now() not null
);

create table rou7_notify.claim_attempts (
  id bigint generated always as identity not null,
  user_id uuid not null,
  attempted_at timestamp with time zone default now() not null
);

create table rou7_notify.customer_devices (
  endpoint text not null,
  user_id uuid not null,
  keys jsonb not null,
  language text default 'ar'::text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table rou7_notify.admin_alert_events (
  id uuid default gen_random_uuid() not null,
  event_type text not null,
  subject_id text not null,
  payload jsonb default '{}'::jsonb not null,
  claimed_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);

-- ── Constraints ────────────────────────────────────────────────────────
alter table public.newsletter add constraint newsletter_pkey primary key (id);
alter table public.newsletter add constraint newsletter_email_key unique (email);
alter table public.orders add constraint orders_pkey primary key (id);
alter table public.orders add constraint orders_order_number_key unique (order_number);
alter table public.orders add constraint orders_status_check check ((status = any (array['pending'::text, 'confirmed'::text, 'shipped'::text, 'delivered'::text, 'cancelled'::text])));
alter table public.orders add constraint orders_bosta_state_check check ((bosta_state = any (array['creating'::text, 'created'::text, 'needs_review'::text])));
alter table public.orders add constraint orders_bosta_checkout_fee_check check ((bosta_checkout_fee >= (0)::numeric));
alter table public.orders add constraint orders_whatsapp_confirmation_language_check check ((whatsapp_confirmation_language = any (array['ar'::text, 'en_US'::text])));
alter table public.orders add constraint orders_whatsapp_confirmation_state_check check ((whatsapp_confirmation_state = any (array['pending'::text, 'sending'::text, 'accepted'::text, 'failed'::text, 'needs_review'::text])));
alter table public.orders add constraint orders_user_id_fkey foreign key (user_id) references auth.users(id) on delete set null;
alter table public.products add constraint products_pkey primary key (id);
alter table public.products add constraint products_category_check check ((category = any (array['women'::text, 'men'::text, 'unisex'::text, 'gifts'::text])));
alter table public.customer_messages add constraint customer_messages_pkey primary key (id);
alter table public.customer_messages add constraint customer_messages_category_check check ((category = any (array['order_update'::text, 'support'::text, 'promo'::text, 'announcement'::text])));
alter table public.customer_messages add constraint customer_messages_title_check check (((char_length(btrim(title)) >= 1) and (char_length(btrim(title)) <= 160)));
alter table public.customer_messages add constraint customer_messages_body_check check (((char_length(btrim(body)) >= 1) and (char_length(btrim(body)) <= 2000)));
alter table public.customer_messages add constraint customer_messages_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade;
alter table public.customer_messages add constraint customer_messages_order_id_fkey foreign key (order_id) references public.orders(id) on delete set null;
alter table public.traffic_events add constraint traffic_events_pkey primary key (id);
alter table public.traffic_events add constraint traffic_events_event_type_check check ((event_type = any (array['page_view'::text, 'product_view'::text, 'checkout_visit'::text, 'add_to_cart'::text, 'order_placed'::text])));
alter table public.traffic_events add constraint traffic_events_session_id_check check (((char_length(btrim(session_id)) >= 1) and (char_length(btrim(session_id)) <= 128)));
alter table public.traffic_events add constraint traffic_events_path_check check (((path is null) or (char_length(path) <= 500)));
alter table public.traffic_events add constraint traffic_events_product_id_check check (((product_id is null) or (char_length(product_id) <= 160)));
alter table public.traffic_events add constraint traffic_events_product_name_check check (((product_name is null) or (char_length(product_name) <= 300)));
alter table public.traffic_events add constraint traffic_events_quantity_check check (((quantity is null) or (quantity >= 0)));
alter table public.traffic_events add constraint traffic_events_item_count_check check (((item_count is null) or (item_count >= 0)));
alter table public.traffic_events add constraint traffic_events_items_check check (((items is null) or (jsonb_typeof(items) = 'array'::text)));
alter table rou7_shipping.config add constraint config_pkey primary key (singleton);
alter table rou7_shipping.config add constraint config_singleton_check check (singleton);
alter table rou7_shipping.config add constraint config_secret_hash_check check ((secret_hash ~ '^[0-9a-f]{64}$'::text));
alter table rou7_shipping.checkout_requests add constraint checkout_requests_pkey primary key (request_id);
alter table rou7_shipping.checkout_requests add constraint checkout_requests_order_number_key unique (order_number);
alter table rou7_shipping.quote_limits add constraint quote_limits_pkey primary key (source_hash, bucket);
alter table rou7_notify.devices add constraint devices_pkey primary key (endpoint);
alter table rou7_notify.devices add constraint devices_endpoint_check check (((length(endpoint) >= 1) and (length(endpoint) <= 2048)));
alter table rou7_notify.devices add constraint devices_language_check check ((language = any (array['ar'::text, 'en'::text])));
alter table rou7_notify.devices add constraint devices_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade;
alter table rou7_notify.claim_attempts add constraint claim_attempts_pkey primary key (id);
alter table rou7_notify.claim_attempts add constraint claim_attempts_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade;
alter table rou7_notify.customer_devices add constraint customer_devices_pkey primary key (endpoint);
alter table rou7_notify.customer_devices add constraint customer_devices_endpoint_check check (((length(endpoint) >= 1) and (length(endpoint) <= 2048)));
alter table rou7_notify.customer_devices add constraint customer_devices_language_check check ((language = any (array['ar'::text, 'en'::text])));
alter table rou7_notify.customer_devices add constraint customer_devices_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade;
alter table rou7_notify.admin_alert_events add constraint admin_alert_events_pkey primary key (id);
alter table rou7_notify.admin_alert_events add constraint admin_alert_events_event_type_check check ((event_type = any (array['customer-signup'::text, 'order-claimed'::text, 'bosta-needs-review'::text])));

-- ── Indexes ────────────────────────────────────────────────────────────
create index idx_orders_phone on public.orders using btree (phone);
create index idx_orders_number on public.orders using btree (order_number);
create index orders_user_id_idx on public.orders using btree (user_id) where (user_id is not null);
create unique index rou7_orders_bosta_tracking on public.orders using btree (bosta_tracking_number) where (bosta_tracking_number is not null);
create index idx_products_feat on public.products using btree (is_featured) where (is_featured = true);
create index idx_products_cat on public.products using btree (category);
create index customer_messages_user_unread_idx on public.customer_messages using btree (user_id, created_at desc) where (is_read = false);
create index customer_messages_user_created_idx on public.customer_messages using btree (user_id, created_at desc);
create index customer_messages_order_id_idx on public.customer_messages using btree (order_id);
create index idx_traffic_events_order on public.traffic_events using btree ("timestamp" desc, session_id, event_type);
create index rou7_checkout_phone_time on rou7_shipping.checkout_requests using btree (phone_hash, created_at);
create index rou7_checkout_source_time on rou7_shipping.checkout_requests using btree (source_hash, created_at);
create index rou7_devices_user_id_idx on rou7_notify.devices using btree (user_id);
create index rou7_customer_devices_user_updated_idx on rou7_notify.customer_devices using btree (user_id, updated_at desc, endpoint);
create index rou7_admin_alert_events_created_idx on rou7_notify.admin_alert_events using btree (created_at);
create index rou7_claim_attempts_user_time_idx on rou7_notify.claim_attempts using btree (user_id, attempted_at desc);

-- ── Functions: rou7_notify ─────────────────────────────────────────────
create or replace function rou7_notify.secret()
 returns text language sql stable security definer set search_path to ''
as $function$
  select decrypted_secret from vault.decrypted_secrets
  where name = 'rooh_order_notification_secret'
$function$;

create or replace function rou7_notify.require_server(p_secret text)
 returns void language plpgsql stable security definer set search_path to ''
as $function$
begin
  if p_secret is null or p_secret !~ '^[a-f0-9]{64}$' or p_secret is distinct from rou7_notify.secret() then
    raise exception 'NOTIFICATION_ACCESS_REQUIRED';
  end if;
end;
$function$;

create or replace function rou7_notify.is_admin_jwt()
 returns boolean language sql stable set search_path to ''
as $function$
  select
    coalesce(lower(auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
    or exists (
      select 1
      from jsonb_array_elements_text(
        case when jsonb_typeof(auth.jwt() -> 'app_metadata' -> 'roles') = 'array'
             then auth.jwt() -> 'app_metadata' -> 'roles'
             else '[]'::jsonb end
      ) as role_entry(name)
      where lower(role_entry.name) = 'admin'
    );
$function$;

create or replace function rou7_notify.is_admin_user_row(p_raw_app_meta_data jsonb)
 returns boolean language sql immutable set search_path to ''
as $function$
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
$function$;

create or replace function rou7_notify.is_confirmed_customer(p_uid uuid)
 returns boolean language sql stable security definer set search_path to ''
as $function$
  select p_uid is not null and exists (
    select 1
    from auth.users u
    where u.id = p_uid
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
      and u.email_confirmed_at is not null
      and coalesce(u.is_anonymous, false) is false
      and lower(coalesce(u.raw_app_meta_data ->> 'role', '')) <> 'admin'
      and not exists (
        select 1
        from jsonb_array_elements_text(
          case when jsonb_typeof(u.raw_app_meta_data -> 'roles') = 'array'
               then u.raw_app_meta_data -> 'roles'
               else '[]'::jsonb end
        ) as role_entry(name)
        where lower(role_entry.name) = 'admin'
      )
  );
$function$;

create or replace function rou7_notify.normalize_egyptian_phone(p_phone text)
 returns text language sql immutable set search_path to ''
as $function$
  select case
    when d ~ '^(0020|20)1[0125][0-9]{8}$' then regexp_replace(d, '^(0020|20)', '0')
    else d
  end
  from (
    select regexp_replace(
      translate(coalesce(p_phone, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
      '[^0-9]',
      '',
      'g'
    ) as d
  ) norm;
$function$;

create or replace function rou7_notify.admin_push_subscriptions()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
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
$function$;

create or replace function rou7_notify.deleted_order_refs()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select coalesce(
    (
      select case
        when jsonb_typeof(public.rooh_safe_jsonb(p.notes) -> 'deleted') = 'array'
          then public.rooh_safe_jsonb(p.notes) -> 'deleted'
        else '[]'::jsonb
      end
      from public.products p
      where p.name = '__system_orders_meta__'
      limit 1
    ),
    '[]'::jsonb
  );
$function$;

create or replace function rou7_notify.enqueue_admin_event(p_event_type text, p_subject_id text, p_payload jsonb default '{}'::jsonb)
 returns void language plpgsql security definer set search_path to ''
as $function$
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
$function$;

create or replace function rou7_notify.enqueue_order()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare
  secret text := rou7_notify.secret();
begin
  if secret is null or new.order_number is null then return new; end if;
  perform net.http_post(
    url := 'https://rou7-perfumes.vercel.app/api/order-notifications',
    body := jsonb_build_object(
      'action', 'order-created',
      'orderNumber', new.order_number,
      'signature', encode(extensions.hmac(new.order_number, secret, 'sha256'), 'hex')
    ),
    timeout_milliseconds := 18000
  );
  return new;
exception when others then
  raise warning 'Could not queue an order notification [%]', sqlstate;
  return new;
end;
$function$;

create or replace function rou7_notify.on_auth_user_confirmed()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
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
$function$;

create or replace function rou7_notify.on_order_bosta_review()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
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
$function$;

create or replace function rou7_notify.on_order_insert_message()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare
  v_order_num text := nullif(btrim(new.order_number), '');
  v_order_ref text := coalesce(v_order_num, new.id::text);
begin
  if new.user_id is null then
    return new;
  end if;

  insert into public.customer_messages (
    user_id, order_id, order_number, category, title, body
  )
  values (
    new.user_id,
    new.id,
    v_order_num,
    'order_update',
    left('تم استلام طلبك ' || v_order_ref, 160),
    left('تم تسجيل طلبك رقم ' || v_order_ref || ' بنجاح، وسنوافيك هنا بكل تحديثات التجهيز والشحن أولاً بأول.', 2000)
  );

  return new;
end;
$function$;

create or replace function rou7_notify.on_order_update_message()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare
  v_order_num text := nullif(btrim(new.order_number), '');
  v_order_ref text := coalesce(v_order_num, new.id::text);
  v_tracking text := nullif(btrim(new.bosta_tracking_number), '');
  v_old_tracking text := nullif(btrim(old.bosta_tracking_number), '');
  v_title text;
  v_body text;
begin
  if new.user_id is null then
    return new;
  end if;

  if old.status is distinct from new.status
     and coalesce(current_setting('rou7.skip_auto_status_msg', true), '') <> '1' then
    case new.status
      when 'confirmed' then
        v_title := 'تم تأكيد طلبك ' || v_order_ref;
        v_body := 'تم تأكيد طلبك رقم ' || v_order_ref || ' وجارٍ تجهيزه للشحن.'
          || case when v_tracking is not null then ' رقم التتبع: ' || v_tracking else '' end;
      when 'shipped' then
        v_title := 'تم شحن طلبك ' || v_order_ref;
        v_body := 'خرج طلبك رقم ' || v_order_ref || ' مع شركة الشحن وهو في الطريق إليك.'
          || case when v_tracking is not null then ' رقم التتبع: ' || v_tracking else '' end;
      when 'delivered' then
        v_title := 'تم تسليم طلبك ' || v_order_ref;
        v_body := 'تم تسليم طلبك رقم ' || v_order_ref || ' بنجاح. نتمنى لك تجربة عطرية مميزة مع رُوح.';
      when 'cancelled' then
        v_title := 'تم إلغاء طلبك ' || v_order_ref;
        v_body := 'تم إلغاء الطلب رقم ' || v_order_ref || '. إذا كان لديك أي استفسار يمكنك مراسلتنا.';
      else
        v_title := null;
        v_body := null;
    end case;

    if v_title is not null and v_body is not null then
      insert into public.customer_messages (
        user_id, order_id, order_number, category, title, body
      )
      values (
        new.user_id, new.id, v_order_num, 'order_update', left(v_title, 160), left(v_body, 2000)
      );
    end if;

  elsif old.status is not distinct from new.status
     and v_tracking is not null
     and v_tracking is distinct from v_old_tracking then
    insert into public.customer_messages (
      user_id, order_id, order_number, category, title, body
    )
    values (
      new.user_id,
      new.id,
      v_order_num,
      'order_update',
      left('تم إصدار بوليصة الشحن لطلبك ' || v_order_ref, 160),
      left('تم إصدار بوليصة الشحن لطلبك رقم ' || v_order_ref || '. رقم التتبع: ' || v_tracking, 2000)
    );
  end if;

  return new;
end;
$function$;

-- ── Functions: public helpers ──────────────────────────────────────────
create or replace function public.is_rooh_admin()
 returns boolean language sql stable set search_path to ''
as $function$
  select coalesce(auth.jwt() ->> 'aal' = 'aal2', false)
    and (
      coalesce(lower(auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
      or exists (
        select 1
        from jsonb_array_elements_text(
          case when jsonb_typeof(auth.jwt() -> 'app_metadata' -> 'roles') = 'array'
               then auth.jwt() -> 'app_metadata' -> 'roles'
               else '[]'::jsonb end
        ) role_entry(name)
        where lower(role_entry.name) = 'admin'
      )
    );
$function$;

create or replace function public.rooh_safe_jsonb(p_text text)
 returns jsonb language plpgsql immutable set search_path to 'public'
as $function$
DECLARE
  v_trimmed text;
BEGIN
  IF p_text IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;
  v_trimmed := btrim(p_text);
  IF v_trimmed = '' OR left(v_trimmed, 1) NOT IN ('{', '[') THEN
    RETURN '{}'::jsonb;
  END IF;
  RETURN v_trimmed::jsonb;
EXCEPTION WHEN others THEN
  RETURN '{}'::jsonb;
END;
$function$;

create or replace function public.rooh_strip_sensitive_notes(p_notes text)
 returns text language plpgsql immutable set search_path to 'public'
as $function$
DECLARE
  v_parsed jsonb;
BEGIN
  IF p_notes IS NULL OR left(btrim(p_notes), 1) <> '{' THEN
    RETURN p_notes;
  END IF;
  v_parsed := public.rooh_safe_jsonb(p_notes);
  IF v_parsed = '{}'::jsonb THEN
    RETURN p_notes;
  END IF;
  RETURN (v_parsed - 'cost_price' - 'supplier_source' - 'supplier')::text;
END;
$function$;

create or replace function public.rooh_generate_order_number()
 returns text language plpgsql set search_path to 'public'
as $function$
DECLARE
  v_code text;
  v_try int := 0;
BEGIN
  LOOP
    v_try := v_try + 1;
    v_code := 'RO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.orders WHERE order_number = v_code
    );
    IF v_try >= 8 THEN
      RAISE EXCEPTION 'ORDER_NUMBER_GENERATION_FAILED';
    END IF;
  END LOOP;
  RETURN v_code;
END;
$function$;

create or replace function public.rls_auto_enable()
 returns event_trigger language plpgsql security definer set search_path to 'pg_catalog'
as $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;

-- ── Functions: public storefront ───────────────────────────────────────
create or replace function public.get_public_catalog(p_in_stock_only boolean default true)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  SELECT COALESCE(
    jsonb_agg(clean_row ORDER BY sort_val ASC NULLS LAST, created_val DESC NULLS LAST),
    '[]'::jsonb
  )
  FROM (
    SELECT
      p.sort_order AS sort_val,
      p.created_at AS created_val,
      (
        (to_jsonb(p) - 'cost_price' - 'supplier_source' - 'supplier')
        || jsonb_build_object('notes', public.rooh_strip_sensitive_notes(p.notes))
      ) AS clean_row
    FROM public.products p
    WHERE p.name NOT IN ('__system_announcements__', '__system_brands__', '__system_orders_meta__')
      AND p.name NOT LIKE '\_\_system\_%' ESCAPE '\'
      AND (NOT COALESCE(p_in_stock_only, true) OR p.in_stock IS DISTINCT FROM false)
  ) sub;
$function$;

create or replace function public.get_public_config(p_name text)
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
DECLARE
  v_notes text;
BEGIN
  IF p_name NOT IN ('__system_announcements__', '__system_brands__') THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT p.notes INTO v_notes
  FROM public.products p
  WHERE p.name = p_name
  LIMIT 1;

  IF v_notes IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  RETURN jsonb_build_object('found', true, 'data', public.rooh_safe_jsonb(v_notes));
END;
$function$;

create or replace function public.track_public_order(p_order_number text, p_phone_last4 text)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
DECLARE
  v_order_num text := regexp_replace(upper(btrim(coalesce(p_order_number, ''))), '^#+', '');
  v_last4 text := regexp_replace(coalesce(p_phone_last4, ''), '[^0-9]', '', 'g');
  v_order record;
  v_meta jsonb := '{}'::jsonb;
  v_status text;
BEGIN
  IF length(v_order_num) < 4 OR length(v_last4) <> 4 THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT o.id::text AS id_text, o.order_number, o.status, o.created_at
  INTO v_order
  FROM public.orders o
  WHERE upper(btrim(o.order_number)) = v_order_num
    AND right(regexp_replace(coalesce(o.phone, ''), '[^0-9]', '', 'g'), 4) = v_last4
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  -- Respect optional admin status override metadata if present
  SELECT public.rooh_safe_jsonb(p.notes)
  INTO v_meta
  FROM public.products p
  WHERE p.name = '__system_orders_meta__'
  LIMIT 1;

  IF coalesce(v_meta -> 'deleted', '[]'::jsonb) @> to_jsonb(ARRAY[v_order.id_text])
     OR coalesce(v_meta -> 'deleted', '[]'::jsonb) @> to_jsonb(ARRAY[v_order.order_number]) THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  v_status := coalesce(
    nullif(v_meta -> 'statuses' ->> v_order.id_text, ''),
    nullif(v_order.status, ''),
    'pending'
  );

  -- Never expose customer_name, phone, address, items, or total
  RETURN jsonb_build_object(
    'found', true,
    'order_number', v_order.order_number,
    'status', v_status,
    'created_at', v_order.created_at
  );
END;
$function$;

create or replace function public.create_public_order(p_customer_name text, p_phone text, p_address text, p_items jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
DECLARE
  v_name text := btrim(coalesce(p_customer_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_address text := btrim(coalesce(p_address, ''));
  v_phone_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');

  v_has_stock_col boolean := false;
  v_campaign jsonb := '{}'::jsonb;
  v_is_global_active boolean := false;
  v_global_pct numeric := 0;
  v_global_scope text := 'only_no_custom';
  v_spotlight_active boolean := false;
  v_spotlight_id text := '';
  v_spotlight_price numeric := 0;
  v_first_avail_id text := '';

  v_item jsonb;
  v_qty numeric;
  v_qty_int int;
  v_is_box boolean;
  v_tier_id int;
  v_tier_max int;
  v_tier_price numeric;
  v_tier_name text;
  v_tier_latin text;
  v_perfume_ids jsonb;
  v_perfume_id text;
  v_box_names text[];
  v_card_msg text;

  v_prod_id text;
  v_prod_row record;
  v_prod_json jsonb;
  v_notes_json jsonb;
  v_selected_size text;
  v_sizes jsonb;
  v_size_elem jsonb;
  v_matched_size jsonb;

  v_orig_price numeric;
  v_raw_sale numeric;
  v_unit_price numeric;
  v_global_calc numeric;
  v_stock_raw text;
  v_stock_int int;
  v_new_stock int;
  v_new_in_stock boolean;
  v_new_notes text;

  v_total numeric := 0;
  v_order_items jsonb := '[]'::jsonb;
  v_order_number text;
  v_customer_id uuid := NULL;
BEGIN
  -- Input validation
  IF length(v_name) < 2 OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'INVALID_CUSTOMER_NAME';
  END IF;
  IF length(v_phone_digits) < 7 OR length(v_phone_digits) > 20 THEN
    RAISE EXCEPTION 'INVALID_PHONE';
  END IF;
  IF length(v_address) < 4 OR length(v_address) > 400 THEN
    RAISE EXCEPTION 'INVALID_ADDRESS';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_ITEMS';
  END IF;
  IF jsonb_array_length(p_items) < 1 OR jsonb_array_length(p_items) > 25 THEN
    RAISE EXCEPTION 'INVALID_ITEM_COUNT';
  END IF;

  -- Detect optional stock_quantity column once
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'stock_quantity'
  ) INTO v_has_stock_col;

  -- Load authoritative campaign/spotlight config from server
  SELECT public.rooh_safe_jsonb(p.notes)
  INTO v_campaign
  FROM public.products p
  WHERE p.name = '__system_announcements__'
  LIMIT 1;

  v_campaign := coalesce(v_campaign, '{}'::jsonb);
  v_is_global_active := coalesce((v_campaign ->> 'storewide_discount_active')::boolean, false);
  IF coalesce(v_campaign ->> 'storewide_discount_percent', '') ~ '^[0-9]+(\.[0-9]+)?$' THEN
    v_global_pct := (v_campaign ->> 'storewide_discount_percent')::numeric;
  END IF;
  IF v_global_pct < 0 OR v_global_pct >= 100 THEN
    v_global_pct := 0;
  END IF;
  v_global_scope := coalesce(nullif(v_campaign ->> 'storewide_discount_scope', ''), 'only_no_custom');
  v_spotlight_active := coalesce((v_campaign ->> 'spotlight_active')::boolean, true);
  v_spotlight_id := coalesce(v_campaign ->> 'spotlight_perfume_id', '');
  IF coalesce(v_campaign ->> 'spotlight_price', '') ~ '^[0-9]+(\.[0-9]+)?$' THEN
    v_spotlight_price := (v_campaign ->> 'spotlight_price')::numeric;
  END IF;

  SELECT p.id::text
  INTO v_first_avail_id
  FROM public.products p
  WHERE p.name NOT IN ('__system_announcements__', '__system_brands__', '__system_orders_meta__')
    AND p.in_stock IS DISTINCT FROM false
  ORDER BY p.sort_order ASC NULLS LAST, p.created_at DESC NULLS LAST
  LIMIT 1;

  IF v_spotlight_id = '' THEN
    v_spotlight_id := coalesce(v_first_avail_id, '');
  END IF;

  -- Compute authoritative prices & lock/validate inventory per cart item
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'INVALID_ITEM_OBJECT';
    END IF;

    -- Strict integer quantity check (rejects 0, negatives, fractions like 0.5, huge values)
    IF jsonb_typeof(v_item -> 'qty') <> 'number' THEN
      RAISE EXCEPTION 'INVALID_QUANTITY';
    END IF;
    v_qty := (v_item ->> 'qty')::numeric;
    IF v_qty <> floor(v_qty) OR v_qty < 1 OR v_qty > 50 THEN
      RAISE EXCEPTION 'INVALID_QUANTITY';
    END IF;
    v_qty_int := v_qty::int;

    v_is_box := coalesce((v_item ->> 'is_custom_box')::boolean, false);

    IF v_is_box THEN
      -- Custom Gift Box: resolve authoritative server tier price
      IF coalesce(v_item ->> 'tier_id', '') !~ '^[0-9]+$' THEN
        RAISE EXCEPTION 'INVALID_GIFT_TIER';
      END IF;
      v_tier_id := (v_item ->> 'tier_id')::int;
      IF v_tier_id = 2 THEN
        v_tier_max := 2; v_tier_price := 2800;
        v_tier_name := 'بوكس الثنائيات الملكي (عطرين ٥٠ مل)';
        v_tier_latin := 'Royal Duo Box (2 Perfumes 50ml)';
      ELSIF v_tier_id = 3 THEN
        v_tier_max := 3; v_tier_price := 3900;
        v_tier_name := 'بوكس الترويكا الملكي (٣ عطور ٥٠ مل)';
        v_tier_latin := 'Elite Trio Box (3 Perfumes 50ml)';
      ELSIF v_tier_id = 4 THEN
        v_tier_max := 4; v_tier_price := 4900;
        v_tier_name := 'بوكس النخبة الملكي (٤ عطور ٥٠ مل)';
        v_tier_latin := 'Masterpiece Box (4 Perfumes 50ml)';
      ELSE
        RAISE EXCEPTION 'INVALID_GIFT_TIER';
      END IF;

      v_perfume_ids := v_item -> 'perfume_ids';
      IF v_perfume_ids IS NULL OR jsonb_typeof(v_perfume_ids) <> 'array' OR jsonb_array_length(v_perfume_ids) <> v_tier_max THEN
        RAISE EXCEPTION 'INVALID_GIFT_PERFUMES';
      END IF;

      v_box_names := ARRAY[]::text[];
      FOR v_perfume_id IN SELECT value FROM jsonb_array_elements_text(v_perfume_ids)
      LOOP
        SELECT p.id::text AS id_text, p.name, p.in_stock
        INTO v_prod_row
        FROM public.products p
        WHERE p.id::text = v_perfume_id
          AND p.name NOT IN ('__system_announcements__', '__system_brands__', '__system_orders_meta__')
        FOR UPDATE;

        IF NOT FOUND OR v_prod_row.in_stock IS FALSE THEN
          RAISE EXCEPTION 'INVALID_GIFT_PRODUCT';
        END IF;
        v_box_names := array_append(v_box_names, v_prod_row.name);
      END LOOP;

      v_card_msg := left(btrim(coalesce(v_item ->> 'card_message', '')), 300);
      v_total := v_total + (v_tier_price * v_qty_int);
      v_order_items := v_order_items || jsonb_build_array(jsonb_build_object(
        'id', 'gift_tier_' || v_tier_id::text,
        'name', v_tier_name,
        'latin', v_tier_latin,
        'price', v_tier_price,
        'qty', v_qty_int,
        'is_custom_box', true,
        'tier_id', v_tier_id,
        'perfume_ids', v_perfume_ids,
        'box_items', to_jsonb(v_box_names),
        'card_message', v_card_msg
      ));

    ELSE
      -- Standard Fragrance / Multi-Size Item
      v_prod_id := btrim(coalesce(v_item ->> 'product_id', v_item ->> 'id', ''));
      IF v_prod_id = '' THEN
        RAISE EXCEPTION 'INVALID_PRODUCT';
      END IF;

      SELECT p.id::text AS id_text, p.name, p.latin, p.price, p.in_stock, p.notes, to_jsonb(p) AS p_json
      INTO v_prod_row
      FROM public.products p
      WHERE p.id::text = v_prod_id
        AND p.name NOT IN ('__system_announcements__', '__system_brands__', '__system_orders_meta__')
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_PRODUCT';
      END IF;
      IF v_prod_row.in_stock IS FALSE THEN
        RAISE EXCEPTION 'NOT_IN_STOCK';
      END IF;

      v_prod_json := coalesce(v_prod_row.p_json, '{}'::jsonb);
      v_notes_json := public.rooh_safe_jsonb(v_prod_row.notes);
      v_selected_size := nullif(btrim(coalesce(v_item ->> 'selected_size', v_item ->> 'selectedSize', '')), '');

      -- Resolve sizes array safely (top-level column or packed inside notes)
      v_sizes := CASE
        WHEN jsonb_typeof(v_prod_json -> 'sizes') = 'array' AND jsonb_array_length(v_prod_json -> 'sizes') > 0
          THEN v_prod_json -> 'sizes'
        WHEN jsonb_typeof(v_notes_json -> 'sizes') = 'array' AND jsonb_array_length(v_notes_json -> 'sizes') > 0
          THEN v_notes_json -> 'sizes'
        ELSE '[]'::jsonb
      END;

      v_matched_size := NULL;
      IF v_selected_size IS NOT NULL AND jsonb_array_length(v_sizes) > 0 THEN
        FOR v_size_elem IN SELECT * FROM jsonb_array_elements(v_sizes)
        LOOP
          IF lower(btrim(coalesce(v_size_elem ->> 'size', ''))) = lower(v_selected_size) THEN
            v_matched_size := v_size_elem;
            v_selected_size := v_size_elem ->> 'size';
            EXIT;
          END IF;
        END LOOP;
        IF v_matched_size IS NULL THEN
          RAISE EXCEPTION 'INVALID_SIZE';
        END IF;
      ELSIF v_selected_size IS NULL AND jsonb_array_length(v_sizes) > 0 THEN
        v_matched_size := v_sizes -> 0;
        v_selected_size := v_matched_size ->> 'size';
      END IF;

      -- Determine original & sale prices identically to storefront pricing engine
      IF v_matched_size IS NOT NULL AND coalesce(v_matched_size ->> 'price', '') ~ '^[0-9]+(\.[0-9]+)?$' THEN
        v_orig_price := (v_matched_size ->> 'price')::numeric;
        IF coalesce(v_matched_size ->> 'sale_price', '') ~ '^[0-9]+(\.[0-9]+)?$' THEN
          v_raw_sale := (v_matched_size ->> 'sale_price')::numeric;
        ELSE
          v_raw_sale := NULL;
        END IF;
      ELSE
        v_orig_price := coalesce(v_prod_row.price, 0);
        IF coalesce(v_prod_json ->> 'sale_price', v_notes_json ->> 'sale_price', '') ~ '^[0-9]+(\.[0-9]+)?$' THEN
          v_raw_sale := coalesce(v_prod_json ->> 'sale_price', v_notes_json ->> 'sale_price')::numeric;
        ELSE
          v_raw_sale := NULL;
        END IF;
      END IF;

      v_unit_price := v_orig_price;
      IF v_raw_sale IS NOT NULL AND v_raw_sale > 0 AND v_raw_sale < v_orig_price THEN
        IF v_is_global_active AND v_global_pct > 0 AND v_global_scope = 'all' THEN
          v_global_calc := round(v_orig_price * (1 - v_global_pct / 100.0));
          IF v_global_calc < v_raw_sale THEN
            v_unit_price := v_global_calc;
          ELSE
            v_unit_price := v_raw_sale;
          END IF;
        ELSE
          v_unit_price := v_raw_sale;
        END IF;
      ELSIF v_is_global_active AND v_global_pct > 0 THEN
        v_unit_price := round(v_orig_price * (1 - v_global_pct / 100.0));
      END IF;

      -- Apply active Daily Spotlight offer price if product is currently spotlighted
      IF v_spotlight_active AND v_prod_row.id_text = v_spotlight_id AND v_spotlight_price > 0 AND v_spotlight_price < v_orig_price THEN
        IF v_matched_size IS NULL OR lower(coalesce(v_selected_size, '')) = lower(coalesce((v_sizes -> 0 ->> 'size'), '')) THEN
          v_unit_price := v_spotlight_price;
        END IF;
      END IF;

      IF v_unit_price IS NULL OR v_unit_price <= 0 THEN
        RAISE EXCEPTION 'INVALID_PRODUCT_PRICE';
      END IF;

      -- Check & atomically decrement inventory if stock_quantity is tracked
      v_stock_raw := coalesce(
        nullif(btrim(coalesce(v_prod_json ->> 'stock_quantity', '')), ''),
        nullif(btrim(coalesce(v_notes_json ->> 'stock_quantity', '')), '')
      );
      IF v_stock_raw IS NOT NULL AND v_stock_raw ~ '^-?[0-9]+$' THEN
        v_stock_int := v_stock_raw::int;
        IF v_stock_int < v_qty_int THEN
          RAISE EXCEPTION 'INSUFFICIENT_STOCK';
        END IF;
        v_new_stock := v_stock_int - v_qty_int;
        v_new_in_stock := (v_new_stock > 0);
        v_new_notes := CASE
          WHEN jsonb_typeof(v_notes_json) = 'object' AND v_prod_row.notes IS NOT NULL AND left(btrim(v_prod_row.notes), 1) = '{'
            THEN jsonb_set(v_notes_json, '{stock_quantity}', to_jsonb(v_new_stock))::text
          ELSE v_prod_row.notes
        END;

        IF v_has_stock_col THEN
          EXECUTE 'UPDATE public.products SET stock_quantity = $1, in_stock = $2, notes = $3 WHERE id::text = $4'
          USING v_new_stock, v_new_in_stock, v_new_notes, v_prod_row.id_text;
        ELSE
          UPDATE public.products
          SET in_stock = v_new_in_stock,
              notes = v_new_notes
          WHERE id::text = v_prod_row.id_text;
        END IF;
      END IF;

      v_total := v_total + (v_unit_price * v_qty_int);
      v_order_items := v_order_items || jsonb_build_array(jsonb_build_object(
        'id', v_prod_row.id_text,
        'name', v_prod_row.name,
        'latin', v_prod_row.latin,
        'price', v_unit_price,
        'qty', v_qty_int,
        'selectedSize', v_selected_size
      ));
    END IF;
  END LOOP;

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'INVALID_ORDER_TOTAL';
  END IF;

  IF auth.uid() IS NOT NULL
     AND NOT rou7_notify.is_admin_jwt()
     AND rou7_notify.is_confirmed_customer(auth.uid()) THEN
    v_customer_id := auth.uid();
  END IF;

  v_order_number := public.rooh_generate_order_number();

  -- Always enforce status = 'pending' regardless of caller
  INSERT INTO public.orders (order_number, customer_name, phone, address, items, total, status, user_id)
  VALUES (v_order_number, v_name, v_phone, v_address, v_order_items, v_total, 'pending', v_customer_id);

  RETURN jsonb_build_object(
    'order_number', v_order_number,
    'status', 'pending',
    'total', v_total,
    'items', v_order_items
  );
END;
$function$;

-- ── Functions: Bosta checkout ──────────────────────────────────────────
create or replace function public.rooh_set_bosta_checkout(p_hash text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.is_rooh_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  if p_hash is null then
    update rou7_shipping.config set enabled = false where singleton;
    return false;
  end if;
  insert into rou7_shipping.config values (true, true, p_hash)
    on conflict (singleton) do update set enabled = true, secret_hash = excluded.secret_hash;
  return true;
end;
$function$;

create or replace function public.rooh_bosta_checkout_status(p_secret text)
 returns boolean language plpgsql stable security definer set search_path to ''
as $function$
declare
  stored_hash text;
begin
  select secret_hash into stored_hash from rou7_shipping.config where enabled;
  if not found then return false; end if;
  if p_secret is null or stored_hash <> encode(sha256(convert_to(p_secret, 'UTF8')), 'hex') then
    raise exception 'CHECKOUT_SHIPPING_UNAVAILABLE';
  end if;
  return true;
end;
$function$;

create or replace function public.rooh_bosta_quote_limit(p_secret text, p_source text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare
  hits integer;
begin
  if not public.rooh_bosta_checkout_status(p_secret) then return false; end if;
  if p_source is null or p_source !~ '^[0-9a-f]{64}$' then raise exception 'INVALID_REQUEST'; end if;
  delete from rou7_shipping.quote_limits where bucket < now() - interval '1 day';
  insert into rou7_shipping.quote_limits as limits values (p_source, date_trunc('minute', now()), 1)
    on conflict (source_hash, bucket) do update set hits = limits.hits + 1
    returning limits.hits into hits;
  return hits <= 15;
end;
$function$;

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

  receipt := public.create_public_order(p_order->>'name', p_order->>'phone', p_order->>'address', p_order->'items');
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

create or replace function public.rooh_finish_bosta_checkout(p_secret text, p_request_id uuid, p_result jsonb)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if p_secret is null or not exists (
    select from rou7_shipping.config where secret_hash = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex')
  ) then raise exception 'CHECKOUT_SHIPPING_UNAVAILABLE'; end if;
  if p_result->>'bosta_state' is not null and p_result->>'bosta_state' not in ('created', 'needs_review') then
    raise exception 'INVALID_REQUEST';
  end if;
  update public.orders o set bosta_state = p_result->>'bosta_state',
    bosta_delivery_id = p_result->>'bosta_delivery_id', bosta_tracking_number = p_result->>'bosta_tracking_number'
    from rou7_shipping.checkout_requests r
    where r.request_id = p_request_id and o.order_number = r.order_number and o.bosta_state = 'creating';
  return found;
end;
$function$;

-- ── Functions: notifications ───────────────────────────────────────────
create or replace function public.rooh_claim_admin_alert_event(p_secret text, p_event_id uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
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

create or replace function public.rooh_finish_order_whatsapp(p_secret text, p_order text, p_state text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  perform rou7_notify.require_server(p_secret);
  if p_state is null or p_state not in ('accepted', 'failed', 'needs_review') then raise exception 'INVALID_STATE'; end if;
  update public.orders set whatsapp_confirmation_state = p_state
    where order_number = p_order and whatsapp_confirmation_state = 'sending';
  return found;
end;
$function$;

create or replace function public.rooh_expire_order_push(p_secret text, p_endpoint text)
 returns void language plpgsql security definer set search_path to ''
as $function$
begin
  perform rou7_notify.require_server(p_secret);
  delete from rou7_notify.devices where endpoint = p_endpoint;
end;
$function$;

create or replace function public.rooh_save_order_push(p_endpoint text, p_keys jsonb, p_language text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare
  admin_id uuid := auth.uid();
begin
  if admin_id is null or not public.is_rooh_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  if p_endpoint is null or length(p_endpoint) > 2048 or p_endpoint not like 'https://%' or
    coalesce(p_keys->>'p256dh', '') !~ '^[A-Za-z0-9_-]{87}$' or
    coalesce(p_keys->>'auth', '') !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception 'INVALID_SUBSCRIPTION';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(admin_id::text, 821));
  insert into rou7_notify.devices(endpoint, user_id, keys, language)
    values (p_endpoint, admin_id, jsonb_build_object('p256dh', p_keys->>'p256dh', 'auth', p_keys->>'auth'), p_language)
    on conflict (endpoint) do update
      set user_id = excluded.user_id, keys = excluded.keys, language = excluded.language, updated_at = now();
  delete from rou7_notify.devices d where d.endpoint in (
    select endpoint from rou7_notify.devices where user_id = admin_id
    order by updated_at desc, endpoint offset 10
  );
  return true;
end;
$function$;

create or replace function public.rooh_remove_order_push(p_endpoint text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.is_rooh_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  delete from rou7_notify.devices where endpoint = p_endpoint and user_id = auth.uid();
  return true;
end;
$function$;

create or replace function public.rooh_get_my_order_push_targets()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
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
$function$;

-- ── Functions: customer accounts and messaging ─────────────────────────
create or replace function public.claim_customer_order(p_order_number text, p_phone text)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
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
$function$;

create or replace function public.get_customer_orders()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_deleted jsonb;
begin
  if v_uid is null or rou7_notify.is_admin_jwt() or not rou7_notify.is_confirmed_customer(v_uid) then
    raise exception 'UNAUTHORIZED';
  end if;

  v_deleted := rou7_notify.deleted_order_refs();

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', o.id,
          'order_number', o.order_number,
          'status', coalesce(nullif(o.status, ''), 'pending'),
          'items', coalesce(o.items, '[]'::jsonb),
          'total', o.total,
          'created_at', o.created_at,
          'bosta_state', o.bosta_state,
          'bosta_tracking_number', o.bosta_tracking_number,
          'bosta_checkout_fee', o.bosta_checkout_fee,
          'customer_name', o.customer_name,
          'phone', o.phone,
          'address', o.address
        )
        order by o.created_at desc nulls last, o.id desc
      )
      from public.orders o
      where o.user_id = v_uid
        and not (v_deleted @> to_jsonb(array[o.id::text]))
        and (o.order_number is null or not (v_deleted @> to_jsonb(array[o.order_number])))
    ),
    '[]'::jsonb
  );
end;
$function$;

create or replace function public.mark_customer_messages_read(p_message_ids uuid[] default null::uuid[])
 returns integer language plpgsql security definer set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_count integer := 0;
begin
  if v_uid is null or rou7_notify.is_admin_jwt() or not rou7_notify.is_confirmed_customer(v_uid) then
    raise exception 'UNAUTHORIZED';
  end if;

  update public.customer_messages
  set is_read = true,
      read_at = now()
  where user_id = v_uid
    and is_read = false
    and (p_message_ids is null or id = any(p_message_ids));

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

create or replace function public.rooh_admin_list_customers()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_deleted jsonb;
begin
  if not public.is_rooh_admin() then
    raise exception 'ADMIN_REQUIRED';
  end if;

  v_deleted := rou7_notify.deleted_order_refs();

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', u.id,
          'email', u.email,
          'full_name', nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', '')), ''),
          'created_at', u.created_at,
          'last_sign_in_at', u.last_sign_in_at,
          'order_count', (
            select count(*)::int
            from public.orders o
            where o.user_id = u.id
              and not (v_deleted @> to_jsonb(array[o.id::text]))
              and (o.order_number is null or not (v_deleted @> to_jsonb(array[o.order_number])))
          ),
          'unread_count', (
            select count(*)::int
            from public.customer_messages m
            where m.user_id = u.id
              and m.is_read = false
          )
        )
        order by u.created_at desc nulls last, u.id
      )
      from auth.users u
      where rou7_notify.is_confirmed_customer(u.id)
    ),
    '[]'::jsonb
  );
end;
$function$;

create or replace function public.rooh_admin_send_customer_message(p_user_id uuid default null::uuid, p_broadcast boolean default false, p_order_id uuid default null::uuid, p_category text default null::text, p_title text default null::text, p_body text default null::text)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_order record;
  v_order_id uuid := null;
  v_order_number text := null;
  v_user_ids uuid[];
begin
  if not public.is_rooh_admin() then
    raise exception 'ADMIN_REQUIRED';
  end if;

  if p_category is null or p_category not in ('order_update', 'support', 'promo', 'announcement') then
    raise exception 'INVALID_CATEGORY';
  end if;

  if char_length(v_title) < 1 or char_length(v_title) > 160 then
    raise exception 'INVALID_TITLE';
  end if;

  if char_length(v_body) < 1 or char_length(v_body) > 2000 then
    raise exception 'INVALID_BODY';
  end if;

  if coalesce(p_broadcast, false) then
    with inserted as (
      insert into public.customer_messages (user_id, order_id, order_number, category, title, body)
      select u.id, null, null, p_category, v_title, v_body
      from auth.users u
      where rou7_notify.is_confirmed_customer(u.id)
      returning user_id
    )
    select array_agg(user_id) into v_user_ids from inserted;

    return jsonb_build_object(
      'sent', coalesce(array_length(v_user_ids, 1), 0),
      'userIds', to_jsonb(coalesce(v_user_ids, '{}'::uuid[]))
    );
  end if;

  if p_user_id is null or not rou7_notify.is_confirmed_customer(p_user_id) then
    raise exception 'INVALID_RECIPIENT';
  end if;

  if p_order_id is not null then
    select o.id, o.order_number, o.user_id
    into v_order
    from public.orders o
    where o.id = p_order_id;

    if not found or (v_order.user_id is not null and v_order.user_id <> p_user_id) then
      raise exception 'INVALID_ORDER';
    end if;

    v_order_id := v_order.id;
    v_order_number := nullif(btrim(v_order.order_number), '');
  end if;

  insert into public.customer_messages (user_id, order_id, order_number, category, title, body)
  values (p_user_id, v_order_id, v_order_number, p_category, v_title, v_body);

  return jsonb_build_object(
    'sent', 1,
    'userIds', jsonb_build_array(p_user_id)
  );
end;
$function$;

create or replace function public.rooh_get_customer_push_targets(p_secret text, p_user_id uuid default null::uuid, p_broadcast boolean default false)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  perform rou7_notify.require_server(p_secret);

  if coalesce(p_broadcast, false) then
    return coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'endpoint', d.endpoint,
            'keys', d.keys,
            'language', d.language
          )
        )
        from rou7_notify.customer_devices d
        where rou7_notify.is_confirmed_customer(d.user_id)
      ),
      '[]'::jsonb
    );
  end if;

  if p_user_id is null then
    return '[]'::jsonb;
  end if;

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'endpoint', d.endpoint,
          'keys', d.keys,
          'language', d.language
        )
      )
      from rou7_notify.customer_devices d
      where d.user_id = p_user_id
        and rou7_notify.is_confirmed_customer(d.user_id)
    ),
    '[]'::jsonb
  );
end;
$function$;

create or replace function public.rooh_purge_stale_customer_push(p_secret text, p_endpoints text[])
 returns integer language plpgsql security definer set search_path to ''
as $function$
declare
  v_deleted integer := 0;
begin
  perform rou7_notify.require_server(p_secret);

  if p_endpoints is null or coalesce(array_length(p_endpoints, 1), 0) = 0 then
    return 0;
  end if;

  delete from rou7_notify.customer_devices
  where endpoint = any(p_endpoints);

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$function$;

create or replace function public.rooh_save_customer_push(p_endpoint text, p_keys jsonb, p_language text default 'ar'::text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_lang text;
begin
  if v_uid is null or rou7_notify.is_admin_jwt() or not rou7_notify.is_confirmed_customer(v_uid) then
    raise exception 'UNAUTHORIZED';
  end if;

  if p_endpoint is null or length(p_endpoint) > 2048 or p_endpoint not like 'https://%'
     or coalesce(p_keys ->> 'p256dh', '') !~ '^[A-Za-z0-9_-]{87}$'
     or coalesce(p_keys ->> 'auth', '') !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception 'INVALID_SUBSCRIPTION';
  end if;

  v_lang := coalesce(nullif(btrim(p_language), ''), 'ar');
  if v_lang not in ('ar', 'en') then
    raise exception 'INVALID_LANGUAGE';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 822));

  insert into rou7_notify.customer_devices (endpoint, user_id, keys, language)
  values (
    p_endpoint,
    v_uid,
    jsonb_build_object('p256dh', p_keys ->> 'p256dh', 'auth', p_keys ->> 'auth'),
    v_lang
  )
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        keys = excluded.keys,
        language = excluded.language,
        updated_at = now();

  delete from rou7_notify.customer_devices d
  where d.endpoint in (
    select endpoint
    from rou7_notify.customer_devices
    where user_id = v_uid
    order by updated_at desc, endpoint
    offset 10
  );

  return true;
end;
$function$;

create or replace function public.rooh_remove_customer_push(p_endpoint text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or rou7_notify.is_admin_jwt() or not rou7_notify.is_confirmed_customer(v_uid) then
    raise exception 'UNAUTHORIZED';
  end if;

  delete from rou7_notify.customer_devices
  where endpoint = p_endpoint
    and user_id = v_uid;

  return true;
end;
$function$;

-- ── Triggers ───────────────────────────────────────────────────────────
create trigger rou7_order_notification after insert on public.orders for each row execute function rou7_notify.enqueue_order();
create trigger rou7_customer_order_insert_msg after insert on public.orders for each row when ((new.user_id is not null)) execute function rou7_notify.on_order_insert_message();
create trigger rou7_customer_order_update_msg after update of status, bosta_tracking_number on public.orders for each row when ((new.user_id is not null)) execute function rou7_notify.on_order_update_message();
create trigger rou7_admin_bosta_review_alert after update of bosta_state on public.orders for each row when ((((new.bosta_state = 'needs_review'::text) and (old.bosta_state is distinct from 'needs_review'::text)) or ((old.bosta_state = 'creating'::text) and (new.bosta_state is null) and (new.bosta_checkout_fee is not null)))) execute function rou7_notify.on_order_bosta_review();
create trigger rou7_admin_customer_signup_alert after insert or update of email_confirmed_at on auth.users for each row when (((new.deleted_at is null) and (coalesce(new.is_anonymous, false) = false) and (new.email_confirmed_at is not null))) execute function rou7_notify.on_auth_user_confirmed();

-- ── Row level security ─────────────────────────────────────────────────
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.newsletter enable row level security;
alter table public.customer_messages enable row level security;
alter table public.traffic_events enable row level security;
alter table rou7_shipping.config enable row level security;
alter table rou7_shipping.checkout_requests enable row level security;
alter table rou7_shipping.quote_limits enable row level security;
alter table rou7_notify.devices enable row level security;
alter table rou7_notify.claim_attempts enable row level security;
alter table rou7_notify.customer_devices enable row level security;
alter table rou7_notify.admin_alert_events enable row level security;

create policy rou7_admin_products on public.products as permissive for all to authenticated using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
create policy rou7_admin_orders on public.orders as permissive for all to authenticated using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
create policy rou7_admin_newsletter on public.newsletter as permissive for all to authenticated using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
create policy rou7_newsletter_signup on public.newsletter as permissive for insert to anon with check (((email is not null) and ((length(email) >= 3) and (length(email) <= 254))));
create policy rou7_customer_messages_select on public.customer_messages as permissive for select to authenticated using ((((select auth.uid()) = user_id) or (select public.is_rooh_admin())));
create policy rou7_customer_messages_insert on public.customer_messages as permissive for insert to authenticated with check ((select public.is_rooh_admin()));
create policy rou7_customer_messages_update on public.customer_messages as permissive for update to authenticated using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
create policy rou7_customer_messages_delete on public.customer_messages as permissive for delete to authenticated using ((select public.is_rooh_admin()));
create policy rou7_admin_traffic_events on public.traffic_events as permissive for all to authenticated using ((select public.is_rooh_admin())) with check ((select public.is_rooh_admin()));
create policy rou7_traffic_anon_insert on public.traffic_events as permissive for insert to anon with check (((event_type = any (array['page_view'::text, 'product_view'::text, 'checkout_visit'::text, 'add_to_cart'::text, 'order_placed'::text])) and ((char_length(btrim(session_id)) >= 1) and (char_length(btrim(session_id)) <= 128)) and ((path is null) or (char_length(path) <= 500))));
create policy rou7_admin_product_images on storage.objects as permissive for all to authenticated using (((bucket_id = 'products'::text) and (select public.is_rooh_admin()))) with check (((bucket_id = 'products'::text) and (select public.is_rooh_admin())));

-- ── Grants (production revokes Supabase's default broad table grants) ──
revoke all on all tables in schema public from anon, authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select, update, delete on public.orders to authenticated;
grant select, delete on public.newsletter to authenticated;
grant insert (email) on public.newsletter to anon;
grant select, insert, update, delete on public.customer_messages to authenticated;
grant select, insert, delete on public.traffic_events to authenticated;
grant insert (event_type, item_count, items, order_value, path, price, product_id, product_name, product_price, quantity, session_id, cart_value, "timestamp") on public.traffic_events to anon;

revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema rou7_notify from public, anon, authenticated;
grant execute on function public.claim_customer_order(text,text) to authenticated;
grant execute on function public.create_public_order(text,text,text,jsonb) to anon, authenticated;
grant execute on function public.get_customer_orders() to authenticated;
grant execute on function public.get_public_catalog(boolean) to anon, authenticated;
grant execute on function public.get_public_config(text) to anon, authenticated;
grant execute on function public.is_rooh_admin() to authenticated;
grant execute on function public.mark_customer_messages_read(uuid[]) to authenticated;
grant execute on function public.rooh_admin_list_customers() to authenticated;
grant execute on function public.rooh_admin_send_customer_message(uuid,boolean,uuid,text,text,text) to authenticated;
grant execute on function public.rooh_begin_bosta_checkout(text,uuid,text,jsonb) to anon, authenticated;
grant execute on function public.rooh_bosta_checkout_status(text) to anon;
grant execute on function public.rooh_bosta_quote_limit(text,text) to anon;
grant execute on function public.rooh_claim_admin_alert_event(text,uuid) to anon;
grant execute on function public.rooh_claim_order_notifications(text,text) to anon;
grant execute on function public.rooh_expire_order_push(text,text) to anon;
grant execute on function public.rooh_finish_bosta_checkout(text,uuid,jsonb) to anon;
grant execute on function public.rooh_finish_order_whatsapp(text,text,text) to anon;
grant execute on function public.rooh_get_customer_push_targets(text,uuid,boolean) to authenticated;
grant execute on function public.rooh_get_my_order_push_targets() to authenticated;
grant execute on function public.rooh_purge_stale_customer_push(text,text[]) to authenticated;
grant execute on function public.rooh_remove_customer_push(text) to authenticated;
grant execute on function public.rooh_remove_order_push(text) to authenticated;
grant execute on function public.rooh_save_customer_push(text,jsonb,text) to authenticated;
grant execute on function public.rooh_save_order_push(text,jsonb,text) to authenticated;
grant execute on function public.rooh_set_bosta_checkout(text) to authenticated;
grant execute on function public.track_public_order(text,text) to anon, authenticated;

-- ── Storage and realtime ───────────────────────────────────────────────
insert into storage.buckets (id, name, public) values ('products', 'products', true) on conflict do nothing;
alter publication supabase_realtime add table public.orders, public.products, public.customer_messages;
