# Customer Accounts & Free Messaging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable customer authentication (Google OAuth + Gmail App Password SMTP), order linking/history, real-time in-account customer messaging, and free browser Web Push alerts (including iOS Home Screen PWA support) on Rou7 Perfumes at `$0` recurring cost.

**Architecture:** Extend `rou7-customer-session-v1` PKCE authentication with Google OAuth alongside email/password auth, propagate verified customer JWTs optionally into checkout without ever failing guest purchases, store customer inbox rows in RLS-locked `public.customer_messages` fed by Postgres order triggers + admin RPCs via Supabase Realtime, and isolate customer Web Push endpoints in `rou7_notify.customer_devices` served through existing `/api/order-notifications` + `/order-notification-sw.js`.

**Tech Stack:** Static HTML/CSS/Vanilla ES JS, `@supabase/supabase-js@2.120.0`, Vercel Serverless ESM (`api/*.mjs`, `web-push@3.6.7`), PostgreSQL 15/17 on Supabase (`qnqawxaktgbxewhwiikr`), Supabase Realtime, Supabase Vault (`supabase_vault@0.3.2`), `node:test`.

**Spec:** [docs/superpowers/specs/2026-12-06-customer-accounts-messaging-design.md](../specs/2026-12-06-customer-accounts-messaging-design.md)

## Global Constraints

- Free tier only ($0/month recurring cost); Option 1 selected: Google OAuth + Email/Password via Gmail App Password SMTP (`CUSTOMER_EMAIL_AUTH_ENABLED=true`, `/account.webmanifest` enabled for iOS 16.4+ Home Screen push).
- Never store `SUPABASE_SERVICE_ROLE_KEY` on Vercel; privileged notification lookups verify both caller JWT and `ORDER_NOTIFICATION_SECRET` matching Supabase Vault (`rooh_order_notification_secret`) via `rou7_notify.require_server(p_secret)`.
- Preserve strict customer/admin isolation: customer storage key stays `'rou7-customer-session-v1'`, customer views block `app_metadata.role/roles = 'admin'`, and customer Web Push subscriptions stay isolated in `rou7_notify.customer_devices` separate from admin `rou7_notify.devices`.
- Obey Supabase post-Oct-2026 privilege rules: issue explicit `GRANT` statements alongside RLS (`TO authenticated`, `(select auth.uid()) = user_id`), set `SET search_path = ''` on every `SECURITY DEFINER` function, and re-run Supabase security/performance advisors after DDL changes.
- Preserve strict CSP (`script-src 'self'` on `index.html`/`product.html`, `'self'` + pinned CDN SRI `@supabase/supabase-js@2.120.0` on `account.html`/`admin.html`) and render all DB/query strings exclusively via `textContent`/safe DOM nodes (zero unsafe HTML interpolation).

## Review Focus

- **Expired or admin token in `localStorage` during checkout:** `app.js` and `api/bosta.mjs` must never fail a purchase if a customer's session token is expired or invalid — checkout refreshes once or cleanly proceeds as guest, reserving the exact `order_number` (covered in Task 2 and Task 3 tests).
- **Shared device / account switching push privacy:** signing out or signing in as a different user on the same browser must remove or rebind `endpoint` in `rou7_notify.customer_devices` to the active `auth.uid()` so private messages never push to the prior user (covered in Task 1, Task 2, and Task 4 tests).
- **Checkout `pending -> confirmed` duplicate inbox message:** `rooh_begin_bosta_checkout` immediately transitions a new order from `pending` to `confirmed` in one transaction; `rou7.skip_auto_status_msg` must ensure exactly ONE inbox confirmation row is created, not two (covered in Task 1 DB verification).
- **Supabase `42501 permission denied` vs writable message tampering:** `public.customer_messages` must receive explicit `GRANT SELECT, INSERT, UPDATE, DELETE TO authenticated` for RLS evaluation, while non-admin customers only mark rows read via `mark_customer_messages_read(uuid[])` so they cannot edit `title`, `body`, or `user_id` (covered in Task 1 DB verification).
- **Malicious notification click URL or XSS in message content:** `/order-notification-sw.js` must ignore non-same-origin or non-allowlisted `data.url` values (falling back safely), and both customer inbox and admin compose previews must neutralize `<script>`/`<img onerror=...>` payloads via `textContent` (covered in Task 2, Task 4, and Task 5 tests).

---

### Task 1: Supabase Migrations, Triggers & Security Advisors

**Files:**
- Reference: `supabase/order-notifications.sql:1-163` (deploy existing file cleanly first)
- Create: `supabase/customer-accounts-messaging.sql`

**Interfaces:**
- Consumes: `public.orders`, `public.is_rooh_admin()`, `public.create_public_order(text, text, text, jsonb)`, `public.rooh_begin_bosta_checkout(text, uuid, text, jsonb)`, `rou7_notify.require_server(text)`, `vault.decrypted_secrets` (`rooh_order_notification_secret`)
- Produces:
  - `public.orders.user_id` (`uuid nullable`) + `orders_user_id_idx`
  - Updated `public.create_public_order(p_customer_name text, p_phone text, p_address text, p_items jsonb) returns jsonb`
  - Updated `public.rooh_begin_bosta_checkout(p_secret text, p_request_id uuid, p_source text, p_order jsonb) returns jsonb`
  - `public.get_customer_orders() returns jsonb`
  - `public.claim_customer_order(p_order_number text, p_phone text) returns jsonb`
  - Table `public.customer_messages(id, user_id, order_id, order_number, category, title, body, is_read, read_at, created_at)` in `supabase_realtime`
  - `public.mark_customer_messages_read(p_message_ids uuid[] default null) returns integer`
  - `public.rooh_admin_list_customers() returns jsonb`
  - `public.rooh_admin_send_customer_message(p_user_id uuid, p_broadcast boolean, p_order_id uuid, p_category text, p_title text, p_body text) returns jsonb`
  - Table `rou7_notify.customer_devices(endpoint, user_id, keys, language, created_at, updated_at)`
  - `public.rooh_save_customer_push(p_endpoint text, p_keys jsonb, p_language text) returns boolean`
  - `public.rooh_remove_customer_push(p_endpoint text) returns boolean`
  - `public.rooh_get_customer_push_targets(p_secret text, p_user_id uuid default null, p_broadcast boolean default false) returns jsonb`
  - `public.rooh_purge_stale_customer_push(p_secret text, p_endpoints text[]) returns integer`

- [ ] **Step 1: Verify local SQL readiness and fetch baseline `public.rooh_begin_bosta_checkout` / `public.create_public_order` definitions**

Check that `supabase/order-notifications.sql` exists cleanly and check live DB state (`rou7_notify` absent today on `qnqawxaktgbxewhwiikr`).

Run (Supabase MCP `execute_sql`): `SELECT exists (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'rou7_notify') AS has_notify;`
Expected: `false`

- [ ] **Step 2: Create `supabase/customer-accounts-messaging.sql`**

Include in one transactional migration (`begin; set local lock_timeout = '5s'; set local statement_timeout = '20s'; ... commit;`):
1. `ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;` + partial index `orders_user_id_idx ON public.orders(user_id) WHERE user_id IS NOT NULL`.
2. Helper `rou7_notify.is_admin_jwt() returns boolean` (`SET search_path = ''`, inspects `auth.jwt() -> 'app_metadata'` `role`/`roles` without requiring AAL2, so un-MFA admin sessions never accidentally claim customer ownership or customer push targets).
3. Update `public.create_public_order(p_customer_name text, p_phone text, p_address text, p_items jsonb)` keeping the exact 4 parameters and body, setting `v_customer_id := CASE WHEN auth.uid() IS NOT NULL AND NOT rou7_notify.is_admin_jwt() THEN auth.uid() ELSE NULL END;` and inserting `user_id = v_customer_id`.
4. Update `public.rooh_begin_bosta_checkout(...)` calling `PERFORM set_config('rou7.skip_auto_status_msg', '1', true);` right before updating `status = 'confirmed', bosta_state = 'creating'`.
5. Table `public.customer_messages` with constraints (`category IN ('order_update','support','promo','announcement')`, trimmed length bounds), indexes `(user_id, created_at desc)` and partial unread index, `ENABLE ROW LEVEL SECURITY`, explicit `GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_messages TO authenticated;`, RLS policies:
   - `SELECT TO authenticated USING ((select auth.uid()) = user_id OR public.is_rooh_admin())`
   - `INSERT TO authenticated WITH CHECK (public.is_rooh_admin())`
   - `UPDATE TO authenticated USING (public.is_rooh_admin()) WITH CHECK (public.is_rooh_admin())`
   - `DELETE TO authenticated USING (public.is_rooh_admin())`
   - Add `public.customer_messages` to `supabase_realtime` publication if not already a member.
6. Order triggers on `public.orders`:
   - `AFTER INSERT` (`WHEN (NEW.user_id IS NOT NULL)`): inserts one `'order_update'` welcome row with `order_number`.
   - `AFTER UPDATE OF status, bosta_tracking_number` (`WHEN (NEW.user_id IS NOT NULL)`): skips `status` change when `coalesce(current_setting('rou7.skip_auto_status_msg', true), '') = '1'`; otherwise inserts localized Arabic status update (`confirmed`, `shipped`, `delivered`, `cancelled`) and emits tracking update when `NEW.bosta_tracking_number` transitions from null/old to non-empty.
7. Customer RPCs (`SECURITY DEFINER`, `SET search_path = ''`, `REVOKE ALL FROM public, anon; GRANT EXECUTE TO authenticated;`):
   - `get_customer_orders()`: checks confirmed non-admin `auth.uid()`, excludes `__system_orders_meta__ -> 'deleted'`, returns array JSONB of `{ id, order_number, status, items, total, created_at, bosta_state, bosta_tracking_number, bosta_checkout_fee, customer_name, phone, address }` (explicitly omits `notes` and `bosta_delivery_id`).
   - `claim_customer_order(p_order_number text, p_phone text)`: logs attempt in `rou7_notify.claim_attempts` (enforces `<= 10` per `auth.uid()` per 15 minutes), validates confirmed non-admin user, matches normalized `RO-...` and full normalized `^01[0125][0-9]{8}$`, updates `orders.user_id = auth.uid()` where `user_id IS NULL`, inserts an `'order_update'` confirmation row into `customer_messages`, returns `{ linked: boolean, order_number?: text }`.
   - `mark_customer_messages_read(p_message_ids uuid[] DEFAULT NULL)`: updates `is_read = true, read_at = now()` where `user_id = auth.uid() AND is_read = false AND (p_message_ids IS NULL OR id = ANY(p_message_ids))`, returns updated count.
8. Admin RPCs (`SECURITY DEFINER`, `SET search_path = ''`, strictly gated by `IF NOT public.is_rooh_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;`):
   - `rooh_admin_list_customers()`: returns non-admin confirmed users from `auth.users` with `{ id, email, full_name, created_at, last_sign_in_at, order_count, unread_count }`.
   - `rooh_admin_send_customer_message(...)`: handles single recipient (`p_broadcast = false`) or all confirmed non-admin recipients (`p_broadcast = true`), returns `{ sent: int, userIds: uuid[] }`.
9. Customer push table & RPCs:
   - `rou7_notify.customer_devices` (`endpoint text primary key`, `user_id uuid`, `keys jsonb`, `language text check ('ar'|'en')`, `created_at`, `updated_at`), RLS enabled, all direct access revoked from `public, anon, authenticated`.
   - `rooh_save_customer_push(p_endpoint, p_keys, p_language)`: confirmed non-admin `auth.uid()`, validates HTTPS endpoint (`<= 2048`) and `p256dh` (`^[A-Za-z0-9_-]{87}$`) / `auth` (`^[A-Za-z0-9_-]{22}$`), upserts on `endpoint` reassigning `user_id`, caps 10 devices per `user_id`.
   - `rooh_remove_customer_push(p_endpoint)`: deletes where `endpoint = p_endpoint AND user_id = auth.uid()`.
   - `rooh_get_customer_push_targets(p_secret, p_user_id, p_broadcast)`: calls `rou7_notify.require_server(p_secret)`, returns `{ endpoint, keys, language }[]`; grant execute only as callable with verified secret (revoke from `anon`? Keep `GRANT EXECUTE TO authenticated` since admin `customer-notify` uses caller admin token + `p_secret` — or keep both `anon`/`authenticated` blocked without valid `p_secret` inside `rou7_notify.require_server`).
   - `rooh_purge_stale_customer_push(p_secret, p_endpoints)`: calls `rou7_notify.require_server(p_secret)` and deletes listed endpoints.

- [ ] **Step 3: Apply `supabase/order-notifications.sql` followed by `supabase/customer-accounts-messaging.sql` to `qnqawxaktgbxewhwiikr` and verify**

Run via Supabase MCP `apply_migration` (`deploy_order_notifications` then `customer_accounts_messaging`), then run verification SQL in `execute_sql`:
- Simulate an authenticated customer `INSERT` + same-transaction `pending -> confirmed` update inside a `ROLLBACK` transaction verifying `count(*) = 1` row in `customer_messages`.
- Verify `get_customer_orders()` JSON keys exclude `notes` and `bosta_delivery_id`.
- Verify `claim_customer_order` rejects mismatched phone and succeeds on matching phone only once (`user_id IS NULL`).
- Verify `rou7_notify.customer_devices` cannot be queried directly by `authenticated`.
- Run Supabase MCP `get_advisors` (`type: "security"` and `type: "performance"`).
Expected: Zero missing grants, zero high-severity security advisor issues on new objects, zero `auth_rls_initplan` performance warnings.

- [ ] **Step 4: Commit SQL migration files**

```powershell
git add supabase/customer-accounts-messaging.sql
git commit -m "feat(db): add customer order linking, inbox messages, and customer push RPCs"
```

---

### Task 2: Vercel API Endpoints, Service Worker, Manifest & CSP

**Files:**
- Modify: `api/customer-accounts.mjs:1-11`
- Modify: `api/bosta.mjs:152-259,306-340`
- Modify: `api/order-notifications.mjs:1-202`
- Modify: `order-notification-sw.js:1-27`
- Create: `account.webmanifest`
- Modify: `vercel.json:31-42`
- Test: `tests/order-notifications.test.mjs`
- Test: `tests/bosta-shipping.test.mjs`

**Interfaces:**
- Consumes: `server/notification-config.mjs` (`notificationSecret`), Supabase RPCs from Task 1 (`rooh_save_customer_push`, `rooh_remove_customer_push`, `rooh_get_customer_push_targets`, `rooh_purge_stale_customer_push`, `rooh_begin_bosta_checkout`, `is_rooh_admin`)
- Produces:
  - `GET /api/customer-accounts` -> `{ enabled: boolean, google: boolean, emailPassword: boolean, pushEnabled: boolean }`
  - `POST /api/bosta` (`checkout-place` accepting optional `Authorization: Bearer <customer-jwt>`)
  - `POST /api/order-notifications`: actions `customer-settings`, `customer-subscribe`, `customer-unsubscribe`, `customer-notify`
  - `/account.webmanifest` (`scope: "/account.html"`, `start_url: "/account.html"`)

- [ ] **Step 1: Ensure `node_modules` (`web-push@3.6.7`) is installed and baseline tests run**

Run: `npm ci` (or `npm install --no-audit --no-fund`); `node --test tests/order-notifications.test.mjs tests/bosta-shipping.test.mjs tests/customer-account.test.cjs`
Expected: `web-push` resolves and all 23 existing tests in those 3 suites PASS.

- [ ] **Step 2: Write failing backend & SW unit tests**

In `tests/order-notifications.test.mjs`:
```js
test('customer push settings, subscribe, and unsubscribe require confirmed non-admin customer', async () => {
  // 401 without Authorization, 403 for admin JWT, 200 for verified customer saving/removing device via customer RPCs
});

test('customer-notify requires admin AAL2 and secret, fans out Web Push with safe URL, and purges 410 endpoints', async () => {
  // 401 without auth, 403 when admin=false, 200 sends encrypted push with url:'/account.html#messages' and purges 410 gone endpoint via rooh_purge_stale_customer_push
});

test('service worker notificationclick allowlists only safe same-origin pages', async () => {
  // Run order-notification-sw.js in vm: data.url='https://evil.test' falls back to '/admin.html#orders'; '/account.html#messages' opens '/account.html#messages'
});
```
In `tests/bosta-shipping.test.mjs`:
```js
test('checkout-place forwards verified non-admin customer JWT to rooh_begin_bosta_checkout and falls back to anon if expired', async () => {
  // 1) Valid /auth/v1/user non-admin token attaches customer Bearer on rooh_begin_bosta_checkout
  // 2) Expired/rejected /auth/v1/user falls back cleanly to anon Bearer and still returns 200 order receipt
});
```

- [ ] **Step 3: Run targeted tests to verify they fail**

Run: `node --test tests/order-notifications.test.mjs tests/bosta-shipping.test.mjs`
Expected: FAIL on new tests (actions `customer-settings`/`customer-notify` return error/unexpected request; Bosta uses only anon Bearer; SW ignores `data.url`).

- [ ] **Step 4: Implement `api/customer-accounts.mjs`, `api/bosta.mjs`, `api/order-notifications.mjs`, `order-notification-sw.js`, `account.webmanifest`, and `vercel.json`**

1. `api/customer-accounts.mjs`: compute `{ enabled, google, emailPassword, pushEnabled }` using `notificationSecret(process.env)` and `CUSTOMER_ACCOUNTS_ENABLED === 'true'`, `CUSTOMER_GOOGLE_AUTH_ENABLED !== 'false'`, `CUSTOMER_EMAIL_AUTH_ENABLED === 'true'`.
2. `api/bosta.mjs`: extract helper `resolveCustomerAuth(req, requestImpl)` calling `${constants.SUPABASE_URL}/auth/v1/user` when a syntactically valid Bearer token exists on `checkout-place`; return `req.headers.authorization` only if HTTP 200, `email_confirmed_at` present, and `app_metadata.role/roles` is not `'admin'`; otherwise `null`. Pass `(verifiedAuth || Bearer ${constants.SUPABASE_ANON})` to `rooh_begin_bosta_checkout` when placing a new order.
3. `api/order-notifications.mjs`:
   - Add `verifyCustomer(authorization)` calling `/auth/v1/user` (ensures confirmed non-admin user).
   - Add `customer-settings` -> returns `{ enabled: Boolean(pushConfig), publicKey: pushConfig?.publicKey || '' }`.
   - Add `customer-subscribe` -> validates subscription shape, calls `rooh_save_customer_push` using caller JWT, sends welcome push (`url: '/account.html#messages'`) and returns `{ ok: true, testAccepted }`.
   - Add `customer-unsubscribe` -> validates endpoint string, calls `rooh_remove_customer_push` using caller JWT.
   - Add `customer-notify` -> enforces `is_rooh_admin` (`403` if false) and `notificationSecret(env)` (`503` if missing), calls `rooh_get_customer_push_targets(secret, p_user_id, p_broadcast)`, validates `url` against `/^\/(?:account\.html)(?:[?#][A-Za-z0-9_=&%-]*)?$/` (default `'/account.html#messages'`), delivers pushes in `Promise.allSettled`, collects `404`/`410` gone endpoints, calls `rooh_purge_stale_customer_push(secret, stale)`.
4. `order-notification-sw.js`: read `data.url` into `notification.data`, verify it matches `/^\/(?:account\.html|admin\.html|index\.html)(?:[?#][A-Za-z0-9_=&%-]*)?$/` on `notificationclick`, fallback to `'/admin.html#orders'`.
5. `account.webmanifest`: `{ id: "/account.html", name: "حسابي في رُوح", short_name: "حساب رُوح", lang: "ar", dir: "rtl", start_url: "/account.html", scope: "/account.html", display: "standalone", theme_color: "#f9f3e7", background_color: "#faf3e6", icons: [...] }`.
6. `vercel.json`: update `/account.html` CSP `connect-src` to `'self' https://qnqawxaktgbxewhwiikr.supabase.co wss://qnqawxaktgbxewhwiikr.supabase.co`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test tests/order-notifications.test.mjs tests/bosta-shipping.test.mjs`
Expected: PASS (0 failed).

- [ ] **Step 6: Commit Task 2 changes**

```powershell
git add api/customer-accounts.mjs api/bosta.mjs api/order-notifications.mjs order-notification-sw.js account.webmanifest vercel.json tests/order-notifications.test.mjs tests/bosta-shipping.test.mjs
git commit -m "feat(api): add customer auth capabilities, push endpoints, and Bosta customer linking"
```

---

### Task 3: Shared Storefront Customer Session Helper & Checkout/Header Integration

**Files:**
- Create: `customer-session.js`
- Create: `tests/customer-messaging.test.mjs`
- Modify: `order-security.js:233-252`
- Modify: `app.js:4543-4568`
- Modify: `store-navigation.js:1-123`
- Modify: `store-navigation.css:155-185`
- Modify: `index.html:557-572`
- Modify: `product.html:392-406`

**Interfaces:**
- Consumes: `localStorage['rou7-customer-session-v1']`, `RoohConstants`, `RoohOrderSecurity.callSupaRpc`, `GET /rest/v1/customer_messages?select=id&is_read=eq.false`
- Produces:
  - `window.RoohCustomerSession` (`STORAGE_KEY = 'rou7-customer-session-v1'`):
    - `getValidAccessToken(): Promise<string | null>`
    - `getUnreadCount(): Promise<number>`
    - `refreshAccountIndicator(): Promise<void>`
  - `RoohOrderSecurity.callSupaRpc(url, anon, fnName, params, { fetchImpl, timeoutMs, accessToken })`

- [ ] **Step 1: Write failing unit tests in `tests/customer-messaging.test.mjs`**

Test `window.RoohCustomerSession` and `callSupaRpc` token propagation:
```js
test('customer-session refreshes expiring tokens once and rejects admin sessions', async () => {
  // Expired access_token + refresh_token triggers POST /auth/v1/token?grant_type=refresh_token, persists updated session, returns fresh JWT
  // Admin app_metadata.role='admin' returns null without returning token
  // Network error on refresh returns null cleanly so guest checkout still runs
});

test('customer-session updates header link badge from unread count without using innerHTML on server data', async () => {
  // Sets unread count badge textContent to number > 0, removes/hides badge when count === 0
});

test('callSupaRpc uses optional customer accessToken as Bearer header and defaults to anon', async () => {
  // With options.accessToken -> Authorization: Bearer <token>, apikey remains supabaseAnon
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/customer-messaging.test.mjs`
Expected: FAIL (`customer-session.js` does not exist yet).

- [ ] **Step 3: Implement `customer-session.js`, `order-security.js`, checkout hooks in `app.js`, badge in `store-navigation.*`, and `<script defer>` tags in `index.html` & `product.html`**

1. Create `customer-session.js` (UMD/IIFE exposing `window.RoohCustomerSession` & `module.exports` for tests):
   - Reads `localStorage.getItem('rou7-customer-session-v1')`.
   - Rejects unconfirmed emails or admin `app_metadata.role/roles` users.
   - Refreshes token when `expires_at` is within 60s using `${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token` and persists refreshed session back to `localStorage`; clears/ignores on `401/400`, returns `null` on offline/network errors without throwing.
   - Fetches unread count (`HEAD` or `GET /rest/v1/customer_messages?select=id&is_read=eq.false`, `Prefer: count=exact`) using the customer JWT and updates `.account-header-link` unread dot/pill cleanly via `textContent`.
2. Update `order-security.js:233-252` so `callSupaRpc` sends `Authorization: Bearer ${options.accessToken || supabaseAnon}` while keeping `apikey: supabaseAnon`.
3. Update `app.js:4543-4568`: obtain `const customerToken = await window.RoohCustomerSession?.getValidAccessToken().catch(() => null);`, attach `Authorization: Bearer ${customerToken}` on `/api/bosta` (`checkout-place`) fetch headers when present, and pass `{ accessToken: customerToken }` to `callSupaRpc(..., 'create_public_order', ...)`. Keep `storeLayoutPreview` untouched.
4. Add clean `.account-unread-badge` styling in `store-navigation.css` and update `store-navigation.js` mobile drawer `"account"` link badge when unread count > 0.
5. Include `<script src="customer-session.js" defer></script>` right after `constants.js` in `index.html` and `product.html` (maintains `script-src 'self'`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/customer-messaging.test.mjs tests/privacy-security.test.cjs tests/checkout.test.cjs`
Expected: PASS across all suites.

- [ ] **Step 5: Commit Task 3 changes**

```powershell
git add customer-session.js order-security.js app.js store-navigation.js store-navigation.css index.html product.html tests/customer-messaging.test.mjs
git commit -m "feat(storefront): link checkout orders and show unread inbox badge for signed-in customers"
```

---

### Task 4: Customer Portal UI — Google OAuth, Messages Inbox, My Orders & Web Push

**Files:**
- Modify: `account.html:1-55`
- Modify: `customer-account.js:1-231`
- Modify: `customer-account.css:1-90`
- Test: `tests/customer-account.test.cjs`
- Test: `tests/customer-messaging.test.mjs`

**Interfaces:**
- Consumes: `/api/customer-accounts`, `/api/order-notifications` (`customer-settings`, `customer-subscribe`, `customer-unsubscribe`), `/order-notification-sw.js`, Supabase Auth (`signInWithOAuth`, `exchangeCodeForSession`, `getUser`), `customer_messages` + Supabase Realtime, `get_customer_orders`, `claim_customer_order`, `mark_customer_messages_read`
- Produces: Interactive Arabic/English bilingual dashboard inside `account.html` tabs (`#messages`, `#orders`, `#settings`)

- [ ] **Step 1: Write failing tests in `tests/customer-account.test.cjs` and `tests/customer-messaging.test.mjs`**

Extend `tests/customer-account.test.cjs`:
```js
test('Google OAuth button invokes signInWithOAuth with /account.html redirect and OAuth ?code= callback signs customer in', async () => {
  // Clicking #accountGoogle triggers signInWithOAuth({ provider: 'google', options: { redirectTo: 'https://shop.example.test/account.html' } })
  // Loading ?code=oauth-code (without mode=recovery) strips query string and calls exchangeCodeForSession('oauth-code'), opening #customerProfile
});

test('email/password form hides when emailPassword capability is false while Google OAuth stays available', async () => {
  // { enabled: true, google: true, emailPassword: false } hides email form/tabs while keeping #accountGoogle enabled
});
```
Extend `tests/customer-messaging.test.mjs`:
```js
test('customer dashboard renders orders & messages safely via textContent (XSS-safe), filters categories, claims guest orders, and cleans up push on signOut', async () => {
  // Script/HTML payload like '<img src=x onerror=alert(1)>' in title/body does not create nested DOM elements; rendered verbatim in textContent
  // Claim order calls claim_customer_order RPC; mark read calls mark_customer_messages_read; signOut calls customer-unsubscribe before local signOut
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/customer-account.test.cjs tests/customer-messaging.test.mjs`
Expected: FAIL (`#accountGoogle` missing; dashboard tabs & cleanup missing).

- [ ] **Step 3: Implement `account.html`, `customer-account.js`, and `customer-account.css`**

1. `account.html`:
   - Link `<link rel="manifest" href="/account.webmanifest">` and `<link rel="apple-touch-icon" href="/assets/branding/favicon.png">`.
   - Add `<button type="button" id="accountGoogle" class="account-google-btn" hidden>` above email form.
   - Expand `#customerProfile` cleanly into header summary (`#customerEmail`, unread badge, `#customerSignOut`), hash-aware section tabs (`messages`, `orders`, `settings`), `#customerMessagesView` (filter chips `all`/`order_update`/`promo`, `"تحديد الكل كمقروء"` button, live message cards), `#customerOrdersView` (order cards + collapsible `"ربط طلب سابق"` form), and `#customerSettingsView` (Web Push toggle button + status feedback + iOS Add-to-Home-Screen guide when `emailPassword === true`).
2. `customer-account.js`:
   - Handle `?code=...` OAuth PKCE callback (`exchangeCodeForSession`), verify `user.email` + verified identity (`email_confirmed_at` or verified OAuth identity) + non-admin check.
   - Read `/api/customer-accounts` `{ enabled, google, emailPassword, pushEnabled }` to show/hide auth options (`emailPassword` unlocks Gmail-verified email/password + iOS Home Screen push guidance).
   - Load `get_customer_orders()` RPC and `customer_messages` table via Supabase client; subscribe to `supabase.channel('customer-inbox-' + user.id).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'customer_messages', filter: 'user_id=eq.' + user.id }, ...)` updating list & unread counter cleanly; mark read via `mark_customer_messages_read`; claim guest order via `claim_customer_order`.
   - Implement customer Web Push registration using `client.auth.getSession()` (`session.access_token`), `/order-notification-sw.js`, and `/api/order-notifications` (`customer-settings`, `customer-subscribe`, `customer-unsubscribe`), including iOS Home Screen guidance mirroring `admin.js:103-107`; automatically run best-effort `customer-unsubscribe` before `auth.signOut({ scope: 'local' })`.
   - Render ALL messages and order details strictly via `document.createElement` + `textContent` (never `innerHTML` with server values).
3. `customer-account.css`: style the Google OAuth button, profile tabs, unread badges, order cards, message inbox cards, claim form, and responsive mobile layout matching `#faf3e6` / `#fffaf0` / `#28392d` / `#934d2b` ivory luxury palette.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/customer-account.test.cjs tests/customer-messaging.test.mjs`
Expected: PASS (0 failed).

- [ ] **Step 5: Commit Task 4 changes**

```powershell
git add account.html customer-account.js customer-account.css tests/customer-account.test.cjs tests/customer-messaging.test.mjs
git commit -m "feat(account): build Google OAuth login, customer orders, real-time inbox, and Web Push settings"
```

---

### Task 5: Admin Dashboard Customer Messages Panel & Order Status Web Push Hook

**Files:**
- Create: `admin-messaging-utils.js`
- Modify: `admin.html:80,782-785,1315-1317`
- Modify: `admin.js:1020-1060,3470-3491` (+ new customer messages controller section)
- Modify: `admin.css` (new customer messages panel styles)
- Test: `tests/customer-messaging.test.mjs`

**Interfaces:**
- Consumes: `public.rooh_admin_list_customers()`, `public.rooh_admin_send_customer_message(...)`, `POST /api/order-notifications` (`action: 'customer-notify'`), `public.customer_messages`
- Produces:
  - Sidebar item & section `#customer-messages-panel` in `admin.html`
  - Order row account pill + quick `"✉️ رسالة"` jump + automatic Web Push dispatch on order status change in `admin.js`

- [ ] **Step 1: Write failing tests in `tests/customer-messaging.test.mjs`**

Test admin helper module/logic (`buildCustomerStatusPushPayload`, `dispatchCustomerNotify` helper exported cleanly or tested in isolation):
```js
test('admin status change dispatches customer-notify Web Push only when order.user_id exists', async () => {
  // Order with user_id triggers POST /api/order-notifications { action: 'customer-notify', userId, ... } with admin Bearer headers
  // Guest order (user_id: null) skips customer-notify call
});

test('admin customer message dispatch sends RPC payload first and triggers broadcast/targeted Web Push only when opted', async () => {
  // Calls rooh_admin_send_customer_message then optional customer-notify push
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/customer-messaging.test.mjs`
Expected: FAIL (admin notification helper not implemented yet).

- [ ] **Step 3: Implement `#customer-messages-panel`, `admin.js` integration & `admin.css` styling**

1. Extract pure testable helper functions (e.g., inside `customer-session.js` or a tiny shared/admin helper `admin-messaging-utils.js` loaded in `admin.html` before `admin.js`) for building localized order status push payloads and verifying/sending `customer-notify` without duplicating translation maps!
2. In `admin.html`:
   - Add `<a class="side-link" href="#customer-messages-panel"><span>💬</span> رسائل العملاء <b id="customerMsgBadge">٠</b></a>` in sidebar (`admin.html:80`) and `<section class="orders-panel customer-messages-panel" id="customer-messages-panel">` cleanly before `</footer>` (`admin.html:783`) with: customer directory filter/select, Direct vs Broadcast toggle, optional order reference badge, category select (`order_update`, `support`, `promo`, `announcement`), title & message textarea, optional `"إرسال إشعار فوري للمتصفح (Push)"` checkbox, status line, and recent sent messages table rendered safely via DOM APIs / strict HTML escaping helper (`escapeHtml` already in `admin.js`).
3. In `admin.js`:
   - When `ordersTable` renders (`admin.js:1020-1060`): show a subtle registered-account tag when `o.user_id` is non-null + `"✉️ رسالة"` button scrolling smoothly to `#customer-messages-panel` and pre-selecting that customer & `o.id`/`o.order_number`.
   - Inside `ordersTable` `change` handler (`admin.js:3477-3482`): after `PATCH` to `public.orders` succeeds, if `saved.user_id` (or `order.user_id`) exists, fire best-effort `customer-notify` Web Push (`fetch('/api/order-notifications', { method: 'POST', headers: await getAdminHeaders(...), body: ... })`) — catching any push error gently so status save feedback remains successful (`cust_messages` DB trigger already recorded the inbox message).
   - Load customer list via `rooh_admin_list_customers` and sent log from `customer_messages` on admin unlock; handle compose form submit calling `rooh_admin_send_customer_message` + optional `customer-notify`.
4. Add crisp styling in `admin.css` matching existing `.orders-panel` and `.campaign-panel` dark/light admin variables.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/customer-messaging.test.mjs`
Expected: PASS (0 failed).

- [ ] **Step 5: Commit Task 5 changes**

```powershell
git add admin.html admin.js admin.css admin-messaging-utils.js tests/customer-messaging.test.mjs
git commit -m "feat(admin): add customer messaging composer and automatic status push alerts"
```

---

### Task 6: Full Verification, Live DB Advisors & Deployment Configuration

**Files:**
- Modify: `README.md` (document new Option 1 env flags & customer inbox/push setup accurately)

- [ ] **Step 1: Run complete automated Node test suite**

Run: `node --test tests/bosta-shipping.test.mjs tests/checkout.test.cjs tests/customer-account.test.cjs tests/customer-messaging.test.mjs tests/location-search.test.cjs tests/order-notifications.test.mjs tests/perfume-i18n.test.cjs tests/privacy-security.test.cjs tests/product-variants.test.cjs tests/scent-pyramid.test.cjs`
Expected: ALL tests across ALL 10 suites PASS (`fail 0`).

- [ ] **Step 2: Verify CSP, HTML/script integrity, and zero leaked secrets across repo**

Verify:
- `git status` shows only expected files; zero secrets (`ORDER_NOTIFICATION_SECRET`, VAPID private keys, OAuth secrets, Gmail passwords) committed.
- All new `<script>` references on `index.html`, `product.html`, `account.html`, `admin.html` match `vercel.json` CSP (`'self'`).

- [ ] **Step 3: Check Supabase security & performance advisors on `qnqawxaktgbxewhwiikr`**

Run via Supabase MCP `get_advisors` (`security` and `performance`) and read `supabase/security-audit.sql` checks.
Expected: Zero unaddressed `rls_disabled_in_public`, zero `security_definer_view`, zero `function_search_path_mutable`, and zero `auth_rls_initplan` findings on newly added tables/functions.

- [ ] **Step 4: Configure runtime secrets & external OAuth/SMTP activation (interactive deployment step)**

Guide/execute final live activation once credentials/keys are ready:
1. Store generated 64-hex `ORDER_NOTIFICATION_SECRET` in Supabase Vault (`rooh_order_notification_secret`) and set Vercel Production env vars: `CUSTOMER_ACCOUNTS_ENABLED=true`, `CUSTOMER_GOOGLE_AUTH_ENABLED=true`, `CUSTOMER_EMAIL_AUTH_ENABLED=true`, `ORDER_NOTIFICATION_SECRET`, `ORDER_PUSH_PUBLIC_KEY`, `ORDER_PUSH_PRIVATE_KEY`.
2. Add Supabase Auth Redirect URLs (`https://rou7-perfumes.vercel.app/account.html` & `?mode=recovery`) and configure Google OAuth Client ID/Secret + Gmail App Password Custom SMTP (`smtp.gmail.com:465`).
3. Deploy live Vercel preview/production and test end-to-end (Google signup -> order placement -> status update inbox + push -> admin broadcast -> claim guest order -> sign out).

- [ ] **Step 5: Update `README.md` setup notes and commit**

```powershell
git add README.md
git commit -m "docs: document free Google OAuth, Gmail SMTP, and customer Web Push setup"
```
