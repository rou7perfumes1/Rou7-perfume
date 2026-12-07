# Meta Ads, Product Catalog & WhatsApp Integration Design (`Option 2`)

**Date:** 2026-12-07  
**Project:** Rou7 Perfumes (`https://rou7-perfumes.vercel.app`, Supabase `qnqawxaktgbxewhwiikr`)  
**Selected Approach:** Option 2 — Full Funnel Meta Pixel + Deduplicated Conversions API (`CAPI`) + Automated Meta Commerce Product Catalog Feed + Storefront WhatsApp Tracking & Commerce Sync (keeping built-in WhatsApp Cloud API order confirmation ready via env vars, without adding custom shipping-status WhatsApp templates).  
**Cost Tier:** `$0 / month` for Meta Pixel, CAPI, Commerce Catalog Feed, Automatic JPEG Catalog Image Proxy, and WhatsApp Click Tracking (`Contact`); optional Meta WhatsApp Cloud API order confirmation incurs Meta Utility message charges only if explicitly configured later.

---

## 1. Intent & Goals

Give Meta Ads & Meta Commerce full-funnel visibility across the storefront and WhatsApp touchpoints so the owner can build retargeting audiences (visitors, fragrance viewers, cart abandoners from both PDP and homepage quick-add, checkout abandoners, and WhatsApp clickers), **exclude completed purchasers**, optimize Conversion / Click-to-WhatsApp ads, and sync inventory automatically into Facebook Shop, Instagram Shop, Dynamic Product Ads (DPA), and WhatsApp Business Catalog.

1. **Dual Storefront Funnel Tracking (`Pixel` + Server `CAPI` with `event_id` deduplication):**
   - `PageView`: Every visit on `index.html` and `product.html` (including SPA view transitions in `index.html?page=...`).
   - `ViewContent`: On `product.html` load (`product.js`) with fragrance UUID (`content_ids`), title, category, and authoritative EGP price (including Daily Spotlight pricing when active).
   - `AddToCart`: Across **all** add-to-cart entry points — `product.js` `addToCart()` **and** `app.js` `addToCart()` (home cards, collection grid, scent quiz recommendations, trending slider, fragrance spotlight, plus Gift Boxes stored as standard catalog rows).
   - `InitiateCheckout`: Fired **once** per checkout entry/transition (deduplicated across cart-drawer `#checkoutButton`/`#checkoutBtn` click and `index.html?page=checkout` load via short-lived `sessionStorage` token) with full cart `content_ids`, `contents`, `value`, and `num_items`.
   - `Search`: Debounced storefront search in `#searchInput` / `#productHeaderSearch` (`>= 2` chars or Enter submission).
   - `Contact`: Capturing clicks on **all** WhatsApp entry points (`#whatsappFloat`, `#pdpWaBtn`, `#whatsappOrderBtn`, `#btnCustomPerfumeOrder`, footer WhatsApp links, and any `wa.me` / `api.whatsapp.com/send` anchor) via `keepalive: true` so Meta receives Click-to-WhatsApp attribution alongside product context (`content_name`, `content_ids`, `value` when clicked from a PDP).
   - `Purchase`: **Server-authoritative** via Supabase Postgres trigger -> `/api/order-notifications` (`runOrder`) sending Meta CAPI `Purchase` with **merchandise subtotal** (`order_row.total` EGP, excluding 100 EGP shipping fee — matching `AddToCart` and `InitiateCheckout`), normalized SHA-256 `ph` (`201xxxxxxxxx`), `fn`/`ln`, `ct`, `country: 'eg'`, and deterministic `event_id = 'pur_' + order_number`, paired with browser Pixel `fbq('track', 'Purchase', ..., { eventID: 'pur_' + order_number })` in `app.js` for zero-drop iOS/AdBlocker reporting and zero duplicate counting.
2. **Automated Meta Commerce Product Catalog Feed & JPEG Image Pipeline (`/catalog.xml` & `/catalog-image/:id.jpg`):**
   - Live RSS 2.0 XML (`xmlns:g="http://base.google.com/ns/1.0"`) feed projecting `get_public_catalog(false)`, `__system_announcements__` campaign pricing (including Daily Spotlight deal), and `__system_brands__` cleanly — reflecting discounts and `in stock` / `out of stock` status automatically.
   - Automatic server-side image conversion (`sharp`) inside `api/meta-catalog.mjs` serving clean `800x800` JPEG images at `/catalog-image/:id.jpg` (`rewrite -> /api/meta-catalog?image=:id`) for all existing `.webp`/`.avif` and external perfume images, while keeping fast `.webp` assets on the storefront for shoppers.
3. **Domain Verification, Strict Security & Privacy Compliance:**
   - Selective CSP update in `vercel.json` (`/(.*)`), `index.html`, and `product.html` for Meta (`https://connect.facebook.net`, `https://www.facebook.com`), leaving `admin.html` and `account.html` strictly locked down without third-party trackers.
   - Domain verification readiness via DNS `TXT` or static `facebook-domain-verification` HTML/meta entry once provided by owner.
   - Clear bilingual Privacy Policy disclosure in `store-layout.js` (`policies-privacy`).
4. **Live Status Visibility & Setup Docs (`admin.html`, `admin.js`, `README.md`):**
   - Lightweight Meta & WhatsApp readiness status widget inside `#traffic-panel` of `admin.html` with 1-click copyable Meta Catalog Feed URL (`https://rou7-perfumes.vercel.app/catalog.xml`).

### Non-Goals & Anti-Goals

- **No extra paid WhatsApp template flows now:** Keep the existing opt-in WhatsApp order confirmation in `api/order-notifications.mjs` + `api/bosta.mjs` unchanged; do **not** build automated shipping-status or Bosta-webhook WhatsApp templates right now.
- **No synthetic/unbuyable gift tiers (`gift_tier_2..4`) in `/catalog.xml`:** Storefront has no custom gift-box tier builder UI; gift boxes managed in `admin.html` (`#prodCustomBox`) are real catalog rows with UUIDs and appear naturally in `/catalog.xml`.
- **No third-party scripts inside `admin.html` or `account.html`:** Admin and Customer Auth pages preserve their strict `noindex`, `no-referrer`, locked CSP rules.
- **Never trust unverified browser `Purchase` events on the server:** `POST /api/commerce-events` rejects `Purchase` (`403`) so fake HTTP requests cannot poison ROAS; only server-confirmed orders via `rooh_claim_order_notifications` fire CAPI `Purchase`.
- **Never disturb existing `analytics.js` Supabase `traffic_events` payload invariants** asserted by `tests/privacy-security.test.cjs`.
- **Never expose `META_CAPI_TOKEN`, `META_TEST_EVENT_CODE`, `ORDER_NOTIFICATION_SECRET`, wholesale costs, or supplier fields** to public responses or client JS.

---

## 2. Approaches Considered

1. **Option 1 — Full Ecosystem + Extended Automated WhatsApp Shipping/Status Templates:**
   - Includes everything in Option 2 plus new database triggers, admin settings, and Meta Utility templates to push Bosta shipping/tracking notifications on WhatsApp.
   - *Trade-off:* Higher complexity before WhatsApp Business Cloud API & template approvals are even set up, and creates recurring per-message template costs without an automated Bosta courier webhook.
2. **Option 2 — Full Meta Funnel (Pixel + Server CAPI) + Automated Catalog Feed + WhatsApp Tracking & Commerce Ready *(Selected)*:**
   - Combines browser `fbq` + deduplicated server Conversions API (`event_id`) + RSS XML Meta Catalog Feed with automatic `sharp` `800x800` JPEG conversion (powering FB/IG Shop, WhatsApp Business Catalog, and DPA) + WhatsApp `Contact` tracking + keeps existing server WhatsApp Order Confirmation intact.
   - *Trade-off:* Adds `sharp` dependency for automatic server-side JPEG feed thumbnails so all 38 existing `.webp`/`.avif` products and future uploads pass Meta Commerce validation with zero manual re-uploading or storefront slowdown.
3. **Option 3 — Browser Pixel Only + Static Catalog Assets (No Server CAPI / No `sharp` Proxy):**
   - Only requires `META_PIXEL_ID`, no `META_CAPI_TOKEN` and no server image conversion.
   - *Trade-off:* Drops 20–40% of iPhone/AdBlocker checkout, cart, and purchase signals, and fails Meta Commerce ingestion on existing `.webp`/`.avif` and `375x500` external thumbnails unless manually replaced.

---

## 3. Confirmed Decisions & Engineering Calls

### User Decisions Confirmed
- **Catalog Images (`Q1`):** Use automatic server-side `sharp` conversion (`/catalog-image/:id.jpg` -> `800x800` JPEG) for Meta Commerce feeds while keeping `.webp` fast for shoppers on the storefront.
- **Purchase Value (`Q2`):** Track **merchandise subtotal only** (`total`, excluding the 100 EGP Bosta shipping fee) in both browser Pixel and server CAPI `Purchase`, matching `AddToCart` and `InitiateCheckout` identically across Bosta auto-checkout and fallback RPC orders.

### Engineering Calls Made (Open for Quick Review)
- **Daily Spotlight Pricing Parity (`Q3` — Our Call):** Unify Daily Spotlight (`spotlight_perfume_id`, `spotlight_price`, `spotlight_active`, defaulting to first in-stock product when `spotlight_perfume_id` is blank) directly into `utils.js` `computeProductPrice()` so `product.html` (`ViewContent` & UI price), `app.js`, `/catalog.xml` (`<g:sale_price>`), and `create_public_order` SQL all report the exact same active EGP price with zero Meta price-mismatch rejections.
- **Real Shoppable Products Only in Catalog Feed (`Q4` — Our Call):** Omit synthetic `gift_tier_2..4` items from `/catalog.xml` because no custom-box tier builder exists on the storefront; real gift boxes added via `admin.html` (`#prodCustomBox`) have standard UUIDs and sync automatically. Update `rooh_claim_order_notifications` to project `'id'` and optional `'perfume_ids'` on order items so `buildMetaPurchasePayload` maps real UUIDs cleanly (`perfume_ids` if ever present on custom boxes, otherwise item `id`).
- **`InitiateCheckout` Single-Fire Deduplication (`Q5` — Our Call):** Store a short-lived (`15s` TTL) pending `{ eventId, ts }` token in `sessionStorage` when clicking `#checkoutButton` / `#checkoutBtn`; when `index.html?page=checkout` mounts within that window, reuse/consume or suppress duplicate firing so transitioning from cart drawer to checkout counts **1×**, never `2×`. Direct navigation to `index.html?page=checkout` still fires `InitiateCheckout` cleanly.

---

## 4. Architecture & Data Flow

Adding `api/commerce-events.mjs` and `api/meta-catalog.mjs` brings total Vercel serverless functions to **5** (`bosta.mjs`, `customer-accounts.mjs`, `order-notifications.mjs`, `commerce-events.mjs`, `meta-catalog.mjs`), safely within Vercel Hobby's 12-function limit.

```text
Browser Storefront (index.html, product.html)
  ├─ store-events.js (first-party filename avoids AdBlocker easy-list collisions)
  │    ├─ Fetches GET /api/commerce-events -> { enabled, pixelId, capiEnabled, currency }
  │    ├─ Loads connect.facebook.net/en_US/fbevents.js if enabled
  │    ├─ Preserves _fbc (from ?fbclid=...) & _fbp across session/first-party cookie
  │    └─ On PageView / ViewContent / AddToCart / InitiateCheckout / Search / Contact:
  │         ├─ Calls fbq('track', eventName, params, { eventID })
  │         └─ Calls POST /api/commerce-events (keepalive) -> Meta Graph CAPI (same event_id)
  │
  └─ On Checkout Success (serverOrder returned in app.js):
       └─ Calls fbq('track', 'Purchase', { value: total }, { eventID: 'pur_' + order_number })

Server Order Trigger (Postgres public.orders INSERT -> /api/order-notifications)
  └─ runOrder(orderNumber) claims job via rooh_claim_order_notifications (includes item ids)
       ├─ Existing: Admin Web Push + Telegram Bot + opt-in WhatsApp Order Confirmation
       └─ New task: Meta Graph CAPI Purchase (event_id = 'pur_' + order_number, value = total, hashed ph/fn/ln/ct/country)

Meta Commerce Manager (Scheduled Daily/Hourly Fetch)
  ├─ GET /catalog.xml (rewritten -> /api/meta-catalog)
  │    ├─ Fetches Supabase RPC get_public_catalog(false) + public config (__system_announcements__, __system_brands__)
  │    └─ Streams RSS 2.0 XML product items with <g:image_link> pointing to /catalog-image/<id>.jpg
  └─ GET /catalog-image/<id>.jpg (rewritten -> /api/meta-catalog?image=<id>)
       ├─ Validates <id> exists in get_public_catalog(false) (zero open-proxy SSRF)
       ├─ Reads local assets/ via fs or fetches allowlisted HTTPS host (fimgs.net / Supabase public bucket)
       └─ Normalizes to 800x800 white-padded JPEG via sharp (24h CDN Cache-Control)
```

---

## 5. Database, Shared Modules & Backend Specs

### 5.1 Database Migration (`supabase/meta-commerce-sync.sql`)
- Upgrade `public.rooh_claim_order_notifications(p_secret text, p_order text)` preserving exact signature, `SECURITY DEFINER`, `set search_path = ''`, `rou7_notify.require_server(p_secret)`, existing `subscriptions`, `whatsapp`, and `order` keys:
  - Extend `order_items` projection in `order.items` to include:
    - `'id', elem ->> 'id'`
    - `'perfume_ids', case when jsonb_typeof(elem -> 'perfume_ids') = 'array' then elem -> 'perfume_ids' else null end`
  - **Backward-compatibility:** Existing test fixtures/rows lacking `id` continue working cleanly without altering table schemas.

### 5.2 Shared Pricing Utility (`utils.js`)
- Extract/unify Daily Spotlight pricing cleanly inside `utils.js` `computeProductPrice(p, campaignData = null, sizeIndex = 0, lang = 'ar', options = {})`:
  - Resolves `spotlightTargetId = options.spotlightTargetId ?? campaignData?.spotlight_perfume_id ?? ''`.
  - When `campaignData?.spotlight_active !== false`, `String(p.id) === String(spotlightTargetId)` (non-empty), `sizeIndex === 0` (or `null`), and numeric `spotlight_price > 0 && spotlight_price < originalPrice`: applies `spotlight_price` consistently as effective `price` (`hasDiscount = true`, recalculated `savedAmount` and `discountPercent`).
- Export `unpackProduct` in `utils.js` `module.exports` alongside `computeProductPrice`, `escapeHtml`, `sanitizeMediaUrl` so `api/meta-catalog.mjs`, `app.js`, and `product.js` share one canonical pricing & metadata parser.
- Update `product.js` & `app.js` callers to pass `{ spotlightTargetId }` into `computeProductPrice(...)`, removing the duplicate manual spotlight override block in `app.js` (`lines 3572-3579`).

### 5.3 Shared Meta Config & CAPI Helpers (`server/meta-config.mjs`)
- Constants: `META_GRAPH_VERSION = 'v27.0'`, `STORE_URL = 'https://rou7-perfumes.vercel.app'`.
- `metaAdsConfig(env)`: validates `META_PIXEL_ID` (`/^\d{10,20}$/`), optional `META_CAPI_TOKEN` (`trimmed length >= 20 && <= 512`, no whitespace/newlines), optional `META_TEST_EVENT_CODE` (`/^[A-Za-z0-9_-]{4,64}$/`). Returns `{ pixelId, capiToken, testEventCode }` or `null`.
- Hashing & Normalization:
  - `sha256Lower(value)`: trims, lowercases, returns SHA-256 hex digest (`null` if empty).
  - `normalizeEgyptPhone(phone)`: converts `01[0125]xxxxxxxx` -> `201[0125]xxxxxxxx` (`null` if invalid).
  - `splitPersonName(fullName)`: extracts normalized first (`fn`) & last (`ln`, when >= 2 tokens) tokens.
  - `extractCityFromAddress(address)`: extracts normalized governorate token before first Arabic/ASCII comma (`،` / `,`) stripping spaces/punctuation for Meta `ct` matching.
- `buildMetaPurchasePayload(orderNumber, order)`:
  - Builds CAPI `Purchase` payload:
    - `event_name: 'Purchase'`
    - `event_id: 'pur_' + orderNumber`
    - `event_time`: unix seconds derived from `order.created_at` clamped within Meta's `[now - 7 days, now + 60s]` window.
    - `action_source: 'website'`, `event_source_url: '${STORE_URL}/index.html?page=checkout'`
    - `user_data`: hashed `country: 'eg'`, `ph`, `fn`, `ln`, `ct`
    - `custom_data`: `{ currency: 'EGP', value: Number(Number(order.total || 0).toFixed(2)), content_type: 'product', content_ids, contents, num_items, order_id: orderNumber }` (merchandise subtotal only, matching `AddToCart`/`InitiateCheckout`; if an item has `is_custom_box && Array.isArray(perfume_ids)`, expand `content_ids` with valid non-empty UUIDs or fall back to item `id`).
- `sendMetaCapiEvents(events, config, fetchImpl)`: posts `{ data: events, ...(config.testEventCode ? { test_event_code: config.testEventCode } : {}) }` to `https://graph.facebook.com/v27.0/${config.pixelId}/events?access_token=${encodeURIComponent(config.capiToken)}` with `AbortSignal.timeout(4500)`, never throwing upstream HTTP secrets into logs or client responses.

### 5.4 `api/commerce-events.mjs`
- **`GET /api/commerce-events`:**
  - Returns `200 { enabled: Boolean(cfg?.pixelId), pixelId: cfg?.pixelId || '', capiEnabled: Boolean(cfg?.pixelId && cfg?.capiToken), currency: 'EGP' }` with `Cache-Control: public, max-age=300, stale-while-revalidate=60` (zero tokens/test codes exposed).
- **`POST /api/commerce-events`:**
  - Allowlisted events: `PageView`, `ViewContent`, `AddToCart`, `InitiateCheckout`, `Search`, `Contact`. Rejects `Purchase` with `403 { code: 'SERVER_EVENT_ONLY' }`. Rejects invalid HTTP methods (`405`), bad JSON (`400`), or invalid payloads (`422`).
  - Sanitizes `eventId` (`/^[A-Za-z0-9_-]{8,80}$/`), reconstructs/validates `eventSourceUrl` against `https://rou7-perfumes.vercel.app` (keeping safe path + allowlisted params `page`, `id`, `category`, `q`), reads `_fbp` (`/^fb\.[0-9]+\.[0-9]+\.[A-Za-z0-9_-]{1,64}$/`) & `_fbc` (`/^fb\.[0-9]+\.[0-9]+\.[A-Za-z0-9._-]{1,256}$/`) from cookie or payload, extracts client IP (`x-forwarded-for`) & `user-agent`, and strictly filters `customData` (`currency: 'EGP'`, bounded `value`, `content_type`, `content_ids`, `contents`, `content_name`, `content_category`, `search_string`, `num_items`, `contact_channel`).
  - Forwards to `sendMetaCapiEvents` when `pixelId && capiToken` are configured and returns `200 { ok: true, forwarded }`.

### 5.5 `api/order-notifications.mjs` (`Purchase` CAPI Task)
- Inside `runOrder(orderNumber)`: if `metaAdsConfig(env)` has `pixelId && capiToken` and `job.order` is present, push `sendMetaCapiEvents([buildMetaPurchasePayload(orderNumber, job.order)], metaCfg, fetchImpl)` into `Promise.allSettled(tasks)` alongside Web Push, Telegram Bot, and opt-in WhatsApp Cloud API confirmation.

### 5.6 `api/meta-catalog.mjs` & `sharp` JPEG Proxy (`package.json`)
- Add `"sharp"` dependency in `package.json`.
- **Route 1 (`GET /api/meta-catalog` — served publicly at `/catalog.xml`):**
  - Fetches `get_public_catalog(false)`, `__system_announcements__`, and `__system_brands__` via `Promise.all` (`5000ms` timeout).
  - Resolves `spotlightTargetId` identically to `create_public_order` (`campaign.spotlight_perfume_id || firstAvailable.id`).
  - Emits valid UTF-8 RSS 2.0 XML (`xmlns:g="http://base.google.com/ns/1.0"`, `Cache-Control: public, max-age=300, stale-while-revalidate=60`) for every public non-system product:
    - `<g:id>`: `${product.id}`
    - `<g:title>`: Arabic + Latin name (`<= 150` chars)
    - `<g:description>`: clean plain description/notes (`<= 5000` chars)
    - `<g:link>`: `https://rou7-perfumes.vercel.app/product.html?id=${encodeURIComponent(product.id)}`
    - `<g:image_link>`: `https://rou7-perfumes.vercel.app/catalog-image/${encodeURIComponent(product.id)}.jpg` when product has any valid local `assets/...` or HTTPS image URL (or direct static `https://rou7-perfumes.vercel.app/assets/branding/logo-light.png` fallback if empty)
    - `<g:additional_image_link>`: up to 4 additional gallery slots (`/catalog-image/${id}.jpg?idx=${n}`) when extra valid images exist
    - `<g:availability>`: `out of stock` if `product.in_stock === false` or numeric `stock_quantity <= 0`; else `in stock`
    - `<g:condition>`: `new`
    - `<g:price>`: `${originalPrice.toFixed(2)} EGP`
    - `<g:sale_price>` (when `pricing.hasDiscount && pricing.price > 0 && pricing.price < originalPrice`): `${pricing.price.toFixed(2)} EGP`
    - `<g:brand>`: resolved brand label (`brands` lookup fallback to `unpacked.brand || 'رُوح | Rou7 Perfume'`)
    - `<g:google_product_category>`: `Health & Beauty > Personal Care > Cosmetics > Perfume & Cologne`
    - `<g:custom_label_0>`: normalized category (`men` | `women` | `unisex` | `gifts`)
- **Route 2 (`GET /api/meta-catalog?image=<id>&idx=<n>` — served publicly at `/catalog-image/:id.jpg`):**
  - Validates `<id>` matches UUID (or existing catalog product ID) and looks up the image ONLY from `get_public_catalog(false)` (`idx` bounded `0..4`) — zero open-proxy SSRF.
  - Resolves image bytes securely:
    - If `assets/...`: tries safe local filesystem read under `path.join(process.cwd(), relPath)` (rejecting `..` traversal) with HTTPS fetch fallback to `https://rou7-perfumes.vercel.app/${relPath}`.
    - If `https://...`: allows only allowlisted public media hosts (`qnqawxaktgbxewhwiikr.supabase.co`, `fimgs.net`, `rou7-perfumes.vercel.app`) via `redirect: 'error'`, `AbortSignal.timeout(5000)`, max `8 MB` byte cap!
  - Converts via `sharp(buffer).flatten({ background: '#ffffff' }).resize(800, 800, { fit: 'contain', background: '#ffffff' }).jpeg({ quality: 88 }).toBuffer()` and responds with `Content-Type: image/jpeg` and `Cache-Control: public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800`.
  - If an upstream fetch/decode fails unexpectedly, returns safe static fallback JPEG generated once from local `assets/branding/logo-light.png` (or `502`/`404` only if product ID itself does not exist in catalog).

---

## 6. Storefront Client, CSP, Privacy & Admin UI Specs

### 6.1 CSP, Rewrites & HTML (`vercel.json`, `index.html`, `product.html`)
- **`vercel.json`:**
  - Add clean rewrites:
    - `{ "source": "/catalog.xml", "destination": "/api/meta-catalog" }`
    - `{ "source": "/catalog-image/:id.jpg", "destination": "/api/meta-catalog?image=:id" }`
  - Update ONLY wildcard `/(.*)` CSP:
    - `script-src 'self' https://connect.facebook.net;`
    - `connect-src 'self' https://qnqawxaktgbxewhwiikr.supabase.co https://www.facebook.com https://connect.facebook.net;`
  - Leave `/admin(.*)` and `/account.html` CSP rules unchanged.
- **`index.html` & `product.html`:**
  - Update `<meta http-equiv="Content-Security-Policy">` symmetrically to match `vercel.json` `/(.*)`.
  - Load `<script src="store-events.js" defer></script>` before `app.js` / `product.js`.

### 6.2 Client Event Bridge (`store-events.js`) & Storefront Wiring (`app.js`, `product.js`)
- **`store-events.js` (`window.RoohMeta`):**
  - Skips cleanly on `?layout-preview` or `/admin`.
  - Initializes lazily from `GET /api/commerce-events`; buffers early events (`max 30`) so initial `PageView`/`ViewContent` fire as soon as config resolves.
  - Parses `?fbclid=` into first-party `_fbc` cookie/memory (`fb.1.<ts>.<fbclid>`) and maintains `_fbp` (`SameSite=Lax; Secure`) so CAPI still correlates events reliably if third-party `fbevents.js` is blocked.
  - Injects `https://connect.facebook.net/en_US/fbevents.js` (`fbq.disablePushState = true`) when `enabled && pixelId`.
  - Fires dual `fbq('track', ...)` + `POST /api/commerce-events` (`keepalive: true`) with shared UUIDv4 `eventId` across `PageView`, `ViewContent`, `AddToCart`, `InitiateCheckout`, `Search`, `Contact`.
  - Deduplicates `InitiateCheckout`: provides `markCheckoutTransition(payload)` (stores `{ eventId, ts }` in `sessionStorage` with `15s` TTL) and `trackCheckoutPageLoad(payload)` (reuses pending token if within TTL without double-firing `InitiateCheckout`; fires normally on direct visits to `?page=checkout`).
  - Delegated `document` click listener matching WhatsApp links (`#whatsappFloat`, `#pdpWaBtn`, `#whatsappOrderBtn`, `#btnCustomPerfumeOrder`, `a[href*="wa.me/"]`, `a[href*="api.whatsapp.com/"]`) firing `Contact` (`contact_channel: 'whatsapp'`) with PDP product details when available (`keepalive: true`).
  - Fires browser-only `Purchase` (`eventID = 'pur_' + orderNumber`, `value = merchandise subtotal`) when `trackPurchase` is called on order confirmation.
- **`product.js`:**
  - Pass `{ spotlightTargetId }` (derived from loaded `__system_announcements__` + `allProducts`) into `computeProductPrice(...)` so Daily Spotlight pricing renders consistently with homepage & checkout.
  - Trigger `RoohMeta?.trackViewContent(...)` on product load (with `window.RoohMeta?.setActiveProduct(...)` so PDP WhatsApp clicks include product metadata), `RoohMeta?.trackAddToCart(...)` in `addToCart()`, and `RoohMeta?.markCheckoutTransition(...)` on `#checkoutBtn` click.
- **`app.js`:**
  - Replace inline spotlight price override with unified `computeProductPrice(..., { spotlightTargetId })`.
  - Wire `RoohAnalytics?.trackAddToCart(...)` + `RoohMeta?.trackAddToCart(...)` inside `app.js`'s `addToCart()` (covering all quick-adds from home/collection/trending/quiz/spotlight!).
  - Wire `RoohMeta?.trackSearch(...)` (800ms debounced `>= 2` chars + Enter submission), `RoohMeta?.markCheckoutTransition(...)` on `#checkoutButton`, `RoohMeta?.trackCheckoutPageLoad(...)` on `storePage === 'checkout'`, and `RoohMeta?.trackPurchase({ orderNumber, total: Number(serverOrder.total || 0), items: orderItems })` on confirmed order creation (merchandise subtotal only!).
- **`analytics.js`:** Left structurally untouched so `tests/privacy-security.test.cjs` continues passing identically.

### 6.3 Privacy Copy & Admin Status (`store-layout.js`, `admin.html`, `admin.js`)
- **`store-layout.js` (`policies-privacy`):** Append bilingual explanation covering Meta Pixel / Conversions API ad attribution and WhatsApp contact/order confirmation handling.
- **`admin.html` & `admin.js` (`#traffic-panel`):** Render read-only **Meta & WhatsApp Integration** status bar showing live readiness (`Meta Pixel`, `Conversions API`, `WhatsApp Cloud API`) and a 1-click Copy button for `https://rou7-perfumes.vercel.app/catalog.xml`.

---

## 7. Verification & Rollout Plan (Post-Approval)

1. Install `sharp` (`package.json`), write TDD tests (`tests/meta-integration.test.mjs`) covering config validation, Egyptian phone/name/city SHA-256 hashing, CAPI `Purchase` deduplication, `commerce-events` security & `403` `Purchase` rejection, RSS XML catalog & `sharp` JPEG proxy SSRF guards + price parity (including Daily Spotlight), CSP/rewrite checks, and client queue/dedup/WhatsApp delegation.
2. Run full test suite (`node --test tests\*.test.*`) and verify 100% pass.
3. Apply `supabase/meta-commerce-sync.sql` cleanly on Supabase (`qnqawxaktgbxewhwiikr`) + run security/performance advisors.
4. Commit & push `codex/rou7-release-preview` -> verify Vercel production build (`READY`) and smoke-test `/catalog.xml`, `/catalog-image/<id>.jpg`, and `/api/commerce-events`.
5. Guide user step-by-step in Arabic to configure `META_PIXEL_ID`, `META_CAPI_TOKEN`, optional `META_TEST_EVENT_CODE`, paste `https://rou7-perfumes.vercel.app/catalog.xml` in Meta Commerce Manager, verify domain ownership, create the **Abandoned `AddToCart` (Exclude `Purchase`)** Custom Audience, and activate optional `WHATSAPP_ACCESS_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_ORDER_TEMPLATE` whenever ready.
