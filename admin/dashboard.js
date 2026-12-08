// Dashboard: today, orders waiting for action, 30-day sales, stock alerts, latest orders.
(function (root) {
  'use strict';
  const CLOSED = ['cancelled', 'returned'];
  const DAY = 864e5;
  const midnight = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  // Same local-day key as reports.js dayKey, so chart days match the reports page.
  const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const PERIOD_DAYS = { today: 1, 7: 7, 30: 30 };

  // The selected period ends now and starts at local midnight; the previous period is the same length right before it.
  function periodRange(period, now) {
    const days = PERIOD_DAYS[period] || 7;
    const from = addDays(midnight(now), -(days - 1));
    return { from, prevFrom: addDays(from, -days), days };
  }

  function change(current, previous) {
    return previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
  }

  // Chart buckets: 24 hours for today, one per day otherwise. Empty buckets stay, so the chart has no gaps.
  function series(orders, period, now) {
    const { from, days } = periodRange(period, now);
    const hourly = period === 'today';
    const buckets = hourly
      ? Array.from({ length: 24 }, (_, h) => ({ key: String(h), label: String(h), revenue: 0, orders: 0 }))
      : Array.from({ length: days }, (_, i) => { const d = addDays(from, i); return { key: dayKey(d), label: `${d.getDate()}/${d.getMonth() + 1}`, revenue: 0, orders: 0 }; });
    const index = new Map(buckets.map((b, i) => [b.key, i]));
    for (const o of orders) {
      const at = new Date(o.created_at);
      if (CLOSED.includes(o.status) || at < from || at > now) continue;
      const b = buckets[index.get(hourly ? String(at.getHours()) : dayKey(at))];
      if (!b) continue;
      b.revenue = Math.round((b.revenue + Number(o.total || 0)) * 100) / 100;
      b.orders += 1;
    }
    return buckets;
  }

  // Board columns by status, newest first. shipped keeps the last 7 days (orders has no updated_at, so by created_at).
  function boardColumns(orders, now) {
    const cols = { pending: [], confirmed: [], packing: [], shipped: [] };
    for (const o of orders) {
      if (!cols[o.status]) continue;
      if (o.status === 'shipped' && now - new Date(o.created_at) > 7 * DAY) continue;
      cols[o.status].push(o);
    }
    for (const list of Object.values(cols)) list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const late = {};
    for (const s of ['pending', 'confirmed', 'packing']) late[s] = cols[s].some(o => now - new Date(o.created_at) > DAY);
    return { ...cols, late };
  }

  function ago(iso, now) {
    const min = Math.floor((now - new Date(iso)) / 60e3);
    if (min < 1) return 'دلوقتي';
    if (min < 60) return min === 1 ? 'من دقيقة' : `من ${min} دقايق`;
    const hours = Math.floor(min / 60);
    if (hours < 24) return hours === 1 ? 'من ساعة' : `من ${hours} ساعات`;
    const days = Math.floor(hours / 24);
    return days === 1 ? 'من يوم' : `من ${days} يوم`;
  }

  const helpers = { periodRange, change, series, boardColumns, ago };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, rpc, money, dateTime, statusPill, register } = root.RoohAdmin;
  const COUNTED = order => !['cancelled', 'returned'].includes(order.status);

  function tile(value, label, attention = false) {
    return h('div', { class: `tile glass${attention ? ' attention' : ''}` }, h('span', { class: 'value' }, value), h('span', { class: 'label' }, label));
  }

  register({
    id: 'dashboard', title: 'الرئيسية', icon: '◧',
    async render(root) {
      const since = new Date(Date.now() - 30 * 864e5).toISOString();
      const [recent, open, alerts] = await Promise.all([
        api(`orders?select=id,order_number,status,total,created_at,customer_name&created_at=gte.${encodeURIComponent(since)}&order=created_at.desc`),
        api('orders?select=status&status=in.(pending,confirmed,packing)'),
        rpc('rooh_admin_inventory_alerts'),
      ]);
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const today = recent.filter(o => new Date(o.created_at) >= startOfDay && COUNTED(o));
      const sales30 = recent.filter(COUNTED);
      const waiting = status => open.filter(o => o.status === status).length;

      root.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'الرئيسية')),
        h('section', { class: 'tiles', 'aria-label': 'ملخص' },
          tile(today.length, `طلب النهارده · ${money(today.reduce((s, o) => s + Number(o.total), 0))}`),
          tile(waiting('pending'), 'محتاجة تأكيد', waiting('pending') > 0),
          tile(waiting('confirmed') + waiting('packing'), 'مؤكدة ومستنية الشحن'),
          tile(money(sales30.reduce((s, o) => s + Number(o.total), 0)), `مبيعات آخر 30 يوم · ${sales30.length} طلب`),
        ),
        h('div', { class: 'two-col' },
          h('section', { class: 'panel glass' },
            h('h2', {}, 'تنبيهات المخزون'),
            alertRows(alerts),
          ),
          h('section', { class: 'panel glass' },
            h('h2', {}, 'آخر الطلبات'),
            recent.length
              ? h('div', { class: 'rows' }, recent.slice(0, 8).map(o => h('div', { class: 'row' },
                h('div', { class: 'grow' }, h('a', { href: `#orders/${o.id}` }, h('strong', {}, o.order_number)), h('div', { class: 'muted' }, `${o.customer_name || ''} · ${dateTime(o.created_at)}`)),
                statusPill(o.status),
                h('span', { class: 'num' }, money(o.total)),
              )))
              : h('p', { class: 'empty' }, 'مفيش طلبات في آخر 30 يوم.'),
          ),
        ),
      );
    },
  });

  function alertRows(alerts) {
    const perfumes = alerts?.perfumes || [];
    const packaging = alerts?.packaging || [];
    if (!perfumes.length && !packaging.length) return h('p', { class: 'empty' }, 'المخزون تمام، مفيش حاجة قربت تخلص.');
    return h('div', { class: 'rows' },
      perfumes.map(p => h('div', { class: 'row' },
        h('div', { class: 'grow' },
          h('a', { href: `#products/${encodeURIComponent(p.product_id)}` }, p.name),
          p.locked_sizes?.length ? h('div', { class: 'muted' }, `اتقفل: ${p.locked_sizes.join('، ')}`) : null),
        h('span', { class: 'pill warn' }, `${Number(p.remaining_ml)} مل`),
      )),
      packaging.map(i => h('div', { class: 'row' },
        h('div', { class: 'grow' }, i.name, h('div', { class: 'muted' }, 'تغليف')),
        h('span', { class: `pill ${i.stock_qty <= 0 ? 'off' : 'warn'}` }, `${i.stock_qty} قطعة`),
      )),
    );
  }
})(typeof window === 'undefined' ? null : window);
