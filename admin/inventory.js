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

  const MOVE_DAYS = 30;
  const dayKey = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  // Last 30 days, local midnight to now: totals by direction, and the cost of stock sold per day.
  function moveStats(moves, now = new Date()) {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - MOVE_DAYS + 1);
    const days = Array.from({ length: MOVE_DAYS }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      return { key: dayKey(d), label: `${d.getDate()}/${d.getMonth() + 1}`, cost: 0 };
    });
    const byDay = new Map(days.map(d => [d.key, d]));
    const zero = () => ({ ml: 0, units: 0, cost: 0 });
    const out = zero(), added = zero(), restored = zero();
    const round = n => Math.round(n * 100) / 100;
    for (const m of moves) {
      const at = new Date(m.created_at);
      if (at < start) continue;
      const total = m.kind === 'sale' ? out : m.kind === 'restore' ? restored : m.kind === 'purchase' ? added : null;
      if (!total) continue;
      total.ml = round(total.ml + Math.abs(Number(m.qty_ml) || 0));
      total.units += Math.abs(Number(m.qty_units) || 0);
      total.cost = round(total.cost + Number(m.cost || 0));
      const day = m.kind === 'sale' && byDay.get(dayKey(at));
      if (day) day.cost = round(day.cost + Number(m.cost || 0));
    }
    return { days, out, added, restored };
  }

  // Sale and restore lines of one order become one row; purchases and adjustments stay one row each.
  function groupMoves(moves) {
    const rows = [], byOrder = new Map();
    for (const m of moves) {
      const key = m.order_number && (m.kind === 'sale' || m.kind === 'restore') ? `${m.kind}:${m.order_number}` : null;
      let row = key && byOrder.get(key);
      if (!row) {
        row = { kind: m.kind, title: key ? m.order_number : (m.products?.name || m.packaging_items?.name || '—'),
          order_id: m.order_id || null, note: m.note || '', at: m.created_at, ml: 0, units: 0, cost: 0, count: 0, lines: [] };
        rows.push(row);
        if (key) byOrder.set(key, row);
      }
      row.ml = Math.round((row.ml + Math.abs(Number(m.qty_ml) || 0)) * 100) / 100;
      row.units += Math.abs(Number(m.qty_units) || 0);
      row.cost = Math.round((row.cost + Number(m.cost || 0)) * 100) / 100;
      row.count += 1;
      row.lines.push({ name: m.products?.name || m.packaging_items?.name || '—', ml: Math.abs(Number(m.qty_ml) || 0),
        units: Math.abs(Number(m.qty_units) || 0), cost: Number(m.cost || 0) });
    }
    return rows;
  }

  const helpers = { perfumeStock, packagingTypes, moveStats, groupMoves };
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
        // shortcut: 2000 rows covers 30 days for a small shop; page it if the chart ever looks cut off.
        api(`stock_movements?select=created_at,kind,order_id,order_number,qty_ml,qty_units,cost,note,products(name),packaging_items(name)&created_at=gte.${since().toISOString()}&order=created_at.desc&limit=2000`),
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

  const since = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - MOVE_DAYS + 1);
  const svg = (tag, attrs = {}, ...kids) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...kids);
    return el;
  };
  const amount = r => [r.ml ? `${r.ml.toLocaleString('ar-EG')} مل` : '', r.units ? `${r.units.toLocaleString('ar-EG')} قطعة` : ''].filter(Boolean).join('، ');

  function costChart(days) {
    const W = 600, H = 170, base = H - 22, top = 10, slot = W / days.length;
    const max = Math.max(1, ...days.map(d => d.cost));
    const el = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', direction: 'ltr',
      'aria-label': `تكلفة اللي خرج كل يوم، أعلى يوم ${money(max)}` },
      svg('line', { class: 'grid', x1: 0, x2: W, y1: base, y2: base }));
    days.forEach((d, i) => {
      const x = i * slot, bh = (d.cost / max) * (base - top);
      // The hover target is the whole day column, so short bars are easy to point at.
      el.append(svg('g', { class: 'day' },
        svg('rect', { class: 'hit', x, y: top, width: slot, height: base - top }),
        svg('rect', { class: 'bar', x: x + slot * 0.18, y: base - bh, width: slot * 0.64, height: bh, rx: Math.min(4, slot * 0.2) }),
        svg('title', {}, `${d.label}: ${money(d.cost)}`)));
      if (i % 5 === 4 || i === days.length - 1) el.append(svg('text', { class: 'axis', x: x + slot / 2, y: H - 6, 'text-anchor': 'middle' }, d.label));
    });
    return el;
  }

  function movesPanel(moves) {
    const stats = moveStats(moves);
    const rows = groupMoves(moves).slice(0, 20);
    const tile = (label, r, note) => h('div', { class: 'kpi glass' },
      h('span', { class: 'label' }, label), h('span', { class: 'value' }, money(r.cost)), h('span', { class: 'muted small' }, note || amount(r) || 'مفيش'));
    return h('section', { class: 'panel glass moves' },
      h('div', { class: 'page-head' }, h('h2', {}, 'حركة المخزون'), h('span', { class: 'muted small' }, `آخر ${MOVE_DAYS} يوم`)),
      h('div', { class: 'kpis move-kpis' },
        tile('خرج للطلبات', stats.out),
        tile('رجع من طلبات ملغية أو مرتجعة', stats.restored),
        tile('اشتريت', stats.added)),
      h('h3', {}, 'تكلفة اللي خرج كل يوم'),
      costChart(stats.days),
      h('h3', {}, 'آخر الحركات'),
      // Each row opens to its lines; the order number inside links to the order.
      rows.length ? h('ul', { class: 'move-list' }, rows.map(r => h('li', {}, h('details', {},
        h('summary', {},
          h('span', { class: `pill ${r.kind === 'sale' ? '' : r.kind === 'restore' ? 'returned' : 'delivered'}` }, MOVE[r.kind] || r.kind),
          h('span', { class: 'move-what' },
            h('strong', {}, r.title),
            h('span', { class: 'muted small' }, [r.order_id ? `${r.count.toLocaleString('ar-EG')} صنف` : '', amount(r)].filter(Boolean).join('، '))),
          h('span', { class: 'num' }, money(r.cost)),
          h('span', { class: 'muted small' }, dateTime(r.at))),
        h('div', { class: 'move-lines' },
          h('ul', {}, r.lines.map(l => h('li', {}, h('span', {}, l.name), h('span', { class: 'muted small' }, amount(l)), h('span', { class: 'num' }, money(l.cost))))),
          r.note ? h('p', { class: 'muted small' }, r.note) : null,
          r.order_id ? h('a', { class: 'btn small ghost', href: `#orders/${r.order_id}` }, `افتح الطلب ${r.title}`) : null)))))
        : h('p', { class: 'empty' }, 'مفيش حركة في آخر 30 يوم.'),
    );
  }
})(typeof window === 'undefined' ? null : window);
