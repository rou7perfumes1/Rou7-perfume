const test = require('node:test');
const assert = require('node:assert/strict');
const { getLevels, renderArt } = require('../scent-pyramid.js');

test('Arabic and English labels use the same ingredient photos', () => {
  const arabic = getLevels({
    top_notes: 'أناناس، برغموت، تفاح',
    middle_notes: 'زهر البرتقال، خشب البتولا',
    base_notes: 'طحلب السنديان (أوكموس)، مسك، عنبر الحوت'
  }, {}, 'ar');
  const english = getLevels({
    top_notes: 'Pineapple, Bergamot, Apple',
    middle_notes: 'Orange Blossom, Birch',
    base_notes: 'Oak Moss, Musk, Ambergris'
  }, {}, 'en');

  assert.deepEqual(arabic.map(level => level.map(note => note.art?.key)), [
    ['pineapple', 'bergamot', 'apple'], ['orange blossom', 'birch'], ['oak moss', 'musk', undefined]
  ]);
  assert.deepEqual(english.map(level => level.map(note => note.art?.key)),
    arabic.map(level => level.map(note => note.art?.key)));
});

test('updated notes replace old illustrations and absent notes do not invent ingredients', () => {
  const levels = getLevels({ top_notes: 'mint; ginger', middle_notes: 'Cherry blossom' }, {
    top_notes_en: 'Pineapple, Bergamot'
  }, 'en');
  const art = renderArt(levels);

  assert.deepEqual(levels.map(level => level.map(note => note.label)), [['mint', 'ginger'], ['Cherry blossom'], []]);
  assert.match(art, /data-ingredient="mint"/);
  assert.doesNotMatch(art, /data-ingredient="(?:pineapple|bergamot|cherry)"/);
  assert.equal(renderArt(getLevels({}, {}, 'en')), '');
});

test('selecting a note brings its photo into that tier even when the tier is full', () => {
  const levels = getLevels({ top_notes: 'Apple, Pineapple, Bergamot, Mandarin' }, {}, 'en');
  assert.doesNotMatch(renderArt(levels), /data-ingredient="mandarin"/);
  const selected = renderArt(levels, 0, 3);
  assert.match(selected, /is-selected"\s+data-ingredient="mandarin"/);
  assert.equal((selected.match(/data-ingredient=/g) || []).length, 3);
});
