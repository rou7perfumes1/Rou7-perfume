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

  const helpers = { describeActivity, changedFields };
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

  register({
    id: 'users', title: 'الفريق والسجل', icon: '⚑',
    async render(page, [arg, email]) {
      const [staff, log] = await Promise.all([
        rpc('rooh_admin_list_staff'),
        api('admin_activity?select=*&order=created_at.desc&limit=200'),
      ]);
      if (arg === 'new') return page.append(h('div', { class: 'page-head' }, h('h1', {}, 'الفريق')), roleForm());
      if (arg === 'edit') {
        const person = staff.find(s => s.email === email);
        if (!person) { go('#users'); return; }
        return page.append(h('div', { class: 'page-head' }, h('h1', {}, 'الفريق')), roleForm(person.email, person.roles));
      }
      const who = arg && arg !== 'all' ? arg : '';
      const shown = who ? log.filter(a => a.email === who) : log;
      const filter = h('select', { 'aria-label': 'سجل مين' }, h('option', { value: 'all' }, 'كل الفريق'),
        [...new Set(log.map(a => a.email).filter(Boolean))].map(e => h('option', { value: e, selected: e === who }, e)));
      filter.addEventListener('change', () => go(`#users/${filter.value}`));
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'الفريق'), h('a', { class: 'btn primary small', href: '#users/new' }, 'إضافة حد')),
        h('section', { class: 'panel glass' },
          h('div', { class: 'rows' }, staff.map(s => h('div', { class: 'row' },
            h('div', { class: 'grow' },
              h('strong', { dir: 'ltr' }, s.email), s.is_me ? h('span', { class: 'muted' }, ' (إنت)') : null,
              h('div', { class: 'muted small' }, s.roles.map(r => ROLES[r] || r).join('، '),
                ' · ', s.last_sign_in_at ? `آخر دخول ${dateTime(s.last_sign_in_at)}` : 'لسه مادخلش',
                s.has_totp ? '' : ' · لسه مافعّلش تطبيق المصادقة')),
            h('a', { class: 'btn ghost small', href: `#users/edit/${encodeURIComponent(s.email)}` }, 'تعديل'))))),
        h('div', { class: 'page-head' }, h('h2', {}, 'سجل النشاط'), filter),
        h('p', { class: 'muted small' }, 'آخر 200 تعديل اتعمل من اللوحة: مين، وإمتى، وعمل إيه. حركة المخزون اللي بتحصل لوحدها مع الطلبات في قسم المخزون.'),
        shown.length ? h('section', { class: 'panel glass' }, h('div', { class: 'rows' }, shown.map(a => h('div', { class: 'row' },
          h('div', { class: 'grow' },
            a.target === 'orders' && a.target_id ? h('a', { href: `#orders/${a.target_id}` }, describeActivity(a, s => ORDER_STATUS[s] || s)) : describeActivity(a, s => ORDER_STATUS[s] || s),
            h('div', { class: 'muted small' }, h('bdi', {}, a.email || '—'), ' · ', dateTime(a.created_at),
              a.details?.changed && a.details.from === undefined && changedFields(a.details.changed) ? ` · ${changedFields(a.details.changed)}` : ''))))))
          : h('p', { class: 'empty' }, 'لسه مفيش نشاط متسجل.'),
      );
    },
  });
})(typeof window === 'undefined' ? null : window);
