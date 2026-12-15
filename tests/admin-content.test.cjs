const assert = require('node:assert/strict');
const test = require('node:test');
const { contrast, pageMap, contentChecks, heroChanges } = require('../admin/content.js');

const pages = { home: { label: ['الرئيسية', 'Home'] }, shop: { label: ['المتجر', 'Shop'] } };
const defs = {
  home: [{ id: 'hero', label: ['الواجهة', 'Hero'], required: true, fields: [] },
    { id: 'story', label: ['الحكاية', 'Story'], fields: [{ key: 'title' }, { key: 'text' }] }],
  shop: [{ id: 'grid', label: ['العطور', 'Grid'], fields: [{ key: 'title' }] }],
};
const defsFor = id => defs[id];

test('content: contrast, page map, checks before publishing', () => {
  assert.equal(contrast('#000000', '#ffffff'), 21);
  assert.equal(contrast('#ffffff', '#ffffff'), 1);
  assert.equal(contrast('red', '#ffffff'), null);

  const draft = {
    pages: {
      home: { order: ['story', 'hero', 'gone'], sections: { story: { visible: false, title_ar: 'حكايتنا', title_en: '' }, hero: {} } },
      shop: { order: ['grid'], sections: { grid: { visible: true, title_en: 'All', title_ar: '' } } },
    },
    theme: { background: '#ffffff', ink: '#000000', accent: '#ffff00' },
  };
  assert.deepEqual(pageMap(draft, pages, defsFor).map(p => [p.id, p.label, p.hidden, p.sections.map(x => `${x.id}:${x.visible}`).join(',')]),
    [['home', 'الرئيسية', 1, 'story:false,hero:true'], ['shop', 'المتجر', 0, 'grid:true']]);

  const checks = contentChecks(draft, pages, defsFor, { background: '#e3d8c5' });
  assert.deepEqual(checks.oneLanguage, [{ page: 'الرئيسية', section: 'الحكاية', missing: 'en' }, { page: 'المتجر', section: 'العطور', missing: 'ar' }]);
  assert.deepEqual(checks.hidden, [{ page: 'الرئيسية', section: 'الحكاية' }]);
  assert.deepEqual(checks.colors.map(c => c.label), ['لون التمييز على الخلفية']);
});

test('heroChanges switches only the products whose hero state differs from the pick', () => {
  const products = [{ id: 1, is_featured: true }, { id: 2, is_featured: false }, { id: 3, is_featured: false }];
  assert.deepEqual(heroChanges(products, [2, 3]), [{ id: 1, is_featured: false }, { id: 2, is_featured: true }, { id: 3, is_featured: true }]);
  assert.deepEqual(heroChanges(products, ['1']), []);
});

test('store copy provides bilingual text for every built-in field and page-specific footer', () => {
  const { readFileSync } = require('node:fs');
  const { runInNewContext } = require('node:vm');
  const window = { RoohConstants: { DELIVERY_TERMS: {
    ar: { fee: 'التوصيل', timing: 'المواعيد', payment: 'الدفع' },
    en: { fee: 'Delivery fee', timing: 'Delivery timing', payment: 'Payment' },
  } } };
  runInNewContext(readFileSync(require.resolve('../store-layout.js'), 'utf8'), {
    window, location: { search: '' }, URLSearchParams,
  });
  const layout = window.Rou7StoreLayout;
  for (const [pageId, page] of Object.entries(layout.pages)) {
    for (const section of page.sections) {
      for (const field of section.fields) {
        for (const lang of ['ar', 'en']) {
          assert.ok(layout.defaultText(section.id, field, lang), `${pageId}/${section.id}/${field.key}_${lang}`);
        }
      }
    }
  }
  for (const lang of ['ar', 'en']) {
    for (const key of Object.keys(layout.sharedFields)) assert.ok(layout.sharedDefault(key, lang));
  }
  assert.equal(layout.sharedDefault('nav_home', 'ar'), 'الرئيسية');
  assert.equal(layout.sharedDefault('nav_home', 'en'), 'Home');
  assert.equal(layout.sharedDefault('footer_tagline', 'en', 'home'),
    'A scent that touches your depths.\nA fragrance like you, a memory that lasts.');
  assert.equal(layout.sharedDefault('footer_tagline', 'en', 'product'),
    'In every note a story, in every trace a memory.\nA scent crafted to resemble you.');
  const blanks = layout.normalize({ shared: { footer_tagline_ar: '' } });
  assert.equal(blanks.shared.footer_tagline_ar, '');
  assert.equal(blanks.pages.home.sections.collection.title_en, '');
});

test('section photos: only safe links are kept, and about/text sections carry photo settings', () => {
  const { readFileSync } = require('node:fs');
  const { runInNewContext } = require('node:vm');
  const window = { RoohConstants: { DELIVERY_TERMS: { ar: { fee: '', timing: '', payment: '' }, en: { fee: '', timing: '', payment: '' } } } };
  runInNewContext(readFileSync(require.resolve('../store-layout.js'), 'utf8'), { window, location: { search: '' }, URLSearchParams });
  const layout = window.Rou7StoreLayout;
  const supa = 'https://qnqawxaktgbxewhwiikr.supabase.co/storage/v1/object/public/products/content-1.webp';
  assert.equal(layout.imageSource(supa), supa);
  assert.equal(layout.imageSource('assets/products/nude-coral-png.webp'), 'assets/products/nude-coral-png.webp');
  for (const bad of ['javascript:alert(1)', 'http://x.test/a.png', 'https://x.test/a.png" onerror="x', '/etc/passwd', 42, null]) {
    assert.equal(layout.imageSource(bad), '', String(bad));
  }

  const about = layout.pages.about.sections.find(s => s.id === 'about-intro');
  assert.equal(about.image.src, 'assets/products/nude-coral-png.webp');
  const saved = layout.normalize({ pages: {
    about: { sections: { 'about-intro': { image: supa, image_fit: 'cover' } } },
    home: { extras: ['text-abc'], sections: { 'text-abc': { image: 'javascript:alert(1)', image_hidden: 'yes' } } },
  } });
  assert.deepEqual(
    (({ image, image_hidden, image_fit }) => ({ image, image_hidden, image_fit }))(saved.pages.about.sections['about-intro']),
    { image: supa, image_hidden: false, image_fit: 'cover' });
  assert.deepEqual(
    (({ image, image_hidden, image_fit }) => ({ image, image_hidden, image_fit }))(saved.pages.home.sections['text-abc']),
    { image: '', image_hidden: false, image_fit: 'contain' });
  assert.equal(layout.normalize({ pages: { about: { sections: { 'about-intro': { image_hidden: true } } } } }).pages.about.sections['about-intro'].image_hidden, true);
  assert.equal('image' in saved.pages.about.sections['about-story'], false);
});
