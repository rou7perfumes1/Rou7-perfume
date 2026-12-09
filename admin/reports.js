// Reports for a date range: sales, cost and profit, sales per day and per perfume, with CSV export.
// Cost = the net cost the stock system recorded for each order (stock_movements: perfume ml + packaging).
// Shipping is not revenue: the customer pays it to Bosta on delivery, on top of the order total.
(function (root) {
  'use strict';
  const CLOSED = ['cancelled', 'returned'];
  const round2 = n => Math.round(n * 100) / 100;

  // Local calendar day, so an order at 1am Cairo time counts on its own day.
  function dayKey(value) {
    const d = new Date(value);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // orders: rows from the orders table; movements: stock_movements rows (order_id, cost) of those orders.
  function buildReport(orders, movements) {
    const cost = new Map();
    for (const m of movements) cost.set(m.order_id, (cost.get(m.order_id) || 0) + Number(m.cost || 0));
    const counted = orders.filter(o => !CLOSED.includes(o.status));
    const s = { orders: counted.length, revenue: 0, discount: 0, shipping: 0, cost: 0, profit: 0, noCost: 0, closed: orders.length - counted.length };
    const days = new Map();
    const products = new Map();
    const statuses = {};
    const rows = [];
    for (const o of orders) {
      statuses[o.status] = (statuses[o.status] || 0) + 1;
      const isCounted = !CLOSED.includes(o.status);
      const hasCost = cost.has(o.id);
      const c = round2(cost.get(o.id) || 0);
      const total = Number(o.total || 0);
      rows.push({ ...o, cost: hasCost ? c : null, profit: isCounted && hasCost ? round2(total - c) : null });
      if (!isCounted) continue;
      s.revenue += total;
      s.discount += Number(o.discount || 0);
      s.shipping += Number(o.bosta_checkout_fee || 0);
      if (hasCost) { s.cost += c; s.profit += total - c; } else s.noCost += 1;
      const day = days.get(dayKey(o.created_at)) || { orders: 0, revenue: 0 };
      day.orders += 1; day.revenue += total;
      days.set(dayKey(o.created_at), day);
      for (const it of Array.isArray(o.items) ? o.items : []) {
        const key = it.id || it.name;
        const p = products.get(key) || { id: it.id || '', name: it.name || 'عطر', qty: 0, revenue: 0 };
        const qty = Number(it.qty) || 1;
        p.qty += qty; p.revenue += qty * Number(it.price || 0);
        products.set(key, p);
      }
    }
    for (const k of ['revenue', 'discount', 'shipping', 'cost', 'profit']) s[k] = round2(s[k]);
    s.average = s.orders ? round2(s.revenue / s.orders) : 0;
    return {
      summary: s,
      days: [...days].map(([day, d]) => ({ day, orders: d.orders, revenue: round2(d.revenue) })).sort((a, b) => a.day.localeCompare(b.day)),
      products: [...products.values()].map(p => ({ ...p, revenue: round2(p.revenue) })).sort((a, b) => b.revenue - a.revenue || b.qty - a.qty),
      statuses,
      rows,
    };
  }

  // RFC 4180 CSV with a BOM so Excel reads Arabic. Text starting with = + - @ gets a ' so Excel never runs it as a formula.
  function toCsv(rows) {
    const cell = v => {
      if (v === null || v === undefined) return '';
      if (typeof v === 'number') return String(v);
      let t = String(v);
      if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
      return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    return `﻿${rows.map(r => r.map(cell).join(',')).join('\r\n')}\r\n`;
  }

  const addDays = (key, n) => { const d = new Date(`${key}T00:00:00`); d.setDate(d.getDate() + n); return dayKey(d); };

  // Every calendar day from..to, with zero on days without orders, so the curve keeps its time scale.
  function series(days, from, to) {
    const byDay = new Map(days.map(d => [d.day, d]));
    const out = [];
    for (let k = from; k <= to; k = addDays(k, 1)) out.push({ day: k, orders: byDay.get(k)?.orders || 0, revenue: byDay.get(k)?.revenue || 0 });
    return out;
  }
  const change = (cur, prev) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);

  // Where each pound of the price before discount goes. Only counted orders that have recorded cost, so the parts add up.
  function moneySplit(orders, movements) {
    const cost = new Map();
    for (const m of movements) {
      const e = cost.get(m.order_id) || { perfume: 0, pack: 0 };
      e[m.packaging_item_id ? 'pack' : 'perfume'] += Number(m.cost || 0);
      cost.set(m.order_id, e);
    }
    const out = { orders: 0, gross: 0, perfume: 0, pack: 0, discount: 0, profit: 0 };
    for (const o of orders) {
      const e = cost.get(o.id);
      if (CLOSED.includes(o.status) || !e) continue;
      const total = Number(o.total || 0), discount = Number(o.discount || 0);
      out.orders += 1; out.gross += total + discount; out.discount += discount;
      out.perfume += e.perfume; out.pack += e.pack; out.profit += total - e.perfume - e.pack;
    }
    for (const k of ['gross', 'perfume', 'pack', 'discount', 'profit']) out[k] = round2(out[k]);
    return out;
  }

  // Profit per perfume = its sales before discount minus the perfume cost the stock system recorded for it (packaging left out).
  function productProfit(orders, movements) {
    const withCost = new Set(movements.map(m => m.order_id));
    const counted = new Set(orders.filter(o => !CLOSED.includes(o.status) && withCost.has(o.id)).map(o => o.id));
    const map = new Map();
    const get = (id, name) => map.get(id) || map.set(id, { id, name: name || 'عطر', revenue: 0, cost: 0 }).get(id);
    for (const o of orders) {
      if (!counted.has(o.id)) continue;
      for (const it of Array.isArray(o.items) ? o.items : []) if (it.id) { const p = get(it.id, it.name); p.revenue += (Number(it.qty) || 1) * Number(it.price || 0); if (it.name) p.name = it.name; }
    }
    // A line without product_id (older rows) is credited to the order's perfume when the order holds only one.
    const only = new Map(orders.filter(o => counted.has(o.id)).map(o => [o.id, [...new Set((Array.isArray(o.items) ? o.items : []).map(it => it.id).filter(Boolean))]]));
    for (const m of movements) {
      if (!counted.has(m.order_id) || m.packaging_item_id) continue;
      const ids = only.get(m.order_id);
      const id = m.product_id || (ids.length === 1 ? ids[0] : null);
      if (map.has(id)) map.get(id).cost += Number(m.cost || 0);
    }
    return [...map.values()].map(p => ({ ...p, revenue: round2(p.revenue), cost: round2(p.cost), profit: round2(p.revenue - p.cost) })).sort((a, b) => b.profit - a.profit);
  }

  // Orders by weekday (row 0 = Saturday) and two-hour slot, in the browser's local time.
  function hourGrid(orders) {
    const cells = Array.from({ length: 7 }, () => Array(12).fill(0));
    let total = 0, peak = { row: 0, col: 0, n: 0 };
    for (const o of orders) {
      if (CLOSED.includes(o.status)) continue;
      const d = new Date(o.created_at), row = (d.getDay() + 1) % 7, col = Math.floor(d.getHours() / 2);
      total += 1;
      if (++cells[row][col] > peak.n) peak = { row, col, n: cells[row][col] };
    }
    return { cells, total, peak };
  }

  function unitCostOf(rawNotes, sizeLabel) {
    const fn = root?.RoohAdmin?.unitCostFromNotes || (typeof require === 'function' ? require('./core.js').unitCostFromNotes : null);
    return fn ? fn(rawNotes, sizeLabel) : null;
  }

  // Legacy orders placed before stock tracking lack stock_movements; fall back to saved products.notes.cost_price.
  function fallbackMovements(orders, products, existingMovements = []) {
    if (!Array.isArray(orders) || !orders.length || !Array.isArray(products) || !products.length) return [];
    const hasMove = new Set((existingMovements || []).map(m => m.order_id));
    const byId = new Map(products.map(p => [p.id, p]));
    const extra = [];
    for (const o of orders) {
      if (CLOSED.includes(o.status) || hasMove.has(o.id)) continue;
      let items = o.items;
      try { if (typeof items === 'string') items = JSON.parse(items); } catch (_) { items = []; }
      if (!Array.isArray(items) || !items.length) continue;
      const lines = [];
      let complete = true;
      for (const it of items) {
        if (!it || it.is_custom_box) { complete = false; break; }
        const prod = (it.id || it.product_id) ? byId.get(it.id || it.product_id) : null;
        const unit = prod ? unitCostOf(prod.notes, it.selectedSize || it.size) : null;
        if (!(unit > 0)) { complete = false; break; }
        const qty = Number(it.qty) || 1;
        lines.push({ order_id: o.id, product_id: prod.id, cost: round2(qty * unit), estimated: true });
      }
      if (complete && lines.length) extra.push(...lines);
    }
    return extra;
  }

  const helpers = { buildReport, fallbackMovements, toCsv, dayKey, series, change, moneySplit, productProfit, hourGrid };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;
  root.RoohAdmin.report = helpers;

  const { h, api, money, dateTime, statusPill, register, go, ORDER_STATUS } = root.RoohAdmin;
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const NS = 'http://www.w3.org/2000/svg';
  const WEEK = ['السبت', 'الحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة'];
  const pct = n => `${Math.round(n)}%`;
  const svgEl = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
  const slot = col => `${col * 2}–${col * 2 + 2}`;

  // PostgREST returns at most 1000 rows per request.
  async function all(path) {
    const out = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await api(`${path}&limit=1000&offset=${offset}`);
      out.push(...page);
      if (page.length < 1000) return out;
    }
  }

  function download(name, rows) {
    const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Width set through CSSOM: the admin CSP blocks inline style attributes.
  function bar(share) { const fill = h('span'); fill.style.inlineSize = `${Math.max(2, Math.round(100 * share))}%`; return h('span', { class: 'grow bar', 'aria-hidden': 'true' }, fill); }
  const tile = (value, label) => h('div', { class: 'tile glass' }, h('span', { class: 'value' }, value), h('span', { class: 'label' }, label));

  // A: daily revenue as a line, the period before it dashed, a crosshair with the day's numbers on hover. Right = oldest (RTL).
  function salesCurve(cur, prev, total, prevTotal) {
    const W = 600, H = 160, n = cur.length, step = W / Math.max(1, n - 1);
    const top = Math.max(1, ...cur.map(d => d.revenue), ...prev.map(d => d.revenue));
    const x = i => (n === 1 ? W / 2 : W - i * step);
    const y = v => H - 6 - (v / top) * (H - 16);
    const line = (list, cls) => svgEl('polyline', { class: cls, points: list.map((d, i) => `${x(i).toFixed(1)},${y(d.revenue).toFixed(1)}`).join(' ') });
    const cross = svgEl('line', { class: 'cross', x1: 0, x2: 0, y1: 0, y2: H });
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'sales-curve', preserveAspectRatio: 'none', role: 'img',
      'aria-label': `المبيعات كل يوم: ${money(total)}، والفترة اللي قبلها ${money(prevTotal)}` });
    svg.append(svgEl('line', { class: 'base', x1: 0, x2: W, y1: H - 6, y2: H - 6 }), line(prev, 'prev'), line(cur, 'cur'), cross);
    const tip = h('div', { class: 'curve-tip', hidden: true });
    const box = h('div', { class: 'curve-wrap' }, svg, tip);
    const moveTo = clientX => {
      const r = svg.getBoundingClientRect();
      const i = Math.min(n - 1, Math.max(0, Math.round(((r.right - clientX) / r.width) * (n - 1))));
      const d = cur[i], p = prev[i];
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i));
      tip.replaceChildren(h('b', {}, `${d.day.slice(5)} · ${money(d.revenue)}`), h('span', {}, `${d.orders} طلب${p ? ` · قبلها ${money(p.revenue)}` : ''}`));
      tip.hidden = false;
      tip.style.insetInlineStart = `${Math.min(80, Math.max(0, (x(n - 1 - i) / W) * 100 - 10))}%`;
      box.classList.add('hovering');
    };
    svg.addEventListener('pointermove', e => moveTo(e.clientX));
    svg.addEventListener('pointerleave', () => { tip.hidden = true; box.classList.remove('hovering'); });
    return box;
  }

  // B: one bar split into perfume cost, packaging, discount and profit.
  function splitBar(m) {
    if (!m.orders || m.gross <= 0) return h('p', { class: 'empty' }, 'مفيش طلبات متسجل ليها تكلفة في الفترة دي.');
    const parts = [['perfume', 'تكلفة العطر', m.perfume], ['pack', 'التغليف', m.pack], ['discount', 'الخصومات', m.discount], ['profit', m.profit < 0 ? 'خسارة' : 'الربح', m.profit]];
    const bar = h('div', { class: 'split-bar', role: 'img', 'aria-label': parts.map(([, l, v]) => `${l} ${pct((Math.max(0, v) / m.gross) * 100)}`).join('، ') });
    for (const [k, , v] of parts) { if (v <= 0) continue; const seg = h('span', { class: `split-${k}` }); seg.style.flexGrow = String(v); bar.append(seg); }
    return h('div', { class: 'stack' }, bar,
      h('ul', { class: 'split-key' }, parts.map(([k, l, v]) => h('li', { class: `split-${k}` }, h('i', { 'aria-hidden': 'true' }), `${l} `, h('b', {}, pct((Math.max(0, v) / m.gross) * 100)), h('span', { class: 'muted' }, ` · ${money(v)}`)))),
      h('p', { class: 'muted small' }, `من كل 100 ج من سعر البيع قبل الخصم: ${Math.round((m.profit / m.gross) * 100)} ج ربح. محسوبة على ${m.orders} طلب ليهم تكلفة متسجلة.`));
  }

  // C: weekday x two-hour heat grid, darker = more orders.
  function heatGrid(g) {
    if (!g.total) return h('p', { class: 'empty' }, 'مفيش طلبات في الفترة دي.');
    const grid = h('div', { class: 'heat', role: 'table', 'aria-label': 'الطلبات حسب اليوم والساعة' },
      h('span', { role: 'columnheader' }), [...Array(12).keys()].map(c => h('span', { class: 'heat-hour', role: 'columnheader' }, String(c * 2))));
    g.cells.forEach((row, r) => {
      grid.append(h('span', { class: 'heat-day', role: 'rowheader' }, WEEK[r]));
      row.forEach((n, c) => {
        const cell = h('span', { class: 'heat-cell', role: 'cell', title: `${WEEK[r]} ${slot(c)}: ${n} طلب`, 'aria-label': `${WEEK[r]} من ${slot(c)}: ${n} طلب` });
        if (n) cell.style.backgroundColor = `rgba(242, 179, 94, ${(0.15 + 0.85 * (n / g.peak.n)).toFixed(2)})`;
        grid.append(cell);
      });
    });
    return h('div', { class: 'stack' }, grid,
      h('p', { class: 'muted small' }, `أكتر وقت: ${WEEK[g.peak.row]} من ${slot(g.peak.col)} (${g.peak.n} طلب). الساعة بتوقيت الجهاز اللي فاتح الصفحة.`));
  }

  root.RoohAdmin.downloadCsv = download;

  register({
    id: 'reports', title: 'التقارير', icon: '▤',
    async render(page, [fromArg, toArg]) {
      const today = dayKey(new Date());
      const to = DATE.test(toArg || '') ? toArg : today;
      const from = DATE.test(fromArg || '') && fromArg <= to ? fromArg : addDays(to, -29);
      const start = new Date(`${from}T00:00:00`).toISOString();
      const end = new Date(`${addDays(to, 1)}T00:00:00`).toISOString();

      const [orders, products] = await Promise.all([
        all(`orders?select=id,order_number,created_at,status,customer_name,phone,address,coupon_code,discount,total,bosta_checkout_fee,items&created_at=gte.${encodeURIComponent(start)}&created_at=lt.${encodeURIComponent(end)}&order=created_at.asc`),
        all('products?select=id,notes&name=not.like.__system_*'),
      ]);
      const movements = [];
      for (let i = 0; i < orders.length; i += 100) {
        movements.push(...await all(`stock_movements?select=order_id,cost,product_id,packaging_item_id&order_id=in.(${orders.slice(i, i + 100).map(o => o.id).join(',')})`));
      }
      const allMoves = [...movements, ...fallbackMovements(orders, products, movements)];
      const r = buildReport(orders, allMoves);
      const s = r.summary;
      const cur = series(r.days, from, to);
      const prevFrom = addDays(from, -cur.length), prevTo = addDays(from, -1);
      const prevOrders = await all(`orders?select=id,created_at,status,total&created_at=gte.${encodeURIComponent(new Date(`${prevFrom}T00:00:00`).toISOString())}&created_at=lt.${encodeURIComponent(start)}`);
      const prevSum = buildReport(prevOrders, []);
      const prev = series(prevSum.days, prevFrom, prevTo);
      const delta = change(s.revenue, prevSum.summary.revenue);
      const profits = productProfit(orders, allMoves).slice(0, 5);
      const bestProfit = Math.max(1, ...profits.map(p => p.profit));

      const fromInput = h('input', { type: 'date', value: from, max: today, 'aria-label': 'من' });
      const toInput = h('input', { type: 'date', value: to, max: today, 'aria-label': 'لحد' });
      const show = h('button', { class: 'btn primary small', type: 'submit' }, 'اعرض');
      const range = h('form', { class: 'toolbar' }, 'من', fromInput, 'لحد', toInput, show);
      range.addEventListener('submit', e => { e.preventDefault(); go(`#reports/${fromInput.value}/${toInput.value}`); });
      const month = today.slice(0, 8) + '01';
      const presets = h('div', { class: 'toolbar' }, [['آخر 7 أيام', addDays(today, -6)], ['آخر 30 يوم', addDays(today, -29)], ['آخر 90 يوم', addDays(today, -89)], ['الشهر ده', month]]
        .map(([label, f]) => h('a', { class: 'btn ghost small', href: `#reports/${f}/${today}` }, label)));

      const csvOrders = h('button', { class: 'btn ghost small', type: 'button' }, 'تنزيل الطلبات CSV');
      csvOrders.addEventListener('click', () => download(`rou7-orders-${from}-${to}.csv`, [
        ['رقم الطلب', 'التاريخ', 'الحالة', 'العميل', 'التليفون', 'العنوان', 'الكوبون', 'الخصم', 'الإجمالي', 'الشحن', 'التكلفة', 'الربح'],
        ...r.rows.map(o => [o.order_number, new Date(o.created_at).toLocaleString('en-GB'), ORDER_STATUS[o.status] || o.status, o.customer_name, o.phone, o.address,
          o.coupon_code || '', Number(o.discount || 0), Number(o.total || 0), o.bosta_checkout_fee === null ? '' : Number(o.bosta_checkout_fee), o.cost, o.profit]),
      ]));
      const csvProducts = h('button', { class: 'btn ghost small', type: 'button' }, 'تنزيل العطور CSV');
      csvProducts.addEventListener('click', () => download(`rou7-perfumes-${from}-${to}.csv`, [
        ['العطر', 'الكمية', 'المبيعات قبل الخصم'], ...r.products.map(p => [p.name, p.qty, p.revenue]),
      ]));

      const peak = Math.max(1, ...r.days.map(d => d.revenue));
      const deltaText = delta === null ? 'مفيش مبيعات في الفترة اللي قبلها للمقارنة' : `${delta > 0 ? '+' : ''}${delta}% عن الـ${cur.length} يوم اللي قبلها (${money(prevSum.summary.revenue)})`;
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'التقارير'), h('a', { class: 'btn ghost small', href: '#traffic' }, 'حركة الزوار والعملاء'), csvOrders, csvProducts),
        h('section', { class: 'panel glass stack' }, range, presets),
        h('section', { class: 'tiles', 'aria-label': 'ملخص الفترة' },
          tile(money(s.revenue), `المبيعات · ${s.orders} طلب`),
          tile(money(s.profit), s.noCost ? `الربح · ${s.noCost} طلب من غير تكلفة متسجلة` : 'الربح بعد تكلفة العطر والتغليف'),
          tile(money(s.cost), 'التكلفة'),
          tile(money(s.average), 'متوسط الطلب'),
          tile(money(s.discount), 'الخصومات'),
          tile(money(s.shipping), 'الشحن (بيتدفع لبوسطة)'),
        ),
        h('p', { class: 'muted small' }, 'الطلبات الملغية والمرتجعة مش محسوبة في المبيعات والربح', s.closed ? ` (${s.closed} طلب في الفترة دي).` : '.'),
        h('section', { class: 'panel glass stack' },
          h('div', { class: 'curve-head' }, h('h2', {}, 'المبيعات كل يوم'),
            h('span', { class: 'curve-total' }, money(s.revenue)),
            h('span', { class: delta === null ? 'muted small' : delta >= 0 ? 'gap-gain small' : 'gap-loss small' }, deltaText)),
          salesCurve(cur, prev, s.revenue, prevSum.summary.revenue),
          h('div', { class: 'curve-axis muted small' }, h('span', { dir: 'ltr' }, from.slice(5)),
            h('span', { class: 'curve-legend' }, h('i', { class: 'leg-cur', 'aria-hidden': 'true' }), 'الفترة دي ', h('i', { class: 'leg-prev', 'aria-hidden': 'true' }), 'اللي قبلها'),
            h('span', { dir: 'ltr' }, to.slice(5))),
          r.days.length ? h('details', {}, h('summary', {}, 'الأرقام يوم بيوم'), h('div', { class: 'rows' }, r.days.map(d => h('div', { class: 'row day-bar' },
            h('span', { class: 'muted', dir: 'ltr' }, d.day.slice(5)),
            bar(d.revenue / peak),
            h('span', { class: 'num' }, `${money(d.revenue)} · ${d.orders}`))))) : ''),
        h('div', { class: 'two-col' },
          h('section', { class: 'panel glass stack' }, h('h2', {}, 'الجنيه بيروح فين'), splitBar(moneySplit(orders, allMoves)),
            profits.length ? h('div', { class: 'stack' }, h('h3', {}, 'أكتر العطور ربحًا'),
              h('div', { class: 'rows' }, profits.map(p => h('div', { class: 'row day-bar' },
                p.id ? h('a', { href: `#products/${encodeURIComponent(p.id)}` }, p.name) : h('span', {}, p.name),
                bar(Math.max(0, p.profit) / bestProfit),
                h('span', { class: 'num' }, `${money(p.profit)} · ${p.revenue ? pct((p.profit / p.revenue) * 100) : '-'}`)))),
              h('p', { class: 'muted small' }, 'الربح = مبيعات العطر قبل الخصم ناقص تكلفته، من غير التغليف.')) : ''),
          h('section', { class: 'panel glass' }, h('h2', {}, 'أكتر العطور مبيعًا'),
            r.products.length ? h('table', { class: 'sizes-table' },
              h('thead', {}, h('tr', {}, h('th', {}, 'العطر'), h('th', {}, 'الكمية'), h('th', {}, 'المبيعات قبل الخصم'))),
              h('tbody', {}, r.products.slice(0, 20).map(p => h('tr', {},
                h('td', {}, p.id ? h('a', { href: `#products/${encodeURIComponent(p.id)}` }, p.name) : p.name),
                h('td', { class: 'num' }, p.qty), h('td', { class: 'num' }, money(p.revenue))))))
              : h('p', { class: 'empty' }, 'مفيش مبيعات.')),
        ),
        h('section', { class: 'panel glass' }, h('h2', {}, 'الناس بتطلب إمتى'), heatGrid(hourGrid(orders))),
        h('section', { class: 'panel glass' }, h('h2', {}, 'الطلبات حسب الحالة'),
          h('div', { class: 'toolbar' }, Object.entries(r.statuses).map(([st, n]) => h('span', {}, statusPill(st), ` ${n}`)))),
        orders.length ? h('p', { class: 'muted small' }, `من ${dateTime(orders[0].created_at)} لحد ${dateTime(orders[orders.length - 1].created_at)}.`) : null,
      );
    },
  });
})(typeof window === 'undefined' ? null : window);
