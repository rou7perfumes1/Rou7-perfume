# Shopify-Style Admin Alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver real-time Shopify-style admin notifications via both Web Push and an optional private Telegram bot for new orders, confirmed customer signups, linked past orders, Bosta review/rejection alerts, and one-click admin alert testing.

**Architecture:** Postgres triggers and RPCs record and HMAC-sign immutable events in `rou7_notify`, posting non-blocking HTTP requests via `pg_net` to `/api/order-notifications`. The Vercel Node endpoint verifies HMAC signatures (or `is_rooh_admin` JWT on interactive admin actions), claims events idempotently via `SECURITY DEFINER` RPCs, fans out Web Push notifications to registered admin devices, and dispatches HTML-escaped Telegram cards over HTTPS without blocking customer flows when secrets are absent or upstreams fail.

**Tech Stack:** Supabase Postgres (PL/pgSQL triggers, `pg_net`, `pgcrypto`, `vault`), Vercel Serverless Node.js ESM (`web-push`, native `fetch`), Vanilla JS/HTML (`admin.html`, `admin.js`, `order-notification-sw.js`), `node --test`.

**Spec:** [2026-12-06-shopify-admin-alerts-design.md](file:///c:/Users/Admin/Documents/Codex/Rou7-perfume/docs/superpowers/specs/2026-12-06-shopify-admin-alerts-design.md)

## Global Constraints

- Cost must remain `$0 / month` using native Web Push VAPID keys and Telegram Bot HTTP API (`https://api.telegram.org/bot<TOKEN>/sendMessage`) via native `fetch` (zero new npm packages).
- No newsletter alerts, and customer signup alerts fire ONLY when `email_confirmed_at` transitions from `NULL` to non-null (or on confirmed `INSERT`), never for admin users or anonymous accounts.
- Database triggers and `claim_customer_order` MUST catch exceptions around `net.http_post` enqueueing so notification errors never abort customer registration, order placement, or order claiming.
- All secrets (`ORDER_NOTIFICATION_SECRET`, `ORDER_PUSH_PRIVATE_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`) remain strictly server-side and must never be returned to browsers or logged in responses.
- Preserve existing `rooh_claim_order_notifications` return keys (`subscriptions`, `whatsapp`) and existing `'order-created'` HMAC signature (`HMAC-SHA256(secret, orderNumber)`) for full backward compatibility.

## Review Focus

- **Untrusted customer/order input HTML injection in Telegram:** Customer names, street addresses, custom fragrance titles, or emails containing `<`, `>`, `&`, `"`, or script-like tags must be strictly HTML-escaped by `escapeTelegramHtml` before setting `parse_mode: 'HTML'`, without breaking message delivery or exceeding Telegram's 4096-character limit (clamp cleanly at <= 3500 chars).
- **Telegram misconfiguration or upstream outage isolation:** Missing/malformed `TELEGRAM_BOT_TOKEN` or `TELEGRAM_CHAT_ID`, Telegram 400/401/429 responses, or network timeouts must never cause `'order-created'` or `'admin-event'` to fail Web Push or WhatsApp delivery, and `test-alert` must return explicit `{ ok: true, push: ..., telegram: 'not_configured' | 'failed' | 'sent' }` without leaking tokens.
- **Duplicate/replayed webhook delivery and missing Vault secrets:** Replaying `'order-created'` or `'admin-event'` HTTP requests with a valid HMAC signature must deliver notifications at most once (`claimed_at` / `notification_claimed_at` guard returning `null` on second claim -> `200 { ok: true }` no-op); unset Vault secret must safely exit triggers without aborting `auth.users` or `public.orders` inserts.
- **Admin vs non-admin/AAL1 isolation on interactive endpoints:** Non-admin or unauthenticated callers hitting `action: 'test-alert'` or `action: 'settings'` must be rejected (`401`/`403`) before touching `rooh_get_my_order_push_targets` or Telegram, and `test-alert` must only query the caller's own `user_id = auth.uid()` admin devices.
- **No-PushManager browser behavior in `admin.js`:** On browsers without Push API / ServiceWorker (e.g., iOS Safari normal tab or restricted browser), `initOrderPush()` must still fetch `action: 'settings'` cleanly so `#testOrderAlertsBtn` stays enabled when `telegramConfigured === true`, and `lockAdminDashboard()` must reset/disable `#testOrderAlertsBtn` on sign-out.

---

### Task 1: Database Schema, Enriched Order Claim RPC, Admin Event Queue & Triggers

**Files:**
- Create: `supabase/shopify-admin-alerts.sql`
- Live Migration: Supabase project `qnqawxaktgbxewhwiikr` (`apply_migration` / `execute_sql` rollback test & advisor verification)

**Interfaces:**
- Consumes: `rou7_notify.secret()`, `rou7_notify.require_server(text)`, `rou7_notify.devices`, `public.is_rooh_admin()`, `public.claim_customer_order(text, text)`
- Produces:
  - Table `rou7_notify.admin_alert_events`
  - Private function `rou7_notify.enqueue_admin_event(p_event_type text, p_subject_id text, p_payload jsonb) returns void`
  - Trigger functions `rou7_notify.on_auth_user_confirmed()` (`auth.users`) and `rou7_notify.on_order_bosta_review()` (`public.orders`)
  - Updated RPC `public.rooh_claim_order_notifications(p_secret text, p_order text) returns jsonb` (adds `order` summary object alongside `subscriptions` and `whatsapp`)
  - New RPC `public.rooh_claim_admin_alert_event(p_secret text, p_event_id uuid) returns jsonb` (`{ event_id, event_type, subject_id, payload, subscriptions } | null`, granted to `anon`)
  - New RPC `public.rooh_get_my_order_push_targets() returns jsonb` (`[{ endpoint, keys, language }]`, requires `is_rooh_admin()`, granted to `authenticated`)
  - Updated `public.claim_customer_order(p_order_number text, p_phone text)` enqueueing `'order-claimed'` when `linked = true`

- [ ] **Step 1: Inspect live definitions of `public.claim_customer_order`, `public.rooh_claim_order_notifications`, and `rou7_notify.on_auth_user_confirmed` dependencies**

Verify exact SQL signatures in live DB (`qnqawxaktgbxewhwiikr`) using `execute_sql` so `supabase/shopify-admin-alerts.sql` preserves all existing validation/locking logic verbatim.

- [ ] **Step 2: Author idempotent migration `supabase/shopify-admin-alerts.sql`**

Create `supabase/shopify-admin-alerts.sql` inside an explicit transaction (`begin; set local lock_timeout = '5s'; set local statement_timeout = '20s';`) containing:
1. `rou7_notify.admin_alert_events` table with RLS enabled and zero public/anon/authenticated policies.
2. `rou7_notify.is_admin_user_row(p_raw_app_meta_data jsonb)` helper so admin exclusion is consistent across triggers.
3. `rou7_notify.enqueue_admin_event(p_event_type text, p_subject_id text, p_payload jsonb)` (`security definer`, `set search_path = ''`): validates `p_event_type`, returns early if `rou7_notify.secret()` is null, inserts event row + prunes rows older than 7 days, signs `${p_event_type}:${v_event_id}:${p_subject_id}`, performs `net.http_post` to `https://rou7-perfumes.vercel.app/api/order-notifications` with `{ action: 'admin-event', eventId, eventType, subjectId, signature }`, guarded with `exception when others then raise warning ...`.
4. `public.rooh_claim_order_notifications(p_secret text, p_order text)`: preserves existing claim + WhatsApp transition + `subscriptions` + `whatsapp`, and adds `'order'` key built from `order_row` (`order_number`, `customer_name`, `phone`, `address`, `total`, `shipping_fee`, `is_registered_customer`, bounded first 25 `items`, `created_at`).
5. `public.rooh_claim_admin_alert_event(p_secret text, p_event_id uuid)`: calls `rou7_notify.require_server(p_secret)`, atomically claims row (`where id = p_event_id and claimed_at is null and created_at > now() - interval '1 day'`), joins active non-banned admin subscriptions in `rou7_notify.devices`, and returns `{ event_id, event_type, subject_id, payload, subscriptions }`.
6. `public.rooh_get_my_order_push_targets()`: verifies `auth.uid() is not null and public.is_rooh_admin()`, returns `rou7_notify.devices` rows for `user_id = auth.uid()`.
7. `rou7_notify.on_auth_user_confirmed()` + trigger `rou7_admin_customer_signup_alert` on `auth.users` (`after insert or update of email_confirmed_at`): enqueues `'customer-signup'` strictly when `email_confirmed_at` becomes non-null on confirmed non-admin non-anonymous user.
8. `rou7_notify.on_order_bosta_review()` + trigger `rou7_admin_bosta_review_alert` on `public.orders` (`after update of bosta_state`): enqueues `'bosta-needs-review'` when `new.bosta_state = 'needs_review'` (changed) or (`old.bosta_state = 'creating' and new.bosta_state is null and new.bosta_checkout_fee is not null`) with explicit `reason` (`'needs_review'` vs `'rejected'`).
9. Updated `public.claim_customer_order(p_order_number text, p_phone text)`: preserves full existing guest-order claim validation, rate-limit, locking, and welcome inbox insert, adding non-blocking `perform rou7_notify.enqueue_admin_event('order-claimed', ...)` right before returning `{ linked: true, order_number }`.
10. Strict `revoke all` / `grant execute` privileges matching `order-notifications.sql` and `customer-accounts-messaging.sql`.

- [ ] **Step 3: Dry-run migration inside rollback SQL transaction + apply live via `apply_migration` (`shopify_admin_alerts`)**

Run rollback test against live `qnqawxaktgbxewhwiikr` testing:
- Unauthorized calls to `rooh_claim_admin_alert_event` / `rooh_get_my_order_push_targets` fail cleanly (`NOTIFICATION_ACCESS_REQUIRED` / `ADMIN_REQUIRED`).
- Unconfirmed user insert in `auth.users` creates 0 rows in `rou7_notify.admin_alert_events`; confirming `email_confirmed_at` inserts 1 `'customer-signup'` row; inserting an admin user creates 0 rows; duplicate update creates 0 rows.
- `orders` `bosta_state` `'creating' -> 'needs_review'` and `'creating' -> NULL` (with `bosta_checkout_fee = 100`) each insert 1 `'bosta-needs-review'` row with expected `reason`; `'creating' -> NULL` with `bosta_checkout_fee IS NULL` inserts 0 rows.
- Parity check on `rooh_claim_order_notifications` & `claim_customer_order`.
Apply live migration and run Supabase `get_advisors` (security/performance).

- [ ] **Step 4: Commit SQL migration and spec**

```powershell
git add docs/superpowers/specs/2026-12-06-shopify-admin-alerts-design.md docs/superpowers/plans/2026-12-06-shopify-admin-alerts.md supabase/shopify-admin-alerts.sql
git commit -m "feat(db): add Shopify-style admin alert triggers, queue table, and RPCs"
```

---

### Task 2: Notification Config, Telegram Delivery, `admin-event`, and `test-alert` API

**Files:**
- Modify: `server/notification-config.mjs`
- Modify: `api/order-notifications.mjs`
- Test: `tests/order-notifications.test.mjs`

**Interfaces:**
- Consumes: RPCs from Task 1 (`rooh_claim_order_notifications`, `rooh_claim_admin_alert_event`, `rooh_get_my_order_push_targets`, `rooh_expire_order_push`)
- Produces:
  - `telegramConfig(env)` in `server/notification-config.mjs` returning `{ token, chatId } | null`
  - Enriched `order-created` Web Push + optional Telegram HTML receipt
  - `admin-event` POST handler (`customer-signup`, `order-claimed`, `bosta-needs-review`)
  - Updated `settings` response `{ publicKey: string|null, telegramConfigured: boolean }`
  - New `test-alert` POST handler returning `{ ok: true, push: { sent, failed }, telegram: 'sent' | 'not_configured' | 'failed' }`

- [ ] **Step 1: Write failing tests in `tests/order-notifications.test.mjs`**

Add tests covering every Review Focus case and design requirement:
1. `'enriched order-created sends Shopify-style push payload with /admin.html#orders url and HTML-escaped Telegram message'` (checks exact amount/items formatting, `escapeTelegramHtml` against `<script>`, truncation under 3500 chars, and preserves passing test when `job.order` is absent).
2. `'telegram misconfiguration or API outage isolates Web Push and WhatsApp without failing'` (malformed tokens rejected by `telegramConfig`, 500/timeout on Telegram still yields `200 { ok: true }` with Web Push delivered).
3. `'admin-event verifies HMAC signature, handles customer-signup/order-claimed/bosta-needs-review, purges 410 endpoints, and skips duplicates'` (tests `403` on wrong HMAC / missing signature / invalid `eventType`, idempotent `200` when `rooh_claim_admin_alert_event` returns `null`, exact Web Push & Telegram routing/tags/URLs).
4. `'admin settings reports telegramConfigured boolean and test-alert requires admin AAL2 without exposing bot token'` (`401`/`403` checks, `settings` boolean without leaking token/chatId, `test-alert` calling `rooh_get_my_order_push_targets`, handling `not_configured` vs `'sent'` vs `'failed'`, purging 410 endpoint via `rooh_expire_order_push`).

- [ ] **Step 2: Run `node --test tests\order-notifications.test.mjs` to verify new tests fail**

Expected: FAIL because `telegramConfig`, `admin-event`, `test-alert`, and enriched payloads are not implemented yet.

- [ ] **Step 3: Implement `telegramConfig` in `server/notification-config.mjs` and handlers in `api/order-notifications.mjs`**

Implement strictly without duplicating delivery code:
- Shared `fanOutAdminPush(subscriptions, buildPayload)` helper for `order-created`, `admin-event`, and `test-alert` (automatically purging `404`/`410` via `rooh_expire_order_push(secret, endpoint)` safely in `try/catch`).
- `escapeTelegramHtml(value)` + `formatOrderReceiptHtml(order)` + `formatAdminEventTelegramHtml(eventType, payload, lang)` + `sendTelegramAlert(telegram, html)`.
- `handleAdminEvent(res, input)` validating UUID `eventId`, allowlisted `eventType`, non-empty `subjectId` (<=128 chars), and timing-safe HMAC-SHA256 over `${eventType}:${eventId}:${subjectId}`.
- `handleAdminTestAlert(res, authorization, input)` verifying `is_rooh_admin`, querying `rooh_get_my_order_push_targets` (`authorization`), fanning out push + optional Telegram test card, never throwing/leaking secrets on Telegram or push errors.

- [ ] **Step 4: Run `node --test tests\order-notifications.test.mjs` and full suite `node --test tests\*.test.*`**

Expected: PASS (0 failed, 0 skipped).

- [ ] **Step 5: Commit Task 2**

```powershell
git add server/notification-config.mjs api/order-notifications.mjs tests/order-notifications.test.mjs
git commit -m "feat(api): add Telegram bot alerts, enriched order push, admin-event, and test-alert"
```

---

### Task 3: Admin Dashboard Test Button, Status Copy & Documentation

**Files:**
- Modify: `admin.html` (`#orders` toolbar around `#orderPushBtn`)
- Modify: `admin.js` (`orderPushMessages`, `renderOrderPush`, `initOrderPush`, `#testOrderAlertsBtn` click handler, `lockAdminDashboard`)
- Modify: `README.md`
- Test: `tests/order-notifications.test.mjs` (or `tests/customer-messaging.test.mjs`)

**Interfaces:**
- Consumes: `/api/order-notifications` actions `settings` (`{ publicKey, telegramConfigured }`) and `test-alert` (`{ ok, push, telegram }`)
- Produces: `#testOrderAlertsBtn` in `admin.html`, bilingual status feedback in `#orderPushFeedback` (preserving XSS safety via `.textContent` only), clean documentation in `README.md`.

- [ ] **Step 1: Write failing test verifying `admin.html`, `admin.js`, and `order-notification-sw.js` integration**

Add assertions covering:
- `admin.html` defines `#testOrderAlertsBtn` next to `#orderPushBtn`.
- `admin.js` parses `settings.telegramConfigured`, keeps `#testOrderAlertsBtn` enabled when `telegramConfigured === true` even if browser lacks `PushManager`, dispatches `action: 'test-alert'` with admin headers, formats push + telegram feedback via `.textContent` (never `innerHTML`), and disables/resets `#testOrderAlertsBtn` inside `lockAdminDashboard()`.
- `order-notification-sw.js` `SAFE_NOTIFICATION_URL` accepts `/admin.html#orders` and `/admin.html#customer-messages-panel`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests\order-notifications.test.mjs`  
Expected: FAIL because `#testOrderAlertsBtn` and `telegramConfigured` handling do not exist yet.

- [ ] **Step 3: Update `admin.html`, `admin.js`, and `README.md`**

- In `admin.html` (next to `#orderPushBtn`): add `<button class="button button-outline" id="testOrderAlertsBtn" type="button" disabled>تجربة الإشعارات</button>`.
- In `admin.js`:
  - Track `orderPushCapabilities = { push: false, telegram: false }` and `orderAlertsTesting = false`.
  - In `initOrderPush()`: fetch `requestOrderPush('settings')` first regardless of `PushManager` availability so `telegramConfigured` enables `#testOrderAlertsBtn` even when Web Push isn't supported in that tab.
  - Add `#testOrderAlertsBtn` click handler calling `requestOrderPush('test-alert', { language: adminLang })` and displaying clear Arabic/English feedback (`#orderPushFeedback`).
  - Disable and reset `#testOrderAlertsBtn` in `lockAdminDashboard()`.
- In `README.md`: document `supabase/shopify-admin-alerts.sql` and Telegram env vars (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`) cleanly in Arabic.

- [ ] **Step 4: Run complete test suite `node --test tests\*.test.*`**

Expected: PASS across 100% of test files (0 failed, 0 skipped).

- [ ] **Step 5: Commit Task 3 and verify clean working tree**

```powershell
git add admin.html admin.js README.md tests/order-notifications.test.mjs
git commit -m "feat(admin): add test-alert button and Telegram status feedback"
```
