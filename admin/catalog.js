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

  // Drag and drop: take the brand at from and put it at to.
  function moveTo(list, from, to) {
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
    const next = [...list];
    next.splice(to, 0, next.splice(from, 1)[0]);
    return next;
  }

  // Money and pieces per brand from order items (gift boxes have no single brand and are left out).
  function brandSales(orders, brandOf) {
    const out = new Map();
    for (const o of orders) for (const item of o.items || []) {
      const brand = brandOf.get(String(item.id));
      if (!brand || item.is_custom_box) continue;
      const qty = Number(item.qty) || 0;
      const row = out.get(brand) || { revenue: 0, units: 0 };
      row.revenue += (Number(item.price) || 0) * qty;
      row.units += qty;
      out.set(brand, row);
    }
    return out;
  }

  // One row per brand for the sales view: most money first, then most perfumes.
  function brandBoard(list, products, sales) {
    return list.map(brand => {
      const mine = products.filter(p => p.brand_id === brand.id);
      return { brand, count: mine.length, available: mine.filter(p => p.in_stock !== false).length, ...(sales.get(brand.id) || { revenue: 0, units: 0 }) };
    }).sort((a, b) => b.revenue - a.revenue || b.count - a.count);
  }

  const brandGaps = b => [!b.logo_url && 'من غير لوجو', !String(b.description || '').trim() && 'الوصف ناقص'].filter(Boolean);

  // The product's notes with its brand set; the database trigger turns notes.brand into brand_id.
  function withBrand(notesRaw, brandId) {
    let notes = {};
    try { notes = JSON.parse(notesRaw || '{}'); } catch (_) { notes = {}; }
    if (!notes || typeof notes !== 'object' || Array.isArray(notes)) notes = {};
    return JSON.stringify({ ...notes, brand: brandId });
  }

  const helpers = { slugify, uniqueId, validateCategory, validateBrand, putBrand, moveItem, moveTo, brandSales, brandBoard, brandGaps, withBrand };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, toast, imageUrl, uploadImage, register, go, route, money } = root.RoohAdmin;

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

  const isPerfume = p => !String(p.name || '').startsWith('__');
  const brandName = b => b.name_ar || b.name_en || b.id;
  const brandLogo = (b, cls = 'brand-logo') => imageUrl(b.logo_url)
    ? h('img', { class: cls, src: imageUrl(b.logo_url), alt: '', loading: 'lazy' })
    : h('span', { class: `${cls} empty`, 'aria-hidden': 'true' }, (b.name_en || b.name_ar || '?').slice(0, 2).toUpperCase());

  // Wall of logos in store order; drag a tile onto another to move it there (the arrows do the same by keyboard).
  function brandWall(list, count) {
    let dragFrom = -1;
    const place = async (from, to) => {
      const id0 = list[from]?.id;
      if (!id0 || from === to) return;
      try {
        await saveBrands(fresh => { const i = fresh.findIndex(b => b.id === id0); return i < 0 ? fresh : moveTo(fresh, i, Math.min(to, fresh.length - 1)); });
        toast('الترتيب اتحفظ.');
        route();
      } catch (e) { toast(e.message, 'error'); }
    };
    return h('div', { class: 'brand-wall' }, list.map((b, i) => {
      const gaps = brandGaps(b);
      const tile = h('article', { class: 'brand-tile panel glass', draggable: 'true' },
        h('span', { class: 'brand-order', 'aria-label': `ترتيبه ${i + 1}` }, i + 1),
        brandLogo(b),
        h('a', { class: 'names', href: `#brands/${encodeURIComponent(b.id)}` }, h('strong', {}, brandName(b)), h('span', {}, `${count(b.id)} عطر`)),
        gaps.length ? h('div', { class: 'team-pills' }, gaps.map(g => h('span', { class: 'pill warn' }, g))) : null,
        h('div', { class: 'size-actions' },
          h('button', { class: 'btn small ghost', type: 'button', disabled: i === 0, 'aria-label': `${brandName(b)} قبل اللي قبله`, onclick: () => place(i, i - 1) }, '→'),
          h('button', { class: 'btn small ghost', type: 'button', disabled: i === list.length - 1, 'aria-label': `${brandName(b)} بعد اللي بعده`, onclick: () => place(i, i + 1) }, '←')));
      tile.addEventListener('dragstart', e => { dragFrom = i; tile.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
      tile.addEventListener('dragend', () => tile.classList.remove('dragging'));
      tile.addEventListener('dragover', e => { if (dragFrom >= 0) { e.preventDefault(); tile.classList.add('drop-here'); } });
      tile.addEventListener('dragleave', () => tile.classList.remove('drop-here'));
      tile.addEventListener('drop', e => { e.preventDefault(); tile.classList.remove('drop-here'); const from = dragFrom; dragFrom = -1; place(from, i); });
      return tile;
    }));
  }

  // Brands by money from the last 30 days of orders, with how many of their perfumes are on sale.
  function brandSalesView(board) {
    const top = Math.max(1, ...board.map(r => r.revenue));
    return h('section', { class: 'panel glass' }, h('div', { class: 'rows' }, board.map(r => {
      const fill = h('span');
      fill.style.inlineSize = `${r.revenue ? Math.max(2, Math.round((r.revenue / top) * 100)) : 0}%`;
      return h('a', { class: 'row brand-sale', href: `#brands/${encodeURIComponent(r.brand.id)}` },
        brandLogo(r.brand, 'brand-logo small'),
        h('strong', { class: 'brand-sale-name' }, brandName(r.brand)),
        h('span', { class: 'grow bar', 'aria-hidden': 'true' }, fill),
        h('span', { class: 'num' }, r.revenue ? `${money(r.revenue)} · ${r.units} قطعة` : 'مفيش بيع'),
        h('span', { class: 'muted small num' }, `${r.available} من ${r.count} متاح`));
    })));
  }

  // Perfumes with no brand: pick one and link it (writes notes.brand on a fresh copy of the row).
  function unlinkedView(page, list, products) {
    const loose = products.filter(p => !p.brand_id);
    page.append(h('div', { class: 'page-head' }, h('h1', {}, 'عطور من غير براند'), h('a', { class: 'btn ghost small', href: '#brands' }, 'رجوع')));
    if (!loose.length) { page.append(h('p', { class: 'empty' }, 'كل العطور مربوطة ببراند.')); return; }
    page.append(h('p', { class: 'muted' }, 'اختار البراند واضغط ربط. ده نفس حقل البراند في صفحة المنتج.'),
      h('section', { class: 'panel glass' }, h('div', { class: 'rows' }, loose.map(p => {
        const pick = h('select', { 'aria-label': `براند ${p.name}` }, h('option', { value: '' }, 'اختار براند'), list.map(b => h('option', { value: b.id }, brandName(b))));
        const link = h('button', { class: 'btn small', type: 'button' }, 'ربط');
        link.addEventListener('click', async () => {
          if (!pick.value) { toast('اختار البراند الأول.', 'error'); return; }
          link.disabled = true;
          try {
            const [fresh] = await api(`products?select=notes&id=eq.${encodeURIComponent(p.id)}`);
            await api(`products?id=eq.${encodeURIComponent(p.id)}`, { method: 'PATCH', body: { notes: withBrand(fresh?.notes, pick.value) } });
            toast(`${p.name} اتربط.`);
            route();
          } catch (e) { toast(e.message, 'error'); link.disabled = false; }
        });
        return h('div', { class: 'row' },
          imageUrl(p.image_url) ? h('img', { class: 'brand-logo small', src: imageUrl(p.image_url), alt: '', loading: 'lazy' }) : h('span', { class: 'brand-logo small empty' }),
          h('a', { class: 'grow', href: `#products/${p.id}` }, p.name), pick, link);
      }))));
  }

  // The brand's perfumes as small store cards, above its form.
  function brandShelf(brand, products) {
    const mine = products.filter(p => p.brand_id === brand.id);
    const gaps = brandGaps(brand);
    return h('section', { class: 'panel glass' },
      h('div', { class: 'team-who' }, brandLogo(brand),
        h('div', { class: 'grow' }, h('strong', {}, brandName(brand)), h('div', { class: 'muted small' }, `${mine.length} عطر · ${mine.filter(p => p.in_stock !== false).length} متاح`)),
        gaps.length ? h('div', { class: 'team-pills' }, gaps.map(g => h('span', { class: 'pill warn' }, g))) : null),
      mine.length ? h('div', { class: 'brand-shelf' }, mine.map(p => h('a', { class: 'brand-perfume', href: `#products/${p.id}` },
        imageUrl(p.image_url) ? h('img', { src: imageUrl(p.image_url), alt: '', loading: 'lazy' }) : h('span', { class: 'thumb-empty' }),
        h('strong', {}, p.name),
        p.in_stock === false ? h('span', { class: 'pill off' }, 'خلصان') : h('span', { class: 'muted small' }, money(p.price)))))
        : h('p', { class: 'muted small' }, 'مفيش عطور مربوطة بالبراند ده لسه.'));
  }

  register({
    id: 'brands', title: 'البراندات', icon: '◎',
    async render(page, [id]) {
      const since = new Date(Date.now() - 30 * 864e5).toISOString();
      const [{ list }, allProducts, orders] = await Promise.all([
        loadBrands(),
        api('products?select=id,name,image_url,price,in_stock,brand_id&order=sort_order.asc.nullslast,name'),
        api(`orders?select=items&created_at=gte.${since}&status=not.in.(cancelled,returned)&limit=1000`),
      ]);
      const products = allProducts.filter(isPerfume);
      const count = bid => products.filter(p => p.brand_id === bid).length;
      if (id === 'unlinked') return unlinkedView(page, list, products);
      if (id) {
        const brand = id === 'new' ? null : list.find(b => b.id === id);
        brandForm(page, brand, count);
        if (brand) page.querySelector('.page-head')?.after(brandShelf(brand, products));
        return;
      }
      const loose = products.filter(p => !p.brand_id).length;
      const board = brandBoard(list, products, brandSales(orders, new Map(products.map(p => [String(p.id), p.brand_id]))));
      const body = h('div', { class: 'stack' });
      let view = 'wall';
      const chip = (key, label) => h('button', { type: 'button', class: 'status-chip', 'aria-pressed': String(view === key), onclick: () => { view = key; draw(); } }, label);
      const draw = () => body.replaceChildren(
        h('div', { class: 'status-chips' }, chip('wall', 'الترتيب في المتجر'), chip('sales', 'البيع في 30 يوم')),
        view === 'wall'
          ? h('p', { class: 'muted' }, 'اسحب الكارت لمكانه، أو استخدم الأسهم. الترتيب هنا هو ترتيب البراندات في المتجر.')
          : h('p', { class: 'muted' }, 'فلوس كل براند من طلبات آخر 30 يوم (من غير الملغي والمرتجع وبوكسات الهدايا).'),
        view === 'wall' ? brandWall(list, count) : brandSalesView(board));
      page.append(...[
        h('div', { class: 'page-head' }, h('h1', {}, 'البراندات'), h('a', { class: 'btn primary small', href: '#brands/new' }, 'براند جديد')),
        loose ? h('a', { class: 'team-alert brand-loose', href: '#brands/unlinked' }, `${loose} عطر مش مربوط ببراند. اربطهم من هنا`) : null,
      ].filter(Boolean));
      if (!list.length) { page.append(root.RoohAdmin.emptyState('مفيش براندات لسه. ضيف البراند وبعدين اربط العطور بيه من صفحة المنتج.', '#brands/new', 'براند جديد')); return; }
      draw();
      page.append(body);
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
    const fillFromLink = data => {
      const filled = [];
      const name = String(data.brand || data.name || '').trim();
      const target = /[؀-ۿ]/.test(name) ? [f.name_ar, 'الاسم بالعربي'] : [f.name_en, 'الاسم بالإنجليزي'];
      if (name && !target[0].value.trim()) { target[0].value = name; filled.push(target[1]); }
      if (data.description && !f.description.value.trim()) { f.description.value = data.description.slice(0, 300); filled.push('الوصف'); }
      return filled;
    };
    const setLogo = url => { logo.input.value = url; logo.input.dispatchEvent(new Event('input')); };
    const linkBox = root.RoohAdmin.linkImport
      ? h('div', { class: 'stack' }, h('h3', {}, 'املا من لينك'),
        h('p', { class: 'muted small' }, 'لينك موقع البراند أو صفحته. بنملا الخانات الفاضية بس، واللوجو تختاره من الصور.'),
        root.RoohAdmin.linkImport.box({ onResult: fillFromLink, onPick: setLogo, hint: 'brand' }))
      : null;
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
        linkBox,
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
