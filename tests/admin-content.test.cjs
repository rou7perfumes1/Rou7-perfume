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
