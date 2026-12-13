// Meta ads results for a date range: what each campaign spent (read live from Meta by /api/meta-ads) next to the
// store's real orders that came from it, with ROAS, ROI, CPA, CPC and CTR. Admin only (the API checks it too).
(function (root) {
  'use strict';

  const fixed = (n, digits = 2) => (n === null || n === undefined || !Number.isFinite(n) ? '-' : Number(n).toFixed(digits));
  const roasText = n => (n === null || n === undefined ? '-' : `${fixed(n)}x`);
  const pctText = (n, digits = 0) => (n === null || n === undefined ? '-' : `${fixed(n, digits)}%`);

  // What a number means for the owner, in one word: green when the ads earn more than they cost.
  function verdict(c) {
    if (!c.spend) return null;
    if (c.roi === null) return null;
    if (!c.store.orders) return 'loss';
    return c.roi >= 0 ? 'gain' : 'loss';
  }

  const helpers = { fixed, roasText, pctText, verdict };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, money, dateTime, register, go, auth, statusPill } = root.RoohAdmin;
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const ERRORS = {
    META_NOT_CONFIGURED: 'ربط ميتا لسه ما اتعملش.',
    META_TOKEN_INVALID: 'مفتاح ميتا انتهى أو اتلغى. اعمل مفتاح جديد وحطه في Vercel.',
    META_PERMISSION: 'مفتاح ميتا مالوش صلاحية على الحساب الإعلاني. راجع الخطوة 2.',
    META_RATE_LIMIT: 'ميتا طلبت نستنى شوية. جرّب كمان دقيقة.',
    META_UNAVAILABLE: 'ميتا مش بترد دلوقتي. جرّب تاني.',
    STORE_UNAVAILABLE: 'بيانات المتجر ما اتحملتش. جرّب تاني.',
    RANGE_TOO_LONG: 'اختار فترة أقصر من سنة.',
    ADMIN_REQUIRED: 'الصفحة دي للأدمن بس.',
    SIGN_IN_REQUIRED: 'الجلسة انتهت. ادخل تاني.',
  };

  async function load(from, to) {
    const headers = await auth.getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/meta-ads', { method: 'POST', cache: 'no-store', headers, body: JSON.stringify({ from, to }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const error = new Error(ERRORS[data.code] || `حصل خطأ (${data.code || res.status})`); error.code = data.code; throw error; }
    return data;
  }

  const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addDays = (key, n) => { const d = new Date(`${key}T00:00:00`); d.setDate(d.getDate() + n); return dayKey(d); };
  const tile = (value, label, cls) => h('div', { class: `tile glass${cls ? ` ${cls}` : ''}` }, h('span', { class: 'value' }, value), h('span', { class: 'label' }, label));
  function bar(share, cls) { const fill = h('span'); fill.style.inlineSize = `${Math.max(share > 0 ? 2 : 0, Math.round(100 * share))}%`; return h('span', { class: `grow bar ${cls || ''}`, 'aria-hidden': 'true' }, fill); }
  const STATUS = { ACTIVE: 'شغالة', PAUSED: 'متوقفة', CAMPAIGN_PAUSED: 'متوقفة', ARCHIVED: 'متأرشفة', IN_PROCESS: 'بتتراجع', WITH_ISSUES: 'فيها مشكلة' };

  function setupSteps() {
    return h('section', { class: 'panel glass stack ads-setup' },
      h('h2', {}, 'اربط حساب ميتا الإعلاني (مرة واحدة)'),
      h('ol', { class: 'stack' },
        h('li', {}, 'افتح Meta Business Settings من business.facebook.com/settings، وبعدين Users ثم System users، ودوس Add. سمّيه rou7-dashboard واختار الدور Employee.'),
        h('li', {}, 'دوس Assign assets، اختار Ad accounts ثم حساب رُوح الإعلاني، وفعّل View performance بس (مش محتاج يعدّل حاجة).'),
        h('li', {}, 'دوس Generate new token، اختار التطبيق (أو اعمل تطبيق Business من developers.facebook.com لو مفيش)، مدة الصلاحية Never، والصلاحيات ads_read و read_insights.'),
        h('li', {}, 'انسخ المفتاح وحطه في Vercel: المشروع، Settings، Environment Variables، باسم META_ADS_TOKEN للـ Production. وبعدها اعمل Redeploy.'),
        h('li', {}, 'اختياري: حط META_APP_SECRET (من إعدادات التطبيق) عشان أمان أكتر، و META_AD_ACCOUNT_ID لو غيّرت الحساب الإعلاني.')),
      h('p', { class: 'muted small' }, 'المفتاح بيتقرا من السيرفر بس، وعمره ما بيوصل للمتصفح. الصفحة بتقرا الأرقام بس ومينفعش تغيّر أي إعلان.'));
  }

  function campaignsTable(list) {
    const head = ['الحملة', 'الصرف', 'نقرات الرابط', 'CTR', 'CPC', 'زيارات', 'طلبات المتجر', 'مبيعات المتجر', 'ROAS', 'CPA', 'صافي الربح', 'ROI', 'شراء حسب ميتا', 'ROAS ميتا'];
    return h('div', { class: 'table-scroll' }, h('table', { class: 'sizes-table ads-table' },
      h('thead', {}, h('tr', {}, head.map(t => h('th', {}, t)))),
      h('tbody', {}, list.map(c => {
        const v = verdict(c);
        let col = 0;
        const td = (cls, ...kids) => h('td', { class: cls, 'data-label': col++ ? head[col - 1] : null }, ...kids);
        return h('tr', { class: c.id === 'total' ? 'total-row' : '' },
          td('ads-name', h('div', { class: 'stack tight' }, h('b', {}, c.name),
            c.status ? h('span', { class: 'muted small' }, `${STATUS[c.status] || c.status}${c.dailyBudget ? ` · ${money(c.dailyBudget)} في اليوم` : ''}`) : null)),
          td('num', money(c.spend)),
          td('num', c.linkClicks.toLocaleString('en')),
          td('num', pctText(c.ctr, 2)),
          td('num', c.cpc === null ? '-' : money(c.cpc)),
          td('num', c.store.visits.toLocaleString('en')),
          td('num', `${c.store.orders}${c.store.cancelled ? ` (+${c.store.cancelled} ملغي)` : ''}`),
          td('num', money(c.store.revenue)),
          td('num', roasText(c.roas)),
          td('num', c.cpa === null ? '-' : money(c.cpa)),
          td(`num ${v ? `gap-${v}` : ''}`, money(c.netProfit)),
          td(`num ${v ? `gap-${v}` : ''}`, pctText(c.roi)),
          td('num', c.metaPurchases ? `${c.metaPurchases} · ${money(c.metaValue)}` : '0'),
          td('num', roasText(c.metaRoas)));
      }))));
  }

  // Each day: spend against sales that came from ads, on one scale.
  function daysChart(days) {
    const shown = days.filter(d => d.spend || d.revenue);
    if (!shown.length) return h('p', { class: 'empty' }, 'مفيش صرف ولا مبيعات من الإعلانات في الفترة دي.');
    const top = Math.max(1, ...shown.map(d => Math.max(d.spend, d.revenue)));
    return h('div', { class: 'stack' },
      h('p', { class: 'curve-legend muted small' }, h('i', { class: 'leg-spend', 'aria-hidden': 'true' }), 'الصرف ', h('i', { class: 'leg-sales', 'aria-hidden': 'true' }), 'مبيعات من الإعلانات'),
      h('div', { class: 'rows' }, shown.map(d => h('div', { class: 'row ads-day' },
        h('span', { class: 'muted', dir: 'ltr' }, d.day.slice(5)),
        h('span', { class: 'ads-bars' }, bar(d.spend / top, 'spend'), bar(d.revenue / top, 'sales')),
        h('span', { class: 'num' }, `${money(d.spend)} · ${money(d.revenue)}${d.orders ? ` · ${d.orders} طلب` : ''}`)))));
  }

  function glossary() {
    const items = [
      ['ROAS', 'مبيعات الإعلان ÷ الصرف. 3x يعني كل 1 ج إعلان جاب 3 ج مبيعات.'],
      ['ROI', '(مبيعات الإعلان − تكلفة العطور − الصرف) ÷ الصرف. فوق الصفر يعني الإعلان مكسب بعد ما تدفع تمن البضاعة والإعلان.'],
      ['CPA', 'الصرف ÷ عدد الطلبات: الطلب الواحد كلّفك كام إعلان.'],
      ['أقصى CPA', 'ربح الطلب قبل الإعلان. لو الـCPA أعلى منه، الحملة خسرانة.'],
      ['CPC', 'الصرف ÷ نقرات الرابط.'],
      ['CTR', 'نقرات الرابط ÷ مرات الظهور. فوق 1% كويس.'],
    ];
    return h('details', { class: 'panel glass' }, h('summary', {}, 'المؤشرات دي معناها إيه؟'),
      h('dl', { class: 'ads-glossary' }, items.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      h('p', { class: 'muted small' }, 'طلبات المتجر = طلبات حقيقية من ناس دخلت من رابط الإعلان في نفس الزيارة، والملغي مش محسوب. التكلفة من تكلفة العطر والتغليف المتسجلة في المخزون.'),
      h('p', { class: 'muted small' }, 'شراء حسب ميتا = اللي البكسل سجّله، وبيشمل اللي شاف الإعلان ورجع اشترى بعدين (لحد 7 أيام بعد النقرة). عشان كده ممكن يكون أكتر من طلبات المتجر.'));
  }

  register({
    id: 'ads', title: 'الإعلانات', icon: '◎',
    async render(page, [fromArg, toArg]) {
      const today = dayKey(new Date());
      const to = DATE.test(toArg || '') && toArg <= today ? toArg : today;
      const from = DATE.test(fromArg || '') && fromArg <= to ? fromArg : addDays(to, -6);

      const fromInput = h('input', { type: 'date', value: from, max: today, 'aria-label': 'من' });
      const toInput = h('input', { type: 'date', value: to, max: today, 'aria-label': 'لحد' });
      const range = h('form', { class: 'toolbar' }, 'من', fromInput, 'لحد', toInput, h('button', { class: 'btn primary small', type: 'submit' }, 'اعرض'));
      range.addEventListener('submit', e => { e.preventDefault(); go(`#ads/${fromInput.value}/${toInput.value}`); });
      const presets = h('div', { class: 'toolbar' }, [['النهارده', today], ['امبارح', addDays(today, -1), addDays(today, -1)], ['آخر 7 أيام', addDays(today, -6)], ['آخر 30 يوم', addDays(today, -29)], ['الشهر ده', today.slice(0, 8) + '01']]
        .map(([label, f, t = today]) => h('a', { class: 'btn ghost small', href: `#ads/${f}/${t}`, ...(f === from && t === to ? { 'aria-current': 'true' } : {}) }, label)));
      const refresh = h('button', { class: 'btn ghost small', type: 'button' }, 'حدّث الأرقام');
      refresh.addEventListener('click', () => root.RoohAdmin.route());
      const head = h('div', { class: 'page-head' }, h('h1', {}, 'الإعلانات'), refresh,
        h('a', { class: 'btn ghost small', href: 'https://adsmanager.facebook.com/adsmanager/manage/campaigns', target: '_blank', rel: 'noopener noreferrer' }, 'افتح مدير الإعلانات'));

      let r;
      try {
        r = await load(from, to);
      } catch (error) {
        page.append(head, h('section', { class: 'panel glass stack' }, range, presets),
          h('div', { class: 'panel glass' }, h('p', { class: 'form-error' }, error.message)),
          ['META_NOT_CONFIGURED', 'META_TOKEN_INVALID', 'META_PERMISSION'].includes(error.code) ? setupSteps() : '');
        return;
      }
      const t = r.total;
      const v = verdict(t);
      const active = r.campaigns.filter(c => c.active);
      const paused = r.campaigns.filter(c => !c.active);
      const breakeven = t.breakevenCpa;
      page.append(
        head,
        h('section', { class: 'panel glass stack' }, range, presets,
          h('p', { class: 'muted small' }, `الأرقام جاية من ميتا مباشرة، آخر تحديث ${dateTime(r.updatedAt)}. ميتا ممكن تتأخر لحد ساعة في أرقام النهارده.`)),
        h('section', { class: 'tiles ads-tiles', 'aria-label': 'ملخص الإعلانات' },
          tile(money(t.spend), 'الصرف على الإعلانات'),
          tile(money(t.store.revenue), `مبيعات من الإعلانات · ${t.store.orders} طلب`),
          tile(roasText(t.roas), 'ROAS (المبيعات ÷ الصرف)'),
          tile(pctText(t.roi), 'ROI بعد تكلفة البضاعة', v ? `tile-${v}` : ''),
          tile(money(t.netProfit), 'صافي الربح بعد الإعلان', v ? `tile-${v}` : ''),
          tile(t.cpa === null ? '-' : money(t.cpa), breakeven ? `CPA · أقصى حد ${money(breakeven)}` : 'CPA (تكلفة الطلب)'),
          tile(t.cpc === null ? '-' : money(t.cpc), 'CPC (تكلفة النقرة)'),
          tile(pctText(t.ctr, 2), `CTR · ${t.linkClicks.toLocaleString('en')} نقرة من ${t.impressions.toLocaleString('en')} ظهور`),
          tile(`${t.metaPurchases}`, `شراء حسب ميتا · ROAS ${roasText(t.metaRoas)}`),
        ),
        t.store.noCost ? h('p', { class: 'muted small' }, `${t.store.noCost} طلب من غير تكلفة متسجلة، فالربح والـROI أعلى من الحقيقة شوية.`) : '',
        h('section', { class: 'panel glass stack' }, h('h2', {}, `الحملات الشغالة (${active.length})`),
          active.length ? campaignsTable([...active, r.activeTotal]) : h('p', { class: 'empty' }, 'مفيش حملة شغالة دلوقتي.')),
        paused.length ? h('details', { class: 'panel glass ads-paused' },
          h('summary', {}, h('b', {}, `الحملات المتوقفة (${paused.length})`), h('span', { class: 'muted small' }, ` · صرفت ${money(r.pausedTotal.spend)} في الفترة دي`)),
          campaignsTable([...paused, r.pausedTotal])) : '',
        h('div', { class: 'two-col' },
          h('section', { class: 'panel glass stack ads-panel' }, h('h2', {}, 'كل يوم'), daysChart(r.days)),
          h('section', { class: 'panel glass stack ads-panel' }, h('h2', {}, 'من الإعلان للطلب'),
            h('div', { class: 'rows' }, [
              ['ظهور', t.impressions], ['نقرة على الرابط', t.linkClicks], ['زيارة للمتجر', t.store.visits],
              ['أضاف للسلة', t.store.addToCart], ['فتح صفحة الطلب', t.store.checkouts], ['طلب', t.store.orders],
            ].map(([label, n], i, list) => h('div', { class: 'row day-bar' }, h('span', {}, label), bar(i ? n / Math.max(1, list[1][1]) : 1),
              h('span', { class: 'num' }, n.toLocaleString('en'))))),
            h('p', { class: 'muted small' }, 'الظهور والنقرات من ميتا، والباقي من زيارات المتجر اللي جاية من رابط إعلان.'))),
        h('section', { class: 'panel glass stack' }, h('h2', {}, 'طلبات جت من الإعلانات'),
          r.orders.length ? h('div', { class: 'table-scroll' }, h('table', { class: 'sizes-table' },
            h('thead', {}, h('tr', {}, ['الطلب', 'الوقت', 'الحالة', 'الحملة', 'العطور', 'الإجمالي', 'التكلفة'].map(x => h('th', {}, x)))),
            h('tbody', {}, r.orders.map(o => h('tr', {},
              h('td', { class: 'ads-name' }, h('a', { href: `#orders/${encodeURIComponent(o.id)}` }, o.order_number)),
              h('td', { 'data-label': 'الوقت' }, dateTime(o.created_at)), h('td', { 'data-label': 'الحالة' }, statusPill(o.status)),
              h('td', { class: 'ads-wide', 'data-label': 'الحملة' }, o.campaign), h('td', { class: 'ads-wide', 'data-label': 'العطور' }, o.items),
              h('td', { class: 'num', 'data-label': 'الإجمالي' }, money(o.total)), h('td', { class: 'num', 'data-label': 'التكلفة' }, o.cost === null ? '-' : money(o.cost)))))))
            : h('p', { class: 'empty' }, 'مفيش طلبات من رابط إعلان في الفترة دي.')),
        glossary(),
      );
    },
  });
})(typeof window === 'undefined' ? null : window);
