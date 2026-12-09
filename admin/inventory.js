// Inventory, in three tabs: the perfume shelf (decant ml from source bottles + full-bottle pieces), one packaging
// price per type, and 30 days of stock movements. Bottles are added per product in its editor.
(function (root) {
  'use strict';
  const DEFAULT_LOW_ML = 50; // same default as rooh_admin_inventory_alerts

  function parseNotes(raw) {
    try { const v = JSON.parse(raw || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (_) { return {}; }
  }

  function hasPiecesCount(notes) {
    const raw = parseNotes(notes).stock_quantity;
    return raw !== undefined && raw !== null && raw !== '' && Number.isFinite(Number(raw));
  }

  function biggestFullMap(variants) {
    const biggest = new Map();
    for (const v of variants || []) {
      if (v.kind !== 'full' || v.status === 'archived') continue;
      const cur = biggest.get(v.product_id);
      if (!cur || Number(v.size_ml || 0) > Number(cur.size_ml || 0)) biggest.set(v.product_id, v);
    }
    return biggest;
  }

  function unitCostOf(rawNotes, sizeLabel) {
    const fn = root?.RoohAdmin?.unitCostFromNotes || (typeof require === 'function' ? require('./core.js').unitCostFromNotes : null);
    return fn ? fn(rawNotes, sizeLabel) : null;
  }

  // One row per product that has decant bottles or tracked full pieces; lowest decant stock first.
  function perfumeStock(products, bottles, fullSizes = []) {
    const byProduct = new Map();
    const biggest = biggestFullMap(fullSizes);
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
      const sizeLabel = biggest.get(p.id)?.label || '';
      const next = stock?.bottles.filter(b => Number(b.remaining_ml) > 0)
        .sort((a, b) => String(a.purchased_at).localeCompare(String(b.purchased_at)) || String(a.created_at).localeCompare(String(b.created_at)))[0];
      return {
        id: p.id, name: p.name, threshold, low_stock_ml: p.low_stock_ml,
        size_label: sizeLabel,
        unit_cost: unitCostOf(p.notes, sizeLabel),
        ml: stock ? stock.ml : null,
        bottles: stock ? stock.bottles.length : 0,
        capacity: stock ? stock.bottles.reduce((sum, b) => sum + Number(b.original_ml), 0) : 0,
        value: stock ? Math.round(stock.bottles.reduce((sum, b) => sum + Number(b.remaining_ml) * Number(b.purchase_price) / Number(b.original_ml), 0) * 100) / 100 : 0,
        ml_cost: next ? Number(next.purchase_price) / Number(next.original_ml) : null,
        pieces: hasPiecesCount(p.notes) ? Number(pieces) : null,
        low: stock ? stock.ml < threshold : false,
      };
    }).filter(r => r.ml !== null || r.pieces !== null)
      .sort((a, b) => (a.ml ?? Infinity) - (b.ml ?? Infinity) || a.name.localeCompare(b.name, 'ar'));
  }

  // Products hidden from the inventory shelf because neither decant bottles nor full-bottle pieces are tracked yet.
  function untrackedPerfumes(products, bottles) {
    const withBottles = new Set((bottles || []).filter(b => b.status === 'active').map(b => b.product_id));
    return (products || [])
      .filter(p => !String(p.name || '').startsWith('__') && !withBottles.has(p.id) && !hasPiecesCount(p.notes))
      .map(p => ({ id: p.id, name: p.name, latin: p.latin || '', in_stock: p.in_stock !== false }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }

  // What the stock cost to buy. Full bottles: pieces x the saved cost of the biggest full size, read like
  // rou7_unit_cost (sizes[label], then amount, then a plain number). Decants: the ml left of each active bottle.
  function stockCost(products, variants, bottles) {
    const biggest = biggestFullMap(variants);
    let full = 0, pieces = 0;
    const noCost = [];
    for (const p of products) {
      const n = parseNotes(p.notes);
      const count = Number(n.stock_quantity);
      if (!(count > 0)) continue;
      const label = biggest.get(p.id)?.label;
      const unit = unitCostOf(p.notes, label) || 0;
      pieces += count;
      if (unit > 0) full += count * unit; else noCost.push(p.name);
    }
    const decants = bottles.filter(b => b.status === 'active' && Number(b.original_ml) > 0)
      .reduce((sum, b) => sum + Number(b.remaining_ml) * Number(b.purchase_price) / Number(b.original_ml), 0);
    const r = x => Math.round(x * 100) / 100;
    return { full: r(full), pieces, decants: r(decants), total: r(full + decants), noCost };
  }

  // How full the shelf bottle looks, and its colour state. Decants fill by ml left out of the active
  // bottles' size; full bottles only by count (6 = a full crate). Out of full bottles but decants left = low.
  // decant / full: each shelf section's own state (null when the product isn't in that section).
  const FULL_SHELF = 6;
  function shelfState(r) {
    const decant = r.ml !== null && r.ml !== undefined;
    const level = decant ? (r.capacity > 0 ? Math.min(1, Math.max(0, r.ml / r.capacity)) : 0)
      : Math.min(1, Math.max(0, (r.pieces || 0) / FULL_SHELF));
    const mlState = !decant ? null : r.ml <= 0 ? 'out' : r.low ? 'low' : 'ok';
    const pieceState = r.pieces === null || r.pieces === undefined ? null : r.pieces <= 0 ? 'out' : r.pieces <= 1 ? 'low' : 'ok';
    const state = mlState && pieceState
      ? (mlState === 'out' && pieceState === 'out' ? 'out' : mlState === 'ok' && pieceState === 'ok' ? 'ok' : 'low')
      : mlState || pieceState;
    return { level: Math.round(level * 100) / 100, state, decant: mlState, full: pieceState };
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
          order_id: m.order_id || null, note: m.note || '', at: m.created_at, ml: 0, units: 0, cost: 0, count: 0 };
        rows.push(row);
        if (key) byOrder.set(key, row);
      }
      row.ml = Math.round((row.ml + Math.abs(Number(m.qty_ml) || 0)) * 100) / 100;
      row.units += Math.abs(Number(m.qty_units) || 0);
      row.cost = Math.round((row.cost + Number(m.cost || 0)) * 100) / 100;
      row.count += 1;
    }
    return rows;
  }

  // A product's decant moves only (packaging lines carry the product too, but not its ml).
  const mlMoves = (moves, productId) => moves.filter(m => m.product_id === productId && !m.packaging_item_id);

  // Days of decant stock left at the last 30 days' selling pace (sales less restores).
  // 0 when empty, null when nothing sold, so there is no pace to go by.
  function daysLeft(ml, moves, productId) {
    if (ml === null || ml === undefined) return null;
    if (ml <= 0) return 0;
    const sold = -mlMoves(moves, productId).filter(m => m.kind === 'sale' || m.kind === 'restore')
      .reduce((sum, m) => sum + Number(m.qty_ml || 0), 0);
    return sold > 0 ? Math.floor(ml / (sold / MOVE_DAYS)) : null;
  }

  // The ml left over the last 30 days, walked back from today through each signed move: [{at, ml}], oldest first.
  // shortcut: an archived bottle logs no move, so the line before an archive can read high; log archives if that matters.
  function mlHistory(ml, moves, productId, now = new Date()) {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - MOVE_DAYS + 1).getTime();
    let level = Number(ml) || 0;
    const points = [{ at: now.getTime(), ml: level }];
    const list = mlMoves(moves, productId).map(m => ({ at: new Date(m.created_at).getTime(), qty: Number(m.qty_ml || 0) }))
      .filter(m => m.at >= start && m.at <= now.getTime()).sort((a, b) => b.at - a.at);
    for (const m of list) {
      points.push({ at: m.at, ml: level });
      level = Math.max(0, Math.round((level - m.qty) * 10) / 10);
      points.push({ at: m.at, ml: level });
    }
    points.push({ at: start, ml: level });
    return points.reverse();
  }

  const helpers = { perfumeStock, untrackedPerfumes, stockCost, shelfState, packagingTypes, moveStats, groupMoves, daysLeft, mlHistory };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;
  root.RoohAdmin.inventory = helpers; // the dashboard's stock alerts use the same rules as the shelf

  const { h, api, toast, money, dateTime, register, route } = root.RoohAdmin;
  const MOVE = { sale: 'بيع', restore: 'رجوع', purchase: 'شراء', adjust: 'تعديل' };
  const table = (heads, rows) => h('table', { class: 'sizes-table' },
    h('thead', {}, h('tr', {}, heads.map(t => h('th', { scope: 'col' }, t)))), h('tbody', {}, rows));
  const cell = (label, ...kids) => h('td', { 'data-label': label }, ...kids);
  const run = async (button, work, message) => {
    button.disabled = true;
    try { await work(); toast(message); route(); } catch (e) { toast(e.message, 'error'); button.disabled = false; }
  };

  const TAB_KEY = 'rou7.inventory.tab';

  register({
    id: 'inventory', title: 'المخزون', icon: '▤', hidden: true, navAs: 'products',
    async render(page) {
      const [products, bottles, items, rules, variants, moves, fullSizes] = await Promise.all([
        api('products?select=id,name,latin,in_stock,notes,low_stock_ml&name=not.like.__system_*&order=name'),
        api('source_bottles?select=product_id,original_ml,remaining_ml,purchase_price,purchased_at,created_at,status&status=eq.active'),
        api('packaging_items?select=*&order=is_active.desc,name'),
        api('packaging_rules?select=id,variant_kind,size_ml,qty,packaging_item_id&order=variant_kind,size_ml.nullsfirst'),
        api('product_variants?select=kind,size_ml&kind=eq.decant'),
        // shortcut: 2000 rows covers 30 days for a small shop; page it if the chart ever looks cut off.
        api(`stock_movements?select=created_at,kind,product_id,packaging_item_id,order_id,order_number,qty_ml,qty_units,cost,note,products(name),packaging_items(name)&created_at=gte.${since().toISOString()}&order=created_at.desc&limit=2000`),
        api('product_variants?select=product_id,label,size_ml,kind,status&kind=eq.full'),
      ]);
      const biggest = biggestFullMap(fullSizes);
      const untrackedCosts = new Map(products.map(p => [p.id, unitCostOf(p.notes, biggest.get(p.id)?.label)]));
      const tabs = [['perfumes', 'العطور', () => perfumePanel(perfumeStock(products, bottles, fullSizes), moves, stockCost(products, fullSizes, bottles), untrackedPerfumes(products, bottles), untrackedCosts)],
        ['packaging', 'التغليف', () => packagingPanel(packagingTypes(variants, rules, items))],
        ['moves', 'الحركة', () => movesPanel(moves)]];
      let current = sessionStorage.getItem(TAB_KEY);
      if (!tabs.some(([id]) => id === current)) current = 'perfumes';
      const body = h('div', { class: 'stack' });
      const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'أقسام المخزون' },
        tabs.map(([id, label]) => h('button', { type: 'button', 'data-tab': id, onclick: () => show(id) }, label)));
      function show(id) {
        current = id;
        sessionStorage.setItem(TAB_KEY, id);
        for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.tab === id));
        body.replaceChildren(tabs.find(([tab]) => tab === id)[2]());
      }
      page.append(h('div', { class: 'page-head' }, h('h1', {}, 'المخزون'), seg), body);
      show(current);
    },
  });

  const STATE_LABEL = { ok: 'كفاية', low: 'قرب يخلص', out: 'خلص' };
  const stockText = r => [r.ml === null ? '' : `${r.ml.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} مل`,
    r.pieces === null ? '' : `${r.pieces.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} إزازة كاملة`].filter(Boolean).join('، ');

  // Out of stock first; only the first few show until "+N كمان" is pressed, so the shelf stays in view.
  const CHIPS = 6;
  function reorderChips(list, pick) {
    const box = h('div', { class: 'reorder-chips' });
    const chip = r => h('button', { type: 'button', class: `reorder-chip ${r.state}`, onclick: () => pick(r) },
      h('strong', {}, r.name), h('span', {}, [stockText(r) || STATE_LABEL[r.state], r.days ? daysText(r.days) : ''].filter(Boolean).join(' · ')));
    const more = h('button', { type: 'button', class: 'reorder-chip more', onclick: () => box.replaceChildren(...list.map(chip)) },
      `+${(list.length - CHIPS).toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} كمان`);
    box.append(...list.slice(0, CHIPS).map(chip), list.length > CHIPS ? more : '');
    return box;
  }

  const daysText = d => d === null ? 'مفيش بيع' : d === 0 ? 'خلص' : d > MOVE_DAYS ? 'أكتر من شهر' : `~${d.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} يوم`;
  const daysClass = d => d === null || d > MOVE_DAYS ? '' : d <= 7 ? 'soon' : 'near';

  // The ml left over 30 days as a step line: down with each sale, up with each new bottle. Hand-drawn SVG, no library.
  function curve(r, moves) {
    const points = mlHistory(r.ml, moves, r.id);
    const t0 = points[0].at, span = Math.max(1, points[points.length - 1].at - t0);
    const top = Math.max(1, ...points.map(p => p.ml));
    const W = 300, H = 80;
    const xy = p => `${(W - ((p.at - t0) / span) * W).toFixed(1)},${(H - 4 - (p.ml / top) * (H - 12)).toFixed(1)}`; // right = 30 days ago (RTL)
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', 'ml-curve');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `المل الباقي في آخر ${MOVE_DAYS} يوم: من ${Math.round(points[0].ml)} لـ ${Math.round(r.ml)} مل`);
    const base = document.createElementNS(ns, 'line');
    for (const [k, v] of Object.entries({ x1: 0, y1: H - 4, x2: W, y2: H - 4 })) base.setAttribute(k, v);
    const line = document.createElementNS(ns, 'polyline');
    line.setAttribute('points', points.map(xy).join(' '));
    svg.append(base, line);
    return h('div', { class: 'curve-box' }, svg,
      h('div', { class: 'curve-axis muted small' }, h('span', {}, `من ${MOVE_DAYS} يوم`), h('span', {}, `النهارده · ${Math.round(r.ml).toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} مل`)));
  }

  function perfumePanel(rows, moves, cost, untracked = [], untrackedCosts = new Map()) {
    const shelf = rows.map(r => ({ ...r, ...shelfState(r), days: daysLeft(r.ml, moves, r.id) }));
    // Out first, then whatever runs out soonest at the current pace.
    const low = shelf.filter(r => r.state !== 'ok')
      .sort((a, b) => (a.state === 'out' ? 0 : 1) - (b.state === 'out' ? 0 : 1) || (a.days ?? Infinity) - (b.days ?? Infinity));
    let only = '';
    const search = h('input', { type: 'search', placeholder: 'دوّر على عطر', 'aria-label': 'دوّر في العطور' });
    const decants = h('div', { class: 'shelf' });
    const fulls = h('div', { class: 'shelf' });
    const decantBox = h('div', { class: 'shelf-part' }, h('h3', {}, 'التقسيمات'), decants);
    const fullBox = h('div', { class: 'shelf-part' }, h('h3', {}, 'الإزايز الكاملة'), fulls);
    const detail = h('div', { class: 'shelf-detail' });
    const empty = h('p', { class: 'empty' }, 'مفيش عطر بالاسم ده.');
    let open = null;

    // Decants: a bottle filled to the ml left, with the ml printed on it. Full bottles: a crate of 6 seen from above.
    function card(r, full) {
      const state = full ? r.full : r.decant;
      const text = full ? `${r.pieces.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} إزازة كاملة` : `${Math.round(r.ml).toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} مل`;
      let pic;
      if (full) {
        pic = h('span', { class: 'crate', 'aria-hidden': 'true' },
          Array.from({ length: FULL_SHELF }, (_, i) => h('span', { class: i < r.pieces ? 'cap on' : 'cap' })));
      } else {
        pic = h('span', { class: 'bottle', 'aria-hidden': 'true' }, h('span', { class: 'liquid' }),
          h('span', { class: 'bottle-label' }, h('b', {}, Math.round(r.ml).toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))), 'مل'));
        pic.firstChild.style.blockSize = `${Math.round(r.level * 100)}%`;
      }
      return h('button', { type: 'button', class: `shelf-card glass ${state}`, 'aria-pressed': String(open === r.id),
        'aria-label': `${r.name}: ${text}، ${STATE_LABEL[state]}`, onclick: () => { open = open === r.id ? null : r.id; draw(); } },
        pic, h('strong', {}, r.name), h('span', { class: 'muted small' }, text),
        full && r.unit_cost > 0 ? h('span', { class: 'muted small' }, `شراء ${money(r.unit_cost)}`) : null,
        full || r.days === 0 ? null : h('span', { class: `days ${daysClass(r.days)}` }, daysText(r.days)));
    }

    function drawDetail() {
      const r = shelf.find(x => x.id === open);
      if (!r) { detail.replaceChildren(); return; }
      const limit = h('input', { type: 'number', min: '0', step: '1', value: r.low_stock_ml ?? '', placeholder: String(DEFAULT_LOW_ML), 'aria-label': `حد التنبيه لـ ${r.name}` });
      const save = h('button', { class: 'btn small', type: 'button' }, 'حفظ');
      save.addEventListener('click', () => {
        const n = limit.value === '' ? null : Number(limit.value);
        if (n !== null && !(Number.isInteger(n) && n >= 0)) { toast('حد التنبيه لازم يكون رقم صحيح.', 'error'); return; }
        run(save, () => api(`products?id=eq.${r.id}`, { method: 'PATCH', body: { low_stock_ml: n } }), 'حد التنبيه اتحفظ.');
      });
      const fact = (label, value) => h('div', {}, h('span', { class: 'muted small' }, label), h('strong', {}, value));

      // Full bottles: the piece count lives in notes.stock_quantity; purchase price lives in notes.cost_price.
      const piecesInput = h('input', { type: 'number', min: '0', step: '1', value: r.pieces ?? '', placeholder: 'مش متتبع', 'aria-label': `عدد الإزايز الكاملة لـ ${r.name}` });
      const piecesSave = h('button', { class: 'btn small', type: 'button' }, 'حفظ العدد');
      piecesSave.addEventListener('click', () => {
        const n = piecesInput.value === '' ? null : Number(piecesInput.value);
        if (n !== null && !(Number.isInteger(n) && n >= 0)) { toast('عدد الإزايز لازم يكون رقم صحيح.', 'error'); return; }
        run(piecesSave, async () => {
          const [p] = await api(`products?select=notes&id=eq.${r.id}`);
          if (p.notes && !String(p.notes).trim().startsWith('{')) throw new Error('بيانات العطر ده قديمة. عدّل العدد من صفحة المنتج.');
          const notes = parseNotes(p.notes);
          if (n === null) delete notes.stock_quantity; else notes.stock_quantity = n;
          await api(`products?id=eq.${r.id}`, { method: 'PATCH', body: n === null ? { notes: JSON.stringify(notes) } : { notes: JSON.stringify(notes), in_stock: n > 0 } });
        }, 'عدد الإزايز اتحفظ.');
      });
      const costInput = h('input', { type: 'number', min: '0', step: '0.01', inputmode: 'decimal', value: r.unit_cost ?? '', placeholder: '—', 'aria-label': `سعر شراء ${r.name}` });
      const costSave = h('button', { class: 'btn small', type: 'button' }, 'حفظ السعر');
      costSave.addEventListener('click', () => {
        const c = costInput.value === '' ? null : Number(costInput.value);
        if (c !== null && (!Number.isFinite(c) || c < 0)) { toast('سعر الشراء لازم يكون صفر أو أكتر.', 'error'); return; }
        run(costSave, async () => {
          const [p] = await api(`products?select=notes&id=eq.${r.id}`);
          if (p.notes && !String(p.notes).trim().startsWith('{')) throw new Error('بيانات العطر ده قديمة. عدّل السعر من صفحة المنتج.');
          const notes = parseNotes(p.notes);
          const label = r.size_label;
          if (c === null) {
            if (notes.cost_price && typeof notes.cost_price === 'object' && label) {
              const sizes = { ...(notes.cost_price.sizes || {}) };
              delete sizes[label];
              if (Object.keys(sizes).length) notes.cost_price = { ...notes.cost_price, sizes };
              else delete notes.cost_price;
            } else delete notes.cost_price;
          } else {
            const old = notes.cost_price;
            const base = old && typeof old === 'object' ? { ...old } : {};
            const sizes = { ...(base.sizes || {}) };
            if (label) sizes[label] = c;
            notes.cost_price = label ? { ...base, amount: c, sizes } : c;
          }
          await api(`products?id=eq.${r.id}`, { method: 'PATCH', body: { notes: JSON.stringify(notes) } });
        }, 'سعر الشراء اتحفظ.');
      });

      // Decants: fix the ml left in each original bottle (logged as an 'adjust' movement by the database), or add a new one.
      const bottlesBox = h('div', { class: 'stack' });
      if (r.ml !== null) {
        api(`source_bottles?select=id,original_ml,remaining_ml,purchased_at&product_id=eq.${r.id}&status=eq.active&order=purchased_at,created_at`)
          .then(list => bottlesBox.replaceChildren(...list.map(b => {
            const left = h('input', { type: 'number', min: '0', max: String(Number(b.original_ml)), step: '0.5', value: Number(b.remaining_ml), 'aria-label': `المل الباقي في إزازة ${b.purchased_at}` });
            const fix = h('button', { class: 'btn small', type: 'button' }, 'حفظ');
            fix.addEventListener('click', () => {
              const ml = Number(left.value);
              if (left.value === '' || !(ml >= 0 && ml <= Number(b.original_ml))) { toast('الباقي لازم يكون بين صفر وحجم الإزازة.', 'error'); return; }
              run(fix, () => api(`source_bottles?id=eq.${b.id}`, { method: 'PATCH', body: { remaining_ml: ml } }), 'الباقي اتعدّل.');
            });
            // Delete = archive, like "شيلها" on the product page: the bottle leaves the stock but its cost history stays.
            const drop = h('button', { class: 'btn small ghost danger', type: 'button' }, 'حذف');
            drop.addEventListener('click', () => {
              if (!confirm(`تحذف الإزازة دي (${Number(b.remaining_ml).toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} مل باقيين) من المخزون؟`)) return;
              run(drop, () => api(`source_bottles?id=eq.${b.id}`, { method: 'PATCH', body: { status: 'archived' } }), 'الإزازة اتشالت من المخزون.');
            });
            return h('div', { class: 'size-actions' }, h('label', {}, `إزازة ${Number(b.original_ml).toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} مل · ${b.purchased_at}: الباقي (مل)`, left), fix, drop);
          })), e => toast(e.message, 'error'));
      }
      const addMl = h('input', { type: 'number', min: '1', step: '0.5', 'aria-label': 'كام مل' });
      const addPrice = h('input', { type: 'number', min: '0', step: '0.01', 'aria-label': 'سعر الشراء' });
      const addBtn = h('button', { class: 'btn small', type: 'button' }, 'إضافة إزازة للتقسيم');
      addBtn.addEventListener('click', () => {
        const ml = Number(addMl.value), price = Number(addPrice.value);
        if (!(ml > 0)) { toast('اكتب كام مل في الإزازة.', 'error'); return; }
        if (addPrice.value === '' || !(price >= 0)) { toast('اكتب سعر شراء الإزازة.', 'error'); return; }
        run(addBtn, () => api('source_bottles', { method: 'POST', body: { product_id: r.id, original_ml: ml, remaining_ml: ml, purchase_price: price } }), 'الإزازة اتضافت للتقسيم.');
      });
      detail.replaceChildren(h('div', { class: 'panel glass shelf-open' },
        h('div', { class: 'page-head' }, h('h2', {}, r.name), h('span', { class: `pill ${r.state === 'ok' ? 'delivered' : r.state === 'low' ? 'warn' : 'off'}` }, STATE_LABEL[r.state])),
        r.ml === null ? null : curve(r, moves),
        h('div', { class: 'facts' },
          r.ml === null ? null : fact('هيخلص خلال', daysText(r.days)),
          r.ml === null ? null : fact('متاح للتقسيم', `${r.ml.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} مل من ${r.bottles.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} إزازة أصلية`),
          r.ml_cost === null ? null : fact('تكلفة المل', money(r.ml_cost)),
          r.ml === null ? null : fact('قيمة المتاح', money(r.value)),
          r.pieces === null ? null : fact('إزايز كاملة', `${r.pieces.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} قطعة`),
          r.unit_cost > 0 ? fact('سعر شراء الإزازة', money(r.unit_cost)) : null,
          r.pieces !== null && r.unit_cost > 0 ? fact('قيمة المخزون', money(Math.round(Math.max(0, r.pieces) * r.unit_cost * 100) / 100)) : null),
        h('h3', {}, 'الإزايز الكاملة'),
        h('div', { class: 'size-actions' }, h('label', {}, 'العدد في المخزن', piecesInput), piecesSave, h('label', {}, 'سعر شراء الإزازة', costInput), costSave),
        h('h3', {}, 'التقسيمات'),
        bottlesBox,
        h('div', { class: 'size-actions' }, h('label', {}, 'إزازة جديدة: كام مل', addMl), h('label', {}, 'سعر شرائها', addPrice), addBtn),
        h('div', { class: 'size-actions' },
          r.ml === null ? null : h('label', {}, 'نبّهني لما يقل عن (مل)', limit),
          r.ml === null ? null : save,
          h('a', { class: 'btn small ghost', href: `#products/${encodeURIComponent(r.id)}` }, 'افتح المنتج'))));
    }

    function draw() {
      const q = search.value.trim().toLowerCase();
      const shown = shelf.filter(r => (!q || r.name.toLowerCase().includes(q)) && (!only || r.state === only));
      const d = shown.filter(r => r.decant), f = shown.filter(r => r.full);
      decants.replaceChildren(...d.map(r => card(r, false)));
      fulls.replaceChildren(...f.map(r => card(r, true)));
      decantBox.hidden = !d.length;
      fullBox.hidden = !f.length;
      empty.hidden = shown.length > 0;
      drawDetail();
    }
    search.addEventListener('input', draw);
    draw();

    // The whole shelf in one bar, a segment per state as wide as its count; a segment filters the shelf to it.
    function healthBar() {
      const bar = h('div', { class: 'health-bar', role: 'group', 'aria-label': 'حالة الرف' });
      const legend = h('div', { class: 'health-legend' });
      for (const state of ['ok', 'low', 'out']) {
        const n = shelf.filter(r => r.state === state).length;
        if (!n) continue;
        const seg = h('button', { type: 'button', class: `health-seg ${state}`, 'aria-pressed': 'false', 'aria-label': `${STATE_LABEL[state]}: ${n}` });
        seg.style.flexGrow = String(n);
        const key = h('button', { type: 'button', class: `health-key ${state}`, 'aria-pressed': 'false' }, STATE_LABEL[state], h('b', {}, n.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))));
        const toggle = () => {
          only = only === state ? '' : state;
          for (const b of [...bar.children, ...legend.children]) b.setAttribute('aria-pressed', String(b.classList.contains(only)));
          draw();
        };
        seg.addEventListener('click', toggle);
        key.addEventListener('click', toggle);
        bar.append(seg);
        legend.append(key);
      }
      return h('section', { class: 'panel glass health' }, bar, legend);
    }

    function untrackedPanel() {
      if (!untracked.length) return null;
      return h('section', { class: 'panel glass stack', id: 'untrackedShelf' },
        h('div', { class: 'page-head' },
          h('h2', {}, `عطور مش متتبعة في المخزون (${untracked.length.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))})`),
          h('span', { class: 'muted small' }, 'العطور دي لسه مفيهاش عدد إزايز كاملة ولا إزازة تقسيم، فما بتظهرش على الرف فوق.')),
        h('div', { class: 'untracked-list' }, untracked.map(item => {
          const qtyInput = h('input', { type: 'number', min: '0', step: '1', placeholder: 'عدد الإزايز الكاملة', 'aria-label': `عدد الإزايز الكاملة لـ ${item.name}` });
          const saveBtn = h('button', { class: 'btn small primary', type: 'button' }, 'تفعيل التتبع');
          saveBtn.addEventListener('click', () => {
            const n = qtyInput.value === '' ? null : Number(qtyInput.value);
            if (n === null || !(Number.isInteger(n) && n >= 0)) {
              toast('اكتب عدد الإزايز الصحيح (0 أو أكتر).', 'error');
              qtyInput.focus();
              return;
            }
            run(saveBtn, async () => {
              const [p] = await api(`products?select=notes&id=eq.${encodeURIComponent(item.id)}`);
              const raw = String(p?.notes || '').trim();
              const notes = raw && !raw.startsWith('{') ? { desc: raw } : parseNotes(raw);
              notes.stock_quantity = n;
              await api(`products?id=eq.${encodeURIComponent(item.id)}`, { method: 'PATCH', body: { notes: JSON.stringify(notes), in_stock: n > 0 } });
            }, `تم تفعيل تتبع "${item.name}" في المخزون.`);
          });
          const savedCost = untrackedCosts.get(item.id);
          return h('div', { class: 'untracked-row' },
            h('div', { class: 'grow' },
              h('strong', globalThis.RoohAdminLang === 'en' && item.latin ? { 'data-no-i18n': '' } : {}, item.name),
              item.latin ? h('span', { class: 'muted small', dir: 'ltr' }, ` · ${item.latin}`) : null,
              h('div', { class: 'chips' },
                h('span', { class: `pill ${item.in_stock ? 'delivered' : 'off'}` }, item.in_stock ? 'متاح في المتجر' : 'مخفي'),
                savedCost > 0 ? h('span', { class: 'pill' }, `شراء ${money(savedCost)}`) : null)),
            h('div', { class: 'size-actions' },
              qtyInput,
              saveBtn,
              h('a', { class: 'btn small ghost', href: `#products/${encodeURIComponent(item.id)}` }, 'فتح / تقسيم')));
        })));
    }

    const tile = (label, value, extra = '') => h('div', { class: `kpi glass ${extra}` }, h('span', { class: 'label' }, label), h('span', { class: 'value' }, value));
    if (!shelf.length && !untracked.length) return root.RoohAdmin.emptyState('مفيش عطر متتبع مخزونه لسه. افتح المنتج وضيف إزازة أصلية للتقسيم أو عدد إزايز كاملة.', '#products', 'افتح المنتجات');
    const untrackedBanner = untracked.length
      ? h('button', { type: 'button', class: 'reorder-chip out', onclick: () => document.getElementById('untrackedShelf')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
        h('strong', {}, `${untracked.length.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} عطر مش ظاهر على الرف`),
        h('span', {}, 'مش متتبع في المخزون ↓'))
      : null;
    return h('div', { class: 'stack' },
      shelf.length ? h('section', { class: 'kpis move-kpis', 'aria-label': 'ملخص المخزون' },
        tile('تكلفة المخزون كله', money(cost.total), 'accent'),
        tile(`الإزايز الكاملة · ${cost.pieces.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} إزازة`, money(cost.full)),
        tile('التقسيمات · المل المتاح', money(cost.decants)),
        tile('قربوا يخلصوا', `${shelf.filter(r => r.state === 'low').length.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} عطر`),
        tile('خلصوا', `${shelf.filter(r => r.state === 'out').length.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} عطر`)) : null,
      cost.noCost.length ? h('p', { class: 'muted small' }, `${cost.noCost.length.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} عطر عندهم إزايز كاملة من غير سعر شراء، فمش محسوبين: ${cost.noCost.slice(0, 5).join('، ')}${cost.noCost.length > 5 ? ` وكمان ${(cost.noCost.length - 5).toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))}` : ''}. فلتر «من غير تكلفة» في المنتجات بيجيبهم.`) : null,
      untrackedBanner,
      shelf.length ? healthBar() : null,
      low.length ? h('section', { class: 'panel glass reorder' }, h('h2', {}, 'محتاج يتطلب'),
        reorderChips(low, r => { open = r.id; draw(); detail.scrollIntoView({ block: 'nearest' }); })) : null,
      shelf.length ? h('section', { class: 'panel glass' },
        h('div', { class: 'page-head' }, h('h2', {}, 'الرف'), search),
        h('p', { class: 'muted small' }, 'التقسيمات: السايل على قد المل المتاح. الإزايز الكاملة: كل غطا في الكرتونة إزازة. اضغط على أي عطر تعدّل مخزونه.'),
        detail, empty, decantBox, fullBox) : null,
      untrackedPanel());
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
  const amount = r => [r.ml ? `${r.ml.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} مل` : '', r.units ? `${r.units.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} قطعة` : ''].filter(Boolean).join('، ');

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
      // The list is folded by default: the totals and the chart above are the summary.
      rows.length ? h('details', { class: 'move-fold' },
        h('summary', {}, h('span', {}, 'آخر الحركات'), h('span', { class: 'muted small' }, `${rows.length.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} حركة`)),
        h('ul', { class: 'move-list' }, rows.map(r => h('li', {},
          h('span', { class: `pill ${r.kind === 'sale' ? '' : r.kind === 'restore' ? 'returned' : 'delivered'}` }, MOVE[r.kind] || r.kind),
          h('span', { class: 'move-what' },
            r.order_id ? h('a', { href: `#orders/${r.order_id}` }, r.title) : h('strong', {}, r.title),
            h('span', { class: 'muted small' }, [r.order_id ? `${r.count.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} صنف` : '', amount(r), r.note].filter(Boolean).join('، '))),
          h('span', { class: 'num' }, money(r.cost)),
          h('span', { class: 'muted small' }, dateTime(r.at))))))
        : h('p', { class: 'empty' }, 'مفيش حركة في آخر 30 يوم.'),
    );
  }
})(typeof window === 'undefined' ? null : window);
