// Store traffic from traffic_events (written by analytics.js on the store): visitors, the path from
// a visit to an order, pages and perfumes people look at, and who is on the site right now.
// A visitor = one browser session (sessionStorage id), so a closed tab and a new visit count twice.
(function (root) {
  'use strict';
  const STEPS = [
    ['page_view', 'زاروا الموقع'],
    ['product_view', 'فتحوا صفحة عطر'],
    ['add_to_cart', 'حطوا في السلة'],
    ['checkout_visit', 'فتحوا صفحة الدفع'],
    ['order_placed', 'طلبوا'],
  ];

  function dayKey(value) {
    const d = new Date(value);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  const PAGES = { '/': 'الرئيسية', '/index.html': 'الرئيسية', '/product.html': 'صفحة عطر', '/checkout.html': 'الدفع', '/account.html': 'حسابي', '/track.html': 'تتبع الطلب' };
  const pageName = path => PAGES[path] || path || 'غير معروف';

  // events: rows of traffic_events in the range; now: Date for the "on the site now" count.
  function buildTraffic(events, now = new Date()) {
    const sessions = new Map(); // session -> Set of event types
    const days = new Map();     // day -> Set of sessions
    const pages = new Map();
    const products = new Map();
    const liveSince = now.getTime() - 5 * 60 * 1000;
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
    // A session counts at every step it reached, so a direct link to a perfume still counts as a visit.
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

  if (typeof module !== 'undefined' && module.exports) module.exports = { buildTraffic, dayKey };
  if (!root || !root.RoohAdmin) return;

  const { h, api, register, go } = root.RoohAdmin;
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const addDays = (key, n) => { const d = new Date(`${key}T00:00:00`); d.setDate(d.getDate() + n); return dayKey(d); };
  const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : '-');

  async function all(path) {
    const out = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await api(`${path}&limit=1000&offset=${offset}`);
      out.push(...page);
      if (page.length < 1000) return out;
    }
  }

  // Width set through CSSOM: the admin CSP blocks inline style attributes.
  function bar(share) { const fill = h('span'); fill.style.inlineSize = `${Math.max(2, Math.round(100 * share))}%`; return h('span', { class: 'grow bar', 'aria-hidden': 'true' }, fill); }
  const tile = (value, label) => h('div', { class: 'tile glass' }, h('span', { class: 'value' }, value), h('span', { class: 'label' }, label));

  register({
    id: 'traffic', title: 'الزيارات', icon: '◔', hidden: true, navAs: 'reports',
    async render(page, [fromArg, toArg]) {
      const today = dayKey(new Date());
      const to = DATE.test(toArg || '') ? toArg : today;
      const from = DATE.test(fromArg || '') && fromArg <= to ? fromArg : addDays(to, -6);
      const start = new Date(`${from}T00:00:00`).toISOString();
      const end = new Date(`${addDays(to, 1)}T00:00:00`).toISOString();
      const events = await all(`traffic_events?select=event_type,session_id,timestamp,path,product_id,product_name&timestamp=gte.${encodeURIComponent(start)}&timestamp=lt.${encodeURIComponent(end)}&order=timestamp.asc`);
      const t = buildTraffic(events);

      const fromInput = h('input', { type: 'date', value: from, max: today, 'aria-label': 'من' });
      const toInput = h('input', { type: 'date', value: to, max: today, 'aria-label': 'لحد' });
      const range = h('form', { class: 'toolbar' }, 'من', fromInput, 'لحد', toInput, h('button', { class: 'btn primary small', type: 'submit' }, 'اعرض'));
      range.addEventListener('submit', e => { e.preventDefault(); go(`#traffic/${fromInput.value}/${toInput.value}`); });
      const presets = h('div', { class: 'toolbar' }, [['النهارده', today], ['آخر 7 أيام', addDays(today, -6)], ['آخر 30 يوم', addDays(today, -29)]]
        .map(([label, f]) => h('a', { class: 'btn ghost small', href: `#traffic/${f}/${today}` }, label)));

      const top = Math.max(1, t.funnel[0].sessions);
      const peakDay = Math.max(1, ...t.days.map(d => d.visitors));
      const peakProduct = Math.max(1, ...t.products.map(p => p.visitors));
      const peakPage = Math.max(1, ...t.pages.map(p => p.views));
      const ordered = t.funnel[t.funnel.length - 1].sessions;
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'الزيارات'),
          h('button', { class: 'btn ghost small', type: 'button', onclick: () => root.RoohAdmin.route() }, 'حدّث')),
        h('section', { class: 'panel glass stack' }, range, presets),
        h('section', { class: 'tiles', 'aria-label': 'ملخص الزيارات' },
          tile(String(t.live), 'على الموقع دلوقتي (آخر 5 دقايق)'),
          tile(String(t.visitors), 'زائر'),
          tile(String(t.views), 'صفحة اتفتحت'),
          tile(pct(ordered, t.visitors), `من الزوار طلبوا (${ordered})`)),
        events.length ? null : h('p', { class: 'empty' }, 'مفيش زيارات متسجلة في الفترة دي.'),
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
    },
  });
})(typeof window === 'undefined' ? null : window);
