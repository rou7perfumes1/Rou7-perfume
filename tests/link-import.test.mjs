import test from 'node:test';
import assert from 'node:assert/strict';
import { extractProduct, extractNotes, publicUrl } from '../api/link-import.mjs';

test('publicUrl refuses local, private and odd-port addresses', () => {
  for (const bad of ['http://localhost/x', 'http://127.0.0.1/', 'http://10.0.0.5/', 'http://192.168.1.1/', 'http://169.254.169.254/latest',
    'http://[::1]/', 'file:///etc/passwd', 'http://shop.example:8080/', 'http://user:pw@shop.example/', 'ftp://shop.example/']) {
    assert.equal(publicUrl(bad), null, bad);
  }
  assert.equal(publicUrl('https://shop.example/p/1').href, 'https://shop.example/p/1');
});

test('extractProduct reads JSON-LD first, then og tags, with absolute picture links', () => {
  const html = `<html><head><title>Fallback</title>
    <meta property="og:title" content="OG Name &amp; Co">
    <meta property="og:image" content="/img/og.jpg">
    <script type="application/ld+json">{"@graph":[{"@type":"Product","name":"Wild Colt","brand":{"@type":"Brand","name":"Arabian Oud"},
      "description":"A woody scent.","image":["https://cdn.example/a.jpg",{"url":"https://cdn.example/b.jpg"}]}]}</script></head>
    <body><h4>Top Notes</h4><div>Bergamot</div><div>Pink Pepper</div><h4>Base Notes</h4><div>Musk</div></body></html>`;
  const r = extractProduct(html, 'https://shop.example/p/1');
  assert.equal(r.name, 'Wild Colt');
  assert.equal(r.brand, 'Arabian Oud');
  assert.equal(r.description, 'A woody scent.');
  assert.deepEqual(r.images, ['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg', 'https://shop.example/img/og.jpg']);
  assert.deepEqual(r.notes, { top: ['Bergamot', 'Pink Pepper'], middle: [], base: ['Musk'] });

  const og = extractProduct('<meta property="og:title" content="Only OG"><meta name="description" content="Desc">', 'https://a.example/');
  assert.equal(og.name, 'Only OG');
  assert.equal(og.description, 'Desc');
});

test('extractNotes reads inline lists and markdown headings, in English and Arabic', () => {
  assert.deepEqual(extractNotes('Top notes: Lemon, Mint and Saffron\nHeart notes: Rose; Jasmine\nBase notes are Amber, Oud'),
    { top: ['Lemon', 'Mint', 'Saffron'], middle: ['Rose', 'Jasmine'], base: ['Amber', 'Oud'] });
  assert.deepEqual(extractNotes('## Top Notes\n[![x](https://i/x.jpg) Bergamot](https://f/n/1)\nApple\n## Middle Notes\nIris\nPerfume rating 4.1 out of 5 with 900 votes'),
    { top: ['Bergamot', 'Apple'], middle: ['Iris'], base: [] });
  assert.deepEqual(extractNotes('قمة العطر: برغموت، فلفل\nقاعدة العطر: مسك'), { top: ['برغموت', 'فلفل'], middle: [], base: ['مسك'] });
});

test('extractProduct reads the reader markdown', () => {
  const md = 'Title: Kalemat Lattafa\nURL Source: https://f.example/p\nMarkdown Content:\n![bottle](https://fimgs.example/p.jpg)\n\nKalemat by Lattafa is an Amber Woody fragrance for women and men, launched recently.\n\nTop Notes\nBergamot\n';
  const r = extractProduct(md, 'https://f.example/p', { markdown: true });
  assert.equal(r.name, 'Kalemat Lattafa');
  assert.deepEqual(r.images, ['https://fimgs.example/p.jpg']);
  assert.match(r.description, /Amber Woody/);
  assert.deepEqual(r.notes.top, ['Bergamot']);
});

test('reader markdown: notes side by side as links, plain paragraph as description, brand from "by"', () => {
  const md = 'Title: Khamrah Lattafa Perfumes perfume - a fragrance for women and men 2022\n\n![Image 1: logo](https://x.example/logo.svg)\n\n![Image 3: perfume Khamrah Lattafa](https://f.example/375x500.1.jpg)\n\n[![Image 9: Shop](https://f.example/ad.png) Shop](https://shop.example)\n\n**Khamrah** by **Lattafa Perfumes** is an Oriental Spicy fragrance for women and men, launched in 2022.\n\n#### Top Notes\n\n[![Image 10: Cinnamon](https://f.example/t.65.jpg) Cinnamon](https://f.example/n/65)[![Image 11: Nutmeg](https://f.example/t.59.jpg) Nutmeg](https://f.example/n/59)\n';
  const r = extractProduct(md, 'https://f.example/p', { markdown: true });
  assert.equal(r.name, 'Khamrah Lattafa Perfumes');
  assert.equal(r.brand, 'Lattafa Perfumes');
  assert.deepEqual(r.images, ['https://f.example/375x500.1.jpg']);
  assert.match(r.description, /^Khamrah by Lattafa Perfumes is/);
  assert.deepEqual(r.notes.top, ['Cinnamon', 'Nutmeg']);
});
