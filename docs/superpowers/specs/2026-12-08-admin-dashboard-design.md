# Admin home as a live dashboard (Cool theme)

## Why
The owner dislikes the current `/admin` home: it is a static set of tiles that is rendered once. They want a dynamic dashboard that shows how the shop is doing and where the orders are. It must be done before the deploy.

## Approaches
- **Daylight**: light KPI tiles, a sales chart and stock alerts. Strong on performance, weak on the order flow.
- **Slate**: dark, with a live feed of incoming orders. Strong on watching orders, weak on numbers.
- **Board**: orders in columns by status. Strong on daily operation, weak on numbers.
- **Picked: Daylight on top and Board below** (owner's choice). It shows performance and the order flow on one screen.

## Design
- **Theme:** the whole new `/admin` moves to the storefront Cool palette from `store-cool-theme.css`: canvas `#DCE1DE`, white frosted surfaces, slate `#26302E`, teal `#135E56`, mint `#6EE7B7`. Only the `:root` tokens in `admin/admin.css` change; the other sections pick it up. *(Builder's call: a Cool dashboard inside an old-palette admin would look broken.)*
- **Top (Daylight):**
  - A period switch: today, 7 days, 30 days.
  - Four tiles: sales, orders, average order, and profit (the profit tile is slate with mint). Each tile shows the change against the previous period of the same length.
  - A sales-per-day chart, drawn by hand in SVG with no library. The bars show sales and the line shows orders.
  - Stock alerts beside the chart, as today.
- **Below (Board):**
  - Four columns: under review, confirmed, packing, and shipped (shipped shows the last 7 days only).
  - Each card shows the order number, the customer, the total and the age ("from 5 minutes ago"), and opens `#orders/<id>`.
  - A column header turns amber when it has orders waiting longer than 24 hours.
- **Live:**
  - Data is refreshed every 30 seconds while the tab is visible, and right away when the tab comes back.
  - A new order gets a mint highlight and its count in the tab title.
  - Nothing re-renders when nothing changed.
- **Data:**
  - The same REST and RPC calls as today, plus `stock_movements` for profit.
  - Profit reuses `buildReport` from `admin/reports.js`, so the numbers match the reports page.
  - No migration, no new API, no dependency.

## Non-goals
- Supabase Realtime. It needs a publication change on production, which is a migration. 30-second polling is enough for a small shop.
- Changing the status by dragging a card. Status changes move stock and ask for confirmation, so they stay in the order page.
- A dashboard for packer and support. The home stays admin-only, as today.
- Charts by governorate.

## Constraints
- The admin CSP has `style-src 'self'`: no inline style attributes. Set sizes through CSSOM, as `reports.js` does.
- RTL Arabic. The layout must work on mobile: the four columns become a horizontal scroll.
- Respect `prefers-reduced-motion`.

## Left to the builder
- The exact chart scale and labels.
- Tile wording.
- Bumping the cache-busting `?v=` on `admin.css` and `dashboard.js`.
- One unit test for the dashboard numbers: period sums, the change percentage, and board grouping.

## Update: glass restyle (owner's reference video)
The owner asked for the look of a reference video: visionOS-like glass panels over a soft photo of a room.
- **Background:** `assets/branding/admin-atelier.jpg`, a generated perfume atelier. It is softened with blur and a dark gradient on `body::before`.
- **Panels:** warm dark frosted glass, white text, 26px corners.
- **Colors:** one blue (`#4F86F7`) for actions and the current page, mint for good news, amber for waiting.
- **Navigation:** a floating round icon rail. The icons are in `admin/icons.svg`, and their ids are the section ids. The section name shows on hover and focus, and with the icons in the mobile menu. The top bar is a floating pill.
- **Liquid glass:** `liquid-glass.js` adds edge refraction to the top bar and the rail on Chromium.
- **Dashboard:**
  - The sales tile is the one accent card.
  - The profit tile is a gauge showing the margin over the orders with a recorded cost (`margin()`, tested).
- **Store editor:** it keeps its light paper look, because it previews the storefront.
- **Not done:** badges with counts on the rail icons.
