// Product reviews (public.product_reviews). Customers review a perfume from a delivered order in their account;
// while "guest reviews" is on, anyone can review a perfume from its page (submit_guest_review); the admin can add reviews too. The product page (get_product_reviews) shows approved ones only.
(function (root) {
  'use strict';
  const STATUS = { pending: ['warn', 'مستني موافقتك'], approved: ['delivered', 'ظاهر'], hidden: ['off', 'مخفي'] };

  // Admin form values -> row, or an Arabic message saying what is wrong.
  // product_id 'store' = a review of the store, shown on the homepage; it needs at least one photo there.
  function reviewFromForm(f, media = []) {
    const author = String(f.author_name || '').trim();
    const rating = Number(f.rating);
    const body = String(f.body || '').trim();
    if (!f.product_id) return { error: 'اختار العطر.' };
    if (author.length < 2 || author.length > 60) return { error: 'الاسم من 2 لـ 60 حرف.' };
    if (!(Number.isInteger(rating) && rating >= 1 && rating <= 5)) return { error: 'التقييم من 1 لـ 5 نجوم.' };
    if (body.length > 1000) return { error: 'الرأي لحد 1000 حرف.' };
    if (media.length > 5) return { error: 'لحد 5 صور.' };
    if (f.product_id === 'store' && !media.length) return { error: 'رأي المتجر محتاج صورة (سكرين شوت الرسالة مثلًا).' };
    return { row: { product_id: f.product_id === 'store' ? null : f.product_id, author_name: author, rating, body, status: 'approved', source: 'admin', media } };
  }

  // Hidden reviews and reviews of the store (no perfume) are left out of the numbers.
  const counted = reviews => reviews.filter(r => r.product_id && r.status !== 'hidden' && r.rating >= 1 && r.rating <= 5);
  const avg = list => list.length ? Math.round((list.reduce((sum, r) => sum + r.rating, 0) / list.length) * 10) / 10 : null;

  function ratingStats(reviews) {
    const list = counted(reviews);
    const dist = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    for (const r of list) dist[r.rating] += 1;
    return { count: list.length, avg: avg(list), dist };
  }

  // Each reviewed perfume with its average, best first; low = under 3.5 stars.
  const LOW = 3.5;
  function productRatings(reviews) {
    const by = new Map();
    for (const r of counted(reviews)) {
      if (!r.product_id) continue;
      const row = by.get(r.product_id) || { id: r.product_id, name: r.products?.name || 'عطر اتمسح', image: r.products?.image_url || '', list: [] };
      row.list.push(r);
      by.set(r.product_id, row);
    }
    return [...by.values()].map(({ list, ...p }) => ({ ...p, avg: avg(list), count: list.length, low: avg(list) < LOW }))
      .sort((a, b) => b.avg - a.avg || b.count - a.count || a.name.localeCompare(b.name, 'ar'));
  }

  const helpers = { reviewFromForm, ratingStats, productRatings };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, toast, dateTime, register, go, route, imageUrl, loadAnnouncements, saveAnnouncements } = root.RoohAdmin;
  const SOURCE = { customer: 'عميل اشترى العطر', guest: 'زائر من غير حساب', admin: 'اتضاف من اللوحة' };
  const field = (label, el) => h('label', {}, label, el);
  const stars = n => '★'.repeat(n) + '☆'.repeat(5 - n);
  // Files shipped with the site start with "/"; uploads (admin and customer) are paths in the review-media bucket.
  const mediaUrl = path => (String(path).startsWith('/') ? path
    : `${SUPABASE_URL}/storage/v1/object/public/review-media/${String(path).split('/').map(encodeURIComponent).join('/')}`);
  const mediaRow = r => (Array.isArray(r.media) && r.media.length ? h('div', { class: 'review-media' }, r.media.filter(m => m?.path).map(m =>
    h('a', { href: mediaUrl(m.path), target: '_blank', rel: 'noopener', class: 'review-media-item' },
      m.type === 'video' ? h('video', { src: mediaUrl(m.path), preload: 'metadata', muted: true }) : h('img', { src: mediaUrl(m.path), alt: 'صورة من العميل', loading: 'lazy' })))) : null);

  register({
    id: 'reviews', title: 'التقييمات', icon: '★',
    async render(page, [arg]) {
      if (arg === 'new') return newReview(page);
      const [reviews, settings] = await Promise.all([
        api('product_reviews?select=*,products(name,image_url)&order=created_at.desc&limit=300'),
        loadAnnouncements(),
      ]);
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

      const card = r => {
        const [tone, label] = STATUS[r.status] || STATUS.pending;
        const actions = h('div', { class: 'row-actions' });
        if (r.status !== 'approved') { const b = h('button', { class: 'btn primary small', type: 'button' }, 'وافق واظهر'); b.addEventListener('click', () => setStatus(r, 'approved', b)); actions.append(b); }
        if (r.status !== 'hidden') { const b = h('button', { class: 'btn ghost small', type: 'button' }, 'خبّي'); b.addEventListener('click', () => setStatus(r, 'hidden', b)); actions.append(b); }
        const del = h('button', { class: 'btn ghost danger small', type: 'button' }, 'امسح');
        del.addEventListener('click', () => remove(r, del));
        actions.append(del);
        return h('article', { class: 'panel glass review-item' }, reviewHead(r, tone, label), reviewBody(r), reviewMeta(r), actions);
      };
      const reviewHead = (r, tone, label) => h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('strong', {}, r.product_id ? (r.products?.name || 'عطر اتمسح') : 'رأي عن المتجر'), h('div', { class: `review-stars${r.rating <= 2 ? ' bad' : ''}`, 'aria-label': `${r.rating} من 5` }, stars(r.rating))),
        h('span', { class: `pill ${tone}` }, label));
      const reviewBody = r => [r.body ? h('p', { class: 'review-text' }, r.body) : h('p', { class: 'muted small' }, 'من غير كلام، نجوم بس.'), mediaRow(r)];
      const reviewMeta = r => {
        const order = r.order_id && orderNumber.get(r.order_id);
        return h('p', { class: 'muted small' }, r.author_name, ' · ', SOURCE[r.source] || SOURCE.admin, ' · ', dateTime(r.created_at),
          order ? [' · ', h('a', { href: `#orders/${r.order_id}`, dir: 'ltr' }, order)] : null);
      };

      // Narrowing on top of the status: one star count, or one perfume. Both clear with a second press.
      let stars_ = 0, product = '';
      const body = h('div', { class: 'stack' });
      const stats = ratingStats(reviews);
      const ranked = productRatings(reviews);
      const distBox = h('div', { class: 'dist' });
      const rankBox = h('div', { class: 'rank' });
      function drawSide() {
        distBox.replaceChildren(...[5, 4, 3, 2, 1].map(n => {
          const b = h('button', { type: 'button', class: `dist-row${n <= 2 ? ' bad' : ''}`, 'aria-pressed': String(stars_ === n), 'aria-label': `${n} نجوم: ${stats.dist[n]}` },
            h('span', {}, `${n} ★`), h('span', { class: 'dist-track' }, h('i')), h('b', {}, stats.dist[n]));
          b.querySelector('i').style.inlineSize = `${stats.count ? Math.round((stats.dist[n] / stats.count) * 100) : 0}%`;
          b.addEventListener('click', () => { stars_ = stars_ === n ? 0 : n; drawSide(); draw(); });
          return b;
        }));
        rankBox.replaceChildren(...ranked.map(p => {
          const src = imageUrl(p.image);
          const b = h('button', { type: 'button', class: `rank-row${p.low ? ' low' : ''}`, 'aria-pressed': String(product === p.id) },
            h('span', { class: 'receipt-pic' }, src ? h('img', { src, alt: '', loading: 'lazy' }) : h('span', { class: 'seller-none' })),
            h('span', { class: 'grow' }, p.name), h('b', {}, `${p.avg} ★`), h('small', { class: 'muted' }, `${p.count}`));
          b.addEventListener('click', () => { product = product === p.id ? '' : p.id; drawSide(); draw(); });
          return b;
        }));
      }

      // Pending reviews one at a time: approve or hide, and the next one comes up without a reload. A / H on the keyboard.
      function queue(list) {
        let at = 0;
        const box = h('section', { class: 'review-queue', 'aria-live': 'polite' });
        const show = () => {
          const r = list[at];
          if (!r) { box.replaceChildren(h('p', { class: 'empty' }, 'خلّصت كل التقييمات المستنية.')); return; }
          const act = async (status, button) => {
            button.disabled = true;
            try {
              await api(`product_reviews?id=eq.${r.id}`, { method: 'PATCH', body: { status } });
              r.status = status;
              toast(status === 'approved' ? 'التقييم ظهر في صفحة العطر.' : 'التقييم اتخبى.');
              at += 1; show();
            } catch (e) { toast(e.message, 'error'); button.disabled = false; }
          };
          const yes = h('button', { class: 'btn primary', type: 'button', 'aria-keyshortcuts': 'A' }, 'وافق واظهر', h('kbd', {}, 'A'));
          const no = h('button', { class: 'btn ghost', type: 'button', 'aria-keyshortcuts': 'H' }, 'خبّي', h('kbd', {}, 'H'));
          yes.addEventListener('click', () => act('approved', yes));
          no.addEventListener('click', () => act('hidden', no));
          box.replaceChildren(h('p', { class: 'muted small' }, `${at + 1} من ${list.length} مستنيين`),
            h('article', { class: 'panel glass review-item queue-card' }, reviewHead(r, ...STATUS.pending), reviewBody(r), reviewMeta(r)),
            h('div', { class: 'queue-actions' }, yes, no));
          box.yes = yes; box.no = no;
        };
        const keys = event => {
          if (!document.body.contains(box)) { root.removeEventListener('keydown', keys); return; }
          if (event.target.closest?.('input, textarea, select') || event.ctrlKey || event.metaKey || event.altKey) return;
          const k = event.key.toLowerCase();
          if (k === 'a' && box.yes && !box.yes.disabled) { event.preventDefault(); box.yes.click(); }
          if (k === 'h' && box.no && !box.no.disabled) { event.preventDefault(); box.no.click(); }
        };
        root.addEventListener('keydown', keys);
        show();
        return box;
      }

      function draw() {
        const list = shown.filter(r => (!stars_ || r.rating === stars_) && (!product || r.product_id === product));
        if (filter === 'pending' && !stars_ && !product && list.length) { body.replaceChildren(queue(list)); return; }
        body.replaceChildren(list.length ? h('div', { class: 'stack' }, list.map(card))
          : (filter === 'pending' ? h('p', { class: 'empty' }, 'مفيش تقييمات مستنية موافقتك.') : root.RoohAdmin.emptyState('مفيش تقييمات هنا. لو عميل قالك رأيه برّه الموقع، تقدر تضيفه.', '#reviews/new', 'إضافة تقييم')));
      }
      drawSide();
      draw();

      const chips = h('div', { class: 'status-chips', role: 'group', 'aria-label': 'عرض' }, [['pending', 'مستني موافقتك'], ['approved', 'ظاهر'], ['hidden', 'مخفي'], ['all', 'الكل']].map(([id, label]) =>
        h('button', { type: 'button', class: 'status-chip', 'aria-pressed': String(filter === id), onclick: () => go(`#reviews/${id}`) }, label, h('b', {}, id === 'all' ? reviews.length : count(id)))));
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'التقييمات'), h('a', { class: 'btn primary small', href: '#reviews/new' }, 'إضافة تقييم')),
        stats.count ? h('section', { class: 'review-summary' },
          h('div', { class: 'panel glass score' },
            h('div', { class: 'score-big' }, h('b', {}, stats.avg), h('span', { class: 'review-stars' }, stars(Math.round(stats.avg))), h('small', { class: 'muted' }, `${stats.count} تقييم`)),
            distBox),
          ranked.length ? h('div', { class: 'panel glass' }, h('h2', {}, 'العطور بالتقييم'), rankBox) : null) : '',
        guestSwitch(settings),
        chips,
        h('p', { class: 'muted small' }, 'العميل اللي عنده حساب بيقيّم العطر من صفحة حسابه بعد ما الطلب يتسلّم. مفيش تقييم بيظهر في صفحة العطر غير لما توافق عليه. المخفي مش بيدخل في المتوسط.'),
        body,
      );
    },
  });

  // Store setting guest_reviews_open: anyone can send stars and words from a perfume page, no account needed.
  // They still wait here for approval; the database allows 3 an hour per visitor and no links.
  function guestSwitch(settings) {
    const box = h('input', { type: 'checkbox', checked: settings.guest_reviews_open === true });
    const note = h('small', { class: 'muted' }, box.checked
      ? 'مفتوح: أي حد يقدر يكتب رأيه من صفحة العطر من غير حساب. الرأي بيستنى موافقتك.'
      : 'مقفول: التقييم بس للعميل اللي عنده حساب وطلبه اتسلّم.');
    box.addEventListener('change', async () => {
      box.disabled = true;
      try {
        await saveAnnouncements({ guest_reviews_open: box.checked });
        toast(box.checked ? 'الزوار يقدروا يكتبوا رأيهم دلوقتي.' : 'تقييم الزوار اتقفل.');
        route();
      } catch (e) { box.checked = !box.checked; box.disabled = false; toast(e.message, 'error'); }
    });
    return h('label', { class: 'panel glass guest-switch' }, box, h('span', { class: 'grow' }, h('strong', {}, 'تقييم من غير حساب'), note));
  }

  async function newReview(page) {
    const products = await api('products?select=id,name&name=not.like.__system_*&order=name');
    const f = {
      product_id: h('select', { required: true }, h('option', { value: '' }, 'اختار العطر'), h('option', { value: 'store' }, 'رأي عن المتجر (يظهر في الصفحة الرئيسية)'), products.map(p => h('option', { value: p.id }, p.name))),
      author_name: h('input', { maxlength: '60', required: true, placeholder: 'مثلًا: سارة' }),
      rating: h('select', {}, [5, 4, 3, 2, 1].map(n => h('option', { value: String(n) }, `${stars(n)} (${n})`))),
      body: h('textarea', { rows: 4, maxlength: '1000', placeholder: 'رأي العميل زي ما وصلك' }),
    };
    const files = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true });
    const error = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn primary', type: 'submit' }, 'إضافة وإظهار');
    const form = h('form', { class: 'stack' },
      h('section', { class: 'panel glass' },
        h('div', { class: 'form-grid' }, field('العطر', f.product_id), field('اسم العميل', f.author_name), field('التقييم', f.rating)),
        field('الرأي', f.body),
        field('صور (سكرين شوت الرسالة أو صورة العطر عند العميل، لحد 5)', files),
        h('p', { class: 'muted small' }, 'التقييم اللي بتضيفه بيظهر على طول، ومن غير علامة "اشترى العطر". أي تقييم بصور بيظهر كمان في "آراء عملائنا" في الصفحة الرئيسية. خبّي أسماء العملاء وصورهم وأرقامهم قبل ما ترفع.')),
      h('div', { class: 'sticky-save glass' }, error, h('a', { class: 'btn ghost', href: '#reviews' }, 'رجوع'), save));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const values = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value]));
      const picked = [...files.files];
      const check = reviewFromForm(values, picked.map(() => ({})));
      error.textContent = check.error || '';
      if (check.error) return;
      save.disabled = true;
      try {
        const media = [];
        for (const file of picked) {
          const bmp = await createImageBitmap(file);
          const link = await root.RoohAdmin.uploadImage(file, 'review', 'review-media');
          media.push({ path: link.slice(link.lastIndexOf('/') + 1), type: 'image', w: bmp.width, h: bmp.height });
          bmp.close();
        }
        const { row } = reviewFromForm(values, media);
        await api('product_reviews', { method: 'POST', body: row }); toast(row.product_id ? 'التقييم اتضاف وظهر في صفحة العطر.' : 'الرأي اتضاف وظهر في الصفحة الرئيسية.'); go('#reviews/approved'); }
      catch (e) { error.textContent = e.message; save.disabled = false; }
    });
    page.append(h('div', { class: 'page-head' }, h('h1', {}, 'إضافة تقييم')), form);
  }
})(typeof window === 'undefined' ? null : window);
