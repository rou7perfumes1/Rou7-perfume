// Orders, the packing list, and shipping (Bosta or SideUp, one per order). Status changes are conditional on the status the page saw,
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

  // The road an order takes; cancelled and returned orders are off it.
  const TRACK = ['pending', 'confirmed', 'packing', 'shipped', 'delivered'];
  const trackStep = status => TRACK.indexOf(status);
  // The one forward move a row offers (never cancel, return or reopen: those stay on the order page).
  const forwardStep = (status, roleList) => nextFor(status, roleList).find(s => TRACK.indexOf(s) > TRACK.indexOf(status)) || '';
  function statusCounts(rows) {
    const counts = {};
    for (const r of rows) counts[r.status] = (counts[r.status] || 0) + 1;
    return counts;
  }
  // Placed time, then every status change the log recorded for this order, oldest first.
  function timeline(order, activity) {
    const steps = [{ to: 'placed', at: order.created_at }];
    for (const a of activity || []) {
      if (a.target === 'orders' && String(a.target_id) === String(order.id) && a.details?.to !== undefined && a.details?.from !== undefined) {
        steps.push({ to: a.details.to, at: a.created_at, by: a.email || '' });
      }
    }
    return steps.sort((x, y) => new Date(x.at) - new Date(y.at));
  }

  // Packing board: confirmed orders wait, packing orders are on the table; a wait past lateHours is late.
  function packBoard(orders, now = Date.now(), lateHours = 24) {
    const card = o => {
      const hours = Math.max(0, Math.floor((now - new Date(o.created_at).getTime()) / 36e5));
      const pieces = parseItems(o.items).reduce((n, it) => n + (Number(it.qty) || 1), 0);
      return { order: o, hours, pieces, late: o.status === 'confirmed' && hours >= lateHours };
    };
    const byAge = (a, b) => b.hours - a.hours;
    const waiting = orders.filter(o => o.status === 'confirmed').map(card).sort(byAge);
    const packing = orders.filter(o => o.status === 'packing').map(card).sort(byAge);
    return { waiting, packing, oldestHours: waiting[0]?.hours ?? null };
  }

  // The shelf list by brand (brandOf: product id -> brand name), and the ml to pour for decant sizes
  // (kindOf: variant id -> 'decant' | 'full'; the ml come from the size label, like "10 مل").
  function shelfGroups(orders, brandOf = new Map(), kindOf = new Map()) {
    const groups = new Map();
    const pour = new Map();
    for (const order of orders) {
      for (const item of parseItems(order.items)) {
        const qty = Number(item.qty) || 1;
        const size = item.selectedSize || item.selected_size || item.size || '';
        const entries = item.is_custom_box
          ? [{ brand: 'بوكسات هدايا', name: item.name || 'بوكس هدية', size: '' }, ...(item.box_items || []).map(x => ({ brand: 'بوكسات هدايا', name: String(x), size: 'جوه البوكس' }))]
          : [{ brand: brandOf.get(String(item.id)) || 'من غير براند', name: item.name || 'عطر', size }];
        for (const e of entries) {
          const g = groups.get(e.brand) || new Map();
          const key = `${e.name}\u0000${e.size}`;
          const line = g.get(key) || { name: e.name, size: e.size, qty: 0, orders: new Set() };
          line.qty += qty;
          line.orders.add(order.id);
          g.set(key, line);
          groups.set(e.brand, g);
        }
        const ml = Number((String(size).match(/\d+(?:\.\d+)?/) || [])[0]);
        if (!item.is_custom_box && kindOf.get(String(item.variant_id)) === 'decant' && ml > 0) {
          pour.set(item.name || 'عطر', (pour.get(item.name || 'عطر') || 0) + ml * qty);
        }
      }
    }
    const last = b => ['من غير براند', 'بوكسات هدايا'].indexOf(b) + 1; // brands first, then no brand, then gift boxes
    return {
      groups: [...groups].map(([brand, g]) => ({ brand, lines: [...g.values()].map(l => ({ ...l, orders: l.orders.size })).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, 'ar')) }))
        .sort((a, b) => last(a.brand) - last(b.brand) || a.brand.localeCompare(b.brand, 'ar')),
      pour: [...pour].map(([name, ml]) => ({ name, ml })).sort((a, b) => b.ml - a.ml),
    };
  }

  // One order's packing steps, in the order they are done at the table.
  function packSteps(order) {
    const steps = [];
    parseItems(order.items).forEach((item, i) => {
      const size = item.selectedSize || item.selected_size || item.size;
      steps.push({ key: `item-${i}`, label: `${[item.name || 'عطر', size].filter(Boolean).join(' · ')} ×${Number(item.qty) || 1}`,
        note: item.box_items?.length ? `جوه البوكس: ${item.box_items.join('، ')}` : '' });
      if (item.card_message) steps.push({ key: `card-${i}`, label: 'الكارت', note: item.card_message });
    });
    if (order.notes) steps.push({ key: 'notes', label: 'ملاحظات الطلب', note: order.notes });
    steps.push(order.bosta_tracking_number
      ? { key: 'label', label: 'لزق بوليصة بوسطة', note: order.bosta_tracking_number }
      : order.sideup_tracking_code
        ? { key: 'label', label: 'لزق بوليصة SideUp', note: order.sideup_tracking_code }
        : { key: 'label', label: 'اكتب العنوان على الطرد', note: order.address || '' });
    return steps;
  }

  const helpers = { NEXT, nextFor, parseItems, matchesSearch, whatsappNumber, pickList, trackStep, forwardStep, statusCounts, timeline, packBoard, shelfGroups, packSteps };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, toast, money, dateTime, statusPill, register, route, auth, ORDER_STATUS, roles, isAdmin, imageUrl } = root.RoohAdmin;
  const LIST = 'id,order_number,customer_name,phone,total,status,created_at,bosta_state,sideup_state,items';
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

  const SIDEUP_ERRORS = {
    SIDEUP_NOT_CONFIGURED: 'بيانات دخول SideUp مش متحطة على السيرفر (SIDEUP_EMAIL و SIDEUP_PASSWORD).',
    SIDEUP_LOGIN_REJECTED: 'SideUp رفض الإيميل أو الباسورد. راجعهم في Vercel.',
    SIDEUP_NOT_ALLOWED: 'الخاصية دي مش مفعلة على حسابك في SideUp.',
    SIDEUP_UNAVAILABLE: 'SideUp مش بيرد دلوقتي. جرب تاني كمان شوية.',
    SIDEUP_REJECTED: 'SideUp رفض الشحنة. راجع البيانات.',
    SIDEUP_DUPLICATE: 'فيه شحنة بنفس رقم الطلب في SideUp. راجع حسابك هناك.',
    SIDEUP_REVIEW: 'راجع الشحنة في حساب SideUp برقم الطلب قبل ما تبعت تاني.',
    SIDEUP_CANCEL_TOO_LATE: 'الشحنة اتشالت خلاص ومينفعش تتلغي. اعمل مرتجع من SideUp.',
    SIDEUP_LABEL_UNAVAILABLE: 'مش قادرين نجيب البوليصة دلوقتي. اطبعها من لوحة SideUp.',
    NO_SIDEUP_SHIPMENT: 'الطلب ده ملوش شحنة SideUp.',
    SHIPPED_WITH_BOSTA: 'الطلب ده اتشحن مع بوسطة.',
    INVALID_SHIPMENT: 'راجع الوزن وطريقة الدفع.',
    INVALID_COD: 'راجع مبلغ التحصيل.',
    INVALID_DESTINATION: 'المنطقة دي مش مقبولة عند SideUp. اختار منطقة تانية.',
    SIDEUP_PRICING_NOT_CONFIGURED: 'أسعار SideUp محتاجة SIDEUP_CLIENT_ID و SIDEUP_CLIENT_SECRET على السيرفر.',
    SIDEUP_PRICING_REJECTED: 'SideUp رفض بيانات الأسعار. راجع الـ client id والـ secret في Vercel.',
    SIDEUP_QUOTE_UNAVAILABLE: 'مش قادرين نجيب أسعار SideUp دلوقتي.',
    SIDEUP_PICKUP_REQUIRED: 'ضيف عنوان استلام أساسي في حساب SideUp.',
    SIDEUP_ZONE_UNKNOWN: 'مش لاقيين منطقة التسعير بتاعة العنوان ده عند SideUp.',
  };

  const SIDEUP_STATUS = {
    to_be_assigned: 'مستنية مندوب', courier_pending: 'مستنية مندوب', to_be_picked: 'مستنية الاستلام', ready_to_be_picked: 'مستنية الاستلام',
    to_be_delivered: 'مع المندوب', delivered: 'اتسلمت', returned: 'مرتجع', cancelled: 'اتلغت', needs_Action: 'محتاجة تدخل',
  };

  async function sideup(body) {
    const headers = await auth.getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/sideup', { method: 'POST', cache: 'no-store', headers, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // What SideUp itself answered, so the admin can pass it to SideUp support.
      const said = data.upstream ? ` [SideUp ${data.upstream.status}${data.upstream.message ? `: ${data.upstream.message}` : ''}]` : '';
      throw new Error((SIDEUP_ERRORS[data.code] || BOSTA_ERRORS[data.code] || `SideUp: حصل خطأ (${data.code || res.status})`) + said);
    }
    return data;
  }
  root.RoohAdmin.sideup = sideup; // settings checks the connection with it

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

  // Pre-ordered bottles: the shipment waits until they arrive, then it is booked from the order page.
  const preorderPill = order => (Array.isArray(order.items) && order.items.some(item => item?.preorder) ? h('span', { class: 'pill warn' }, 'طلب مسبق') : null);
  const itemLabel = item => [item.name || 'عطر', item.selectedSize || item.selected_size || item.size].filter(Boolean).join(' · ');
  const bostaPill = order => order.bosta_state === 'created' ? h('span', { class: 'pill delivered' }, 'بوسطة')
    : order.bosta_state ? h('span', { class: 'pill warn' }, 'بوسطة: مراجعة')
    : order.sideup_state === 'created' ? h('span', { class: 'pill delivered' }, 'SideUp')
    : order.sideup_state ? h('span', { class: 'pill warn' }, 'SideUp: مراجعة') : null;

  // Five dots on one line: done, current, still ahead. Off-road orders show none.
  function track(status) {
    const at = trackStep(status);
    if (at < 0) return null;
    return h('ol', { class: 'track', 'aria-label': `المرحلة: ${ORDER_STATUS[status]}` }, TRACK.map((s, i) =>
      h('li', { class: i < at ? 'done' : i === at ? 'now' : '' }, h('span', {}, ORDER_STATUS[s]))));
  }

  let listFilter = { status: '', query: '' };

  register({
    id: 'orders', title: 'الطلبات', tabTitle: 'كل الطلبات', icon: '▦', roles: ['packer', 'support'],
    async render(page, [id]) {
      if (id) return renderOrder(page, id);
      const search = h('input', { type: 'search', value: listFilter.query, placeholder: 'رقم الطلب أو الاسم أو الموبايل', 'aria-label': 'بحث في الطلبات' });
      const list = h('div', { class: 'product-list table-list' });
      // shortcut: loads the latest 200 orders for the chosen status; add paging once that stops being enough.
      const [orders, all] = await Promise.all([
        api(`orders?select=${LIST}&order=created_at.desc&limit=200${listFilter.status ? `&status=eq.${listFilter.status}` : ''}`),
        api('orders?select=status'),
      ]);
      const counts = statusCounts(all);
      const chip = (value, label, n) => {
        const b = h('button', { type: 'button', class: 'status-chip', 'aria-pressed': String(listFilter.status === value) }, label, h('b', {}, n));
        b.addEventListener('click', () => { listFilter.status = value; route(); });
        return b;
      };
      const chips = h('div', { class: 'status-chips', role: 'group', 'aria-label': 'الحالة' },
        chip('', 'الكل', all.length),
        Object.entries(ORDER_STATUS).filter(([v]) => counts[v] || v === listFilter.status).map(([v, label]) => chip(v, label, counts[v] || 0)));
      const row = o => {
        const next = forwardStep(o.status, roles());
        let advance = null;
        if (next) {
          advance = h('button', { class: 'btn small row-advance', type: 'button' }, `${ACTION[next]} ←`);
          advance.addEventListener('click', async () => {
            advance.disabled = true;
            try { if (await setStatus(o, next)) route(); else advance.disabled = false; } catch (e) { toast(e.message, 'error'); advance.disabled = false; }
          });
        }
        return h('div', { class: 'product-row order-row glass' },
          h('div', { class: 'names' }, h('a', { class: 'row-link', href: `#orders/${o.id}` }, h('strong', {}, o.order_number)), h('span', {}, `${o.customer_name || ''} · ${dateTime(o.created_at)}`),
            h('span', {}, parseItems(o.items).map(i => `${itemLabel(i)} ×${i.qty || 1}`).join('، '))),
          h('div', { class: 'price' }, h('strong', {}, money(o.total)), h('div', { class: 'chips' }, statusPill(o.status), bostaPill(o), preorderPill(o)), advance),
          track(o.status));
      };
      const draw = () => {
        const shown = orders.filter(o => matchesSearch(o, listFilter.query));
        list.replaceChildren(...(shown.length ? [h('div', { class: 'list-head', 'aria-hidden': 'true' }, h('div', { class: 'names' }, h('span', {}, 'الطلب'), h('span', {}, 'العميل والتاريخ'), h('span', {}, 'العطور')), h('span', {}, 'الإجمالي والحالة')), ...shown.map(row)] : [h('p', { class: 'empty' }, 'مفيش طلبات بالشكل ده.')]));
      };
      search.addEventListener('input', () => { listFilter.query = search.value; draw(); });
      draw();
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'الطلبات'), h('a', { class: 'btn small', href: '#packing' }, 'قايمة التجهيز')),
        chips,
        h('div', { class: 'toolbar' }, search),
        list,
      );
    },
  });

  async function renderOrder(page, id) {
    const [order] = await api(`orders?select=*&id=eq.${encodeURIComponent(id)}`);
    if (!order) throw new Error('الطلب ده مش موجود.');
    const items = parseItems(order.items);
    const ids = [...new Set(items.map(i => i.product_id || i.id).filter(v => /^[\w-]+$/.test(String(v || ''))))];
    const [photos, activity] = await Promise.all([
      ids.length ? api(`products?select=id,image_url&id=in.(${ids.join(',')})`).catch(() => []) : [],
      isAdmin() ? api(`admin_activity?select=action,target,target_id,details,email,created_at&target=eq.orders&target_id=eq.${encodeURIComponent(order.id)}&order=created_at`).catch(() => []) : [],
    ]);
    const photo = new Map(photos.map(p => [String(p.id), p.image_url]));
    const wa = whatsappNumber(order.phone);
    const waText = encodeURIComponent(`مرحباً، معك فريق رُوح بخصوص طلبك رقم ${order.order_number}`);
    page.append(
      h('div', { class: 'page-head' },
        h('h1', {}, `طلب ${order.order_number}`),
        h('div', { class: 'chips' }, statusPill(order.status), bostaPill(order), preorderPill(order)),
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
          track(order.status),
          h('ol', { class: 'timeline' }, timeline(order, activity).map(t => h('li', {},
            h('strong', {}, t.to === 'placed' ? 'اتعمل' : ORDER_STATUS[t.to] || t.to), h('span', { class: 'muted' }, ` · ${dateTime(t.at)}${t.by ? ` · ${t.by}` : ''}`)))),
          isAdmin() ? shippingPanel(order) : null,
        ),
      ),
      h('section', { class: 'panel glass' },
        h('h2', {}, 'المنتجات'),
        h('ul', { class: 'receipt' }, items.map(item => {
          const src = imageUrl(photo.get(String(item.product_id || item.id)) || item.image || '');
          return h('li', {},
            h('div', { class: 'receipt-pic' }, src ? h('img', { src, alt: '', loading: 'lazy' }) : h('span', { class: 'seller-none' })),
            h('div', { class: 'receipt-name' }, h('strong', {}, itemLabel(item)),
              h('span', { class: 'muted' }, `${item.qty || 1} × ${money(item.price)}`),
              item.preorder ? h('span', { class: 'pill warn' }, 'طلب مسبق: مستني الإزازة توصل') : null,
              item.box_items?.length ? h('div', { class: 'muted' }, `جوه البوكس: ${item.box_items.join('، ')}`) : null,
              item.card_message ? h('div', { class: 'muted' }, `الكارت: ${item.card_message}`) : null),
            h('strong', { class: 'receipt-sum' }, money(Number(item.price || 0) * Number(item.qty || 1))));
        })),
        h('p', { class: 'receipt-total' }, h('strong', {}, `الإجمالي: ${money(order.total)}`),
          order.bosta_checkout_fee != null ? h('span', { class: 'muted' }, ` · شحن بوسطة وقت الطلب: ${money(order.bosta_checkout_fee)}`) : null),
      ),
    );
  }

  // One courier per order: an order already with Bosta or SideUp shows that one; otherwise the admin picks.
  function shippingPanel(order) {
    if (order.bosta_state) return bostaPanel(order);
    if (order.sideup_state) return sideupPanel(order);
    if (!['confirmed', 'packing'].includes(order.status)) {
      return h('div', { class: 'stack bosta-box' }, h('h3', {}, 'الشحن'), h('p', { class: 'muted' }, 'الشحنة بتتعمل بعد تأكيد الطلب.'));
    }
    const box = h('div', { class: 'stack bosta-box' }, h('h3', {}, 'الشحن'));
    const bostaOpen = h('button', { class: 'btn small', type: 'button' }, 'تجهيز شحنة بوسطة');
    const sideupOpen = h('button', { class: 'btn small', type: 'button' }, 'تجهيز شحنة SideUp');
    const choices = h('div', { class: 'size-actions' }, bostaOpen, sideupOpen);
    box.append(choices);
    bostaOpen.addEventListener('click', async () => {
      bostaOpen.disabled = sideupOpen.disabled = true;
      try { const { cities } = await bosta({ action: 'cities' }); box.querySelector('h3').textContent = 'شحن بوسطة'; choices.replaceWith(bostaForm(order, cities)); } catch (e) { toast(e.message, 'error'); bostaOpen.disabled = sideupOpen.disabled = false; }
    });
    sideupOpen.addEventListener('click', async () => {
      bostaOpen.disabled = sideupOpen.disabled = true;
      try { const { cities } = await sideup({ action: 'cities' }); box.querySelector('h3').textContent = 'شحن SideUp'; choices.replaceWith(sideupForm(order, cities)); } catch (e) { toast(e.message, 'error'); bostaOpen.disabled = sideupOpen.disabled = false; }
    });
    return box;
  }

  function sideupPanel(order) {
    const box = h('div', { class: 'stack bosta-box' }, h('h3', {}, 'شحن SideUp'));
    if (order.sideup_state !== 'created') {
      box.append(h('p', { class: 'form-error' }, SIDEUP_ERRORS.SIDEUP_REVIEW));
      return box;
    }
    const label = h('button', { class: 'btn small primary', type: 'button' }, 'اطبع البوليصة');
    const refresh = h('button', { class: 'btn small', type: 'button' }, 'حدّث الحالة');
    const cancel = h('button', { class: 'btn small ghost danger', type: 'button' }, 'الغي الشحنة');
    box.append(
      order.sideup_tracking_code ? h('p', {}, 'رقم التتبع: ', h('bdi', {}, order.sideup_tracking_code)) : null,
      h('p', { class: 'muted' }, `حالة SideUp: ${SIDEUP_STATUS[order.sideup_status] || order.sideup_status || '—'}${order.sideup_status_at ? ` · ${dateTime(order.sideup_status_at)}` : ''}`),
      h('div', { class: 'size-actions' }, label, refresh, cancel));
    label.addEventListener('click', async () => {
      // The window opens on the click itself so the browser does not block it, then gets the bill.
      const win = root.open('', '_blank');
      label.disabled = true;
      try {
        const { html } = await sideup({ action: 'label', orderId: order.id });
        if (!win) throw new Error('المتصفح منع فتح نافذة البوليصة. اسمح بالنوافذ المنبثقة.');
        win.document.open(); win.document.write(html); win.document.close();
      } catch (e) { win?.close(); toast(e.message, 'error'); }
      label.disabled = false;
    });
    refresh.addEventListener('click', async () => {
      refresh.disabled = true;
      try { const r = await sideup({ action: 'sync' }); toast(r.updated ? `شحنات اتحدّثت: ${r.updated}` : 'مفيش جديد من SideUp.'); route(); } catch (e) { toast(e.message, 'error'); refresh.disabled = false; }
    });
    cancel.addEventListener('click', async () => {
      if (!root.confirm('الشحنة هتتلغي في SideUp. متأكد؟')) return;
      cancel.disabled = true;
      try { await sideup({ action: 'cancel', orderId: order.id }); toast('الشحنة اتلغت في SideUp.'); route(); } catch (e) { toast(e.message, 'error'); cancel.disabled = false; }
    });
    return box;
  }

  function sideupForm(order, cities) {
    const choose = h('option', { value: '' }, 'اختار');
    const city = h('select', { required: true }, choose.cloneNode(true), cities.map(c => h('option', { value: c.id }, c.nameAr || c.name)));
    const area = h('select', { required: true, disabled: true }, choose.cloneNode(true));
    const payment = h('select', {}, h('option', { value: 'cod' }, 'دفع عند الاستلام'), h('option', { value: 'prepaid' }, 'مدفوع بالكامل'));
    const shipping = h('input', { type: 'number', min: '0', max: '30000', step: '0.01', value: order.bosta_checkout_fee ?? '' });
    const weight = h('input', { type: 'number', min: '0.1', max: '30', step: '0.1', value: '0.5' });
    const collect = h('p', { class: 'muted' });
    const prices = h('div', { class: 'stack sideup-prices', 'aria-live': 'polite' });
    const send = h('button', { class: 'btn small primary', type: 'submit' }, 'ابعت الشحنة لـ SideUp');
    const form = h('form', { class: 'stack' },
      h('div', { class: 'form-grid' },
        h('label', {}, 'المحافظة', city), h('label', {}, 'المنطقة', area),
        h('label', {}, 'الدفع', payment), h('label', {}, 'الشحن المتفق عليه (ج.م)', shipping),
        h('label', {}, 'الوزن (كجم)', weight)),
      collect, prices, h('div', { class: 'size-actions' }, send));
    // Prices of every courier for this parcel, refreshed when the area, payment, shipping or weight changes.
    let asked = 0;
    let timer = null;
    const chosenCourier = () => form.querySelector('input[name=sideup-courier]:checked')?.value || '';
    const loadPrices = () => {
      clearTimeout(timer);
      if (!area.value || (payment.value === 'cod' && shipping.value === '')) { prices.replaceChildren(); return; }
      timer = setTimeout(async () => {
        const mine = ++asked;
        const keep = chosenCourier();
        prices.replaceChildren(h('p', { class: 'muted small' }, 'بنجيب أسعار SideUp…'));
        try {
          const { quotes } = await sideup({ action: 'quote', orderId: order.id, cityId: city.value, areaId: area.value, payment: payment.value, shipping: shipping.value, weight: weight.value });
          if (mine !== asked) return;
          const option = (value, title, note, checked) => h('label', { class: 'check sideup-price' },
            h('input', { type: 'radio', name: 'sideup-courier', value, checked }), h('span', { class: 'grow' }, title), note);
          prices.replaceChildren(h('strong', {}, 'أسعار الشحن من SideUp'),
            ...(quotes.length ? [] : [h('p', { class: 'muted small' }, 'مفيش شركة شحن متاحة للمنطقة دي.')]),
            option('', 'SideUp يختار شركة الشحن', h('span', { class: 'muted small' }, quotes.length ? `من ${money(quotes[0].total)}` : ''), !keep),
            ...quotes.map(q => option(q.courier, [q.courier, q.deliveryTime].filter(Boolean).join(' · '),
              h('span', { class: 'num' }, h('strong', {}, money(q.total)), q.codFee ? h('span', { class: 'muted small' }, ` (منها تحصيل ${money(q.codFee)})`) : null),
              keep === q.courier)));
        } catch (e) {
          if (mine === asked) prices.replaceChildren(h('p', { class: 'form-error' }, e.message));
        }
      }, 400);
    };
    [area, payment].forEach(el => el.addEventListener('change', loadPrices));
    [shipping, weight].forEach(el => el.addEventListener('input', loadPrices));
    const drawCollect = () => {
      shipping.disabled = payment.value !== 'cod';
      collect.textContent = payment.value === 'cod'
        ? `هيتحصّل من العميل: ${money(Number(order.total) + Number(shipping.value || 0))}` : 'مفيش تحصيل عند الاستلام.';
    };
    payment.addEventListener('change', drawCollect);
    shipping.addEventListener('input', drawCollect);
    drawCollect();
    city.addEventListener('change', async () => {
      area.replaceChildren(choose.cloneNode(true));
      area.disabled = true;
      if (!city.value) return;
      try {
        const { areas } = await sideup({ action: 'areas', cityId: city.value });
        area.append(...areas.map(a => h('option', { value: a.id }, a.nameAr || a.name)));
        area.disabled = false;
      } catch (e) { toast(e.message, 'error'); }
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!city.value || !area.value) { toast('اختار المحافظة والمنطقة.', 'error'); return; }
      if (payment.value === 'cod' && shipping.value === '') { toast('اكتب الشحن المتفق عليه.', 'error'); return; }
      if (!root.confirm('الشحنة هتتبعت لـ SideUp فعلًا. متأكد؟')) return;
      send.disabled = true;
      try {
        await sideup({ action: 'create', orderId: order.id, areaId: area.value, payment: payment.value, shipping: shipping.value, weight: weight.value, courier: chosenCourier() });
        toast('الشحنة اتعملت في SideUp.'); route();
      } catch (e) { toast(e.message, 'error'); send.disabled = false; }
    });
    return form;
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

  // Brand names by product and which sizes are decants; the page still works without them.
  async function shelfMaps(orders) {
    const items = orders.flatMap(o => parseItems(o.items));
    const pids = [...new Set(items.map(i => String(i.id || '')).filter(id => /^[0-9a-f-]{36}$/i.test(id)))];
    const vids = [...new Set(items.map(i => String(i.variant_id || '')).filter(id => /^[0-9a-f-]{36}$/i.test(id)))];
    const [products, variants] = await Promise.all([
      pids.length ? api(`products?select=id,brands(name_ar,name_en)&id=in.(${pids.join(',')})`).catch(() => []) : [],
      vids.length ? api(`product_variants?select=id,kind&id=in.(${vids.join(',')})`).catch(() => []) : [],
    ]);
    return {
      brandOf: new Map(products.filter(p => p.brands).map(p => [String(p.id), p.brands.name_ar || p.brands.name_en])),
      kindOf: new Map(variants.map(v => [String(v.id), v.kind])),
    };
  }

  const waitText = hours => hours < 1 ? 'لسه داخل' : hours < 24 ? `من ${hours} ساعة` : `من ${Math.floor(hours / 24)} يوم و${hours % 24} ساعة`;

  function packColumn(title, cards, empty) {
    return h('section', { class: 'panel glass pack-col' },
      h('h2', {}, `${title} (${cards.length})`),
      cards.length ? h('div', { class: 'stack' }, cards.map(c => h('a', { class: `pack-ticket${c.late ? ' late' : ''}`, href: `#packing/${c.order.id}` },
        h('strong', {}, c.order.order_number), h('span', {}, c.order.customer_name || ''),
        h('span', { class: 'muted small' }, `${c.pieces} قطعة · ${waitText(c.hours)}`),
        c.late ? h('span', { class: 'pill warn' }, 'متأخر') : null,
        c.order.bosta_tracking_number || c.order.sideup_tracking_code ? h('span', { class: 'pill delivered' }, 'البوليصة جاهزة') : null)))
        : h('p', { class: 'muted small' }, empty));
  }

  function shelfPanel(orders, shelf) {
    return h('section', { class: 'panel glass shelf-panel' },
      h('h2', {}, `المطلوب من الرف (${orders.length} طلب)`),
      shelf.groups.length ? h('div', { class: 'stack' }, shelf.groups.map(g => h('div', { class: 'shelf-group' },
        h('h3', {}, g.brand),
        h('ul', { class: 'pack-items' }, g.lines.map(l => h('li', {},
          h('label', { class: 'check' }, h('input', { type: 'checkbox' }),
            h('span', { class: 'grow' }, [l.name, l.size].filter(Boolean).join(' · ')),
            h('strong', { class: 'num' }, `×${l.qty}`),
            h('span', { class: 'muted small' }, l.orders > 1 ? `في ${l.orders} طلبات` : 'في طلب واحد'))))))))
        : h('p', { class: 'empty' }, 'مفيش طلبات مؤكدة مستنية تجهيز.'),
      shelf.pour.length ? h('div', { class: 'shelf-pour' },
        h('h3', {}, 'تعبئة من الإزاز'),
        h('p', { class: 'muted small' }, 'المللي اللي هتتعبى من كل عطر للتقسيمات.'),
        h('ul', { class: 'pack-items' }, shelf.pour.map(p => h('li', {}, h('span', { class: 'grow' }, p.name), h('strong', { class: 'num' }, `${p.ml} مل`))))) : null);
  }

  // One order at a time: tick its steps (kept for this tab), then move it on. Space ticks the next step, N opens the next order.
  function packOne(page, orders, order) {
    if (!order) throw new Error('الطلب ده مش في التجهيز دلوقتي.');
    const board = packBoard(orders);
    const queue = [...board.waiting, ...board.packing].map(c => c.order);
    const at = queue.findIndex(o => o.id === order.id);
    const next = queue[at + 1] || null;
    const steps = packSteps(order);
    const storeKey = `rou7-pack-${order.id}`;
    let done = new Set();
    try { done = new Set(JSON.parse(sessionStorage.getItem(storeKey) || '[]')); } catch (_) {}
    const fill = h('span');
    const count = h('span', { class: 'muted small num' });
    const boxes = steps.map(st => {
      const box = h('input', { type: 'checkbox', checked: done.has(st.key) });
      box.addEventListener('change', () => { box.checked ? done.add(st.key) : done.delete(st.key); sync(); });
      return box;
    });
    const sync = () => {
      try { sessionStorage.setItem(storeKey, JSON.stringify([...done])); } catch (_) {}
      fill.style.inlineSize = `${Math.round((done.size / steps.length) * 100)}%`;
      count.textContent = `${done.size} من ${steps.length} خطوات`;
      list.querySelectorAll('li').forEach((li, i) => li.classList.toggle('done', boxes[i].checked));
    };
    const list = h('ol', { class: 'pack-steps' }, steps.map((st, i) => h('li', {},
      h('label', { class: 'check' }, boxes[i], h('span', { class: 'grow' }, h('strong', {}, st.label), st.note ? h('span', { class: 'muted small', dir: 'auto' }, st.note) : null)))));
    const onKey = event => {
      if (!list.isConnected) { root.removeEventListener('keydown', onKey); return; }
      if (event.target.closest?.('input, textarea, select, button, a') || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === ' ') {
        const i = boxes.findIndex(b => !b.checked);
        if (i >= 0) { event.preventDefault(); boxes[i].checked = true; done.add(steps[i].key); sync(); }
      } else if (event.key.toLowerCase() === 'n' && next) { location.hash = `#packing/${next.id}`; }
    };
    root.addEventListener('keydown', onKey);
    page.append(
      h('div', { class: 'page-head' },
        h('h1', {}, `${order.order_number} · ${order.customer_name || ''}`),
        h('a', { class: 'btn ghost small', href: '#packing' }, 'كل التجهيز')),
      h('section', { class: 'panel glass' },
        h('div', { class: 'row-actions' }, statusPill(order.status), h('span', { class: 'muted small' }, at >= 0 ? `طلب ${at + 1} من ${queue.length}` : ''), count),
        h('span', { class: 'pack-progress', 'aria-hidden': 'true' }, fill),
        list,
        h('div', { class: 'row-actions' }, statusButtons(order),
          next ? h('a', { class: 'btn ghost small', href: `#packing/${next.id}` }, 'الطلب اللي بعده') : null),
        h('p', { class: 'muted small pack-keys' }, h('kbd', {}, 'مسافة'), ' تشطب الخطوة اللي عليها الدور · ', h('kbd', {}, 'N'), ' الطلب اللي بعده')));
    sync();
  }

  register({
    id: 'packing', title: 'التجهيز', icon: '▣', roles: ['packer'], hidden: true, navAs: 'orders',
    async render(page, [id]) {
      const all = await api(`orders?select=${LIST},address,notes,bosta_tracking_number,sideup_tracking_code&status=in.(confirmed,packing)&order=created_at`);
      // A pre-order joins the table once its bottles came and its shipment was booked.
      const held = all.filter(o => preorderPill(o) && !o.bosta_state && !o.sideup_state);
      const orders = all.filter(o => !held.includes(o));
      if (id) return packOne(page, orders, orders.find(o => o.id === id));
      const board = packBoard(orders);
      const waitingOnly = orders.filter(o => o.status === 'confirmed');
      const { brandOf, kindOf } = await shelfMaps(waitingOnly);
      const first = board.waiting[0] || board.packing[0];
      page.append(...[
        h('div', { class: 'page-head' },
          h('h1', {}, 'التجهيز'),
          h('div', { class: 'row-actions no-print' },
            first ? h('a', { class: 'btn primary small', href: `#packing/${first.order.id}` }, 'جهّز طلب طلب') : null,
            h('button', { class: 'btn small', type: 'button', onclick: () => root.print() }, 'اطبع لستة الرف'))),
        held.length ? h('p', { class: 'muted no-print' }, `${held.length} طلب مسبق مستني الإزايز توصل، مش ظاهرين هنا لحد ما تعمل شحنتهم.`) : null,
        board.oldestHours !== null && board.oldestHours >= 24
          ? h('p', { class: 'team-alert no-print' }, `أقدم طلب مستني ${waitText(board.oldestHours)}.`) : null,
        h('div', { class: 'pack-board no-print' },
          packColumn('مستني', board.waiting, 'مفيش طلبات مؤكدة مستنية.'),
          packColumn('بيتجهز', board.packing, 'مفيش طلب على الترابيزة.')),
        shelfPanel(waitingOnly, shelfGroups(waitingOnly, brandOf, kindOf)),
      ].filter(Boolean));
    },
  });
})(typeof window === 'undefined' ? null : window);
