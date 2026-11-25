// Safe defaults: without DEMO_MODE=true the core never writes sample data and never resets.
import { test, expect } from '@playwright/test';
import { createCore } from '../public/core.mjs';
import { onlyDesktop } from './helpers.mjs';
import { memoryStore } from './memory-store.mjs';

onlyDesktop(test);

test('no sample data without demo mode', async () => {
  const store = memoryStore(); const core = createCore({ store, env: {} });
  const r = await core.handle('GET', '/api/mentors', {}, '', '1.1.1.1');
  expect(r.status).toBe(200); expect(r.data.mentors).toEqual([]);
  expect(store.count('mentor') + store.count('booking') + store.count('meta')).toBe(0);
});
test('real data survives a newer sample-data version', async () => {
  const store = memoryStore();
  await store.put('meta', 'seed', { at: 1, v: 1 }); await store.put('booking', 'BK-1', { id: 'BK-1', createdAt: 1 });
  await createCore({ store, env: {} }).handle('GET', '/api/mentors', {}, '', '1.1.1.1');
  expect(store.count('booking')).toBe(1);
});
test('reset is refused without demo mode', async () => {
  const store = memoryStore(); await store.put('sess', 'tok', { role: 'owner', sub: 'x', tok: 'tok', exp: Date.now() + 1e6 });
  await store.put('booking', 'BK-1', { id: 'BK-1', createdAt: 1 });
  const r = await createCore({ store, env: {} }).handle('POST', '/api/admin/reset', {}, 'tok', '1.1.1.1');
  expect(r.status).toBe(403); expect(store.count('booking')).toBe(1);
});

// ---- no default admin login, no visible codes ----
const OWNER = { ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'test-only' };
const mk = env => { const store = memoryStore(); const core = createCore({ store, env }); return { store, call: (m, path, body, t = '') => core.handle(m, path, body || {}, t, '1.1.1.1') }; };
const asha = { id: 'm1', name: 'Asha Rao', email: 'asha@example.com', phone: '9811100001', cat: 'litigation', active: true };

test('without demo mode there is no default admin login', async () => {
  const { call } = mk({});
  const r = await call('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' });
  expect(r.status).toBe(503); expect(r.data.error).toBe('Admin login is not set up yet.');
});
test('without demo mode one admin variable alone is not enough', async () => {
  const { call } = mk({ ADMIN_EMAIL: 'owner@example.com' });
  expect((await call('POST', '/api/admin/login', { email: 'owner@example.com', password: 'Demo@2026' })).status).toBe(503);
});
test('without demo mode the admin hint and demo accounts show nothing', async () => {
  const { store, call } = mk({}); await store.put('mentor', 'm1', asha);
  expect((await call('GET', '/api/admin/hint')).data).toEqual({ show: false });
  expect((await call('GET', '/api/mentor/demo-accounts')).data).toEqual({ show: false, accounts: [] });
  expect((await call('GET', '/api/team/demo-accounts')).data).toEqual({ show: false, accounts: [] });
});
test('without demo mode a mentor code is never returned', async () => {
  const { store, call } = mk({}); await store.put('mentor', 'm1', asha);
  const r = await call('POST', '/api/mentor/otp', { email: 'asha@example.com' });
  expect(r.status).toBe(200); expect(r.data.demoCode).toBeUndefined();
});
test('without demo mode the owner logs in with ADMIN_EMAIL and ADMIN_PASSWORD only', async () => {
  const { call } = mk({ ...OWNER });
  expect((await call('POST', '/api/admin/login', { email: 'owner@example.com', password: 'test-only' })).status).toBe(200);
  expect((await call('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' })).status).toBe(401);
});
test('demo mode keeps the default login, hint, demo accounts and codes', async () => {
  const { call } = mk({ DEMO_MODE: 'true' });
  expect((await call('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' })).status).toBe(200);
  expect((await call('GET', '/api/admin/hint')).data).toEqual({ show: true, email: 'admin@demo.in', password: 'Demo@2026' });
  const accounts = (await call('GET', '/api/mentor/demo-accounts')).data.accounts; expect(accounts.length).toBeGreaterThan(0);
  expect((await call('POST', '/api/mentor/otp', { email: accounts[0].email })).data.demoCode).toBeTruthy();
});
test('demo mode: an owner password hides the hint and DEMO_SHOW_OTP=false hides codes', async () => {
  const { store, call } = mk({ DEMO_MODE: 'true', DEMO_SHOW_OTP: 'false', ...OWNER }); await store.put('mentor', 'm1', asha);
  expect((await call('POST', '/api/admin/login', { email: 'owner@example.com', password: 'test-only' })).status).toBe(200);
  expect((await call('GET', '/api/admin/hint')).data.show).toBe(false);
  expect((await call('POST', '/api/mentor/otp', { email: 'asha@example.com' })).data.demoCode).toBeUndefined();
});
test('health reports whether demo mode is on', async () => {
  expect((await mk({}).call('GET', '/api/health')).data.demo).toBe(false);
  expect((await mk({ DEMO_MODE: 'true' }).call('GET', '/api/health')).data.demo).toBe(true);
});

for (const v of [undefined, '', 'false', 'TRUE', 'True', '1', 'yes', 'on', ' true', 'true ', 'production']) {
  test(`production refuses demo behaviour: DEMO_MODE=${JSON.stringify(v)}`, async () => {
    const env = { DEMO_MODE: v, DEMO_SHOW_OTP: 'true', ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'test-only', SESSION_PEPPER: 'test-only' };
    const store = memoryStore(); const core = createCore({ store, env });
    const call = (m, path, body, t = '') => core.handle(m, path, body || {}, t, '1.1.1.1');
    expect((await call('GET', '/api/mentors')).data.mentors).toEqual([]);          // no sample data
    expect(store.count('mentor') + store.count('booking')).toBe(0);
    await store.put('mentor', 'm1', asha);
    const t = (await call('POST', '/api/admin/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD })).data.token;
    expect((await call('POST', '/api/admin/reset', {}, t)).status).toBe(403);       // no reset, even for the owner
    expect(store.count('mentor')).toBe(1);
    const otp = await call('POST', '/api/mentor/otp', { email: 'asha@example.com' });
    expect(otp.status).toBe(200); expect(otp.data.demoCode).toBeUndefined();         // no visible code
    expect((await call('GET', '/api/admin/hint')).data).toEqual({ show: false });
    expect((await call('GET', '/api/mentor/demo-accounts')).data.accounts).toEqual([]);
  });
}

// The page shows the demo bar only when /api/health says demo.
test('page: demo bar shows when health says demo', async ({ page }) => {
  await page.route('**/api/health', r => r.fulfill({ json: { ok: true, db: true, demo: true } }));
  await page.goto('/');
  await expect(page.locator('.demo-bar')).toBeVisible();
});
test('page: no demo bar when health says demo is off', async ({ page }) => {
  await page.route('**/api/health', r => r.fulfill({ json: { ok: true, db: true, demo: false } }));
  await page.goto('/');
  await expect(page.locator('#track')).toBeVisible(); await page.waitForTimeout(600);
  await expect(page.locator('.demo-bar')).toHaveCount(0);
});
