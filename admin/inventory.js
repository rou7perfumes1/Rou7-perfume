// Inventory: perfume stock (decant ml from source bottles + full-bottle pieces), packaging items and the rules
// that say which packaging each size uses, and the stock movements log. Bottles are added per product in its editor.
(function (root) {
  'use strict';
  const DEFAULT_LOW_ML = 50; // same default as rooh_admin_inventory_alerts

  function parseNotes(raw) {
    try { const v = JSON.parse(raw || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (_) { return {}; }
  }

  // One row per product that has decant bottles or tracked full pieces; lowest decant stock first.
  function perfumeStock(products, bottles) {
    const byProduct = new Map();
    for (const b of bottles) {
      if (b.status !== 'active') continue;
      const row = byProduct.get(b.product_id) || { ml: 0, bottles: [] };
      row.ml += Number(b.remaining_ml);
      row.bottles.push(b);
      byProduct.set(b.product_id, row);
    }
    return products.map(p => {
      const stock = byProduct.get(p.id);
      const pieces = parseNotes(p.notes).stock_quantity;
      const threshold = p.low_stock_ml ?? DEFAULT_LOW_ML;
      const next = stock?.bottles.filter(b => Number(b.remaining_ml) > 0)
        .sort((a, b) => String(a.purchased_at).localeCompare(String(b.purchased_at)) || String(a.created_at).localeCompare(String(b.created_at)))[0];
      return {
        id: p.id, name: p.name, threshold, low_stock_ml: p.low_stock_ml,
        ml: stock ? stock.ml : null,
        bottles: stock ? stock.bottles.length : 0,
        ml_cost: next ? Number(next.purchase_price) / Number(next.original_ml) : null,
        pieces: Number.isFinite(Number(pieces)) && pieces !== '' && pieces !== null ? Number(pieces) : null,
        low: stock ? stock.ml < threshold : false,
      };
    }).filter(r => r.ml !== null || r.pieces !== null)
      .sort((a, b) => (a.ml ?? Infinity) - (b.ml ?? Infinity) || a.name.localeCompare(b.name, 'ar'));
  }

  function validatePackaging(item) {
    if (!String(item.name || '').trim()) return 'اكتب اسم المستلزم.';
    const cost = Number(item.unit_cost);
    if (item.unit_cost === '' || !(cost >= 0)) return 'سعر القطعة لازم يكون صفر أو أكتر.';
    for (const key of ['stock_qty', 'low_stock_qty']) {
      const n = Number(item[key]);
      if (item[key] === '' || !Number.isInteger(n) || n < 0) return 'الكمية وحد التنبيه لازم يكونوا أرقام صحيحة.';
    }
    return '';
  }

  const helpers = { perfumeStock, validatePackaging };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, toast, money, dateTime, register, route } = root.RoohAdmin;
  const KINDS = [['vial', 'فيال'], ['atomizer', 'بخاخ'], ['sticker', 'ستيكر'], ['box', 'علبة'], ['bag', 'شنطة'], ['other', 'تاني']];
  const MOVE = { sale: 'بيع', restore: 'رجوع', purchase: 'شراء', adjust: 'تعديل' };
  const options = (pairs, selected) => pairs.map(([value, label]) => h('option', { value, selected: value === selected }, label));
  const table = (heads, rows) => h('table', { class: 'sizes-table' },
    h('thead', {}, h('tr', {}, heads.map(t => h('th', { scope: 'col' }, t)))), h('tbody', {}, rows));
  const cell = (label, ...kids) => h('td', { 'data-label': label }, ...kids);
  const run = async (button, work, message) => {
    button.disabled = true;
    try { await work(); toast(message); route(); } catch (e) { toast(e.message, 'error'); button.disabled = false; }
  };

  register({
    id: 'inventory', title: 'المخزون', icon: '▤',
    async render(page) {
      const [products, bottles, items, rules, moves] = await Promise.all([
        api('products?select=id,name,notes,low_stock_ml&order=name'),
        api('source_bottles?select=product_id,original_ml,remaining_ml,purchase_price,purchased_at,created_at,status&status=eq.active'),
        api('packaging_items?select=*&order=is_active.desc,name'),
        api('packaging_rules?select=id,variant_kind,size_ml,qty,packaging_item_id&order=variant_kind,size_ml.nullsfirst'),
        api('stock_movements?select=id,created_at,kind,order_number,qty_ml,qty_units,cost,note,products(name),packaging_items(name)&order=created_at.desc&limit=50'),
      ]);
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'المخزون')),
        perfumePanel(perfumeStock(products, bottles)),
        packagingPanel(items),
        rulesPanel(rules, items),
        movesPanel(moves),
      );
    },
  });

  function perfumePanel(rows) {
    return h('section', { class: 'panel glass' },
      h('h2', {}, 'العطور'),
      h('p', { class: 'muted' }, 'التقسيم بالمل من الإزايز الأصلية، والإزايز الكاملة بالقطعة. الإزايز الأصلية بتتضاف من صفحة المنتج. حد التنبيه بالمل: لو المتاح للتقسيم نزل تحته يظهر في التنبيهات.'),
      rows.length ? table(['العطر', 'متاح للتقسيم', 'تكلفة المل', 'إزايز كاملة', 'حد التنبيه (مل)', ''], rows.map(r => {
        const limit = h('input', { type: 'number', min: '0', step: '1', value: r.low_stock_ml ?? '', placeholder: String(DEFAULT_LOW_ML), 'aria-label': `حد التنبيه لـ ${r.name}` });
        const save = h('button', { class: 'btn small', type: 'button' }, 'حفظ');
        save.addEventListener('click', () => {
          const n = limit.value === '' ? null : Number(limit.value);
          if (n !== null && !(Number.isInteger(n) && n >= 0)) { toast('حد التنبيه لازم يكون رقم صحيح.', 'error'); return; }
          run(save, () => api(`products?id=eq.${r.id}`, { method: 'PATCH', body: { low_stock_ml: n } }), 'حد التنبيه اتحفظ.');
        });
        return h('tr', {},
          cell('العطر', h('a', { href: `#products/${encodeURIComponent(r.id)}` }, r.name)),
          cell('متاح للتقسيم', r.ml === null ? h('span', { class: 'muted' }, 'مش متتبع')
            : h('span', { class: `pill ${r.ml <= 0 ? 'off' : r.low ? 'warn' : ''}` }, `${r.ml.toLocaleString('ar-EG')} مل · ${r.bottles} إزازة`)),
          cell('تكلفة المل', r.ml_cost === null ? '—' : money(r.ml_cost)),
          cell('إزايز كاملة', r.pieces === null ? h('span', { class: 'muted' }, 'مش متتبع') : h('span', { class: `pill ${r.pieces <= 0 ? 'off' : ''}` }, `${r.pieces} قطعة`)),
          cell('حد التنبيه (مل)', r.ml === null ? '—' : limit),
          h('td', {}, r.ml === null ? null : save),
        );
      })) : h('p', { class: 'empty' }, 'مفيش عطر متتبع مخزونه لسه. افتح المنتج وضيف كمية تقسيم أو عدد إزايز كاملة.'),
    );
  }

  function packagingRow(item) {
    const f = {
      name: h('input', { value: item?.name ?? '', 'aria-label': 'اسم المستلزم', required: true }),
      kind: h('select', { 'aria-label': 'النوع' }, options(KINDS, item?.kind ?? 'vial')),
      unit_cost: h('input', { type: 'number', min: '0', step: '0.01', value: item?.unit_cost ?? '', 'aria-label': 'سعر القطعة' }),
      stock_qty: h('input', { type: 'number', step: '1', value: item?.stock_qty ?? 0, 'aria-label': 'الكمية في المخزن' }),
      low_stock_qty: h('input', { type: 'number', min: '0', step: '1', value: item?.low_stock_qty ?? 0, 'aria-label': 'حد التنبيه' }),
      is_active: h('input', { type: 'checkbox', checked: item ? item.is_active : true, 'aria-label': 'شغال' }),
    };
    const save = h('button', { class: `btn small${item ? '' : ' primary'}`, type: 'button' }, item ? 'حفظ' : 'إضافة');
    save.addEventListener('click', () => {
      const body = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.type === 'checkbox' ? el.checked : el.value.trim()]));
      const problem = validatePackaging(body);
      if (problem) { toast(problem, 'error'); return; }
      for (const k of ['unit_cost', 'stock_qty', 'low_stock_qty']) body[k] = Number(body[k]);
      run(save, () => item
        ? api(`packaging_items?id=eq.${item.id}`, { method: 'PATCH', body })
        : api('packaging_items', { method: 'POST', body }), item ? 'المستلزم اتحفظ.' : 'المستلزم اتضاف.');
    });
    const low = item && item.is_active && item.stock_qty <= item.low_stock_qty;
    return h('tr', {},
      cell('الاسم', f.name), cell('النوع', f.kind), cell('سعر القطعة', f.unit_cost),
      cell(low ? 'الكمية (قربت تخلص)' : 'الكمية', f.stock_qty), cell('حد التنبيه', f.low_stock_qty),
      cell('شغال', f.is_active), h('td', {}, save));
  }

  function packagingPanel(items) {
    return h('section', { class: 'panel glass' },
      h('h2', {}, 'مستلزمات التغليف'),
      h('p', { class: 'muted' }, 'لما تستلم كمية جديدة زوّد الرقم واحفظ. كل تغيير بيتسجل في سجل الحركة. المستلزم اللي مش شغال ما بيدخلش في حساب التكلفة.'),
      table(['الاسم', 'النوع', 'سعر القطعة', 'الكمية', 'حد التنبيه', 'شغال', ''], [...items.map(packagingRow), packagingRow(null)]),
    );
  }

  function rulesPanel(rules, items) {
    const name = id => items.find(i => i.id === id)?.name || '—';
    const kind = h('select', { 'aria-label': 'نوع الحجم' }, options([['decant', 'تقسيم'], ['full', 'إزازة كاملة']], 'decant'));
    const size = h('input', { type: 'number', min: '1', step: '0.5', placeholder: 'كل الأحجام', 'aria-label': 'الحجم بالمل' });
    const item = h('select', { 'aria-label': 'المستلزم' }, items.filter(i => i.is_active).map(i => h('option', { value: i.id }, i.name)));
    const qty = h('input', { type: 'number', min: '1', step: '1', value: 1, 'aria-label': 'العدد' });
    const add = h('button', { class: 'btn small primary', type: 'button' }, 'إضافة');
    add.addEventListener('click', () => {
      const n = Number(qty.value);
      if (!item.value) { toast('ضيف مستلزم الأول.', 'error'); return; }
      if (!(Number.isInteger(n) && n > 0)) { toast('العدد لازم يكون رقم صحيح أكبر من صفر.', 'error'); return; }
      if (size.value !== '' && !(Number(size.value) > 0)) { toast('الحجم لازم يكون أكبر من صفر.', 'error'); return; }
      run(add, () => api('packaging_rules', { method: 'POST', body: {
        variant_kind: kind.value, size_ml: size.value === '' ? null : Number(size.value), packaging_item_id: item.value, qty: n,
      } }), 'القاعدة اتضافت.');
    });
    return h('section', { class: 'panel glass' },
      h('h2', {}, 'قواعد التغليف'),
      h('p', { class: 'muted' }, 'كل حجم بيتباع بيسحب المستلزمات دي من المخزن، وتكلفتها بتدخل في حساب الربح. الحجم الفاضي = كل الأحجام من النوع ده.'),
      rules.length ? table(['النوع', 'الحجم', 'المستلزم', 'العدد', ''], rules.map(r => {
        const del = h('button', { class: 'btn small ghost danger', type: 'button' }, 'امسح');
        del.addEventListener('click', () => run(del, () => api(`packaging_rules?id=eq.${r.id}`, { method: 'DELETE' }), 'القاعدة اتمسحت.'));
        return h('tr', {},
          cell('النوع', r.variant_kind === 'decant' ? 'تقسيم' : 'إزازة كاملة'),
          cell('الحجم', r.size_ml === null ? 'كل الأحجام' : `${Number(r.size_ml)} مل`),
          cell('المستلزم', name(r.packaging_item_id)), cell('العدد', r.qty), h('td', {}, del));
      })) : h('p', { class: 'empty' }, 'مفيش قواعد. التغليف مش داخل في حساب التكلفة.'),
      h('div', { class: 'form-grid' },
        h('label', {}, 'النوع', kind), h('label', {}, 'الحجم بالمل', size), h('label', {}, 'المستلزم', item), h('label', {}, 'العدد', qty)),
      h('div', { class: 'size-actions' }, add),
    );
  }

  function movesPanel(moves) {
    return h('section', { class: 'panel glass' },
      h('h2', {}, 'سجل الحركة'),
      h('p', { class: 'muted' }, 'آخر 50 حركة: البيع والرجوع من الطلبات، والشراء والتعديل من اللوحة.'),
      moves.length ? table(['الوقت', 'الحركة', 'الصنف', 'الكمية', 'التكلفة', 'الطلب'], moves.map(m => {
        const amount = Number(m.qty_ml) ? `${Number(m.qty_ml) > 0 ? '+' : ''}${Number(m.qty_ml)} مل` : `${m.qty_units > 0 ? '+' : ''}${m.qty_units} قطعة`;
        return h('tr', {},
          cell('الوقت', dateTime(m.created_at)),
          cell('الحركة', h('span', { class: `pill ${m.kind === 'sale' ? '' : m.kind === 'restore' ? 'returned' : 'delivered'}` }, MOVE[m.kind] || m.kind)),
          cell('الصنف', m.products?.name || m.packaging_items?.name || '—'),
          cell('الكمية', amount), cell('التكلفة', money(m.cost)), cell('الطلب', m.order_number || '—'));
      })) : h('p', { class: 'empty' }, 'مفيش حركة لسه.'),
    );
  }
})(typeof window === 'undefined' ? null : window);
