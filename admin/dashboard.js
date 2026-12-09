// Dashboard: period switch, sales/orders/average/profit with change against the previous period, sales chart,
// stock alerts, and the open orders on a board by status.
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
    const late = {}, lateCount = {};
    for (const s of ['pending', 'confirmed', 'packing']) {
      lateCount[s] = cols[s].filter(o => now - new Date(o.created_at) > DAY).length;
      late[s] = lateCount[s] > 0;
    }
    return { ...cols, late, lateCount };
  }

  // Units sold per product over the given orders, most first. Items name the product as product_id (or id, older carts).
  function topSellers(orders, n) {
    const byId = new Map();
    for (const o of orders) {
      if (o.status === 'cancelled' || o.status === 'returned') continue;
      let items = o.items;
      try { if (typeof items === 'string') items = JSON.parse(items); } catch (_) { items = []; }
      for (const i of Array.isArray(items) ? items : []) {
        const id = String(i.product_id || i.id || i.name || '');
        if (!id) continue;
        const row = byId.get(id) || { id, name: i.name || '', units: 0 };
        row.units += Number(i.qty) || 1;
        byId.set(id, row);
      }
    }
    return [...byId.values()].sort((a, b) => b.units - a.units || a.name.localeCompare(b.name, 'ar')).slice(0, n);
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

  // Profit as a share of the sales whose cost is recorded; null when no order has a cost.
  function margin(summary) {
    const base = summary.profit + summary.cost;
    return base > 0 ? Math.round((summary.profit / base) * 100) : null;
  }

  const helpers = { periodRange, change, series, boardColumns, topSellers, ago, margin };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  root.RoohAdmin.topSellers = topSellers; // the customer page lists each customer's favourites with it
  const { h, api, rpc, money, toast, register, imageUrl } = root.RoohAdmin;
  const TOP = 4;
  const COLUMNS = [['pending', 'قيد المراجعة'], ['confirmed', 'مؤكد'], ['packing', 'بيتجهز'], ['shipped', 'اتشحن (آخر 7 أيام)']];
  const PERIODS = [['today', 'النهارده'], ['7', '7 أيام'], ['30', '30 يوم']];
  const PERIOD_KEY = 'rou7.dash.period';
  const CARDS = 30;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs = {}, ...kids) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    el.append(...kids);
    return el;
  };
  const clock = d => d.toLocaleTimeString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'), { hour: 'numeric', minute: '2-digit' });
  const TITLE = 'الرئيسية · لوحة رُوح';
  const LIVE_MS = 30e3;
  const boardIds = b => COLUMNS.flatMap(([status]) => b[status].map(o => o.id));
  let stopLive = null;

  async function load(period) {
    const now = new Date();
    const { from, prevFrom } = periodRange(period, now);
    // shortcut: one request of up to 1000 orders across both periods; page like reports.js all() when the shop outgrows it.
    const [orders, open, rpcAlerts, products, bottles] = await Promise.all([
      api(`orders?select=id,order_number,status,total,discount,bosta_checkout_fee,created_at,customer_name,items&created_at=gte.${encodeURIComponent(prevFrom.toISOString())}&order=created_at.desc&limit=1000`),
      api('orders?select=id,order_number,status,total,created_at,customer_name&status=in.(pending,confirmed,packing,shipped)&order=created_at.desc&limit=500'),
      rpc('rooh_admin_inventory_alerts'),
      api('products?select=id,name,notes,low_stock_ml,image_url'),
      api('source_bottles?select=product_id,original_ml,remaining_ml,purchase_price,purchased_at,created_at,status&status=eq.active'),
    ]);
    // Perfume alerts follow the inventory shelf (decant ml and full-bottle count); the RPC adds the locked sizes and packaging.
    const { perfumeStock, shelfState } = root.RoohAdmin.inventory;
    const locked = new Map((rpcAlerts?.perfumes || []).map(p => [p.product_id, p.locked_sizes]));
    const alerts = {
      packaging: rpcAlerts?.packaging || [],
      perfumes: perfumeStock(products, bottles).map(r => ({ ...r, ...shelfState(r) })).filter(r => r.state !== 'ok')
        .sort((a, b) => (a.state === 'out' ? 0 : 1) - (b.state === 'out' ? 0 : 1))
        .map(r => ({ product_id: r.id, name: r.name, ml: r.ml, pieces: r.pieces, state: r.state, locked_sizes: locked.get(r.id) || [] })),
    };
    const current = orders.filter(o => new Date(o.created_at) >= from);
    const previous = orders.filter(o => new Date(o.created_at) < from);
    const movements = [];
    for (let i = 0; i < current.length; i += 100) {
      movements.push(...await api(`stock_movements?select=order_id,cost&order_id=in.(${current.slice(i, i + 100).map(o => o.id).join(',')})`));
    }
    const { buildReport, fallbackMovements } = root.RoohAdmin.report;
    const allMoves = [...movements, ...(fallbackMovements ? fallbackMovements(current, products, movements) : [])];
    const pictures = new Map(products.map(p => [p.id, p.image_url]));
    return {
      now,
      top: topSellers(current, TOP).map(t => ({ ...t, image: pictures.get(t.id) || '' })),
      summary: buildReport(current, allMoves).summary,
      prev: buildReport(previous, []).summary,
      points: series(current, period, now),
      board: boardColumns(open, now),
      alerts,
      signature: JSON.stringify([orders.map(o => [o.id, o.status, o.total]), open.map(o => [o.id, o.status]), allMoves.map(m => m.cost), alerts]),
    };
  }

  function kpi(label, value, delta, note, extra = '') {
    return h('div', { class: `kpi glass ${extra}` },
      h('span', { class: 'label' }, label),
      h('span', { class: 'value' }, value),
      delta === null || delta === undefined ? null
        : h('span', { class: `delta ${delta >= 0 ? 'up' : 'down'}`, title: 'عن الفترة اللي قبلها' }, `${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)}%`),
      note ? h('span', { class: 'muted small' }, note) : null);
  }

  // Three-quarter ring like a speed gauge; the filled part is the margin (0 to 100).
  function gauge(pct) {
    const r = 46;
    const c = 2 * Math.PI * r;
    const arc = c * 0.75;
    const fill = (Math.max(0, Math.min(100, pct || 0)) / 100) * arc;
    const ring = (cls, len, extra = {}) => svg('circle', { class: cls, cx: 60, cy: 60, r, 'stroke-dasharray': `${len} ${c}`, transform: 'rotate(135 60 60)', ...extra });
    return svg('svg', { viewBox: '0 0 120 120', class: 'gauge', 'aria-hidden': 'true' },
      svg('defs', {}, svg('linearGradient', { id: 'gaugeFill', x1: 0, y1: 1, x2: 1, y2: 0 },
        svg('stop', { offset: 0, 'stop-color': '#5EE0E8' }), svg('stop', { offset: 1, 'stop-color': '#F2C46B' }))),
      ring('track', arc),
      fill > 0 ? ring('value', fill, { stroke: 'url(#gaugeFill)' }) : '');
  }

  function profitCard(s) {
    const m = margin(s);
    return h('div', { class: 'kpi glass gauge-card' },
      h('div', { class: 'gauge-wrap' }, gauge(m), h('div', { class: 'gauge-text' }, h('strong', {}, m === null ? '—' : `${m}%`), h('span', {}, 'هامش'))),
      h('span', { class: 'label' }, 'الربح'),
      h('span', { class: 'value' }, m === null ? '—' : money(s.profit)),
      h('span', { class: 'muted small' }, s.noCost ? `${s.noCost} طلب من غير تكلفة` : 'بعد تكلفة العطر والتغليف'));
  }

  // Bars = sales only (one scale); the order count is in each bar's tooltip and the KPI above. Time runs left to right.
  function chart(points, total) {
    const W = 600, H = 180, base = H - 22, top = 8;
    const slot = W / points.length;
    const maxR = Math.max(1, ...points.map(p => p.revenue));
    const step = Math.ceil(points.length / 8);
    const el = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', direction: 'ltr', 'aria-label': `المبيعات في الفترة ${money(total)}` },
      svg('line', { class: 'grid', x1: 0, x2: W, y1: base, y2: base }));
    points.forEach((p, i) => {
      const x = i * slot;
      const bh = (p.revenue / maxR) * (base - top);
      el.append(svg('rect', { class: 'bar', x: x + slot * 0.15, y: base - bh, width: slot * 0.7, height: bh, rx: Math.min(4, slot * 0.2) },
        svg('title', {}, `${p.label}: ${money(p.revenue)} · ${p.orders} طلب`)));
      if (i % step === 0) el.append(svg('text', { class: 'axis', x: x + slot / 2, y: H - 6, 'text-anchor': 'middle' }, p.label));
    });
    return el;
  }

  // The order pipeline: one stage per status with its count, late stages in amber; the picked stage lists its orders.
  const STAGE_HINT = { shipped: 'آخر 7 أيام' };
  const STAGE_LATE = { pending: 'في المراجعة', confirmed: 'مؤكدين ومستنيين تجهيز', packing: 'بيتجهزوا' };
  function pipeline(columns, now, fresh, picked, pick) {
    const stages = [];
    COLUMNS.forEach(([status, title], i) => {
      if (i) stages.push(h('span', { class: 'stage-arrow', 'aria-hidden': 'true' }, '←'));
      const list = columns[status];
      const isNew = list.some(o => fresh.has(o.id));
      stages.push(h('button', { type: 'button', class: `stage${columns.late[status] ? ' late' : ''}${isNew ? ' fresh' : ''}`, 'aria-pressed': String(status === picked), onclick: () => pick(status) },
        h('b', {}, list.length), h('span', {}, title.replace(/ (.*)$/, '')), STAGE_HINT[status] ? h('small', {}, STAGE_HINT[status]) : null));
    });
    const lateLines = Object.entries(columns.lateCount || {}).filter(([, n]) => n > 0)
      .map(([s, n]) => h('p', { class: 'late-note' }, `${n} طلب ${STAGE_LATE[s]} بقالهم أكتر من يوم`));
    const list = columns[picked];
    return h('section', { class: 'panel glass pipeline', 'aria-label': 'خط سير الطلبات' },
      h('h2', {}, 'خط سير الطلبات'),
      h('div', { class: 'stages', role: 'group', 'aria-label': 'المراحل' }, stages),
      lateLines,
      h('div', { class: 'stage-list' },
        list.length ? list.slice(0, CARDS).map(o => h('a', { class: `board-card${fresh.has(o.id) ? ' fresh' : ''}`, href: `#orders/${o.id}` },
          h('strong', {}, o.order_number),
          h('span', { class: 'muted' }, o.customer_name || ''),
          h('span', { class: 'card-foot' }, h('span', { class: 'num' }, money(o.total)), h('span', { class: 'muted small' }, ago(o.created_at, now)))))
          : h('p', { class: 'empty' }, 'مفيش طلبات في المرحلة دي.')),
      list.length > CARDS ? h('a', { href: '#orders', class: 'muted small' }, `و ${list.length - CARDS} كمان`) : null);
  }

  // Best sellers as a shelf of their own photographs; each photo stands as tall as its share of the top seller.
  function bestSellers(top, period) {
    if (!top.length) return null;
    const max = top[0].units;
    const items = top.map(t => {
      const stand = h('div', { class: 'seller-stand' }, t.image ? h('img', { src: imageUrl(t.image), alt: '', loading: 'lazy' }) : h('span', { class: 'seller-none' }));
      stand.style.blockSize = `${Math.round(60 + 60 * t.units / max)}px`;
      return h('a', { class: 'seller', href: /^[0-9a-f-]{36}$/i.test(t.id) ? `#products/${t.id}` : '#products' },
        stand, h('strong', {}, t.name), h('span', { class: 'muted small' }, `${t.units} ${t.units === 1 ? 'مرة' : t.units <= 10 ? 'مرات' : 'مرة'}`));
    });
    return h('section', { class: 'panel glass' },
      h('h2', {}, period === 'today' ? 'الأكتر مبيعًا النهارده' : `الأكتر مبيعًا في آخر ${period} يوم`),
      h('div', { class: 'sellers' }, items));
  }

  register({
    id: 'dashboard', title: 'الرئيسية', icon: '◧',
    async render(page) {
      stopLive?.();
      let period = sessionStorage.getItem(PERIOD_KEY) || '7';
      if (!PERIOD_DAYS[period]) period = '7';
      let data = await load(period);
      const status = h('span', { class: 'muted small' });
      const body = h('div', { class: 'dash' });
      const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'الفترة' }, PERIODS.map(([id, label]) => h('button', { type: 'button', 'data-period': id, onclick: () => switchTo(id) }, label)));

      function draw(fresh = new Set()) {
        for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.period === period));
        status.textContent = `آخر تحديث ${clock(data.now)}`;
        const { summary: s, prev: p } = data;
        body.replaceChildren(
          h('section', { class: 'kpis', 'aria-label': 'ملخص الفترة' },
            kpi('المبيعات', money(s.revenue), change(s.revenue, p.revenue), null, 'accent'),
            kpi('الطلبات', s.orders, change(s.orders, p.orders)),
            kpi('متوسط الطلب', money(s.average), change(s.average, p.average)),
            profitCard(s)),
          h('div', { class: 'dash-mid' },
            h('section', { class: 'panel glass' },
              h('div', { class: 'page-head' }, h('h2', {}, period === 'today' ? 'المبيعات بالساعة' : 'المبيعات كل يوم')),
              chart(data.points, s.revenue)),
            h('section', { class: 'panel glass' }, h('h2', {}, 'تنبيهات المخزون'), alertRows(data.alerts))),
          bestSellers(data.top, period));
        body.insertBefore(pipeline(data.board, data.now, fresh, stage, s2 => { stage = s2; draw(); }), body.children[1]);
      }
      // Opens on the first stage with a late order, else the first that has orders.
      const firstStage = b => (COLUMNS.find(([s]) => b.late[s]) || COLUMNS.find(([s]) => b[s].length) || COLUMNS[0])[0];
      let stage = firstStage(data.board);

      let seen = new Set(boardIds(data.board));
      let unseen = 0;
      // Polls keep running in a background tab (browsers slow them down), so the tab title can count new orders.
      async function update(manual = false) {
        try {
          const asked = period;
          const next = await load(asked);
          // A poll for the old period that lands after a period switch must not overwrite the new data.
          if (asked !== period) return;
          if (!body.isConnected && !manual) return stop();
          const ids = boardIds(next.board);
          const fresh = new Set(ids.filter(id => !seen.has(id)));
          const changed = manual || next.signature !== data.signature;
          data = next;
          seen = new Set(ids);
          if (changed) draw(fresh);
          else status.textContent = `آخر تحديث ${clock(data.now)}`;
          if (fresh.size && document.visibilityState !== 'visible') {
            unseen += fresh.size;
            document.title = `(${unseen}) ${TITLE}`;
          }
        } catch (e) {
          if (manual) toast(e.message, 'error');
          else status.textContent = 'مش قادرين نحدّث دلوقتي';
        }
      }
      const refresh = () => update(true);
      function switchTo(id) {
        if (id === period) return;
        period = id;
        sessionStorage.setItem(PERIOD_KEY, id);
        refresh();
      }

      draw();
      const onVisible = () => {
        if (document.visibilityState !== 'visible') return;
        unseen = 0;
        if (document.title.startsWith('(')) document.title = TITLE;
        update();
      };
      const timer = setInterval(() => (body.isConnected ? update() : stop()), LIVE_MS);
      document.addEventListener('visibilitychange', onVisible);
      // Each render stops only its own timer; a stale render must never stop the live one.
      function stop() {
        clearInterval(timer);
        document.removeEventListener('visibilitychange', onVisible);
        if (stopLive === stop) stopLive = null;
      }
      stopLive = stop;
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'الرئيسية'),
          h('div', { class: 'dash-tools' }, seg, status, h('button', { class: 'btn ghost small', type: 'button', onclick: refresh }, 'حدّث'))),
        body);
    },
  });

  const ALERTS = 6;
  function alertRows(alerts) {
    const perfumes = alerts?.perfumes || [];
    const packaging = alerts?.packaging || [];
    if (!perfumes.length && !packaging.length) return h('p', { class: 'empty' }, 'المخزون تمام، مفيش حاجة قربت تخلص.');
    // Only the first few, out-of-stock first; the full list lives on the inventory shelf.
    const more = perfumes.length - ALERTS;
    return h('div', { class: 'rows' },
      perfumes.slice(0, ALERTS).map(p => h('div', { class: 'row' },
        h('div', { class: 'grow' },
          h('a', { href: `#products/${encodeURIComponent(p.product_id)}` }, p.name),
          p.locked_sizes?.length ? h('div', { class: 'muted' }, `اتقفل: ${p.locked_sizes.join('، ')}`) : null),
        h('span', { class: `pill ${p.state === 'out' ? 'off' : 'warn'}` }, [p.ml === null ? null : `${Math.round(p.ml).toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} مل`,
          p.pieces === null ? null : `${p.pieces.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} إزازة`].filter(Boolean).join(' · ')),
      )),
      packaging.map(i => h('div', { class: 'row' },
        h('div', { class: 'grow' }, i.name, h('div', { class: 'muted' }, 'تغليف')),
        h('span', { class: `pill ${i.stock_qty <= 0 ? 'off' : 'warn'}` }, `${i.stock_qty} قطعة`),
      )),
      more > 0 ? h('a', { class: 'muted small', href: '#inventory' }, `و ${more} كمان في المخزون`) : null,
    );
  }
})(typeof window === 'undefined' ? null : window);
