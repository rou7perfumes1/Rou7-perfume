(() => {
  const menu = document.querySelector('#mobileMenu');
  const toggle = document.querySelector('#menuToggle');
  const strip = document.querySelector('#storeBenefits');
  if (!menu || !toggle || !strip) return;

  const shop = '/shop';
  const sections = [
    ['home', 'الرئيسية', 'Home', 'index.html'],
    ['men', 'رجالي', 'Men', shop + '?category=men#collection'],
    ['women', 'نسائي', 'Women', shop + '?category=women#collection'],
    ['unisex', 'للجنسين', 'Unisex', shop + '?category=unisex#collection'],
    ['decants', 'تقسيمات', 'Decants', shop + '?category=decants#collection'],
    ['newest', 'أحدث الإصدارات', 'Latest Release', shop + '?sort=newest#collection'],
    ['bestsellers', 'الأكثر مبيعًا', 'Best Sellers', shop + '?sort=bestsellers#collection'],
    ['brands', 'البراندات', 'Brands', '/brands'],
    ['products', 'كل المنتجات', 'All Products', shop + '#collection'],
    ['reviews', 'آراء العملاء', 'Customer reviews', 'index.html#customerReviews'],
    ['about', 'من نحن', 'About us', '/about'],
  ];
  const shortcuts = [
    ['account', 'تسجيل الدخول / إنشاء حساب', 'Login / Register', 'account.html'],
    ['track', 'تتبّع طلبك', 'Track your order', 'index.html#tracking'],
    ['request', 'طلب توفير عطر', 'Request a scent', 'index.html#customPerfumeSection'],
    ['policies', 'سياسات المتجر', 'Store policies', '/policies'],
  ];
  const benefits = [
    ['original', 'منتجات أصلية ١٠٠٪', '100% Original Products', '<path d="M12 2.7 20 6v5.5c0 4.1-2.9 7.7-8 9.8-5.1-2.1-8-5.7-8-9.8V6l8-3.3Z"/><path d="m8.5 12 2.4 2.4 4.6-4.6"/>'],
    ['prices', 'أفضل الأسعار', 'Best Prices', '<path d="M3.5 4h8l9 9-7.5 7.5-9.5-9.5V4Z"/><circle cx="8" cy="8.5" r="1.2"/>'],
    ['cash', 'الدفع عند الاستلام', 'Cash on Delivery', '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.2"/><path d="M6.5 12h.1m10.8 0h.1"/>'],
    ['fast', 'توصيل سريع', 'Fast Delivery', '<path d="M4 6h10v10H7m7-7h3.5l3 3.5V16h-2m-9 0h5M2 10h5m-4 3h4"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>'],
  ];
  const copy = {
    menu: ['القائمة', 'Menu'],
    close: ['إغلاق القائمة', 'Close menu'],
    search: ['بحث', 'Search'],
    placeholder: ['ابحث عن عطر…', 'Search fragrances…'],
    closeSearch: ['إغلاق البحث', 'Close search'],
    cart: ['سلة التسوق', 'Shopping bag'],
    benefits: ['مزايا التسوق من رُوح', 'Shopping with Rou7'],
    language: ['English', 'العربية'],
  };
  for (const [key, ar, en] of [...sections, ...shortcuts, ...benefits]) copy[key] = [ar, en];

  const link = ([key, ar, , href]) => `<a href="${href.replace(/&/g, '&amp;')}"${key === 'track' ? ' data-open-tracking' : ''}${key === 'account' ? ' data-account-link="mobile"' : ''}>
    <span data-navigation-copy="${key}">${ar}</span>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
  </a>`;
  menu.innerHTML = `
    <header class="store-menu-header">
      <h2 id="mobileMenuTitle" data-navigation-copy="menu">القائمة</h2>
      <button class="store-menu-close" type="button" data-close-menu data-navigation-label="close" aria-label="إغلاق القائمة" autofocus>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
    </header>
    <nav class="store-menu-links" aria-labelledby="mobileMenuTitle">
      ${sections.map(link).join('')}
    </nav>
    <div class="store-menu-shortcuts">
      ${shortcuts.map(link).join('')}
      <button type="button" id="mobileLangToggle"><span id="mobileLangText" data-navigation-copy="language">English</span></button>
    </div>`;
  strip.innerHTML = benefits.map(([key, ar, , icon]) => `
    <li><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg><span data-navigation-copy="${key}">${ar}</span></li>`).join('');

  function closeMenu() {
    if (menu.open) menu.close();
  }

  toggle.addEventListener('click', () => {
    if (menu.open) return;
    menu.showModal();
    toggle.setAttribute('aria-expanded', 'true');
    document.documentElement.classList.add('store-menu-open');
  });
  menu.addEventListener('click', event => {
    if (event.target === menu || event.target.closest('a, [data-close-menu]')) closeMenu();
  });
  menu.addEventListener('close', () => {
    toggle.setAttribute('aria-expanded', 'false');
    document.documentElement.classList.remove('store-menu-open');
  });
  window.matchMedia('(max-width: 760px)').addEventListener('change', closeMenu);

  const productSearch = document.querySelector('#productHeaderSearch');
  if (productSearch) {
    const searchToggle = document.querySelector('#searchToggle');
    const searchInput = productSearch.elements.q;
    function showSearch(open) {
      productSearch.classList.toggle('open', open);
      searchToggle.setAttribute('aria-expanded', String(open));
      if (open) searchInput.focus();
    }
    searchToggle.addEventListener('click', () => showSearch(!productSearch.classList.contains('open')));
    productSearch.querySelector('[data-close-search]').addEventListener('click', () => {
      showSearch(false);
      searchToggle.focus();
    });
    productSearch.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        showSearch(false);
        searchToggle.focus();
      }
    });
    document.addEventListener('click', event => {
      if (!productSearch.contains(event.target) && !searchToggle.contains(event.target)) showSearch(false);
    });
    productSearch.addEventListener('submit', event => {
      event.preventDefault();
      const query = searchInput.value.trim();
      if (!query) return searchInput.focus();
      const href = shop + '?q=' + encodeURIComponent(query) + '#collection';
      const layout = window.Rou7StoreLayout;
      location.assign(layout?.previewHref(href, layout.preview()) || href);
    });
  }

  function setAccountBadge(count, isSignedIn) {
    const accountLink = menu.querySelector('[data-account-link="mobile"]');
    if (!accountLink) return;
    accountLink.classList?.toggle?.('is-signed-in', Boolean(isSignedIn));
    const numeric = Number.isFinite(Number(count)) ? Math.max(0, Math.trunc(Number(count))) : 0;
    let badge = accountLink.querySelector('.account-unread-badge');
    if (!isSignedIn || numeric <= 0) {
      if (badge) {
        if (typeof badge.remove === 'function') badge.remove();
        else if (badge.parentNode?.removeChild) badge.parentNode.removeChild(badge);
      }
      return;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'account-unread-badge';
      const chevron = accountLink.querySelector('svg');
      if (chevron && typeof accountLink.insertBefore === 'function') accountLink.insertBefore(badge, chevron);
      else accountLink.appendChild(badge);
    }
    badge.textContent = numeric > 99 ? '99+' : String(numeric);
  }

  function setLanguage(language) {
    const index = language === 'en' ? 1 : 0;
    for (const node of document.querySelectorAll('[data-navigation-copy]')) node.textContent = copy[node.dataset.navigationCopy][index];
    for (const node of document.querySelectorAll('[data-navigation-label]')) node.setAttribute('aria-label', copy[node.dataset.navigationLabel][index]);
    if (productSearch) productSearch.elements.q.placeholder = copy.placeholder[index];
  }
  window.RoohStoreNavigation = { closeMenu, setLanguage, setAccountBadge };

  const customerSession = window.RoohCustomerSession;
  if (customerSession && typeof customerSession.refreshAccountIndicator === 'function') {
    void customerSession.refreshAccountIndicator();
  } else if (customerSession && typeof customerSession.getUnreadCount === 'function') {
    Promise.resolve(customerSession.getUnreadCount())
      .then(count => setAccountBadge(count, count > 0))
      .catch(() => {});
  }
})();
