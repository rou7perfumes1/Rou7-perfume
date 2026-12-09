// Staff and their roles, and the activity log. Admin only (the database checks it too).
// A new staff member first makes an account from the account page and confirms the email; then the admin adds the email here.
(function (root) {
  'use strict';
  const ROLES = { admin: 'أدمن (كل حاجة)', packer: 'تجهيز وشحن', support: 'خدمة عملاء' };
  const TARGET = {
    orders: 'طلب', products: 'عطر', product_variants: 'حجم', brands: 'براند', categories: 'تقسيمة', coupons: 'كوبون',
    shipping_rates: 'شحن', product_reviews: 'تقييم', customer_messages: 'رسالة لعميل', source_bottles: 'إزازة أم',
    packaging_items: 'تغليف', packaging_rules: 'قاعدة تغليف', users: 'صلاحيات',
  };
  const ACTION = { insert: 'أضاف', update: 'عدّل', delete: 'مسح', roles: 'غيّر صلاحيات' };

  // One log row as an Arabic sentence (without the person and time).
  function describeActivity(a, statusLabel = s => s) {
    const what = TARGET[a.target] || a.target;
    const label = a.label === '__system_announcements__' ? 'إعدادات المتجر' : a.label;
    const d = a.details || {};
    if (a.action === 'roles') return `${ACTION.roles} ${label}: ${(d.to || []).map(r => ROLES[r] || r).join('، ') || 'شال كل الأدوار'}`;
    if (d.from !== undefined && d.to !== undefined) return `${what} ${label || ''}: ${statusLabel(d.from)} ← ${statusLabel(d.to)}`.replace(/\s+/g, ' ');
    return `${ACTION[a.action] || a.action} ${what}${label ? ` ${label}` : ''}`;
  }

  // Database column names -> words the owner reads in the log. Bookkeeping columns and anything unknown stay out.
  const FIELD = {
    name: 'الاسم', latin: 'الاسم الإنجليزي', title: 'العنوان', label: 'الاسم', description: 'الوصف', slug: 'الرابط',
    price: 'السعر', compare_at_price: 'السعر قبل الخصم', image_url: 'الصورة', logo_url: 'اللوجو', in_stock: 'متاح',
    notes: 'المخزون والتكلفة', brand_id: 'البراند', concentration: 'التركيز', family: 'العائلة', category: 'الفئة',
    sort_order: 'الترتيب', is_active: 'التفعيل', enabled: 'التفعيل', status: 'الحالة', size_ml: 'الحجم',
    remaining_ml: 'المل الباقي', original_ml: 'حجم الإزازة', purchase_price: 'سعر الشراء', purchased_at: 'تاريخ الشراء',
    supplier: 'المورد', unit_cost: 'السعر', stock_qty: 'الكمية', qty: 'الكمية', low_stock_qty: 'حد التنبيه',
    low_stock_ml: 'حد التنبيه', track_stock: 'تتبع المخزون', variant_kind: 'النوع', fee: 'سعر الشحن', code: 'الكود',
    value: 'القيمة', starts_at: 'البداية', ends_at: 'النهاية', max_uses: 'عدد مرات الاستخدام', rating: 'التقييم',
    body: 'النص', comment: 'النص', approved: 'الموافقة', is_approved: 'الموافقة', content: 'المحتوى', data: 'المحتوى',
  };
  const changedFields = list => [...new Set((list || []).map(f => FIELD[f]).filter(Boolean))].join('، ');

  // ── Grouping for the team cards and the log ──
  const DAY = 864e5;
  const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const daysAgo = (t, now) => Math.round((dayStart(now) - dayStart(t)) / DAY); // round: a DST day is 23 or 25 hours

  // Newest first in, newest day first out; label is null past yesterday (the page prints the date).
  function groupByDay(log, now = Date.now()) {
    const out = [];
    for (const a of log) {
      const day = dayStart(a.created_at);
      if (out.at(-1)?.day !== day) {
        const ago = daysAgo(day, now);
        out.push({ day, label: ago === 0 ? 'النهارده' : ago === 1 ? 'إمبارح' : null, items: [] });
      }
      out.at(-1).items.push(a);
    }
    return out;
  }

  // Changes per day for one person, oldest day first, today last.
  function activityStrip(log, email, now = Date.now(), days = 14) {
    const out = Array(days).fill(0);
    for (const a of log) {
      if (a.email !== email) continue;
      const i = days - 1 - daysAgo(a.created_at, now);
      if (i >= 0 && i < days) out[i] += 1;
    }
    return out;
  }

  const countBy = (list, key) => list.reduce((m, a) => m.set(key(a), (m.get(key(a)) || 0) + 1), new Map());

  // One group per thing changed (an order, a perfume...), in the order of its latest change.
  function groupByTarget(log) {
    const groups = new Map();
    for (const a of log) {
      const key = `${a.target}:${a.target_id || a.label || ''}`;
      if (!groups.has(key)) groups.set(key, { target: a.target, target_id: a.target_id, label: a.label, items: [] });
      groups.get(key).items.push(a);
    }
    return [...groups.values()];
  }

  // An order's status path, oldest first: where it started, then each change with who made it.
  function statusTrail(items) {
    const steps = items.filter(a => a.details?.from !== undefined && a.details?.to !== undefined).reverse();
    if (!steps.length) return [];
    return [{ status: steps[0].details.from }, ...steps.map(a => ({ status: a.details.to, email: a.email, at: a.created_at }))];
  }

  // Team members to look at: no authenticator app yet, or no sign-in for staleDays.
  function staffAlerts(staff, now = Date.now(), staleDays = 30) {
    return {
      noTotp: staff.filter(s => !s.has_totp),
      stale: staff.filter(s => !s.last_sign_in_at || now - new Date(s.last_sign_in_at).getTime() > staleDays * DAY),
    };
  }

  const helpers = { describeActivity, changedFields, groupByDay, activityStrip, groupByTarget, statusTrail, staffAlerts };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, rpc, toast, dateTime, register, go, ORDER_STATUS } = root.RoohAdmin;

  function roleForm(email = '', current = []) {
    const emailInput = h('input', { type: 'email', value: email, required: true, readonly: Boolean(email), dir: 'ltr', autocomplete: 'off' });
    const boxes = Object.entries(ROLES).map(([id, label]) => ({ id, el: h('input', { type: 'checkbox', checked: current.includes(id) }), label }));
    const error = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn primary', type: 'submit' }, email ? 'حفظ الصلاحيات' : 'إضافة');
    const form = h('form', { class: 'panel glass stack' },
      h('h2', {}, email ? `صلاحيات ${email}` : 'إضافة حد للفريق'),
      h('label', {}, 'الإيميل', emailInput),
      h('fieldset', { class: 'stack' }, h('legend', {}, 'الأدوار'), boxes.map(b => h('label', { class: 'check' }, b.el, b.label))),
      h('p', { class: 'muted small' }, 'لازم يكون عامل حساب من صفحة الحساب ومأكد الإيميل. أول ما يدخل اللوحة هيفعّل تطبيق المصادقة. لو شلت كل الأدوار، بيخرج من الفريق على طول.'),
      error, h('div', { class: 'row-actions' }, save, h('a', { class: 'btn ghost', href: '#users' }, 'رجوع')));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const chosen = boxes.filter(b => b.el.checked).map(b => b.id);
      if (!email && !chosen.length) { error.textContent = 'اختار دور واحد على الأقل.'; return; }
      if (email && !chosen.length && !root.confirm(`${email} هيخرج من الفريق ومش هيقدر يدخل اللوحة. متأكد؟`)) return;
      save.disabled = true; error.textContent = '';
      try {
        await rpc('rooh_admin_set_staff_roles', { p_email: emailInput.value, p_roles: chosen });
        toast('الصلاحيات اتحفظت.');
        go('#users');
      } catch (e) { error.textContent = e.message; save.disabled = false; }
    });
    return form;
  }

  const STATUS = st => ORDER_STATUS[st] || st;
  const SECTION_ICON = {
    orders: 'orders', products: 'products', product_variants: 'products', brands: 'brands', categories: 'categories',
    coupons: 'coupons', shipping_rates: 'shipping', product_reviews: 'reviews', customer_messages: 'customers',
    source_bottles: 'inventory', packaging_items: 'inventory', packaging_rules: 'inventory', users: 'users',
  };
  function targetIcon(target) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `/admin/icons.svg#${SECTION_ICON[target] || 'settings'}`);
    svg.append(use);
    return h('span', { class: 'log-icon' }, svg);
  }
  const clock = t => new Date(t).toLocaleTimeString((globalThis.RoohAdminLocale || 'ar-EG'), { hour: 'numeric', minute: '2-digit' });
  const dayName = t => new Date(t).toLocaleDateString((globalThis.RoohAdminLocale || 'ar-EG'), { weekday: 'long', day: 'numeric', month: 'long' });
  const sinceText = t => {
    if (!t) return 'لسه مادخلش';
    const mins = Math.round((Date.now() - new Date(t).getTime()) / 6e4);
    if (mins < 60) return 'دخل من شوية';
    if (mins < 1440) return `دخل من ${Math.round(mins / 60)} ساعة`;
    return `آخر دخول ${dateTime(t)}`;
  };

  function teamCard(s, log) {
    const strip = activityStrip(log, s.email);
    const peak = Math.max(1, ...strip);
    const total = strip.reduce((a, b) => a + b, 0);
    const bars = h('span', { class: 'team-strip', 'aria-hidden': 'true' }, strip.map((n, i) => {
      const bar = h('i', { class: i === strip.length - 1 ? 'today' : '' });
      bar.style.blockSize = `${n ? Math.max(12, Math.round((n / peak) * 100)) : 4}%`;
      return bar;
    }));
    return h('article', { class: 'team-card panel glass' },
      h('div', { class: 'team-who' },
        h('span', { class: 'avatar' }, (s.email || '?')[0].toUpperCase()),
        h('div', { class: 'grow' },
          h('strong', { dir: 'ltr' }, s.email), s.is_me ? h('span', { class: 'muted' }, ' (إنت)') : null,
          h('div', { class: 'muted small' }, sinceText(s.last_sign_in_at)))),
      h('div', { class: 'team-pills' },
        s.roles.map(r => h('span', { class: 'pill' }, ROLES[r] || r)),
        h('span', { class: `pill ${s.has_totp ? 'delivered' : 'warn'}` }, s.has_totp ? 'المصادقة متفعلة' : 'من غير مصادقة')),
      h('div', { class: 'team-activity' }, bars,
        h('span', { class: 'muted small' }, total ? `${total} تعديل في 14 يوم` : 'مفيش تعديلات في 14 يوم')),
      h('a', { class: 'btn ghost small', href: `#users/edit/${encodeURIComponent(s.email)}` }, 'تعديل الصلاحيات'));
  }

  // The log under the team: filter by person and by kind, then by day or by the thing changed.
  function activityLog(log, state, redraw) {
    const byPerson = state.who ? log.filter(a => a.email === state.who) : log;
    const shown = (state.target === 'all' ? byPerson : byPerson.filter(a => a.target === state.target)).slice(0, 200);
    const person = h('select', { 'aria-label': 'سجل مين' }, h('option', { value: 'all' }, 'كل الفريق'),
      [...new Set(log.map(a => a.email).filter(Boolean))].map(e => h('option', { value: e, selected: e === state.who }, e)));
    person.addEventListener('change', () => { state.who = person.value === 'all' ? '' : person.value; state.target = 'all'; redraw(); });
    const chip = (pressed, label, count, onclick) => h('button', { type: 'button', class: 'status-chip', 'aria-pressed': String(pressed), onclick }, label, count === null ? null : h('b', {}, count));
    const kinds = [...countBy(byPerson, a => a.target)].sort((x, y) => y[1] - x[1]);
    const row = a => h('div', { class: 'row' }, targetIcon(a.target),
      h('div', { class: 'grow' },
        a.target === 'orders' && a.target_id ? h('a', { href: `#orders/${a.target_id}` }, describeActivity(a, STATUS)) : describeActivity(a, STATUS),
        h('div', { class: 'muted small' }, h('bdi', {}, a.email || '—'), ' · ', state.view === 'days' ? clock(a.created_at) : dateTime(a.created_at),
          a.details?.changed && a.details.from === undefined && changedFields(a.details.changed) ? ` · ${changedFields(a.details.changed)}` : '')));
    const byThing = g => {
      const latest = g.items[0];
      const trail = g.target === 'orders' ? statusTrail(g.items) : [];
      const title = `${TARGET[g.target] || g.target} ${g.label === '__system_announcements__' ? 'إعدادات المتجر' : g.label || ''}`;
      return h('article', { class: 'panel glass log-thing' },
        h('div', { class: 'team-who' }, targetIcon(g.target),
          h('strong', { class: 'grow' }, g.target === 'orders' && g.target_id ? h('a', { href: `#orders/${g.target_id}` }, title) : title),
          h('span', { class: 'muted small' }, `${g.items.length} تعديل`)),
        trail.length ? h('div', { class: 'log-trail' }, trail.map((st, i) => [i ? h('span', { class: 'muted', 'aria-hidden': 'true' }, '←') : null,
          h('span', { class: 'pill', title: st.email ? `${st.email} · ${dateTime(st.at)}` : '' }, STATUS(st.status), st.email ? h('small', {}, ` · ${st.email.split('@')[0]}`) : null)]))
          : h('p', { class: 'muted small' }, changedFields(g.items.flatMap(a => a.details?.changed || [])) || describeActivity(latest, STATUS)),
        h('p', { class: 'muted small' }, 'آخر تعديل: ', h('bdi', {}, latest.email || '—'), ` · ${dateTime(latest.created_at)}`));
    };
    return [
      h('div', { class: 'page-head' }, h('h2', {}, 'سجل النشاط'),
        h('div', { class: 'row-actions' },
          chip(state.view === 'days', 'بالأيام', null, () => { state.view = 'days'; redraw(); }),
          chip(state.view === 'things', 'حسب الحاجة', null, () => { state.view = 'things'; redraw(); }),
          person)),
      h('div', { class: 'status-chips' },
        chip(state.target === 'all', 'الكل', byPerson.length, () => { state.target = 'all'; redraw(); }),
        kinds.map(([t, n]) => chip(state.target === t, TARGET[t] || t, n, () => { state.target = t; redraw(); }))),
      h('p', { class: 'muted small' }, 'التعديلات اللي اتعملت من اللوحة: مين، وإمتى، وعمل إيه. حركة المخزون اللي بتحصل لوحدها مع الطلبات في قسم المخزون.'),
      !shown.length ? h('p', { class: 'empty' }, 'لسه مفيش نشاط متسجل.')
        : state.view === 'days'
          ? groupByDay(shown).map(d => h('section', { class: 'panel glass log-day' },
            h('h3', { class: 'muted small' }, d.label || dayName(d.day)), h('div', { class: 'rows' }, d.items.map(row))))
          : h('div', { class: 'log-things' }, groupByTarget(shown).map(byThing)),
    ];
  }

  register({
    id: 'users', title: 'الفريق والسجل', icon: '⚑',
    async render(page, [arg, email]) {
      const [staff, log] = await Promise.all([
        rpc('rooh_admin_list_staff'),
        api('admin_activity?select=*&order=created_at.desc&limit=1000'),
      ]);
      if (arg === 'new') return page.append(h('div', { class: 'page-head' }, h('h1', {}, 'الفريق')), roleForm());
      if (arg === 'edit') {
        const person = staff.find(s => s.email === email);
        if (!person) { go('#users'); return; }
        return page.append(h('div', { class: 'page-head' }, h('h1', {}, 'الفريق')), roleForm(person.email, person.roles));
      }
      const alerts = staffAlerts(staff);
      page.append(...[
        h('div', { class: 'page-head' }, h('h1', {}, 'الفريق'), h('a', { class: 'btn primary small', href: '#users/new' }, 'إضافة حد')),
        alerts.noTotp.length || alerts.stale.length ? h('section', { class: 'team-alert', role: 'status' },
          alerts.noTotp.length ? h('p', {}, 'لسه ما فعّلوش تطبيق المصادقة: ', alerts.noTotp.map(p => h('bdi', {}, p.email)).flatMap((e, i) => i ? ['، ', e] : [e])) : null,
          alerts.stale.length ? h('p', {}, 'مادخلوش اللوحة من 30 يوم أو أكتر: ', alerts.stale.map(p => h('bdi', {}, p.email)).flatMap((e, i) => i ? ['، ', e] : [e])) : null) : null,
        h('section', { class: 'team-grid' }, staff.map(s => teamCard(s, log))),
      ].filter(Boolean));
      const logBox = h('div', { class: 'stack' });
      page.append(logBox);
      const state = { who: arg && arg !== 'all' ? arg : '', view: 'days', target: 'all' };
      const drawLog = () => logBox.replaceChildren(...activityLog(log, state, drawLog).flat());
      drawLog();
    },
  });
})(typeof window === 'undefined' ? null : window);
