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

  const helpers = { ratesFromForm };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, toast, money, register, route, bosta } = root.RoohAdmin;

  register({
    id: 'shipping', title: 'الشحن', icon: '⇄',
    async render(page) {
      const [saved, directory] = await Promise.all([
        api('shipping_rates?select=*'),
        bosta({ action: 'cities' }).then(r => r.cities, e => ({ error: e.message })),
      ]);
      const byId = new Map(saved.map(r => [r.city_id, r]));
      const base = byId.get('default')?.fee ?? FALLBACK_FEE;
      // Bosta's list when it answers; otherwise the governorates already saved, so fees stay editable.
      const cities = Array.isArray(directory)
        ? directory.map(c => ({ id: c.id, name: c.nameAr || c.name }))
        : saved.filter(r => r.city_id !== 'default').map(r => ({ id: r.city_id, name: r.city_name || r.city_id }));

      const defaultInput = h('input', { type: 'number', min: '0', max: '1000', step: '1', value: base, required: true });
      const rows = cities.map(city => {
        const own = byId.get(city.id);
        return {
          city,
          fee: h('input', { type: 'number', min: '0', max: '1000', step: '1', value: own?.fee ?? '', placeholder: `${Number(base)} (العادي)`, 'aria-label': `سعر شحن ${city.name}` }),
          active: h('input', { type: 'checkbox', checked: own?.is_active !== false, 'aria-label': `بنوصل ${city.name}` }),
          quote: h('td', { 'data-label': 'سعر بوسطة', class: 'muted' }, Array.isArray(directory) ? '…' : '—'),
        };
      });
      defaultInput.addEventListener('input', () => rows.forEach(r => { r.fee.placeholder = `${defaultInput.value || 0} (العادي)`; }));

      const error = h('p', { class: 'form-error', role: 'alert' });
      const save = h('button', { class: 'btn primary', type: 'submit' }, 'حفظ');
      const form = h('form', { class: 'stack' },
        h('section', { class: 'panel glass' }, h('h2', {}, 'سعر الشحن العادي'),
          h('label', {}, 'جنيه، لكل محافظة مالهاش سعر خاص', defaultInput),
          h('p', { class: 'muted small' }, 'العميل بيشوف السعر لما يختار المحافظة في صفحة الدفع، وده اللي بيدفعه. تكلفة بوسطة الفعلية بتظهر في صفحة الطلب.')),
        h('section', { class: 'panel glass' }, h('h2', {}, 'المحافظات'),
          Array.isArray(directory) ? null : h('p', { class: 'muted' }, `قايمة بوسطة مش متاحة دلوقتي (${directory.error}). دي المحافظات المتسجلة بس.`),
          cities.length
            ? h('table', { class: 'sizes-table' },
              h('thead', {}, h('tr', {}, ['المحافظة', 'سعر بوسطة (استرشادي)', 'سعر خاص (جنيه)', 'بنوصل لها'].map(t => h('th', { scope: 'col' }, t)))),
              h('tbody', {}, rows.map(r => h('tr', {},
                h('td', { 'data-label': 'المحافظة' }, r.city.name),
                r.quote,
                h('td', { 'data-label': 'سعر خاص' }, r.fee),
                h('td', { 'data-label': 'بنوصل لها' }, h('label', { class: 'check' }, r.active, 'أيوه'))))))
            : h('p', { class: 'muted' }, 'مفيش محافظات لسه.')),
        h('div', { class: 'sticky-save glass' }, error, save));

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
        bosta({ action: 'city-quotes' }).then(({ quotes }) => rows.forEach(r => {
          r.quote.textContent = quotes?.[r.city.id] == null ? '—' : money(quotes[r.city.id]);
        }), () => rows.forEach(r => { r.quote.textContent = '—'; }));
      }
    },
  });
})(typeof window === 'undefined' ? null : window);
