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

  const helpers = { buildReport, toCsv, dayKey };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;
  root.RoohAdmin.report = helpers;

  const { h, api, money, dateTime, statusPill, register, go, ORDER_STATUS } = root.RoohAdmin;
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const addDays = (key, n) => { const d = new Date(`${key}T00:00:00`); d.setDate(d.getDate() + n); return dayKey(d); };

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

  register({
    id: 'reports', title: 'التقارير', icon: '▤',
    async render(page, [fromArg, toArg]) {
      const today = dayKey(new Date());
      const to = DATE.test(toArg || '') ? toArg : today;
      const from = DATE.test(fromArg || '') && fromArg <= to ? fromArg : addDays(to, -29);
      const start = new Date(`${from}T00:00:00`).toISOString();
      const end = new Date(`${addDays(to, 1)}T00:00:00`).toISOString();

      const orders = await all(`orders?select=id,order_number,created_at,status,customer_name,phone,address,coupon_code,discount,total,bosta_checkout_fee,items&created_at=gte.${encodeURIComponent(start)}&created_at=lt.${encodeURIComponent(end)}&order=created_at.asc`);
      const movements = [];
      for (let i = 0; i < orders.length; i += 100) {
        movements.push(...await all(`stock_movements?select=order_id,cost&order_id=in.(${orders.slice(i, i + 100).map(o => o.id).join(',')})`));
      }
      const r = buildReport(orders, movements);
      const s = r.summary;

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
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'التقارير'), csvOrders, csvProducts),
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
        h('div', { class: 'two-col' },
          h('section', { class: 'panel glass' }, h('h2', {}, 'المبيعات كل يوم'),
            r.days.length ? h('div', { class: 'rows' }, r.days.map(d => h('div', { class: 'row day-bar' },
              h('span', { class: 'muted', dir: 'ltr' }, d.day.slice(5)),
              bar(d.revenue / peak),
              h('span', { class: 'num' }, `${money(d.revenue)} · ${d.orders}`))))
              : h('p', { class: 'empty' }, 'مفيش طلبات في الفترة دي.')),
          h('section', { class: 'panel glass' }, h('h2', {}, 'أكتر العطور مبيعًا'),
            r.products.length ? h('table', { class: 'sizes-table' },
              h('thead', {}, h('tr', {}, h('th', {}, 'العطر'), h('th', {}, 'الكمية'), h('th', {}, 'المبيعات قبل الخصم'))),
              h('tbody', {}, r.products.slice(0, 20).map(p => h('tr', {},
                h('td', {}, p.id ? h('a', { href: `#products/${encodeURIComponent(p.id)}` }, p.name) : p.name),
                h('td', { class: 'num' }, p.qty), h('td', { class: 'num' }, money(p.revenue))))))
              : h('p', { class: 'empty' }, 'مفيش مبيعات.')),
        ),
        h('section', { class: 'panel glass' }, h('h2', {}, 'الطلبات حسب الحالة'),
          h('div', { class: 'toolbar' }, Object.entries(r.statuses).map(([st, n]) => h('span', {}, statusPill(st), ` ${n}`)))),
        orders.length ? h('p', { class: 'muted small' }, `من ${dateTime(orders[0].created_at)} لحد ${dateTime(orders[orders.length - 1].created_at)}.`) : null,
      );
    },
  });
})(typeof window === 'undefined' ? null : window);
