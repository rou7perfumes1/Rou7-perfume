# Admin live dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the static `/admin` home with a live dashboard: Cool palette, a period switch, KPI tiles with change, a sales chart, stock alerts, and an order board by status.

**Architecture:**
- Pure helpers in `admin/dashboard.js` are exported with `module.exports`, as the other admin files do, and are tested with `node --test`.
- The render code reuses `buildReport` from `admin/reports.js`. `reports.js` exposes it on `RoohAdmin.report`.
- A 30-second poll re-renders only when the data changed.

**Tech Stack:** Vanilla JS, hand-made SVG, PostgREST via `RoohAdmin.api` and `RoohAdmin.rpc`, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-08-admin-dashboard-design.md`

## Global Constraints
- **Cool palette values:**
  - canvas `#DCE1DE`, deep `#CFD6D2`
  - ink `#1D2523`, muted `#5F6D69`
  - slate `#26302E`, slate-2 `#364340`
  - teal `#135E56`, teal hover `#0E4A43`
  - mint `#6EE7B7`
  - danger `#B8423A`, success `#16795A`
- **Admin CSP is `style-src 'self'`:**
  - No `style=` attributes and no `<style>` blocks.
  - Dynamic sizes go through CSSOM (`el.style.x = ...`) or SVG attributes.
- **Not allowed:** no new dependency, no migration, no new API route.
- **Copy:** Egyptian Arabic, RTL. Money goes through `RoohAdmin.money`.
- **Access:** the home stays admin-only. The section keeps no `roles`.
- **Live updates:** poll every 30 s only while `document.visibilityState === 'visible'`, and refresh right away on `visibilitychange` to visible. Stop when the dashboard node is no longer connected.
- **Motion:** respect `prefers-reduced-motion`. The rule already in `admin.css` covers transitions and animations.

## Review Focus
- **Pending order older than 30 days:** it must still show on the board. The board query is by status, not by date. Covered in the Task 2 `boardColumns` test.
- **Previous period with zero sales:** the change shows "—", not `Infinity` or `NaN`. Covered in the Task 2 `change` test.
- **"Today" chart:** it shows 24 hourly bars, not one daily bar. Covered in the Task 2 `series` test.
- **Navigating away mid-poll:** no render into a detached node, and no second timer after coming back. Checked in Task 4 step 4.
- **Phone width (375px):** the board scrolls horizontally and the tiles wrap. Checked in the browser in Task 3 step 5.

---

### Task 1: Cool palette for the whole new admin

**Files:**
- Modify: `admin/admin.css` (the `:root` block, plus the hard-coded olive and cream colors: `rgba(75, 90, 60, …)`, `#FFFDF8`, `#9A4D14`, the `body` background gradient, and the `.pill` colors)
- Modify: `admin/index.html` (`admin.css?v=9` becomes `?v=10`)

- [ ] **Step 1:** Map the tokens:
  - `--bg` `#DCE1DE`, `--surface` `#F4F7F5`
  - `--ink` `#135E56`, `--ink-strong` `#1D2523`, `--accent` `#135E56`, `--muted` `#5F6D69`
  - `--line` `rgba(38,48,46,.10)`, `--danger` `#B8423A`, `--ok` `#16795A`
  - `--glass` `rgba(255,255,255,.72)`, `--glass-strong` `rgba(255,255,255,.92)`, `--glass-edge` `rgba(255,255,255,.92)`
  - `--shadow` `0 12px 32px rgba(24,34,31,.08)`
  - Add `--slate` `#26302E`, `--slate-2` `#364340`, `--mint` `#6EE7B7`, `--amber` `#B7791F`.
  - Body background: `radial-gradient(120% 80% at 100% 0%, #EEF2EF 0%, #DCE1DE 55%, #CFD6D2 100%) fixed`.
  - Replace the hard-coded olive `rgba(75,90,60,x)` with `rgba(19,94,86,x)`, and `#FFFDF8` with `#fff`.
  - `.pill.pending`/`.warn`: background `rgba(183,121,31,.16)`, color `#7A4F12`.
- [ ] **Step 2:** Run `node --test tests/`. Expected: all pass (CSS only, no test change).
- [ ] **Step 3:** Open `http://localhost:5173/admin#orders` and `#products` in the browser (tab `seed`) and reload. Expected: Cool colors, readable pills and buttons, and the primary button teal with white text.
- [ ] **Step 4:** Commit `style(admin): Cool palette for the new admin`.

### Task 2: Dashboard data helpers

**Files:**
- Modify: `admin/dashboard.js`:
  - Wrap it in `(function (root) { … })(typeof window === 'undefined' ? null : window)`.
  - Export the helpers before the `if (!root?.RoohAdmin) return;` guard, as `admin/settings.js` does.
- Modify: `admin/reports.js`: after its guard, add `root.RoohAdmin.report = helpers;`.
- Create: `tests/admin-dashboard.test.cjs`

**Interfaces:**
- Produces:
  - `periodRange(period: 'today'|'7'|'30', now: Date) -> { from: Date, prevFrom: Date, days: number }`
    - `from` is local midnight, `days-1` days before `now` (today: `days`=1).
    - `prevFrom` = `from` minus `days` days.
  - `change(current: number, previous: number) -> number|null`
    - The whole-number percentage; `null` when `previous` is 0.
  - `series(orders, period, now: Date) -> Array<{ key: string, label: string, revenue: number, orders: number }>`
    - Only orders not cancelled or returned, and `created_at >= from`.
    - `'today'` gives 24 hour buckets (label `"0"`…`"23"`). Otherwise one bucket per day from `from` to today (label `"d/m"`), with key = `report.dayKey`.
    - Empty buckets are included.
  - `boardColumns(openOrders, now: Date) -> { pending: [], confirmed: [], packing: [], shipped: [], late: { pending: bool, confirmed: bool, packing: bool } }`
    - Each list is newest first.
    - `shipped` keeps only `created_at` within the last 7 days (builder's call: `orders` has no `updated_at`).
    - `late[s]` is true when any order in `s` is older than 24 h.
  - `ago(iso: string, now: Date) -> string`: `"دلوقتي"` (<1 min), `"من 5 دقايق"`, `"من 3 ساعات"`, `"من 2 يوم"`.

- [ ] **Step 1:** Write `tests/admin-dashboard.test.cjs`, with `now = new Date(2026, 11, 8, 15, 0)` (local time):
  - `periodRange('7', now).from` equals `new Date(2026, 11, 2)`, `.prevFrom` equals `new Date(2026, 10, 25)`, and `.days === 7`. `periodRange('today', now).from` equals `new Date(2026, 11, 8)`.
  - `change(150, 100) === 50`, `change(50, 100) === -50`, `change(10, 0) === null`, `change(0, 0) === null`.
  - `series(orders, 'today', now)` has length 24. An order at 13:20 adds its total to bucket `13`. A cancelled order is ignored.
  - `series(orders, '7', now)` has length 7. The first key is `'2026-12-02'`. Empty days have `revenue: 0`.
  - `boardColumns`:
    - A pending order from 40 days ago is in `pending`, and `late.pending === true`.
    - A shipped order from 8 days ago is dropped. A shipped order from 2 days ago is kept.
    - A `delivered` order is ignored.
  - `ago`: 30 s gives `'دلوقتي'`, 5 min gives `'من 5 دقايق'`, and 3 h gives `'من 3 ساعات'`.
- [ ] **Step 2:** Run `node --test tests/admin-dashboard.test.cjs`. Expected: FAIL (the helpers are not exported).
- [ ] **Step 3:** Implement the helpers. Keep the current render code working for now, so the page still loads.
- [ ] **Step 4:** Run `node --test tests/`. Expected: all pass.
- [ ] **Step 5:** Commit `feat(admin): dashboard data helpers`.

### Task 3: Dashboard render (Daylight top + Board bottom)

**Files:**
- Modify: `admin/dashboard.js` (render), `admin/admin.css` (the `/* Dashboard */` block), and `admin/index.html` (`dashboard.js?v=3`, `admin.css?v=11`)

**Interfaces:**
- Consumes:
  - From Task 2: `periodRange`, `change`, `series`, `boardColumns`, `ago`.
  - `RoohAdmin.report.buildReport(orders, movements)`.
  - `RoohAdmin.api`, `rpc('rooh_admin_inventory_alerts')`.
- Produces: `async function load(period) -> { report, prevReport, points, board, alerts, signature: string }`, which Task 4 polls.

**Data (one `load`):**
- `orders?select=id,order_number,status,total,discount,bosta_checkout_fee,created_at,customer_name,items&created_at=gte.<prevFrom ISO>&order=created_at.desc&limit=1000`
  - Add a `shortcut:` comment: more than 1000 orders across 2 periods get cut off; page like `reports.js` `all()` when the shop grows.
- `orders?select=id,order_number,status,total,created_at,customer_name&status=in.(pending,confirmed,packing,shipped)&order=created_at.desc&limit=500`
- `stock_movements?select=order_id,cost&order_id=in.(…)` for the current-period order ids, in chunks of 100.
- `rpc('rooh_admin_inventory_alerts')`
- `report` = buildReport(current-period orders, movements). `prevReport` = buildReport(previous-period orders, []): only revenue, orders and average are compared, so it needs no cost.
- `signature` = the ids, statuses and totals of both order lists, joined, plus `JSON.stringify(alerts)`.

**Layout (RTL):**
- **page-head:** the title `الرئيسية`, a segmented period switch (`النهارده` / `7 أيام` / `30 يوم`, `aria-pressed`), and a muted "آخر تحديث 3:05" plus a refresh button.
- **`.kpis`:** 4 tiles.
  - Sales `money(revenue)`, orders, average order, and profit `money(profit)`.
  - The profit tile is `.kpi.slate`: slate background with a mint value. When `summary.noCost > 0`, it adds a muted line "N طلب من غير تكلفة".
  - Each of the first three shows a `.delta.up`/`.down` "▲ 18%" against `prevReport` (hidden when `change` is null). The profit tile shows no delta.
- **`.dash-mid`** (2fr / 1fr, one column under 860px):
  - **Chart panel:** an SVG `viewBox="0 0 600 180"`, built with `document.createElementNS`.
    - One teal `rect` bar per bucket, scaled to the max revenue. The polyline of orders is mint, on its own scale.
    - Every bar has a `<title>` with "label: money · N طلب".
    - At most 8 evenly spaced x labels.
    - Add `role="img"` and an `aria-label` with the period total.
  - **Stock alerts panel:** move the current `alertRows` as is.
- **`.board`:** 4 columns `قيد المراجعة`, `مؤكد`, `بيتجهز`, `اتشحن (آخر 7 أيام)`.
  - The header shows the count, and `.late` adds an amber dot plus the label "فيه طلب مستني أكتر من يوم".
  - Each card is an `<a href="#orders/<id>">` with the order number, the customer, `money(total)` and `ago(created_at)`.
  - An empty column shows `مفيش`.
  - Under 860px the board is `grid-auto-flow: column; grid-auto-columns: 78%; overflow-x: auto; scroll-snap-type: x mandatory`.

- [ ] **Step 1:** Implement `load` and the render, with the period kept in `sessionStorage` (`rou7.dash.period`, default `'7'`). Changing the period re-renders in place, without `route()`.
- [ ] **Step 2:** Add the CSS for `.kpis`, `.kpi`, `.kpi.slate`, `.delta`, `.seg`, `.dash-mid`, `.chart`, `.board`, `.board-col`, `.board-card`, `.late`, and `.fresh` (a mint left border, plus a `@keyframes` pulse that runs once).
  - Delete the unused `.tiles`, `.tile` and `.two-col` rules only if nothing else uses them: `grep -rn "two-col\|tiles\|tile" admin/`.
- [ ] **Step 3:** Run `node --test tests/`. Expected: all pass.
- [ ] **Step 4:** Reload `http://localhost:5173/admin#dashboard` and check:
  - The 3 periods switch.
  - The tile numbers match `#reports` for the same range.
  - The cards open the order.
  - No CSP errors in the console.
- [ ] **Step 5:** Resize the browser to 375×812. Expected: the tiles wrap to 2 columns, the board scrolls sideways, and nothing overflows the page.
- [ ] **Step 6:** Commit `feat(admin): live dashboard layout with chart and order board`.

### Task 4: Live refresh and new-order highlight

**Files:**
- Modify: `admin/dashboard.js`

**Interfaces:**
- Consumes: `load(period)` from Task 3.

- [ ] **Step 1:** Implement the poll:
  - A module-level `let timer` is cleared at the start of every render, so there is never a second timer.
  - Every 30 s, while visible and while the dashboard node `isConnected`, call `load`.
  - If the `signature` changed, re-render in place and update "آخر تحديث".
  - On `visibilitychange` to visible, poll right away and reset the new-order count.
  - When the node is detached, clear the timer and remove the listener.
- [ ] **Step 2:** New orders:
  - Board card ids not seen in the previous load get `.fresh`.
  - While the tab is hidden, `document.title` becomes `(N) الرئيسية · لوحة رُوح`.
  - When the tab is visible again, it is reset to `الرئيسية · لوحة رُوح`.
  - A load failure during polling shows nothing new: it keeps the last data and sets "آخر تحديث" to "مش قادرين نحدّث دلوقتي". The first load failure still throws to `route()`, as today.
- [ ] **Step 3:** Run `node --test tests/`. Expected: all pass.
- [ ] **Step 4:** In the browser, on the dashboard:
  - Insert a pending order locally: `docker exec -i supabase_db_Rou7-perfume psql -U postgres` with an `insert into public.orders (...)` using the test values from `supabase/seed.sql`.
  - Expected: within 30 s it appears in `قيد المراجعة` with the mint highlight, and the tiles update.
  - Then go to `#orders`, wait 35 s, and check the network panel: there must be no dashboard requests.
  - Delete the test order afterwards.
- [ ] **Step 5:** Commit `feat(admin): dashboard refreshes every 30s and highlights new orders`.

### Task 5: Docs

- [ ] **Step 1:** Update the `admin/dashboard.js` header comment. In `docs/ADMIN_GUIDE.md`, add a short "الرئيسية" section: the periods, live refresh every 30 s, the board, and late orders.
- [ ] **Step 2:** Run `node --test tests/`. Expected: all pass. Commit `docs(admin): dashboard in the guide`.
