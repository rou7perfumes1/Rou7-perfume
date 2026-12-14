// Products and sizes. Prices live in products.notes.sizes (what the store and create_public_order read);
// the database trigger turns them into product_variants. Show/hide and weight live on the variant itself.
(function (root) {
  'use strict';
  const FULL = 'إزازة كاملة';
  const BOX = 'البوكس كامل';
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

  // A box has exactly one "whole box" row and at least one piece; a piece with no price is not sold alone.
  function validateSizes(sizes, isBox = false) {
    if (!sizes.length) return 'لازم يكون فيه حجم واحد على الأقل.';
    if (isBox) {
      if (sizes.filter(s => sizeKind(s) === 'box').length !== 1) return 'البوكس لازم يكون فيه سطر واحد بس "البوكس كامل".';
      if (!sizes.some(s => sizeKind(s) === 'piece')) return 'ضيف قطعة واحدة على الأقل جوه البوكس.';
    }
    const seen = new Set();
    for (const s of sizes) {
      const label = String(s.size || '').trim();
      if (!label) return 'كل حجم لازم يكون له اسم.';
      if (seen.has(label)) return `الحجم "${label}" متكرر.`;
      seen.add(label);
      const price = num(s.price);
      if (isBox && sizeKind(s) === 'piece' && price === null) {
        if (num(s.sale_price) !== null) return `"${label}" مالهاش سعر، فمينفعش يبقى ليها سعر خصم.`;
        continue;
      }
      if (!(price > 0)) return `سعر "${label}" لازم يكون أكبر من صفر.`;
      const sale = num(s.sale_price);
      if (sale !== null && !(sale > 0 && sale < price)) return `سعر الخصم في "${label}" لازم يكون أقل من السعر.`;
      const weight = num(s.weight_g);
      if (weight !== null && !(Number.isInteger(weight) && weight > 0)) return `وزن "${label}" لازم يكون رقم صحيح بالجرام.`;
    }
    return '';
  }

  // Same rule as the database (rou7_sync_product_variants): 5/10/30/50 ml are decants unless the entry says otherwise.
  function sizeKind(entry) {
    if (['decant', 'full', 'box', 'piece'].includes(entry.kind)) return entry.kind;
    const digits = String(entry.size || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    const ml = Number((digits.match(/\d+(?:\.\d+)?/) || [])[0]);
    return PRESET_ML.includes(ml) ? 'decant' : 'full';
  }

  // form.brand === undefined keeps notes.brand as it is (an old brand name that is not in the brands table).
  function buildProductPayload({ notes, implicitSizes, form, sizes }) {
    const next = { ...notes };
    if (form.brand !== undefined) next.brand = form.brand;
    next.concentration = form.concentration || '';
    // Several scent families; the first one is the main family (filters and the product page read both keys).
    const families = (form.families || []).map(v => String(v).trim()).filter(Boolean);
    next.accords = families.join(', ');
    next.main_accord = families[0] || '';
    // A box: notes.product_type = 'box', and its "whole box" row first (the store's default size and products.price).
    if (form.product_type !== undefined) {
      if (form.product_type === 'box') next.product_type = 'box'; else delete next.product_type;
    }
    if (next.product_type === 'box') sizes = [...sizes].sort((a, b) => (sizeKind(b) === 'box') - (sizeKind(a) === 'box'));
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
    // Full-bottle cost per size, in the format the old admin and rou7_unit_cost read: { amount, sizes: { label: cost } }.
    if (form.costs) {
      const old = next.cost_price;
      const base = old && typeof old === 'object' ? { ...old } : (num(old) !== null ? { amount: num(old) } : {});
      const sizeCosts = { ...(base.sizes || {}) };
      for (const [label, value] of Object.entries(form.costs)) {
        if (num(value) === null) delete sizeCosts[label]; else sizeCosts[label] = num(value);
      }
      next.cost_price = { ...base, sizes: sizeCosts };
    }
    // Photos: the first is the main one (products.image_url), the whole list goes in notes.images.
    if (form.images !== undefined) { if (form.images.length) next.images = form.images; else delete next.images; }
    for (const key of ['desc', 'top_notes', 'middle_notes', 'base_notes']) {
      if (form[key] === undefined) continue;
      const value = String(form[key]).trim();
      if (value) next[key] = value; else delete next[key];
    }
    // Pre-order: days until the bottles arrive (1-90). Empty switches it off.
    if (form.preorder_days !== undefined) {
      const days = num(form.preorder_days);
      if (Number.isInteger(days) && days >= 1 && days <= 90) next.preorder_days = days; else delete next.preorder_days;
    }
    // Free shipping: the whole order ships free when it holds this perfume (api/bosta.mjs, app.js).
    if (form.free_shipping !== undefined) {
      if (form.free_shipping === true) next.free_shipping = true; else delete next.free_shipping;
    }
    if (form.stock_quantity !== undefined) {
      if (num(form.stock_quantity) === null) delete next.stock_quantity; else next.stock_quantity = num(form.stock_quantity);
    }
    return {
      name: String(form.name || '').trim(),
      latin: String(form.latin || '').trim(),
      category: form.category,
      in_stock: Boolean(form.in_stock),
      price,
      notes: JSON.stringify(next),
      ...(form.images !== undefined ? { image_url: form.images[0] || null } : {}),
    };
  }

  function noteFamilies(notes) {
    const list = [notes.main_accord, ...String(notes.accords || '').split(/[,،]/)].map(v => String(v || '').trim()).filter(Boolean);
    const seen = new Set();
    return list.filter(v => !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase()));
  }

  // What a product still lacks for the store: photo, English name, a priced size, a purchase cost, a scent family.
  // Cost counts when a full-bottle cost is saved or a decant bottle is registered (withBottles has its id).
  const CHECKS = { image: 'صورة', latin: 'اسم إنجليزي', sizes: 'سعر', cost: 'تكلفة', family: 'عائلة عطرية' };
  function completeness(p, withBottles) {
    const notes = parseNotes(p.notes);
    const cost = notes.cost_price;
    const costSaved = num(cost) > 0 || num(cost?.amount) > 0 || Object.values(cost?.sizes || {}).some(v => num(v) > 0);
    const ok = {
      image: Boolean(String(p.image_url || '').trim()),
      latin: Boolean(String(p.latin || '').trim()),
      sizes: (p.product_variants || []).some(v => v.status !== 'archived' && Number(v.price) > 0) || Number(p.price) > 0,
      cost: costSaved || Boolean(withBottles?.has(p.id)),
      family: noteFamilies(notes).length > 0,
    };
    const missing = Object.keys(CHECKS).filter(k => !ok[k]);
    return { done: Object.keys(CHECKS).length - missing.length, total: Object.keys(CHECKS).length, missing };
  }

  // A size's selling price split into perfume cost, packaging and profit, as shares of the price (a loss shows as profit 0, loss > 0).
  function marginParts(m) {
    const price = Number(m.price) || 0;
    if (!(price > 0)) return null;
    const cost = Math.max(0, Number(m.ml_cost) || 0), pack = Math.max(0, Number(m.packaging_cost) || 0);
    const profit = price - cost - pack;
    const base = Math.max(price, cost + pack);
    return { cost: cost / base, pack: pack / base, profit: Math.max(0, profit) / base, loss: profit < 0 };
  }

  function hasTrackedStock(product, withBottles) {
    if (withBottles?.has(product.id)) return true;
    const qty = parseNotes(product.notes).stock_quantity;
    return qty !== undefined && qty !== null && qty !== '' && Number.isFinite(Number(qty));
  }

  function sizeMlOf(entry) {
    const digits = String(entry?.size || entry?.label || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    const ml = Number((digits.match(/\d+(?:\.\d+)?/) || [])[0]);
    return Number.isFinite(ml) ? ml : 0;
  }

  function unitCostOf(rawNotes, sizeLabel) {
    const fn = root?.RoohAdmin?.unitCostFromNotes || (typeof require === 'function' ? require('./core.js').unitCostFromNotes : null);
    return fn ? fn(rawNotes, sizeLabel) : null;
  }

  // Matches legacy scalar cost_price onto the largest full-size bottle when a product has multiple sizes.
  function resolveCosts(sizes, storedCost) {
    const costs = {};
    const fullSizes = (sizes || []).filter(s => String(s?.size || '').trim() && sizeKind(s) === 'full');
    const scalar = storedCost && typeof storedCost === 'object' ? num(storedCost.amount) : num(storedCost);
    let primaryFull = fullSizes[0] ? String(fullSizes[0].size).trim() : '';
    let maxMl = -1;
    for (const s of fullSizes) {
      const m = sizeMlOf(s);
      if (m > maxMl) { maxMl = m; primaryFull = String(s.size).trim(); }
    }
    for (const s of sizes || []) {
      const label = String(s?.size || '').trim();
      if (!label) continue;
      const perSize = storedCost && typeof storedCost === 'object' ? storedCost.sizes?.[label] : undefined;
      costs[label] = perSize ?? ((label === primaryFull || sizes.length === 1) && scalar !== null ? scalar : '');
    }
    return costs;
  }

  function productCostSummary(product) {
    const live = (product?.product_variants || []).filter(v => v.status !== 'archived').sort((a, b) => a.sort_order - b.sort_order);
    const active = live.filter(v => v.status === 'active');
    const pool = active.length ? active : live;
    const fullPool = pool.filter(v => v.kind !== 'decant');
    const primary = (fullPool.length ? [...fullPool].sort((a, b) => (Number(b.size_ml) || sizeMlOf(b)) - (Number(a.size_ml) || sizeMlOf(a)))[0] : pool[0]) || null;
    const cost = unitCostOf(product?.notes, primary?.label);
    if (!(cost > 0)) return { cost: null, sell: null, profit: null, label: primary?.label || '' };
    const notes = parseNotes(product?.notes);
    const sell = primary
      ? (Number(primary.sale_price || primary.price) || 0)
      : (Number(notes.sale_price || product?.price) || 0);
    return {
      cost,
      sell: sell > 0 ? sell : null,
      profit: sell > 0 ? Math.round((sell - cost) * 100) / 100 : null,
      label: primary?.label || '',
    };
  }

  // Last 30 days per perfume, for the list cards: units sold from orders, and visitor sessions that
  // viewed it, added it to the cart, and ordered it (storefront activity).
  function productActivity(orders, events) {
    const out = new Map();
    const get = id => { let r = out.get(id); if (!r) out.set(id, r = { units: 0, lastOrder: null, views: new Set(), carts: new Set(), ordered: new Set() }); return r; };
    for (const o of orders || []) {
      if (o.status === 'cancelled' || o.status === 'returned') continue;
      let items = o.items;
      try { if (typeof items === 'string') items = JSON.parse(items); } catch (_) { items = []; }
      for (const i of Array.isArray(items) ? items : []) {
        const id = String(i.product_id || i.id || '');
        if (!id) continue;
        const r = get(id);
        // Units are full bottles: a decant draws ml from a source bottle, not a piece.
        if (sizeKind({ size: i.selectedSize || i.selected_size || i.size }) !== 'decant') r.units += Number(i.qty) || 1;
        if (!r.lastOrder || o.created_at > r.lastOrder) r.lastOrder = o.created_at;
      }
    }
    for (const e of events || []) {
      if (e.event_type === 'order_placed') {
        for (const it of Array.isArray(e.items) ? e.items : []) if (it?.id) get(String(it.id)).ordered.add(e.session_id);
      } else if (e.product_id) {
        const r = get(String(e.product_id));
        (e.event_type === 'add_to_cart' ? r.carts : r.views).add(e.session_id);
      }
    }
    return new Map([...out].map(([id, r]) => [id, { units: r.units, lastOrder: r.lastOrder, views: r.views.size, carts: r.carts.size, ordered: r.ordered.size }]));
  }

  // Full pieces left at the last 30 days' pace; null when the pace or the count is unknown.
  function daysLeft(pieces, unitsIn30) {
    if (!(pieces > 0) || !(unitsIn30 > 0)) return null;
    return Math.max(1, Math.round(pieces / (unitsIn30 / 30)));
  }

  const helpers = { productActivity, daysLeft, parseNotes, validateSizes, buildProductPayload, noteFamilies, sizeKind, FULL, completeness, marginParts, hasTrackedStock, resolveCosts, productCostSummary, CHECKS };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, rpc, toast, money, imageUrl, register, go } = root.RoohAdmin;
  const CONCENTRATIONS = [['', 'غير محدد'], ['edc', 'EDC'], ['edt', 'EDT'], ['edp', 'EDP'], ['parfum', 'Parfum'], ['extrait', 'Extrait'], ['oil', 'زيت']];
  const GENDERS = [['men', 'رجالي'], ['women', 'حريمي'], ['unisex', 'للجنسين']];
  const SELECT = 'id,name,latin,price,category,image_url,in_stock,notes,brand_id,supplier_id,concentration,family,sort_order,created_at,'
    + 'product_variants(id,label,size_ml,kind,price,sale_price,sku,status,weight_g,meta_content_id,sort_order,loose_qty),product_categories(category_id)';

  const options = (pairs, selected) => pairs.map(([value, label]) => h('option', { value, selected: value === selected }, label));
  const liveVariants = p => (p.product_variants || []).filter(v => v.status !== 'archived').sort((a, b) => a.sort_order - b.sort_order);

  register({
    id: 'products', title: 'المنتجات والأحجام', tabTitle: 'المنتجات', icon: '◈',
    // #products/new/<id> opens the editor filled from that product (the "تكرار" button).
    render(root, [id, from]) { return id ? renderEditor(root, id, from) : renderList(root); },
  });

  async function renderList(root) {
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    const [rows, bottles, orders, events] = await Promise.all([
      api(`products?select=${SELECT}&name=not.like.__system_*&order=sort_order.asc.nullslast,created_at.desc`),
      api('source_bottles?select=product_id,remaining_ml&status=eq.active').catch(() => []),
      all(`orders?select=status,created_at,items&created_at=gte.${encodeURIComponent(since)}&order=created_at.asc,id.asc`).catch(() => null),
      all(`traffic_events?select=event_type,session_id,product_id,items&event_type=in.(product_view,add_to_cart,order_placed)&timestamp=gte.${encodeURIComponent(since)}&order=timestamp.asc,id.asc`).catch(() => null),
    ]);
    const withBottles = new Set(bottles.map(b => b.product_id));
    // null: the last 30 days could not be loaded, and the cards say so instead of showing zeros.
    const activity = orders && events ? productActivity(orders, events) : null;
    const mlLeft = new Map();
    for (const b of bottles) mlLeft.set(b.product_id, (mlLeft.get(b.product_id) || 0) + Number(b.remaining_ml || 0));
    for (const p of rows) p.check = completeness(p, withBottles);
    const search = h('input', { type: 'search', placeholder: 'دوّر بالاسم العربي أو الإنجليزي', 'aria-label': 'بحث في المنتجات' });
    const isBoxRow = p => parseNotes(p.notes).product_type === 'box';
    const FILTERS = [['all', 'الكل', () => true],
      ['perfumes', 'عطور', p => !isBoxRow(p)],
      ['boxes', 'بوكسات', isBoxRow],
      ['untracked', 'مش متتبع في المخزون', p => !hasTrackedStock(p, withBottles)],
      ['image', 'من غير صورة', p => p.check.missing.includes('image')],
      ['cost', 'من غير تكلفة', p => p.check.missing.includes('cost')],
      ['family', 'من غير عائلة', p => p.check.missing.includes('family')],
      ['hidden', 'فيها أحجام مخفية', p => liveVariants(p).some(v => v.status === 'hidden')],
      ['out', 'مش متاحة للبيع', p => p.in_stock === false]];
    let picked = 'all';
    const filter = h('div', { class: 'status-chips', role: 'group', 'aria-label': 'فلتر المنتجات' });
    for (const [key, label, test] of FILTERS) {
      const n = rows.filter(test).length;
      if (!n && key !== 'all') continue;
      const b = h('button', { type: 'button', class: 'status-chip', 'aria-pressed': String(key === picked) }, label, h('b', {}, n));
      b.addEventListener('click', () => { picked = key; for (const x of filter.children) x.setAttribute('aria-pressed', String(x === b)); draw(); });
      filter.append(b);
    }
    const list = h('div', { class: 'product-grid' });

    function draw() {
      const q = search.value.trim().toLowerCase();
      const shown = rows.filter(p => {
        if (q && !`${p.name} ${p.latin || ''}`.toLowerCase().includes(q)) return false;
        return FILTERS.find(([key]) => key === picked)[2](p);
      });
      list.replaceChildren(...(shown.length ? shown.map(p => productRow(p, activity ? activity.get(String(p.id)) : false, mlLeft.get(p.id))) : [h('p', { class: 'empty' }, 'مفيش منتجات بالبحث ده.')]));
    }
    search.addEventListener('input', draw);
    draw();

    root.append(
      h('div', { class: 'page-head' }, h('h1', {}, `المنتجات (${rows.length})`), h('a', { class: 'btn primary', href: '#products/new' }, 'منتج جديد')),
      filter,
      h('div', { class: 'toolbar' }, search),
      list,
    );
  }

  // Five checks as one short bar; what is missing is spelled out next to it, not only in colour.
  function completeBar(c) {
    const bar = h('span', { class: `complete${c.done === c.total ? ' full' : ''}` },
      h('span', { class: 'complete-track', 'aria-hidden': 'true' }, h('i')),
      h('small', {}, c.done === c.total ? 'كامل' : `ناقص: ${c.missing.map(k => CHECKS[k]).join('، ')}`));
    bar.firstChild.firstChild.style.inlineSize = `${Math.round((c.done / c.total) * 100)}%`;
    return bar;
  }

  async function all(path) {
    const out = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await api(`${path}&limit=1000&offset=${offset}`);
      out.push(...page);
      if (page.length < 1000) return out;
    }
  }

  // Calendar days on this device, so 23:50 yesterday reads "امبارح" at 00:30.
  const ago = iso => {
    const day = t => { const x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime(); };
    const d = Math.round((day(Date.now()) - day(iso)) / 864e5);
    return d < 1 ? 'النهارده' : d === 1 ? 'امبارح' : `من ${d} يوم`;
  };

  // Sales, stock and visitors for one card, last 30 days.
  function statsBox(p, a, ml) {
    if (a === false) return h('div', { class: 'product-stats', 'aria-label': 'آخر 30 يوم' }, h('small', {}, 'مقدرناش نجيب أرقام آخر 30 يوم. حدّث الصفحة.'));
    a = a || { units: 0, lastOrder: null, views: 0, carts: 0, ordered: 0 };
    const pieces = hasTrackedStock(p) ? Number(parseNotes(p.notes).stock_quantity) : null;
    const days = daysLeft(pieces, a.units);
    const stockText = pieces !== null ? `${pieces} قطعة` : ml !== undefined ? `${Math.round(ml)} مل` : 'مش متتبع';
    const low = pieces !== null ? pieces <= 2 : false;
    const line = (label, value, cls = '') => h('div', { class: 'stat-line' }, h('span', {}, label), h('span', { class: `num ${cls}` }, value));
    const peak = Math.max(1, a.views);
    const step = (label, n) => {
      const fill = h('i');
      fill.style.inlineSize = `${n ? Math.max(4, Math.round((100 * n) / peak)) : 0}%`;
      return h('div', { class: 'stat-step' }, line(label, String(n)), h('span', { class: 'stat-bar', 'aria-hidden': 'true' }, fill));
    };
    return h('div', { class: 'product-stats', 'aria-label': 'آخر 30 يوم' },
      line('اتباع', `${a.units} قطعة`),
      line('المخزون', stockText, low ? 'warn' : ''),
      days !== null ? line('هيخلص في', `حوالي ${days} يوم`, days <= 7 ? 'warn' : '') : null,
      step('اتفرجوا', a.views), step('حطوه في السلة', a.carts), step('طلبوه', a.ordered),
      h('small', {}, a.lastOrder ? `آخر 30 يوم · آخر طلب ${ago(a.lastOrder)}` : 'آخر 30 يوم · مفيش طلبات'));
  }

  function productRow(p, activity, ml) {
    const variants = liveVariants(p);
    const active = variants.filter(v => v.status === 'active');
    const prices = active.map(v => Number(v.sale_price || v.price)).filter(n => n > 0);
    const costInfo = productCostSummary(p);
    const src = imageUrl(p.image_url);
    const edit = `#products/${encodeURIComponent(p.id)}`;
    const remove = h('button', { class: 'btn small ghost danger', type: 'button' }, 'امسح');
    remove.addEventListener('click', async () => {
      if (!root.confirm(`هتمسح "${p.name}" نهائيًا من المتجر، بأحجامه وتقييماته. الطلبات القديمة مش هتتأثر. متأكد؟`)) return;
      remove.disabled = true;
      try {
        await api(`products?id=eq.${encodeURIComponent(p.id)}`, { method: 'DELETE' });
        toast(`"${p.name}" اتمسح.`);
        window.RoohAdmin.route();
      } catch (e) {
        // source_bottles blocks the delete: its cost history must stay.
        toast(/source_bottles|foreign key/i.test(e.message) ? 'العطر ده ليه إزايز أصلية في المخزون، فمينفعش يتمسح. خلّيه "مش متاح" بدل المسح.' : e.message, 'error');
        remove.disabled = false;
      }
    });
    return h('article', { class: 'product-card glass' },
      h('div', { class: 'product-card-top' },
      h('a', { class: 'product-card-main', href: edit },
        src ? h('img', { src, alt: '', loading: 'lazy' }) : h('span', { class: 'thumb-empty', 'aria-hidden': 'true' }),
        h('span', { class: 'names' },
          ...(globalThis.RoohAdminLang === 'en' && p.latin ? [h('strong', {}, p.latin), h('span', { 'data-no-i18n': '' }, p.name)] : [h('strong', {}, p.name), h('span', {}, p.latin || '')]),
          h('span', { class: 'chips' }, variants.map(v => h('span', { class: `chip${v.status === 'hidden' ? ' hidden-size' : ''}`, title: v.status === 'hidden' ? 'مخفي' : null }, v.label))),
          h('span', { class: 'price' },
            prices.length ? h('span', { class: 'num' }, prices.length > 1 ? `من ${money(Math.min(...prices))}` : money(prices[0])) : null,
            costInfo.cost !== null ? h('span', { class: 'pill' }, `شراء ${money(costInfo.cost)}`) : null,
            costInfo.profit !== null ? h('span', { class: `pill ${costInfo.profit >= 0 ? 'delivered' : 'off'}` },
              costInfo.profit >= 0 ? `ربح ${money(costInfo.profit)}` : `خسارة ${money(-costInfo.profit)}`) : null,
            p.in_stock === false ? h('span', { class: 'pill off' }, 'مش متاح') : null,
            parseNotes(p.notes).product_type === 'box' ? h('span', { class: 'pill' }, 'بوكس') : null),
          p.check ? completeBar(p.check) : null)),
      statsBox(p, activity, ml)),
      h('div', { class: 'product-card-actions' },
        h('a', { class: 'btn small', href: edit }, 'تعديل'),
        h('a', { class: 'btn small ghost', href: `#products/new/${encodeURIComponent(p.id)}` }, 'تكرار'),
        remove),
    );
  }

  // Scent families from the shared list, grouped; several can be picked and one of them is the main family.
  function familyPicker(selected) {
    const groups = root.RoohConstants?.SCENT_FAMILIES || [];
    const known = new Set(groups.flatMap(g => g.accords.map(a => a.en.toLowerCase())));
    const others = selected.filter(v => !known.has(v.toLowerCase())).map(v => ({ en: v, ar: v }));
    const has = v => selected.some(x => x.toLowerCase() === v.toLowerCase());
    const mainSelect = h('select', { 'aria-label': 'العائلة الأساسية' });
    const labelOf = v => groups.flatMap(g => g.accords).find(a => a.en.toLowerCase() === v.toLowerCase())?.ar || v;
    function drawMain() {
      mainSelect.replaceChildren(...(selected.length
        ? selected.map((v, i) => h('option', { value: String(i), selected: i === 0 }, labelOf(v)))
        : [h('option', { value: '' }, 'اختار عائلة الأول')]));
      mainSelect.disabled = !selected.length;
    }
    mainSelect.addEventListener('change', () => {
      const [main] = selected.splice(Number(mainSelect.value), 1);
      selected.unshift(main);
      drawMain();
    });
    const toggle = accord => event => {
      const i = selected.findIndex(x => x.toLowerCase() === accord.en.toLowerCase());
      if (event.target.checked && i < 0) selected.push(accord.en);
      if (!event.target.checked && i >= 0) selected.splice(i, 1);
      drawMain();
    };
    const groupBox = (title, accords) => h('fieldset', { class: 'family-group' },
      h('legend', {}, title),
      h('div', { class: 'family-chips' }, accords.map(a => h('label', { class: 'family-chip', title: a.en },
        h('input', { type: 'checkbox', checked: has(a.en), onchange: toggle(a) }), h('span', {}, a.ar)))));
    drawMain();
    return h('div', { class: 'stack' },
      h('p', { class: 'muted' }, 'اختار كل العائلات اللي في العطر. الأساسية هي اللي بتظهر الأول في صفحة المنتج.'),
      h('label', { class: 'main-family' }, 'العائلة الأساسية', mainSelect),
      groups.map(g => groupBox(g.ar, g.accords)),
      others.length ? groupBox('تانية (موجودة قبل كده)', others) : null);
  }

  async function renderEditor(root, id, from) {
    const isNew = id === 'new';
    const copyOf = isNew && from ? from : null;
    const [brands, categories, rows, suppliers] = await Promise.all([
      api('brands?select=id,name_ar,name_en&order=sort_order,name_en'),
      api('categories?select=id,parent_id,name_ar&order=sort_order,name_ar'),
      isNew && !copyOf ? Promise.resolve([]) : api(`products?select=${SELECT}&id=eq.${encodeURIComponent(copyOf || id)}`),
      api('suppliers?select=id,name&order=name'),
    ]);
    const source = rows[0] || null;
    // A copy starts as an unsaved new product: same sizes, prices and families, no stock count.
    const product = copyOf && source
      ? { ...source, id: undefined, name: `${source.name} (نسخة)`, latin: source.latin ? `${source.latin} (Copy)` : '' }
      : source;
    if ((!isNew || copyOf) && !product) {
      root.append(h('div', { class: 'panel glass' }, h('p', {}, 'المنتج ده مش موجود.'), h('a', { href: '#products' }, 'رجوع للمنتجات')));
      return;
    }
    const notes = parseNotes(product?.notes);
    if (copyOf) delete notes.stock_quantity;
    const implicitSizes = (!isNew || copyOf) && !(Array.isArray(notes.sizes) && notes.sizes.length);
    const variantByLabel = new Map(liveVariants(product || {}).map(v => [v.label.trim(), v]));
    const sourceSizes = implicitSizes
      ? [{ size: FULL, price: product.price, sale_price: notes.sale_price ?? '' }]
      : (Array.isArray(notes.sizes) ? notes.sizes : []);
    const sizes = sourceSizes.map(entry => {
      const variant = variantByLabel.get(String(entry.size || '').trim());
      return { ...entry, kind: entry.kind || variant?.kind || undefined, sale_price: entry.sale_price ?? '', hidden: variant?.status === 'hidden', weight_g: variant?.weight_g ?? '' };
    });
    if (isNew && !copyOf) sizes.push({ size: FULL, price: '', sale_price: '', hidden: false, weight_g: '' });

    const brandSelect = h('select', { name: 'brand' },
      h('option', { value: '' }, 'بدون براند'),
      brands.map(b => h('option', { value: b.id, selected: b.id === product?.brand_id }, `${b.name_ar} · ${b.name_en}`)));
    const initialBrand = brandSelect.value;
    const supplierSelect = h('select', { name: 'supplier' },
      h('option', { value: '' }, 'من غير مورد'),
      suppliers.map(s => h('option', { value: s.id, selected: s.id === product?.supplier_id }, s.name)));
    const gender = product?.category || 'unisex';
    const genderPairs = GENDERS.some(([v]) => v === gender) ? GENDERS : [...GENDERS, [gender, gender]];
    const field = (label, control) => h('label', {}, label, control);
    const nameInput = h('input', { name: 'name', required: true, value: product?.name || '' });
    const latinInput = h('input', { name: 'latin', dir: 'ltr', value: product?.latin || '' });
    const genderSelect = h('select', { name: 'category' }, options(genderPairs, gender));
    const concSelect = h('select', { name: 'concentration' }, options(CONCENTRATIONS, product?.concentration || ''));
    const families = noteFamilies(notes);
    const familyPanel = familyPicker(families);
    const inStock = h('input', { type: 'checkbox', checked: product ? product.in_stock !== false : true });
    const freeShipping = h('input', { type: 'checkbox', checked: notes.free_shipping === true });

    // Photos, description and notes, with "fill from a link".
    const images = Array.isArray(notes.images) && notes.images.length ? notes.images.filter(Boolean).map(String) : [];
    if (product?.image_url && !images.includes(product.image_url)) images.unshift(product.image_url);
    const descInput = h('textarea', { rows: 4, dir: 'auto' }, notes.desc || '');
    const noteInputs = {
      top_notes: h('input', { dir: 'auto', value: notes.top_notes || '', placeholder: 'برغموت، فلفل وردي' }),
      middle_notes: h('input', { dir: 'auto', value: notes.middle_notes || '', placeholder: 'ورد، ياسمين' }),
      base_notes: h('input', { dir: 'auto', value: notes.base_notes || '', placeholder: 'مسك، عنبر' }),
    };
    const gallery = h('div', { class: 'gallery-edit' });
    function drawGallery() {
      gallery.replaceChildren(...images.map((src, i) => h('figure', { class: 'gallery-item' },
        h('img', { src: imageUrl(src), alt: '' }),
        h('figcaption', { class: 'size-actions' },
          i === 0 ? h('span', { class: 'pill' }, 'الرئيسية') : h('button', { class: 'btn small', type: 'button', onclick: () => { images.unshift(...images.splice(i, 1)); drawGallery(); drawPreview(); } }, 'خليها الرئيسية'),
          h('button', { class: 'btn small ghost danger', type: 'button', onclick: () => { images.splice(i, 1); drawGallery(); drawPreview(); } }, 'شيل'))))
        .concat(images.length ? [] : [h('p', { class: 'muted' }, 'مفيش صور لسه.')]));
    }
    const addImage = url => { if (url && !images.includes(url)) images.push(url); drawGallery(); drawPreview(); };
    const fileInput = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', class: 'visually-hidden', 'aria-label': 'رفع صورة' });
    const uploadBtn = h('button', { class: 'btn small', type: 'button', onclick: () => fileInput.click() }, 'رفع صورة من الجهاز');
    fileInput.addEventListener('change', async () => {
      if (!fileInput.files[0]) return;
      uploadBtn.disabled = true;
      try { addImage(await window.RoohAdmin.uploadImage(fileInput.files[0], 'product')); toast('الصورة اترفعت. احفظ عشان تتسجل.'); } catch (e) { toast(e.message, 'error'); }
      uploadBtn.disabled = false;
      fileInput.value = '';
    });
    const fillFromLink = data => {
      const filled = [];
      const setIfEmpty = (input, value, label) => { if (value && !input.value.trim()) { input.value = value; filled.push(label); } };
      const arabic = /[\u0600-\u06FF]/.test(data.name || '');
      setIfEmpty(arabic ? nameInput : latinInput, data.name, arabic ? 'الاسم بالعربي' : 'الاسم بالإنجليزي');
      if (data.brand && !brandSelect.value) {
        const want = data.brand.trim().toLowerCase();
        const match = brands.find(b => [b.name_en, b.name_ar].some(n => String(n || '').trim().toLowerCase() === want));
        if (match) { brandSelect.value = match.id; filled.push('البراند'); }
        else toast(`البراند "${data.brand}" مش موجود عندنا. ضيفه من صفحة البراندات.`);
      }
      setIfEmpty(descInput, data.description, 'الوصف');
      setIfEmpty(noteInputs.top_notes, data.notes?.top?.join('، '), 'النفحات العليا');
      setIfEmpty(noteInputs.middle_notes, data.notes?.middle?.join('، '), 'قلب العطر');
      setIfEmpty(noteInputs.base_notes, data.notes?.base?.join('، '), 'قاعدة العطر');
      drawPreview();
      return filled;
    };
    const mediaPanel = h('div', { class: 'stack' },
      h('h3', {}, 'املا من لينك'),
      h('p', { class: 'muted small' }, 'حط لينك صفحة العطر من موقع المورد أو Fragrantica، وإحنا هنملا الخانات الفاضية بس.'),
      window.RoohAdmin.linkImport ? window.RoohAdmin.linkImport.box({ onResult: fillFromLink, onPick: addImage, hint: 'product' }) : null,
      h('h3', {}, 'الصور'), gallery, h('div', { class: 'size-actions' }, uploadBtn, fileInput),
      field('الوصف', descInput),
      h('div', { class: 'form-grid' }, field('النفحات العليا', noteInputs.top_notes), field('قلب العطر', noteInputs.middle_notes), field('قاعدة العطر', noteInputs.base_notes)));

    const selectedCats = new Set((product?.product_categories || []).map(c => c.category_id));
    const savedCats = copyOf ? new Set() : selectedCats;
    const catBoxes = categories.map(c => {
      const box = h('input', { type: 'checkbox', value: c.id, checked: selectedCats.has(c.id) });
      return { box, el: h('label', { class: `check${c.parent_id ? ' child' : ''}` }, box, c.name_ar), parent: c.parent_id, id: c.id };
    });
    const orderedCats = [];
    const addTree = parent => catBoxes.filter(c => (c.parent || null) === parent).forEach(c => { orderedCats.push(c.el); addTree(c.id); });
    addTree(null);

    const tbody = h('tbody');
    const costs = resolveCosts(sizes, notes.cost_price);
    // Pre-orders sold beyond the stock leave it below zero: the field then shows how many bottles are owed.
    const stockInput = h('input', { type: 'number', ...(Number(notes.stock_quantity) < 0 ? {} : { min: '0' }), step: '1', value: notes.stock_quantity ?? '', placeholder: 'مش متتبع', 'aria-label': 'عدد الإزايز الكاملة في المخزن' });
    const preorderInput = h('input', { type: 'number', min: '1', max: '90', step: '1', value: notes.preorder_days ?? '', placeholder: 'مقفول' });
    const fullCostBox = h('div', { class: 'form-grid' });
    // A box: one sealed-box row plus its pieces. Pieces are sold alone only after a box is opened.
    const typeSelect = h('select', { 'aria-label': 'نوع المنتج' },
      h('option', { value: 'perfume', selected: notes.product_type !== 'box' }, 'عطر (إزازة واحدة بأحجامها)'),
      h('option', { value: 'box', selected: notes.product_type === 'box' }, 'بوكس فيه كذا عطر'));
    const isBox = () => typeSelect.value === 'box';
    typeSelect.addEventListener('change', () => {
      sizes.forEach((s, i) => {
        const k = sizeKind(s);
        if (isBox()) s.kind = k === 'box' || k === 'piece' ? k : (i === 0 ? 'box' : 'piece');
        else if (k === 'box') s.kind = 'full';
        else if (k === 'piece') delete s.kind;
        // The whole-box row reads "البوكس كامل" to the customer, not "إزازة كاملة" (the database keeps the row and its Meta id).
        const label = String(s.size).trim(), to = s.kind === 'box' && label === FULL ? BOX : s.kind === 'full' && label === BOX ? FULL : null;
        if (to && !sizes.some(o => String(o.size).trim() === to)) {
          s.size = to;
          if (label in costs) { costs[to] = costs[label]; delete costs[label]; }
        }
      });
      drawSizes();
    });
    const stockHead = h('h3');
    const hiddenHint = h('p', { class: 'muted' }, 'الحجم المخفي مش بيظهر في المتجر ومحدش يقدر يطلبه، بس بيفضل محفوظ في الطلبات القديمة.');
    const openBoxBtn = h('button', { class: 'btn small', type: 'button' }, 'فتح بوكس');
    openBoxBtn.addEventListener('click', async () => {
      if (!window.confirm('هتفتح بوكس واحد: البوكسات المقفولة تقل واحد، وكل قطعة جوه تزيد واحدة متفكّكة. متأكد؟')) return;
      openBoxBtn.disabled = true;
      try {
        const r = await rpc('rooh_admin_open_box', { p_product_id: id });
        toast(`اتفتح بوكس. فاضل ${r.stock} مقفول.`);
        window.RoohAdmin.route();
      } catch (e) {
        toast(/NO_SEALED_BOX/.test(e.message) ? 'مفيش بوكسات مقفولة في المخزن.'
          : /NO_PIECES|NOT_A_BOX/.test(e.message) ? 'احفظ البوكس بقطعه الأول، وبعدين افتحه.' : e.message, 'error');
        openBoxBtn.disabled = false;
      }
    });
    function drawCosts() {
      decantFold.hidden = isBox();
      hiddenHint.hidden = isBox();
      stockHead.textContent = isBox() ? 'البوكسات المقفولة' : 'الإزايز الكاملة';
      stockInput.setAttribute('aria-label', isBox() ? 'عدد البوكسات المقفولة' : 'عدد الإزايز الكاملة في المخزن');
      if (isBox()) {
        fullCostBox.replaceChildren(
          h('label', {}, 'عدد البوكسات المقفولة', stockInput),
          notes.product_type === 'box' && !isNew && !copyOf ? h('div', { class: 'stack' }, openBoxBtn,
            h('span', { class: 'muted small' }, 'افتح بوكس لما تحب تبيع اللي جواه بالقطعة.')) : '',
          h('p', { class: 'muted small' }, 'القطعة بتتباع لوحدها بس بعد ما تفتح بوكس، ولو ليها سعر. القطعة اللي من غير سعر بتظهر جوه البوكس بس.'),
        );
        return;
      }
      fullCostBox.replaceChildren(
        h('label', {}, 'عدد الإزايز الكاملة في المخزن', stockInput),
        h('label', {}, 'طلب مسبق: الإزازة توصل خلال كام يوم', preorderInput),
        h('p', { class: 'muted small' }, 'لو كتبت عدد أيام، العميل يقدر يطلب الحجم الكامل حتى لو المخزن خلص، والشحنة تستنى لحد ما تعملها انت من صفحة الطلب. سيبها فاضية عشان تقفل الطلب المسبق.'),
        Number(notes.stock_quantity) < 0 ? h('p', { class: 'pill warn' }, `عليك ${-Number(notes.stock_quantity)} إزازة لطلبات مسبقة`) : '',
      );
    }
    const decantBox = h('div', { class: 'stack' });
    const hasDecantSizes = sizes.some(s => sizeKind(s) === 'decant');
    const decantFold = h('details', { class: 'move-fold', ...(hasDecantSizes ? { open: true } : {}) },
      h('summary', {}, 'التقسيمات (ديكانت) · اختياري لو بتبيع بالمل'),
      decantBox);
    const marginBox = h('div');
    const presetBar = h('div', { class: 'size-actions' });
    const error = h('p', { class: 'form-error', role: 'alert' });
    const saveBtn = h('button', { class: 'btn primary', type: 'submit' }, isNew ? 'إضافة المنتج' : 'حفظ التعديلات');

    // Cost per size (perfume + packaging), from the database after the last save; set by drawInventory.
    let marginOf = new Map();
    let jumpToDecant = null;
    const costCell = s => {
      const label = String(s.size).trim();
      const full = sizeKind(s) !== 'decant';
      const m = marginOf.get(label);
      if (full) {
        const piece = sizeKind(s) === 'piece';
        return h('div', { class: 'cost-cell' }, h('input', {
          type: 'number', min: '0', step: '0.01', inputmode: 'decimal', value: costs[label] ?? '',
          placeholder: piece ? (m ? `تلقائي ${money(m.ml_cost)}` : 'نصيب من البوكس') : 'سعر الشراء',
          'aria-label': `سعر شراء ${label}`, 'data-cost-for': label,
          oninput: event => { costs[String(s.size).trim()] = event.target.value; },
        }), m && Number(m.packaging_cost) > 0 ? h('div', { class: 'muted small' }, `+ تغليف ${money(m.packaging_cost)}`) : '');
      }
      if (!variantByLabel.has(label) || !m) return h('span', { class: 'muted small' }, 'بعد الحفظ');
      if (!(Number(m.ml_cost) > 0)) {
        return h('button', { type: 'button', class: 'pill warn cost-jump', onclick: () => jumpToDecant?.() }, 'ضيف الكمية');
      }
      return h('div', { class: 'cost-cell' }, h('strong', {}, money(m.total_cost)),
        h('div', { class: 'muted small' }, `عطر ${money(m.ml_cost)}`),
        h('div', { class: 'muted small' }, `تغليف ${money(m.packaging_cost)}`));
    };
    function drawSizes() {
      tbody.replaceChildren(...sizes.map((s, i) => {
        const variant = variantByLabel.get(String(s.size).trim());
        const bind = key => event => { s[key] = event.target.type === 'checkbox' ? !event.target.checked : event.target.value; };
        return h('tr', {},
          h('td', { 'data-label': 'الحجم' }, h('div', { class: 'stack size-cell' },
            h('input', { value: s.size, 'aria-label': 'اسم الحجم', oninput: bind('size'), onchange: drawPresets }),
            sizeKind(s) === 'piece' ? h('input', { value: s.size_en ?? '', dir: 'ltr', placeholder: 'الاسم بالإنجليزي', 'aria-label': 'الاسم بالإنجليزي', oninput: bind('size_en') }) : '',
            h('select', { 'aria-label': `نوع ${s.size}`, onchange: event => { s.kind = event.target.value; drawSizes(); } },
              (isBox() ? [['box', 'البوكس كامل'], ['piece', 'قطعة جوه البوكس']] : [['full', 'إزازة كاملة'], ['decant', 'تقسيمة']])
                .map(([value, text]) => h('option', { value, selected: sizeKind(s) === value }, text))))),
          h('td', { 'data-label': 'السعر' }, h('input', { type: 'number', min: '1', step: '1', inputmode: 'decimal', value: s.price ?? '', 'aria-label': 'السعر', oninput: bind('price'),
            ...(sizeKind(s) === 'piece' ? { placeholder: 'مش لوحدها' } : {}) })),
          h('td', { 'data-label': 'سعر الخصم' }, h('input', { type: 'number', min: '1', step: '1', inputmode: 'decimal', value: s.sale_price ?? '', placeholder: '—', 'aria-label': 'سعر الخصم', oninput: bind('sale_price') })),
          h('td', { 'data-label': 'التكلفة' }, costCell(s)),
          h('td', { 'data-label': 'الوزن (جم)' }, h('input', { type: 'number', min: '1', step: '1', value: s.weight_g ?? '', placeholder: '—', 'aria-label': 'الوزن بالجرام', oninput: bind('weight_g') })),
          h('td', { 'data-label': 'ظاهر' }, isBox()
            // A box's rows show and hide themselves with the stock.
            ? h('span', { class: 'muted small' }, sizeKind(s) === 'piece' ? `متفكّك ${variant?.loose_qty ?? 0}` : 'حسب المخزن')
            : h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !s.hidden, onchange: bind('hidden') }), 'ظاهر في المتجر')),
          h('td', { 'data-label': 'SKU' }, h('span', { class: 'sku' }, variant?.sku || 'جديد')),
          h('td', {}, h('button', {
            class: 'btn small ghost danger', type: 'button', 'aria-label': `حذف ${s.size}`,
            onclick: () => { sizes.splice(i, 1); drawSizes(); },
          }, 'حذف')),
        );
      }));
      drawPresets();
      drawCosts();
    }

    function drawPresets() {
      const labels = new Set(sizes.map(s => String(s.size).trim()));
      if (isBox()) {
        presetBar.replaceChildren(
          sizes.some(s => sizeKind(s) === 'box') ? '' : h('button', { class: 'btn small', type: 'button', onclick: () => { sizes.unshift({ size: BOX, kind: 'box', price: '', sale_price: '', hidden: false, weight_g: '' }); drawSizes(); } }, `+ ${BOX}`),
          h('button', { class: 'btn small', type: 'button', onclick: () => { sizes.push({ size: '', kind: 'piece', price: '', sale_price: '', hidden: false, weight_g: '' }); drawSizes(); } }, '+ قطعة جوه البوكس'),
        );
        return;
      }
      presetBar.replaceChildren(
        ...PRESET_ML.filter(ml => !labels.has(`${ml} مل`)).map(ml => h('button', {
          class: 'btn small', type: 'button', onclick: () => { sizes.push({ size: `${ml} مل`, price: '', sale_price: '', hidden: false, weight_g: '' }); drawSizes(); },
        }, `+ ${ml} مل`)),
        !labels.has(FULL) ? h('button', { class: 'btn small', type: 'button', onclick: () => { sizes.push({ size: FULL, price: '', sale_price: '', hidden: false, weight_g: '' }); drawSizes(); } }, `+ ${FULL}`) : '',
        h('button', { class: 'btn small', type: 'button', onclick: () => { sizes.push({ size: '', price: '', sale_price: '', hidden: false, weight_g: '' }); drawSizes(); } }, '+ حجم تاني'),
      );
    }
    drawSizes();

    // The store card as a shopper sees it, redrawn on every keystroke. Only shown sizes count, like the store.
    const preview = h('aside', { class: 'store-preview panel glass', 'aria-label': 'معاينة الكارت في المتجر' });
    function drawPreview() {
      const previewSrc = imageUrl(images[0]);
      // A box shows as the whole box; its pieces are counted, not listed as sizes.
      const pieces = isBox() ? sizes.filter(s => sizeKind(s) === 'piece' && String(s.size).trim()).length : 0;
      const shown = sizes.filter(s => !s.hidden && String(s.size).trim() && !(isBox() && sizeKind(s) === 'piece'));
      const prices = shown.map(s => num(s.sale_price) || num(s.price)).filter(n => n > 0);
      const sale = shown.some(s => num(s.sale_price) > 0);
      preview.replaceChildren(
        h('span', { class: 'muted small' }, 'زي ما العميل هيشوفه'),
        h('div', { class: 'preview-card' },
          h('div', { class: 'preview-pic' }, previewSrc ? h('img', { src: previewSrc, alt: '' }) : h('span', { class: 'muted small' }, 'من غير صورة')),
          h('strong', nameInput.value.trim() && latinInput.value.trim() ? { 'data-no-i18n': '' } : {}, nameInput.value.trim() || 'اسم العطر'),
          latinInput.value.trim() ? h('span', { class: 'muted small', dir: 'ltr' }, latinInput.value.trim()) : null,
          h('span', { class: 'preview-price' }, prices.length ? (prices.length > 1 ? `من ${money(Math.min(...prices))}` : money(prices[0])) : '—',
            sale ? h('span', { class: 'pill warn' }, 'خصم') : null),
          h('span', { class: 'chips' }, isBox() ? h('span', { class: 'chip' }, `بوكس · ${pieces} قطع`) : shown.map(s => h('span', { class: 'chip' }, String(s.size).trim()))),
          inStock.checked ? null : h('span', { class: 'pill off' }, 'مش متاح')));
    }

    // Every part folds; a closed one says what is inside. Prices come first and start open,
    // and a new product also opens its basics.
    const sums = { prices: h('span', { class: 'fold-sum' }), basics: h('span', { class: 'fold-sum' }), media: h('span', { class: 'fold-sum' }), families: h('span', { class: 'fold-sum' }) };
    const fold = (key, title, open, ...kids) => h('details', { class: 'panel glass form-fold', open },
      h('summary', {}, h('h2', {}, title), sums[key]), h('div', { class: 'stack fold-body' }, kids));
    function drawSums() {
      // A box shows as the whole box; its pieces are counted, not listed as sizes.
      const pieces = isBox() ? sizes.filter(s => sizeKind(s) === 'piece' && String(s.size).trim()).length : 0;
      const shown = sizes.filter(s => !s.hidden && String(s.size).trim() && !(isBox() && sizeKind(s) === 'piece'));
      const low = Math.min(...shown.map(s => num(s.sale_price) || num(s.price)).filter(n => n > 0));
      const brand = brands.find(b => b.id === brandSelect.value);
      sums.basics.textContent = [brand?.name_en, genderSelect.selectedOptions[0]?.textContent, inStock.checked ? 'متاح' : 'مش متاح'].filter(Boolean).join(' · ');
      sums.media.textContent = [images.length === 1 ? 'صورة واحدة' : `${images.length} صور`, descInput.value.trim() ? 'فيه وصف' : null].filter(Boolean).join(' · ');
      const stock = num(stockInput.value);
      sums.prices.textContent = [isBox() ? `بوكس · ${pieces} قطع` : shown.length === 1 ? 'حجم واحد' : shown.length ? `${shown.length} أحجام` : 'مفيش أحجام', Number.isFinite(low) ? `من ${money(low)}` : null,
        stock === null ? 'المخزن مش متتبع' : isBox() ? `${stock} بوكس مقفول` : `${stock} إزايز في المخزن`].filter(Boolean).join(' · ');
      sums.families.textContent = families.length ? `${families.length} عائلات` : 'مفيش';
    }
    const openFold = el => { const d = el.closest('details'); if (d) d.open = true; };

    const form = h('form', { class: 'stack product-form', novalidate: true },
      h('div', { class: 'page-head' },
        h('h1', {}, copyOf ? `نسخة من ${source.name}` : isNew ? 'منتج جديد' : product.name),
        h('a', { href: '#products' }, 'رجوع للمنتجات')),
      preview,
      fold('prices', 'الأحجام والأسعار والمخزن', true,
        h('label', { class: 'product-type' }, 'نوع المنتج', typeSelect),
        hiddenHint,
        h('table', { class: 'sizes-table' },
          h('thead', {}, h('tr', {}, ['الحجم', 'السعر', 'سعر الخصم', 'التكلفة', 'الوزن (جم)', 'ظاهر', 'SKU', ''].map(t => h('th', { scope: 'col' }, t)))),
          tbody),
        presetBar,
        stockHead,
        fullCostBox,
        h('h3', {}, 'الربح لكل حجم'),
        marginBox,
        decantFold,
      ),
      fold('basics', 'البيانات الأساسية', isNew,
        h('div', { class: 'form-grid' },
          field('الاسم بالعربي', nameInput), field('الاسم بالإنجليزي', latinInput), field('البراند', brandSelect), field('المورد', supplierSelect),
          field('لمين', genderSelect), field('التركيز', concSelect)),
        h('label', { class: 'check' }, inStock, 'متاح للبيع'),
        h('label', { class: 'check' }, freeShipping, 'شحن مجاني (الطلب كله يتشحن ببلاش لو فيه العطر ده)'),
      ),
      fold('media', 'الصور والوصف', false, mediaPanel),
      fold('families', 'العائلات العطرية', false, familyPanel),
      h('div', { class: 'sticky-save glass' }, error, saveBtn),
    );

    form.addEventListener('submit', async event => {
      event.preventDefault();
      error.textContent = '';
      if (!nameInput.value.trim()) { error.textContent = 'اكتب اسم المنتج.'; openFold(nameInput); nameInput.focus(); return; }
      const problem = validateSizes(sizes, isBox());
      if (problem) { error.textContent = problem; openFold(tbody); return; }
      if (Object.values(costs).some(v => num(v) !== null && num(v) < 0)) { error.textContent = 'سعر الشراء ما ينفعش يكون بالسالب.'; openFold(fullCostBox); return; }
      const stock = num(stockInput.value);
      const days = num(preorderInput.value);
      if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= 90)) { error.textContent = 'أيام الطلب المسبق من 1 لـ 90.'; openFold(preorderInput); return; }
      if (stock !== null && !(Number.isInteger(stock) && (stock >= 0 || stockInput.value === String(notes.stock_quantity ?? '')))) { error.textContent = 'عدد الإزايز لازم يكون رقم صحيح.'; openFold(stockInput); return; }
      const brand = brands.find(b => b.id === brandSelect.value);
      saveBtn.disabled = true;
      // Orders change stock and in_stock while the form is open: start from the row as it is now and
      // send the stock fields only when the admin changed them, so a save never puts sold stock back.
      let current = { notes, in_stock: product ? product.in_stock !== false : true };
      if (!isNew) {
        try {
          const rows = await api(`products?select=notes,in_stock&id=eq.${encodeURIComponent(id)}`);
          if (rows[0]) current = { notes: parseNotes(rows[0].notes), in_stock: rows[0].in_stock !== false };
        } catch (e) { error.textContent = e.message; saveBtn.disabled = false; return; }
      }
      const stockChanged = stockInput.value !== String(notes.stock_quantity ?? '');
      const inStockChanged = inStock.checked !== (product ? product.in_stock !== false : true);
      const preorderOn = days !== null, preorderWasOn = notes.preorder_days != null;
      const body = buildProductPayload({
        notes: current.notes, implicitSizes, sizes,
        form: {
          name: nameInput.value, latin: latinInput.value, category: genderSelect.value,
          // Switching pre-order on makes the perfume orderable; switching it off with no bottles left hides it.
          in_stock: preorderOn !== preorderWasOn
            ? (preorderOn || (num(stockChanged ? stockInput.value : current.notes.stock_quantity) ?? 1) > 0)
            : (inStockChanged ? inStock.checked : current.in_stock),
          preorder_days: preorderInput.value,
          free_shipping: freeShipping.checked,
          concentration: concSelect.value, families, costs, product_type: typeSelect.value, stock_quantity: stockChanged ? stockInput.value : undefined,
          brand: brandSelect.value === initialBrand ? undefined : (brand?.name_en || ''),
          images: [...images], desc: descInput.value,
          top_notes: noteInputs.top_notes.value, middle_notes: noteInputs.middle_notes.value, base_notes: noteInputs.base_notes.value,
        },
      });
      body.supplier_id = supplierSelect.value || null;
      try {
        const saved = isNew
          ? await api('products', { method: 'POST', body, prefer: 'return=representation' })
          : await api(`products?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body, prefer: 'return=representation' });
        const pid = saved[0].id;
        // The trigger has just created/updated the variants; now apply show/hide and weight per size.
        const fresh = await api(`product_variants?select=id,label,status,weight_g&product_id=eq.${pid}&status=neq.archived`);
        for (const s of sizes) {
          const variant = fresh.find(v => v.label.trim() === String(s.size).trim());
          // A box's rows: the database sets show/hide from the stock, only the weight is saved here.
          const status = isBox() ? variant?.status : (s.hidden ? 'hidden' : 'active');
          const weight = num(s.weight_g);
          if (variant && (variant.status !== status || (variant.weight_g ?? null) !== weight)) {
            await api(`product_variants?id=eq.${variant.id}`, { method: 'PATCH', body: { status, weight_g: weight } });
          }
        }
        const wanted = new Set(catBoxes.filter(c => c.box.checked).map(c => c.id));
        const removed = [...savedCats].filter(c => !wanted.has(c));
        const added = [...wanted].filter(c => !savedCats.has(c));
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

    const redraw = () => { drawPreview(); drawSums(); };
    form.addEventListener('input', redraw);
    form.addEventListener('change', redraw);
    form.addEventListener('click', event => { if (event.target.closest('button[type="button"]')) setTimeout(redraw); });
    drawGallery();
    redraw();
    root.append(form);
    drawInventory(decantBox, marginBox, product, isNew, decantFold, (margins, jump) => {
      marginOf = new Map(margins.map(m => [String(m.label).trim(), m]));
      jumpToDecant = jump;
      drawSizes();
    });
  }

  // Decant stock: each source bottle = how many ml are available for decants and what that amount cost.
  async function drawInventory(decantBox, marginBox, product, isNew, decantFold, onMargins) {
    if (isNew) {
      decantBox.replaceChildren(h('p', { class: 'muted' }, 'احفظ المنتج الأول، وبعدها تقدر تضيف كميات التقسيم.'));
      marginBox.replaceChildren(h('p', { class: 'muted' }, 'الربح بيتحسب بعد الحفظ.'));
      return;
    }
    const pid = product.id;
    const [bottles, margins] = await Promise.all([
      api(`source_bottles?select=id,original_ml,remaining_ml,purchase_price,purchased_at,supplier,status&product_id=eq.${pid}&order=purchased_at,created_at`),
      rpc('rooh_admin_variant_margins', { p_product_id: pid }),
    ]);
    const active = bottles.filter(b => b.status === 'active');
    if (decantFold && active.length) decantFold.open = true;
    const remaining = active.reduce((sum, b) => sum + Number(b.remaining_ml), 0);
    const perMl = b => Number(b.purchase_price) / Number(b.original_ml);

    const mlInput = h('input', { type: 'number', min: '1', step: '0.5', required: true, 'aria-label': 'كام مل متاح للتقسيم' });
    const priceInput = h('input', { type: 'number', min: '0', step: '0.01', required: true, 'aria-label': 'سعر شراء الكمية دي' });
    const dateInput = h('input', { type: 'date', value: new Date().toISOString().slice(0, 10), 'aria-label': 'تاريخ الشراء' });
    const supplierInput = h('input', { 'aria-label': 'المورد', placeholder: 'اختياري' });
    const addError = h('p', { class: 'form-error', role: 'alert' });
    const addBtn = h('button', { class: 'btn primary small', type: 'button' }, 'إضافة الكمية');
    addBtn.addEventListener('click', async () => {
      const ml = num(mlInput.value);
      const price = num(priceInput.value);
      addError.textContent = '';
      if (!(ml > 0)) { addError.textContent = 'اكتب كام مل متاح للتقسيم.'; return; }
      if (price === null || price < 0) { addError.textContent = 'اكتب سعر شراء الكمية دي.'; return; }
      addBtn.disabled = true;
      try {
        await api('source_bottles', { method: 'POST', body: {
          product_id: pid, original_ml: ml, remaining_ml: ml, purchase_price: price,
          purchased_at: dateInput.value || undefined, supplier: supplierInput.value.trim() || null,
        } });
        toast('الكمية اتضافت للتقسيم.');
        drawInventory(decantBox, marginBox, product, false, decantFold, onMargins);
      } catch (e) { addError.textContent = e.message; addBtn.disabled = false; }
    });
    // Correcting the ml left (spill, recount) is logged by the database as an 'adjust' movement.
    const remainingInput = bottle => h('input', {
      type: 'number', min: '0', max: String(Number(bottle.original_ml)), step: '0.5', value: Number(bottle.remaining_ml),
      'aria-label': 'المل الباقي في الإزازة',
      onchange: async event => {
        const ml = num(event.target.value);
        if (ml === null || ml < 0 || ml > Number(bottle.original_ml)) { toast('الباقي لازم يكون بين صفر وحجم الإزازة.', 'error'); event.target.value = Number(bottle.remaining_ml); return; }
        try {
          await api(`source_bottles?id=eq.${bottle.id}`, { method: 'PATCH', body: { remaining_ml: ml } });
          toast('الباقي اتعدّل.');
          drawInventory(decantBox, marginBox, product, false, decantFold, onMargins);
        } catch (e) { toast(e.message, 'error'); }
      },
    });
    const archive = bottle => async () => {
      await api(`source_bottles?id=eq.${bottle.id}`, { method: 'PATCH', body: { status: 'archived' } });
      toast('الكمية اتشالت من التقسيم.');
      drawInventory(decantBox, marginBox, product, false, decantFold, onMargins);
    };

    decantBox.replaceChildren(
      h('p', { class: 'muted' }, 'كل كمية بتضيفها: كام مل متاح للتقسيم وبكام اشتريتها. تكلفة المل = السعر ÷ المل، والكمية الأقدم بتتصرف الأول.'),
      h('p', {}, bottles.length ? `المتاح للتقسيم دلوقتي: ${remaining.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} مل` : 'التقسيم مش متتبع لسه: أول كمية تضيفها بتفعّل حساب المل وقفل الأحجام لما تخلص.'),
      active.length ? h('table', { class: 'sizes-table' },
        h('thead', {}, h('tr', {}, ['التاريخ', 'المل المتاح', 'الباقي', 'سعر الشراء', 'تكلفة المل', ''].map(t => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, active.map(b => h('tr', {},
          h('td', { 'data-label': 'التاريخ' }, b.purchased_at),
          h('td', { 'data-label': 'المل المتاح' }, `${Number(b.original_ml)} مل`),
          h('td', { 'data-label': 'الباقي (مل)' }, remainingInput(b)),
          h('td', { 'data-label': 'سعر الشراء' }, money(b.purchase_price)),
          h('td', { 'data-label': 'تكلفة المل' }, money(perMl(b))),
          h('td', {}, h('button', { class: 'btn small ghost danger', type: 'button', onclick: archive(b) }, 'شيلها')),
        )))) : '',
      h('div', { class: 'form-grid' },
        h('label', {}, 'كام مل متاح للتقسيم', mlInput),
        h('label', {}, 'سعر شراء الكمية دي', priceInput),
        h('label', {}, 'تاريخ الشراء', dateInput),
        h('label', {}, 'المورد', supplierInput)),
      h('div', { class: 'size-actions' }, addBtn, addError),
    );

    onMargins?.(margins || [], () => {
      if (decantFold) decantFold.open = true;
      mlInput.scrollIntoView({ block: 'center', behavior: 'smooth' });
      mlInput.focus({ preventScroll: true });
    });
    // A size with no cost: the badge takes you to the box to fill in (bottle price, or a decant amount).
    const missingCost = m => {
      const full = m.kind !== 'decant';
      const b = h('button', { type: 'button', class: 'pill warn cost-jump' }, full ? 'ناقص سعر الشراء · اكتبه' : 'ناقص تكلفة التقسيم · ضيفها');
      b.addEventListener('click', () => {
        const target = full ? marginBox.closest('form')?.querySelector(`[data-cost-for="${CSS.escape(String(m.label).trim())}"]`) : mlInput;
        if (!full && decantFold) decantFold.open = true;
        if (!target) return;
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        target.focus({ preventScroll: true });
      });
      return b;
    };
    // One bar per size: perfume cost, packaging and profit as parts of the selling price, numbers spelled out under it.
    const marginRow = m => {
      // A piece with no price is only part of the box: no profit of its own to show.
      if (m.kind === 'piece' && !(Number(m.price) > 0)) {
        return h('div', { class: 'margin-row' },
          h('div', { class: 'margin-head' }, h('strong', {}, m.label), h('span', { class: 'muted small' }, 'مش بتتباع لوحدها')));
      }
      const costKnown = Number(m.ml_cost) > 0;
      const parts = costKnown ? marginParts(m) : null;
      const bar = h('div', { class: 'margin-bar', 'aria-hidden': 'true' });
      if (parts) {
        for (const [key, share] of [['cost', parts.cost], ['pack', parts.pack], ['profit', parts.profit]]) {
          if (!(share > 0)) continue;
          const seg = h('span', { class: key });
          seg.style.flexGrow = String(share);
          bar.append(seg);
        }
      }
      return h('div', { class: 'margin-row' },
        h('div', { class: 'margin-head' }, h('strong', {}, `${m.label} · ${money(m.price)}`),
          costKnown ? h('span', { class: parts?.loss ? 'loss' : 'gain' }, parts?.loss ? `خسارة ${money(-Number(m.margin))}` : `ربح ${money(m.margin)}${m.margin_percent !== null ? ` · ${Number(m.margin_percent)}%` : ''}`)
            : missingCost(m)),
        parts ? bar : null,
        costKnown ? h('div', { class: 'muted small' }, `العطر ${money(m.ml_cost)} · التغليف ${money(m.packaging_cost)}`) : null);
    };
    marginBox.replaceChildren(margins.length
      ? h('div', { class: 'margins' }, h('div', { class: 'margin-key muted small' },
        h('span', { class: 'cost' }, 'تكلفة العطر'), h('span', { class: 'pack' }, 'التغليف'), h('span', { class: 'profit' }, 'الربح')), margins.map(marginRow))
      : h('p', { class: 'empty' }, 'مفيش أحجام.'));
    marginBox.prepend(h('p', { class: 'muted' }, 'محسوب من آخر حفظ: سعر البيع بعد الخصم ناقص تكلفة العطر والتغليف.'));
  }
})(typeof window !== 'undefined' ? window : null);
