// ============================================================================
// ROU7 PERFUME — COOL THEME 1 Storefront Controller (store-cool-theme.js)
// Preserves strict CSP (no inline/eval), RTL/LTR i18n, and XSS-safe DOM updates.
// ============================================================================
(() => {
  'use strict';

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const MENU_COPY = { ar: 'القائمة', en: 'Menu' };

  let heroObserver = null;
  let gridObserver = null;
  let pdpTitleObserver = null;
  let langObserver = null;
  let cartObserver = null;

  const ALLOWED_BG_MODES = new Set(['caustics', 'mist', 'contours', 'aurora']);

  function getActiveBgMode() {
    try {
      const mode = new URLSearchParams(window.location.search).get('bg') || '';
      return ALLOWED_BG_MODES.has(mode) ? mode : '';
    } catch (_) {
      return '';
    }
  }

  const activeBgMode = getActiveBgMode();

  function getLang() {
    return document.documentElement.lang === 'en' ? 'en' : 'ar';
  }

  function mountCreativeBackground() {
    if (!activeBgMode) return;
    document.documentElement.dataset.coolBg = activeBgMode;

    if (activeBgMode === 'mist' || activeBgMode === 'contours') {
      if (document.getElementById('coolBgStage')) return;
      const stage = document.createElement('div');
      stage.id = 'coolBgStage';
      stage.className = 'cool-bg-stage';
      stage.setAttribute('aria-hidden', 'true');

      if (activeBgMode === 'mist') {
        const canvas = document.createElement('canvas');
        canvas.className = 'cool-bg-canvas';
        stage.appendChild(canvas);
        document.body.prepend(stage);

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const particles = Array.from({ length: 58 }, (_, i) => ({
          x: ((i * 73) % 100) / 100,
          y: ((i * 37) % 100) / 100,
          r: 1.4 + (i % 4) * 1.1,
          vy: 0.00018 + (i % 5) * 0.00007,
          vx: ((i % 2 === 0 ? 1 : -1) * (0.00004 + (i % 3) * 0.00002)),
          tone: i % 5 === 0 ? 'rgba(110, 231, 183, 0.55)' : i % 3 === 0 ? 'rgba(19, 94, 86, 0.24)' : 'rgba(255, 255, 255, 0.72)',
          alpha: 0.35 + (i % 4) * 0.14,
        }));

        const resizeCanvas = () => {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          canvas.width = Math.floor(window.innerWidth * dpr);
          canvas.height = Math.floor(window.innerHeight * dpr);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        resizeCanvas();
        window.addEventListener('resize', resizeCanvas, { passive: true });

        const drawFrame = animate => {
          const w = window.innerWidth;
          const h = window.innerHeight;
          ctx.clearRect(0, 0, w, h);
          for (const p of particles) {
            if (animate) {
              p.y -= p.vy * 14;
              p.x += p.vx * 14;
              if (p.y < -0.04) p.y = 1.04;
              if (p.x < -0.04) p.x = 1.04;
              if (p.x > 1.04) p.x = -0.04;
            }
            const px = p.x * w;
            const py = p.y * h;
            const grad = ctx.createRadialGradient(px, py, 0, px, py, p.r * 5);
            grad.addColorStop(0, p.tone);
            grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.globalAlpha = p.alpha;
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(px, py, p.r * 5, 0, Math.PI * 2);
            ctx.fill();
          }
          // Browsers pause rAF in hidden tabs, so this single loop resumes on its own
          if (animate) {
            window.requestAnimationFrame(() => drawFrame(true));
          }
        };
        drawFrame(!prefersReducedMotion);
      } else if (activeBgMode === 'contours') {
        const svgNs = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(svgNs, 'svg');
        svg.setAttribute('viewBox', '0 0 1440 900');
        svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
        svg.classList.add('cool-bg-svg');

        const curves = [
          'M-80 210 C 260 90, 520 340, 860 190 S 1290 80, 1520 220',
          'M-80 280 C 280 150, 540 390, 880 250 S 1310 140, 1520 290',
          'M-80 350 C 300 210, 560 440, 900 310 S 1330 200, 1520 360',
          'M-80 430 C 320 290, 580 510, 920 380 S 1340 270, 1520 430',
          'M-80 620 C 300 490, 620 730, 960 580 S 1330 480, 1520 640',
          'M-80 700 C 320 570, 640 810, 980 660 S 1340 560, 1520 710',
          'M-80 780 C 340 650, 660 890, 1000 740 S 1350 640, 1520 790',
        ];
        curves.forEach((d, idx) => {
          const p = document.createElementNS(svgNs, 'path');
          p.setAttribute('d', d);
          p.setAttribute('fill', 'none');
          p.setAttribute('stroke', idx % 2 === 0 ? '#135E56' : '#26302E');
          p.setAttribute('stroke-width', '1.15');
          p.setAttribute('stroke-opacity', idx % 2 === 0 ? '0.13' : '0.075');
          svg.appendChild(p);
        });

        [[1180, 220, 210], [1180, 220, 275], [260, 690, 190], [260, 690, 250]].forEach(([cx, cy, r], i) => {
          const c = document.createElementNS(svgNs, 'circle');
          c.setAttribute('cx', String(cx));
          c.setAttribute('cy', String(cy));
          c.setAttribute('r', String(r));
          c.setAttribute('fill', 'none');
          c.setAttribute('stroke', i % 2 === 0 ? '#135E56' : '#26302E');
          c.setAttribute('stroke-width', '1');
          c.setAttribute('stroke-opacity', '0.09');
          c.setAttribute('stroke-dasharray', i % 2 === 0 ? '6 8' : 'none');
          svg.appendChild(c);
        });

        stage.appendChild(svg);
        document.body.prepend(stage);
      }
    }
  }

  function spawnRipple(targetEl, event) {
    if (!targetEl || prefersReducedMotion) return;
    const rect = targetEl.getBoundingClientRect();
    const x = event && typeof event.clientX === 'number' && event.clientX > 0
      ? event.clientX - rect.left
      : rect.width / 2;
    const y = event && typeof event.clientY === 'number' && event.clientY > 0
      ? event.clientY - rect.top
      : rect.height / 2;
    const ripple = document.createElement('span');
    ripple.className = 'cool-ripple';
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    targetEl.appendChild(ripple);
    window.setTimeout(() => ripple.remove(), 580);
  }

  // ── Masked Word (AR) / Char (EN) Display Title Reveal ─────────────────────
  function animateHeadingMask(headingEl, observer) {
    if (!headingEl || prefersReducedMotion) return;
    // Skip elements containing styled inline markup so we never flatten nested spans
    if (headingEl.querySelector('em, bdi, a')) return;

    const label = String(headingEl.textContent || '').replace(/\s+/g, ' ').trim();
    if (!label || label === '...') return;

    const prevRendered = headingEl.dataset.coolMaskedText;
    if (prevRendered === label && headingEl.querySelector('.cool-title-mask')) return;

    const frag = document.createDocumentFragment();

    // Split by words in both languages: keeps Arabic ligatures intact and screen readers reading whole words
    label.split(' ').forEach((word, wordIdx) => {
      if (wordIdx > 0) frag.appendChild(document.createTextNode(' '));
      const mask = document.createElement('span');
      mask.className = 'cool-title-mask';
      const token = document.createElement('span');
      token.className = 'cool-title-token';
      token.textContent = word;
      token.style.setProperty('--cool-token-delay', `${Math.min(wordIdx, 7) * 28}ms`);
      mask.appendChild(token);
      frag.appendChild(mask);
    });

    headingEl.dataset.coolMaskedText = label;
    headingEl.replaceChildren(frag);
    if (observer && typeof observer.takeRecords === 'function') {
      observer.takeRecords();
    }
  }

  // ── Stagger Product Cards with Subtle Blur-Dissolve ───────────────────────
  function animateProductGrid(gridEl, observer) {
    if (!gridEl || prefersReducedMotion) return;
    const cards = Array.from(gridEl.querySelectorAll('.product-card'));
    if (!cards.length) return;

    cards.forEach((card, idx) => {
      card.classList.remove('cool-stagger-in');
      void card.offsetWidth;
      card.style.setProperty('--cool-stagger', `${Math.min(idx, 6) * 32}ms`);
      card.classList.add('cool-stagger-in');
    });

    if (observer && typeof observer.takeRecords === 'function') {
      observer.takeRecords();
    }
  }

  function createMenuSvg(paths = ['M4 7h16', 'M4 12h16', 'M4 17h11'], className = 'cool-trigger-menu') {
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '17');
    svg.setAttribute('height', '17');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', className);

    paths.forEach(d => {
      const p = document.createElementNS(svgNs, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    });
    return svg;
  }

  // ── Morph Top Header into a Vertical Side Rail on Scroll ─────────────────
  // The rail mirrors the header: "Menu" on top, then the header's own icons stacked below.
  // Each rail icon forwards its click to the real header control, so behavior stays in one place.
  // On mobile the rail becomes a floating button that unfolds these icons upward.
  const RAIL_ITEMS = [
    { key: 'menu', selector: '#menuToggle' }, // mobile only: desktop already has the "Menu" trigger
    { key: 'search', selector: '#searchToggle' },
    { key: 'cart', selector: '#cartToggle' },
    { key: 'account', selector: '.account-header-link' },
    { key: 'lang', selector: '#langToggle' },
  ];

  function mountSideRail() {
    const menuToggle = document.getElementById('menuToggle');
    const siteHeader = document.querySelector('.site-header');
    if (!menuToggle || !siteHeader || document.getElementById('coolSideRail')) return;

    const rail = document.createElement('nav');
    rail.id = 'coolSideRail';
    rail.className = 'cool-side-rail';
    rail.setAttribute('aria-label', MENU_COPY[getLang()]);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'coolSideTrigger';
    btn.className = 'cool-side-trigger';
    btn.setAttribute('aria-label', MENU_COPY[getLang()]);
    btn.setAttribute('aria-controls', 'mobileMenu');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.appendChild(createMenuSvg());
    btn.appendChild(createMenuSvg(['M7 7h.01', 'M17 7h.01', 'M7 17h.01', 'M17 17h.01'], 'cool-trigger-dots'));
    btn.appendChild(createMenuSvg(['M6 6l12 12', 'M18 6 6 18'], 'cool-trigger-close'));
    const labelSpan = document.createElement('span');
    labelSpan.id = 'coolSideTriggerLabel';
    labelSpan.textContent = MENU_COPY[getLang()];
    btn.appendChild(labelSpan);

    const isMobile = () => window.matchMedia('(max-width: 760px)').matches;
    const setOpen = open => {
      rail.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', String(open));
    };
    btn.addEventListener('click', event => {
      spawnRipple(btn, event);
      if (isMobile()) setOpen(!rail.classList.contains('is-open'));
      else menuToggle.click();
    });
    document.addEventListener('click', event => {
      if (!rail.contains(event.target)) setOpen(false);
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') setOpen(false);
    });
    rail.appendChild(btn);

    const icons = document.createElement('div');
    icons.className = 'cool-rail-icons';
    RAIL_ITEMS.forEach(({ key, selector }, idx) => {
      const source = siteHeader.querySelector(selector);
      const svg = source && source.querySelector('svg');
      if (!svg) return;
      const isLink = source.tagName === 'A';
      const item = document.createElement(isLink ? 'a' : 'button');
      if (isLink) item.href = source.getAttribute('href');
      else item.type = 'button';
      item.className = 'cool-rail-item';
      item.dataset.railKey = key;
      item.style.setProperty('--cool-rail-i', String(idx + 1));
      item.setAttribute('aria-label', source.getAttribute('aria-label') || key);
      const icon = svg.cloneNode(true);
      icon.setAttribute('aria-hidden', 'true');
      icon.removeAttribute('width');
      icon.removeAttribute('height');
      item.appendChild(icon);
      if (key === 'cart') {
        const badge = document.createElement('span');
        badge.id = 'coolSideBadge';
        badge.className = 'cool-side-badge';
        item.appendChild(badge);
      }
      if (!isLink) {
        item.addEventListener('click', event => {
          // Stop here so outside-click handlers don't instantly close what the header control opens
          event.stopPropagation();
          spawnRipple(item, event);
          setOpen(false);
          // Mobile header scrolls with the page, so bring it into view before opening its search bar
          if (key === 'search' && isMobile()) window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
          source.click();
        });
      }
      icons.appendChild(item);
    });
    rail.appendChild(icons);
    document.body.appendChild(rail);

    let ticking = false;
    let isCompact = false;
    const syncNavScrollState = () => {
      ticking = false;
      const searchOpen = Boolean(document.querySelector('#searchBar.open, #productHeaderSearch.open'));
      const y = window.scrollY || window.pageYOffset || 0;
      const nextCompact = searchOpen ? false : (isCompact ? y > 24 : y > 76);
      if (nextCompact !== isCompact) {
        isCompact = nextCompact;
        document.documentElement.classList.toggle('cool-nav-compact', isCompact);
        if (!isCompact) setOpen(false);
      }
    };

    const scheduleSync = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(syncNavScrollState);
    };

    window.addEventListener('scroll', scheduleSync, { passive: true });
    document.getElementById('searchToggle')?.addEventListener('click', () => {
      window.setTimeout(syncNavScrollState, 30);
    });
    syncNavScrollState();
  }

  function syncCartBadge() {
    const sourceCountEl = document.getElementById('cartCount');
    const val = sourceCountEl ? String(sourceCountEl.textContent || '0').trim() : '0';
    const badge = document.getElementById('coolSideBadge');
    if (!badge) return;
    badge.textContent = val;
    badge.hidden = val === '0' || val === '٠' || val === '';
  }

  function observeCartCount() {
    syncCartBadge();
    const sourceCountEl = document.getElementById('cartCount');
    if (!sourceCountEl) return;
    cartObserver = new MutationObserver(syncCartBadge);
    cartObserver.observe(sourceCountEl, { characterData: true, childList: true, subtree: true });
  }

  function syncRailLanguage() {
    const lang = getLang();
    const rail = document.getElementById('coolSideRail');
    if (!rail) return;
    rail.setAttribute('aria-label', MENU_COPY[lang]);
    document.getElementById('coolSideTrigger')?.setAttribute('aria-label', MENU_COPY[lang]);
    const label = document.getElementById('coolSideTriggerLabel');
    if (label) label.textContent = MENU_COPY[lang];
    // Header controls get relabelled by the app on language change; copy their labels over
    const header = document.querySelector('.site-header');
    rail.querySelectorAll('.cool-rail-item').forEach(item => {
      const def = RAIL_ITEMS.find(entry => entry.key === item.dataset.railKey);
      const source = def && header && header.querySelector(def.selector);
      if (source && source.getAttribute('aria-label')) item.setAttribute('aria-label', source.getAttribute('aria-label'));
    });
  }

  function observeStoreDynamicRegions() {
    // 1. Observe #heroProduct so slide transitions animate the hero stage cleanly
    const heroHost = document.getElementById('heroProduct');
    if (heroHost) {
      let lastTitle = '';
      const inspectHero = () => {
        if (prefersReducedMotion) return;
        const titleEl = document.getElementById('hstageTitle');
        if (!titleEl) return;
        const text = String(titleEl.textContent || '').trim();
        if (text && (text !== lastTitle || !titleEl.querySelector('.cool-title-mask'))) {
          lastTitle = text;
          animateHeadingMask(titleEl, heroObserver);
        }
      };
      inspectHero();
      heroObserver = new MutationObserver(mutations => {
        if (mutations.some(m => m.addedNodes.length > 0)) {
          inspectHero();
        }
      });
      heroObserver.observe(heroHost, { childList: true, subtree: true });
    }

    // 2. Observe #productGrid for initial load & filter transitions
    const productGrid = document.getElementById('productGrid');
    if (productGrid) {
      animateProductGrid(productGrid, null);
      gridObserver = new MutationObserver(mutations => {
        if (mutations.some(m => m.addedNodes.length > 0)) {
          animateProductGrid(productGrid, gridObserver);
        }
      });
      gridObserver.observe(productGrid, { childList: true });
    }

    // 3. Observe #prodMainTitle on PDP for masked title reveal once loaded
    const pdpTitle = document.getElementById('prodMainTitle');
    if (pdpTitle) {
      animateHeadingMask(pdpTitle, null);
      pdpTitleObserver = new MutationObserver(mutations => {
        if (mutations.some(m => m.addedNodes.length > 0 || m.type === 'characterData')) {
          animateHeadingMask(pdpTitle, pdpTitleObserver);
        }
      });
      pdpTitleObserver.observe(pdpTitle, { childList: true, characterData: true, subtree: true });
    }

    // 4. Observe filter/brand/sort interaction -> gentle blur-dissolve cue
    document.querySelectorAll('.collection .filters .filter').forEach(btn => {
      btn.addEventListener('click', event => {
        spawnRipple(btn, event);
        if (!prefersReducedMotion && productGrid) {
          productGrid.classList.remove('cool-view-enter');
          void productGrid.offsetWidth;
          productGrid.classList.add('cool-view-enter');
        }
      });
    });

    // 5. Sync language changes into the side rail
    langObserver = new MutationObserver(() => {
      syncRailLanguage();
    });
    langObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['lang', 'dir'],
    });
  }

  // ── Liquid glass: real edge refraction on floating surfaces ──────────────
  // A per-element SVG displacement map bends the backdrop near the edges like a lens.
  // Chromium only (backdrop-filter: url() is ignored elsewhere): other browsers keep
  // the frosted CSS, so html.cool-liquid gates every liquid rule.
  const LIQUID_SELECTOR = [
    '.site-header',
    '#coolSideRail',
    '.hero-editorial-stage',
    '.cart-drawer',
    'dialog.store-menu',
    '.sticky-mobile-buy-bar',
  ].join(',');
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const lensMapCache = new Map();
  let lensDefs = null;
  let lensCount = 0;

  function supportsLiquidGlass() {
    const brands = navigator.userAgentData?.brands || [];
    const isChromium = brands.some(b => /Chromium/i.test(b.brand));
    const lowTransparency = window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches;
    return isChromium && !lowTransparency && CSS.supports('backdrop-filter', 'url(#a)');
  }

  // Normals of a rounded rect, strongest at the rim and fading to zero `bezel` px inside.
  // R/G encode the x/y push (128 = none). Built at reduced size; feImage stretches it.
  function buildLensMap(width, height, radius, bezel) {
    const step = Math.max(1, Math.ceil(Math.max(width, height) / 360));
    const w = Math.max(2, Math.round(width / step));
    const h = Math.max(2, Math.round(height / step));
    const r = radius / step;
    const b = Math.max(1, bezel / step);
    const key = `${w}x${h}r${Math.round(r)}b${Math.round(b)}`;
    if (lensMapCache.has(key)) return lensMapCache.get(key);

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(w, h);
    const px = image.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const cx = Math.min(Math.max(x, r), w - r);
        const cy = Math.min(Math.max(y, r), h - r);
        const dx = x - cx;
        const dy = y - cy;
        let dist;
        let nx = 0;
        let ny = 0;
        if (dx || dy) {
          const len = Math.hypot(dx, dy);
          dist = r - len;
          nx = dx / len;
          ny = dy / len;
        } else {
          const left = x, right = w - 1 - x, top = y, bottom = h - 1 - y;
          dist = Math.min(left, right, top, bottom);
          if (dist === left) nx = -1;
          else if (dist === right) nx = 1;
          else if (dist === top) ny = -1;
          else ny = 1;
        }
        const t = dist >= 0 && dist < b ? 1 - dist / b : 0;
        const k = t * t;
        const i = (y * w + x) * 4;
        px[i] = 128 - nx * k * 127;
        px[i + 1] = 128 - ny * k * 127;
        px[i + 2] = 128;
        px[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    const url = canvas.toDataURL();
    lensMapCache.set(key, url);
    return url;
  }

  function updateLens(el) {
    const filter = el._coolLens;
    if (!filter) return;
    // Layout size, not getBoundingClientRect: the rail animates with scale transforms
    const rect = { width: el.offsetWidth, height: el.offsetHeight };
    if (rect.width < 8 || rect.height < 8) return;
    const style = getComputedStyle(el);
    const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, rect.width / 2, rect.height / 2);
    const bezel = Math.min(36, Math.max(12, Math.min(rect.width, rect.height) * 0.2));
    const image = filter.firstChild;
    image.setAttribute('href', buildLensMap(rect.width, rect.height, radius, bezel));
    image.setAttribute('width', String(rect.width));
    image.setAttribute('height', String(rect.height));
    filter.lastChild.setAttribute('scale', String(Math.round(bezel * 1.9)));
    el.style.setProperty('--cool-lens', `url(#${filter.id})`);
  }

  function mountLens(el) {
    if (el._coolLens) return;
    if (!lensDefs) {
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
      svg.style.position = 'absolute';
      lensDefs = document.createElementNS(SVG_NS, 'defs');
      svg.appendChild(lensDefs);
      document.body.appendChild(svg);
    }
    const filter = document.createElementNS(SVG_NS, 'filter');
    filter.id = `coolLens${++lensCount}`;
    filter.setAttribute('x', '0');
    filter.setAttribute('y', '0');
    filter.setAttribute('width', '100%');
    filter.setAttribute('height', '100%');
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    const image = document.createElementNS(SVG_NS, 'feImage');
    image.setAttribute('x', '0');
    image.setAttribute('y', '0');
    image.setAttribute('preserveAspectRatio', 'none');
    image.setAttribute('result', 'map');
    const displace = document.createElementNS(SVG_NS, 'feDisplacementMap');
    displace.setAttribute('in', 'SourceGraphic');
    displace.setAttribute('in2', 'map');
    displace.setAttribute('xChannelSelector', 'R');
    displace.setAttribute('yChannelSelector', 'G');
    filter.append(image, displace);
    lensDefs.appendChild(filter);
    el._coolLens = filter;
    updateLens(el);
    lensResizeObserver.observe(el);
  }

  const lensResizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(entries => entries.forEach(entry => updateLens(entry.target)))
    : { observe() {} };

  function mountLiquidGlass() {
    if (!supportsLiquidGlass()) return;
    document.documentElement.classList.add('cool-liquid');
    const scan = () => document.querySelectorAll(LIQUID_SELECTOR).forEach(mountLens);
    scan();
    // The hero, drawer and buy bar render later from app/product scripts
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        scan();
      });
    }).observe(document.body, { childList: true, subtree: true });
  }

  function init() {
    mountCreativeBackground();
    mountSideRail();
    mountLiquidGlass();
    observeCartCount();
    observeStoreDynamicRegions();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
