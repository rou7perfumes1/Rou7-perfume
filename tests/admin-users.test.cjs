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
