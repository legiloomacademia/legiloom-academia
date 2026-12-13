// Mentor and team login through Clerk: only an email Clerk verified, registered by the owner, opens a console.
// Emailed login codes are gone. A fake Clerk answers; no test calls Clerk.
import { test, expect } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { memoryStore } from './memory-store.mjs';
import { fakeClerk, CLERK_ENV } from './fake-clerk.mjs';
import { onlyDesktop, cookieToken, sessKey } from './helpers.mjs';

onlyDesktop(test);
const ENV = { ...CLERK_ENV, SESSION_PEPPER: 'test-only', ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'test-only', OTP_IP_LIMIT: '1000' };
const asha = { id: 'm1', name: 'Asha Rao', email: 'asha@example.com', phone: '9811100001', cat: 'litigation', active: true };
const desk = { id: 's1', name: 'Desk Staff', email: 'desk@example.com', phone: '9811100002', active: true, perms: ['bookings'] };

async function site(env = ENV) {
  const k = await fakeClerk(), store = memoryStore();
  await store.put('mentor', 'm1', asha); await store.put('staff', 's1', desk);
  const core = createCore({ store, env, clerkFetch: k.fetch });
  const call = (m, path, body, cookies = {}, bearer = '', ip = '1.1.1.1') => core.handle(m, path, body || {}, ip, cookies, undefined, bearer);
  const login = async (kind, sub, ip) => call('POST', `/api/${kind}/clerk-login`, {}, {}, 'Bearer ' + await k.sign({ sub, sid: 'sess_' + sub }), ip);
  const owner = cookieToken(await call('POST', '/api/admin/login', { email: 'owner@example.com', password: 'test-only' }));
  return { k, store, core, call, login, owner };
}

test('a mentor logs in with any address Clerk verified, whatever its letter case', async () => {
  const { k, store, call, login } = await site();
  k.addUser('user_a', [['asha.personal@gmail.com', true], ['ASHA@Example.com', true, 'from_oauth_google']]);
  const r = await login('mentor', 'user_a');
  expect(r.status).toBe(200); expect(r.data).toEqual({ name: 'Asha Rao' });
  const tok = cookieToken(r);
  expect((await store.get('sess', sessKey(tok)))).toMatchObject({ role: 'mentor', sub: 'm1', clerk: 'user_a', email: 'asha@example.com' });
  expect((await call('GET', '/api/mentor/me', {}, { mentor: tok })).status).toBe(200);
  k.addUser('user_d', [['desk@example.com', true]]);
  const t = await login('team', 'user_d');
  expect(t.status).toBe(200);
  expect((await call('GET', '/api/admin/data', {}, { admin: cookieToken(t) })).status).toBe(200);
});

test('an unverified address, an unknown one, the other role and a paused account open nothing', async () => {
  const { k, store, call, login, owner } = await site();
  k.addUser('user_u', [['new.person@gmail.com', true], ['asha@example.com', false, 'from_oauth_google']]);   // Asha's address, but Clerk has not verified it here
  const u = await login('mentor', 'user_u');
  expect(u.status).toBe(403); expect(u.data).toMatchObject({ request: { status: 'none' }, email: 'new.person@gmail.com' }); expect(u.cookies).toBeUndefined();
  k.addUser('user_d', [['desk@example.com', true]]);
  const other = await login('mentor', 'user_d');
  expect(other.status).toBe(403); expect(other.data.error).toBe('This email is a team login. Use Team login.');
  expect((await call('POST', '/api/admin/mentors/m1/action', { action: 'pause' }, { admin: owner })).status).toBe(200);
  k.addUser('user_a', [['asha@example.com', true]]);
  const p = await login('mentor', 'user_a');
  expect(p.status).toBe(403); expect(p.data.error).toBe('Your access has been paused by the admin.');
  expect(store.count('sess')).toBe(1);   // only the owner
  expect((await call('POST', '/api/mentor/clerk-login', {}, {}, 'Bearer abc.def.ghi')).status).toBe(401);
  expect((await call('POST', '/api/mentor/clerk-login', {}, {}, '')).status).toBe(401);
});

test('a pause, a revoke or an email change by the owner ends a session on the next call', async () => {
  const { k, call, login, owner, store } = await site();
  k.addUser('user_a', [['asha@example.com', true]]); k.addUser('user_d', [['desk@example.com', true]]);
  const m = cookieToken(await login('mentor', 'user_a')), d = cookieToken(await login('team', 'user_d'));
  await call('POST', '/api/admin/mentors/m1/action', { action: 'pause' }, { admin: owner });
  expect((await call('GET', '/api/mentor/me', {}, { mentor: m })).status).toBe(401);
  expect(await store.get('sess', sessKey(m)), 'a pause deletes the session row').toBeNull();
  await call('POST', '/api/admin/team/s1/action', { action: 'revoke' }, { admin: owner });
  expect((await call('GET', '/api/admin/data', {}, { admin: d })).status).toBe(401);
  await call('POST', '/api/admin/mentors/m1/action', { action: 'restore' }, { admin: owner });
  const m2 = cookieToken(await login('mentor', 'user_a'));
  await store.put('mentor', 'm1', { ...(await store.get('mentor', 'm1')), email: 'asha.new@example.com' });
  expect((await call('GET', '/api/mentor/me', {}, { mentor: m2 })).status, 'the registered email changed').toBe(401);
  const log = (await call('GET', '/api/admin/data', {}, { admin: owner })).data.log.join('\n');
  expect(log).toMatch(/Admin · Asha Rao access revoked/); expect(log).toMatch(/Admin · Desk Staff access revoked/);
});

test('every 5 minutes the session re-checks Clerk: a removed address ends it; Clerk being down does not', async () => {
  const { k, call, login, store } = await site();
  k.addUser('user_a', [['asha@example.com', true]]);
  const m = cookieToken(await login('mentor', 'user_a')); const key = sessKey(m);
  const age = async ms => store.put('sess', key, { ...(await store.get('sess', key)), chk: Date.now() - ms });
  const calls = k.calls.user;
  expect((await call('GET', '/api/mentor/me', {}, { mentor: m })).status).toBe(200);
  expect(k.calls.user, 'checked a moment ago: no Clerk call').toBe(calls);
  await age(6 * 60000); k.setDown(true);
  expect((await call('GET', '/api/mentor/me', {}, { mentor: m })).status, 'Clerk down: the session goes on').toBe(200);
  k.setDown(false);
  expect((await call('GET', '/api/mentor/me', {}, { mentor: m })).status).toBe(200);
  expect((await store.get('sess', key)).chk).toBeGreaterThan(Date.now() - 5000);
  await age(6 * 60000); k.addUser('user_a', [['asha@example.com', false]]);
  expect((await call('GET', '/api/mentor/me', {}, { mentor: m })).status).toBe(401);
  expect(await store.get('sess', key)).toBeNull();
});

test('emailed login codes are gone, and login attempts are limited per network', async () => {
  const { k, call, login } = await site({ ...ENV, OTP_IP_LIMIT: '3' });
  for (const kind of ['mentor', 'team']) for (const p of ['otp', 'login']) {
    const r = await call('POST', `/api/${kind}/${p}`, { email: 'asha@example.com', code: '123456' });
    expect(r.status, kind + p).toBe(kind === 'mentor' ? 401 : 404);   // mentor paths fall through to the console, which needs a session
    expect(r.cookies, kind + p).toBeUndefined();
  }
  k.addUser('user_a', [['asha@example.com', true]]);
  for (let i = 0; i < 3; i++) expect((await login('mentor', 'user_a', '2.2.2.2')).status).toBe(200);
  const r = await login('mentor', 'user_a', '2.2.2.2');
  expect(r.status).toBe(429); expect(r.data.error).toBe('Too many login attempts. Wait 15 minutes.');
  expect((await login('mentor', 'user_a', '3.3.3.3')).status).toBe(200);
});

test('with sign-in off, mentor and team login answer 503 and the owner login still works', async () => {
  const { call, login, owner } = await site({ ...ENV, SITE_URL: 'https://academia.legiloom.org' });   // test keys on production
  expect((await login('mentor', 'user_a')).status).toBe(503);
  expect(owner).toBeTruthy();
});
