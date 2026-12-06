# Shopify-Style Real-Time Admin Notifications Design (`Web Push` + `Telegram Bot`)

**Date:** 2026-12-06  
**Project:** Rou7 Perfumes (`https://rou7-perfumes.vercel.app`, Supabase `qnqawxaktgbxewhwiikr`)  
**Cost Tier:** $0 / month (native VAPID Web Push + Telegram Bot HTTP API via existing Vercel serverless route and Supabase Postgres `pg_net`)

---

## 1. Intent & Goals

Give the store owner instant, Shopify-style visibility into key store events on both phone and desktop without keeping `admin.html` open:

1. **New orders** (`orders` insert — both guest checkout and signed-in customer checkout), displaying order number, customer name, item count/summary, total EGP, and full delivery details in Telegram.
2. **Confirmed customer account registrations** (`auth.users` insert or email confirmation transition where `email_confirmed_at` becomes non-null, non-admin, non-anonymous), showing customer email and auth method (`Google` or `Email`).
3. **Past guest order linked to a customer account** (`claim_customer_order` returning `linked: true`), showing order number and customer email.
4. **Automatic Bosta shipment requiring follow-up** (`orders.bosta_state` transitioning into `'needs_review'`, or reverting from `'creating'` to `NULL` on an automatic checkout order with `bosta_checkout_fee IS NOT NULL`), so uncertain or rejected automatic shipments never get missed.
5. **Admin Test Alert action** in `admin.html` so the owner can verify Web Push and Telegram delivery in one click without placing a test order.

### Non-Goals & Anti-Goals

- **No newsletter alerts** (the store does not use a newsletter).
- **No unconfirmed signup noise** (do not alert until `email_confirmed_at` is present, preventing fake/mistyped email spam).
- **Never block core transactions** (signup, checkout, or order claiming must always succeed even if `pg_net`, Vault, Web Push, or Telegram fails).
- **Never expose secrets or PII over client responses** (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ORDER_NOTIFICATION_SECRET`, and `ORDER_PUSH_PRIVATE_KEY` stay strictly server-side).

---

## 2. Approaches Considered

1. **Enhanced Web Push only ($0/mo):**
   - Upgrades `/api/order-notifications` copy and adds triggers for signups/claims/Bosta review.
   - *Trade-off:* Free and clickable, but iOS Safari Web Push requires opening `admin.html` as an installed Home Screen PWA, and notifications disappear once dismissed.
2. **Enhanced Web Push + Private Telegram Bot ($0/mo) — Selected:**
   - Delivers instant lock-screen Web Push alerts (`order-notification-sw.js` opening `/admin.html#orders` or `/admin.html#customer-messages-panel`) **and** sends full Shopify-style order receipts & event cards to a private Telegram bot chat.
   - *Trade-off:* Requires a 1-minute `@BotFather` token + chat ID setup once, and works reliably on iOS/Android/Desktop even when browsers are closed, keeping a searchable chronological feed.
3. **Email alerts via Gmail SMTP / paid email API:**
   - *Trade-off:* Slower notification cadence, clutters inbox, and Supabase custom SMTP is scoped to auth flows rather than arbitrary app webhooks.

---

## 3. Architecture & Data Flow

All database-originated admin alerts flow over the existing authenticated Postgres → Vercel pattern:

```text
Postgres Event (Trigger / RPC)
  ├─ 1. Save immutable event row (when using admin_alert_events)
  ├─ 2. Sign event using vault secret `rooh_order_notification_secret`
  └─ 3. Queue non-blocking `net.http_post` -> `https://rou7-perfumes.vercel.app/api/order-notifications`
         │
         ▼
Vercel Serverless (`/api/order-notifications`)
  ├─ Verify HMAC-SHA256 (`timingSafeEqual`) against `ORDER_NOTIFICATION_SECRET`
  ├─ Atomically claim event via Postgres SECURITY DEFINER RPC (`claimed_at IS NULL`)
  ├─ Fan out Web Push to registered admin devices (`rou7_notify.devices`, expire 404/410)
  ├─ Send HTML-escaped Telegram message (if `TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID` set)
  └─ Preserve existing WhatsApp confirmation flow on `order-created`
```

### 3.1 Database Changes (`supabase/shopify-admin-alerts.sql` + Live Migration)

1. **Upgrade `public.rooh_claim_order_notifications(p_secret text, p_order text)`:**
   - Keep existing `subscriptions` and `whatsapp` keys untouched for backward compatibility.
   - Add an `order` summary object built server-side from `public.orders`:
     - `order_number`, `customer_name`, `phone`, `address`, `total`, `shipping_fee` (`coalesce(bosta_checkout_fee, 0)`), `is_registered_customer` (`user_id is not null`), `created_at`, and bounded `items` array (`name`, `latin`, `selectedSize` / `selected_size`, `qty`, `price`, `is_custom_box`, `box_items` from first 25 items).

2. **New Internal Queue Table `rou7_notify.admin_alert_events`:**
   - Columns: `id uuid primary key default gen_random_uuid()`, `event_type text not null check (event_type in ('customer-signup', 'order-claimed', 'bosta-needs-review'))`, `subject_id text not null`, `payload jsonb not null default '{}'::jsonb`, `claimed_at timestamptz`, `created_at timestamptz not null default now()`.
   - RLS enabled with **zero** public/anon/authenticated policies (`revoke all` on schema `rou7_notify` preserved).

3. **Helper & Claim RPCs:**
   - `rou7_notify.enqueue_admin_event(p_event_type text, p_subject_id text, p_payload jsonb)` (`security definer`, private in `rou7_notify`):
     - Inserts row into `rou7_notify.admin_alert_events`, prunes events older than `7 days`, computes HMAC-SHA256 over `p_event_type || ':' || v_event_id::text || ':' || p_subject_id`, and dispatches `net.http_post` to `https://rou7-perfumes.vercel.app/api/order-notifications` with `{ action: 'admin-event', eventId: v_event_id, eventType: p_event_type, subjectId: p_subject_id, signature }`.
     - Wrapped in `exception when others then raise warning ...` so calling triggers/RPCs never abort customer actions.
   - `public.rooh_claim_admin_alert_event(p_secret text, p_event_id uuid)` (restricted `anon` execute like `rooh_claim_order_notifications`, protected by `rou7_notify.require_server(p_secret)`):
     - Atomically updates `rou7_notify.admin_alert_events` (`where id = p_event_id and claimed_at is null and created_at > now() - interval '1 day'`), returns JSON `{ event_id, event_type, subject_id, payload, subscriptions }` where `subscriptions` matches active admin devices in `rou7_notify.devices` (excluding banned users). Returns `null` if missing or already claimed.

4. **Triggers & RPC Hook:**
   - **`rou7_notify.on_auth_user_confirmed()` + Trigger `rou7_admin_customer_signup_alert` on `auth.users` (`after insert or update of email_confirmed_at`):**
     - Fires only when `new.deleted_at is null`, `coalesce(new.is_anonymous, false) = false`, `new.email_confirmed_at is not null`, `(tg_op = 'INSERT' or old.email_confirmed_at is null)`, and user is not admin (`raw_app_meta_data` `role`/`roles`).
     - Provider derived from `coalesce(nullif(new.raw_app_meta_data->>'provider', ''), case when (new.raw_app_meta_data->'providers') ? 'google' then 'google' else 'email' end)`.
     - Enqueues `'customer-signup'` with `{ email: new.email, provider, confirmed_at: new.email_confirmed_at }`.
   - **`rou7_notify.on_order_bosta_review()` + Trigger `rou7_admin_bosta_review_alert` on `public.orders` (`after update of bosta_state`):**
     - Fires when either:
       1. `new.bosta_state = 'needs_review'` and `old.bosta_state is distinct from 'needs_review'` (`reason: 'needs_review'`), **or**
       2. `old.bosta_state = 'creating'` and `new.bosta_state is null` and `new.bosta_checkout_fee is not null` (`reason: 'rejected'`, catching automatic-checkout rejections where the customer received a saved order without a tracking number; manual admin retries do not have `bosta_checkout_fee` unless the order used auto-checkout).
     - Enqueues `'bosta-needs-review'` with `{ order_number, customer_name, phone, total, shipping_fee, reason }`.
   - **New Admin Test Target RPC `public.rooh_get_my_order_push_targets()` (`security definer`, `grant execute ... to authenticated`):**
     - Checks `public.is_rooh_admin()` (throws `'ADMIN_REQUIRED'` otherwise) and returns `jsonb` array of `{ endpoint, keys, language }` rows from `rou7_notify.devices` belonging strictly to `user_id = auth.uid()` (so testing alerts verifies the active admin's own devices without pinging other staff devices).
   - **Update `public.claim_customer_order(p_order_number text, p_phone text)`:**
     - Preserves all rate limiting, phone normalization, locking, order update, and customer welcome message behavior.
     - Right before returning `{ linked: true, order_number }`, fetches `u.email` from `auth.users` and calls `rou7_notify.enqueue_admin_event('order-claimed', v_order.order_number, jsonb_build_object('order_number', v_order.order_number, 'email', v_email, 'customer_name', v_order.customer_name, 'total', v_order.total + coalesce(v_order.bosta_checkout_fee, 0)))`.

---

## 4. Backend Notification Handler (`server/notification-config.mjs`, `api/order-notifications.mjs`)

1. **`telegramConfig(env)` in `server/notification-config.mjs`:**
   - Requires valid `notificationSecret(env)`.
   - Validates `TELEGRAM_BOT_TOKEN` matches `/^\d{6,16}:[A-Za-z0-9_-]{20,64}$/` and `TELEGRAM_CHAT_ID` matches `/^-?\d{5,20}$/`. Returns `{ token, chatId }` or `null`.
2. **`order-created` Upgrade:**
   - Uses `job.order` (when returned by `rooh_claim_order_notifications`, gracefully falling back to existing simple wording when absent so existing test fixtures remain compatible).
   - Sends enriched Web Push (`url: '/admin.html#orders'`, `tag: orderNumber`, showing total EGP + customer name + item count).
   - Sends Shopify-style Telegram HTML message via `sendTelegramMessage` (`parse_mode: 'HTML'`, `disable_web_page_preview: true`, escaped with `escapeTelegramHtml`, capped cleanly at 3500 chars).
3. **New `admin-event` Action:**
   - Validates `eventId` (UUID), `eventType` (`customer-signup` | `order-claimed` | `bosta-needs-review`), `subjectId` (non-empty <= 128 chars), and 64-hex `signature` via `timingSafeEqual` over `${eventType}:${eventId}:${subjectId}`.
   - Calls `rooh_claim_admin_alert_event` once (`null` => return `200 { ok: true }` idempotently).
   - Fans out Web Push + Telegram in parallel via `Promise.allSettled`, expiring 404/410 admin subscriptions cleanly.
4. **Admin Actions Updates (`is_rooh_admin` required):**
   - `action: 'settings'` returns `{ publicKey: push?.publicKey || null, telegramConfigured: Boolean(telegram) }`.
   - New `action: 'test-alert'` queries the calling admin's own registered Web Push endpoints via `public.rooh_get_my_order_push_targets()` (authenticated with their AAL2 admin JWT, expiring 404/410 endpoints via `rooh_expire_order_push`) **and** sends a Telegram test message if configured, returning `{ ok: true, push: { sent, failed }, telegram: 'sent' | 'not_configured' | 'failed' }` with zero token/chatId exposure.

---

## 5. Admin Dashboard & Service Worker (`admin.html`, `admin.js`, `order-notification-sw.js`)

1. **`admin.html` & `admin.js`:**
   - Keep `#orderPushBtn` (`تفعيل إشعارات الطلبات` / `Enable order alerts`).
   - Add `#testOrderAlertsBtn` (`تجربة الإشعارات` / `Test alerts`) next to `#orderPushBtn`, plus concise status indicator in `#orderPushFeedback` showing Web Push + Telegram connection state (`telegramConfigured` from `settings` action, e.g. advising if Telegram bot keys are not configured on Vercel yet).
   - Ensure `renderOrderPush()` and `admin.js` bilingual toggle cleanly translate `#testOrderAlertsBtn` and status copy without using `innerHTML` on dynamic strings.
2. **`order-notification-sw.js`:**
   - Already supports `data.url` matching `/admin.html#orders` and `/admin.html#customer-messages-panel` and opens/focuses existing admin window cleanly. Verify in tests that all new admin push URLs pass `SAFE_NOTIFICATION_URL`.

---

## 6. Verification & Rollout Plan (Post-Approval)

1. TDD unit/integration tests covering:
   - Enriched `order-created` Web Push + Telegram HTML escaping + fallback when `job.order` missing or Telegram unset.
   - HMAC validation & replay protection on `admin-event` (`customer-signup`, `order-claimed`, `bosta-needs-review`).
   - `test-alert` requires `is_rooh_admin`, respects Telegram unset vs mocked Telegram failure vs Push 410 expiry.
   - `admin.html` & `admin.js` wiring for `#testOrderAlertsBtn` and `telegramConfigured` notice.
2. Live Supabase migration + pre/post parity check on `claim_customer_order` & `orders` triggers + `get_advisors`.
3. Push to `codex/rou7-release-preview` -> verify Vercel auto-deployment -> guide user step-by-step through `@BotFather` + `TELEGRAM_CHAT_ID` setup and configure Vercel Production env vars (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`) -> redeploy & test live via `#testOrderAlertsBtn`!
