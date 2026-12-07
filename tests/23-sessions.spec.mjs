// HttpOnly session cookies: login sets them, the API reads them, logout ends one console, and the sess table never holds a token.
// Asserts compare tokens only as booleans or lengths, so a failing test never prints one.
import { test, expect } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { onlyDesktop, BASE, ADMIN, api, resetData, sessKey, cookieToken, mentorLoginUI, toastHas, watchErrors } from './helpers.mjs';
import { memoryStore } from './memory-store.mjs';

onlyDesktop(test);

// Each account may request 5 codes per 15 minutes, so the tests spread logins over three mentors.
const MEERA = 'meera.kulkarni@example.com', ROHAN = 'rohan.deshpande@example.com', SANA = 'sana.qureshi@example.com', RAHUL = 'rahul.verma@example.com';
const attrs = maxAge => ['httponly', 'max-age=' + maxAge, 'path=/', 'samesite=strict', 'secure'];

/** Calls the API with cookies (name without the __Host-lg_ prefix) and an optional Bearer token. set: the Set-Cookie headers by name. */
async function call(method, path, body, { cookies = {}, bearer } = {}) {
  const headers = { 'content-type': 'application/json', origin: BASE };
  const jar = Object.entries(cookies).filter(([, v]) => v).map(([k, v]) => '__Host-lg_' + k + '=' + v).join('; ');
  if (jar) headers.cookie = jar;
  if (bearer) headers.authorization = 'Bearer ' + bearer;
  const r = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const set = {};
  for (const c of r.headers.getSetCookie()) {
    const [nv, ...rest] = c.split(';').map(s => s.trim()); const i = nv.indexOf('=');
    set[nv.slice(0, i)] = { value: nv.slice(i + 1), attrs: rest.map(a => a.toLowerCase()).sort() };
  }
  let data; try { data = await r.json(); } catch (e) { data = {}; }
  return { status: r.status, data, set };
}

/** The value of a cookie the reply set; fails the test (without printing the value) when it is missing. */
function cookie(r, name) {
  expect(!!r.set['__Host-lg_' + name], 'the reply sets __Host-lg_' + name).toBe(true);
  return r.set['__Host-lg_' + name].value;
}

async function codeLogin(kind, email) {
  const o = await api('POST', `/api/${kind}/otp`, { email });
  return call('POST', `/api/${kind}/login`, { email, code: o.data.demoCode });
}

// The owner may log in 8 times per 15 minutes per IP, so most tests reuse this one owner session (as a token or as a cookie).
let owner;
test.beforeAll(async () => { owner = await resetData(); });

test('each login sets its cookie with HttpOnly, Secure, SameSite=Strict, Path=/ and Max-Age', async () => {
  for (const [label, r, name, maxAge] of [
    ['owner', await call('POST', '/api/admin/login', ADMIN), '__Host-lg_admin', 12 * 3600],
    ['team', await codeLogin('team', RAHUL), '__Host-lg_admin', 12 * 3600],
    ['mentor', await codeLogin('mentor', MEERA), '__Host-lg_mentor', 7 * 24 * 3600],
  ]) {
    expect(r.status, label + ' login').toBe(200);
    const c = r.set[name];
    expect(!!c, label + ' login sets ' + name).toBe(true);
    expect(c.value.length, label + ' cookie carries a session token').toBe(32);
    expect('token' in r.data, label + ' login JSON carries no token').toBe(false);
    expect(c.attrs, label + ' cookie attributes').toEqual(attrs(maxAge));
  }
});

test('the cookie alone opens the console, and /api/session names who is in', async () => {
  const m = cookie(await codeLogin('mentor', MEERA), 'mentor');
  const a = owner;
  expect((await call('GET', '/api/mentor/me', null, { cookies: { mentor: m } })).status, 'mentor cookie opens /api/mentor/me').toBe(200);
  expect((await call('GET', '/api/admin/data', null, { cookies: { admin: a } })).status, 'admin cookie opens /api/admin/data').toBe(200);
  expect((await call('GET', '/api/mentor/me')).status, 'no cookie, no token').toBe(401);
  const s = await call('GET', '/api/session', null, { cookies: { admin: a, mentor: m } });
  expect(s.status).toBe(200);
  expect(s.data).toEqual({ admin: { name: 'Admin', owner: true }, mentor: { name: 'Adv. Meera Kulkarni' } });
  expect((await call('GET', '/api/session')).data).toEqual({ admin: null, mentor: null });
});

test('a mentor cookie without extra access gets 403 on /api/admin/data', async () => {
  await api('POST', '/api/admin/mentors/m1/action', { action: 'perms', perms: [] }, owner);
  const m = cookie(await codeLogin('mentor', MEERA), 'mentor');
  expect((await call('GET', '/api/admin/data', null, { cookies: { mentor: m } })).status).toBe(403);
});

test('after logout the old cookie, and its Bearer token, get 401, and the cookie is cleared', async () => {
  const m = cookie(await codeLogin('mentor', MEERA), 'mentor');
  const out = await call('POST', '/api/logout', { as: 'mentor' }, { cookies: { mentor: m } });
  expect(out.status).toBe(200);
  expect(out.set['__Host-lg_mentor'] && out.set['__Host-lg_mentor'].value, 'logout empties the cookie').toBe('');
  expect(out.set['__Host-lg_mentor'].attrs, 'logout expires the cookie').toEqual(attrs(0));
  expect((await call('GET', '/api/mentor/me', null, { cookies: { mentor: m } })).status, 'old cookie').toBe(401);
  expect((await call('GET', '/api/mentor/me', null, { bearer: m })).status, 'old token as Bearer').toBe(401);
  const bad = await call('POST', '/api/logout', { as: 'student' });
  expect(bad.status).toBe(400);
  expect(Object.keys(bad.data).sort()).toEqual(['error', 'fields']);
});

test('a mentor with extra access who logs out of one console keeps the other', async () => {
  await api('POST', '/api/admin/mentors/m2/action', { action: 'perms', perms: ['feedback'] }, owner);
  // Mentor console only: the team console runs on the mentor cookie. Leaving the team console must not end the mentor session.
  let m = cookie(await codeLogin('mentor', ROHAN), 'mentor');
  expect((await call('GET', '/api/admin/data', null, { cookies: { mentor: m } })).status, 'extra access opens the team console').toBe(200);
  expect((await call('POST', '/api/logout', { as: 'admin' }, { cookies: { mentor: m } })).status).toBe(200);
  expect((await call('GET', '/api/mentor/me', null, { cookies: { mentor: m } })).status, 'mentor console after leaving the team console').toBe(200);
  // Both consoles signed in on one browser: logging out of each leaves the other.
  let a = cookie(await call('POST', '/api/admin/login', ADMIN), 'admin');
  expect((await call('POST', '/api/logout', { as: 'mentor' }, { cookies: { admin: a, mentor: m } })).status).toBe(200);
  expect((await call('GET', '/api/mentor/me', null, { cookies: { mentor: m } })).status, 'mentor console is closed').toBe(401);
  expect((await call('GET', '/api/admin/data', null, { cookies: { admin: a } })).status, 'admin console stays open').toBe(200);
  m = cookie(await codeLogin('mentor', ROHAN), 'mentor');
  expect((await call('POST', '/api/logout', { as: 'admin' }, { cookies: { admin: a, mentor: m } })).status).toBe(200);
  expect((await call('GET', '/api/admin/data', null, { cookies: { admin: a } })).status, 'admin console is closed').toBe(401);
  expect((await call('GET', '/api/mentor/me', null, { cookies: { mentor: m } })).status, 'mentor console stays open').toBe(200);
});

test('no sess row holds a token: each row is keyed by the SHA-256 of its token', async () => {
  const store = memoryStore(); const core = createCore({ store, env: { DEMO_MODE: 'true' } });
  const go = (m, path, body, cookies) => core.handle(m, path, body || {}, '1.1.1.1', cookies);
  await go('GET', '/api/mentors');
  const toks = [cookieToken(await go('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' }))];
  for (const [kind, email] of [['mentor', MEERA], ['team', RAHUL]]) {
    const o = await go('POST', `/api/${kind}/otp`, { email });
    toks.push(cookieToken(await go('POST', `/api/${kind}/login`, { email, code: o.data.demoCode })));
  }
  expect(toks.every(t => typeof t === 'string' && t.length === 32), 'three logins gave tokens').toBe(true);
  const sess = JSON.parse(store.dump()).sess || {};
  expect(Object.keys(sess).length).toBe(3);
  expect(toks.every(t => sess[sessKey(t)]), 'every row key is the SHA-256 hex of its token').toBe(true);
  expect(toks.some(t => JSON.stringify(sess).includes(t)), 'a token found in the sess table').toBe(false);
  expect((await go('GET', '/api/mentor/me', {}, { mentor: toks[1] })).status, 'core reads the mentor cookie').toBe(200);
  expect((await go('GET', '/api/admin/data', {}, { admin: toks[2] })).status, 'core reads the admin cookie').toBe(200);
});

test('a Bearer token gets 401: only the cookie opens a console', async () => {
  const m = cookie(await codeLogin('mentor', SANA), 'mentor');
  expect((await call('GET', '/api/mentor/me', null, { bearer: m })).status, 'mentor token as Bearer').toBe(401);
  expect((await call('GET', '/api/admin/data', null, { bearer: owner })).status, 'owner token as Bearer').toBe(401);
  expect((await call('GET', '/api/mentor/me', null, { cookies: { mentor: m } })).status, 'the same token as a cookie').toBe(200);
});

// ---- the page: sessions live in HttpOnly cookies only ----

/** The page's localStorage session keys that older versions used. */
const oldKeys = page => page.evaluate(() => ['mb_atoken', 'mb_mtoken'].filter(k => localStorage.getItem(k) !== null));

test('after a UI login localStorage holds no token, the reply has none, and a reload stays signed in', async ({ page }) => {
  const errs = watchErrors(page);
  // mentor
  const mReply = page.waitForResponse(r => r.url().endsWith('/api/mentor/login'));
  await mentorLoginUI(page, 'Vikram');
  expect.soft('token' in await (await mReply).json(), 'mentor login JSON carries no token').toBe(false);
  expect.soft(await oldKeys(page), 'mentor: no token in localStorage').toEqual([]);
  await page.reload();
  await expect.soft(page.getByText('Signed in as'), 'mentor stays signed in after a reload').toBeVisible();
  // owner
  await page.goto('/#/admin');
  await page.fill('input[type=email]', ADMIN.email); await page.fill('input[type=password]', ADMIN.password);
  const aReply = page.waitForResponse(r => r.url().endsWith('/api/admin/login'));
  await page.click('main button:has-text("Log in")'); await page.waitForSelector('[data-tab="bookings"]');
  expect.soft('token' in await (await aReply).json(), 'owner login JSON carries no token').toBe(false);
  expect.soft(await oldKeys(page), 'owner: no token in localStorage').toEqual([]);
  await page.reload();
  await expect.soft(page.locator('[data-tab="bookings"]'), 'owner stays signed in after a reload').toBeVisible();
  expect(errs).toEqual([]);
});

test('a leftover mb_atoken from an old visit is removed on load', async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('mb_atoken', 'old-visit'); localStorage.setItem('mb_mtoken', 'old-visit'); } });
  await page.goto('/#/admin');
  await expect(page.getByRole('heading', { name: 'Admin login' })).toBeVisible();
  await expect.poll(() => oldKeys(page), 'old tokens removed').toEqual([]);
});

test('a mentor with extra access opens the team console, logs out of it, and the mentor portal still works', async ({ page }) => {
  await api('POST', '/api/admin/mentors/m2/action', { action: 'perms', perms: ['feedback'] }, owner);
  await mentorLoginUI(page, 'Rohan');
  await page.click('button:has-text("Team console")');
  await page.waitForSelector('[data-tab]');
  expect(await page.textContent('header'), 'the team console names the mentor').toContain('(mentor)');
  await page.click('header button:has-text("Log out")');
  await expect(page, 'back in the mentor portal').toHaveURL(/#\/mentor$/);
  await expect(page.getByText('Signed in as')).toBeVisible();
  await page.click('button:has-text("My availability")'); await page.click('button:has-text("Save availability")');
  expect(await toastHas(page, /Availability saved/), 'the mentor session still works').toBe(true);
  await page.reload();
  await expect(page.getByText('Signed in as'), 'and survives a reload').toBeVisible();
});

test('a session deleted on the server sends the next click to the login screen with "Please log in again."', async ({ page, context }) => {
  await mentorLoginUI(page, 'Ananya');
  const m = (await context.cookies()).find(c => c.name === '__Host-lg_mentor');
  expect(!!m, 'the browser holds the mentor cookie').toBe(true);
  expect((await call('POST', '/api/logout', { as: 'mentor' }, { cookies: { mentor: m.value } })).status).toBe(200);   // the browser keeps its cookie
  await page.click('button:has-text("My availability")'); await page.click('button:has-text("Save availability")');
  await expect(page.getByRole('heading', { name: 'Mentor login' })).toBeVisible();
  await expect(page.locator('main .err')).toHaveText('Please log in again.');
});

test('owner sessions survive a demo reset; mentor sessions do not', async () => {
  const keep = cookie(await call('POST', '/api/admin/login', ADMIN), 'admin');
  const m = cookie(await codeLogin('mentor', SANA), 'mentor');
  const reset = await call('POST', '/api/admin/reset', {}, { cookies: { admin: owner } });
  expect(reset.status).toBe(200);
  expect(cookie(reset, 'admin').length, 'reset signs the owner in with a cookie').toBe(32);
  expect('token' in reset.data, 'the reset JSON carries no token').toBe(false);
  expect((await call('GET', '/api/admin/data', null, { cookies: { admin: keep } })).status, 'the other owner device stays signed in').toBe(200);
  expect((await call('GET', '/api/mentor/me', null, { cookies: { mentor: m } })).status, 'mentor sessions end with the reset').toBe(401);
});
