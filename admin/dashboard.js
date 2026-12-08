// Dashboard: today, orders waiting for action, 30-day sales, stock alerts, latest orders.
(function () {
  'use strict';
  const { h, api, rpc, money, dateTime, statusPill, register } = window.RoohAdmin;
  const COUNTED = order => !['cancelled', 'returned'].includes(order.status);

  function tile(value, label, attention = false) {
    return h('div', { class: `tile glass${attention ? ' attention' : ''}` }, h('span', { class: 'value' }, value), h('span', { class: 'label' }, label));
  }

  register({
    id: 'dashboard', title: 'الرئيسية', icon: '◧',
    async render(root) {
      const since = new Date(Date.now() - 30 * 864e5).toISOString();
      const [recent, open, alerts] = await Promise.all([
        api(`orders?select=id,order_number,status,total,created_at,customer_name&created_at=gte.${encodeURIComponent(since)}&order=created_at.desc`),
        api('orders?select=status&status=in.(pending,confirmed,packing)'),
        rpc('rooh_admin_inventory_alerts'),
      ]);
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const today = recent.filter(o => new Date(o.created_at) >= startOfDay && COUNTED(o));
      const sales30 = recent.filter(COUNTED);
      const waiting = status => open.filter(o => o.status === status).length;

      root.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'الرئيسية')),
        h('section', { class: 'tiles', 'aria-label': 'ملخص' },
          tile(today.length, `طلب النهارده · ${money(today.reduce((s, o) => s + Number(o.total), 0))}`),
          tile(waiting('pending'), 'محتاجة تأكيد', waiting('pending') > 0),
          tile(waiting('confirmed') + waiting('packing'), 'مؤكدة ومستنية الشحن'),
          tile(money(sales30.reduce((s, o) => s + Number(o.total), 0)), `مبيعات آخر 30 يوم · ${sales30.length} طلب`),
        ),
        h('div', { class: 'two-col' },
          h('section', { class: 'panel glass' },
            h('h2', {}, 'تنبيهات المخزون'),
            alertRows(alerts),
          ),
          h('section', { class: 'panel glass' },
            h('h2', {}, 'آخر الطلبات'),
            recent.length
              ? h('div', { class: 'rows' }, recent.slice(0, 8).map(o => h('div', { class: 'row' },
                h('div', { class: 'grow' }, h('a', { href: `#orders/${o.id}` }, h('strong', {}, o.order_number)), h('div', { class: 'muted' }, `${o.customer_name || ''} · ${dateTime(o.created_at)}`)),
                statusPill(o.status),
                h('span', { class: 'num' }, money(o.total)),
              )))
              : h('p', { class: 'empty' }, 'مفيش طلبات في آخر 30 يوم.'),
          ),
        ),
      );
    },
  });

  function alertRows(alerts) {
    const perfumes = alerts?.perfumes || [];
    const packaging = alerts?.packaging || [];
    if (!perfumes.length && !packaging.length) return h('p', { class: 'empty' }, 'المخزون تمام، مفيش حاجة قربت تخلص.');
    return h('div', { class: 'rows' },
      perfumes.map(p => h('div', { class: 'row' },
        h('div', { class: 'grow' },
          h('a', { href: `#products/${encodeURIComponent(p.product_id)}` }, p.name),
          p.locked_sizes?.length ? h('div', { class: 'muted' }, `اتقفل: ${p.locked_sizes.join('، ')}`) : null),
        h('span', { class: 'pill warn' }, `${Number(p.remaining_ml)} مل`),
      )),
      packaging.map(i => h('div', { class: 'row' },
        h('div', { class: 'grow' }, i.name, h('div', { class: 'muted' }, 'تغليف')),
        h('span', { class: `pill ${i.stock_qty <= 0 ? 'off' : 'warn'}` }, `${i.stock_qty} قطعة`),
      )),
    );
  }
})();
