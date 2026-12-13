const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { NAV_GROUPS, groupNavSections } = require('../admin/core.js');

const ALL_VISIBLE_SECTIONS = [
  { id: 'dashboard', title: 'الرئيسية' },
  { id: 'orders', title: 'الطلبات', roles: ['packer', 'support'] },
  { id: 'customers', title: 'العملاء', roles: ['support'] },
  { id: 'coupons', title: 'الكوبونات' },
  { id: 'offers', title: 'العروض' },
  { id: 'content', title: 'محتوى المتجر' },
  { id: 'reviews', title: 'التقييمات' },
  { id: 'reports', title: 'التقارير' },
  { id: 'traffic', title: 'الزيارات والنشاط' },
  { id: 'ads', title: 'الإعلانات' },
  { id: 'users', title: 'الفريق والسجل' },
  { id: 'settings', title: 'الإعدادات' },
  { id: 'products', title: 'المنتجات والأحجام' },
  { id: 'brands', title: 'البراندات' },
];

test('groupNavSections organizes admin sections into logical categories regardless of script order', () => {
  const groups = groupNavSections(ALL_VISIBLE_SECTIONS);
  assert.deepEqual(
    groups.map(g => ({ id: g.id, label: g.label, items: g.sections.map(s => s.id) })),
    [
      { id: 'overview', label: '', items: ['dashboard'] },
      { id: 'sales', label: 'المبيعات والعملاء', items: ['orders', 'customers', 'reviews'] },
      { id: 'catalog', label: 'الكتالوج والمخزون', items: ['products', 'brands'] },
      { id: 'marketing', label: 'التسويق والمتجر', items: ['offers', 'coupons', 'content'] },
      { id: 'analytics', label: 'التحليلات', items: ['reports', 'ads', 'traffic'] },
      { id: 'admin', label: 'الإدارة والإعدادات', items: ['users', 'settings'] },
    ],
  );
});

test('groupNavSections omits empty categories for restricted roles', () => {
  const packerOnly = groupNavSections([
    { id: 'orders', title: 'الطلبات', roles: ['packer', 'support'] },
  ]);
  assert.deepEqual(
    packerOnly.map(g => ({ id: g.id, label: g.label, items: g.sections.map(s => s.id) })),
    [{ id: 'sales', label: 'المبيعات والعملاء', items: ['orders'] }],
  );

  const supportOnly = groupNavSections([
    { id: 'orders', title: 'الطلبات', roles: ['packer', 'support'] },
    { id: 'customers', title: 'العملاء', roles: ['support'] },
  ]);
  assert.deepEqual(
    supportOnly.map(g => ({ id: g.id, label: g.label, items: g.sections.map(s => s.id) })),
    [{ id: 'sales', label: 'المبيعات والعملاء', items: ['orders', 'customers'] }],
  );

  assert.deepEqual(groupNavSections([]), []);
  assert.deepEqual(groupNavSections(null), []);
});

test('groupNavSections deduplicates sections and puts unrecognized ones in fallback category', () => {
  const groups = groupNavSections([
    { id: 'settings', title: 'الإعدادات' },
    { id: 'settings', title: 'الإعدادات مكرر' },
    { id: 'experimental', title: 'تجريبي' },
  ]);
  assert.deepEqual(
    groups.map(g => ({ id: g.id, label: g.label, items: g.sections.map(s => s.id) })),
    [
      { id: 'admin', label: 'الإدارة والإعدادات', items: ['settings'] },
      { id: 'other', label: 'أخرى', items: ['experimental'] },
    ],
  );
});

test('every non-hidden section registered in admin/*.js belongs to a named NAV_GROUPS category', () => {
  const adminDir = path.join(__dirname, '..', 'admin');
  const configuredIds = new Set(NAV_GROUPS.flatMap(g => g.items));
  const visibleOnDisk = [];

  for (const name of fs.readdirSync(adminDir)) {
    if (!name.endsWith('.js')) continue;
    const source = fs.readFileSync(path.join(adminDir, name), 'utf8');
    const blocks = source.split(/register\(\s*\{/).slice(1);
    for (const block of blocks) {
      const head = block.split(/\brender\s*\(/)[0] || block.slice(0, 260);
      const idMatch = head.match(/\bid\s*:\s*['"]([a-z0-9_-]+)['"]/i);
      const isHidden = /\bhidden\s*:\s*true\b/.test(head);
      if (idMatch && !isHidden) visibleOnDisk.push(idMatch[1]);
    }
  }

  assert.ok(visibleOnDisk.length >= 13);
  const uncategorized = visibleOnDisk.filter(id => !configuredIds.has(id));
  assert.deepEqual(uncategorized, []);
});
