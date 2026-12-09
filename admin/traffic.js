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
        };
        bySession.set(e.session_id, s);
      }
      s.lastAt = e.timestamp;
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
        stageLabel: STAGE_LABEL[stage],
        abandonedCart: (stage === 'cart' || stage === 'checkout'),
        pageCount: s.pageCount,
        pages: s.pages,
        products: [...s.products.values()],
        cartAdded: s.cartAdded,
        cartValue: Math.round(s.cartValue),
        orderValue: Math.round(s.orderValue),
        steps: s.steps,
      };
    }).sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt));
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

  if (typeof module !== 'undefined' && module.exports) module.exports = { buildTraffic, buildVisitorSessions, buildCustomerMovements, dayKey };
  if (!root || !root.RoohAdmin) return;

  const { h, api, rpc, register, go, dateTime, money, statusPill, toast } = root.RoohAdmin;
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const TAB_KEY = 'rou7.traffic.tab';
  const addDays = (key, n) => { const d = new Date(`${key}T00:00:00`); d.setDate(d.getDate() + n); return dayKey(d); };
  const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : '-');
  const shortTime = iso => new Date(iso).toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const durationText = ms => {
    const sec = Math.floor(ms / 1000);
    if (sec < 60) return `${sec.toLocaleString('ar-EG-u-nu-latn')} ث`;
    const min = Math.floor(sec / 60);
    return min < 60 ? `${min.toLocaleString('ar-EG-u-nu-latn')} د` : `${Math.floor(min / 60).toLocaleString('ar-EG-u-nu-latn')} س`;
  };
  const relativeAgo = (iso, now) => {
    const min = Math.floor((now.getTime() - new Date(iso).getTime()) / 60000);
    if (min < 1) return 'دلوقتي';
    if (min < 60) return `من ${min.toLocaleString('ar-EG-u-nu-latn')} د`;
    const hrs = Math.floor(min / 60);
    if (hrs < 24) return `من ${hrs.toLocaleString('ar-EG-u-nu-latn')} س`;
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
          all(`traffic_events?select=event_type,session_id,timestamp,path,product_id,product_name,price,quantity,cart_value,item_count,order_value&timestamp=gte.${encodeURIComponent(start)}&timestamp=lt.${encodeURIComponent(end)}&order=timestamp.asc`),
          api(`orders?select=id,order_number,customer_name,phone,total,status,created_at,user_id,items&created_at=gte.${encodeURIComponent(start)}&created_at=lt.${encodeURIComponent(end)}&order=created_at.desc&limit=500`).catch(() => []),
          rpc('rooh_admin_list_customers').catch(() => []),
        ]);
        const now = new Date();
        return {
          now,
          events,
          traffic: buildTraffic(events, now),
          sessions: buildVisitorSessions(events, now),
          customerMoves: buildCustomerMovements(orders, accounts || [], start, end),
        };
      }

      let state = await fetchData();
      let currentTab = sessionStorage.getItem(TAB_KEY) || 'sessions';
      if (!['sessions', 'customers', 'stats'].includes(currentTab)) currentTab = 'sessions';
      let sessionFilter = 'all';
      let sessionQuery = '';
      let customerFilter = 'all';
      let customerQuery = '';

      const fromInput = h('input', { type: 'date', value: from, max: today, 'aria-label': 'من' });
      const toInput = h('input', { type: 'date', value: to, max: today, 'aria-label': 'لحد' });
      const range = h('form', { class: 'toolbar' }, 'من', fromInput, 'لحد', toInput, h('button', { class: 'btn primary small', type: 'submit' }, 'اعرض'));
      range.addEventListener('submit', e => { e.preventDefault(); go(`#traffic/${fromInput.value}/${toInput.value}`); });
      const presets = h('div', { class: 'toolbar' }, [['النهارده', today], ['آخر 7 أيام', addDays(today, -6)], ['آخر 30 يوم', addDays(today, -29)]]
        .map(([label, f]) => h('a', { class: `btn ghost small${from === f && to === today ? ' active' : ''}`, href: `#traffic/${f}/${today}` }, label)));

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
        tilesBox.replaceChildren(
          tile(String(t.live), 'على الموقع دلوقتي (آخر 5 دقايق)', t.live ? 'accent' : ''),
          tile(String(t.visitors), `جلسة زائر · ${t.views} فتح صفحة`),
          tile(String(abandoned), 'سابوا السلة أو صفحة الدفع'),
          tile(String(orderMoves || ordered), `طلبات مسجلة · تحويل ${pct(ordered, t.visitors)}`),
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
                  s.isLive ? h('span', { class: 'pill delivered' }, 'أونلاين') : null),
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

      function renderStatsTab() {
        const t = state.traffic;
        const top = Math.max(1, t.funnel[0].sessions);
        const peakDay = Math.max(1, ...t.days.map(d => d.visitors));
        const peakProduct = Math.max(1, ...t.products.map(p => p.visitors));
        const peakPage = Math.max(1, ...t.pages.map(p => p.views));
        return h('div', { class: 'stack' },
          h('section', { class: 'panel glass stack' }, h('h2', {}, 'من الزيارة للطلب'),
            h('div', { class: 'rows' }, t.funnel.map((s, i) => h('div', { class: 'row day-bar' },
              h('span', {}, s.label), bar(s.sessions / top),
              h('span', { class: 'num' }, `${s.sessions}${i ? ` · ${pct(s.sessions, t.funnel[i - 1].sessions)} من اللي قبلها` : ''}`)))),
            h('p', { class: 'muted small' }, 'الزائر = جلسة متصفح واحدة. اللي عنده مانع إعلانات ممكن ما يتحسبش.')),
          h('section', { class: 'panel glass stack' }, h('h2', {}, 'الزوار كل يوم'),
            t.days.length ? h('div', { class: 'rows' }, t.days.map(d => h('div', { class: 'row day-bar' },
              h('span', { class: 'muted', dir: 'ltr' }, d.day.slice(5)), bar(d.visitors / peakDay), h('span', { class: 'num' }, String(d.visitors)))))
              : h('p', { class: 'empty' }, 'مفيش.')),
          h('div', { class: 'two-col' },
            h('section', { class: 'panel glass stack' }, h('h2', {}, 'أكتر العطور اتفرج عليها'),
              t.products.length ? h('div', { class: 'rows' }, t.products.slice(0, 15).map(p => h('div', { class: 'row day-bar' },
                p.id ? h('a', { href: `#products/${encodeURIComponent(p.id)}` }, p.name) : h('span', {}, p.name),
                bar(p.visitors / peakProduct), h('span', { class: 'num' }, `${p.visitors} زائر · ${p.views} مرة`))))
                : h('p', { class: 'empty' }, 'مفيش.')),
            h('section', { class: 'panel glass stack' }, h('h2', {}, 'الصفحات'),
              t.pages.length ? h('div', { class: 'rows' }, t.pages.slice(0, 10).map(p => h('div', { class: 'row day-bar' },
                h('span', { dir: 'auto' }, p.name), bar(p.views / peakPage), h('span', { class: 'num' }, String(p.views)))))
                : h('p', { class: 'empty' }, 'مفيش.'))),
        );
      }

      function drawTabs() {
        const TABS = [
          ['sessions', `حركة الزوار (${state.sessions.length})`, renderSessionsTab],
          ['customers', `حركة العملاء (${state.customerMoves.length})`, renderCustomersTab],
          ['stats', 'القمع والإحصائيات', renderStatsTab],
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
        h('section', { class: 'panel glass stack' }, range, presets),
        rootWrap,
      );
    },
  });
})(typeof window === 'undefined' ? null : window);
