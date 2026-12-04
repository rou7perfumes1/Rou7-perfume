const assert = require('node:assert/strict');
const test = require('node:test');
const { filterLocations } = require('../location-search.js');

const locations = [
  { value: 'cairo', label: 'القاهره', name: 'Cairo' },
  { value: 'giza', label: 'الجيزه', name: 'Giza' },
  { value: 'nasser', label: 'الحَيّ السَّادس (مدينه نصر)', name: 'Sixth District (Nasr City)' },
  { value: 'october', label: '٦ أكتوبر', name: '6th of October' },
];

test('Arabic search accepts spelling variants, diacritics and either numeral form', () => {
  assert.deepEqual(filterLocations(locations, 'القاهرة').map(location => location.value), ['cairo']);
  assert.deepEqual(filterLocations(locations, 'حي سادس مدينة نصر').map(location => location.value), ['nasser']);
  assert.deepEqual(filterLocations(locations, '6 اكتوبر').map(location => location.value), ['october']);
});

test('location search accepts English aliases in the Arabic list and preserves directory choices', () => {
  assert.deepEqual(filterLocations(locations, '  NASR CITY '), [locations[2]]);
  assert.deepEqual(filterLocations(locations, 'لا يوجد عنوان بهذا الاسم'), []);
  assert.deepEqual(filterLocations(locations, '   '), locations);
});
