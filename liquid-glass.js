// Liquid glass: real edge refraction for floating surfaces (storefront and admin).
// A per-element SVG displacement map bends the backdrop near the edges like a lens.
// Chromium only (backdrop-filter: url() is ignored elsewhere): other browsers keep
// their frosted CSS, because html.cool-liquid gates every liquid rule.
// Usage: window.RoohLiquidGlass.mount('.selector-a, .selector-b')
(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const lensMapCache = new Map();
  let lensDefs = null;
  let lensCount = 0;

  function supportsLiquidGlass() {
    const brands = navigator.userAgentData?.brands || [];
    const isChromium = brands.some(b => /Chromium/i.test(b.brand));
    const lowTransparency = window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches;
    const lowMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const lowCpu = typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 2;
    return isChromium && !lowTransparency && !lowMotion && !lowCpu && CSS.supports('backdrop-filter', 'url(#a)');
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
    // Layout size, not getBoundingClientRect: floating rails animate with scale transforms
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    if (width < 8 || height < 8) return;
    const style = getComputedStyle(el);
    const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, width / 2, height / 2);
    const bezel = Math.min(36, Math.max(12, Math.min(width, height) * 0.2));
    const image = filter.firstChild;
    image.setAttribute('href', buildLensMap(width, height, radius, bezel));
    image.setAttribute('width', String(width));
    image.setAttribute('height', String(height));
    filter.lastChild.setAttribute('scale', String(Math.round(bezel * 1.9)));
    el.style.setProperty('--cool-lens', `url(#${filter.id})`);
  }

  const lensResizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(entries => entries.forEach(entry => updateLens(entry.target)))
    : { observe() {} };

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

  function mount(selector) {
    if (!selector || !supportsLiquidGlass()) return;
    document.documentElement.classList.add('cool-liquid');
    const scan = () => document.querySelectorAll(selector).forEach(mountLens);
    scan();
    // Only re-scan when added elements actually match or contain target chrome (ignores product grid updates)
    let timer = 0;
    new MutationObserver(mutations => {
      const relevant = mutations.some(m => Array.from(m.addedNodes).some(
        n => n.nodeType === 1 && (n.matches?.(selector) || n.querySelector?.(selector)),
      ));
      if (!relevant || timer) return;
      timer = setTimeout(() => {
        timer = 0;
        scan();
      }, 120);
    }).observe(document.body, { childList: true, subtree: true });
  }

  window.RoohLiquidGlass = { mount };
})();
