// Subscribers: phone numbers from the storefront welcome offer and emails from the newsletter form, with CSV download.
(function (root) {
  'use strict';
  if (!root || !root.RoohAdmin) return;
  const { h, api, dateTime, register } = root.RoohAdmin;

  let picked = 'consent';

  register({
    id: 'subscribers', title: 'المشتركين', icon: '◍', hidden: true, navAs: 'customers',
    async render(page) {
      // shortcut: one request of up to 5000 rows, page with offset once the list grows past that.
      const rows = await api('newsletter?select=id,phone,email,offers_consent,source,created_at&order=created_at.desc,id.desc&limit=5000');
      const phones = rows.filter(r => r.phone);
      const consent = phones.filter(r => r.offers_consent);
      const list = h('div', { class: 'product-list table-list' });
      const groups = { consent: ['موافقين على العروض', consent], phones: ['كل الأرقام', phones], all: ['الكل', rows] };
      const chip = (value, [label, items]) => {
        const b = h('button', { type: 'button', class: 'status-chip', 'aria-pressed': String(picked === value) }, label, h('b', {}, items.length));
        b.addEventListener('click', () => { picked = value; chips.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); });
        return b;
      };
      const chips = h('div', { class: 'status-chips', role: 'group', 'aria-label': 'المشتركين' }, Object.entries(groups).map(([v, g]) => chip(v, g)));
      const draw = () => {
        const shown = groups[picked][1];
        list.replaceChildren(...(shown.length ? shown.slice(0, 300).map(r => h('div', { class: 'product-row order-row glass' },
          h('div', { class: 'names' },
            h('strong', { dir: 'ltr', 'data-no-i18n': '' }, r.phone || r.email),
            h('span', {}, [r.phone && r.email ? r.email : '', r.source ? `من ${r.source}` : ''].filter(Boolean).join(' · ') || '—')),
          h('div', { class: 'price' }, h('span', { class: 'muted small' }, r.created_at ? dateTime(r.created_at) : ''),
            r.phone ? h('div', { class: 'chips' }, h('span', { class: `pill ${r.offers_consent ? 'delivered' : ''}` }, r.offers_consent ? 'موافق على العروض' : 'من غير موافقة')) : null),
        )) : [h('p', { class: 'empty' }, 'لسه مفيش مشتركين.')]));
      };
      draw();
      const csv = h('button', { class: 'btn ghost small', type: 'button' }, 'تنزيل CSV');
      csv.addEventListener('click', () => root.RoohAdmin.downloadCsv(`rou7-subscribers-${picked}.csv`, [
        ['phone', 'email', 'offers_consent', 'source', 'created_at'],
        ...groups[picked][1].map(r => [r.phone, r.email, r.offers_consent ? 'yes' : 'no', r.source, r.created_at]),
      ]));
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'المشتركين'), csv),
        h('p', { class: 'muted' }, 'الأرقام اللي سابها الزوار في نافذة خصم أول طلب، والإيميلات من خانة الاشتراك. ابعت عروض بس للموافقين.'),
        chips,
        list,
      );
    },
  });
})(typeof window === 'undefined' ? null : window);
