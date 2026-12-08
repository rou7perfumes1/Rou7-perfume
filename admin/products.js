// Products and sizes. Prices live in products.notes.sizes (what the store and create_public_order read);
// the database trigger turns them into product_variants. Show/hide and weight live on the variant itself.
(function (root) {
  'use strict';
  const FULL = 'إزازة كاملة';
  const PRESET_ML = [5, 10, 30, 50];

  function parseNotes(raw) {
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch (_) { /* plain text notes */ }
    return { desc: String(raw) };
  }

  function num(value) {
    const text = String(value ?? '').trim();
    const n = Number(text);
    return text === '' || !Number.isFinite(n) ? null : n;
  }

  function validateSizes(sizes) {
    if (!sizes.length) return 'لازم يكون فيه حجم واحد على الأقل.';
    const seen = new Set();
    for (const s of sizes) {
      const label = String(s.size || '').trim();
      if (!label) return 'كل حجم لازم يكون له اسم.';
      if (seen.has(label)) return `الحجم "${label}" متكرر.`;
      seen.add(label);
      const price = num(s.price);
      if (!(price > 0)) return `سعر "${label}" لازم يكون أكبر من صفر.`;
      const sale = num(s.sale_price);
      if (sale !== null && !(sale > 0 && sale < price)) return `سعر الخصم في "${label}" لازم يكون أقل من السعر.`;
      const weight = num(s.weight_g);
      if (weight !== null && !(Number.isInteger(weight) && weight > 0)) return `وزن "${label}" لازم يكون رقم صحيح بالجرام.`;
    }
    return '';
  }

  // form.brand === undefined keeps notes.brand as it is (an old brand name that is not in the brands table).
  function buildProductPayload({ notes, implicitSizes, form, sizes }) {
    const next = { ...notes };
    if (form.brand !== undefined) next.brand = form.brand;
    next.concentration = form.concentration || '';
    next.main_accord = String(form.family || '').trim();
    let price;
    if (implicitSizes && sizes.length === 1 && String(sizes[0].size).trim() === FULL) {
      // A product that never had a size list keeps its single price on the product row.
      price = num(sizes[0].price);
      const sale = num(sizes[0].sale_price);
      if (sale) next.sale_price = sale; else delete next.sale_price;
      delete next.sizes;
    } else {
      next.sizes = sizes.map(({ hidden, weight_g, ...entry }) => ({
        ...entry, size: String(entry.size).trim(), price: num(entry.price), sale_price: num(entry.sale_price),
      }));
      price = next.sizes[0].price;
    }
    return {
      name: String(form.name || '').trim(),
      latin: String(form.latin || '').trim(),
      category: form.category,
      in_stock: Boolean(form.in_stock),
      price,
      notes: JSON.stringify(next),
    };
  }

  const helpers = { parseNotes, validateSizes, buildProductPayload, FULL };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, toast, money, imageUrl, register, go } = root.RoohAdmin;
  const CONCENTRATIONS = [['', 'غير محدد'], ['edc', 'EDC'], ['edt', 'EDT'], ['edp', 'EDP'], ['parfum', 'Parfum'], ['extrait', 'Extrait'], ['oil', 'زيت']];
  const GENDERS = [['men', 'رجالي'], ['women', 'حريمي'], ['unisex', 'للجنسين']];
  const SELECT = 'id,name,latin,price,category,image_url,in_stock,notes,brand_id,concentration,family,sort_order,created_at,'
    + 'product_variants(id,label,size_ml,kind,price,sale_price,sku,status,weight_g,meta_content_id,sort_order),product_categories(category_id)';

  const options = (pairs, selected) => pairs.map(([value, label]) => h('option', { value, selected: value === selected }, label));
  const liveVariants = p => (p.product_variants || []).filter(v => v.status !== 'archived').sort((a, b) => a.sort_order - b.sort_order);

  register({
    id: 'products', title: 'المنتجات والأحجام', icon: '◈',
    render(root, [id]) { return id ? renderEditor(root, id) : renderList(root); },
  });

  async function renderList(root) {
    const rows = await api(`products?select=${SELECT}&name=not.like.__system_*&order=sort_order.asc.nullslast,created_at.desc`);
    const search = h('input', { type: 'search', placeholder: 'دوّر بالاسم العربي أو الإنجليزي', 'aria-label': 'بحث في المنتجات' });
    const filter = h('select', { 'aria-label': 'فلتر المنتجات' }, options([['all', 'كل المنتجات'], ['hidden', 'فيها أحجام مخفية'], ['out', 'مش متاحة للبيع']], 'all'));
    const list = h('div', { class: 'product-list' });

    function draw() {
      const q = search.value.trim().toLowerCase();
      const shown = rows.filter(p => {
        if (q && !`${p.name} ${p.latin || ''}`.toLowerCase().includes(q)) return false;
        if (filter.value === 'hidden') return liveVariants(p).some(v => v.status === 'hidden');
        if (filter.value === 'out') return p.in_stock === false;
        return true;
      });
      list.replaceChildren(...(shown.length ? shown.map(productRow) : [h('p', { class: 'empty' }, 'مفيش منتجات بالبحث ده.')]));
    }
    search.addEventListener('input', draw);
    filter.addEventListener('change', draw);
    draw();

    root.append(
      h('div', { class: 'page-head' }, h('h1', {}, `المنتجات (${rows.length})`), h('a', { class: 'btn primary', href: '#products/new' }, 'منتج جديد')),
      h('div', { class: 'toolbar' }, search, filter),
      list,
    );
  }

  function productRow(p) {
    const variants = liveVariants(p);
    const active = variants.filter(v => v.status === 'active');
    const prices = active.map(v => Number(v.sale_price || v.price)).filter(n => n > 0);
    const src = imageUrl(p.image_url);
    return h('a', { class: 'product-row glass', href: `#products/${encodeURIComponent(p.id)}` },
      src ? h('img', { src, alt: '', loading: 'lazy' }) : h('span', { class: 'thumb-empty', 'aria-hidden': 'true' }),
      h('div', { class: 'names' },
        h('strong', {}, p.name), h('span', {}, p.latin || ''),
        h('div', { class: 'chips' }, variants.map(v => h('span', { class: `chip${v.status === 'hidden' ? ' hidden-size' : ''}`, title: v.status === 'hidden' ? 'مخفي' : null }, v.label))),
      ),
      h('div', { class: 'price' },
        prices.length ? h('span', { class: 'num' }, prices.length > 1 ? `من ${money(Math.min(...prices))}` : money(prices[0])) : null,
        p.in_stock === false ? h('span', { class: 'pill off' }, 'مش متاح') : null,
      ),
    );
  }

  async function renderEditor(root, id) {
    const isNew = id === 'new';
    const [brands, categories, rows] = await Promise.all([
      api('brands?select=id,name_ar,name_en&order=sort_order,name_en'),
      api('categories?select=id,parent_id,name_ar&order=sort_order,name_ar'),
      isNew ? Promise.resolve([]) : api(`products?select=${SELECT}&id=eq.${encodeURIComponent(id)}`),
    ]);
    const product = rows[0] || null;
    if (!isNew && !product) {
      root.append(h('div', { class: 'panel glass' }, h('p', {}, 'المنتج ده مش موجود.'), h('a', { href: '#products' }, 'رجوع للمنتجات')));
      return;
    }
    const notes = parseNotes(product?.notes);
    const implicitSizes = !isNew && !(Array.isArray(notes.sizes) && notes.sizes.length);
    const variantByLabel = new Map(liveVariants(product || {}).map(v => [v.label.trim(), v]));
    const sourceSizes = implicitSizes
      ? [{ size: FULL, price: product.price, sale_price: notes.sale_price ?? '' }]
      : (Array.isArray(notes.sizes) ? notes.sizes : []);
    const sizes = sourceSizes.map(entry => {
      const variant = variantByLabel.get(String(entry.size || '').trim());
      return { ...entry, sale_price: entry.sale_price ?? '', hidden: variant?.status === 'hidden', weight_g: variant?.weight_g ?? '' };
    });
    if (isNew) sizes.push({ size: FULL, price: '', sale_price: '', hidden: false, weight_g: '' });

    const brandSelect = h('select', { name: 'brand' },
      h('option', { value: '' }, 'بدون براند'),
      brands.map(b => h('option', { value: b.id, selected: b.id === product?.brand_id }, `${b.name_ar} · ${b.name_en}`)));
    const initialBrand = brandSelect.value;
    const gender = product?.category || 'unisex';
    const genderPairs = GENDERS.some(([v]) => v === gender) ? GENDERS : [...GENDERS, [gender, gender]];
    const field = (label, control) => h('label', {}, label, control);
    const nameInput = h('input', { name: 'name', required: true, value: product?.name || '' });
    const latinInput = h('input', { name: 'latin', dir: 'ltr', value: product?.latin || '' });
    const genderSelect = h('select', { name: 'category' }, options(genderPairs, gender));
    const concSelect = h('select', { name: 'concentration' }, options(CONCENTRATIONS, product?.concentration || ''));
    const familyInput = h('input', { name: 'family', value: notes.main_accord || '', placeholder: 'مثلًا: Woody' });
    const inStock = h('input', { type: 'checkbox', checked: product ? product.in_stock !== false : true });

    const selectedCats = new Set((product?.product_categories || []).map(c => c.category_id));
    const catBoxes = categories.map(c => {
      const box = h('input', { type: 'checkbox', value: c.id, checked: selectedCats.has(c.id) });
      return { box, el: h('label', { class: `check${c.parent_id ? ' child' : ''}` }, box, c.name_ar), parent: c.parent_id, id: c.id };
    });
    const orderedCats = [];
    const addTree = parent => catBoxes.filter(c => (c.parent || null) === parent).forEach(c => { orderedCats.push(c.el); addTree(c.id); });
    addTree(null);

    const tbody = h('tbody');
    const presetBar = h('div', { class: 'size-actions' });
    const error = h('p', { class: 'form-error', role: 'alert' });
    const saveBtn = h('button', { class: 'btn primary', type: 'submit' }, isNew ? 'إضافة المنتج' : 'حفظ التعديلات');

    function drawSizes() {
      tbody.replaceChildren(...sizes.map((s, i) => {
        const variant = variantByLabel.get(String(s.size).trim());
        const bind = key => event => { s[key] = event.target.type === 'checkbox' ? !event.target.checked : event.target.value; };
        return h('tr', {},
          h('td', { 'data-label': 'الحجم' }, h('input', { value: s.size, 'aria-label': 'اسم الحجم', oninput: bind('size'), onchange: drawPresets })),
          h('td', { 'data-label': 'السعر' }, h('input', { type: 'number', min: '1', step: '1', inputmode: 'decimal', value: s.price ?? '', 'aria-label': 'السعر', oninput: bind('price') })),
          h('td', { 'data-label': 'سعر الخصم' }, h('input', { type: 'number', min: '1', step: '1', inputmode: 'decimal', value: s.sale_price ?? '', placeholder: '—', 'aria-label': 'سعر الخصم', oninput: bind('sale_price') })),
          h('td', { 'data-label': 'الوزن (جم)' }, h('input', { type: 'number', min: '1', step: '1', value: s.weight_g ?? '', placeholder: '—', 'aria-label': 'الوزن بالجرام', oninput: bind('weight_g') })),
          h('td', { 'data-label': 'ظاهر' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !s.hidden, onchange: bind('hidden') }), 'ظاهر في المتجر')),
          h('td', { 'data-label': 'SKU' }, h('span', { class: 'sku' }, variant?.sku || 'جديد')),
          h('td', {}, h('button', {
            class: 'btn small ghost danger', type: 'button', 'aria-label': `حذف ${s.size}`,
            onclick: () => { sizes.splice(i, 1); drawSizes(); },
          }, 'حذف')),
        );
      }));
      drawPresets();
    }

    function drawPresets() {
      const labels = new Set(sizes.map(s => String(s.size).trim()));
      presetBar.replaceChildren(
        ...PRESET_ML.filter(ml => !labels.has(`${ml} مل`)).map(ml => h('button', {
          class: 'btn small', type: 'button', onclick: () => { sizes.push({ size: `${ml} مل`, price: '', sale_price: '', hidden: false, weight_g: '' }); drawSizes(); },
        }, `+ ${ml} مل`)),
        !labels.has(FULL) ? h('button', { class: 'btn small', type: 'button', onclick: () => { sizes.push({ size: FULL, price: '', sale_price: '', hidden: false, weight_g: '' }); drawSizes(); } }, `+ ${FULL}`) : null,
        h('button', { class: 'btn small', type: 'button', onclick: () => { sizes.push({ size: '', price: '', sale_price: '', hidden: false, weight_g: '' }); drawSizes(); } }, '+ حجم تاني'),
      );
    }
    drawSizes();

    const form = h('form', { class: 'stack', novalidate: true },
      h('div', { class: 'page-head' },
        h('h1', {}, isNew ? 'منتج جديد' : product.name),
        h('a', { href: '#products' }, 'رجوع للمنتجات')),
      h('section', { class: 'panel glass' },
        h('h2', {}, 'البيانات الأساسية'),
        h('div', { class: 'form-grid' },
          field('الاسم بالعربي', nameInput), field('الاسم بالإنجليزي', latinInput), field('البراند', brandSelect),
          field('لمين', genderSelect), field('التركيز', concSelect), field('العائلة العطرية', familyInput)),
        h('label', { class: 'check' }, inStock, 'متاح للبيع'),
      ),
      h('section', { class: 'panel glass' },
        h('h2', {}, 'الأحجام والأسعار'),
        h('p', { class: 'muted' }, 'الحجم المخفي مش بيظهر في المتجر ومحدش يقدر يطلبه، بس بيفضل محفوظ في الطلبات القديمة.'),
        h('table', { class: 'sizes-table' },
          h('thead', {}, h('tr', {}, ['الحجم', 'السعر', 'سعر الخصم', 'الوزن (جم)', 'ظاهر', 'SKU', ''].map(t => h('th', { scope: 'col' }, t)))),
          tbody),
        presetBar,
      ),
      categories.length ? h('section', { class: 'panel glass' }, h('h2', {}, 'التقسيمات'), h('div', { class: 'cat-list' }, orderedCats)) : null,
      h('div', { class: 'sticky-save glass' }, error, saveBtn),
    );

    form.addEventListener('submit', async event => {
      event.preventDefault();
      error.textContent = '';
      if (!nameInput.value.trim()) { error.textContent = 'اكتب اسم المنتج.'; nameInput.focus(); return; }
      const problem = validateSizes(sizes);
      if (problem) { error.textContent = problem; return; }
      const brand = brands.find(b => b.id === brandSelect.value);
      const body = buildProductPayload({
        notes, implicitSizes, sizes,
        form: {
          name: nameInput.value, latin: latinInput.value, category: genderSelect.value, in_stock: inStock.checked,
          concentration: concSelect.value, family: familyInput.value,
          brand: brandSelect.value === initialBrand ? undefined : (brand?.name_en || ''),
        },
      });
      saveBtn.disabled = true;
      try {
        const saved = isNew
          ? await api('products', { method: 'POST', body, prefer: 'return=representation' })
          : await api(`products?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body, prefer: 'return=representation' });
        const pid = saved[0].id;
        // The trigger has just created/updated the variants; now apply show/hide and weight per size.
        const fresh = await api(`product_variants?select=id,label,status,weight_g&product_id=eq.${pid}&status=neq.archived`);
        for (const s of sizes) {
          const variant = fresh.find(v => v.label.trim() === String(s.size).trim());
          const status = s.hidden ? 'hidden' : 'active';
          const weight = num(s.weight_g);
          if (variant && (variant.status !== status || (variant.weight_g ?? null) !== weight)) {
            await api(`product_variants?id=eq.${variant.id}`, { method: 'PATCH', body: { status, weight_g: weight } });
          }
        }
        const wanted = new Set(catBoxes.filter(c => c.box.checked).map(c => c.id));
        const removed = [...selectedCats].filter(c => !wanted.has(c));
        const added = [...wanted].filter(c => !selectedCats.has(c));
        if (removed.length) await api(`product_categories?product_id=eq.${pid}&category_id=in.(${removed.join(',')})`, { method: 'DELETE' });
        if (added.length) await api('product_categories', { method: 'POST', body: added.map(category_id => ({ product_id: pid, category_id })) });
        toast(isNew ? 'المنتج اتضاف.' : 'التعديلات اتحفظت.');
        if (isNew) go(`products/${pid}`); else window.RoohAdmin.route();
      } catch (e) {
        error.textContent = e.message;
      } finally {
        saveBtn.disabled = false;
      }
    });

    root.append(form);
  }
})(typeof window !== 'undefined' ? window : null);
