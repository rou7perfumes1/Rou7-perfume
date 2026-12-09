// Customers: everyone who ordered (most order as guests, so a guest is known by phone) plus registered accounts.
// Accounts come from rooh_admin_list_customers; messages and their push go through admin-messaging-utils.js,
// the same code the old admin uses.
(function (root) {
  'use strict';
  const CLOSED = ['cancelled', 'returned'];
  const CATEGORIES = ['support', 'order_update', 'promo', 'announcement'];

  const digits = value => String(value || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '');
  // 01001234567, +201001234567 and 00201001234567 are the same customer.
  const phoneKey = phone => digits(phone).replace(/^(?:0020|20)(?=1\d{9}$)/, '0');

  // One entry per person: an account (by user id) absorbs guest orders placed with the same phone.
  function buildCustomers(orders, accounts) {
    const byKey = new Map();
    const phoneOwner = new Map();
    const get = (key, seed) => {
      if (!byKey.has(key)) byKey.set(key, { key, name: '', phone: '', email: '', userId: null, createdAt: null, unread: 0, orders: [], ...seed });
      return byKey.get(key);
    };
    for (const a of accounts) {
      get(`u:${a.id}`, { userId: a.id, email: a.email || '', name: a.full_name || '', createdAt: a.created_at, unread: a.unread_count || 0 });
    }
    // Account orders first, so their phones are known before the guest orders are placed.
    const sorted = [...orders].sort((a, b) => (a.user_id ? 0 : 1) - (b.user_id ? 0 : 1) || String(a.created_at).localeCompare(String(b.created_at)));
    for (const o of sorted) {
      const phone = phoneKey(o.phone);
      const key = o.user_id ? `u:${o.user_id}` : (phone && phoneOwner.get(phone)) || (phone ? `p:${phone}` : `o:${o.id}`);
      const c = get(key, o.user_id ? { userId: o.user_id } : {});
      if (phone && !phoneOwner.has(phone)) phoneOwner.set(phone, key);
      c.orders.push(o);
      if (o.customer_name) c.name = c.name || o.customer_name;
      if (o.phone) c.phone = o.phone;
    }
    return [...byKey.values()].map(c => {
      const counted = c.orders.filter(o => !CLOSED.includes(o.status));
      const last = c.orders.reduce((max, o) => (String(o.created_at) > max ? String(o.created_at) : max), '');
      return { ...c, orders: c.orders.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))),
        orderCount: counted.length, spent: counted.reduce((s, o) => s + Number(o.total || 0), 0), lastActivity: last || c.createdAt || '' };
    }).sort((a, b) => String(b.lastActivity).localeCompare(String(a.lastActivity)));
  }

  function matchesCustomer(c, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return true;
    const qDigits = digits(q);
    return [c.name, c.email].some(v => String(v || '').toLowerCase().includes(q)) || (qDigits.length >= 3 && phoneKey(c.phone).includes(qDigits));
  }

  const DAY = 86400000;
  const DORMANT_DAYS = 60;
  const RHYTHM_DAYS = 180;
  const SEGMENTS = { vip: 'مميز', dormant: 'بقاله فترة', returning: 'راجع', new: 'جديد' };

  // The spend that puts a customer in the top tenth; 0 when nobody has spent.
  function topSpend(customers) {
    const spends = customers.map(c => c.spent).filter(v => v > 0).sort((a, b) => b - a);
    return spends.length ? spends[Math.max(0, Math.ceil(spends.length * 0.1) - 1)] : 0;
  }

  // One label per customer, first match wins: vip, dormant, returning, new; '' for an account that never ordered.
  function segment(c, now, top) {
    if (!c.orderCount) return '';
    if (c.orderCount >= 5 || (top > 0 && c.spent >= top && c.orderCount > 1)) return 'vip';
    const last = Math.max(...c.orders.filter(o => !CLOSED.includes(o.status)).map(o => new Date(o.created_at).getTime()));
    if (now - last > DORMANT_DAYS * DAY) return 'dormant';
    return c.orderCount >= 2 ? 'returning' : 'new';
  }

  // Orders of the last six months as points: pos 0 = six months ago, 1 = now; share = total against the largest one.
  function rhythm(orders, now) {
    const start = now - RHYTHM_DAYS * DAY;
    const points = orders.filter(o => !CLOSED.includes(o.status))
      .map(o => ({ at: new Date(o.created_at).getTime(), total: Number(o.total || 0) }))
      .filter(p => p.at >= start && p.at <= now);
    const max = Math.max(1, ...points.map(p => p.total));
    return points.map(p => ({ pos: (p.at - start) / (RHYTHM_DAYS * DAY), share: p.total / max }));
  }

  function customerTimeline(customer, messages) {
    const events = [];
    if (customer?.createdAt) {
      events.push({ kind: 'signup', at: customer.createdAt, title: 'إنشاء حساب في المتجر', detail: customer.email || '', href: '' });
    }
    for (const o of customer?.orders || []) {
      const count = Array.isArray(o.items) ? o.items.reduce((s, it) => s + (Number(it.qty) || 1), 0) : 0;
      events.push({
        kind: 'order',
        at: o.created_at,
        title: `طلب ${o.order_number || ''}`.trim(),
        detail: `${count ? `${count} صنف · ` : ''}${ORDER_STATUS_AR[o.status] || o.status}`,
        total: Number(o.total || 0),
        href: o.id ? `#orders/${encodeURIComponent(o.id)}` : '',
      });
    }
    for (const m of messages || []) {
      events.push({
        kind: 'message',
        at: m.created_at,
        title: `رسالة: ${m.title || ''}`,
        detail: [m.order_number, m.is_read ? 'اتقرت' : 'لسه ما اتقرتش'].filter(Boolean).join(' · '),
        href: '',
      });
    }
    return events.sort((a, b) => new Date(b.at) - new Date(a.at));
  }
  const ORDER_STATUS_AR = { pending: 'قيد المراجعة', confirmed: 'مؤكد', packing: 'بيتجهز', shipped: 'اتشحن', delivered: 'اتسلم', cancelled: 'ملغي', returned: 'مرتجع' };

  const helpers = { buildCustomers, matchesCustomer, phoneKey, topSpend, segment, rhythm, customerTimeline };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, rpc, toast, money, dateTime, statusPill, register, route, auth, isAdmin, imageUrl, topSellers } = root.RoohAdmin;
  const messaging = root.RoohAdminMessaging;
  const SEND_ERRORS = {
    INVALID_TITLE: 'العنوان لازم يكون من 1 لـ 160 حرف.', INVALID_BODY: 'الرسالة لازم تكون من 1 لـ 2000 حرف.',
    INVALID_RECIPIENT: 'العميل ده مالوش حساب مفعّل.', INVALID_ORDER: 'الطلب ده مش بتاع العميل ده.', ADMIN_REQUIRED: 'ادخل اللوحة بكود التحقق.',
  };
  let query = '';
  let picked = '';

  async function load() {
    // shortcut: the latest 1000 orders build the customer list; move this into a database view when orders pass that.
    const [orders, accounts] = await Promise.all([
      api('orders?select=id,order_number,customer_name,phone,total,status,created_at,user_id,items&order=created_at.desc&limit=1000'),
      rpc('rooh_admin_list_customers'),
    ]);
    const customers = buildCustomers(orders, accounts || []);
    const now = Date.now();
    const top = topSpend(customers);
    for (const c of customers) c.segment = segment(c, now, top);
    return customers;
  }

  function messageForm({ userId, orders, broadcast }) {
    const category = h('select', { 'aria-label': 'نوع الرسالة' }, CATEGORIES.map(c => h('option', { value: c }, messaging.getCategoryMeta(c, 'ar').label)));
    const title = h('input', { maxlength: '160', required: true, 'aria-label': 'العنوان' });
    const body = h('textarea', { rows: 3, maxlength: '2000', required: true, 'aria-label': 'الرسالة' });
    const order = orders?.length ? h('select', { 'aria-label': 'عن طلب' }, h('option', { value: '' }, 'مش عن طلب معين'), orders.map(o => h('option', { value: o.id }, o.order_number))) : null;
    const push = h('input', { type: 'checkbox', checked: true });
    const send = h('button', { class: 'btn primary small', type: 'submit' }, broadcast ? 'ابعت لكل العملاء' : 'ابعت الرسالة');
    const form = h('form', { class: 'stack' },
      h('div', { class: 'form-grid' }, h('label', {}, 'النوع', category), order ? h('label', {}, 'عن طلب', order) : null, h('label', {}, 'العنوان', title)),
      h('label', {}, 'الرسالة', body),
      h('label', { class: 'check' }, push, 'ابعت إشعار على الموبايل كمان'),
      h('div', { class: 'size-actions' }, send));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (broadcast && !root.confirm('الرسالة هتتبعت لكل أصحاب الحسابات. متأكد؟')) return;
      send.disabled = true;
      try {
        const result = await messaging.sendAdminCustomerMessage({
          supabaseUrl: root.RoohConstants.SUPABASE_URL,
          getAdminHeaders: extra => auth.getAuthHeaders(extra),
          onAuthError: (status, header) => auth.handleAuthHttpStatus(status, header),
          input: { broadcast: Boolean(broadcast), userId: userId || '', orderId: order?.value || '', category: category.value, title: title.value, body: body.value },
          sendPush: push.checked,
          lang: 'ar',
        });
        toast(broadcast ? `الرسالة اتبعتت لـ ${result.sent} عميل.` : 'الرسالة اتبعتت.');
        route();
      } catch (e) { toast(SEND_ERRORS[e.code] || 'الرسالة ما اتبعتتش. جرّب تاني.', 'error'); send.disabled = false; }
    });
    return form;
  }

  const initial = c => (String(c.name || c.email || '؟').trim()[0] || '؟').toUpperCase();
  const avatar = (c, big) => h('span', { class: `avatar${big ? ' big' : ''}${c.segment ? ` seg-${c.segment}` : ''}`, 'aria-hidden': 'true' }, initial(c));

  // Six months on one line, a dot per order, larger for bigger orders. Hidden from screen readers: the row says the count.
  function rhythmLine(orders, now) {
    const points = rhythm(orders, now);
    if (!points.length) return null;
    const line = h('span', { class: 'rhythm', 'aria-hidden': 'true' });
    for (const p of points) {
      const dot = h('i');
      const size = 6 + Math.round(p.share * 6);
      dot.style.insetInlineEnd = `calc(${(p.pos * 100).toFixed(1)}% - ${size / 2}px)`;
      dot.style.inlineSize = dot.style.blockSize = `${size}px`;
      line.append(dot);
    }
    return line;
  }

  register({
    id: 'customers', title: 'العملاء', icon: '◍', roles: ['support'],
    async render(page, [key]) {
      const customers = await load();
      if (key) return renderCustomer(page, customers.find(c => c.key === key));
      const search = h('input', { type: 'search', value: query, placeholder: 'الاسم أو الموبايل أو الإيميل', 'aria-label': 'بحث في العملاء' });
      const list = h('div', { class: 'product-list table-list' });
      const counts = {};
      for (const c of customers) if (c.segment) counts[c.segment] = (counts[c.segment] || 0) + 1;
      const chip = (value, label, n) => {
        const b = h('button', { type: 'button', class: 'status-chip', 'aria-pressed': String(picked === value) }, label, h('b', {}, n));
        b.addEventListener('click', () => { picked = value; chips.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); });
        return b;
      };
      const chips = h('div', { class: 'status-chips', role: 'group', 'aria-label': 'فئة العميل' },
        chip('', 'الكل', customers.length), Object.entries(SEGMENTS).map(([v, label]) => chip(v, label, counts[v] || 0)));
      const now = Date.now();
      const draw = () => {
        const shown = customers.filter(c => matchesCustomer(c, query) && (!picked || c.segment === picked));
        list.replaceChildren(...(shown.length ? [h('div', { class: 'list-head customer-head', 'aria-hidden': 'true' }, h('span'), h('div', { class: 'names' }, h('span', {}, 'العميل'), h('span', {}, 'التواصل'), h('span', {}, 'آخر نشاط')), h('span', {}, 'إجمالي الشراء')), ...shown.slice(0, 200).map(c => h('a', { class: 'product-row order-row customer-row glass', href: `#customers/${encodeURIComponent(c.key)}` },
          avatar(c),
          h('div', { class: 'names' }, h('strong', {}, c.name || c.email || 'من غير اسم'),
            h('span', {}, [c.phone, c.email].filter(Boolean).join(' · ') || '—'),
            h('span', {}, c.lastActivity ? `آخر نشاط: ${dateTime(c.lastActivity)}` : ''),
            rhythmLine(c.orders, now)),
          h('div', { class: 'price' }, h('strong', {}, money(c.spent)),
            h('div', { class: 'chips' }, c.segment ? h('span', { class: `pill seg-${c.segment}` }, SEGMENTS[c.segment]) : null, h('span', { class: 'pill' }, `${c.orderCount} طلب`),
              c.userId ? h('span', { class: 'pill delivered' }, 'عنده حساب') : null,
              c.unread ? h('span', { class: 'pill warn' }, `${c.unread} مش مقروءة`) : null)),
        ))] : [h('p', { class: 'empty' }, 'مفيش عملاء بالشكل ده.')]));
      };
      search.addEventListener('input', () => { query = search.value; draw(); });
      draw();
      const accounts = customers.filter(c => c.userId).length;
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'العملاء'),
          h('a', { class: 'btn ghost small', href: '#traffic' }, 'حركة الزوار والنشاط')),
        h('section', { class: 'tiles' },
          h('div', { class: 'tile glass' }, h('span', { class: 'value' }, customers.length), h('span', { class: 'label' }, 'عميل')),
          h('div', { class: 'tile glass' }, h('span', { class: 'value' }, accounts), h('span', { class: 'label' }, 'عندهم حساب')),
          h('div', { class: 'tile glass' }, h('span', { class: 'value' }, customers.filter(c => c.orderCount > 1).length), h('span', { class: 'label' }, 'طلبوا أكتر من مرة'))),
        chips,
        h('div', { class: 'toolbar' }, search),
        list,
        accounts && isAdmin() ? h('details', { class: 'panel glass' }, h('summary', {}, h('strong', {}, 'رسالة لكل أصحاب الحسابات')),
          h('p', { class: 'muted' }, 'بتظهر في صفحة حساب كل عميل، ومعاها إشعار لو العميل مفعّل الإشعارات.'),
          messageForm({ broadcast: true })) : null,
      );
    },
  });

  async function renderCustomer(page, c) {
    if (!c) throw new Error('العميل ده مش موجود.');
    const messages = c.userId
      ? await api(`customer_messages?select=id,category,title,body,is_read,created_at,order_number&user_id=eq.${c.userId}&order=created_at.desc&limit=30`)
      : [];
    const wa = phoneKey(c.phone);
    const favs = topSellers(c.orders, 4);
    const ids = favs.map(f => f.id).filter(id => /^[\w-]+$/.test(id));
    const photos = ids.length ? await api(`products?select=id,image_url&id=in.(${ids.join(',')})`).catch(() => []) : [];
    const photo = new Map(photos.map(p => [String(p.id), p.image_url]));
    const since = c.orders.length ? c.orders[c.orders.length - 1].created_at : c.createdAt;
    page.append(
      h('div', { class: 'page-head' }, h('h1', {}, c.name || c.email || 'عميل'), h('a', { class: 'btn small ghost', href: '#customers' }, 'كل العملاء')),
      h('section', { class: 'member-card panel glass' },
        h('div', { class: 'member-head' }, avatar(c, true),
          h('div', {}, h('strong', {}, c.name || c.email || 'عميل'),
            h('div', { class: 'muted' }, since ? `عميل من ${new Date(since).toLocaleDateString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'), { month: 'long', year: 'numeric' })}` : ''),
            c.segment ? h('span', { class: `pill seg-${c.segment}` }, SEGMENTS[c.segment]) : null)),
        h('div', { class: 'member-stats' },
          h('div', {}, h('b', {}, c.orderCount), h('span', {}, 'طلب')),
          h('div', {}, h('b', {}, money(c.spent)), h('span', {}, 'إجمالي')),
          h('div', {}, h('b', {}, c.orderCount ? money(c.spent / c.orderCount) : '—'), h('span', {}, 'متوسط الطلب'))),
        favs.length ? h('div', {}, h('h3', {}, 'عطوره المفضلة'),
          h('div', { class: 'favs' }, favs.map(f => {
            const src = imageUrl(photo.get(f.id) || '');
            return h('div', { class: 'fav' }, h('div', { class: 'receipt-pic' }, src ? h('img', { src, alt: '', loading: 'lazy' }) : h('span', { class: 'seller-none' })),
              h('span', {}, f.name || 'عطر'), h('small', { class: 'muted' }, `${f.units} مرة`));
          }))) : null),
      h('div', { class: 'two-col' },
        h('section', { class: 'panel glass' },
          h('h2', {}, 'البيانات'),
          c.phone ? h('p', {}, h('bdi', {}, c.phone)) : null,
          c.email ? h('p', {}, h('bdi', {}, c.email)) : null,
          h('p', { class: 'muted' }, c.userId ? `عنده حساب من ${dateTime(c.createdAt)}` : 'بيطلب من غير حساب'),
          h('div', { class: 'size-actions' },
            c.phone ? h('a', { class: 'btn small', href: `tel:${digits(c.phone)}` }, 'اتصال') : null,
            /^01[0125]\d{8}$/.test(wa) ? h('a', { class: 'btn small', href: `https://wa.me/2${wa}`, target: '_blank', rel: 'noopener noreferrer' }, 'واتساب') : null)),
        h('section', { class: 'panel glass' },
          h('h2', {}, 'الطلبات'),
          c.orders.length ? h('div', { class: 'rows' }, c.orders.map(o => h('div', { class: 'row' },
            h('div', { class: 'grow' }, h('a', { href: `#orders/${o.id}` }, h('strong', {}, o.order_number)), h('div', { class: 'muted' }, dateTime(o.created_at))),
            statusPill(o.status), h('span', { class: 'num' }, money(o.total)))))
            : h('p', { class: 'empty' }, 'مفيش طلبات.'))),
      c.userId ? h('section', { class: 'panel glass' },
        h('h2', {}, 'الرسائل'),
        isAdmin() ? messageForm({ userId: c.userId, orders: c.orders.filter(o => o.user_id === c.userId) }) : null,
        messages.length ? h('div', { class: 'rows' }, messages.map(m => h('div', { class: 'row' },
          h('div', { class: 'grow' }, h('strong', {}, m.title), h('div', {}, m.body),
            h('div', { class: 'muted' }, [messaging.getCategoryMeta(m.category, 'ar').label, m.order_number, dateTime(m.created_at)].filter(Boolean).join(' · '))),
          h('span', { class: `pill ${m.is_read ? '' : 'warn'}` }, m.is_read ? 'اتقرت' : 'لسه'))))
          : h('p', { class: 'empty' }, 'مفيش رسائل لسه.'))
        : h('p', { class: 'muted panel glass' }, 'الرسائل بتتبعت لأصحاب الحسابات بس. العميل ده بيطلب من غير حساب، فكلمه واتساب.'),
      (() => {
        const timeline = customerTimeline(c, messages);
        if (!timeline.length) return null;
        return h('section', { class: 'panel glass stack' },
          h('h2', {}, 'سجل حركة العميل'),
          h('ol', { class: 'session-timeline customer-timeline' }, timeline.map(ev => h('li', {},
            h('span', { class: 'muted small num' }, dateTime(ev.at)),
            ev.href ? h('a', { href: ev.href }, h('strong', {}, ev.title)) : h('strong', {}, ev.title),
            h('span', { class: 'muted' }, [ev.detail, ev.total ? money(ev.total) : ''].filter(Boolean).join(' · '))))));
      })(),
    );
  }
})(typeof window === 'undefined' ? null : window);
