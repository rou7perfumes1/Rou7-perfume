# Customer Accounts & Free Messaging Design — Rou7 Perfumes

**Date:** 2026-12-06  
**Repository:** `https://github.com/rou7perfumes1/Rou7-perfume` (`codex/rou7-release-preview`)  
**Live Deployment:** `https://rou7-perfumes.vercel.app` (Vercel project `rou7-perfumes`)  
**Supabase Project:** `qnqawxaktgbxewhwiikr` (`eu-west-1`)

---

## 1. Goals & Constraints

Enable Rou7 Perfumes shoppers to create/use customer accounts, view their orders cleanly, and receive order updates plus direct/broadcast store messages at **zero recurring cost ($0/month)** without purchasing a custom domain or paid email service.

### Hard Constraints Verified Against Live Environment
1. **No custom domain DNS today:** The storefront runs on `rou7-perfumes.vercel.app`, where custom DNS (`SPF`, `DKIM`, `DMARC`) cannot be configured. Free email APIs such as Resend, Brevo, and Mailjet require custom-domain DNS verification for production sending, and Supabase's built-in email service is limited to 2 emails/hour for project organization members only.
2. **Existing live Supabase state (`qnqawxaktgbxewhwiikr`):**
   - Active tables: `public.products`, `public.orders`, `public.newsletter`, `rou7_shipping.checkout_requests`, `rou7_shipping.config`, `rou7_shipping.quote_limits`.
   - Active RPCs include `public.is_rooh_admin()`, `public.create_public_order(text, text, text, jsonb)`, `public.rooh_begin_bosta_checkout(text, uuid, text, jsonb)`, `public.rooh_finish_bosta_checkout(...)`, and `public.track_public_order(text, text)`.
   - Not yet deployed to live DB (present only in `supabase/order-notifications.sql`): `rou7_notify` schema (`devices`, `secret()`, `require_server(p_secret)` using Supabase Vault `rooh_order_notification_secret` in `vault.decrypted_secrets`, and `enqueue_order()` webhook trigger) and `pg_net` extension (`0.20.4` available). Note: `supabase_vault@0.3.2` is already installed on `qnqawxaktgbxewhwiikr`.
3. **Existing live Vercel env (`rou7-perfumes`):**
   - Only `BOSTA_API_KEY` is currently configured.
   - `CUSTOMER_ACCOUNTS_ENABLED`, `ORDER_NOTIFICATION_SECRET`, `ORDER_PUSH_PUBLIC_KEY`, and `ORDER_PUSH_PRIVATE_KEY` are unset.
   - `SUPABASE_SERVICE_ROLE_KEY` is intentionally **not** stored on Vercel; server endpoints authenticate either with caller JWTs or shared HMAC/secret RPCs.

---

## 2. Authentication Approaches Evaluated

| Option | Cost | Custom Domain Needed? | Deliverability & UX | Role in Design |
| --- | --- | --- | --- | --- |
| **Google OAuth (`signInWithOAuth` PKCE)** | Free | No | Instant verified sign-in, 1 tap on mobile/desktop, zero email quota or spam risk | **Primary recommended login/signup** |
| **Gmail App Password Custom SMTP (`smtp.gmail.com`)** | Free | No | Standard email/password signup & password reset; subject to Gmail daily cap (~500/day) and higher spam filtering risk without custom domain DMARC | **Optional secondary auth method** (togglable) |
| Resend / Brevo / Mailjet Free Tier | Free | Yes (`SPF`/`DKIM`) | Blocked without buying a custom domain | Deferred until custom domain is acquired |
| Supabase Built-in Emailer | Free | No | Capped at 2/hr for org members only; unusable for customers | Never used for customer signup |

### Decision
Activate customer accounts (`CUSTOMER_ACCOUNTS_ENABLED=true`) supporting **Google OAuth as first-class 1-tap login/registration**, alongside **Email/Password signup & recovery** gated cleanly when Gmail Custom SMTP is configured (`CUSTOMER_EMAIL_AUTH_ENABLED`, configurable via `/api/customer-accounts`).

---

## 3. System Architecture Overview

```text
[Browser: account.html / index.html / product.html]
   │
   ├── Auth (rou7-customer-session-v1, PKCE, non-admin enforced)
   │     ├── Google OAuth  ──▶ Supabase Auth (/auth/v1/callback) ──▶ /account.html?code=...
   │     └── Email/Pass    ──▶ Supabase Auth (via Gmail SMTP when configured)
   │
   ├── Storefront Checkout (app.js + customer-session.js)
   │     ├── Verified customer JWT attached optionally to /api/bosta checkout-place
   │     │     └── or fallback create_public_order RPC (always preserves checkout flow)
   │     └── Guest orders remain claimable later via claim_customer_order(order_number, phone)
   │
   ├── Customer Inbox & Orders (/account.html#messages, #orders)
   │     ├── Orders read via get_customer_orders() RPC (safe column projection)
   │     ├── Inbox read via RLS-protected public.customer_messages + Supabase Realtime
   │     └── Read state updated via mark_customer_messages_read(uuid[])
   │
   └── Free Web Push (/api/order-notifications + /order-notification-sw.js)
         ├── Browser registers /order-notification-sw.js
         ├── Customer push endpoints saved in rou7_notify.customer_devices (isolated from admins)
         └── Admin order updates / direct messages / broadcasts fan out Web Push via VAPID
```

### Key Architectural Principles
1. **Strict Customer/Admin Isolation:** Customer sessions keep `storageKey: 'rou7-customer-session-v1'` in `localStorage` and reject `app_metadata.role === 'admin'` or `app_metadata.roles` containing `'admin'`. Admin sessions stay in `admin-auth.js` (`sessionStorage` + mandatory AAL2 MFA via `is_rooh_admin()`).
2. **Zero Service Role Key on Vercel:** Maintain the repository's existing security posture by routing privileged server push-target lookups and queue operations through `SECURITY DEFINER` Postgres RPCs authenticated by `ORDER_NOTIFICATION_SECRET` hash checks (in addition to caller JWT verification).
3. **Never Break Guest Checkout:** Checkout must never fail because of an expired customer session token. If a token cannot be refreshed cleanly before checkout submission, checkout proceeds as a guest and the customer can still link the order afterward via `claim_customer_order`.
4. **No Admin Leak to Customer Push Devices:** Customer push subscriptions live in a separate `rou7_notify.customer_devices` table, completely separate from `rou7_notify.devices` (which receives admin new-order alerts with customer phone/totals).

---

## 4. Detailed Component Design

### 4.1 Customer Authentication & Profile (`account.html`, `customer-account.js`, `api/customer-accounts.mjs`)

1. **`GET /api/customer-accounts` capability response:**
   - Extend payload while keeping existing `{ enabled: boolean }` shape intact:
     ```json
     {
       "enabled": true,
       "google": true,
       "emailPassword": true,
       "pushEnabled": true
     }
     ```
   - `enabled`: `process.env.CUSTOMER_ACCOUNTS_ENABLED === 'true'`
   - `google`: `process.env.CUSTOMER_GOOGLE_AUTH_ENABLED !== 'false'` (true when accounts are enabled and Google provider is configured)
   - `emailPassword`: `process.env.CUSTOMER_EMAIL_AUTH_ENABLED === 'true'` (prevents broken unverified signups before Gmail SMTP is entered in Supabase Auth)
   - `pushEnabled`: `Boolean(process.env.ORDER_PUSH_PUBLIC_KEY && process.env.ORDER_PUSH_PRIVATE_KEY && notificationSecret(process.env))`

2. **Google OAuth PKCE flow in `customer-account.js`:**
   - Add bilingual `"المتابعة عبر جوجل" / "Continue with Google"` button calling:
     `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: accountRedirectUrl() } })`
   - When returning with `?code=...` (and `mode !== 'recovery'`) or `?error=...` on `account.html`:
     - Clean query parameters immediately with `history.replaceState(..., '/account.html')`.
     - If `?error`, display localized safe error feedback without rendering raw query text as HTML.
     - If `?code`, exchange via `exchangeCodeForSession(code)`, verify non-admin + confirmed identity (`user.email_confirmed_at` or verified OAuth identity), and open the dashboard.
   - Add Supabase Auth Redirect URL allowlist entries:
     - `https://rou7-perfumes.vercel.app/account.html`
     - `https://rou7-perfumes.vercel.app/account.html?mode=recovery`

3. **Content Security Policy updates in `vercel.json` (`/account.html`):**
   - Update `connect-src` from `https://qnqawxaktgbxewhwiikr.supabase.co` to:
     `'self' https://qnqawxaktgbxewhwiikr.supabase.co wss://qnqawxaktgbxewhwiikr.supabase.co`
     so Supabase Realtime works on `/account.html`.
   - Keep `worker-src 'self'` (covered by `default-src 'self'`, explicitly allowlisted for `/order-notification-sw.js` clarity), `frame-ancestors 'none'`, `object-src 'none'`.

---

### 4.2 Database Schema, Triggers & RLS (`supabase/`)

All new objects live behind strict RLS (`TO authenticated`), explicit `SET search_path = ''`, and advisor verification via Supabase MCP `get_advisors`.

#### A. Customer Order Ownership (`public.orders`)
- Add nullable column & index:
  ```sql
  ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;
  CREATE INDEX IF NOT EXISTS orders_user_id_idx ON public.orders(user_id) WHERE user_id IS NOT NULL;
  ```
- **Preserve `public.orders` table RLS (`rou7_admin_orders` only):** Do **not** open broad `SELECT *` on `public.orders` to non-admin customers so internal admin columns (`notes`, `bosta_delivery_id`) and `__system_orders_meta__` remain inaccessible directly via PostgREST.
- **Keep 4-arg signature on `public.create_public_order(p_customer_name, p_phone, p_address, p_items)`:**
  - Read `v_uid := auth.uid()`. If `v_uid IS NOT NULL`, check caller is not an admin role (`lower(coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '')) <> 'admin'`, etc.); if non-admin customer, insert `user_id = v_uid`, else `NULL`.
  - Existing calls from `rooh_begin_bosta_checkout` or anonymous guests stay 100% compatible.
- **Update `public.rooh_begin_bosta_checkout(p_secret, p_request_id, p_source, p_order)`:**
  - Call `PERFORM set_config('rou7.skip_auto_status_msg', '1', true);` immediately before updating newly created `orders.status = 'confirmed', bosta_state = 'creating'` in the same transaction, preventing duplicate confirmation + status-change messages on checkout.
- **Verified Customer Order Read RPC: `public.get_customer_orders()` (`SECURITY DEFINER`, `SET search_path = ''`):**
  - Requires `v_uid := auth.uid(); IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;`.
  - Queries `public.orders o WHERE o.user_id = v_uid`, filters out IDs/order_numbers listed in `__system_orders_meta__ -> 'deleted'`, and returns ONLY customer-safe fields:
    `id, order_number, status, items, total, created_at, bosta_state, bosta_tracking_number, bosta_checkout_fee, customer_name, phone, address`.
- **Guest-to-Account Order Claiming: `public.claim_customer_order(p_order_number text, p_phone text)` (`SECURITY DEFINER`, `SET search_path = ''`):**
  - Requires confirmed non-admin `auth.uid()`.
  - Rate-limits attempts per `auth.uid()` in `rou7_notify.claim_attempts` (max 10 failed/total claims per 15 minutes).
  - Normalizes `p_order_number` (`^RO-[A-Z0-9]{4,16}$`) and full Egyptian mobile (`^01[0125][0-9]{8}$`, NOT last-4 digits, preventing brute-force enumeration).
  - Updates `public.orders` setting `user_id = auth.uid()` **only** when normalized `phone` matches AND `user_id IS NULL`.
  - Inserts an informational `order_update` row into `public.customer_messages` confirming the linked order.

#### B. Customer Inbox (`public.customer_messages`)
```sql
CREATE TABLE public.customer_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  order_number text,
  category text NOT NULL CHECK (category IN ('order_update', 'support', 'promo', 'announcement')),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_messages_user_created_idx ON public.customer_messages (user_id, created_at DESC);
CREATE INDEX customer_messages_user_unread_idx ON public.customer_messages (user_id, created_at DESC) WHERE is_read = false;
```
- **RLS Policies (`TO authenticated`, `ENABLE ROW LEVEL SECURITY`):**
  - `SELECT`: `USING ((select auth.uid()) = user_id OR public.is_rooh_admin())`
  - `INSERT`: `WITH CHECK (public.is_rooh_admin())`
  - `UPDATE`: `USING (public.is_rooh_admin()) WITH CHECK (public.is_rooh_admin())`
  - `DELETE`: `USING (public.is_rooh_admin())`
  - Non-admin customers mark messages read exclusively via **`public.mark_customer_messages_read(p_message_ids uuid[] DEFAULT NULL)`** (`SECURITY DEFINER`, updates `is_read = true, read_at = now()` ONLY where `user_id = auth.uid()` and `(p_message_ids IS NULL OR id = ANY(p_message_ids))`), preventing customers from modifying message titles, bodies, categories, or `user_id`.
- **Realtime:** Add `public.customer_messages` to publication `supabase_realtime` (`ALTER PUBLICATION supabase_realtime ADD TABLE public.customer_messages`). Supabase Realtime authorizes row-level `INSERT` delivery per authenticated JWT via the `SELECT` RLS policy.

#### C. Automated Order Status Message Triggers (`public.orders`)
- **`AFTER INSERT` trigger (`user_id IS NOT NULL`):** inserts a bilingual/clear Arabic-English welcome confirmation into `public.customer_messages` (`category = 'order_update'`, referencing `NEW.id` and `NEW.order_number`).
- **`AFTER UPDATE OF status, bosta_tracking_number` trigger (`user_id IS NOT NULL`):**
  - If `OLD.status IS DISTINCT FROM NEW.status` and `coalesce(current_setting('rou7.skip_auto_status_msg', true), '') <> '1'`: inserts a status update message (`confirmed`, `shipped`, `delivered`, `cancelled`, including `bosta_tracking_number` when available).
  - If `OLD.status IS NOT DISTINCT FROM NEW.status` AND `OLD.bosta_tracking_number IS DISTINCT FROM NEW.bosta_tracking_number` AND `nullif(btrim(NEW.bosta_tracking_number), '') IS NOT NULL`: inserts a tracking-number update message (`"تم إصدار بوليصة الشحن لطلبك..."`).

#### D. Admin Messaging RPCs
- **`public.rooh_admin_list_customers()` (`SECURITY DEFINER`, `SET search_path = ''`):**
  - Strictly enforces `IF NOT public.is_rooh_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;`.
  - Returns registered non-admin customers (`id, email, full_name` from `raw_user_meta_data ->> 'full_name'`, `created_at, last_sign_in_at, order_count, unread_count`) excluding admin `app_metadata` accounts.
- **`public.rooh_admin_send_customer_message(p_user_id uuid, p_broadcast boolean, p_order_id uuid, p_category text, p_title text, p_body text)` (`SECURITY DEFINER`, `SET search_path = ''`):**
  - Strictly enforces `IF NOT public.is_rooh_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;`.
  - Validates `p_category IN ('order_update', 'support', 'promo', 'announcement')`, trims & bounds `p_title` / `p_body`.
  - When `p_broadcast = true`: fans out one row per confirmed non-admin user in `auth.users`, returning inserted `user_id[]` count for push fan-out.
  - When `p_broadcast = false`: verifies `p_user_id` exists and is non-admin, resolves `order_number` if `p_order_id` belongs to `p_user_id` (or exists), inserts row cleanly.

#### E. Free Web Push Storage & Delivery (`rou7_notify`)
Since `rou7_notify` from `supabase/order-notifications.sql` has not yet been applied to `qnqawxaktgbxewhwiikr`:
1. Enable `pg_net` (`CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;`) and deploy `supabase/order-notifications.sql` for admin push/new-order webhooks (`rou7_notify.devices`, `rou7_notify.secret()`, `rou7_notify.require_server(p_secret)` backed by Supabase Vault secret `rooh_order_notification_secret` in `vault.decrypted_secrets`, and `enqueue_order()`). Reuse this existing Vault + `require_server(p_secret)` verification mechanism directly instead of introducing a separate `rou7_notify.config` table.
2. Add **`rou7_notify.customer_devices`**:
   ```sql
   CREATE TABLE rou7_notify.customer_devices (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
     endpoint text NOT NULL UNIQUE,
     keys jsonb NOT NULL,
     language text NOT NULL DEFAULT 'ar' CHECK (language IN ('ar', 'en')),
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now()
   );
   ```
   - `REVOKE ALL` from `public, anon, authenticated`.
   - **`endpoint UNIQUE` privacy invariant:** Because a browser push endpoint belongs to a browser profile, upserting on `endpoint` reassigns ownership to the current `auth.uid()` if another user signs in on the same device, and client sign-out (`customer-unsubscribe`) deletes the device binding so signed-out users never receive private push notifications.
3. Add customer push RPCs in `public` (`SECURITY DEFINER`, `SET search_path = ''`):
   - `rooh_save_customer_push(p_endpoint text, p_keys jsonb, p_language text)` -> requires verified non-admin `auth.uid()`.
   - `rooh_remove_customer_push(p_endpoint text)` -> requires `auth.uid()`, deletes only matching `(endpoint, user_id)`.
   - `rooh_get_customer_push_targets(p_secret text, p_user_id uuid, p_broadcast boolean)` -> verifies `p_secret` via `rou7_notify.require_server(p_secret)` (comparing against Supabase Vault secret `rooh_order_notification_secret`), returns `{ endpoint, keys, language }` rows.
   - `rooh_purge_stale_customer_push(p_secret text, p_endpoints text[])` -> verifies `p_secret` via `rou7_notify.require_server(p_secret)`, removes expired `404`/`410` push endpoints.

---

### 4.3 Serverless API Updates (`api/bosta.mjs` & `api/order-notifications.mjs` & `order-notification-sw.js`)

1. **`api/bosta.mjs` (`checkout-place`):**
   - Check optional `req.headers.authorization` Bearer JWT on `checkout-place`:
     - Verify via `${SUPABASE_URL}/auth/v1/user`.
     - If verified non-admin confirmed customer, call `rooh_begin_bosta_checkout` with that caller JWT (`database(verifiedCustomerAuth, 'rpc/rooh_begin_bosta_checkout', ...)`) so `create_public_order` automatically binds `orders.user_id = auth.uid()`.
     - If missing, expired, or invalid, log nothing sensitive and proceed as anonymous checkout (`SUPABASE_ANON`) so checkout conversion is never interrupted.
   - Pass same verified `verifiedCustomerAuth` only to `rooh_begin_bosta_checkout`; `rooh_bosta_quote_limit` and `rooh_finish_bosta_checkout` keep their secret-verified `SUPABASE_ANON` path.

2. **`api/order-notifications.mjs`:**
   - Preserve existing `GET /api/order-notifications` and POST actions (`order-created`, `settings`, `subscribe`, `unsubscribe`) with unchanged admin security guarantees.
   - Add customer actions:
     - `customer-settings`: verifies confirmed non-admin caller via `/auth/v1/user` -> returns `{ enabled, publicKey }`.
     - `customer-subscribe`: verifies non-admin caller via `/auth/v1/user`, validates HTTPS push endpoint & `p256dh`/`auth` keys, calls `rooh_save_customer_push` using caller JWT, optionally sends localized welcome test push (`testAccepted`).
     - `customer-unsubscribe`: verifies non-admin caller, calls `rooh_remove_customer_push` using caller JWT.
     - `customer-notify`: verifies **Admin AAL2** via `is_rooh_admin()` AND requires `notificationSecret(env)`. Calls `rooh_get_customer_push_targets(secret, userId, broadcast)`, validates relative safe target URL (`/account.html#messages` or `/account.html#orders`), sends Web Push via `web-push`, and purges `404`/`410` gone subscriptions via `rooh_purge_stale_customer_push`.

3. **`order-notification-sw.js`:**
   - Update `notificationclick` handler to read optional `event.notification.data?.url`, validate it matches same-origin allowlisted path pattern (`/^\/(?:account\.html|admin\.html|index\.html)(?:[?#][A-Za-z0-9_=&%-]*)?$/`), and fall back to `/admin.html#orders` for legacy admin payloads.

---

### 4.4 Storefront, Account Dashboard & Admin UI Flows

1. **Shared Storefront Session Helper (`customer-session.js` -> `index.html`, `product.html`):**
   - Lightweight vanilla JS module (`script-src 'self'` compliant, no new CDN scripts).
   - Reads `localStorage['rou7-customer-session-v1']`, transparently refreshes near-expiry tokens via `/auth/v1/token?grant_type=refresh_token`, ignores admin roles.
   - Updates `.account-header-link` in header (`index.html`, `product.html`) and mobile menu item (`store-navigation.js`) with a subtle signed-in indicator + unread message badge (`GET /rest/v1/customer_messages?select=id&is_read=eq.false` count-only check when signed in).
   - Used by `app.js` at checkout (`checkoutForm` submit) to attach `Authorization: Bearer <token>` on `/api/bosta` (`checkout-place`) or `RoohOrderSecurity.callSupaRpc(..., 'create_public_order', ..., { accessToken })`.

2. **Customer Dashboard in `account.html` / `customer-account.js` / `customer-account.css`:**
   - Matches existing ivory/parchment theme (`#faf3e6`, `#fffaf0`, `#28392d`, `#934d2b`).
   - Logged-out card: adds prominent Google OAuth button alongside Email/Password tabs (hiding Email/Password if `emailPassword === false`).
   - Logged-in view expands cleanly into 3 tabs (`#customerProfile`):
     - **الرسائل (`messages`)**: Unread counter pill, filter chips (`الكل`, `تحديثات الطلبات`, `عروض وتنبيهات`), real-time arrival via Supabase Realtime (`postgres_changes`), `"تحديد الكل كمقروء"` button, expandable order link jump. Rendered strictly via DOM APIs (`createElement` + `textContent`) to eliminate DOM XSS.
     - **طلباتي (`orders`)**: Order cards rendered from `get_customer_orders()` showing order number, date, bilingual status badge, item list, total, Bosta tracking number (if created), plus a collapsible `"ربط طلب سابق برقم الطلب"` form calling `claim_customer_order`.
     - **الإعدادات (`settings`)**: Signed-in email badge, Web Push notifications toggle, and `"تسجيل الخروج"` (best-effort `customer-unsubscribe` + `signOut({ scope: 'local' })`).
       - **iOS/iPadOS 16.4+ PWA & OAuth PKCE constraint:** Redirect-based `signInWithOAuth` leaves the standalone Home Screen PWA for `SFSafariViewController`, whose isolated `localStorage` cannot share the PKCE `code_verifier` or write back to the PWA session. Therefore:
         - Add a scoped `/account.webmanifest` (`scope: "/account.html"`, `start_url: "/account.html"`) distinct from `admin.webmanifest`.
         - Show the iOS "Add to Home Screen" push guidance **only when `emailPassword === true`** (where users can sign in inline with email/password inside the Home Screen PWA).
         - When running Google-only (`emailPassword === false`), keep Web Push enabled for Android/Desktop browsers and display an informational unsupported note on iOS Safari (in-app Inbox Messages + Realtime still work normally on iOS).

3. **Admin Dashboard Extensions (`admin.html`, `admin.js`, `admin.css`):**
   - **`#orders` table (`admin.js`):**
     - Load `user_id` column on `orders`; display subtle verified-account pill when `o.user_id` is set + `"✉️ رسالة"` button jumping straight to compose for that customer/order.
     - On `status-select` change (`admin.js:3472`): after `PATCH` to `public.orders` succeeds, if `order.user_id` exists and `customer-notify` is available, trigger best-effort `customer-notify` Web Push (`url: '/account.html#orders'`). Persistent inbox message creation happens atomically inside Postgres via the `orders` update trigger.
   - **New `#customer-messages-panel` section & sidebar link (`💬 رسائل العملاء`):**
     - Customer directory selector populated via `rooh_admin_list_customers` (searchable by email/name, showing order count).
     - Compose form supporting Direct Message (single customer, optional order link) or Broadcast (`جميع العملاء المسجلين`), category (`order_update`, `support`, `promo`, `announcement`), title, message body, and optional checkbox `"إرسال إشعار فوري للمتصفح (Push)"`.
     - Recent sent messages log with read indicators so admins can verify delivery.

---

## 5. Deployment & Environment Checklist

When ready to roll out after implementation:
1. Configure **Google OAuth** client credentials in Google Cloud Console (`Authorized redirect URI`: `https://qnqawxaktgbxewhwiikr.supabase.co/auth/v1/callback`) and enable Google provider in Supabase Auth.
2. *(Optional for Email/Password signup)* Generate a **Gmail App Password** (e.g., for `rou7.perfumes.1@gmail.com`) and configure Supabase Auth Custom SMTP (`smtp.gmail.com:465`, sender address & name).
3. Update Supabase Auth **URL Configuration**: Site URL `https://rou7-perfumes.vercel.app`, Redirect URLs including `https://rou7-perfumes.vercel.app/account.html` and `https://rou7-perfumes.vercel.app/account.html?mode=recovery`.
4. Generate VAPID keypair (`npx web-push generate-vapid-keys`) and 64-hex `ORDER_NOTIFICATION_SECRET`.
5. Set Vercel Production env vars (`CUSTOMER_ACCOUNTS_ENABLED=true`, `CUSTOMER_GOOGLE_AUTH_ENABLED=true`, `CUSTOMER_EMAIL_AUTH_ENABLED`, `ORDER_NOTIFICATION_SECRET`, `ORDER_PUSH_PUBLIC_KEY`, `ORDER_PUSH_PRIVATE_KEY`).
6. Store the same plaintext 64-hex secret as `rooh_order_notification_secret` in Supabase Vault (`vault.secrets`), enable `pg_net`, apply SQL migrations (`supabase/order-notifications.sql` + new customer accounts/messaging migration) via Supabase MCP, and run `get_advisors` (`security` and `performance`).

---

## 6. Verification Plan & Deferred Implementation Details

- **Automated tests (Node built-in runner `node --test`):**
  - Extend `tests/customer-account.test.cjs` for Google OAuth sign-in, `?code=...` OAuth callback cleanup, and unauthenticated->authenticated tab rendering.
  - Extend `tests/order-notifications.test.mjs` for `customer-settings`, `customer-subscribe`, `customer-unsubscribe`, `customer-notify` (AAL2 + secret enforcement), and 410 endpoint purging.
  - Extend `tests/bosta-shipping.test.mjs` for optional customer JWT forwarding + safe anonymous fallback on expired JWT.
  - Add `tests/customer-messaging.test.mjs` covering `customer-session.js` refresh/badge logic, safe DOM rendering (no HTML execution), and SW `notificationclick` URL allowlisting.
- **Database verification:** SQL verification of RLS policies (`customer_messages`), `get_customer_orders()` column projection exclusions (`notes`, `bosta_delivery_id`), rate-limit checks in `claim_customer_order`, trigger single-message deduplication under `rooh_begin_bosta_checkout`, and clean `get_advisors` output.
- **Explicitly deferred to Implementation Planning (`writing-plans`):** Exact SQL migration file splits & rollback scripts, exact CSS class rules & mobile responsive breakpoints for `account.html` and `#customer-messages-panel`, and end-to-end Playwright/live browser QA steps.
