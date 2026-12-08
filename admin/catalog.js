// Categories (the store's sections, one level of sub-sections) and brands.
// Brands live in the __system_brands__ JSON row: the store and product pages read that row, and the database
// mirrors it into public.brands (rou7_sync_brands), so this page writes the row and never the table.
(function (root) {
  'use strict';
  const BRANDS_ROW = '__system_brands__';

  const slugify = text => String(text || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  function uniqueId(base, taken) {
    const stem = slugify(base) || 'brand';
    let id = stem;
    for (let n = 2; taken.includes(id); n += 1) id = `${stem}-${n}`;
    return id;
  }

  const httpsOrEmpty = url => !url || /^https:\/\/[^\s"'<>]+$/i.test(url);

  function validateCategory(c, all) {
    if (!String(c.name_ar || '').trim()) return 'اكتب اسم التقسيم بالعربي.';
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.slug || '')) return 'الرابط لازم يكون حروف إنجليزي صغيرة وأرقام و-، زي men-oud.';
    if (all.some(o => o.slug === c.slug && o.id !== c.id)) return 'الرابط ده مستخدم في تقسيم تاني.';
    if (c.parent_id) {
      if (c.parent_id === c.id) return 'التقسيم ما ينفعش يبقى تحت نفسه.';
      if (all.find(o => o.id === c.parent_id)?.parent_id) return 'التقسيمات مستوى واحد بس: اختار تقسيم رئيسي.';
      if (c.id && all.some(o => o.parent_id === c.id)) return 'التقسيم ده تحته تقسيمات، فمينفعش يتحط تحت تقسيم تاني.';
    }
    if (!httpsOrEmpty(c.image_url)) return 'رابط الصورة لازم يبدأ بـ https://';
    return '';
  }

  function validateBrand(b) {
    if (!String(b.name_ar || '').trim() && !String(b.name_en || '').trim()) return 'اكتب اسم البراند.';
    if (!httpsOrEmpty(b.logo_url)) return 'رابط اللوجو لازم يبدأ بـ https://';
    return '';
  }

  // Add or replace one brand in the list; a new one gets an id from its English name, like the old admin.
  function putBrand(list, brand) {
    const clean = { name_ar: String(brand.name_ar || '').trim(), name_en: String(brand.name_en || '').trim(),
      logo_url: String(brand.logo_url || '').trim(), description: String(brand.description || '').trim() };
    if (brand.id) return list.map(b => (b.id === brand.id ? { ...b, ...clean } : b));
    const id = uniqueId(clean.name_en || clean.name_ar, list.map(b => b.id));
    return [...list, { id, ...clean, created_at: new Date().toISOString() }];
  }

  // Order in the list = order on the store (sort_order in the mirrored table).
  function moveItem(list, index, step) {
    const to = index + step;
    if (to < 0 || to >= list.length) return list;
    const next = [...list];
    [next[index], next[to]] = [next[to], next[index]];
    return next;
  }

  const helpers = { slugify, uniqueId, validateCategory, validateBrand, putBrand, moveItem };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, toast, imageUrl, uploadImage, register, go, route } = root.RoohAdmin;

  // A link field plus an upload button that fills it; the preview follows the field.
  function imageField(label, value, prefix) {
    const input = h('input', { type: 'url', value: value || '', placeholder: 'https://…', dir: 'ltr', 'aria-label': label });
    const preview = h('img', { class: 'logo-preview', alt: '' });
    const show = () => { const src = imageUrl(input.value); preview.hidden = !src; if (src) preview.src = src; };
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', class: 'visually-hidden', 'aria-label': `رفع ${label}` });
    const pick = h('button', { class: 'btn small', type: 'button', onclick: () => file.click() }, 'رفع صورة');
    file.addEventListener('change', async () => {
      if (!file.files[0]) return;
      pick.disabled = true;
      try { input.value = await uploadImage(file.files[0], prefix); show(); toast('الصورة اترفعت. احفظ عشان تتسجل.'); } catch (e) { toast(e.message, 'error'); }
      pick.disabled = false;
      file.value = '';
    });
    input.addEventListener('input', show);
    show();
    return { input, el: h('div', { class: 'stack image-field' }, h('label', {}, label, input), h('div', { class: 'size-actions' }, pick, file, preview)) };
  }

  const field = (label, el) => h('label', {}, label, el);

  // ── Categories ──────────────────────────────────────────────────────
  register({
    // Hidden from the menu (owner, 2026-12-08): the store has no category filter now. #categories still opens it.
    id: 'categories', title: 'التقسيمات', icon: '◫', hidden: true,
    async render(page, [id]) {
      const all = await api('categories?select=*,product_categories(count)&order=sort_order,name_ar');
      if (id) return categoryForm(page, all, id === 'new' ? null : all.find(c => c.id === id));
      const tops = all.filter(c => !c.parent_id || !all.some(p => p.id === c.parent_id));
      const row = c => h('a', { class: `product-row order-row glass${c.parent_id ? ' child-row' : ''}`, href: `#categories/${c.id}` },
        h('div', { class: 'names' }, h('strong', {}, c.name_ar), h('span', {}, `${c.name_en || ''} · /${c.slug}`)),
        h('div', { class: 'chips' },
          h('span', { class: 'pill' }, `${c.product_categories?.[0]?.count ?? 0} منتج`),
          c.is_active ? null : h('span', { class: 'pill off' }, 'مخفي')));
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'التقسيمات'), h('a', { class: 'btn primary small', href: '#categories/new' }, 'تقسيم جديد')),
        h('p', { class: 'muted' }, 'التقسيمات بتظهر في فلتر المتجر بنفس الترتيب. المنتجات بتتحط في التقسيمات من صفحة المنتج.'),
        all.length ? h('div', { class: 'product-list' }, tops.map(top => [row(top), ...all.filter(c => c.parent_id === top.id).map(row)]))
          : h('p', { class: 'empty' }, 'مفيش تقسيمات لسه.'),
      );
    },
  });

  function categoryForm(page, all, category) {
    if (category === undefined) throw new Error('التقسيم ده مش موجود.');
    const c = category || { name_ar: '', name_en: '', slug: '', parent_id: null, description_ar: '', description_en: '', image_url: '', sort_order: all.length + 1, is_active: true };
    const parents = all.filter(o => !o.parent_id && o.id !== c.id);
    const f = {
      name_ar: h('input', { value: c.name_ar, required: true }),
      name_en: h('input', { value: c.name_en || '', dir: 'ltr' }),
      slug: h('input', { value: c.slug, dir: 'ltr', placeholder: 'men-oud' }),
      parent_id: h('select', {}, h('option', { value: '' }, 'تقسيم رئيسي'), parents.map(p => h('option', { value: p.id, selected: p.id === c.parent_id }, `تحت: ${p.name_ar}`))),
      sort_order: h('input', { type: 'number', step: '1', value: c.sort_order ?? 0 }),
      description_ar: h('textarea', { rows: 2 }, c.description_ar || ''),
      description_en: h('textarea', { rows: 2, dir: 'ltr' }, c.description_en || ''),
      is_active: h('input', { type: 'checkbox', checked: c.is_active }),
    };
    // Until the slug is typed by hand it follows the English name.
    let slugTouched = Boolean(c.slug);
    f.slug.addEventListener('input', () => { slugTouched = true; });
    f.name_en.addEventListener('input', () => { if (!slugTouched) f.slug.value = slugify(f.name_en.value); });
    const image = imageField('صورة التقسيم', c.image_url, 'category');
    const error = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn primary', type: 'submit' }, category ? 'حفظ التعديلات' : 'إضافة التقسيم');
    const remove = category ? h('button', { class: 'btn ghost danger', type: 'button' }, 'امسح التقسيم') : null;
    remove?.addEventListener('click', async () => {
      const count = category.product_categories?.[0]?.count ?? 0;
      const kids = all.filter(o => o.parent_id === category.id).length;
      if (!root.confirm(`هتمسح "${category.name_ar}" نهائيًا. ${count} منتج هيتشالوا منه${kids ? `، و${kids} تقسيم تحته هيبقوا رئيسيين` : ''}. المنتجات نفسها مش هتتمسح. متأكد؟`)) return;
      remove.disabled = true;
      try { await api(`categories?id=eq.${category.id}`, { method: 'DELETE' }); toast('التقسيم اتمسح.'); go('#categories'); } catch (e) { toast(e.message, 'error'); remove.disabled = false; }
    });
    const form = h('form', { class: 'stack' },
      h('section', { class: 'panel glass' },
        h('div', { class: 'form-grid' },
          field('الاسم بالعربي', f.name_ar), field('الاسم بالإنجليزي', f.name_en),
          field('الرابط في المتجر', f.slug), field('المكان', f.parent_id), field('الترتيب', f.sort_order)),
        h('label', { class: 'check' }, f.is_active, 'ظاهر في المتجر'),
        h('div', { class: 'form-grid' }, field('وصف بالعربي', f.description_ar), field('وصف بالإنجليزي', f.description_en)),
        image.el),
      h('div', { class: 'sticky-save glass' }, error, remove, h('a', { class: 'btn ghost', href: '#categories' }, 'رجوع'), save));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const body = {
        name_ar: f.name_ar.value.trim(), name_en: f.name_en.value.trim() || null, slug: f.slug.value.trim(),
        parent_id: f.parent_id.value || null, sort_order: Math.trunc(Number(f.sort_order.value) || 0),
        description_ar: f.description_ar.value.trim() || null, description_en: f.description_en.value.trim() || null,
        image_url: image.input.value.trim() || null, is_active: f.is_active.checked,
      };
      error.textContent = validateCategory({ ...body, id: category?.id }, all);
      if (error.textContent) return;
      save.disabled = true;
      try {
        if (category) await api(`categories?id=eq.${category.id}`, { method: 'PATCH', body });
        else await api('categories', { method: 'POST', body });
        toast('التقسيم اتحفظ.');
        go('#categories');
      } catch (e) { error.textContent = e.message; save.disabled = false; }
    });
    page.append(h('div', { class: 'page-head' }, h('h1', {}, category ? category.name_ar : 'تقسيم جديد')), form);
  }

  // ── Brands ──────────────────────────────────────────────────────────
  async function loadBrands() {
    const [row] = await api(`products?select=id,notes&name=eq.${BRANDS_ROW}`);
    let list = [];
    try { list = row ? JSON.parse(row.notes || '[]') : []; } catch (_) { throw new Error('بيانات البراندات بايظة. افتحها من اللوحة القديمة.'); }
    if (!Array.isArray(list)) throw new Error('بيانات البراندات بايظة. افتحها من اللوحة القديمة.');
    return { list, exists: Boolean(row) };
  }

  // shortcut: re-reads the list right before writing, but two admins saving the same second still race; fine for one shop team.
  async function saveBrands(change) {
    const { list, exists } = await loadBrands();
    const next = change(list);
    const notes = JSON.stringify(next);
    const rows = exists
      ? await api(`products?name=eq.${BRANDS_ROW}`, { method: 'PATCH', body: { notes }, prefer: 'return=representation' })
      : await api('products', { method: 'POST', body: { name: BRANDS_ROW, notes, price: 0, category: 'unisex', in_stock: false }, prefer: 'return=representation' });
    if (!rows?.[0]) throw new Error('البراندات ما اتحفظتش.');
    return next;
  }

  register({
    id: 'brands', title: 'البراندات', icon: '◎',
    async render(page, [id]) {
      const [{ list }, products] = await Promise.all([loadBrands(), api('products?select=brand_id&brand_id=not.is.null')]);
      const count = bid => products.filter(p => p.brand_id === bid).length;
      if (id) return brandForm(page, id === 'new' ? null : list.find(b => b.id === id), count);
      const step = (index, delta) => async event => {
        event.preventDefault();
        const id0 = list[index].id;
        try { await saveBrands(fresh => moveItem(fresh, fresh.findIndex(b => b.id === id0), delta)); route(); } catch (e) { toast(e.message, 'error'); }
      };
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'البراندات'), h('a', { class: 'btn primary small', href: '#brands/new' }, 'براند جديد')),
        h('p', { class: 'muted' }, 'الترتيب هنا هو ترتيب البراندات في المتجر. المنتج بيتربط بالبراند من اسمه في صفحة المنتج.'),
        list.length ? h('div', { class: 'product-list' }, list.map((b, i) => h('div', { class: 'product-row glass brand-row' },
          imageUrl(b.logo_url) ? h('img', { src: imageUrl(b.logo_url), alt: '', loading: 'lazy' }) : h('span', { class: 'thumb-empty' }),
          h('a', { class: 'names', href: `#brands/${encodeURIComponent(b.id)}` }, h('strong', {}, b.name_ar || b.name_en), h('span', {}, `${b.name_en || ''} · ${count(b.id)} منتج`)),
          h('div', { class: 'size-actions' },
            h('button', { class: 'btn small ghost', type: 'button', disabled: i === 0, 'aria-label': `${b.name_ar || b.name_en} لفوق`, onclick: step(i, -1) }, '↑'),
            h('button', { class: 'btn small ghost', type: 'button', disabled: i === list.length - 1, 'aria-label': `${b.name_ar || b.name_en} لتحت`, onclick: step(i, 1) }, '↓')),
        ))) : root.RoohAdmin.emptyState('مفيش براندات لسه. ضيف البراند وبعدين اربط العطور بيه من صفحة المنتج.', '#brands/new', 'براند جديد'),
      );
    },
  });

  function brandForm(page, brand, count) {
    if (brand === undefined) throw new Error('البراند ده مش موجود.');
    const b = brand || { name_ar: '', name_en: '', logo_url: '', description: '' };
    const f = {
      name_ar: h('input', { value: b.name_ar || '' }),
      name_en: h('input', { value: b.name_en || '', dir: 'ltr' }),
      description: h('textarea', { rows: 2 }, b.description || ''),
    };
    const logo = imageField('اللوجو', b.logo_url, 'brand');
    const error = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn primary', type: 'submit' }, brand ? 'حفظ التعديلات' : 'إضافة البراند');
    const remove = brand ? h('button', { class: 'btn ghost danger', type: 'button' }, 'امسح البراند') : null;
    remove?.addEventListener('click', async () => {
      const n = count(brand.id);
      if (!root.confirm(`هتمسح "${brand.name_ar || brand.name_en}" من البراندات.${n ? ` ${n} منتج مكتوب عليه البراند ده هيفضلوا زي ما هم بس من غير لوجو وصفحة براند.` : ''} متأكد؟`)) return;
      remove.disabled = true;
      try { await saveBrands(list => list.filter(x => x.id !== brand.id)); toast('البراند اتمسح.'); go('#brands'); } catch (e) { toast(e.message, 'error'); remove.disabled = false; }
    });
    const form = h('form', { class: 'stack' },
      h('section', { class: 'panel glass' },
        h('div', { class: 'form-grid' }, field('الاسم بالعربي', f.name_ar), field('الاسم بالإنجليزي', f.name_en)),
        field('وصف قصير', f.description),
        logo.el,
        brand ? h('p', { class: 'muted' }, `الكود: ${brand.id} · ${count(brand.id)} منتج`) : null),
      h('div', { class: 'sticky-save glass' }, error, remove, h('a', { class: 'btn ghost', href: '#brands' }, 'رجوع'), save));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const next = { id: brand?.id, name_ar: f.name_ar.value, name_en: f.name_en.value, logo_url: logo.input.value, description: f.description.value };
      error.textContent = validateBrand({ ...next, logo_url: next.logo_url.trim() });
      if (error.textContent) return;
      save.disabled = true;
      try { await saveBrands(list => putBrand(list, next)); toast('البراند اتحفظ.'); go('#brands'); } catch (e) { error.textContent = e.message; save.disabled = false; }
    });
    page.append(h('div', { class: 'page-head' }, h('h1', {}, brand ? (brand.name_ar || brand.name_en) : 'براند جديد')), form);
  }
})(typeof window === 'undefined' ? null : window);
