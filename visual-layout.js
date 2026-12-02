(() => {
  'use strict';

  const scopes = '[data-store-section], .site-header, .site-footer, .whatsapp-float';
  const eligible = 'h1,h2,h3,h4,h5,p,span,strong,b,em,small,label,button,a,img,svg,figure,figcaption,input,textarea,select,li,section,nav,header,footer,div[class]';
  const textTags = 'h1,h2,h3,h4,h5,p,span,strong,b,em,small,label,button,a,figcaption,li';
  const device = () => matchMedia('(max-width: 720px)').matches ? 'mobile' : 'desktop';
  const limit = (value, min, max) => typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : undefined;
  const color = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
  const address = (value, type) => {
    if (typeof value !== 'string' || !value.trim() || value.length > 1000 || /[\x00-\x20\\]/.test(value.trim()) || value.startsWith('//')) return undefined;
    try {
      const url = new URL(value.trim(), 'https://rou7.invalid/');
      if (url.protocol === 'https:' || (type === 'link' && ['tel:', 'mailto:'].includes(url.protocol))) return value.trim();
    } catch { /* Skip invalid addresses. */ }
    return undefined;
  };
  const localized = (value, size) => {
    const result = {};
    for (const lang of ['ar', 'en']) if (typeof value?.[lang] === 'string') result[lang] = value[lang].slice(0, size);
    return Object.keys(result).length ? result : undefined;
  };

  function normalize(raw) {
    const result = {};
    if (!raw || typeof raw !== 'object') return result;
    for (const [key, value] of Object.entries(raw)) {
      if (!/^[a-z0-9][-a-z0-9_.:@/]{0,259}$/i.test(key) || !value || typeof value !== 'object') continue;
      const item = {};
      const set = (name, v) => { if (v !== undefined) item[name] = v; };
      set('text', localized(value.text, 2400));
      set('alt', localized(value.alt, 240));
      set('source', address(value.source, 'image'));
      set('link', address(value.link, 'link'));
      set('color', color(value.color));
      set('background', color(value.background));
      set('radius', limit(value.radius, 0, 100));
      if (['start', 'center', 'end'].includes(value.align)) item.align = value.align;
      for (const size of ['desktop', 'mobile']) {
        const original = value[size];
        const box = {};
        for (const [prop, min, max] of [['x', -1600, 1600], ['y', -2400, 2400], ['width', 12, 1440], ['height', 12, 1440], ['font', 8, 200]]) {
          const number = limit(original?.[prop], min, max);
          if (number !== undefined) box[prop] = number;
        }
        if (Object.keys(box).length) item[size] = box;
      }
      if (Object.keys(item).length) result[key] = item;
    }
    return result;
  }

  const safeId = value => typeof value === 'string' && /^[a-z0-9_.-]{1,76}$/i.test(value) ? value : '';
  const productId = link => {
    try { return safeId(new URL(link, location.href).searchParams.get('id')); } catch { return ''; }
  };

  function keyFor(element) {
    if (!(element instanceof Element) || !element.matches(eligible) || element.closest('[data-visual-tools]')) return null;
    const scope = element.closest(scopes);
    if (!scope) return null;
    const name = safeId(scope.dataset.storeSection) || (scope.matches('.site-header') ? 'header' : scope.matches('.site-footer') ? 'footer' : 'chat');
    if (scope === element) return name;

    let anchor = scope;
    let prefix = name;
    const card = element.closest('[data-product-id]');
    if (card && safeId(card.dataset.productId)) {
      anchor = card;
      prefix += '/card:' + card.dataset.productId;
    } else if (name === 'product-details' && element.matches('#prodHeroImage,#prodMainTitle,#prodLatinTitle,#prodDescriptionText')) {
      const id = productId(location.href);
      if (id) prefix += '/sku:' + id;
    } else if (name === 'home' && element.matches('#hstageTitle,#hstageBottleImg')) {
      const id = productId(document.querySelector('#hstageBottleLink')?.getAttribute('href'));
      if (id) prefix += '/slide:' + id;
    }

    const path = [];
    for (let node = element; node && node !== anchor; node = node.parentElement) {
      const id = safeId(node.id);
      if (id && !card) {
        path.unshift('@' + id);
        break;
      }
      const tag = node.localName;
      const siblings = [...node.parentElement.children].filter(sibling => sibling.localName === tag);
      path.unshift(tag + ':' + siblings.indexOf(node));
    }
    return [prefix, ...path].join('/');
  }

  function find(element) {
    const start = element?.closest?.('svg') || element;
    for (let node = start; node instanceof Element; node = node.parentElement) {
      if (node.closest('[data-visual-tools]')) return null;
      const key = keyFor(node);
      if (key) return { key, node };
    }
    return null;
  }

  function textNode(element) {
    if (!element.matches(textTags) || element.closest('[id*="Price"],[class*="price"],[class*="stock"],#checkoutPageItems,#cartCount,#drawerCount')) return null;
    const previous = labels.get(element);
    return previous?.parentNode === element ? previous : [...element.childNodes].find(node => node.nodeType === 3 && node.textContent.trim()) || null;
  }

  let records = {};
  let locale = 'ar';
  let editing = false;
  let queued = false;
  let watching = false;
  const painted = new Map();
  const labels = new WeakMap();

  function assign(memory, name, next, get, set) {
    const old = memory[name];
    const current = get();
    if (next === undefined) {
      if (old && current === old.applied) set(old.base);
      delete memory[name];
      return;
    }
    const base = old && current === old.applied ? old.base : current;
    if (current !== next) set(next);
    memory[name] = { base, applied: get() };
  }

  function paint(el, entry) {
    const memory = painted.get(el) || {};
    const box = entry?.[device()];
    const style = (name, next) => {
      const get = () => JSON.stringify([el.style.getPropertyValue(name), el.style.getPropertyPriority(name)]);
      assign(memory, name, next === undefined ? undefined : JSON.stringify([next, 'important']), get, value => {
        const [property, priority] = JSON.parse(value);
        if (property) el.style.setProperty(name, property, priority);
        else el.style.removeProperty(name);
      });
    };
    const attr = (name, next) => assign(memory, name, next, () => el.getAttribute(name),
      value => value == null ? el.removeAttribute(name) : el.setAttribute(name, value));
    const offset = box && (box.x !== undefined || box.y !== undefined) ? `${box.x || 0}px ${box.y || 0}px` : undefined;
    const sized = box?.width !== undefined || box?.height !== undefined;
    style('display', (offset || sized) && (memory.display || getComputedStyle(el).display === 'inline') ? 'inline-block' : undefined);
    style('translate', offset);
    style('inline-size', box?.width === undefined ? undefined : box.width + 'px');
    style('block-size', box?.height === undefined ? undefined : box.height + 'px');
    style('font-size', box?.font === undefined ? undefined : box.font + 'px');
    style('color', entry?.color);
    style('background-color', entry?.background);
    style('border-radius', entry?.radius === undefined ? undefined : entry.radius + 'px');
    style('text-align', entry?.align);
    if (el.matches('img')) {
      attr('src', entry?.source);
      attr('srcset', entry?.source ? '' : undefined);
      attr('alt', entry?.alt?.[locale]);
    }
    if (el.matches('a[href]')) attr('href', entry?.link);
    const label = textNode(el);
    if (label) {
      labels.set(el, label);
      assign(memory, 'text', entry?.text?.[locale], () => label.nodeValue, value => { label.nodeValue = value; });
    }
    if (Object.keys(memory).length) painted.set(el, memory);
    else painted.delete(el);
  }

  function scan() {
    queued = false;
    const still = new Set();
    if (Object.keys(records).length) {
      for (const el of document.querySelectorAll(eligible)) {
        const key = keyFor(el);
        if (key && Object.hasOwn(records, key)) {
          still.add(el);
          paint(el, records[key]);
        }
      }
    }
    for (const el of painted.keys()) {
      if (!el.isConnected) painted.delete(el);
      else if (!still.has(el)) paint(el, undefined);
    }
  }

  function queue() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(scan);
  }

  function watch() {
    if (watching || !document.body) return;
    watching = true;
    new MutationObserver(events => {
      if ((painted.size || Object.keys(records).length) && events.some(event => {
        const node = event.target instanceof Element ? event.target : event.target.parentElement;
        return node && !node.closest('[data-visual-tools]');
      })) queue();
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['src', 'href'] });
    matchMedia('(max-width: 720px)').addEventListener('change', queue);
  }

  window.Rou7VisualLayout = {
    normalize, keyFor, find, textNode, address, device,
    use(value, language) {
      if (!editing) records = normalize(value);
      locale = language === 'en' ? 'en' : 'ar';
      watch();
      queue();
    },
    start(value, language) {
      editing = true;
      records = value;
      this.use(value, language);
    },
    change(key, value, node) {
      if (value && Object.keys(value).length) records[key] = value;
      else delete records[key];
      if (node?.isConnected) paint(node, records[key]);
      else queue();
    }
  };
})();
