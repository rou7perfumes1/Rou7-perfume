// Lists every Arabic UI text in the admin sources (tests/admin-i18n.test.cjs checks each has English in admin/i18n-en.js).
// Template literals become patterns: each ${...} is {0}, {1}...
const fs = require('fs');
const path = require('path');
const repo = path.join(__dirname, '..');
const skip = new Set(['i18n-en.js', 'i18n.js']);
const files = fs.readdirSync(path.join(repo, 'admin')).filter(f => /\.(js|html)$/.test(f) && !skip.has(f))
  .map(f => path.join(repo, 'admin', f)).concat([path.join(repo, 'admin-auth.js')]);
const ar = /[؀-ۿ]/;
const found = new Set();

function scanTemplate(s, i) { // s[i] === '`'; returns [pattern, end]
  let text = '', n = 0;
  i++;
  while (i < s.length && s[i] !== '`') {
    if (s[i] === '\\') { text += s[i + 1]; i += 2; continue; }
    if (s[i] === '$' && s[i + 1] === '{') {
      let depth = 1; i += 2;
      while (i < s.length && depth) {
        if (s[i] === '/' && /[(,=:[!&|?{};]\s*$/.test(s.slice(Math.max(0, i - 6), i))) {
          let j = i + 1, cls = false;
          while (j < s.length && s[j] !== '\n' && (cls || s[j] !== '/')) { if (s[j] === '\\') j++; else if (s[j] === '[') cls = true; else if (s[j] === ']') cls = false; j++; }
          i = j + 1; continue;
        }
        if (s[i] === '`') { const [inner, end] = scanTemplate(s, i); if (ar.test(inner)) found.add(inner.trim()); i = end + 1; continue; }
        if (s[i] === "'" || s[i] === '"') { const q = s[i]; let j = i + 1, lit = ''; while (j < s.length && s[j] !== q) { if (s[j] === '\\') { lit += s[j + 1]; j += 2; continue; } lit += s[j++]; } if (ar.test(lit)) found.add(lit.trim()); i = j + 1; continue; }
        if (s[i] === '{') depth++;
        else if (s[i] === '}') depth--;
        i++;
      }
      text += `{${n++}}`;
      continue;
    }
    text += s[i++];
  }
  return [text, i];
}

for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  if (f.endsWith('.html')) {
    for (const m of s.matchAll(/>([^<>]+)</g)) if (ar.test(m[1])) found.add(m[1].trim());
    for (const m of s.matchAll(/(?:alt|aria-label|placeholder|title)="([^"]+)"/g)) if (ar.test(m[1])) found.add(m[1].trim());
    continue;
  }
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (c === '/' && s[i + 1] === '*') { i = s.indexOf('*/', i + 2) + 1; continue; }
    if (c === '/' && /[(,=:[!&|?{};]\s*$|return\s*$/.test(s.slice(Math.max(0, i - 12), i))) { // regex literal
      let j = i + 1, cls = false;
      while (j < s.length && s[j] !== '\n' && (cls || s[j] !== '/')) { if (s[j] === '\\') j++; else if (s[j] === '[') cls = true; else if (s[j] === ']') cls = false; j++; }
      i = j; continue;
    }
    if (c === '`') { const [t, end] = scanTemplate(s, i); if (ar.test(t)) found.add(t.trim()); i = end; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1, lit = '';
      while (j < s.length && s[j] !== c && s[j] !== '\n') { if (s[j] === '\\') { lit += s[j + 1]; j += 2; continue; } lit += s[j++]; }
      if (ar.test(lit)) found.add(lit.trim());
      i = j;
    }
  }
}
function adminArabicTexts() {
  return [...found].filter(x => x && !/\n|=>|function |\bconst /.test(x) && x.length < 400).sort();
}
module.exports = { adminArabicTexts };
if (require.main === module) console.log(adminArabicTexts().join('\n'));
