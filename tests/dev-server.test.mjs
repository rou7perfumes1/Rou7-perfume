import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toLocal } from '../scripts/dev-server.mjs';

test('dev server rewrites every production Supabase reference to the local stack', () => {
  for (const file of ['constants.js', 'supabase.js', 'index.html', 'product.html', 'admin/index.html', 'product.js']) {
    const out = toLocal(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
    assert.ok(!out.includes('qnqawxaktgbxewhwiikr'), `${file} still points at production`);
  }
  assert.match(toLocal(readFileSync(new URL('../index.html', import.meta.url), 'utf8')), /connect-src 'self' http:\/\/127\.0\.0\.1:54321/);
});

test('vercel.json sends the closed admin.html to /admin', () => {
  const { redirects = [] } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.ok(redirects.some(r => r.source === '/admin.html' && r.destination === '/admin'));
});
