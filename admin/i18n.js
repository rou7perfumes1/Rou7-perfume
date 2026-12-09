// Admin language: Arabic is the source; English swaps every Arabic text the page shows for its entry in
// admin/i18n-en.js. Entries with {0}, {1}... match text built from templates; the parts in the gaps keep
// their value (names, numbers) and are translated too when they are themselves an entry.
(function (root) {
  'use strict';
  const KEY = 'rou7.admin.lang';
  const ARABIC = /[؀-ۿ]/;
  const EDGE = /^[\s·]+|[\s·]+$/g; // a leading "· " joins a text to the one before it

  function makeTranslator(dict) {
    const exact = new Map();
    const names = new Set(); // English names from the store's data keep their capitals
    const patterns = [];
    for (const [key, en] of Object.entries(dict || {})) {
      const ar = key.replace(EDGE, '');
      if (!/\{\d+\}/.test(ar)) { exact.set(ar, en.replace(EDGE, '')); continue; }
      const order = [];
      const source = ar.split(/(\{\d+\})/).map(part => {
        const slot = part.match(/^\{(\d+)\}$/);
        if (slot) { order.push(Number(slot[1])); return '([\\s\\S]*?)'; }
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }).join('');
      const fixed = ar.replace(/\{\d+\}/g, '');
      // A pattern that is only gaps would match anything.
      if (!fixed.trim()) continue;
      // "{0} من {1}": a short word between two gaps fits too much text, so its gaps must translate fully.
      const strict = /^\{\d+\}/.test(ar) && /\{\d+\}$/.test(ar) && (fixed.match(/[؀-ۿ]/g) || []).length <= 3;
      patterns.push({ re: new RegExp(`^${source}$`), order, en: en.replace(EDGE, ''), strict, weight: fixed.length });
    }
    patterns.sort((a, b) => b.weight - a.weight); // the most specific pattern wins

    function translate(text, depth = 0) {
      if (!text || !ARABIC.test(text) || depth > 3) return text;
      // Arrows and spaces around the text stay where they are.
      const [, lead, core, tail] = text.match(/^([\s←→↓↑·]*)([\s\S]*?)([\s←→↓↑·]*)$/);
      if (exact.has(core)) return lead + exact.get(core) + tail;
      for (const p of patterns) {
        const m = core.match(p.re);
        if (!m) continue;
        const values = [];
        p.order.forEach((slot, i) => {
          const raw = m[i + 1], done = translate(raw, depth + 1);
          // A translated label inside a sentence reads lower case ("7 orders in review"); names keep their case.
          const inside = !p.en.startsWith(`{${slot}}`);
          const isName = [...names].some(n => done.startsWith(n));
          values[slot] = inside && done !== raw && !isName && !/^(Bosta|Meta|Google|Facebook|Instagram|TikTok|WhatsApp|Telegram|EGP|Rou7)\b/.test(done)
            ? done.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase()) : done;
        });
        // A gap holds a value (a name, a number), never a whole Arabic sentence the entry did not cover.
        // A long, specific entry may carry a list of names in a gap.
        const room = p.strict ? 0 : p.weight >= 30 ? Infinity : 4;
        if (values.some(v => (v.match(/[؀-ۿ]+/g) || []).length > room)) continue;
        return lead + p.en.replace(/\{(\d+)\}/g, (_, n) => values[n] ?? '') + tail;
      }
      // Text joined from several parts (a · b, a، b): translate each part on its own.
      for (const sep of [' · ', '، ', ' - ']) {
        if (!core.includes(sep)) continue;
        const parts = core.split(sep);
        const done = parts.map(part => translate(part, depth + 1));
        if (done.some((part, i) => part !== parts[i])) return lead + done.join(sep === '، ' ? ', ' : sep) + tail;
      }
      return text;
    }
    // Names from the store's data (a perfume's English name, a brand's) join as exact entries.
    translate.addNames = pairs => {
      for (const [ar, en] of pairs) if (ar && en && ARABIC.test(ar) && !exact.has(ar.trim())) { exact.set(ar.trim(), en.trim()); names.add(en.trim()); }
    };
    return translate;
  }

  const helpers = { makeTranslator };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.document) return;

  // English unless this browser picked Arabic with the switch.
  let lang = 'en';
  try { lang = localStorage.getItem(KEY) === 'ar' ? 'ar' : 'en'; } catch (_) {}
  root.RoohAdminLang = lang;
  root.RoohAdminLocale = lang === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn';
  const doc = root.document;
  doc.documentElement.lang = lang;
  doc.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';

  function setLang(next) {
    try { localStorage.setItem(KEY, next); } catch (_) {}
    root.location.reload();
  }

  // The switch button sits in the top bar and on the sign-in card.
  function mountSwitch() {
    for (const box of doc.querySelectorAll('[data-lang-switch]')) {
      if (box.querySelector('button')) continue;
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'btn ghost small';
      b.lang = lang === 'en' ? 'ar' : 'en';
      b.textContent = lang === 'en' ? 'عربي' : 'English';
      b.setAttribute('data-no-i18n', '');
      b.addEventListener('click', () => setLang(lang === 'en' ? 'ar' : 'en'));
      box.append(b);
    }
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', mountSwitch); else mountSwitch();
  if (lang !== 'en') return;

  const translate = makeTranslator(root.RoohAdminEN || {});
  root.RoohAdminT = translate;
  // What the person typed stays as typed: field values are never touched, and textarea text is its value.
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT']);
  const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];

  function fixElement(el) {
    if (el.closest?.('[data-no-i18n]')) return;
    for (const a of ATTRS) {
      const v = el.getAttribute?.(a);
      if (v && ARABIC.test(v)) { const t = translate(v); if (t !== v) el.setAttribute(a, t); }
    }
  }
  function fixText(node) {
    const parent = node.parentElement;
    if (!parent || SKIP.has(parent.tagName) || parent.closest('[data-no-i18n],[contenteditable="true"]')) return;
    const v = node.nodeValue;
    if (!ARABIC.test(v)) return;
    const t = translate(v);
    if (t !== v) node.nodeValue = t;
  }
  function walk(rootNode) {
    if (rootNode.nodeType === 3) return fixText(rootNode);
    if (rootNode.nodeType !== 1 || SKIP.has(rootNode.tagName) && rootNode.tagName !== 'INPUT') return;
    fixElement(rootNode);
    const it = doc.createTreeWalker(rootNode, 5 /* elements and text */);
    for (let n = it.nextNode(); n; n = it.nextNode()) {
      if (n.nodeType === 3) fixText(n);
      else fixElement(n);
    }
  }

  const observer = new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'characterData') fixText(m.target);
      else if (m.type === 'attributes') fixElement(m.target);
      else for (const n of m.addedNodes) walk(n);
    }
  });
  function start() {
    walk(doc.body);
    doc.title = translate(doc.title);
    observer.observe(doc.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    new MutationObserver(() => { const t = translate(doc.title); if (t !== doc.title) doc.title = t; })
      .observe(doc.querySelector('title'), { childList: true });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
  root.RoohAdminAddNames = names => { translate.addNames(names); walk(doc.body); };

  // Confirm dialogs and alerts are text the page shows too.
  const nativeConfirm = root.confirm.bind(root), nativeAlert = root.alert.bind(root), nativePrompt = root.prompt.bind(root);
  root.confirm = msg => nativeConfirm(translate(String(msg)));
  root.alert = msg => nativeAlert(translate(String(msg)));
  root.prompt = (msg, def) => nativePrompt(translate(String(msg)), def);
})(typeof window === 'undefined' ? null : window);
