const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const { makeTranslator } = require('../admin/i18n.js');

test('admin translator: exact text, templates with values, joined parts, and unknown data untouched', () => {
  const t = makeTranslator({ 'الطلبات': 'Orders', 'من {0} يوم': '{0} days ago', 'شحن': 'Shipping', '{0} مل': '{0} ml', 'ربح {0}': 'Profit {0}', 'مخفي': 'Hidden' });
  assert.equal(t('الطلبات'), 'Orders');
  assert.equal(t('  الطلبات\n'), '  Orders\n');
  assert.equal(t('من 3 يوم'), '3 days ago');
  assert.equal(t('ربح 320 ج.م'), 'Profit 320 ج.م');
  assert.equal(t('شحن · مخفي'), 'Shipping · Hidden');
  assert.equal(t('بلاك كفالير'), 'بلاك كفالير', 'a product name is data and stays as it is');
  assert.equal(t('Orders'), 'Orders');
});

test('admin English dictionary covers the admin texts and keeps every {n} slot', () => {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../admin/i18n-en.js'), 'utf8'), ctx);
  const dict = ctx.window.RoohAdminEN;
  assert.ok(Object.keys(dict).length > 1000);
  for (const [ar, en] of Object.entries(dict)) {
    assert.equal((ar.match(/\{\d+\}/g) || []).sort().join(), (en.match(/\{\d+\}/g) || []).sort().join(), ar);
    assert.doesNotMatch(en, /[؀-ۿ]/, ar);
  }
  const t = makeTranslator(dict);
  assert.equal(t('المنتجات'), 'Products');
  assert.equal(t('حوالي 8 يوم'), 'About 8 days');
});

test('every Arabic text in the admin sources has English in admin/i18n-en.js', () => {
  const { adminArabicTexts } = require('../scripts/admin-i18n-texts.cjs');
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../admin/i18n-en.js'), 'utf8'), ctx);
  const keys = new Set(Object.keys(ctx.window.RoohAdminEN).map(k => k.replace(/^[\s·]+|[\s·]+$/g, '')));
  const missing = adminArabicTexts().map(k => k.replace(/^[\s·]+|[\s·]+$/g, ''))
    .filter(k => k && !keys.has(k) && /[؀-ۿ]/.test(k) && k !== '٠١٢٣٤٥٦٧٨٩');
  assert.deepEqual(missing, [], 'add these to admin/i18n-en.js');
});

test('names from the store keep their capitals inside a sentence; UI labels go lower case', () => {
  const { makeTranslator } = require('../admin/i18n.js');
  const t = makeTranslator({ 'اتباع {0}': 'Sold {0}', 'قيد المراجعة': 'Pending review', '{0} طلب {1}': '{0} orders {1}' });
  t.addNames([['ديور', 'Dior']]);
  assert.equal(t('اتباع ديور'), 'Sold Dior');
  assert.equal(t('7 طلب قيد المراجعة'), '7 orders pending review');
});
