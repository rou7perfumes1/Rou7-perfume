begin;
set local lock_timeout = '5s';
set local statement_timeout = '15s';

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_net with schema extensions;

create schema if not exists rou7_notify;
revoke all on schema rou7_notify from public, anon, authenticated;

create table if not exists rou7_notify.devices (
  endpoint text primary key check (length(endpoint) between 1 and 2048),
  user_id uuid not null references auth.users(id) on delete cascade,
  keys jsonb not null,
  language text not null check (language in ('ar', 'en')),
  updated_at timestamptz not null default now()
);
alter table rou7_notify.devices enable row level security;

alter table public.orders add column if not exists notification_claimed_at timestamptz;

create or replace function rou7_notify.secret()
returns text language sql stable security definer set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets
  where name = 'rooh_order_notification_secret'
$$;

create or replace function rou7_notify.require_server(p_secret text)
returns void language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_secret is null or p_secret !~ '^[a-f0-9]{64}$' or p_secret is distinct from rou7_notify.secret() then
    raise exception 'NOTIFICATION_ACCESS_REQUIRED';
  end if;
end;
$$;

create or replace function rou7_notify.enqueue_order()
returns trigger language plpgsql security definer set search_path = ''
as $$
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
$$;

create or replace function public.rooh_save_order_push(p_endpoint text, p_keys jsonb, p_language text)
returns boolean language plpgsql security definer set search_path = ''
as $$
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
$$;

create or replace function public.rooh_remove_order_push(p_endpoint text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_rooh_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  delete from rou7_notify.devices where endpoint = p_endpoint and user_id = auth.uid();
  return true;
end;
$$;

create or replace function public.rooh_claim_order_notifications(p_secret text, p_order text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  order_row public.orders%rowtype;
  subscriptions jsonb;
begin
  perform rou7_notify.require_server(p_secret);
  update public.orders set notification_claimed_at = now(),
    whatsapp_confirmation_state = case when whatsapp_confirmation_state = 'pending' then 'sending' else whatsapp_confirmation_state end
    where order_number = p_order and notification_claimed_at is null and created_at > now() - interval '1 day'
    returning * into order_row;
  if not found then return null; end if;

  select coalesce(jsonb_agg(jsonb_build_object('endpoint', d.endpoint, 'keys', d.keys, 'language', d.language)), '[]'::jsonb)
    into subscriptions
    from rou7_notify.devices d join auth.users u on u.id = d.user_id
    where (u.banned_until is null or u.banned_until <= now()) and (
      lower(u.raw_app_meta_data->>'role') = 'admin' or exists (
        select from jsonb_array_elements_text(
          case when jsonb_typeof(u.raw_app_meta_data->'roles') = 'array'
          then u.raw_app_meta_data->'roles' else '[]'::jsonb end
        ) as roles(value) where lower(roles.value) = 'admin'
      )
    );
  return jsonb_build_object('subscriptions', subscriptions, 'whatsapp',
    case when order_row.whatsapp_confirmation_state = 'sending' and order_row.whatsapp_confirmation_language is not null then
      jsonb_build_object('phone', order_row.phone, 'language', order_row.whatsapp_confirmation_language,
        'amount', order_row.total + coalesce(order_row.bosta_checkout_fee, 0))
    end);
end;
$$;

create or replace function public.rooh_expire_order_push(p_secret text, p_endpoint text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform rou7_notify.require_server(p_secret);
  delete from rou7_notify.devices where endpoint = p_endpoint;
end;
$$;

create or replace function public.rooh_finish_order_whatsapp(p_secret text, p_order text, p_state text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  perform rou7_notify.require_server(p_secret);
  if p_state is null or p_state not in ('accepted', 'failed', 'needs_review') then raise exception 'INVALID_STATE'; end if;
  update public.orders set whatsapp_confirmation_state = p_state
    where order_number = p_order and whatsapp_confirmation_state = 'sending';
  return found;
end;
$$;

revoke all on all functions in schema rou7_notify from public, anon, authenticated;
revoke all on function public.rooh_save_order_push(text,jsonb,text), public.rooh_remove_order_push(text),
  public.rooh_claim_order_notifications(text,text), public.rooh_expire_order_push(text,text),
  public.rooh_finish_order_whatsapp(text,text,text) from public, anon, authenticated;
grant execute on function public.rooh_save_order_push(text,jsonb,text), public.rooh_remove_order_push(text) to authenticated;
grant execute on function public.rooh_claim_order_notifications(text,text), public.rooh_expire_order_push(text,text),
  public.rooh_finish_order_whatsapp(text,text,text) to anon;

drop trigger if exists rou7_order_notification on public.orders;
create trigger rou7_order_notification after insert on public.orders
  for each row execute function rou7_notify.enqueue_order();

commit;
