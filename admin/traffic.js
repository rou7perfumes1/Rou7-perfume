// Store traffic and customer movement tracker (from traffic_events + orders + customer accounts):
// live visitors on the site now, step-by-step visitor journeys, cart/checkout drop-offs, and customer actions.
// A visitor = one browser session (sessionStorage id), kept privacy-safe (no IP or user-agent).
(function (root) {
  'use strict';
  const STEPS = [
    ['page_view', 'زاروا الموقع'],
    ['product_view', 'فتحوا صفحة عطر'],
    ['add_to_cart', 'حطوا في السلة'],
    ['checkout_visit', 'فتحوا صفحة الدفع'],
    ['order_placed', 'طلبوا'],
  ];
  const STAGE_KEY = {
    page_view: 'browse',
    product_view: 'product',
    add_to_cart: 'cart',
    checkout_visit: 'checkout',
    order_placed: 'order',
  };
  const STAGE_RANK = Object.fromEntries(STEPS.map(([type], idx) => [type, idx]));
  const STAGE_LABEL = {
    browse: 'تصفح الموقع',
    product: 'تصفح عطور',
    cart: 'أضاف للسلة',
    checkout: 'وصل للدفع',
    order: 'أتمّ طلب',
  };
  const EVENT_ACTION = {
    page_view: 'فتح صفحة',
    product_view: 'تصفح عطر',
    add_to_cart: 'أضاف للسلة',
    checkout_visit: 'فتح صفحة الدفع',
    order_placed: 'أتمّ طلب',
  };
  const LIVE_MS = 5 * 60 * 1000;
  const POLL_MS = 30 * 1000;

  function dayKey(value) {
    const d = new Date(value);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  const PAGES = { '/': 'الرئيسية', '/index.html': 'الرئيسية', '/product.html': 'صفحة عطر', '/checkout.html': 'الدفع', '/account.html': 'حسابي', '/track.html': 'تتبع الطلب' };
  const pageName = path => PAGES[path] || path || 'غير معروف';
  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const digits = v => String(v || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '');
  const phoneKey = phone => digits(phone).replace(/^(?:0020|20)(?=1\d{9}$)/, '0');

  // Aggregate metrics (existing report format kept intact).
  function buildTraffic(events, now = new Date()) {
    const sessions = new Map();
    const days = new Map();
    const pages = new Map();
    const products = new Map();
    const liveSince = now.getTime() - LIVE_MS;
    const live = new Set();
    for (const e of events) {
      if (!e.session_id) continue;
      if (!sessions.has(e.session_id)) sessions.set(e.session_id, new Set());
      sessions.get(e.session_id).add(e.event_type);
      const day = dayKey(e.timestamp);
      if (!days.has(day)) days.set(day, new Set());
      days.get(day).add(e.session_id);
      if (e.event_type === 'page_view') {
        const name = pageName(e.path);
        pages.set(name, (pages.get(name) || 0) + 1);
      }
      if (e.event_type === 'product_view' && (e.product_id || e.product_name)) {
        const key = String(e.product_id || e.product_name);
        const p = products.get(key) || { id: e.product_id || null, name: e.product_name || key, views: 0, visitors: new Set() };
        p.views += 1;
        p.visitors.add(e.session_id);
        products.set(key, p);
      }
      if (new Date(e.timestamp).getTime() >= liveSince) live.add(e.session_id);
    }
    const furthest = [...sessions.values()].map(set => Math.max(...[...set].map(t => STEPS.findIndex(s => s[0] === t))));
    const funnel = STEPS.map(([type, label], i) => ({ type, label, sessions: furthest.filter(n => n >= i).length }));
    return {
      visitors: sessions.size,
      views: events.filter(e => e.event_type === 'page_view').length,
      live: live.size,
      funnel,
      days: [...days].map(([day, set]) => ({ day, visitors: set.size })).sort((a, b) => a.day.localeCompare(b.day)),
      pages: [...pages].map(([name, views]) => ({ name, views })).sort((a, b) => b.views - a.views),
      products: [...products.values()].map(p => ({ id: p.id, name: p.name, views: p.views, visitors: p.visitors.size })).sort((a, b) => b.visitors - a.visitors || b.views - a.views),
    };
  }

  function eventDetail(e) {
    if (e.event_type === 'product_view') return e.product_name || pageName(e.path);
    if (e.event_type === 'add_to_cart') {
      const qty = num(e.quantity) || 1;
      const base = e.product_name || 'عطر';
      return qty > 1 ? `${base} (${qty})` : base;
    }
    if (e.event_type === 'checkout_visit') {
      const val = num(e.cart_value);
      const cnt = num(e.item_count);
      return [cnt ? `${cnt} صنف` : '', val > 0 ? `${Math.round(val)} ج.م` : ''].filter(Boolean).join(' · ') || 'صفحة الدفع';
    }
    if (e.event_type === 'order_placed') {
      const val = num(e.order_value);
      return val > 0 ? `بقيمة ${Math.round(val)} ج.م` : 'طلب مكتمل';
    }
    return pageName(e.path);
  }

  // Individual visitor journeys sorted newest activity first, for live and historical session inspection.
  function buildVisitorSessions(events, now = new Date()) {
    const bySession = new Map();
    const sorted = [...(events || [])].filter(e => e && e.session_id && e.timestamp)
      .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    const liveSince = now.getTime() - LIVE_MS;

    for (const e of sorted) {
      let s = bySession.get(e.session_id);
      if (!s) {
        s = {
          sessionId: e.session_id,
          shortId: String(e.session_id).replace(/^sess_/, '').slice(-6).toUpperCase(),
          startedAt: e.timestamp,
          lastAt: e.timestamp,
          maxRank: -1,
          pageCount: 0,
          pages: [],
          pageSet: new Set(),
          products: new Map(),
          cartAdded: [],
          cartValue: 0,
          orderValue: 0,
          steps: [],
          source: null,
          campaign: null,
          device: null,
          returning: null,
          orderedIds: new Set(),
        };
        bySession.set(e.session_id, s);
      }
      s.lastAt = e.timestamp;
      // Visit detail (sent since the traffic_sources migration): the first value seen in the session wins.
      s.source ||= e.source || null;
      s.campaign ||= e.campaign || null;
      s.device ||= e.device || null;
      if (s.returning == null && typeof e.is_returning === 'boolean') s.returning = e.is_returning;
      if (e.event_type === 'order_placed' && Array.isArray(e.items)) for (const it of e.items) if (it?.id) s.orderedIds.add(String(it.id));
      const rank = STAGE_RANK[e.event_type] ?? 0;
      if (rank > s.maxRank) s.maxRank = rank;
      if (e.event_type === 'page_view') {
        s.pageCount += 1;
        const pName = pageName(e.path);
        if (!s.pageSet.has(pName)) { s.pageSet.add(pName); s.pages.push(pName); }
      }
      if (e.event_type === 'product_view' && (e.product_id || e.product_name)) {
        const key = String(e.product_id || e.product_name);
        const cur = s.products.get(key) || { id: e.product_id || null, name: e.product_name || key, views: 0 };
        cur.views += 1;
        s.products.set(key, cur);
      }
      if (e.event_type === 'add_to_cart') {
        const qty = num(e.quantity) || 1;
        const price = num(e.price);
        s.cartAdded.push({ id: e.product_id || null, name: e.product_name || 'عطر', qty, price });
        if (price > 0) s.cartValue += price * qty;
      }
      if (e.event_type === 'checkout_visit' && num(e.cart_value) > 0) s.cartValue = num(e.cart_value);
      if (e.event_type === 'order_placed' && num(e.order_value) > 0) s.orderValue = num(e.order_value);
      s.steps.push({
        at: e.timestamp,
        type: e.event_type,
        label: EVENT_ACTION[e.event_type] || e.event_type,
        detail: eventDetail(e),
        productId: e.product_id || null,
      });
    }

    return [...bySession.values()].map(s => {
      const stageType = (STEPS[s.maxRank] && STEPS[s.maxRank][0]) || 'page_view';
      const stage = STAGE_KEY[stageType] || 'browse';
      const isLive = new Date(s.lastAt).getTime() >= liveSince;
      return {
        sessionId: s.sessionId,
        shortId: s.shortId,
        startedAt: s.startedAt,
        lastAt: s.lastAt,
        durationMs: Math.max(0, new Date(s.lastAt) - new Date(s.startedAt)),
        isLive,
        stage,
        rank: s.maxRank,
        stageLabel: STAGE_LABEL[stage],
        abandonedCart: (stage === 'cart' || stage === 'checkout'),
        pageCount: s.pageCount,
        pages: s.pages,
        products: [...s.products.values()],
        cartAdded: s.cartAdded,
        cartValue: Math.round(s.cartValue),
        orderValue: Math.round(s.orderValue),
        steps: s.steps,
        source: s.source,
        campaign: s.campaign,
        device: s.device,
        returning: s.returning,
        orderedIds: [...s.orderedIds],
      };
    }).sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt));
  }

  const SOURCE_LABEL = {
    meta_ad: 'إعلان ميتا', facebook: 'فيسبوك', instagram: 'إنستجرام', google: 'جوجل', tiktok: 'تيك توك',
    whatsapp: 'واتساب', other: 'مواقع تانية', direct: 'دخل مباشر', unknown: 'قبل تتبع المصدر',
  };
  const DEVICE_LABEL = { mobile: 'موبايل', tablet: 'تابلت', desktop: 'كمبيوتر', unknown: 'قبل تتبع الجهاز' };
  const WEEK = ['السبت', 'الحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة'];
  const CART_RANK = STAGE_RANK.add_to_cart;
  const ORDER_RANK = STAGE_RANK.order_placed;

  // Visitors split by a session field: how many came, reached the cart, and ordered.
  function splitBy(sessions, field) {
    const groups = new Map();
    for (const s of sessions) {
      const key = s[field] || 'unknown';
      const g = groups.get(key) || { key, visitors: 0, carts: 0, orders: 0 };
      g.visitors += 1;
      if (s.rank >= CART_RANK) g.carts += 1;
      if (s.rank >= ORDER_RANK) g.orders += 1;
      groups.set(key, g);
    }
    return [...groups.values()].sort((a, b) => b.visitors - a.visitors);
  }

  // Everything the overview tab shows that the session list does not: sources, campaigns, devices,
  // new vs returning, a day/hour grid of visits, each perfume from view to order, and abandoned carts.
  function buildInsights(sessions) {
    const grid = Array.from({ length: 7 }, () => Array(12).fill(0));
    let peak = { row: 0, col: 0, n: 0 };
    const products = new Map();
    const abandoned = new Map();
    let lostValue = 0;
    for (const s of sessions) {
      const d = new Date(s.startedAt), row = (d.getDay() + 1) % 7, col = Math.floor(d.getHours() / 2);
      if (++grid[row][col] > peak.n) peak = { row, col, n: grid[row][col] };
      const touched = new Map();
      for (const p of s.products) touched.set(String(p.id || p.name), { id: p.id, name: p.name, viewed: true });
      for (const c of s.cartAdded) {
        const key = String(c.id || c.name);
        touched.set(key, { ...(touched.get(key) || { id: c.id, name: c.name }), carted: true });
      }
      for (const [key, t] of touched) {
        const p = products.get(key) || { id: t.id || null, name: t.name, viewers: 0, carts: 0, orders: 0 };
        if (t.viewed) p.viewers += 1;
        if (t.carted) p.carts += 1;
        if (s.orderedIds.includes(key)) p.orders += 1;
        products.set(key, p);
      }
      if (s.abandonedCart) {
        lostValue += s.cartValue;
        const counted = new Set(); // one cart per visitor, however many times the perfume was added
        for (const c of s.cartAdded) {
          const key = String(c.id || c.name);
          const a = abandoned.get(key) || { id: c.id || null, name: c.name, carts: 0, value: 0 };
          if (!counted.has(key)) { a.carts += 1; counted.add(key); }
          a.value += (c.price || 0) * (c.qty || 1);
          abandoned.set(key, a);
        }
      }
    }
    const campaigns = new Map();
    for (const s of sessions) {
      if (!s.campaign) continue;
      const c = campaigns.get(s.campaign) || { name: s.campaign, source: s.source, visitors: 0, orders: 0 };
      c.visitors += 1;
      if (s.stage === 'order') c.orders += 1;
      campaigns.set(s.campaign, c);
    }
    const tracked = sessions.filter(s => typeof s.returning === 'boolean');
    return {
      sources: splitBy(sessions, 'source'),
      devices: splitBy(sessions, 'device'),
      campaigns: [...campaigns.values()].sort((a, b) => b.visitors - a.visitors),
      returning: { returning: tracked.filter(s => s.returning).length, fresh: tracked.filter(s => !s.returning).length, unknown: sessions.length - tracked.length },
      hours: { cells: grid, peak, total: sessions.length },
      products: [...products.values()].sort((a, b) => b.viewers - a.viewers || b.carts - a.carts),
      abandoned: [...abandoned.values()].sort((a, b) => b.carts - a.carts || b.value - a.value),
      lostValue: Math.round(lostValue),
    };
  }

  // Merge customer orders and account registrations in the date range, linking cleanly to #customers/<key>.
  function buildCustomerMovements(orders, accounts, startIso, endIso) {
    const startMs = new Date(startIso).getTime();
    const endMs = new Date(endIso).getTime();
    const keyByAccount = new Map();
    const keyByPhone = new Map();
    for (const a of accounts || []) keyByAccount.set(a.id, `u:${a.id}`);
    const sortedOrders = [...(orders || [])].sort((a, b) => (a.user_id ? 0 : 1) - (b.user_id ? 0 : 1) || String(a.created_at).localeCompare(String(b.created_at)));
    for (const o of sortedOrders) {
      const p = phoneKey(o.phone);
      if (p && !keyByPhone.has(p)) keyByPhone.set(p, o.user_id ? `u:${o.user_id}` : `p:${p}`);
    }

    const moves = [];
    for (const a of accounts || []) {
      const ms = new Date(a.created_at).getTime();
      if (!(ms >= startMs && ms < endMs)) continue;
      moves.push({
        kind: 'signup',
        at: a.created_at,
        name: a.full_name || a.email || 'عميل جديد',
        phone: '',
        email: a.email || '',
        customerKey: `u:${a.id}`,
        orderId: null,
        orderNumber: '',
        status: '',
        total: 0,
        detail: 'أنشأ حساب في المتجر',
      });
    }
    for (const o of orders || []) {
      const ms = new Date(o.created_at).getTime();
      if (!(ms >= startMs && ms < endMs)) continue;
      const p = phoneKey(o.phone);
      const cKey = o.user_id ? `u:${o.user_id}` : (p && keyByPhone.get(p)) || (p ? `p:${p}` : `o:${o.id}`);
      const items = Array.isArray(o.items) ? o.items : [];
      const itemNames = items.map(it => it.name).filter(Boolean).slice(0, 2);
      moves.push({
        kind: 'order',
        at: o.created_at,
        name: o.customer_name || o.phone || 'عميل',
        phone: o.phone || '',
        email: '',
        customerKey: cKey,
        orderId: o.id,
        orderNumber: o.order_number || '',
        status: o.status || 'pending',
        total: Number(o.total || 0),
        detail: itemNames.length ? `${itemNames.join('، ')}${items.length > 2 ? ` +${items.length - 2}` : ''}` : 'طلب من المتجر',
      });
    }
    return moves.sort((a, b) => new Date(b.at) - new Date(a.at));
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { buildTraffic, buildVisitorSessions, buildCustomerMovements, buildInsights, dayKey };
  if (!root || !root.RoohAdmin) return;

  const { h, api, rpc, register, go, dateTime, money, statusPill, toast } = root.RoohAdmin;
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const TAB_KEY = 'rou7.traffic.tab';
  const addDays = (key, n) => { const d = new Date(`${key}T00:00:00`); d.setDate(d.getDate() + n); return dayKey(d); };
  const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : '-');
  const shortTime = iso => new Date(iso).toLocaleTimeString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'), { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const durationText = ms => {
    const sec = Math.floor(ms / 1000);
    if (sec < 60) return `${sec.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} ث`;
    const min = Math.floor(sec / 60);
    return min < 60 ? `${min.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} د` : `${Math.floor(min / 60).toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} س`;
  };
  const relativeAgo = (iso, now) => {
    const min = Math.floor((now.getTime() - new Date(iso).getTime()) / 60000);
    if (min < 1) return 'دلوقتي';
    if (min < 60) return `من ${min.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} د`;
    const hrs = Math.floor(min / 60);
    if (hrs < 24) return `من ${hrs.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} س`;
    return dateTime(iso);
  };

  async function all(path) {
    const out = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await api(`${path}&limit=1000&offset=${offset}`);
      out.push(...page);
      if (page.length < 1000) return out;
    }
  }

  function bar(share) { const fill = h('span'); fill.style.inlineSize = `${Math.max(2, Math.round(100 * share))}%`; return h('span', { class: 'grow bar', 'aria-hidden': 'true' }, fill); }
  const tile = (value, label, extra = '') => h('div', { class: `tile glass ${extra}` }, h('span', { class: 'value' }, value), h('span', { class: 'label' }, label));

  let stopLive = null;

  register({
    id: 'traffic', title: 'الزيارات والنشاط', icon: '◔',
    async render(page, [fromArg, toArg]) {
      stopLive?.();
      const today = dayKey(new Date());
      const to = DATE.test(toArg || '') ? toArg : today;
      const from = DATE.test(fromArg || '') && fromArg <= to ? fromArg : addDays(to, -6);
      const start = new Date(`${from}T00:00:00`).toISOString();
      const end = new Date(`${addDays(to, 1)}T00:00:00`).toISOString();

      async function fetchData() {
        const [events, orders, accounts] = await Promise.all([
          all(`traffic_events?select=event_type,session_id,timestamp,path,product_id,product_name,price,quantity,cart_value,item_count,order_value,items,source,campaign,device,is_returning&timestamp=gte.${encodeURIComponent(start)}&timestamp=lt.${encodeURIComponent(end)}&order=timestamp.asc,id.asc`),
          all(`orders?select=id,order_number,customer_name,phone,total,status,created_at,user_id,items&created_at=gte.${encodeURIComponent(start)}&created_at=lt.${encodeURIComponent(end)}&order=created_at.desc,id.desc`).catch(() => []),
          rpc('rooh_admin_list_customers').catch(() => []),
        ]);
        const now = new Date();
        const sessions = buildVisitorSessions(events, now);
        return {
          now,
          events,
          traffic: buildTraffic(events, now),
          sessions,
          insights: buildInsights(sessions),
          customerMoves: buildCustomerMovements(orders, accounts || [], start, end),
        };
      }

      let state = await fetchData();
      let currentTab = sessionStorage.getItem(TAB_KEY) || 'overview';
      if (!['overview', 'sessions', 'customers'].includes(currentTab)) currentTab = 'overview';
      let sessionFilter = 'all';
      let sessionQuery = '';
      let customerFilter = 'all';
      let customerQuery = '';

      const fromInput = h('input', { type: 'date', value: from, max: today, 'aria-label': 'من' });
      const toInput = h('input', { type: 'date', value: to, max: today, 'aria-label': 'لحد' });
      // One short row: quick ranges, then a custom range.
      const presets = [['النهارده', today], ['آخر 7 أيام', addDays(today, -6)], ['آخر 30 يوم', addDays(today, -29)]]
        .map(([label, f]) => h('a', { class: 'status-chip', href: `#traffic/${f}/${today}`, 'aria-current': from === f && to === today ? 'true' : null }, label));
      const range = h('form', { class: 'range-bar' },
        h('div', { class: 'status-chips', role: 'group', 'aria-label': 'فترة سريعة' }, presets),
        h('div', { class: 'range-dates' },
          h('label', {}, 'من', fromInput), h('label', {}, 'لحد', toInput),
          h('button', { class: 'btn small', type: 'submit' }, 'اعرض')));
      range.addEventListener('submit', e => { e.preventDefault(); go(`#traffic/${fromInput.value}/${toInput.value}`); });

      const statusText = h('span', { class: 'muted small' });
      const tilesBox = h('section', { class: 'tiles', 'aria-label': 'ملخص الزيارات والنشاط' });
      const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'عرض المتابعة' });
      const tabBody = h('div', { class: 'stack' });
      const rootWrap = h('div', { class: 'stack' }, tilesBox, seg, tabBody);

      function renderTiles() {
        const { traffic: t, sessions, customerMoves } = state;
        const abandoned = sessions.filter(s => s.abandonedCart).length;
        const ordered = t.funnel[t.funnel.length - 1].sessions;
        const orderMoves = customerMoves.filter(m => m.kind === 'order').length;
        const r = state.insights.returning;
        const tracked = r.returning + r.fresh;
        tilesBox.replaceChildren(
          tile(String(t.live), 'على الموقع دلوقتي (آخر 5 دقايق)', t.live ? 'accent' : ''),
          tile(String(t.visitors), tracked ? `زائر · ${r.returning} رجعوا تاني` : `زائر · ${t.views} صفحة اتفتحت`),
          tile(pct(ordered, t.visitors), `من الزوار طلبوا من الموقع (${ordered})${orderMoves > ordered ? ` · ${orderMoves} طلب في الفترة كلها` : ''}`),
          tile(money(state.insights.lostValue), `في ${abandoned} سلة اتسابت من غير طلب`),
        );
      }

      function renderSessionsTab() {
        const list = state.sessions;
        const S_FILTERS = [
          ['all', 'الكل', () => true],
          ['live', 'على الموقع دلوقتي', s => s.isLive],
          ['abandoned', 'سابوا السلة أو الدفع', s => s.abandonedCart],
          ['order', 'أتمّوا طلب', s => s.stage === 'order'],
          ['product', 'فتحوا عطور', s => s.products.length > 0],
        ];
        const chips = h('div', { class: 'status-chips', role: 'group', 'aria-label': 'فلتر جلسات الزوار' });
        const search = h('input', { type: 'search', value: sessionQuery, placeholder: 'ابحث باسم العطر أو رقم الجلسة', 'aria-label': 'بحث في الجلسات' });
        const rows = h('div', { class: 'stack' });

        function drawRows() {
          const q = sessionQuery.trim().toLowerCase();
          const test = S_FILTERS.find(([k]) => k === sessionFilter)?.[2] || (() => true);
          const shown = list.filter(s => {
            if (!test(s)) return false;
            if (!q) return true;
            const hay = `${s.shortId} ${s.pages.join(' ')} ${s.products.map(p => p.name).join(' ')} ${s.cartAdded.map(c => c.name).join(' ')}`.toLowerCase();
            return hay.includes(q);
          });
          rows.replaceChildren(...(shown.length ? shown.slice(0, 120).map(s => {
            const viewedNames = s.products.slice(0, 3).map(p => p.name);
            const summaryLine = viewedNames.length
              ? `تصفح: ${viewedNames.join('، ')}${s.products.length > 3 ? ` +${s.products.length - 3}` : ''}`
              : (s.pages.join('، ') || 'تصفح الموقع');
            const stageCls = s.stage === 'order' ? 'delivered' : s.abandonedCart ? 'warn' : '';
            return h('details', { class: `panel glass session-card${s.isLive ? ' live' : ''}`, open: s.isLive },
              h('summary', { class: 'session-head' },
                h('div', { class: 'session-id' },
                  s.isLive ? h('span', { class: 'live-dot', 'aria-label': 'متصل الآن' }) : null,
                  h('strong', { dir: 'ltr' }, `#${s.shortId}`),
                  h('span', { class: `pill ${stageCls}` }, s.stageLabel),
                  s.isLive ? h('span', { class: 'pill delivered' }, 'أونلاين') : null,
                  s.source ? h('span', { class: 'pill' }, SOURCE_LABEL[s.source] || s.source) : null,
                  s.device ? h('span', { class: 'muted small' }, `${DEVICE_LABEL[s.device] || s.device}${s.returning ? ' · راجع' : ''}`) : null),
                h('div', { class: 'grow muted small' }, summaryLine),
                h('div', { class: 'chips' },
                  s.orderValue ? h('span', { class: 'pill delivered' }, `طلب ${money(s.orderValue)}`)
                    : s.cartValue ? h('span', { class: 'pill warn' }, `سلة ${money(s.cartValue)}`) : null,
                  h('span', { class: 'muted small' }, `${relativeAgo(s.lastAt, state.now)}${s.durationMs >= 1000 ? ` · ${durationText(s.durationMs)}` : ''}`))),
              h('ol', { class: 'session-timeline' }, s.steps.map(st => h('li', { class: `step-${st.type}` },
                h('span', { class: 'muted small num', dir: 'ltr' }, shortTime(st.at)),
                h('strong', {}, st.label),
                st.productId
                  ? h('a', { href: `#products/${encodeURIComponent(st.productId)}` }, st.detail)
                  : h('span', { class: 'muted' }, st.detail)))));
          }) : [h('p', { class: 'empty' }, list.length ? 'مفيش جلسات مطابقة للفلتر ده.' : 'مفيش زيارات مسجلة في الفترة دي.')]));
        }

        for (const [k, label, test] of S_FILTERS) {
          const n = list.filter(test).length;
          const b = h('button', { type: 'button', class: 'status-chip', 'aria-pressed': String(k === sessionFilter) }, label, h('b', {}, n));
          b.addEventListener('click', () => {
            sessionFilter = k;
            for (const x of chips.children) x.setAttribute('aria-pressed', String(x === b));
            drawRows();
          });
          chips.append(b);
        }
        search.addEventListener('input', () => { sessionQuery = search.value; drawRows(); });
        drawRows();
        return h('div', { class: 'stack' },
          chips,
          h('div', { class: 'toolbar' }, search),
          rows,
          h('p', { class: 'muted small' }, 'كل جلسة بتعرض خطوات الزائر بالترتيب داخل المتجر (تصفح الصفحات، العطور، السلة، الدفع، إتمام الطلب).'));
      }

      function renderCustomersTab() {
        const list = state.customerMoves;
        const C_FILTERS = [
          ['all', 'الكل', () => true],
          ['order', 'طلبات العملاء', m => m.kind === 'order'],
          ['signup', 'حسابات جديدة', m => m.kind === 'signup'],
        ];
        const chips = h('div', { class: 'status-chips', role: 'group', 'aria-label': 'فلتر حركة العملاء' });
        const search = h('input', { type: 'search', value: customerQuery, placeholder: 'اسم العميل أو الموبايل أو رقم الطلب', 'aria-label': 'بحث في حركة العملاء' });
        const rows = h('div', { class: 'product-list table-list' });

        function drawRows() {
          const q = customerQuery.trim().toLowerCase();
          const qDigits = digits(q);
          const test = C_FILTERS.find(([k]) => k === customerFilter)?.[2] || (() => true);
          const shown = list.filter(m => {
            if (!test(m)) return false;
            if (!q) return true;
            return `${m.name} ${m.email} ${m.orderNumber} ${m.detail}`.toLowerCase().includes(q)
              || (qDigits.length >= 3 && phoneKey(m.phone).includes(qDigits));
          });
          rows.replaceChildren(...(shown.length ? shown.slice(0, 150).map(m => h('article', { class: 'product-row order-row glass' },
          h('a', {
            class: 'names',
            href: m.kind === 'order' && m.orderId ? `#orders/${encodeURIComponent(m.orderId)}` : `#customers/${encodeURIComponent(m.customerKey)}`,
          },
            h('strong', {}, m.name),
            h('span', {}, [m.phone || m.email, m.orderNumber, m.detail].filter(Boolean).join(' · ')),
            h('span', {}, dateTime(m.at))),
          h('div', { class: 'price' },
            m.kind === 'order' ? h('strong', {}, money(m.total)) : null,
            h('div', { class: 'chips' },
              m.kind === 'order' ? statusPill(m.status) : h('span', { class: 'pill delivered' }, 'حساب جديد'),
              h('a', { class: 'btn small ghost', href: `#customers/${encodeURIComponent(m.customerKey)}` }, 'ملف العميل')))))
          : [h('p', { class: 'empty' }, list.length ? 'مفيش حركة عملاء مطابقة للبحث ده.' : 'مفيش طلبات أو تسجيلات عملاء في الفترة دي.')]));
        }

        for (const [k, label, test] of C_FILTERS) {
          const n = list.filter(test).length;
          const b = h('button', { type: 'button', class: 'status-chip', 'aria-pressed': String(k === customerFilter) }, label, h('b', {}, n));
          b.addEventListener('click', () => {
            customerFilter = k;
            for (const x of chips.children) x.setAttribute('aria-pressed', String(x === b));
            drawRows();
          });
          chips.append(b);
        }
        search.addEventListener('input', () => { customerQuery = search.value; drawRows(); });
        drawRows();
        return h('div', { class: 'stack' }, chips, h('div', { class: 'toolbar' }, search), rows);
      }

      const productLink = p => (p.id ? h('a', { href: `#products/${encodeURIComponent(p.id)}` }, p.name) : h('span', {}, p.name));
      const panel = (title, ...kids) => h('section', { class: 'panel glass stack' }, h('h2', {}, title), ...kids);
      const none = text => h('p', { class: 'empty' }, text);

      // A table of groups (sources, devices): visitors as a bar, then cart, orders and the rate.
      function groupTable(groups, labels, caption) {
        const peak = Math.max(1, ...groups.map(g => g.visitors));
        return h('table', { class: 'sizes-table traffic-table' },
          h('caption', { class: 'visually-hidden' }, caption),
          h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'زوار'), h('th', {}, 'سلة'), h('th', {}, 'طلب'), h('th', {}, 'تحويل'))),
          h('tbody', {}, groups.map(g => h('tr', { class: g.key === 'unknown' ? 'muted' : '' },
            h('th', { scope: 'row' }, labels[g.key] || g.key),
            h('td', {}, h('div', { class: 'cell-bar' }, bar(g.visitors / peak), h('span', { class: 'num' }, String(g.visitors)))),
            h('td', { class: 'num' }, String(g.carts)), h('td', { class: 'num' }, String(g.orders)),
            h('td', { class: 'num' }, pct(g.orders, g.visitors))))));
      }

      function heatGrid(hours) {
        if (!hours.total) return none('مفيش زيارات في الفترة دي.');
        const slot = c => `${c * 2}–${c * 2 + 2}`;
        const grid = h('div', { class: 'heat', role: 'table', 'aria-label': 'الزوار حسب اليوم والساعة' },
          h('span', { role: 'columnheader' }), [...Array(12).keys()].map(c => h('span', { class: 'heat-hour', role: 'columnheader' }, String(c * 2))));
        hours.cells.forEach((row, r) => {
          grid.append(h('span', { class: 'heat-day', role: 'rowheader' }, WEEK[r]));
          row.forEach((n, c) => {
            const cell = h('span', { class: 'heat-cell', role: 'cell', title: `${WEEK[r]} ${slot(c)}: ${n} زائر`, 'aria-label': `${WEEK[r]} من ${slot(c)}: ${n} زائر` });
            if (n) cell.style.backgroundColor = `rgba(127, 168, 255, ${(0.15 + 0.85 * (n / hours.peak.n)).toFixed(2)})`;
            grid.append(cell);
          });
        });
        return h('div', { class: 'stack' }, grid,
          h('p', { class: 'muted small' }, `أكتر وقت: ${WEEK[hours.peak.row]} من ${slot(hours.peak.col)} (${hours.peak.n} زائر). أحسن وقت تنزل فيه بوست أو تشغّل إعلان.`));
      }

      function renderOverviewTab() {
        const t = state.traffic;
        const i = state.insights;
        const top = Math.max(1, t.funnel[0].sessions);
        const peakDay = Math.max(1, ...t.days.map(d => d.visitors));
        const peakPage = Math.max(1, ...t.pages.map(p => p.views));
        const hasDetail = i.sources.some(s => s.key !== 'unknown');
        const detailNote = hasDetail ? null : h('p', { class: 'muted small' }, 'المصدر والجهاز بيتسجلوا من يوم تشغيل التحديث ده، فالزيارات القديمة بتظهر "قبل التتبع".');
        const products = i.products.filter(p => p.viewers || p.carts).slice(0, 12);
        return h('div', { class: 'stack' },
          h('div', { class: 'two-col' },
            panel('من الزيارة للطلب',
              h('div', { class: 'rows' }, t.funnel.map((s, n) => h('div', { class: 'row day-bar' },
                h('span', {}, s.label), bar(s.sessions / top),
                h('span', { class: 'num' }, `${s.sessions}${n ? ` · ${pct(s.sessions, t.funnel[n - 1].sessions)}` : ''}`)))),
              h('p', { class: 'muted small' }, 'النسبة = من الخطوة اللي قبلها. الزائر = جلسة متصفح واحدة.')),
            panel('الزوار جايين منين', groupTable(i.sources, SOURCE_LABEL, 'الزوار حسب المصدر'), detailNote,
              i.campaigns.length ? h('details', {}, h('summary', {}, `الحملات (${i.campaigns.length})`),
                h('div', { class: 'rows' }, i.campaigns.map(c => h('div', { class: 'row' },
                  h('span', { dir: 'auto' }, c.name), h('span', { class: 'muted small' }, SOURCE_LABEL[c.source] || ''),
                  h('span', { class: 'num' }, `${c.visitors} زائر · ${c.orders} طلب`))))) : null)),
          h('div', { class: 'two-col' },
            panel('الجهاز', groupTable(i.devices, DEVICE_LABEL, 'الزوار حسب الجهاز')),
            panel('جديد ولا راجع',
              (i.returning.returning + i.returning.fresh)
                ? h('div', { class: 'rows' }, [['زوار جداد', i.returning.fresh], ['رجعوا تاني', i.returning.returning]].map(([label, n]) => h('div', { class: 'row day-bar' },
                  h('span', {}, label), bar(n / Math.max(1, i.returning.fresh + i.returning.returning)), h('span', { class: 'num' }, `${n} · ${pct(n, i.returning.fresh + i.returning.returning)}`))))
                : none('لسه مفيش زيارات متسجل فيها ده.'),
              i.returning.unknown ? h('p', { class: 'muted small' }, `${i.returning.unknown} زيارة قبل التتبع مش محسوبة هنا.`) : null)),
          panel('كل عطر من الفرجة للطلب',
            products.length ? h('table', { class: 'sizes-table traffic-table' },
              h('thead', {}, h('tr', {}, h('th', {}, 'العطر'), h('th', {}, 'اتفرجوا'), h('th', {}, 'حطوه في السلة'), h('th', {}, 'طلبوه'), h('th', {}, 'من الفرجة للسلة'))),
              h('tbody', {}, products.map(p => h('tr', { class: p.viewers >= 3 && !p.carts ? 'flag' : '' },
                h('th', { scope: 'row' }, productLink(p)),
                h('td', { class: 'num' }, String(p.viewers)), h('td', { class: 'num' }, String(p.carts)), h('td', { class: 'num' }, String(p.orders)),
                h('td', { class: 'num' }, p.viewers ? pct(p.carts, p.viewers) : '-')))))
              : none('محدش فتح صفحة عطر في الفترة دي.'),
            h('p', { class: 'muted small' }, 'العطر المعلّم اتفرج عليه 3 أو أكتر ومحدش حطه في السلة: راجع السعر أو الصور أو الوصف.')),
          h('div', { class: 'two-col' },
            panel('سلال اتسابت',
              i.abandoned.length ? h('div', { class: 'rows' }, i.abandoned.slice(0, 10).map(a => h('div', { class: 'row' },
                productLink(a), h('span', { class: 'num' }, `${a.carts} سلة${a.value ? ` · ${money(a.value)}` : ''}`))))
                : none('مفيش سلال اتسابت.'),
              h('p', { class: 'muted small' }, 'تفاصيل كل زائر ساب سلته في "حركة الزوار" ← "سابوا السلة أو الدفع".')),
            panel('الناس بتزور إمتى', heatGrid(i.hours))),
          h('div', { class: 'two-col' },
            panel('الزوار كل يوم',
              t.days.length ? h('div', { class: 'rows' }, t.days.map(d => h('div', { class: 'row day-bar' },
                h('span', { class: 'muted', dir: 'ltr' }, d.day.slice(5)), bar(d.visitors / peakDay), h('span', { class: 'num' }, String(d.visitors)))))
                : none('مفيش.')),
            panel('الصفحات',
              t.pages.length ? h('div', { class: 'rows' }, t.pages.slice(0, 10).map(p => h('div', { class: 'row day-bar' },
                h('span', { dir: 'auto' }, p.name), bar(p.views / peakPage), h('span', { class: 'num' }, String(p.views)))))
                : none('مفيش.'))),
        );
      }

      function drawTabs() {
        const TABS = [
          ['overview', 'نظرة عامة', renderOverviewTab],
          ['sessions', `حركة الزوار (${state.sessions.length})`, renderSessionsTab],
          ['customers', `حركة العملاء (${state.customerMoves.length})`, renderCustomersTab],
        ];
        seg.replaceChildren(...TABS.map(([id, label]) => h('button', {
          type: 'button', 'aria-pressed': String(currentTab === id),
          onclick: () => { currentTab = id; sessionStorage.setItem(TAB_KEY, id); drawTabs(); },
        }, label)));
        tabBody.replaceChildren(TABS.find(([id]) => id === currentTab)[2]());
      }

      function renderAll() {
        statusText.textContent = `آخر تحديث ${shortTime(state.now)}`;
        renderTiles();
        drawTabs();
      }

      async function refresh(manual = false) {
        try {
          const next = await fetchData();
          if (!rootWrap.isConnected && !manual) return stop();
          state = next;
          renderAll();
        } catch (e) {
          if (manual) toast(e.message, 'error');
        }
      }

      const timer = setInterval(() => (rootWrap.isConnected ? refresh() : stop()), POLL_MS);
      function stop() {
        clearInterval(timer);
        if (stopLive === stop) stopLive = null;
      }
      stopLive = stop;

      renderAll();
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'الزيارات والنشاط'),
          h('div', { class: 'dash-tools' }, statusText, h('button', { class: 'btn ghost small', type: 'button', onclick: () => refresh(true) }, 'حدّث'))),
        range,
        rootWrap,
      );
    },
  });
})(typeof window === 'undefined' ? null : window);
