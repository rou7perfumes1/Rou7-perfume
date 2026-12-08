// Coupons (public.coupons, applied by create_public_order) and the store offers kept in the
// __system_announcements__ row: store-wide discount, the daily spotlight perfume, and the promo banner.
// The order RPC reads the same row, so the price the customer sees is the price they pay.
(function (root) {
  'use strict';
  const ANNOUNCEMENTS = '__system_announcements__';
  const CLOSED = ['cancelled', 'returned'];

  const num = value => (String(value ?? '').trim() === '' ? null : Number(value));

  // Form values (strings) -> coupon row, or an Arabic message saying what is wrong.
  function couponFromForm(f) {
    const code = String(f.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{2,29}$/.test(code)) return { error: 'الكود من 3 لـ 30 حرف إنجليزي أو رقم، ومن غير مسافات.' };
    const value = num(f.value);
    if (!(value > 0)) return { error: 'قيمة الخصم لازم تكون أكبر من صفر.' };
    if (f.kind === 'percent' && value >= 100) return { error: 'النسبة لازم تكون أقل من 100%.' };
    const ints = ['max_uses', 'max_uses_per_phone'].map(k => num(f[k]));
    if (ints.some(n => n !== null && !(Number.isInteger(n) && n > 0))) return { error: 'عدد مرات الاستخدام لازم يكون رقم صحيح أكبر من صفر، أو فاضي.' };
    const minSubtotal = num(f.min_subtotal) ?? 0;
    const maxDiscount = num(f.max_discount);
    if (minSubtotal < 0 || (maxDiscount !== null && !(maxDiscount > 0))) return { error: 'راجع الحد الأدنى وأقصى خصم.' };
    const starts = f.starts_at ? new Date(f.starts_at) : null;
    const ends = f.ends_at ? new Date(f.ends_at) : null;
    if (starts && ends && ends <= starts) return { error: 'تاريخ النهاية لازم يكون بعد البداية.' };
    return { row: {
      code, kind: f.kind === 'fixed' ? 'fixed' : 'percent', value, min_subtotal: minSubtotal,
      max_discount: f.kind === 'percent' ? maxDiscount : null,
      starts_at: starts ? starts.toISOString() : null, ends_at: ends ? ends.toISOString() : null,
      max_uses: ints[0], max_uses_per_phone: ints[1], is_active: Boolean(f.is_active), note: String(f.note || '').trim() || null,
    } };
  }

  function couponState(c, uses, now = new Date()) {
    if (!c.is_active) return ['off', 'موقوف'];
    if (c.ends_at && new Date(c.ends_at) <= now) return ['off', 'خلص'];
    if (c.starts_at && new Date(c.starts_at) > now) return ['warn', 'لسه ما بدأش'];
    if (c.max_uses && uses >= c.max_uses) return ['off', 'اتستخدم كله'];
    return ['delivered', 'شغال'];
  }

  // Uses that count: orders not cancelled or returned, like the database check.
  function couponUsage(orders) {
    const usage = {};
    for (const o of orders) {
      if (!o.coupon_code || CLOSED.includes(o.status)) continue;
      const u = usage[o.coupon_code] || (usage[o.coupon_code] = { uses: 0, discount: 0, sales: 0 });
      u.uses += 1;
      u.discount += Number(o.discount || 0);
      u.sales += Number(o.total || 0);
    }
    return usage;
  }

  const helpers = { couponFromForm, couponState, couponUsage };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, toast, money, dateTime, register, go, route } = root.RoohAdmin;
  const field = (label, el, hint) => h('label', {}, label, el, hint ? h('span', { class: 'muted small' }, hint) : null);
  // datetime-local wants "YYYY-MM-DDTHH:mm" in local time.
  const localInput = iso => { if (!iso) return ''; const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
  const describe = c => (c.kind === 'percent' ? `${Number(c.value)}%` : money(c.value))
    + (c.min_subtotal > 0 ? ` · من ${money(c.min_subtotal)}` : '') + (c.max_discount ? ` · أقصى ${money(c.max_discount)}` : '');

  // ── Coupons ─────────────────────────────────────────────────────────
  register({
    id: 'coupons', title: 'الكوبونات', icon: '✂',
    async render(page, [id]) {
      const [coupons, orders] = await Promise.all([
        api('coupons?select=*&order=created_at.desc'),
        api('orders?select=coupon_code,status,discount,total&coupon_code=not.is.null'),
      ]);
      const usage = couponUsage(orders);
      if (id) return couponForm(page, id === 'new' ? null : coupons.find(c => c.id === id), usage);
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'الكوبونات'), h('a', { class: 'btn primary small', href: '#coupons/new' }, 'كوبون جديد')),
        h('p', { class: 'muted' }, 'العميل بيكتب الكود في صفحة الدفع. الخصم بيتحسب على الأسعار النهائية بعد العروض، والطلب الملغي أو المرتجع بيرجّع مرة الاستخدام.'),
        coupons.length ? h('div', { class: 'product-list' }, coupons.map(c => {
          const u = usage[c.code] || { uses: 0, discount: 0, sales: 0 };
          const [tone, label] = couponState(c, u.uses);
          return h('a', { class: 'product-row order-row glass', href: `#coupons/${c.id}` },
            h('div', { class: 'names' }, h('strong', { dir: 'ltr' }, c.code), h('span', {}, describe(c)), c.note ? h('span', {}, c.note) : null),
            h('div', { class: 'price' }, h('span', { class: `pill ${tone}` }, label),
              h('span', { class: 'muted' }, `${u.uses}${c.max_uses ? ` من ${c.max_uses}` : ''} استخدام · خصم ${money(u.discount)}`)));
        })) : h('p', { class: 'empty' }, 'مفيش كوبونات لسه.'),
      );
    },
  });

  function couponForm(page, coupon, usage) {
    if (coupon === undefined) throw new Error('الكوبون ده مش موجود.');
    const c = coupon || { code: '', kind: 'percent', value: '', min_subtotal: 0, max_discount: null, starts_at: null, ends_at: null, max_uses: null, max_uses_per_phone: 1, is_active: true, note: '' };
    const f = {
      code: h('input', { value: c.code, dir: 'ltr', maxlength: '30', autocapitalize: 'characters', required: true, placeholder: 'RAMADAN10' }),
      kind: h('select', {}, h('option', { value: 'percent', selected: c.kind === 'percent' }, 'نسبة %'), h('option', { value: 'fixed', selected: c.kind === 'fixed' }, 'مبلغ ثابت')),
      value: h('input', { type: 'number', min: '0', step: '0.01', value: c.value ?? '', required: true }),
      min_subtotal: h('input', { type: 'number', min: '0', step: '1', value: Number(c.min_subtotal) || '' , placeholder: 'مفيش' }),
      max_discount: h('input', { type: 'number', min: '0', step: '1', value: c.max_discount ?? '', placeholder: 'مفيش' }),
      starts_at: h('input', { type: 'datetime-local', value: localInput(c.starts_at) }),
      ends_at: h('input', { type: 'datetime-local', value: localInput(c.ends_at) }),
      max_uses: h('input', { type: 'number', min: '1', step: '1', value: c.max_uses ?? '', placeholder: 'مفتوح' }),
      max_uses_per_phone: h('input', { type: 'number', min: '1', step: '1', value: c.max_uses_per_phone ?? '', placeholder: 'مفتوح' }),
      is_active: h('input', { type: 'checkbox', checked: c.is_active }),
      note: h('input', { value: c.note || '', placeholder: 'مثلًا: لمتابعين إنستجرام' }),
    };
    const maxBox = field('أقصى خصم (ج.م)', f.max_discount, 'للنسبة بس');
    const syncKind = () => { maxBox.hidden = f.kind.value !== 'percent'; };
    f.kind.addEventListener('change', syncKind);
    syncKind();
    const error = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn primary', type: 'submit' }, coupon ? 'حفظ التعديلات' : 'إضافة الكوبون');
    const u = coupon ? usage[coupon.code] : null;
    const remove = coupon ? h('button', { class: 'btn ghost danger', type: 'button' }, 'امسح الكوبون') : null;
    remove?.addEventListener('click', async () => {
      if (!root.confirm(`هتمسح ${coupon.code}. الطلبات اللي استخدمته هتفضل زي ما هي. لو عايز توقفه بس، شيل علامة "شغال". متأكد؟`)) return;
      remove.disabled = true;
      try { await api(`coupons?id=eq.${coupon.id}`, { method: 'DELETE' }); toast('الكوبون اتمسح.'); go('#coupons'); } catch (e) { toast(e.message, 'error'); remove.disabled = false; }
    });
    const form = h('form', { class: 'stack' },
      h('section', { class: 'panel glass' },
        h('div', { class: 'form-grid' },
          field('الكود', f.code), field('النوع', f.kind), field('القيمة', f.value), maxBox,
          field('أقل إجمالي للطلب (ج.م)', f.min_subtotal), field('يبدأ', f.starts_at), field('ينتهي', f.ends_at),
          field('كام مرة يتستخدم كله', f.max_uses), field('كام مرة لنفس الرقم', f.max_uses_per_phone), field('ملاحظة لنفسك', f.note)),
        h('label', { class: 'check' }, f.is_active, 'شغال'),
        u ? h('p', { class: 'muted' }, `اتستخدم ${u.uses} مرة · خصم ${money(u.discount)} · مبيعات ${money(u.sales)}`) : null),
      h('div', { class: 'sticky-save glass' }, error, remove, h('a', { class: 'btn ghost', href: '#coupons' }, 'رجوع'), save));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const values = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.type === 'checkbox' ? el.checked : el.value]));
      const { row, error: problem } = couponFromForm(values);
      error.textContent = problem || '';
      if (problem) return;
      save.disabled = true;
      try {
        if (coupon) await api(`coupons?id=eq.${coupon.id}`, { method: 'PATCH', body: row });
        else await api('coupons', { method: 'POST', body: row });
        toast('الكوبون اتحفظ.');
        go('#coupons');
      } catch (e) { error.textContent = e.message; save.disabled = false; }
    });
    page.append(h('div', { class: 'page-head' }, h('h1', { dir: coupon ? 'ltr' : null }, coupon ? coupon.code : 'كوبون جديد')), form);
  }

  // ── Offers ──────────────────────────────────────────────────────────
  async function loadAnnouncements() {
    const [row] = await api(`products?select=notes&name=eq.${ANNOUNCEMENTS}`);
    try { const data = JSON.parse(row?.notes || '{}'); return data && typeof data === 'object' && !Array.isArray(data) ? data : {}; } catch (_) { return {}; }
  }

  register({
    id: 'offers', title: 'العروض', icon: '✦',
    async render(page) {
      const [data, products] = await Promise.all([
        loadAnnouncements(),
        api('products?select=id,name&name=not.like.__system_*&in_stock=is.true&order=name'),
      ]);
      const check = (key, fallback) => h('input', { type: 'checkbox', checked: data[key] === undefined ? fallback : data[key] !== false && data[key] !== 'false' });
      const text = (key, attrs = {}) => h('input', { value: data[key] ?? '', ...attrs });
      const f = {
        storewide_discount_active: check('storewide_discount_active', false),
        storewide_discount_percent: text('storewide_discount_percent', { type: 'number', min: '1', max: '90', step: '1' }),
        storewide_discount_scope: h('select', {},
          h('option', { value: 'only_no_custom', selected: data.storewide_discount_scope !== 'all' }, 'العطور اللي مالهاش خصم خاص بس'),
          h('option', { value: 'all', selected: data.storewide_discount_scope === 'all' }, 'كل العطور (الأرخص من الخصمين)')),
        storewide_discount_badge: text('storewide_discount_badge', { placeholder: 'مثلًا: خصم الجمعة' }),
        spotlight_active: check('spotlight_active', true),
        spotlight_perfume_id: h('select', {}, h('option', { value: '' }, 'أول عطر متاح'),
          products.map(p => h('option', { value: p.id, selected: p.id === data.spotlight_perfume_id }, p.name))),
        spotlight_price: text('spotlight_price', { type: 'number', min: '1', step: '1', placeholder: 'من غير سعر خاص' }),
        spotlight_title: text('spotlight_title'),
        spotlight_badge: text('spotlight_badge'),
        spotlight_desc: h('textarea', { rows: 2 }, data.spotlight_desc || ''),
        promo_active: check('promo_active', false),
        promo_title: text('promo_title'),
        promo_details: text('promo_details'),
        promo_starts_at: text('promo_starts_at', { type: 'datetime-local' }),
        promo_ends_at: text('promo_ends_at', { type: 'datetime-local' }),
      };
      const error = h('p', { class: 'form-error', role: 'alert' });
      const save = h('button', { class: 'btn primary', type: 'submit' }, 'حفظ ونشر');
      const form = h('form', { class: 'stack' },
        h('section', { class: 'panel glass' }, h('h2', {}, 'خصم على المتجر كله'),
          h('label', { class: 'check' }, f.storewide_discount_active, 'شغال'),
          h('div', { class: 'form-grid' }, field('النسبة %', f.storewide_discount_percent), field('على', f.storewide_discount_scope), field('الشارة على المنتج', f.storewide_discount_badge)),
          h('p', { class: 'muted' }, 'مش بيتطبق على صناديق الهدايا.')),
        h('section', { class: 'panel glass' }, h('h2', {}, 'عطر اليوم'),
          h('label', { class: 'check' }, f.spotlight_active, 'ظاهر'),
          h('div', { class: 'form-grid' }, field('العطر', f.spotlight_perfume_id), field('سعر خاص (ج.م)', f.spotlight_price, 'للحجم الأول بس، ولازم يكون أقل من سعره'),
            field('العنوان', f.spotlight_title), field('الشارة', f.spotlight_badge)),
          field('الوصف', f.spotlight_desc)),
        h('section', { class: 'panel glass' }, h('h2', {}, 'بانر العرض'),
          h('label', { class: 'check' }, f.promo_active, 'ظاهر'),
          h('div', { class: 'form-grid' }, field('العنوان', f.promo_title), field('التفاصيل', f.promo_details), field('يبدأ', f.promo_starts_at), field('ينتهي', f.promo_ends_at))),
        h('div', { class: 'sticky-save glass' }, error, save));
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const pct = num(f.storewide_discount_percent.value);
        if (f.storewide_discount_active.checked && !(pct >= 1 && pct <= 90)) { error.textContent = 'نسبة الخصم من 1 لـ 90.'; return; }
        const starts = f.promo_starts_at.value;
        const ends = f.promo_ends_at.value;
        if (starts && ends && new Date(starts) >= new Date(ends)) { error.textContent = 'نهاية البانر لازم تكون بعد بدايته.'; return; }
        error.textContent = '';
        save.disabled = true;
        const changes = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.type === 'checkbox' ? el.checked : el.value.trim()]));
        changes.storewide_discount_percent = pct ?? '';
        try {
          // Re-read right before writing: the row also holds the store layout and texts edited elsewhere.
          const latest = await loadAnnouncements();
          const rows = await api(`products?name=eq.${ANNOUNCEMENTS}`, { method: 'PATCH', body: { notes: JSON.stringify({ ...latest, ...changes }) }, prefer: 'return=representation' });
          if (!rows?.[0]) throw new Error('العروض ما اتحفظتش.');
          toast('العروض اتحفظت وظهرت في المتجر.');
          route();
        } catch (e) { error.textContent = e.message; save.disabled = false; }
      });
      page.append(h('div', { class: 'page-head' }, h('h1', {}, 'العروض'), h('a', { class: 'btn small', href: '#coupons' }, 'الكوبونات')), form);
    },
  });
})(typeof window === 'undefined' ? null : window);
