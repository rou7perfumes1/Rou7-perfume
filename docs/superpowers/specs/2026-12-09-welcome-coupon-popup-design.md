# Welcome coupon popup — short design

## Why
Collect visitors' phone numbers (with consent) so the store can send offers later on WhatsApp or SMS, and give a 5% coupon in return to push the first order.

## Goals
- A corner card (desktop) / small bar that opens to the card (mobile) on the storefront, in the "ticket" look approved on 2026-12-09.
- Step 1: phone number (Egyptian mobile), an offers consent checkbox (ticked by default is NOT allowed; the visitor ticks it), button "افتح الكوبون".
- Step 2: shows the code `WELCOME5` with a copy button; the code is put into the cart's coupon field on its own at checkout.
- Admin can see the numbers and export them as CSV.

## Non-goals
- No WhatsApp/SMS sending (WhatsApp setup is paused).
- No per-person unique codes.
- No email field in the popup (the footer email signup stays as it is).

## Anti-goals
- The popup must not block buying: no full-screen overlay, never on checkout, never twice in a short time.
- Visitors must never be able to read other people's numbers.

## Approaches considered
1. New `leads` table behind an RPC that checks the number — cleanest data, more work.
2. **Chosen by the owner:** add a phone column to the existing `newsletter` table. Less work; email signups and coupon numbers share one table.
3. One shared code vs a code per number — **chosen: one shared code** `WELCOME5`, once per phone (`max_uses_per_phone = 1`). Accepted risk: the code can be shared, and anyone can use it once with their own number without signing up.

## Decided
- Database (one reversible migration + rollback, applied on prod only after the owner approves):
  - `newsletter.email` becomes nullable; new columns `phone text unique`, `offers_consent boolean not null default false`, `source text` (page path, at most 200 chars).
  - Check: email or phone present; phone matches `^01[0125][0-9]{8}$`.
  - Anon insert policy allows a row with a valid email or a valid phone; anon insert grant on `email, phone, offers_consent, source`. Anon still cannot read, update or delete.
  - Coupon row `WELCOME5`: percent 5, `max_uses_per_phone = 1`, active, note "popup".
- Storefront:
  - Shows after 8 seconds or half the page scrolled, whichever first; not on checkout or account pages; not for a visitor who already signed up or already ordered on this browser; after closing, hidden for 7 days.
  - A repeat number (already in the table) still gets the code.
  - Arabic and English text, following the store's language switch.
- Admin: a "Subscribers" view listing phone, email, consent, page and date, with CSV download (phones with consent only, or all).

## Left to the builder
- Exact markup and CSS inside the existing storefront styles; motion kept small and off under reduced motion.
- Where the Subscribers view sits in the admin menu (near Customers).
