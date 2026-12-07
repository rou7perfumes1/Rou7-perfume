# Meta Ads, Product Catalog & WhatsApp Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Connect Rou7 Perfumes to Meta Ads (Browser Pixel + deduplicated server Conversions API covering `PageView`, `ViewContent`, `AddToCart`, `InitiateCheckout`, `Search`, WhatsApp `Contact`, and server-verified `Purchase`), auto-sync products to an RSS XML Meta Catalog Feed with server-side JPEG conversion, keep WhatsApp Cloud API order confirmation intact, update CSP & Privacy copy cleanly, and expose live connection readiness + the feed URL inside `admin.html`.

**Architecture:** Postgres triggers continue calling `/api/order-notifications`, which gains a parallel Meta CAPI `Purchase` dispatch alongside Web Push, Telegram Bot, and opt-in WhatsApp Cloud API using item IDs newly projected from `rooh_claim_order_notifications`. Browser funnel tracking lives in a neutral first-party script (`store-events.js`) coordinating `fbevents.js` and `POST /api/commerce-events` via shared UUID `eventId`s (while rejecting spoofed browser `Purchase` events), and `/api/meta-catalog` (rewritten at `/catalog.xml` and `/catalog-image/:id.jpg`) streams canonical prices from `utils.js` and converts product thumbnails to 800×800 JPEGs via `sharp`.

**Tech Stack:** Supabase Postgres (`PL/pgSQL`), Vercel Serverless Node.js ESM (`sharp`, `node:crypto`, native `fetch`), Vanilla JS/HTML (`utils.js`, `store-events.js`, `app.js`, `product.js`, `store-layout.js`, `admin.html`, `admin.js`), `node --test`.

**Spec:** [2026-12-07-meta-ads-catalog-whatsapp-design.md](../specs/2026-12-07-meta-ads-catalog-whatsapp-design.md)

## Global Constraints

- Cost remains `$0 / month` for Meta Pixel, Server Conversions API (`CAPI`), Product Catalog XML Feed, JPEG image proxy (`sharp`), and WhatsApp Click Tracking (`Contact`); optional WhatsApp Business Cloud API template messaging activates only if configured via env vars.
- `Purchase` value is strictly **merchandise subtotal only** (`total` EGP, excluding 100 EGP shipping fee) across both browser Pixel and server CAPI `Purchase`, matching `AddToCart` and `InitiateCheckout`.
- Keep existing opt-in WhatsApp Cloud API order confirmation in `api/order-notifications.mjs` + `api/bosta.mjs` unchanged; add zero custom shipping-status WhatsApp templates.
- Exclude synthetic `gift_tier_2..4` items from `/catalog.xml` (only publish real shoppable `public.products` rows); preserve item `id` and optional `perfume_ids` in `rooh_claim_order_notifications`.
- Keep `/admin(.*)` and `/account.html` CSP rules locked down (`noindex`, `no-referrer`, zero Meta/third-party tracker scripts); update CSP only on wildcard storefront `/(.*)` in `vercel.json` plus `index.html` and `product.html`.
- Preserve existing `analytics.js` Supabase `traffic_events` payload contract asserted by `tests/privacy-security.test.cjs`.
- Never return `META_CAPI_TOKEN`, `META_TEST_EVENT_CODE`, `ORDER_NOTIFICATION_SECRET`, wholesale `cost_price`, `supplier_source`, or `supplier` to clients or logs.

## Review Focus

- **Spoofed `Purchase` or malformed CAPI payloads on `POST /api/commerce-events`:** Reject `Purchase` (`403 SERVER_EVENT_ONLY`), enforce allowlisted event names/URLs/cookies/`customData` keys (`422`), clamp numeric values, and ignore unknown fields (pinned in Task 2).
- **Meta upstream errors, timeouts, or missing CAPI credentials:** Upstream Graph API `4xx`/`5xx`/network errors or missing `META_CAPI_TOKEN` must never fail or delay `order-created` alerts (Web Push, Telegram, WhatsApp) or return tokens/errors to storefront browsers (pinned in Task 2).
- **Image SSRF, path traversal, or remote thumbnail decode failures in `/api/meta-catalog?image=...`:** Only resolve image paths from products currently returned by `get_public_catalog(false)`, reject `..` traversal and unallowlisted remote hosts (`redirect: 'error'`, `<= 8 MB`), return `404` on unknown product IDs, and fall back to static PNG->JPEG (`logo-light.png`) if remote image fetch/decode fails (pinned in Task 3).
- **XML injection, leaked wholesale metadata, and price parity in `/catalog.xml`:** Strictly XML-escape titles/descriptions/brands, exclude `__system_*` and `cost_price`/`supplier*`, honor `in_stock === false` or `stock_quantity <= 0` -> `out of stock`, and match `utils.js` `computeProductPrice()` Daily Spotlight pricing 1:1 (pinned in Task 3).
- **Checkout CTA->Page `InitiateCheckout` double-counting, AdBlocker `_fbp`/`_fbc` correlation, and WhatsApp navigation aborts:** Deduplicate `#checkoutButton`/`#checkoutBtn` transitions onto `index.html?page=checkout` within 15s (`1×` fire), preserve `?fbclid=` as `_fbc` + fallback `_fbp` even when `fbevents.js` is blocked, send `Contact` with `keepalive: true` on WhatsApp clicks, and queue early calls before config resolves (pinned in Task 4).

---

### Task 1: Database Item Projection, Unified Spotlight Pricing & Shared Meta CAPI Config

**Files:**
- Create: `supabase/meta-commerce-sync.sql`
- Modify: `utils.js:456-483,604-650`
- Create: `server/meta-config.mjs`
- Test: `tests/product-variants.test.cjs`, `tests/meta-integration.test.mjs`

**Interfaces:**
- Consumes: `rou7_notify.require_server(text)`, `rou7_notify.admin_push_subscriptions()`, existing `utils.js` `unpackProduct` / `computeProductPrice`
- Produces:
  - Updated Postgres RPC `public.rooh_claim_order_notifications(p_secret text, p_order text) returns jsonb` projecting `'id'` and `'perfume_ids'` on each element of `order.items`
  - `utils.js`: `resolveSpotlightTargetId(productsList, campaignData)` and updated `computeProductPrice(p, campaignData = null, sizeIndex = 0, lang = 'ar', options = {})` honoring `options.spotlightTargetId` (also exporting `unpackProduct` & `resolveSpotlightTargetId`)
  - `server/meta-config.mjs`: `META_GRAPH_VERSION`, `STORE_URL`, `metaAdsConfig(env)`, `sha256Lower(value)`, `normalizeEgyptPhone(phone)`, `splitPersonName(fullName)`, `extractCityFromAddress(address)`, `buildMetaPurchasePayload(orderNumber, order)`, `sendMetaCapiEvents(events, config, fetchImpl)`

- [ ] **Step 1: Write failing tests for unified Daily Spotlight pricing and Meta config/CAPI helpers**

In `tests/product-variants.test.cjs`, add assertions covering:
- `resolveSpotlightTargetId(productsList, campaignData)` selects explicit `spotlight_perfume_id` when available, falls back to first in-stock product when blank, and returns `''` when disabled/empty.
- `computeProductPrice(product, campaignData, 0, 'ar', { spotlightTargetId })` overrides `price` on size index `0` (or `null`) when `spotlight_price > 0 && spotlight_price < originalPrice`, recalculates `savedAmount`/`discountPercent`, and does NOT apply spotlight to non-zero size indexes (`sizeIndex = 1`).

Create `tests/meta-integration.test.mjs` and add unit tests covering `server/meta-config.mjs`:
- `metaAdsConfig(env)` validates `META_PIXEL_ID` (`/^\d{10,20}$/`), optional `META_CAPI_TOKEN` (`20..512` chars no whitespace), and optional `META_TEST_EVENT_CODE`, returning `null` for missing/invalid Pixel IDs.
- `normalizeEgyptPhone`, `splitPersonName`, `extractCityFromAddress`, and `sha256Lower` produce deterministic SHA-256 digests (`201000603308` -> lowercase hex, `'mohamed ahmed'` -> `fn`/`ln`, `'القاهرة، مدينة نصر، ...'` -> `ct` for `'القاهرة'`).
- `buildMetaPurchasePayload('RO-100001', order)` sets `event_id: 'pur_RO-100001'`, `custom_data.value` strictly equal to `order.total` (NOT adding `shipping_fee: 100`), `currency: 'EGP'`, extracts product UUIDs (expanding `perfume_ids` on legacy boxes if present, skipping empty IDs), and handles empty `items` gracefully.
- `sendMetaCapiEvents` posts to `https://graph.facebook.com/v27.0/<pixelId>/events?access_token=...`, includes `test_event_code` only when configured, and swallows upstream HTTP errors/timeouts without throwing or exposing tokens.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/product-variants.test.cjs tests/meta-integration.test.mjs`
Expected: FAIL because `resolveSpotlightTargetId` and `server/meta-config.mjs` do not exist yet.

- [ ] **Step 3: Implement `supabase/meta-commerce-sync.sql`, update `utils.js`, and implement `server/meta-config.mjs`**

1. Create `supabase/meta-commerce-sync.sql` updating `public.rooh_claim_order_notifications(p_secret text, p_order text)` inside a locked transaction (`begin; set local lock_timeout = '5s'; set local statement_timeout = '15s'; ... commit;`), adding `'id', elem ->> 'id'` and `'perfume_ids', case when jsonb_typeof(elem -> 'perfume_ids') = 'array' then elem -> 'perfume_ids' else null end` while preserving all existing `subscriptions`, `whatsapp`, `order` fields, `SECURITY DEFINER`, `set search_path = ''`, and `grant execute ... to anon`.
2. Update `utils.js` to add `resolveSpotlightTargetId`, add `options = {}` support to `computeProductPrice`, and expose `unpackProduct` and `resolveSpotlightTargetId` on both `window.RoohUtils` and `module.exports`.
3. Create `server/meta-config.mjs` exporting `META_GRAPH_VERSION = 'v27.0'`, `STORE_URL = 'https://rou7-perfumes.vercel.app'`, `metaAdsConfig`, `sha256Lower`, `normalizeEgyptPhone`, `splitPersonName`, `extractCityFromAddress`, `buildMetaPurchasePayload`, and `sendMetaCapiEvents`.

- [ ] **Step 4: Run live Supabase migration (`supabase/meta-commerce-sync.sql`) & tests**

Apply `supabase/meta-commerce-sync.sql` on Supabase (`qnqawxaktgbxewhwiikr`), verify via SQL rollback/smoke test that `rooh_claim_order_notifications` still preserves `subscriptions`/`whatsapp` and includes item `'id'`, and run Supabase `get_advisors`.
Run: `node --test tests/product-variants.test.cjs tests/meta-integration.test.mjs tests/privacy-security.test.cjs`
Expected: PASS cleanly.

- [ ] **Step 5: Commit Task 1**

```powershell
git add supabase/meta-commerce-sync.sql utils.js server/meta-config.mjs tests/product-variants.test.cjs tests/meta-integration.test.mjs
git commit -m "feat(meta): add shared Meta CAPI helpers, spotlight pricing parity, and order item id projection"
```

---

### Task 2: Storefront Commerce Events API (`/api/commerce-events`) & Verified Server `Purchase` CAPI (`/api/order-notifications`)

**Files:**
- Create: `api/commerce-events.mjs`
- Modify: `api/order-notifications.mjs:1-14,328-337,457-480`
- Test: `tests/meta-integration.test.mjs`, `tests/order-notifications.test.mjs`

**Interfaces:**
- Consumes: `metaAdsConfig`, `buildMetaPurchasePayload`, `sendMetaCapiEvents`, `sha256Lower`, `STORE_URL` from `server/meta-config.mjs`
- Produces:
  - `createCommerceEventsHandler({ env, fetchImpl, nowMs })` in `api/commerce-events.mjs` handling `GET` (public `{ enabled, pixelId, capiEnabled, currency }`) and `POST` (validating & forwarding funnel events to Meta CAPI)
  - Updated `createOrderNotificationHandler` in `api/order-notifications.mjs` dispatching CAPI `Purchase` inside `runOrder(orderNumber)` when `metaConfig?.pixelId && metaConfig?.capiToken && job.order`

- [ ] **Step 1: Write failing tests covering `/api/commerce-events` and `/api/order-notifications` `Purchase` CAPI**

In `tests/meta-integration.test.mjs`, add tests for `createCommerceEventsHandler`:
- `GET` returns `200 { enabled: true, pixelId, capiEnabled, currency: 'EGP' }` with `Cache-Control: public, max-age=300, stale-while-revalidate=60` and zero `META_CAPI_TOKEN` or `META_TEST_EVENT_CODE` exposure; returns `enabled: false` when `META_PIXEL_ID` is unset.
- **Review Focus — Spoofed `Purchase` & malformed inputs:** `POST` with `{ eventName: 'Purchase', ... }` returns `403 { code: 'SERVER_EVENT_ONLY' }` without invoking `fetchImpl`. Invalid methods return `405`; invalid JSON `400`; bad `eventId`, offsite `eventSourceUrl`, invalid `customData.value` (`-5` / `NaN`), or invalid `eventName` return `422`.
- Valid `POST` (`PageView`, `ViewContent`, `AddToCart`, `InitiateCheckout`, `Search`, `Contact`) sanitizes `_fbp`/`_fbc` from either `Cookie` header or body, strips unknown `customData` keys, keeps allowlisted path/query (`id`, `page`, `category`, `q`), attaches `client_ip_address` (`x-forwarded-for` first hop) & `client_user_agent` & hashed `country: 'eg'`, posts to Meta CAPI when `META_CAPI_TOKEN` is set, and returns `200 { ok: true, forwarded: true }`; when `META_CAPI_TOKEN` is unset or Meta returns `500`, still returns `200 { ok: true, forwarded: false }` cleanly.

In `tests/order-notifications.test.mjs`, add tests for `runOrder` CAPI `Purchase`:
- **Review Focus — CAPI isolation & deduplication:** When `META_PIXEL_ID` and `META_CAPI_TOKEN` are set, `order-created` dispatches Meta CAPI `Purchase` with `event_id: 'pur_' + orderNumber`, `value: order.total` (excluding `shipping_fee`), hashed Egyptian `ph` (`201...`), `content_ids` containing `order.items[i].id`, **in parallel** with Web Push, Telegram, and WhatsApp.
- When Meta CAPI fails (`500` or throws), `order-created` still succeeds (`200 { ok: true }`), delivers Web Push/Telegram/WhatsApp cleanly, and never leaks `META_CAPI_TOKEN`. When `META_PIXEL_ID` is unset, zero Meta requests are made and all existing tests stay green.

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test tests/meta-integration.test.mjs tests/order-notifications.test.mjs`
Expected: FAIL because `api/commerce-events.mjs` does not exist and `api/order-notifications.mjs` does not send Meta CAPI yet.

- [ ] **Step 3: Implement `api/commerce-events.mjs` and wire `runOrder` in `api/order-notifications.mjs`**

1. Create `api/commerce-events.mjs` exporting `createCommerceEventsHandler({ env = process.env, fetchImpl = globalThis.fetch, nowMs = Date.now } = {})` and default export handler. Validate `eventName` (`Set(['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Search', 'Contact'])`), reject `Purchase` with `403`, normalize `eventSourceUrl`, extract `_fbp`/`_fbc`, strictly allowlist `customData` fields (`currency: 'EGP'`, bounded `value`, `content_type`, `content_ids`, `contents`, `content_name`, `content_category`, `search_string`, `num_items`, `contact_channel`), and forward via `sendMetaCapiEvents`.
2. Update `api/order-notifications.mjs` to instantiate `metaConfig = metaAdsConfig(env)` in `createOrderNotificationHandler` and push `sendMetaCapiEvents([buildMetaPurchasePayload(orderNumber, job.order)], metaConfig, fetchImpl)` inside `runOrder(orderNumber)` when `metaConfig?.pixelId && metaConfig?.capiToken && job.order`.

- [ ] **Step 4: Run tests to verify pass**

Run: `node --test tests/meta-integration.test.mjs tests/order-notifications.test.mjs`
Expected: PASS cleanly.

- [ ] **Step 5: Commit Task 2**

```powershell
git add api/commerce-events.mjs api/order-notifications.mjs tests/meta-integration.test.mjs tests/order-notifications.test.mjs
git commit -m "feat(api): add /api/commerce-events CAPI bridge and server-verified Purchase CAPI"
```

---

### Task 3: Automated RSS XML Meta Catalog Feed & `sharp` JPEG Proxy (`/catalog.xml`, `/catalog-image/:id.jpg`)

**Files:**
- Modify: `package.json` (add `"sharp"` dependency)
- Create: `api/meta-catalog.mjs`
- Modify: `vercel.json:1-43` (rewrites `/catalog.xml`, `/catalog-image/:id.jpg`, `functions` `includeFiles: "assets/**"`, wildcard `/(.*)` CSP update)
- Test: `tests/meta-integration.test.mjs`, `tests/order-notifications.test.mjs`

**Interfaces:**
- Consumes: `constants.js`, `utils.js` (`unpackProduct`, `computeProductPrice`, `resolveSpotlightTargetId`, `sanitizeMediaUrl`, `escapeHtml`), `server/meta-config.mjs` (`STORE_URL`), Supabase RPCs (`get_public_catalog`, `get_public_config`)
- Produces:
  - `createMetaCatalogHandler({ env, fetchImpl, readLocalFile, sharpImpl, rootDir })` in `api/meta-catalog.mjs` serving RSS 2.0 XML on default `GET` and `800×800` JPEG on `GET ?image=<id>&idx=<n>`
  - `vercel.json` rewrites `{ source: '/catalog.xml', destination: '/api/meta-catalog' }` and `{ source: '/catalog-image/:id.jpg', destination: '/api/meta-catalog?image=:id' }`, plus updated wildcard `/(.*)` CSP allowing `https://connect.facebook.net` (`script-src`, `connect-src`) and `https://www.facebook.com` (`connect-src`)

- [ ] **Step 1: Install `sharp` and write failing tests for `/catalog.xml` feed, JPEG proxy, and `vercel.json` config**

Install `sharp` cleanly (`npm install sharp --save`).
In `tests/meta-integration.test.mjs`, add tests covering:
- **RSS 2.0 XML feed (`GET /api/meta-catalog`):**
  - Calls `get_public_catalog(false)` + `get_public_config('__system_announcements__')` + `get_public_config('__system_brands__')`.
  - Emits valid UTF-8 XML (`application/xml; charset=utf-8`, `Cache-Control: public, max-age=300, stale-while-revalidate=60`) containing `<g:id>`, `<g:link>`, `<g:image_link>` (`https://rou7-perfumes.vercel.app/catalog-image/<id>.jpg`), up to 4 `<g:additional_image_link>` slots, `<g:availability>` (`out of stock` when `in_stock === false` or `stock_quantity <= 0`, else `in stock`), `<g:price>`, conditional `<g:sale_price>` honoring Daily Spotlight (`spotlight_price`) identically to `utils.js`, resolved `<g:brand>`, `<g:google_product_category>`, and `<g:custom_label_0>`.
  - **Review Focus — XML escaping & zero internal/gift leakage:** Product strings with `<script>&"'` are XML-escaped cleanly; `__system_*` records and `cost_price` / `supplier_source` / `supplier` never appear; static unbuyable `gift_tier_2..4` items are never emitted.
- **JPEG image route (`GET /api/meta-catalog?image=<id>&idx=0`):**
  - **Review Focus — SSRF / traversal / decode fallback:** Unknown/missing product IDs return `404`; directory traversal `image_url` like `assets/../api/bosta.mjs` or disallowed third-party URLs (`https://evil.example/a.png`) never trigger filesystem reads outside `assets/` or network fetches and fall back to static `assets/branding/logo-light.png` JPEG; valid local `assets/products/*.webp` and allowlisted `fimgs.net`/`qnqawxaktgbxewhwiikr.supabase.co` URLs invoke `sharp` -> `800×800` JPEG (`image/jpeg`, `Cache-Control: public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800`); remote HTTP `500` or corrupt buffer cleanly falls back to `logo-light.png` JPEG rather than crashing.
- **`vercel.json` rewrites & CSP:**
  - Verify rewrites for `/catalog.xml` and `/catalog-image/:id.jpg`, `functions['api/meta-catalog.mjs'].includeFiles === 'assets/**'`, wildcard `/(.*)` CSP allows `connect.facebook.net` / `www.facebook.com`, and `/admin(.*)` + `/account.html` CSP stay untouched.

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test tests/meta-integration.test.mjs tests/order-notifications.test.mjs`
Expected: FAIL because `api/meta-catalog.mjs` and `vercel.json` updates are not implemented yet.

- [ ] **Step 3: Implement `api/meta-catalog.mjs` and update `vercel.json`**

1. Create `api/meta-catalog.mjs` importing `sharp`, `path`, `fs/promises`, `constants.js`, `utils.js`, and `STORE_URL` from `server/meta-config.mjs`. Validate catalog IDs, build XML safely with strict XML escaping (`xmlEscape`), resolve image candidates cleanly from `unpacked.images` / `product.image_url`, validate `assets/` paths strictly via `path.resolve(rootDir, cleanRelPath)` prefix check under `assets/`, allow only `https:` hosts (`qnqawxaktgbxewhwiikr.supabase.co`, `fimgs.net`, `rou7-perfumes.vercel.app`) with `redirect: 'error'`, `AbortSignal.timeout(5000)`, `8 MB` cap, and transform via `sharp` (`flatten('#ffffff').resize(800, 800, { fit: 'contain', background: '#ffffff' }).jpeg({ quality: 88 })`) with cached static PNG fallback if remote media fails.
2. Update `vercel.json` with `rewrites`, `functions`, and storefront wildcard `/(.*)` CSP update (`script-src 'self' https://connect.facebook.net;`, `connect-src 'self' https://qnqawxaktgbxewhwiikr.supabase.co https://www.facebook.com https://connect.facebook.net;`).

- [ ] **Step 4: Run tests to verify pass**

Run: `node --test tests/meta-integration.test.mjs tests/order-notifications.test.mjs`
Expected: PASS cleanly.

- [ ] **Step 5: Commit Task 3**

```powershell
git add package.json package-lock.json api/meta-catalog.mjs vercel.json tests/meta-integration.test.mjs tests/order-notifications.test.mjs
git commit -m "feat(catalog): add automated Meta XML catalog feed, sharp JPEG proxy, and storefront CSP updates"
```

---

### Task 4: Storefront Event Bridge (`store-events.js`), Funnel & WhatsApp Wiring, Privacy Copy, Admin Status UI & Docs

**Files:**
- Create: `store-events.js`
- Modify: `index.html:7,565` (CSP meta tag + load `store-events.js` defer)
- Modify: `product.html:7,400` (CSP meta tag + load `store-events.js` defer)
- Modify: `app.js:3545-3582,3718-3773,4300-4390,4627-4646,4750-4765` (unified spotlight helper + quick-add `AddToCart` + Search debounce + Checkout transition dedup + browser `Purchase` + `storePage` `PageView`)
- Modify: `product.js:354-358,635-642,1279-1285,1599-1606` (pass `spotlightTargetId` + `ViewContent` + `setActiveProduct` + `AddToCart` + `#checkoutBtn` checkout transition marker)
- Modify: `store-layout.js:99-103` (Privacy Policy disclosure)
- Modify: `admin.html:668-672` (Meta & WhatsApp integration readiness card inside `#traffic-panel`)
- Modify: `admin.js:211-265,775-835,4579-4670,4920-4960` (fetch `/api/commerce-events` & `/api/order-notifications` GET, render bilingual readiness pills + Copy Catalog URL button in `#traffic-panel`)
- Modify: `README.md` (Vercel env vars, Meta Events Manager, Commerce Catalog `/catalog.xml`, Domain Verification, and Custom Audience setup steps)
- Test: `tests/meta-integration.test.mjs`, `tests/privacy-security.test.cjs`

**Interfaces:**
- Consumes: `GET` & `POST /api/commerce-events`, `GET /api/order-notifications`, `utils.js` `computeProductPrice` / `resolveSpotlightTargetId`
- Produces:
  - `window.RoohMeta`: `{ setActiveProduct(productMeta), trackPageView(), trackViewContent(item), trackAddToCart(item), trackSearch(query), markCheckoutTransition(cartSummary), trackCheckoutPageLoad(cartSummary), trackPurchase({ orderNumber, total, items }), trackContact(meta) }`
  - Updated storefront & admin integration wiring and documentation

- [ ] **Step 1: Write failing client integration tests in `tests/meta-integration.test.mjs`**

Test `store-events.js` in a lightweight Node `vm` browser sandbox covering:
- **Review Focus — Queue flush & AdBlocker `_fbp`/`_fbc` correlation:** Calls made before `GET /api/commerce-events` finishes queue (`<= 30`) and flush with UUID `eventId`s when resolved; `?fbclid=TestClick123` initializes `_fbc = 'fb.1.<ts>.TestClick123'` and generates fallback `_fbp` sent on `POST /api/commerce-events` even when `fbevents.js` fails to load.
- **Review Focus — Single `InitiateCheckout` & WhatsApp `Contact` keepalive:** `markCheckoutTransition(summary)` followed within 15s by `trackCheckoutPageLoad(summary)` suppresses duplicate `InitiateCheckout` (`1` call total, not `2`), while direct `trackCheckoutPageLoad(summary)` after expiry or without prior transition fires `1` call. Clicking `#whatsappFloat` or `#pdpWaBtn` triggers delegated `Contact` with `keepalive: true` and `contact_channel: 'whatsapp'` plus active PDP `content_ids` when set.
- Browser `trackPurchase` calls `fbq('track', 'Purchase', { value: subtotal, currency: 'EGP', ... }, { eventID: 'pur_RO-...' })` and NEVER calls `POST /api/commerce-events`.
- CSP symmetry assertion: `<meta http-equiv="Content-Security-Policy">` in `index.html` and `product.html` matches `vercel.json` `/(.*)` `script-src` and `connect-src`, and `analytics.js` continues passing `tests/privacy-security.test.cjs` unchanged.

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test tests/meta-integration.test.mjs tests/privacy-security.test.cjs`
Expected: FAIL because `store-events.js` and storefront CSP/HTML wiring do not exist yet.

- [ ] **Step 3: Implement `store-events.js` and wire `index.html`, `product.html`, `app.js`, `product.js`, `store-layout.js`, `admin.html`, `admin.js`, and `README.md`**

1. Create `store-events.js` (`window.RoohMeta`) implementing config loading, `fbevents.js` bootstrap (`fbq.disablePushState = true`), `_fbc`/`_fbp` persistence, bounded event queue (`max 30`), `keepalive: true` POST to `/api/commerce-events`, `15s` `sessionStorage` checkout dedup (`markCheckoutTransition` / `trackCheckoutPageLoad`), delegated WhatsApp click tracking (`Contact`), and browser-only `Purchase` (`eventID = 'pur_' + orderNumber`). Skip cleanly on `?layout-preview` or `/admin`.
2. Update `index.html` and `product.html` `<meta http-equiv="Content-Security-Policy">` symmetrically with `vercel.json` `/(.*)` and add `<script src="store-events.js" defer></script>` before `app.js` / `product.js`.
3. Update `product.js` to pass `{ spotlightTargetId: window.RoohUtils?.resolveSpotlightTargetId?.(allProducts, campaignSettings) }` in `computeProductPrice`, set active product & fire `RoohMeta?.trackViewContent(...)` on product render, fire `RoohMeta?.trackAddToCart(...)` in `addToCart()`, and fire `RoohMeta?.markCheckoutTransition(...)` in `#checkoutBtn`.
4. Update `app.js` to use unified `resolveSpotlightTargetId` + `computeProductPrice` in `resolveCartItemPricing`, fire `RoohAnalytics?.trackAddToCart(...)` + `RoohMeta?.trackAddToCart(...)` inside `addToCart()` (covering all quick-add triggers), fire debounced `RoohMeta?.trackSearch(val)` (`800ms`, `>= 2` chars, plus Enter), `RoohMeta?.markCheckoutTransition(...)` on `#checkoutButton`, `RoohMeta?.trackCheckoutPageLoad(...)` on `storePage === 'checkout'`, and `RoohMeta?.trackPurchase({ orderNumber, total: Number(serverOrder.total || 0), items: orderItems })` on confirmed order placement.
5. Update `store-layout.js` `policies-privacy` with clean bilingual Meta Pixel/CAPI + WhatsApp usage copy.
6. Update `admin.html` & `admin.js` inside `#traffic-panel` to render a compact read-only Meta & WhatsApp readiness status strip + Copy Catalog URL button (`https://rou7-perfumes.vercel.app/catalog.xml`), preserving `admin.js` bilingual toggle and `escapeHtml` safety.
7. Update `README.md` with clear setup steps for `META_PIXEL_ID`, `META_CAPI_TOKEN`, `META_TEST_EVENT_CODE`, Meta Commerce Catalog URL (`/catalog.xml`), Domain Verification, and Custom Retargeting Audiences.

- [ ] **Step 4: Run full test suite & review git diff**

Run: `node --test tests\*.test.*`
Expected: 100% passing (0 failed, 0 skipped), including `tests/privacy-security.test.cjs`, `tests/product-variants.test.cjs`, `tests/order-notifications.test.mjs`, and `tests/meta-integration.test.mjs`.

- [ ] **Step 5: Commit Task 4 & final whole-branch verification**

```powershell
git add store-events.js index.html product.html app.js product.js store-layout.js admin.html admin.js README.md tests/meta-integration.test.mjs
git commit -m "feat(meta): wire storefront Meta Pixel/CAPI events, WhatsApp Contact tracking, privacy copy, and admin status"
```
