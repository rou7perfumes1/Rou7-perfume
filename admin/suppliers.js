// Suppliers: name, phone and a short note, and which perfumes each one supplies (products.supplier_id).
// A perfume's supplier is picked in the product editor; this page lists them and links back.
(function (root) {
  'use strict';
  if (!root?.RoohAdmin) return;
  const { h, api, toast, register, go, route } = root.RoohAdmin;
  const PHONE = /^[0-9+() -]{5,30}$/;
  const count = n => n.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'));

  function supplierForm(supplier, done) {
    const name = h('input', { value: supplier?.name || '', maxlength: '120', required: true });
    const phone = h('input', { value: supplier?.phone || '', type: 'tel', dir: 'ltr', maxlength: '30', placeholder: '01xxxxxxxxx' });
    const note = h('textarea', { rows: '2', maxlength: '500', placeholder: 'مثلًا: بيورّد التسترات، الدفع كاش' }, supplier?.note || '');
    const error = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn primary small', type: 'submit' }, supplier ? 'حفظ' : 'ضيف المورد');
    const form = h('form', { class: 'panel glass stack' },
      h('h2', {}, supplier ? 'بيانات المورد' : 'مورد جديد'),
      h('div', { class: 'form-grid' }, h('label', {}, 'الاسم', name), h('label', {}, 'التليفون', phone)),
      h('label', {}, 'ملاحظة', note),
      h('div', { class: 'row-actions' }, error, save));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const body = { name: name.value.trim(), phone: phone.value.trim() || null, note: note.value.trim() || null };
      if (!body.name) { error.textContent = 'اكتب اسم المورد.'; return; }
      if (body.phone && !PHONE.test(body.phone)) { error.textContent = 'التليفون أرقام بس (ممكن + ومسافات).'; return; }
      error.textContent = '';
      save.disabled = true;
      try {
        await (supplier
          ? api(`suppliers?id=eq.${encodeURIComponent(supplier.id)}`, { method: 'PATCH', body })
          : api('suppliers', { method: 'POST', body }));
        toast(supplier ? 'المورد اتحفظ.' : 'المورد اتضاف.');
        done();
      } catch (e) { error.textContent = e.message; save.disabled = false; }
    });
    return form;
  }

  register({
    id: 'suppliers', title: 'الموردين', icon: '⇆', hidden: true, navAs: 'products',
    async render(page, [id]) {
      const [suppliers, products] = await Promise.all([
        api('suppliers?select=*&order=name'),
        api('products?select=id,name,supplier_id&name=not.like.__system_*&order=name'),
      ]);
      const of = sid => products.filter(p => p.supplier_id === sid);

      if (id) {
        const s = suppliers.find(x => x.id === id);
        if (!s) { page.append(h('p', {}, 'المورد ده مش موجود. '), h('a', { href: '#suppliers' }, 'رجوع للموردين')); return; }
        const mine = of(s.id);
        const del = h('button', { type: 'button', class: 'btn small danger' }, 'امسح المورد');
        del.addEventListener('click', async () => {
          if (!confirm(`تمسح ${s.name}؟ العطور المربوطة بيه (${count(mine.length)}) هتفضل من غير مورد.`)) return;
          del.disabled = true;
          try { await api(`suppliers?id=eq.${encodeURIComponent(s.id)}`, { method: 'DELETE' }); toast('المورد اتمسح.'); go('#suppliers'); }
          catch (e) { toast(e.message, 'error'); del.disabled = false; }
        });
        page.append(
          h('div', { class: 'page-head' }, h('h1', {}, s.name), h('a', { class: 'btn small', href: '#suppliers' }, 'كل الموردين')),
          supplierForm(s, route),
          h('section', { class: 'panel glass stack' },
            h('h2', {}, `العطور اللي بيوردها · ${count(mine.length)}`),
            mine.length ? h('div', { class: 'supplier-perfumes' }, mine.map(p => h('a', { class: 'pill', href: `#products/${p.id}` }, p.name)))
              : h('p', { class: 'muted small' }, 'مفيش عطور مربوطة بيه. افتح العطر من المنتجات واختار المورد.')),
          h('div', { class: 'row-actions' }, del));
        return;
      }

      const loose = of(null).length;
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'الموردين')),
        supplierForm(null, route),
        suppliers.length
          ? h('section', { class: 'stack' }, suppliers.map(s => h('a', { class: 'product-row order-row glass', href: `#suppliers/${s.id}` },
            h('div', { class: 'names' }, h('strong', {}, s.name), h('span', { dir: 'ltr' }, s.phone || '—')),
            h('div', { class: 'chips' }, h('span', { class: 'pill' }, `${count(of(s.id).length)} عطر`)))))
          : h('p', { class: 'empty' }, 'مفيش موردين لسه. ضيف أول مورد من فوق.'),
        loose && suppliers.length ? h('p', { class: 'muted small' }, `${count(loose)} عطر لسه من غير مورد. اختار المورد من صفحة العطر.`) : null);
    },
  });
})(typeof window === 'undefined' ? null : window);
