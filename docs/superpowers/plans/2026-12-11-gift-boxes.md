# Gift Boxes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A product can be a box (sealed box + pieces sold alone after the admin opens a box), separate from perfumes in the store and the admin.

**Architecture:** A box is one product (`notes.product_type = 'box'`). Its `notes.sizes` holds one entry `kind: 'box'` (first) and one entry per piece `kind: 'piece'`; the existing trigger turns them into `product_variants`. A new `loose_qty` column counts opened pieces. A DB helper `rou7_refresh_box` sets each box/piece variant `active` only when it can be sold (sealed boxes > 0 / loose pieces > 0 and a price), and `products.in_stock` when anything is sellable. Store, cart and `create_public_order` keep working unchanged because they already sell only active variants by label.

**Tech Stack:** Postgres (Supabase migrations + rollback), static JS (admin, store), node:test.

**Spec:** `docs/superpowers/specs/2026-12-10-gift-boxes-design.md`

## Global Constraints

- Every DB change: one migration + `supabase/rollback/<name>.down.sql`. Prod apply only after asking.
- Every new Arabic admin string gets an English entry in `admin/i18n-en.js` (no duplicate keys).
- Perfume products (no `product_type`) behave exactly as before.
- Cache-bust `?v=` of every changed JS/CSS file.

## Changes vs spec (my calls)

- No `box_slot` column: pieces keep the order of `notes.sizes`.
- Availability is the variant `status` (set by `rou7_refresh_box`), not a new catalog field, so `get_public_catalog`, `create_public_order` and the Meta feed need no rewrite. Meta feed only adds `kind <> 'piece'`.
- For a box product the store ignores `notes.stock_quantity` (the box variant is hidden at 0 and the DB refuses a short sale).

## Review Focus

1. Last sealed box opened: pieces must stay sellable (product `in_stock` stays true).
2. Box sold out, pieces left: box card links to the product page, no "نفد" badge.
3. Cancelled order with a piece: piece goes back to `loose_qty`, not to sealed boxes.
4. Piece with no price: listed "مش متاحة لوحدها", never orderable.
5. Admin save of a box product must not overwrite the status the DB set.

---

### Task 1: DB migration `20261211010000_gift_boxes.sql`

**Files:** Create `supabase/migrations/20261211010000_gift_boxes.sql`, `supabase/rollback/20261211010000_gift_boxes.down.sql`, test `tests/db-boxes.test.mjs` (same harness as `tests/db-phase3.test.mjs`).

- [ ] `product_variants.kind` check adds `box`, `piece`; `loose_qty int not null default 0 check (loose_qty >= 0)`.
- [ ] `rou7_sync_product_variants`: a `piece` with empty price gets price 0.
- [ ] `rou7_refresh_box(p_product_id uuid)`: no-op unless box; sets statuses and `in_stock`. Called from `rou7_products_variants_trigger` after sync.
- [ ] `rou7_piece_cost(p_notes text, p_label text, p_product_id uuid)`: typed `cost_price.sizes[label]`, else box cost / piece count.
- [ ] `rou7_deduct_order_stock`: `piece` branch locks the variant, raises `INSUFFICIENT_STOCK` when `loose_qty < qty`, logs a `sale` movement, refreshes.
- [ ] `rou7_restore_order_stock`: movements of a `piece` variant go back to `loose_qty`.
- [ ] `rooh_admin_variant_margins`: piece cost via `rou7_piece_cost`.
- [ ] `rooh_admin_open_box(p_product_id uuid) returns jsonb`: admin only; `NO_SEALED_BOX` when stock ≤ 0; stock −1, every piece +1, `adjust` movements, refresh; returns `{stock, pieces}`.
- [ ] `get_meta_feed_variants`: skip `kind = 'piece'`.
- [ ] Tests: open box moves stock; order of a piece deducts loose; cancel restores loose; selling a piece at 0 fails; last box opened keeps product in stock; unpriced piece stays hidden.

### Task 2: Admin

**Files:** `admin/products.js`, `admin/i18n-en.js`, `admin/admin.css`, `admin/index.html`, `tests/admin-products.test.cjs`.

- [ ] Type select "عطر / بوكس" in the prices fold → `notes.product_type`.
- [ ] Box mode: kind select "البوكس كامل / قطعة جوه البوكس", piece price optional, pieces show "متفكّك N" instead of "ظاهر", presets "+ البوكس كامل" / "+ قطعة", stock label "عدد البوكسات المقفولة", button "فتح بوكس" (confirm → RPC → reload).
- [ ] `validateSizes(sizes, isBox)`: box needs exactly one `box` row; piece price may be empty. Box row saved first.
- [ ] Save skips status PATCH for box/piece variants.
- [ ] List: filters "عطور" / "بوكسات", pill "بوكس".
- [ ] Unit tests for `validateSizes` box rules and `buildProductPayload` (`product_type`, box first).

### Task 3: Store

**Files:** `utils.js`, `app.js`, `product.js`, `index.html`, store CSS, tests `tests/product-variants.test.cjs`.

- [ ] `utils.js`: `isBoxProduct(p)`, `boxItems(p)` (all piece entries, `available`), `stock_quantity` blank for boxes.
- [ ] `app.js`: filter `boxes`; other filters skip boxes; card tag "بوكس · N قطع"; quick add only for the box size; default add size = box.
- [ ] `index.html`: button `data-filter="boxes"` after decants.
- [ ] `product.js`: size buttons skip pieces; block "جوه البوكس" with "اشتريها لوحدها" / "مش متاحة لوحدها"; main button disabled "البوكسات المقفولة خلصت" when no box size.
- [ ] Tests for `isBoxProduct`/`boxItems`.

### Task 4: Verify

- [ ] Full `npm test`. Local DB: make a test box, open it, order a piece, cancel; store 375/1100/1440; admin 375/1440. Delete test rows.
