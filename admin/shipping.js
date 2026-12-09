// Delivery fee per governorate (public.shipping_rates). The checkout API (api/bosta.mjs cityFee)
// charges the governorate's own fee, else the 'default' row, and refuses governorates turned off here.
(function (root) {
  'use strict';
  const FALLBACK_FEE = 100; // constants.js DELIVERY_FEE, used until a default is saved

  const fee = value => (String(value ?? '').trim() === '' ? null : Number(value));
  const validFee = n => Number.isFinite(n) && n >= 0 && n <= 1000;

  // Form values -> shipping_rates rows, or an Arabic message saying what is wrong.
  // values: { default: '100', cities: [{ id, name, fee: '', active: true }] }
  function ratesFromForm(values, now = new Date().toISOString()) {
    const base = fee(values.default);
    if (base === null || !validFee(base)) return { error: 'سعر الشحن العادي من 0 لـ 1000 جنيه.' };
    const rows = [{ city_id: 'default', city_name: '', fee: base, is_active: true, updated_at: now }];
    for (const city of values.cities) {
      const own = fee(city.fee);
      if (own !== null && !validFee(own)) return { error: `سعر شحن ${city.name} من 0 لـ 1000 جنيه، أو سيبه فاضي.` };
      rows.push({ city_id: city.id, city_name: city.name, fee: own, is_active: Boolean(city.active), updated_at: now });
    }
    return { rows };
  }

  // What the customer pays for a governorate, and how far that is from Bosta's guide price (negative = we pay the rest).
  const chargedFee = (own, base) => fee(own) ?? fee(base) ?? FALLBACK_FEE;
  const feeGap = (charged, quote) => (quote === null || quote === undefined || !Number.isFinite(Number(quote)) ? null : Math.round((charged - Number(quote)) * 100) / 100);

  // Governorates placed roughly where they sit on the map: [row, column], west on the left. Unknown names go below.
  const TILES = {
    Alexandria: [1, 3], 'Kafr El Sheikh': [1, 4], Dakahlia: [1, 5], Damietta: [1, 6], 'Port Said': [1, 7],
    Matrouh: [2, 1], Beheira: [2, 3], Gharbia: [2, 4], Sharqia: [2, 5], Ismailia: [2, 6], 'North Sinai': [2, 7],
    Monufia: [3, 3], Qalyubia: [3, 4], Suez: [3, 6], 'South Sinai': [3, 7],
    Fayoum: [4, 2], Giza: [4, 3], Cairo: [4, 4],
    'Beni Suef': [5, 3], 'Red Sea': [5, 5],
    'New Valley': [6, 1], Minya: [6, 3],
    Asyut: [7, 3], Sohag: [7, 4],
    Qena: [8, 4], Luxor: [8, 5],
    Aswan: [9, 4],
  };

  const helpers = { ratesFromForm, chargedFee, feeGap, TILES };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, toast, money, register, route, bosta } = root.RoohAdmin;

  register({
    id: 'shipping', title: 'الشحن', tabTitle: 'أسعار الشحن', icon: '⇄', hidden: true, navAs: 'orders',
    async render(page) {
      const [saved, directory] = await Promise.all([
        api('shipping_rates?select=*'),
        bosta({ action: 'cities' }).then(r => r.cities, e => ({ error: e.message })),
      ]);
      const byId = new Map(saved.map(r => [r.city_id, r]));
      const base = byId.get('default')?.fee ?? FALLBACK_FEE;
      // Bosta's list when it answers; otherwise the governorates already saved, so fees stay editable.
      const cities = Array.isArray(directory)
        ? directory.map(c => ({ id: c.id, name: c.nameAr || c.name, en: c.name || '' }))
        : saved.filter(r => r.city_id !== 'default').map(r => ({ id: r.city_id, name: r.city_name || r.city_id, en: '' }));

      const defaultInput = h('input', { type: 'number', min: '0', max: '1000', step: '1', value: base, required: true });
      const quotes = {};
      const rows = cities.map(city => {
        const own = byId.get(city.id);
        const r = {
          city,
          pick: h('input', { type: 'checkbox', 'aria-label': `اختار ${city.name}` }),
          fee: h('input', { type: 'number', min: '0', max: '1000', step: '1', value: own?.fee ?? '', placeholder: `${Number(base)} (العادي)`, 'aria-label': `سعر شحن ${city.name}` }),
          active: h('input', { type: 'checkbox', checked: own?.is_active !== false, 'aria-label': `بنوصل ${city.name}` }),
          quote: h('td', { 'data-label': 'سعر بوسطة', class: 'muted' }, Array.isArray(directory) ? '…' : '—'),
          gap: h('td', { 'data-label': 'الفرق' }, '—'),
        };
        r.tr = h('tr', {},
          h('td', {}, r.pick),
          h('td', { 'data-label': 'المحافظة' }, city.name),
          r.quote,
          h('td', { 'data-label': 'سعر خاص' }, r.fee),
          r.gap,
          h('td', { 'data-label': 'بنوصل لها' }, h('label', { class: 'check' }, r.active, 'أيوه')));
        return r;
      });

      // A: the map. B: the gap column and the loss line. Both redraw from the inputs as they change, before saving.
      const map = h('div', { class: 'gov-map', role: 'group', 'aria-label': 'خريطة المحافظات' });
      const loss = h('p', { class: 'gap-note', role: 'status' });
      const tileState = r => !r.active.checked ? 'closed' : String(r.fee.value).trim() !== '' ? 'special' : 'normal';
      function drawLive() {
        map.replaceChildren(...rows.map(r => {
          const t = h('button', { type: 'button', class: `gov-tile ${tileState(r)}`, title: r.city.name,
            'aria-label': `${r.city.name}: ${tileState(r) === 'closed' ? 'مقفول' : money(chargedFee(r.fee.value, defaultInput.value))}` },
            h('span', {}, r.city.name), tileState(r) === 'closed' ? null : h('small', {}, Number(chargedFee(r.fee.value, defaultInput.value)).toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))));
          const at = TILES[r.city.en];
          if (at) { t.style.gridRow = String(at[0]); t.style.gridColumn = String(at[1]); }
          t.addEventListener('click', () => { r.tr.hidden = false; r.tr.scrollIntoView({ behavior: 'smooth', block: 'center' }); r.fee.focus({ preventScroll: true }); });
          return t;
        }));
        let losing = 0;
        for (const r of rows) {
          const gap = r.active.checked ? feeGap(chargedFee(r.fee.value, defaultInput.value), quotes[r.city.id]) : null;
          r.gap.className = gap === null ? 'muted' : gap < 0 ? 'gap-loss' : 'gap-gain';
          r.gap.textContent = gap === null ? '—' : `${gap > 0 ? '+' : ''}${gap.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))}`;
          if (gap !== null && gap < 0) losing += 1;
        }
        loss.hidden = !losing;
        loss.textContent = losing ? `${losing.toLocaleString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'))} محافظة سعرك فيها أقل من بوسطة، يعني بتدفع الفرق من جيبك.` : '';
      }

      // C: search by name, pick several, and apply one change to all of them. Nothing is saved until "حفظ".
      const search = h('input', { type: 'search', placeholder: 'دوّر على محافظة', 'aria-label': 'دوّر على محافظة' });
      search.addEventListener('input', () => {
        const q = search.value.trim();
        for (const r of rows) r.tr.hidden = Boolean(q) && !r.city.name.includes(q) && !r.city.en.toLowerCase().includes(q.toLowerCase());
      });
      const all = h('input', { type: 'checkbox', 'aria-label': 'اختار كل الظاهر' });
      all.addEventListener('change', () => { for (const r of rows) if (!r.tr.hidden) r.pick.checked = all.checked; drawBulk(); });
      const bulkFee = h('input', { type: 'number', min: '0', max: '1000', step: '1', placeholder: 'سعر', 'aria-label': 'سعر للمختار' });
      const picked = () => rows.filter(r => r.pick.checked);
      const bulkCount = h('span', { class: 'muted small' });
      const act = (label, fn) => h('button', { class: 'btn small', type: 'button', onclick: () => {
        const list = picked();
        if (!list.length) { toast('اختار محافظة الأول.', 'error'); return; }
        fn(list); drawLive(); toast(`اتعدل ${list.length} محافظة. دوس حفظ.`);
      } }, label);
      const bulk = h('div', { class: 'bulk-bar' }, bulkCount, bulkFee,
        act('حط السعر', list => { if (bulkFee.value === '') { toast('اكتب السعر.', 'error'); return; } list.forEach(r => { r.fee.value = bulkFee.value; }); }),
        act('رجّعهم للعادي', list => list.forEach(r => { r.fee.value = ''; })),
        act('اقفلهم', list => list.forEach(r => { r.active.checked = false; })),
        act('افتحهم', list => list.forEach(r => { r.active.checked = true; })));
      function drawBulk() { const n = picked().length; bulkCount.textContent = n ? `${n} مختارة` : 'اختار محافظات من الجدول'; }
      for (const r of rows) r.pick.addEventListener('change', drawBulk);
      drawBulk();
      defaultInput.addEventListener('input', () => rows.forEach(r => { r.fee.placeholder = `${defaultInput.value || 0} (العادي)`; }));

      const error = h('p', { class: 'form-error', role: 'alert' });
      const save = h('button', { class: 'btn primary', type: 'submit' }, 'حفظ');
      const form = h('form', { class: 'stack' },
        h('section', { class: 'panel glass' }, h('h2', {}, 'سعر الشحن العادي'),
          h('label', {}, 'جنيه، لكل محافظة مالهاش سعر خاص', defaultInput),
          h('p', { class: 'muted small' }, 'العميل بيشوف السعر لما يختار المحافظة في صفحة الدفع، وده اللي بيدفعه. تكلفة بوسطة الفعلية بتظهر في صفحة الطلب.')),
        cities.length ? h('section', { class: 'panel glass' }, h('h2', {}, 'الخريطة'), map,
          h('div', { class: 'gov-key muted small' }, h('span', { class: 'normal' }, 'السعر العادي'), h('span', { class: 'special' }, 'سعر خاص'), h('span', { class: 'closed' }, 'مقفول'))) : null,
        h('section', { class: 'panel glass' }, h('h2', {}, 'المحافظات'),
          Array.isArray(directory) ? null : h('p', { class: 'muted' }, `قايمة بوسطة مش متاحة دلوقتي (${directory.error}). دي المحافظات المتسجلة بس.`),
          loss,
          cities.length ? h('div', { class: 'toolbar' }, search) : null,
          cities.length ? bulk : null,
          cities.length
            ? h('table', { class: 'sizes-table gov-table' },
              h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, all), ['المحافظة', 'سعر بوسطة (استرشادي)', 'سعر خاص (جنيه)', 'الفرق', 'بنوصل لها'].map(t => h('th', { scope: 'col' }, t)))),
              h('tbody', {}, rows.map(r => r.tr)))
            : h('p', { class: 'muted' }, 'مفيش محافظات لسه.')),
        h('div', { class: 'sticky-save glass' }, error, save));
      form.addEventListener('input', drawLive);
      form.addEventListener('change', drawLive);
      drawLive();

      form.addEventListener('submit', async event => {
        event.preventDefault();
        const result = ratesFromForm({
          default: defaultInput.value,
          cities: rows.map(r => ({ id: r.city.id, name: r.city.name, fee: r.fee.value, active: r.active.checked })),
        });
        if (result.error) { error.textContent = result.error; return; }
        if (result.rows.every(r => !r.is_active || r.city_id === 'default') && rows.length) {
          error.textContent = 'لازم محافظة واحدة على الأقل يكون فيها توصيل.'; return;
        }
        error.textContent = '';
        save.disabled = true;
        try {
          await api('shipping_rates?on_conflict=city_id', { method: 'POST', body: result.rows, prefer: 'resolution=merge-duplicates,return=minimal' });
          toast(`أسعار الشحن اتحفظت. السعر العادي ${money(result.rows[0].fee)}.`);
          route();
        } catch (e) { error.textContent = e.message; save.disabled = false; }
      });

      page.append(h('div', { class: 'page-head' }, h('h1', {}, 'الشحن')), form);

      // Bosta's own price from the pickup city (prepaid, normal size), only as a guide for the fees above.
      if (Array.isArray(directory)) {
        bosta({ action: 'city-quotes' }).then(({ quotes: got }) => {
          rows.forEach(r => {
            r.quote.textContent = got?.[r.city.id] == null ? '—' : money(got[r.city.id]);
            if (got?.[r.city.id] != null) quotes[r.city.id] = got[r.city.id];
          });
          drawLive();
        }, () => rows.forEach(r => { r.quote.textContent = '—'; }));
      }
    },
  });
})(typeof window === 'undefined' ? null : window);
