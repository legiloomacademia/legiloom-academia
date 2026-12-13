// Safe defaults: without DEMO_MODE=true the core never writes sample data and never resets.
import { test, expect } from '@playwright/test';
import { createCore, HOURS, DEGREES, SEMS, LANGS, PTYPES } from '../functions/lib/core.mjs';
import { createAuth } from '../functions/lib/auth.mjs';
import { onlyDesktop, BASE, api, resetData, firstOpenSlot, student as apiStudent, sessKey, cookieToken, MAIL_ENV, DEMO_ENV, withMailApi, studentAuth, testClerk, STUDENT } from './helpers.mjs';
import { memoryStore } from './memory-store.mjs';

onlyDesktop(test);

test('no sample data without demo mode', async () => {
  const store = memoryStore(); const core = createCore({ store, env: {} });
  const r = await core.handle('GET', '/api/mentors', {}, '1.1.1.1');
  expect(r.status).toBe(200); expect(r.data.mentors).toEqual([]);
  expect(store.count('mentor') + store.count('booking') + store.count('meta')).toBe(0);
});
test('real data survives a newer sample-data version', async () => {
  const store = memoryStore();
  await store.put('meta', 'seed', { at: 1, v: 1 }); await store.put('booking', 'BK-1', { id: 'BK-1', createdAt: 1 });
  await createCore({ store, env: {} }).handle('GET', '/api/mentors', {}, '1.1.1.1');
  expect(store.count('booking')).toBe(1);
});
test('reset is refused without demo mode', async () => {
  const store = memoryStore(); await store.put('sess', sessKey('tok'), { role: 'owner', sub: 'x', exp: Date.now() + 1e6 });
  await store.put('booking', 'BK-1', { id: 'BK-1', createdAt: 1 });
  const r = await createCore({ store, env: {} }).handle('POST', '/api/admin/reset', {}, '1.1.1.1', { admin: 'tok' });
  expect(r.status).toBe(403); expect(store.count('booking')).toBe(1);
});

// ---- no default admin login, no visible codes ----
const OWNER = { ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'test-only' };
// A signed-in student (testClerk) sends the student writes; signIn() makes the account first and returns its ID.
const mk = (env, mode) => {
  const store = memoryStore(); const core = createCore({ store, env, clerk: testClerk(mode) });
  const call = (m, path, body, t = '', bearer = studentAuth(m, path, STUDENT, false)) => core.handle(m, path, body || {}, '1.1.1.1', { admin: t, mentor: t }, undefined, bearer);
  const signIn = async () => { await core.handle('GET', '/api/me', {}, '1.1.1.1', {}, undefined, 'Bearer test:' + STUDENT); return (await store.get('acctmail', STUDENT)).id; };
  return { store, call, signIn };
};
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
// The demo identity ("Bearer demo:<email>") stands in for Clerk only in demo mode on a local or staging address.
const demoLogin = (call, email) => call('POST', '/api/mentor/clerk-login', {}, '', 'Bearer demo:' + email);
test('without demo mode the demo sign-in opens nothing', async () => {
  const { store, call } = mk({ SESSION_PEPPER: 'test-only', ...MAIL_ENV }); await store.put('mentor', 'm1', asha);
  const r = await demoLogin(call, 'asha@example.com');
  expect(r.status).not.toBe(200); expect(r.cookies).toBeUndefined(); expect(store.count('sess')).toBe(0);
});
test('without demo mode the owner logs in with ADMIN_EMAIL and ADMIN_PASSWORD only', async () => {
  const { call } = mk({ ...OWNER });
  expect((await call('POST', '/api/admin/login', { email: 'owner@example.com', password: 'test-only' })).status).toBe(200);
  expect((await call('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' })).status).toBe(401);
});
test('demo mode keeps the default login, hint, demo accounts and the demo sign-in', async () => {
  const { call } = mk(DEMO_ENV, 'demo');   // a demo site without Clerk keys
  expect((await call('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' })).status).toBe(200);
  expect((await call('GET', '/api/admin/hint')).data).toEqual({ show: true, email: 'admin@demo.in', password: 'Demo@2026' });
  const accounts = (await call('GET', '/api/mentor/demo-accounts')).data.accounts; expect(accounts.length).toBeGreaterThan(0);
  expect((await demoLogin(call, accounts[0].email)).status).toBe(200);
});
test('demo mode: an owner password hides the hint and DEMO_SHOW_OTP=false turns the demo sign-in off', async () => {
  const { store, call } = mk({ ...DEMO_ENV, DEMO_SHOW_OTP: 'false', ...OWNER }); await store.put('mentor', 'm1', asha);
  expect((await call('POST', '/api/admin/login', { email: 'owner@example.com', password: 'test-only' })).status).toBe(200);
  expect((await call('GET', '/api/admin/hint')).data.show).toBe(false);
  expect((await demoLogin(call, 'asha@example.com')).status).not.toBe(200);
});
test('health reports whether demo mode is on', async () => {
  expect((await mk({}).call('GET', '/api/health')).data.demo).toBe(false);
  expect((await mk(DEMO_ENV).call('GET', '/api/health')).data.demo).toBe(true);
});

for (const v of [undefined, '', 'false', 'TRUE', 'True', '1', 'yes', 'on', ' true', 'true ', 'production']) {
  // Staging address: there only the value counts. On a production address any demo setting closes the site (36-production-safety).
  test(`no demo behaviour: DEMO_MODE=${JSON.stringify(v)}`, async () => {
    const env = { ...DEMO_ENV, DEMO_MODE: v, DEMO_SHOW_OTP: 'true', ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'test-only', SESSION_PEPPER: 'test-only', ...MAIL_ENV };
    const store = memoryStore(); const core = createCore({ store, env, clerk: testClerk() });
    const call = (m, path, body, t = '', bearer = studentAuth(m, path, STUDENT, false)) => core.handle(m, path, body || {}, '1.1.1.1', { admin: t, mentor: t }, undefined, bearer);
    expect((await call('GET', '/api/mentors')).data.mentors).toEqual([]);          // no sample data
    expect(store.count('mentor') + store.count('booking')).toBe(0);
    await store.put('mentor', 'm1', asha);
    const t = cookieToken(await call('POST', '/api/admin/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD }));
    expect((await call('POST', '/api/admin/reset', {}, t)).status).toBe(403);       // no reset, even for the owner
    expect(store.count('mentor')).toBe(1);
    const demo = await demoLogin(call, 'asha@example.com');
    expect(demo.status).not.toBe(200); expect(demo.cookies).toBeUndefined();         // no demo sign-in, even with Clerk on
    expect((await call('GET', '/api/admin/hint')).data).toEqual({ show: false });
    expect((await call('GET', '/api/mentor/demo-accounts')).data.accounts).toEqual([]);
  });
}

// ---- no unpaid "paid" bookings ----
const NO_PAY = { status: 503, data: { error: 'Payments are not open yet. Please check back soon.' } };
const avail = [0, 1, 2, 3, 4, 5, 6].flatMap(d => HOURS.map(h => d + '-' + h));
const student = { name: 'Ananya Verma', phone: '9800000001', email: 'ananya@example.com', college: 'ILS Law College, Pune', agree: true, adult: true };
async function booking(call, mentorId) {
  const days = (await call('GET', '/api/slots', { mentor: mentorId })).data.days;
  const slot = days.flatMap(d => d.slots).find(s => s.state === 'open').key;
  return { ...student, mentorId, slot, duration: 20, degree: DEGREES[0], sem: SEMS[0], lang: LANGS[0], doubt: 'How should I prepare for my first court internship?' };
}

for (const simulateFail of [false, true]) {
  test(`without demo mode a paid booking is refused and nothing is stored: simulateFail=${simulateFail}`, async () => {
    const { store, call } = mk({}); await store.put('mentor', 'm1', { ...asha, avail });
    expect(await call('POST', '/api/bookings', { ...(await booking(call, 'm1')), simulateFail })).toEqual(NO_PAY);
    for (const t of ['booking', 'meta']) expect(store.count(t), t).toBe(0);
    expect(store.count('rate'), 'only the sign-in sync').toBe(1);
    expect(await store.slotsTaken('m1', 0)).toEqual([]);
  });
}
test('without demo mode a research submission is refused and nothing is stored', async () => {
  const { store, call } = mk({});
  const c = (await call('GET', '/api/challenge')).data; const [a, b] = c.q.match(/\d+/g).map(Number);
  const body = { ...student, title: 'Consent notices under the DPDP Act', ptype: PTYPES[0], service: 'check', file: { name: 'paper.pdf', data: 'A'.repeat(200) }, chalId: c.id, chalAns: String(a + b) };
  for (const simulateFail of [false, true]) expect(await call('POST', '/api/research', { ...body, simulateFail })).toEqual(NO_PAY);
  for (const t of ['research', 'file', 'chunk', 'meta']) expect(store.count(t), t).toBe(0);
  expect(store.count('chal')).toBe(1);   // refused before the challenge is used up
  expect(store.count('rate')).toBe(2);   // the challenge request and the sign-in sync: refusals must not use the daily limit
});
test('without demo mode a failed research payment cannot be retried', async () => {
  const pepper = 'test-only-pepper';
  const { store, call, signIn } = mk({ SESSION_PEPPER: pepper });
  const rec = { id: 'RS-1001', name: student.name, phone: student.phone, email: student.email, title: 'Consent notices', pay: 'failed', status: 'unpaid', createdAt: 1, dueAt: 2, account: await signIn() };
  const token = await createAuth({ store, now: Date.now, pepper }).grantAccess(rec);
  await store.put('research', rec.id, rec);
  for (const simulateFail of [false, true]) expect(await call('POST', '/api/research/retry', { id: rec.id, token, simulateFail })).toEqual(NO_PAY);
  expect(await store.get('research', rec.id)).toEqual(rec);
  expect(await call('POST', '/api/research/retry', { id: rec.id, phone: rec.phone }), 'the owner needs no token, and payments are still closed').toEqual(NO_PAY);
  expect(await store.get('research', rec.id)).toEqual(rec);
});

// ---- email links point at the right site ----
for (const SITE_URL of ['https://staging.example.test', 'http://localhost:8788']) {
  test(`email links follow SITE_URL=${SITE_URL}, never an old default`, async () => {
    const { store, call } = mk({ ...DEMO_ENV, SITE_URL });
    const id = (await call('GET', '/api/mentors')).data.mentors[0].id;   // seeds the sample mails
    const b = (await call('POST', '/api/bookings', await booking(call, id))).data.booking;
    const mail = await store.all('mail');
    expect(mail.find(m => m.bookingId === b.id && m.kind === 'student_paid').body).toContain('any time: ' + SITE_URL + '/#track');
    expect(mail.filter(m => String(m.body).includes('mentor-demo'))).toEqual([]);
  });
}
test('server: without SITE_URL email links use the address of the request', async () => {
  const own = await resetData();
  const b = (await api('POST', '/api/bookings', apiStudent({ mentorId: 'm1', slot: await firstOpenSlot('m1') }))).data.booking;
  const mail = (await api('GET', '/api/admin/data', null, own)).data.mail;
  expect(mail.find(m => m.bookingId === b.id && m.kind === 'student_paid').body).toContain(BASE + '/#track');
  expect(mail.filter(m => String(m.body).includes('mentor-demo'))).toEqual([]);
});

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
