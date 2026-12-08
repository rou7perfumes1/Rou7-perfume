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

  // One packaging price per type: full bottle (every size), and each decant size sold.
  // cost starts from what the old item+rule setup adds up to, so nothing jumps on first save.
  function packagingTypes(variants, rules, items) {
    const active = new Map(items.filter(i => i.is_active).map(i => [i.id, Number(i.unit_cost)]));
    const sizes = [...new Set([...variants, ...rules.map(r => ({ kind: r.variant_kind, size_ml: r.size_ml }))]
      .filter(v => v.kind === 'decant' && Number(v.size_ml) > 0).map(v => Number(v.size_ml)))].sort((a, b) => a - b);
    const cost = (kind, size) => Math.round(100 * rules
      .filter(r => r.variant_kind === kind && active.has(r.packaging_item_id) && (r.size_ml == null || Number(r.size_ml) === size))
      .reduce((sum, r) => sum + r.qty * active.get(r.packaging_item_id), 0)) / 100;
    return [
      { kind: 'full', size_ml: null, label: 'إزازة كاملة', name: 'تغليف إزازة كاملة', cost: cost('full', null) },
      ...sizes.map(n => ({ kind: 'decant', size_ml: n, label: `تقسيمة ${n} مل`, name: `تغليف تقسيمة ${n} مل`, cost: cost('decant', n) })),
    ];
  }

  const helpers = { perfumeStock, packagingTypes };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, toast, money, dateTime, register, route } = root.RoohAdmin;
  const MOVE = { sale: 'بيع', restore: 'رجوع', purchase: 'شراء', adjust: 'تعديل' };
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
      const [products, bottles, items, rules, variants, moves] = await Promise.all([
        api('products?select=id,name,notes,low_stock_ml&order=name'),
        api('source_bottles?select=product_id,original_ml,remaining_ml,purchase_price,purchased_at,created_at,status&status=eq.active'),
        api('packaging_items?select=*&order=is_active.desc,name'),
        api('packaging_rules?select=id,variant_kind,size_ml,qty,packaging_item_id&order=variant_kind,size_ml.nullsfirst'),
        api('product_variants?select=kind,size_ml&kind=eq.decant'),
        api('stock_movements?select=id,created_at,kind,order_number,qty_ml,qty_units,cost,note,products(name),packaging_items(name)&order=created_at.desc&limit=50'),
      ]);
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'المخزون')),
        perfumePanel(perfumeStock(products, bottles)),
        packagingPanel(packagingTypes(variants, rules, items)),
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

  function packagingPanel(types) {
    const rows = types.map(t => ({ ...t, input: h('input', { type: 'number', min: '0', max: '10000', step: '0.25', value: t.cost, 'aria-label': `سعر تغليف ${t.label}` }) }));
    const save = h('button', { class: 'btn primary', type: 'button' }, 'حفظ أسعار التغليف');
    save.addEventListener('click', () => {
      if (rows.some(r => r.input.value === '' || !(Number(r.input.value) >= 0 && Number(r.input.value) <= 10000))) {
        toast('سعر التغليف من 0 لـ 10000 جنيه.', 'error'); return;
      }
      run(save, async () => {
        // One item per type (no stock count), one rule each; old rules stop counting and old items go off.
        const saved = await api('packaging_items?on_conflict=name', { method: 'POST', prefer: 'resolution=merge-duplicates,return=representation',
          body: rows.map(r => ({ name: r.name, kind: 'other', unit_cost: Number(r.input.value), is_active: true, track_stock: false })) });
        const id = name => saved.find(i => i.name === name).id;
        await api('packaging_rules?on_conflict=variant_kind,size_ml,packaging_item_id', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
          body: rows.map(r => ({ variant_kind: r.kind, size_ml: r.size_ml, packaging_item_id: id(r.name), qty: 1 })) });
        const ids = rows.map(r => id(r.name)).join(',');
        await api(`packaging_rules?packaging_item_id=not.in.(${ids})`, { method: 'DELETE' });
        await api(`packaging_items?id=not.in.(${ids})&is_active=eq.true`, { method: 'PATCH', body: { is_active: false } });
      }, 'أسعار التغليف اتحفظت.');
    });
    return h('section', { class: 'panel glass' },
      h('h2', {}, 'سعر التغليف'),
      h('p', { class: 'muted' }, 'تكلفة التغليف لكل قطعة بتتباع، بالجنيه: علبة وفيال وستيكر وكل حاجة مع بعض. بتدخل في حساب الربح من أول طلب بعد الحفظ. حجم تقسيمة جديد بيظهر هنا لوحده.'),
      table(['النوع', 'سعر التغليف (جنيه)'], rows.map(r => h('tr', {}, cell('النوع', r.label), cell('سعر التغليف', r.input)))),
      h('div', { class: 'size-actions' }, save),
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
