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

  const helpers = { buildCustomers, matchesCustomer, phoneKey };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, rpc, toast, money, dateTime, statusPill, register, route, auth, isAdmin } = root.RoohAdmin;
  const messaging = root.RoohAdminMessaging;
  const SEND_ERRORS = {
    INVALID_TITLE: 'العنوان لازم يكون من 1 لـ 160 حرف.', INVALID_BODY: 'الرسالة لازم تكون من 1 لـ 2000 حرف.',
    INVALID_RECIPIENT: 'العميل ده مالوش حساب مفعّل.', INVALID_ORDER: 'الطلب ده مش بتاع العميل ده.', ADMIN_REQUIRED: 'ادخل اللوحة بكود التحقق.',
  };
  let query = '';

  async function load() {
    // shortcut: the latest 1000 orders build the customer list; move this into a database view when orders pass that.
    const [orders, accounts] = await Promise.all([
      api('orders?select=id,order_number,customer_name,phone,total,status,created_at,user_id&order=created_at.desc&limit=1000'),
      rpc('rooh_admin_list_customers'),
    ]);
    return buildCustomers(orders, accounts || []);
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

  register({
    id: 'customers', title: 'العملاء', icon: '◍', roles: ['support'],
    async render(page, [key]) {
      const customers = await load();
      if (key) return renderCustomer(page, customers.find(c => c.key === key));
      const search = h('input', { type: 'search', value: query, placeholder: 'الاسم أو الموبايل أو الإيميل', 'aria-label': 'بحث في العملاء' });
      const list = h('div', { class: 'product-list table-list' });
      const draw = () => {
        const shown = customers.filter(c => matchesCustomer(c, query));
        list.replaceChildren(...(shown.length ? [h('div', { class: 'list-head', 'aria-hidden': 'true' }, h('div', { class: 'names' }, h('span', {}, 'العميل'), h('span', {}, 'التواصل'), h('span', {}, 'آخر نشاط')), h('span', {}, 'إجمالي الشراء')), ...shown.slice(0, 200).map(c => h('a', { class: 'product-row order-row glass', href: `#customers/${encodeURIComponent(c.key)}` },
          h('div', { class: 'names' }, h('strong', {}, c.name || c.email || 'من غير اسم'),
            h('span', {}, [c.phone, c.email].filter(Boolean).join(' · ') || '—'),
            h('span', {}, c.lastActivity ? `آخر نشاط: ${dateTime(c.lastActivity)}` : '')),
          h('div', { class: 'price' }, h('strong', {}, money(c.spent)),
            h('div', { class: 'chips' }, h('span', { class: 'pill' }, `${c.orderCount} طلب`),
              c.userId ? h('span', { class: 'pill delivered' }, 'عنده حساب') : null,
              c.unread ? h('span', { class: 'pill warn' }, `${c.unread} مش مقروءة`) : null)),
        ))] : [h('p', { class: 'empty' }, 'مفيش عملاء بالشكل ده.')]));
      };
      search.addEventListener('input', () => { query = search.value; draw(); });
      draw();
      const accounts = customers.filter(c => c.userId).length;
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'العملاء')),
        h('section', { class: 'tiles' },
          h('div', { class: 'tile glass' }, h('span', { class: 'value' }, customers.length), h('span', { class: 'label' }, 'عميل')),
          h('div', { class: 'tile glass' }, h('span', { class: 'value' }, accounts), h('span', { class: 'label' }, 'عندهم حساب')),
          h('div', { class: 'tile glass' }, h('span', { class: 'value' }, customers.filter(c => c.orderCount > 1).length), h('span', { class: 'label' }, 'طلبوا أكتر من مرة'))),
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
    page.append(
      h('div', { class: 'page-head' }, h('h1', {}, c.name || c.email || 'عميل'), h('a', { class: 'btn small ghost', href: '#customers' }, 'كل العملاء')),
      h('div', { class: 'two-col' },
        h('section', { class: 'panel glass' },
          h('h2', {}, 'البيانات'),
          c.phone ? h('p', {}, h('bdi', {}, c.phone)) : null,
          c.email ? h('p', {}, h('bdi', {}, c.email)) : null,
          h('p', { class: 'muted' }, c.userId ? `عنده حساب من ${dateTime(c.createdAt)}` : 'بيطلب من غير حساب'),
          h('p', {}, `${c.orderCount} طلب · ${money(c.spent)}`, c.orderCount ? ` · متوسط ${money(c.spent / c.orderCount)}` : ''),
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
    );
  }
})(typeof window === 'undefined' ? null : window);
