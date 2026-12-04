begin;
set local lock_timeout = '5s';
set local statement_timeout = '15s';

create schema if not exists rou7_shipping;
revoke all on schema rou7_shipping from public, anon, authenticated;

create table if not exists rou7_shipping.config (
  singleton boolean primary key check (singleton),
  enabled boolean not null default false,
  secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$')
);

create table if not exists rou7_shipping.checkout_requests (
  request_id uuid primary key,
  order_number text not null unique,
  source_hash text not null,
  phone_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists rou7_checkout_source_time on rou7_shipping.checkout_requests(source_hash, created_at);
create index if not exists rou7_checkout_phone_time on rou7_shipping.checkout_requests(phone_hash, created_at);

create table if not exists rou7_shipping.quote_limits (
  source_hash text not null,
  bucket timestamptz not null,
  hits integer not null,
  primary key (source_hash, bucket)
);

alter table rou7_shipping.config enable row level security;
alter table rou7_shipping.checkout_requests enable row level security;
alter table rou7_shipping.quote_limits enable row level security;

alter table public.orders add column if not exists bosta_checkout_fee numeric(10,2)
  check (bosta_checkout_fee >= 0);
alter table public.orders add column if not exists whatsapp_confirmation_language text
  check (whatsapp_confirmation_language in ('ar', 'en_US'));
alter table public.orders add column if not exists whatsapp_confirmation_state text
  check (whatsapp_confirmation_state in ('pending', 'sending', 'accepted', 'failed', 'needs_review'));

create or replace function public.rooh_set_bosta_checkout(p_hash text)
returns boolean language plpgsql security definer set search_path = ''
as $$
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
$$;

create or replace function public.rooh_bosta_checkout_status(p_secret text)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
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
$$;

create or replace function public.rooh_bosta_quote_limit(p_secret text, p_source text)
returns boolean language plpgsql security definer set search_path = ''
as $$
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
$$;

create or replace function public.rooh_begin_bosta_checkout(p_secret text, p_request_id uuid, p_source text, p_order jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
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
  update public.orders set status = 'confirmed', bosta_state = 'creating', bosta_checkout_fee = (p_order->>'fee')::numeric,
    whatsapp_confirmation_language = whatsapp_language,
    whatsapp_confirmation_state = case when whatsapp_language is not null then 'pending' end
    where order_number = receipt->>'order_number' and status = 'pending' returning * into existing;
  if not found then raise exception 'SHIPPING_STORE_UNAVAILABLE'; end if;
  insert into rou7_shipping.checkout_requests(request_id, order_number, source_hash, phone_hash)
    values (p_request_id, existing.order_number, p_source, customer_hash);
  return jsonb_build_object('order_number', existing.order_number, 'total', existing.total, 'items', existing.items,
    'customer_name', existing.customer_name, 'phone', existing.phone, 'address', existing.address,
    'shipping_fee', existing.bosta_checkout_fee, 'reserved', true);
end;
$$;

create or replace function public.rooh_finish_bosta_checkout(p_secret text, p_request_id uuid, p_result jsonb)
returns boolean language plpgsql security definer set search_path = ''
as $$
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
$$;

revoke all on function public.rooh_set_bosta_checkout(text), public.rooh_bosta_checkout_status(text),
  public.rooh_bosta_quote_limit(text,text), public.rooh_begin_bosta_checkout(text,uuid,text,jsonb),
  public.rooh_finish_bosta_checkout(text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.rooh_set_bosta_checkout(text) to authenticated;
grant execute on function public.rooh_bosta_checkout_status(text), public.rooh_bosta_quote_limit(text,text),
  public.rooh_begin_bosta_checkout(text,uuid,text,jsonb), public.rooh_finish_bosta_checkout(text,uuid,jsonb) to anon;

commit;
