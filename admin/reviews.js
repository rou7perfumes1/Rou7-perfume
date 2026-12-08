// Product reviews (public.product_reviews). Customers review a perfume from a delivered order in their account;
// the admin can add reviews too. The product page (get_product_reviews) shows approved ones only.
(function (root) {
  'use strict';
  const STATUS = { pending: ['warn', 'مستني موافقتك'], approved: ['delivered', 'ظاهر'], hidden: ['off', 'مخفي'] };

  // Admin form values -> row, or an Arabic message saying what is wrong.
  function reviewFromForm(f) {
    const author = String(f.author_name || '').trim();
    const rating = Number(f.rating);
    const body = String(f.body || '').trim();
    if (!f.product_id) return { error: 'اختار العطر.' };
    if (author.length < 2 || author.length > 60) return { error: 'الاسم من 2 لـ 60 حرف.' };
    if (!(Number.isInteger(rating) && rating >= 1 && rating <= 5)) return { error: 'التقييم من 1 لـ 5 نجوم.' };
    if (body.length > 1000) return { error: 'الرأي لحد 1000 حرف.' };
    return { row: { product_id: f.product_id, author_name: author, rating, body, status: 'approved', source: 'admin' } };
  }

  const helpers = { reviewFromForm };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, toast, dateTime, register, go, route } = root.RoohAdmin;
  const field = (label, el) => h('label', {}, label, el);
  const stars = n => '★'.repeat(n) + '☆'.repeat(5 - n);

  register({
    id: 'reviews', title: 'التقييمات', icon: '★',
    async render(page, [arg]) {
      if (arg === 'new') return newReview(page);
      const reviews = await api('product_reviews?select=*,products(name)&order=created_at.desc&limit=300');
      const ids = [...new Set(reviews.map(r => r.order_id).filter(Boolean))];
      const orders = ids.length ? await api(`orders?select=id,order_number&id=in.(${ids.join(',')})`) : [];
      const orderNumber = new Map(orders.map(o => [o.id, o.order_number]));
      const filter = ['pending', 'approved', 'hidden', 'all'].includes(arg) ? arg : (reviews.some(r => r.status === 'pending') ? 'pending' : 'all');
      const shown = filter === 'all' ? reviews : reviews.filter(r => r.status === filter);
      const count = s => reviews.filter(r => r.status === s).length;

      const setStatus = async (review, status, button) => {
        button.disabled = true;
        try { await api(`product_reviews?id=eq.${review.id}`, { method: 'PATCH', body: { status } }); toast(status === 'approved' ? 'التقييم ظهر في صفحة العطر.' : 'التقييم اتخبى.'); route(); }
        catch (e) { toast(e.message, 'error'); button.disabled = false; }
      };
      const remove = async (review, button) => {
        if (!root.confirm('هتمسح التقييم ده نهائي، والعميل مش هيقدر يقيّم نفس العطر من نفس الطلب تاني. لو عايز تخفيه بس، اختار "خبّي". متأكد؟')) return;
        button.disabled = true;
        try { await api(`product_reviews?id=eq.${review.id}`, { method: 'DELETE' }); toast('التقييم اتمسح.'); route(); }
        catch (e) { toast(e.message, 'error'); button.disabled = false; }
      };

      const filterSelect = h('select', { 'aria-label': 'عرض' }, [['pending', 'مستني موافقتك'], ['approved', 'ظاهر'], ['hidden', 'مخفي'], ['all', 'الكل']].map(([id, label]) =>
        h('option', { value: id, selected: filter === id }, `${label} (${id === 'all' ? reviews.length : count(id)})`)));
      filterSelect.addEventListener('change', () => go(`#reviews/${filterSelect.value}`));
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'التقييمات'), filterSelect, h('a', { class: 'btn primary small', href: '#reviews/new' }, 'إضافة تقييم')),
        h('p', { class: 'muted' }, 'العميل اللي عنده حساب بيقيّم العطر من صفحة حسابه بعد ما الطلب يتسلّم. مفيش تقييم بيظهر في صفحة العطر غير لما توافق عليه.'),
        shown.length ? h('div', { class: 'stack' }, shown.map(r => {
          const [tone, label] = STATUS[r.status] || STATUS.pending;
          const actions = h('div', { class: 'row-actions' });
          if (r.status !== 'approved') { const b = h('button', { class: 'btn primary small', type: 'button' }, 'وافق واظهر'); b.addEventListener('click', () => setStatus(r, 'approved', b)); actions.append(b); }
          if (r.status !== 'hidden') { const b = h('button', { class: 'btn ghost small', type: 'button' }, 'خبّي'); b.addEventListener('click', () => setStatus(r, 'hidden', b)); actions.append(b); }
          const del = h('button', { class: 'btn ghost danger small', type: 'button' }, 'امسح');
          del.addEventListener('click', () => remove(r, del));
          actions.append(del);
          const order = r.order_id && orderNumber.get(r.order_id);
          return h('article', { class: 'panel glass review-item' },
            h('div', { class: 'row' },
              h('div', { class: 'grow' }, h('strong', {}, r.products?.name || 'عطر اتمسح'), h('div', { class: 'review-stars', 'aria-label': `${r.rating} من 5` }, stars(r.rating))),
              h('span', { class: `pill ${tone}` }, label)),
            r.body ? h('p', { class: 'review-text' }, r.body) : h('p', { class: 'muted small' }, 'من غير كلام، نجوم بس.'),
            h('p', { class: 'muted small' }, r.author_name, ' · ', r.source === 'customer' ? 'عميل اشترى العطر' : 'اتضاف من اللوحة', ' · ', dateTime(r.created_at),
              order ? [' · ', h('a', { href: `#orders/${r.order_id}`, dir: 'ltr' }, order)] : null),
            actions);
        })) : (filter === 'pending' ? h('p', { class: 'empty' }, 'مفيش تقييمات مستنية موافقتك.') : root.RoohAdmin.emptyState('مفيش تقييمات هنا. لو عميل قالك رأيه برّه الموقع، تقدر تضيفه.', '#reviews/new', 'إضافة تقييم')),
      );
    },
  });

  async function newReview(page) {
    const products = await api('products?select=id,name&name=not.like.__system_*&order=name');
    const f = {
      product_id: h('select', { required: true }, h('option', { value: '' }, 'اختار العطر'), products.map(p => h('option', { value: p.id }, p.name))),
      author_name: h('input', { maxlength: '60', required: true, placeholder: 'مثلًا: سارة' }),
      rating: h('select', {}, [5, 4, 3, 2, 1].map(n => h('option', { value: String(n) }, `${stars(n)} (${n})`))),
      body: h('textarea', { rows: 4, maxlength: '1000', placeholder: 'رأي العميل زي ما وصلك' }),
    };
    const error = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn primary', type: 'submit' }, 'إضافة وإظهار');
    const form = h('form', { class: 'stack' },
      h('section', { class: 'panel glass' },
        h('div', { class: 'form-grid' }, field('العطر', f.product_id), field('اسم العميل', f.author_name), field('التقييم', f.rating)),
        field('الرأي', f.body),
        h('p', { class: 'muted small' }, 'التقييم اللي بتضيفه بيظهر على طول، ومن غير علامة "اشترى العطر".')),
      h('div', { class: 'sticky-save glass' }, error, h('a', { class: 'btn ghost', href: '#reviews' }, 'رجوع'), save));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const { row, error: problem } = reviewFromForm(Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])));
      error.textContent = problem || '';
      if (problem) return;
      save.disabled = true;
      try { await api('product_reviews', { method: 'POST', body: row }); toast('التقييم اتضاف وظهر في صفحة العطر.'); go('#reviews/approved'); }
      catch (e) { error.textContent = e.message; save.disabled = false; }
    });
    page.append(h('div', { class: 'page-head' }, h('h1', {}, 'إضافة تقييم')), form);
  }
})(typeof window === 'undefined' ? null : window);
