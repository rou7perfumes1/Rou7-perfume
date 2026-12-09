const test = require('node:test');
const assert = require('node:assert/strict');
const { describeActivity } = require('../admin/users.js');
const { nextFor } = require('../admin/orders.js');
const { staffRoles, createAdminAuth } = require('../admin-auth.js');

test('staff roles come from app_metadata only, legacy role admin counts', () => {
  assert.deepEqual(staffRoles({ app_metadata: { role: 'admin' } }), ['admin']);
  assert.deepEqual(staffRoles({ app_metadata: { roles: ['Support', 'packer', 'owner'] } }), ['packer', 'support']);
  assert.deepEqual(staffRoles({ user_metadata: { roles: ['admin'] } }), []);
  assert.deepEqual(staffRoles(null), []);
});

test('status buttons per role match the database guard', () => {
  assert.deepEqual(nextFor('pending', ['admin']), ['confirmed', 'cancelled']);
  assert.deepEqual(nextFor('pending', ['packer']), []);
  assert.deepEqual(nextFor('confirmed', ['packer']), ['packing']);
  assert.deepEqual(nextFor('packing', ['packer']), ['shipped']);
  assert.deepEqual(nextFor('pending', ['support']), ['confirmed', 'cancelled']);
  assert.deepEqual(nextFor('shipped', ['packer', 'support']), []);
});

test('activity rows read as Arabic sentences', () => {
  const status = s => ({ confirmed: 'مؤكد', packing: 'بيتجهز' })[s] || s;
  assert.equal(describeActivity({ action: 'update', target: 'orders', label: 'RO-1', details: { changed: ['status'], from: 'confirmed', to: 'packing' } }, status), 'طلب RO-1: مؤكد ← بيتجهز');
  assert.equal(describeActivity({ action: 'roles', target: 'users', label: 'a@b.c', details: { to: ['packer'] } }), 'غيّر صلاحيات a@b.c: تجهيز وشحن');
  assert.equal(describeActivity({ action: 'roles', target: 'users', label: 'a@b.c', details: { to: [] } }), 'غيّر صلاحيات a@b.c: شال كل الأدوار');
  assert.equal(describeActivity({ action: 'update', target: 'products', label: '__system_announcements__', details: { changed: ['notes'] } }), 'عدّل عطر إعدادات المتجر');
});

test('admin auth: default lets admins only, /admin can pass a wider check', async () => {
  const user = { id: 'u', app_metadata: { roles: ['packer'] }, factors: [] };
  const fetchImpl = async url => ({ ok: true, status: 200, json: async () => (String(url).includes('/token') ? { access_token: 'a.e30.c', refresh_token: 'r', expires_in: 3600 } : user) });
  const opts = { supabaseUrl: 'https://x.test', supabaseAnon: 'anon', storage: null, fetchImpl };
  await assert.rejects(createAdminAuth(opts).signInWithPassword('p@x.test', 'pw'), err => err.code === 'NOT_ADMIN');
  const result = await createAdminAuth({ ...opts, isAllowedUser: u => staffRoles(u).length > 0 }).signInWithPassword('p@x.test', 'pw');
  assert.equal(result.user.id, 'u');
});

test('authenticator setup left half done is removed before a new one', async () => {
  const calls = [];
  const user = { id: 'u', app_metadata: { roles: ['packer'] }, factors: [{ id: 'old1', factor_type: 'totp', status: 'unverified' }] };
  const fetchImpl = async (url, init = {}) => {
    calls.push(`${init.method || 'GET'} ${String(url).replace('https://x.test/auth/v1', '')}`);
    const body = String(url).includes('/token') ? { access_token: 'a.e30.c', refresh_token: 'r', expires_in: 3600 }
      : String(url).endsWith('/factors') ? { id: 'new1', totp: { secret: 'S', qr_code: '<svg/>' } } : user;
    return { ok: true, status: 200, json: async () => body };
  };
  const auth = createAdminAuth({ supabaseUrl: 'https://x.test', supabaseAnon: 'anon', storage: null, fetchImpl, isAllowedUser: u => staffRoles(u).length > 0 });
  await auth.signInWithPassword('p@x.test', 'pw');
  assert.equal((await auth.enrollTotp()).id, 'new1');
  assert.deepEqual(calls.slice(-2), ['DELETE /factors/old1', 'POST /factors']);
});

test('log shows changed columns as Arabic words and hides bookkeeping ones', () => {
  const { changedFields } = require('../admin/users.js');
  assert.equal(changedFields(['remaining_ml', 'updated_at', 'notes']), 'المل الباقي، المخزون والتكلفة');
  assert.equal(changedFields(['updated_at', 'mystery_col']), '');
  assert.equal(changedFields(['is_active', 'enabled']), 'التفعيل');
});

test('team log: grouped by day, per-person strip, by thing, order trail, staff alerts', () => {
  const { groupByDay, activityStrip, groupByTarget, statusTrail, staffAlerts } = require('../admin/users.js');
  const now = new Date(2026, 11, 9, 15, 0).getTime();
  const at = (d, h = 10) => new Date(2026, 11, 9 - d, h).toISOString();
  const log = [
    { email: 'a@x', target: 'orders', target_id: 'o1', label: 'RO-1', created_at: at(0, 14), details: { from: 'confirmed', to: 'shipped' } },
    { email: 'b@x', target: 'products', target_id: 'p1', label: 'عود', created_at: at(0, 9), details: { changed: ['price'] } },
    { email: 'a@x', target: 'orders', target_id: 'o1', label: 'RO-1', created_at: at(1), details: { from: 'pending', to: 'confirmed' } },
    { email: 'a@x', target: 'coupons', target_id: 'c1', label: 'TEN', created_at: at(5) },
    { email: 'a@x', target: 'coupons', target_id: 'c2', label: 'OLD', created_at: at(20) },
  ];
  const days = groupByDay(log, now);
  assert.deepEqual(days.map(d => [d.label, d.items.length]), [['النهارده', 2], ['إمبارح', 1], [null, 1], [null, 1]]);

  const strip = activityStrip(log, 'a@x', now);
  assert.equal(strip.length, 14);
  assert.deepEqual([strip[13], strip[12], strip[8]], [1, 1, 1]);
  assert.equal(strip.reduce((x, y) => x + y), 3, 'the change 20 days ago is outside the 14 days');

  const groups = groupByTarget(log);
  assert.deepEqual(groups.map(g => [g.label, g.items.length]), [['RO-1', 2], ['عود', 1], ['TEN', 1], ['OLD', 1]]);
  assert.deepEqual(statusTrail(groups[0].items).map(s => [s.status, s.email]), [['pending', undefined], ['confirmed', 'a@x'], ['shipped', 'a@x']]);
  assert.deepEqual(statusTrail(groups[1].items), []);

  const staff = [
    { email: 'a@x', has_totp: true, last_sign_in_at: at(2) },
    { email: 'b@x', has_totp: false, last_sign_in_at: null },
    { email: 'c@x', has_totp: true, last_sign_in_at: at(40) },
  ];
  const alerts = staffAlerts(staff, now);
  assert.deepEqual(alerts.noTotp.map(s => s.email), ['b@x']);
  assert.deepEqual(alerts.stale.map(s => s.email), ['b@x', 'c@x']);
});
