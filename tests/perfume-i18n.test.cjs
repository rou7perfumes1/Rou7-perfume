const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'perfume-i18n.js'), 'utf8'), { window });
const { getLocalizedProduct, translateDesc } = window.PerfumeI18n;
const id = '87f7e3c3-7263-4212-8cde-c13ac928e4b1';

test('saved copy and notes take priority over a known fragrance description', () => {
  const description = 'وصف المتجر الجديد لهذا العطر بنفحة قهوة دافئة.';
  const product = { id, name: 'ساكورا', notes: description, top_notes: 'قهوة' };
  const shown = getLocalizedProduct(product, 'ar');
  assert.equal(shown.desc, description);
  assert.equal(shown.top_notes, 'قهوة');
  assert.equal(translateDesc(description, 'ar', id, product.name), description);
});

test('packed catalog metadata uses the saved description and can clear a note', () => {
  const product = {
    id,
    notes: JSON.stringify({ desc: 'New cedar and coffee fragrance.', desc_en: 'An older description.', top_notes: null }),
  };
  const shown = getLocalizedProduct(product, 'en');
  assert.equal(shown.desc, 'New cedar and coffee fragrance.');
  assert.equal(shown.top_notes, '');
});

test('English mode strips Arabic product subtitle and translates mixed Arabic tokens inside *_en notes and desc_en', () => {
  const mixed = {
    id: '5643bd83-8f44-45b8-adc4-ff480a7581c8',
    name: 'بلاك كفالير ايميرالد',
    latin: 'Black Cavalier Emerald',
    notes: JSON.stringify({
      desc_en: 'عطر فاخر ومميز، يفتتح بنفحات منعشة من برغموت منعش',
      top_notes_en: 'سيترون, Calabrian bergamot, برتقال صقلي',
      middle_notes_en: 'لافندر, White floral, Warm spices',
      base_notes_en: 'Ambrox, لبان, Guaiac wood',
    }),
  };
  const en = getLocalizedProduct(mixed, 'en');
  assert.equal(en.name, 'Black Cavalier Emerald');
  assert.equal(en.sub, '');
  assert.doesNotMatch(en.top_notes, /[\u0600-\u06FF]/);
  assert.doesNotMatch(en.middle_notes, /[\u0600-\u06FF]/);
  assert.doesNotMatch(en.base_notes, /[\u0600-\u06FF]/);
  assert.match(en.top_notes, /Citron.*Calabrian bergamot.*Sicilian Orange/);
  assert.match(en.middle_notes, /Lavender.*White floral.*Warm spices/);
  assert.match(en.base_notes, /Ambrox.*Frankincense.*Guaiac wood/);
  assert.doesNotMatch(en.desc, /[\u0600-\u06FF]/);
});
