// Orders, the packing list, and Bosta shipping. Status changes are conditional on the status the page saw,
// so two people working at once never overwrite each other. Stock moves in the database trigger, not here.
(function (root) {
  'use strict';

  // The usual next steps from each status; the database accepts any of the seven.
  const NEXT = {
    pending: ['confirmed', 'cancelled'],
    confirmed: ['packing', 'cancelled'],
    packing: ['shipped', 'cancelled'],
    shipped: ['delivered', 'returned'],
    delivered: ['returned'],
    cancelled: ['pending'],
    returned: [],
  };
  // What packer and support may do; the database enforces the same (rou7_orders_staff_guard).
  const STAFF_NEXT = { packer: { confirmed: ['packing'], packing: ['shipped'] }, support: { pending: ['confirmed', 'cancelled'] } };
  function nextFor(status, roles) {
    if (roles.includes('admin')) return NEXT[status] || [];
    return (NEXT[status] || []).filter(s => roles.some(r => STAFF_NEXT[r]?.[status]?.includes(s)));
  }
  const ACTION = {
    confirmed: 'تأكيد الطلب', packing: 'ابدأ التجهيز', shipped: 'اتشحن', delivered: 'اتسلم',
    cancelled: 'إلغاء الطلب', returned: 'مرتجع', pending: 'إعادة فتح الطلب',
  };
  // Asked before doing: these put stock back or take it again.
  const CONFIRM = {
    cancelled: 'إلغاء الطلب بيرجّع المخزون. متأكد؟',
    returned: 'تسجيل المرتجع بيرجّع المخزون. متأكد؟',
    pending: 'إعادة فتح الطلب بتسحب المخزون تاني. متأكد؟',
  };

  function parseItems(raw) {
    try { const items = typeof raw === 'string' ? JSON.parse(raw) : raw; return Array.isArray(items) ? items : []; } catch (_) { return []; }
  }

  const digits = value => String(value || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '');

  function matchesSearch(order, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return true;
    const qDigits = digits(q);
    return [order.order_number, order.customer_name].some(v => String(v || '').toLowerCase().includes(q))
      || (qDigits.length >= 3 && digits(order.phone).includes(qDigits));
  }

  // Egyptian mobile -> wa.me number (2010...), or '' when it is not one.
  function whatsappNumber(phone) {
    const d = digits(phone).replace(/^(?:0020|20)(?=1\d{9}$)/, '0');
    return /^01[0125]\d{8}$/.test(d) ? `2${d}` : '';
  }

  // What to take off the shelf for a set of orders: one line per perfume and size, gift-box contents included.
  function pickList(orders) {
    const lines = new Map();
    const add = (name, size, qty) => {
      const key = `${name}\u0000${size}`;
      const line = lines.get(key) || { name, size, qty: 0 };
      line.qty += qty;
      lines.set(key, line);
    };
    for (const order of orders) {
      for (const item of parseItems(order.items)) {
        const qty = Number(item.qty) || 1;
        if (item.is_custom_box) {
          add(item.name || 'بوكس هدية', '', qty);
          for (const inside of item.box_items || []) add(String(inside), 'داخل بوكس', qty);
        } else {
          add(item.name || 'عطر', item.selectedSize || item.selected_size || item.size || '', qty);
        }
      }
    }
    return [...lines.values()].sort((a, b) => a.name.localeCompare(b.name, 'ar') || a.size.localeCompare(b.size, 'ar'));
  }

  const helpers = { NEXT, nextFor, parseItems, matchesSearch, whatsappNumber, pickList };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, toast, money, dateTime, statusPill, register, route, auth, ORDER_STATUS, roles, isAdmin } = root.RoohAdmin;
  const LIST = 'id,order_number,customer_name,phone,total,status,created_at,bosta_state,items';
  const BOSTA_ERRORS = {
    BOSTA_NOT_CONFIGURED: 'مفتاح بوسطة مش متفعّل على السيرفر.',
    BOSTA_KEY_REJECTED: 'بوسطة رفضت المفتاح. راجع إنه شغال وصلاحيته قراءة وكتابة.',
    BOSTA_PICKUP_REQUIRED: 'راجع موقع الاستلام في حساب بوسطة.',
    BOSTA_REJECTED: 'بوسطة رفضت الشحنة من غير ما تحدد السبب.',
    BOSTA_PACKAGE_REJECTED: 'بوسطة رفضت بيانات الطرد. راجع الحجم.',
    BOSTA_COD_REJECTED: 'بوسطة رفضت مبلغ التحصيل.',
    BOSTA_QUOTE_UNAVAILABLE: 'مش قادرين نجيب تقدير الشحن من بوسطة دلوقتي.',
    INVALID_ORDER: 'راجع الاسم ورقم الموبايل المصري والعنوان.',
    INVALID_COD: 'راجع مبلغ التحصيل. أقصاه عند بوسطة 30,000 ج.م.',
    INVALID_DESTINATION: 'المنطقة دي مش متاحة للتوصيل. اختار منطقة من القايمة.',
    CONFIRM_ORDER_FIRST: 'أكّد الطلب الأول.',
    ORDER_CHANGED: 'الطلب اتغير. حدّث الصفحة.',
    SHIPMENT_REVIEW: 'راجع الشحنة في حساب بوسطة برقم الطلب قبل ما تبعت تاني.',
    SHIPPING_STORE_UNAVAILABLE: 'الشحنة ما اتسجلتش في الطلب. راجع حساب بوسطة.',
    ADMIN_REQUIRED: 'ادخل اللوحة بكود التحقق.',
    SIGN_IN_REQUIRED: 'الجلسة انتهت. ادخل تاني.',
  };

  async function bosta(body) {
    const headers = await auth.getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/bosta', { method: 'POST', cache: 'no-store', headers, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(BOSTA_ERRORS[data.code] || `بوسطة: حصل خطأ (${data.code || res.status})`);
    return data;
  }
  root.RoohAdmin.bosta = bosta; // the shipping section lists Bosta's cities with it

  // Conditional on the old status: if someone else changed it first, nothing is written.
  async function setStatus(order, status) {
    if (CONFIRM[status] && !root.confirm(CONFIRM[status])) return false;
    const rows = await api(`orders?id=eq.${order.id}&status=eq.${order.status}`, { method: 'PATCH', body: { status }, prefer: 'return=representation' });
    if (!rows?.[0]) throw new Error('الطلب اتغير من مكان تاني. حدّث الصفحة.');
    toast(`الطلب ${order.order_number}: ${ORDER_STATUS[status]}.`);
    // Same customer notification the old admin sends; a failure here never undoes the status.
    Promise.resolve(root.RoohAdminMessaging?.sendCustomerOrderStatusPush?.(rows[0], status, { lang: 'ar', getAdminHeaders: () => auth.getAuthHeaders() }))
      .catch(() => null);
    return true;
  }

  function statusButtons(order) {
    return h('div', { class: 'size-actions' }, nextFor(order.status, roles()).map(status => {
      const button = h('button', { class: `btn small${['cancelled', 'returned'].includes(status) ? ' ghost danger' : ' primary'}`, type: 'button' }, ACTION[status]);
      button.addEventListener('click', async () => {
        button.disabled = true;
        try { if (await setStatus(order, status)) route(); else button.disabled = false; } catch (e) { toast(e.message, 'error'); button.disabled = false; }
      });
      return button;
    }));
  }

  const itemLabel = item => [item.name || 'عطر', item.selectedSize || item.selected_size || item.size].filter(Boolean).join(' · ');
  const bostaPill = order => order.bosta_state === 'created' ? h('span', { class: 'pill delivered' }, 'بوسطة')
    : order.bosta_state ? h('span', { class: 'pill warn' }, 'بوسطة: مراجعة') : null;

  let listFilter = { status: '', query: '' };

  register({
    id: 'orders', title: 'الطلبات', icon: '▦', roles: ['packer', 'support'],
    async render(page, [id]) {
      if (id) return renderOrder(page, id);
      const statusSelect = h('select', { 'aria-label': 'الحالة' },
        h('option', { value: '' }, 'كل الحالات'),
        Object.entries(ORDER_STATUS).map(([value, label]) => h('option', { value, selected: value === listFilter.status }, label)));
      const search = h('input', { type: 'search', value: listFilter.query, placeholder: 'رقم الطلب أو الاسم أو الموبايل', 'aria-label': 'بحث في الطلبات' });
      const list = h('div', { class: 'product-list table-list' });
      // shortcut: loads the latest 200 orders for the chosen status; add paging once that stops being enough.
      const orders = await api(`orders?select=${LIST}&order=created_at.desc&limit=200${listFilter.status ? `&status=eq.${listFilter.status}` : ''}`);
      const draw = () => {
        const shown = orders.filter(o => matchesSearch(o, listFilter.query));
        list.replaceChildren(...(shown.length ? [h('div', { class: 'list-head', 'aria-hidden': 'true' }, h('div', { class: 'names' }, h('span', {}, 'الطلب'), h('span', {}, 'العميل والتاريخ'), h('span', {}, 'العطور')), h('span', {}, 'الإجمالي والحالة')), ...shown.map(o => h('a', { class: 'product-row order-row glass', href: `#orders/${o.id}` },
          h('div', { class: 'names' }, h('strong', {}, o.order_number), h('span', {}, `${o.customer_name || ''} · ${dateTime(o.created_at)}`),
            h('span', {}, parseItems(o.items).map(i => `${itemLabel(i)} ×${i.qty || 1}`).join('، '))),
          h('div', { class: 'price' }, h('strong', {}, money(o.total)), h('div', { class: 'chips' }, statusPill(o.status), bostaPill(o))),
        ))] : [h('p', { class: 'empty' }, 'مفيش طلبات بالشكل ده.')]));
      };
      statusSelect.addEventListener('change', () => { listFilter.status = statusSelect.value; route(); });
      search.addEventListener('input', () => { listFilter.query = search.value; draw(); });
      draw();
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'الطلبات'), h('a', { class: 'btn small', href: '#packing' }, 'قايمة التجهيز')),
        h('div', { class: 'toolbar' }, search, statusSelect),
        list,
      );
    },
  });

  async function renderOrder(page, id) {
    const [order] = await api(`orders?select=*&id=eq.${encodeURIComponent(id)}`);
    if (!order) throw new Error('الطلب ده مش موجود.');
    const items = parseItems(order.items);
    const wa = whatsappNumber(order.phone);
    const waText = encodeURIComponent(`مرحباً، معك فريق رُوح بخصوص طلبك رقم ${order.order_number}`);
    page.append(
      h('div', { class: 'page-head' },
        h('h1', {}, `طلب ${order.order_number}`),
        h('div', { class: 'chips' }, statusPill(order.status), bostaPill(order)),
        h('a', { class: 'btn small ghost', href: '#orders' }, 'كل الطلبات')),
      h('div', { class: 'two-col' },
        h('section', { class: 'panel glass' },
          h('h2', {}, 'العميل'),
          h('p', {}, h('strong', {}, order.customer_name || '—')),
          h('p', {}, h('bdi', {}, order.phone || '—')),
          h('p', {}, order.address || '—'),
          h('p', { class: 'muted' }, dateTime(order.created_at)),
          h('div', { class: 'size-actions' },
            order.phone ? h('a', { class: 'btn small', href: `tel:${digits(order.phone)}` }, 'اتصال') : null,
            wa ? h('a', { class: 'btn small', href: `https://wa.me/${wa}?text=${waText}`, target: '_blank', rel: 'noopener noreferrer' }, 'واتساب') : null),
          order.notes ? h('p', { class: 'muted' }, `ملاحظات: ${order.notes}`) : null,
        ),
        h('section', { class: 'panel glass' },
          h('h2', {}, 'الحالة'),
          statusButtons(order),
          NEXT[order.status]?.length ? null : h('p', { class: 'muted' }, 'الطلب مقفول.'),
          isAdmin() ? bostaPanel(order) : null,
        ),
      ),
      h('section', { class: 'panel glass' },
        h('h2', {}, 'المنتجات'),
        h('table', { class: 'sizes-table' },
          h('thead', {}, h('tr', {}, ['المنتج', 'الكمية', 'السعر', 'الإجمالي'].map(t => h('th', { scope: 'col' }, t)))),
          h('tbody', {}, items.map(item => h('tr', {},
            h('td', { 'data-label': 'المنتج' }, itemLabel(item),
              item.box_items?.length ? h('div', { class: 'muted' }, `جوه البوكس: ${item.box_items.join('، ')}`) : null,
              item.card_message ? h('div', { class: 'muted' }, `الكارت: ${item.card_message}`) : null),
            h('td', { 'data-label': 'الكمية' }, item.qty || 1),
            h('td', { 'data-label': 'السعر' }, money(item.price)),
            h('td', { 'data-label': 'الإجمالي' }, money(Number(item.price || 0) * Number(item.qty || 1))),
          )))),
        h('p', {}, h('strong', {}, `الإجمالي: ${money(order.total)}`),
          order.bosta_checkout_fee != null ? h('span', { class: 'muted' }, ` · شحن بوسطة وقت الطلب: ${money(order.bosta_checkout_fee)}`) : null),
      ),
    );
  }

  function bostaPanel(order) {
    const box = h('div', { class: 'stack bosta-box' }, h('h3', {}, 'شحن بوسطة'));
    if (order.bosta_state) {
      box.append(
        order.bosta_tracking_number ? h('p', {}, 'رقم التتبع: ', h('bdi', {}, order.bosta_tracking_number)) : null,
        order.bosta_state === 'created'
          ? h('a', { href: 'https://bosta.co/ar-eg/tracking-shipments', target: '_blank', rel: 'noopener noreferrer' }, 'تتبع على موقع بوسطة')
          : h('p', { class: 'form-error' }, BOSTA_ERRORS.SHIPMENT_REVIEW),
      );
      return box;
    }
    if (!['confirmed', 'packing'].includes(order.status)) {
      box.append(h('p', { class: 'muted' }, 'الشحنة بتتعمل بعد تأكيد الطلب.'));
      return box;
    }
    const open = h('button', { class: 'btn small', type: 'button' }, 'تجهيز شحنة بوسطة');
    box.append(open);
    open.addEventListener('click', async () => {
      open.disabled = true;
      try { const { cities } = await bosta({ action: 'cities' }); open.replaceWith(bostaForm(order, cities)); } catch (e) { toast(e.message, 'error'); open.disabled = false; }
    });
    return box;
  }

  function bostaForm(order, cities) {
    const choose = h('option', { value: '' }, 'اختار');
    const city = h('select', { required: true }, choose.cloneNode(true), cities.map(c => h('option', { value: c.id }, c.nameAr || c.name)));
    const district = h('select', { required: true, disabled: true }, choose.cloneNode(true));
    const size = h('select', {}, [['SMALL', 'صغير'], ['MEDIUM', 'متوسط'], ['LARGE', 'كبير']].map(([v, l]) => h('option', { value: v, selected: v === 'MEDIUM' }, l)));
    const payment = h('select', {}, h('option', { value: 'cod' }, 'دفع عند الاستلام'), h('option', { value: 'prepaid' }, 'مدفوع بالكامل'));
    const shipping = h('input', { type: 'number', min: '0', max: '30000', step: '0.01', value: order.bosta_checkout_fee ?? '' });
    const collect = h('p', { class: 'muted' });
    const quoteResult = h('p', { class: 'muted' });
    const quote = h('button', { class: 'btn small', type: 'button' }, 'احسب تكلفة بوسطة');
    const send = h('button', { class: 'btn small primary', type: 'submit' }, 'ابعت الشحنة لبوسطة');
    const form = h('form', { class: 'stack' },
      h('div', { class: 'form-grid' },
        h('label', {}, 'المحافظة', city), h('label', {}, 'المنطقة', district),
        h('label', {}, 'حجم الطرد', size), h('label', {}, 'الدفع', payment),
        h('label', {}, 'الشحن المتفق عليه (ج.م)', shipping)),
      collect, h('div', { class: 'size-actions' }, quote, send), quoteResult);
    const fields = () => ({ orderId: order.id, cityId: city.value, districtId: district.value, packageType: size.value, payment: payment.value, shipping: shipping.value });
    const drawCollect = () => {
      shipping.disabled = payment.value !== 'cod';
      collect.textContent = payment.value === 'cod'
        ? `هيتحصّل من العميل: ${money(Number(order.total) + Number(shipping.value || 0))}` : 'مفيش تحصيل عند الاستلام.';
    };
    payment.addEventListener('change', drawCollect);
    shipping.addEventListener('input', drawCollect);
    drawCollect();
    city.addEventListener('change', async () => {
      district.replaceChildren(choose.cloneNode(true));
      district.disabled = true;
      if (!city.value) return;
      try {
        const { districts } = await bosta({ action: 'districts', cityId: city.value });
        district.append(...districts.map(d => h('option', { value: d.id }, d.nameAr || d.name)));
        district.disabled = false;
      } catch (e) { toast(e.message, 'error'); }
    });
    const ready = () => {
      if (!city.value || !district.value) { toast('اختار المحافظة والمنطقة.', 'error'); return false; }
      if (payment.value === 'cod' && shipping.value === '') { toast('اكتب الشحن المتفق عليه.', 'error'); return false; }
      return true;
    };
    quote.addEventListener('click', async () => {
      if (!ready()) return;
      quote.disabled = true;
      try { const { fee } = await bosta({ action: 'quote', ...fields() }); quoteResult.textContent = `تقدير بوسطة شامل الضريبة: ${money(fee)}`; } catch (e) { toast(e.message, 'error'); }
      quote.disabled = false;
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!ready() || !root.confirm('الشحنة هتتبعت لبوسطة فعلًا. متأكد؟')) return;
      send.disabled = true;
      try { await bosta({ action: 'create', ...fields() }); toast('الشحنة اتعملت في بوسطة.'); route(); } catch (e) { toast(e.message, 'error'); send.disabled = false; }
    });
    return form;
  }

  register({
    id: 'packing', title: 'التجهيز', icon: '▣', roles: ['packer'],
    async render(page) {
      const orders = await api(`orders?select=${LIST},address,notes&status=in.(confirmed,packing)&order=created_at`);
      const lines = pickList(orders);
      page.append(
        h('div', { class: 'page-head' },
          h('h1', {}, 'قايمة التجهيز'),
          h('button', { class: 'btn small no-print', type: 'button', onclick: () => root.print() }, 'طباعة')),
        h('section', { class: 'panel glass' },
          h('h2', {}, `المطلوب من الرف (${orders.length} طلب)`),
          lines.length ? h('table', { class: 'sizes-table pick-table' },
            h('thead', {}, h('tr', {}, ['', 'الصنف', 'الحجم', 'العدد'].map(t => h('th', { scope: 'col' }, t)))),
            h('tbody', {}, lines.map(l => h('tr', {},
              h('td', {}, h('input', { type: 'checkbox', 'aria-label': `${l.name} اتجاب` })),
              h('td', { 'data-label': 'الصنف' }, l.name), h('td', { 'data-label': 'الحجم' }, l.size || '—'),
              h('td', { 'data-label': 'العدد' }, h('strong', {}, l.qty))))))
            : h('p', { class: 'empty' }, 'مفيش طلبات مؤكدة مستنية تجهيز.'),
        ),
        ...orders.map(order => h('section', { class: 'panel glass pack-card' },
          h('div', { class: 'page-head' },
            h('h2', {}, h('a', { href: `#orders/${order.id}` }, order.order_number), ` · ${order.customer_name || ''}`),
            statusPill(order.status)),
          h('ul', { class: 'pack-items' }, parseItems(order.items).map(item => h('li', {},
            h('label', { class: 'check' }, h('input', { type: 'checkbox' }), `${itemLabel(item)} ×${item.qty || 1}`),
            item.box_items?.length ? h('div', { class: 'muted' }, `جوه البوكس: ${item.box_items.join('، ')}`) : null,
            item.card_message ? h('div', { class: 'muted' }, `الكارت: ${item.card_message}`) : null))),
          order.notes ? h('p', { class: 'muted' }, `ملاحظات: ${order.notes}`) : null,
          h('div', { class: 'no-print' }, statusButtons(order)),
        )),
      );
    },
  });
})(typeof window === 'undefined' ? null : window);
