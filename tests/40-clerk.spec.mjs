// Clerk sign-in, checked at module level with locally made keys: no test here calls Clerk's servers.
import { test, expect } from '@playwright/test';
import { clerkMode, frontendOf, createClerk } from '../functions/lib/clerk.mjs';
import { onlyDesktop } from './helpers.mjs';

onlyDesktop(test);

const b64u = x => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
export const STAGING = 'https://legiloom-staging.pages.dev';
export const PK_TEST = 'pk_test_' + Buffer.from('test-app.clerk.accounts.dev$').toString('base64');
export const PK_LIVE = 'pk_live_' + Buffer.from('clerk.academia.legiloom.org$').toString('base64');
export const CLERK_ENV = { SITE_URL: STAGING, CLERK_PUBLISHABLE_KEY: PK_TEST, CLERK_SECRET_KEY: 'sk_test_only' };
const ISS = 'https://test-app.clerk.accounts.dev';

// A fake Clerk: its own RSA key, a JWKS address and a Backend API with users you add.
// One key pair for the whole file, as one Clerk instance has: the server caches an instance's keys per worker.
let PAIR;
export async function fakeClerk() {
  const pair = PAIR || (PAIR = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']));
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const users = {}; const calls = { jwks: 0, user: 0, del: 0 }; let down = false;
  const t = () => Math.floor(Date.now() / 1000);
  async function sign(claims = {}, header = {}) {
    const h = b64u({ alg: 'RS256', kid: 'k1', typ: 'JWT', ...header });
    const p = b64u({ iss: ISS, sub: 'user_1', sid: 'sess_1', azp: STAGING, iat: t() - 5, nbf: t() - 5, exp: t() + 60, v: 2, ...claims });
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(h + '.' + p));
    return h + '.' + p + '.' + Buffer.from(sig).toString('base64url');
  }
  // emails: [[address, verified, strategy]]; the first is primary
  function addUser(id, emails, name = 'Priya Nair') {
    const [first, ...last] = name.split(' ');
    users[id] = { id, first_name: first, last_name: last.join(' '), primary_email_address_id: 'e0',
      email_addresses: emails.map(([email_address, ok, strategy], i) => ({ id: 'e' + i, email_address, verification: { status: ok ? 'verified' : 'unverified', strategy: strategy || 'email_code' } })) };
  }
  async function fetch(url, opts = {}) {
    if (down) throw new Error('offline');
    url = String(url);
    if (url === ISS + '/.well-known/jwks.json') { calls.jwks++; return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }); }
    const m = url.match(/^https:\/\/api\.clerk\.com\/v1\/users\/([^/?]+)$/);
    if (m) {
      if ((opts.headers || {}).authorization !== 'Bearer sk_test_only') return new Response('{}', { status: 401 });
      if ((opts.method || 'GET') === 'DELETE') { calls.del++; const had = !!users[m[1]]; delete users[m[1]]; return new Response('{}', { status: had ? 200 : 404 }); }
      calls.user++; return users[m[1]] ? new Response(JSON.stringify(users[m[1]]), { status: 200 }) : new Response('{}', { status: 404 });
    }
    return new Response('{}', { status: 404 });
  }
  return { sign, addUser, fetch, calls, users, setDown: v => { down = v; }, pair };
}

test('clerkMode: test keys only on staging or local, live keys only on production', () => {
  const live = { CLERK_PUBLISHABLE_KEY: PK_LIVE, CLERK_SECRET_KEY: 'sk_live_x' };
  const test_ = { CLERK_PUBLISHABLE_KEY: PK_TEST, CLERK_SECRET_KEY: 'sk_test_x' };
  const prod = 'https://academia.legiloom.org';
  expect(clerkMode({ SITE_URL: STAGING, ...test_ })).toBe('clerk');
  expect(clerkMode({ SITE_URL: 'http://localhost', ...test_ })).toBe('clerk');
  expect(clerkMode({ SITE_URL: prod, ...live })).toBe('clerk');
  expect(clerkMode({ SITE_URL: prod, ...test_ })).toBe('off');                        // test keys on production
  expect(clerkMode({ SITE_URL: STAGING, ...live })).toBe('off');                      // live keys on staging
  expect(clerkMode({ SITE_URL: prod, CLERK_PUBLISHABLE_KEY: PK_LIVE, CLERK_SECRET_KEY: 'sk_test_x' })).toBe('off');   // mixed
  expect(clerkMode({ SITE_URL: STAGING, CLERK_PUBLISHABLE_KEY: PK_TEST })).toBe('off');                               // secret missing
  expect(clerkMode({ SITE_URL: prod, ...live, SITE_GUESSED: true })).toBe('off');     // SITE_URL guessed from the request
  expect(clerkMode({ SITE_URL: 'http://academia.legiloom.org', ...live })).toBe('off');
  expect(clerkMode({ SITE_URL: STAGING, DEMO_MODE: 'true' })).toBe('demo');
  expect(clerkMode({ SITE_URL: prod, DEMO_MODE: 'true' })).toBe('off');
  expect(clerkMode({ SITE_URL: STAGING })).toBe('off');
  expect(clerkMode({ SITE_URL: STAGING, CLERK_PUBLISHABLE_KEY: 'pk_test_!!!', CLERK_SECRET_KEY: 'sk_test_x' })).toBe('off');   // undecodable key
  expect(frontendOf(PK_TEST)).toBe('test-app.clerk.accounts.dev');
  expect(frontendOf('pk_test_ZWxlY3RyaWMtY295b3RlLTYzNTcuY2xlcmsuYWNjb3VudHMuZGV2JA')).toBe('electric-coyote-6357.clerk.accounts.dev');
});

test('verify: only a good RS256 token from this instance for this site passes', async () => {
  const k = await fakeClerk(); const c = createClerk({ env: CLERK_ENV, fetch: k.fetch });
  const t = Math.floor(Date.now() / 1000);
  expect(await c.verify('Bearer ' + await k.sign())).toEqual({ sub: 'user_1', sid: 'sess_1' });
  const bad = async (name, tok) => expect((await c.verify(tok)).status, name).toBe(401);
  await bad('missing', ''); await bad('not bearer', await k.sign());
  await bad('garbage', 'Bearer abc.def.ghi');
  const good = await k.sign(); const [h, p] = good.split('.');
  await bad('bad signature', 'Bearer ' + h + '.' + p + '.' + b64u('x'.repeat(256)));
  await bad('alg none', 'Bearer ' + b64u({ alg: 'none', kid: 'k1' }) + '.' + p + '.');
  await bad('HS256', 'Bearer ' + await k.sign({}, { alg: 'HS256' }));
  await bad('expired', 'Bearer ' + await k.sign({ exp: t - 30 }));
  await bad('not yet valid', 'Bearer ' + await k.sign({ nbf: t + 60 }));
  await bad('other issuer', 'Bearer ' + await k.sign({ iss: 'https://evil.clerk.accounts.dev' }));
  await bad('other site', 'Bearer ' + await k.sign({ azp: 'https://evil.example' }));
  await bad('no azp', 'Bearer ' + await k.sign({ azp: undefined }));
  await bad('pending session', 'Bearer ' + await k.sign({ sts: 'pending' }));
  await bad('no sid', 'Bearer ' + await k.sign({ sid: undefined }));
  await bad('not a user', 'Bearer ' + await k.sign({ sub: 'org_1' }));
  await bad('demo token with demo off', 'Bearer demo:student@gmail.com');
});

test('verify: an unknown key id refetches the keys once, then refuses; an unreachable Clerk is 503', async () => {
  const k = await fakeClerk(); const c = createClerk({ env: { ...CLERK_ENV, CLERK_PUBLISHABLE_KEY: 'pk_test_' + Buffer.from('test-app.clerk.accounts.dev$x').toString('base64') }, fetch: k.fetch });
  expect((await c.verify('Bearer ' + await k.sign())).sub).toBeUndefined();   // a different instance key: a different host, never trusted
  const clock = { t: Date.now() };
  const c2 = createClerk({ env: CLERK_ENV, fetch: k.fetch, cache: new Map(), now: () => clock.t });
  expect((await c2.verify('Bearer ' + await k.sign())).sub).toBe('user_1');
  const before = k.calls.jwks;
  expect((await c2.verify('Bearer ' + await k.sign({}, { kid: 'rotated' }))).status).toBe(401);
  expect(k.calls.jwks - before, 'keys fetched a moment ago are not fetched again').toBe(0);
  clock.t += 61000;
  expect((await c2.verify('Bearer ' + await k.sign({}, { kid: 'rotated' }))).status).toBe(401);
  expect((await c2.verify('Bearer ' + await k.sign({}, { kid: 'rotated' }))).status).toBe(401);
  expect(k.calls.jwks - before).toBe(1);   // at most one refetch a minute
  k.setDown(true);
  expect((await createClerk({ env: CLERK_ENV, fetch: k.fetch, cache: new Map() }).verify('Bearer ' + await k.sign())).status).toBe(503);
});

test('user: only verified addresses count; the primary only when verified; a Google address only when Clerk verified it', async () => {
  const k = await fakeClerk(); const c = createClerk({ env: CLERK_ENV, fetch: k.fetch });
  k.addUser('user_1', [['Priya@Gmail.com', true], ['old@example.com', false], ['work@chambers.in', true, 'from_oauth_google']]);
  expect(await c.user('user_1')).toEqual({ id: 'user_1', primary: 'priya@gmail.com', emails: ['priya@gmail.com', 'work@chambers.in'], name: 'Priya Nair' });
  k.addUser('user_2', [['new@gmail.com', false, 'from_oauth_google'], ['x@y.in', true]]);
  expect(await c.user('user_2')).toEqual({ id: 'user_2', primary: '', emails: ['x@y.in'], name: 'Priya Nair' });
  expect(await c.user('user_404')).toBeNull();
  expect(await c.user('../users')).toBeNull();   // never builds another API address
  expect(await c.remove('user_2')).toBe(true); expect(k.users.user_2).toBeUndefined();
  k.setDown(true); expect((await c.user('user_1')).status).toBe(503);
});

// ---- the D1 mirror, through the core ----
import { createCore } from '../functions/lib/core.mjs';
import { memoryStore } from './memory-store.mjs';
import { DEMO_ENV } from './helpers.mjs';

async function site(env = CLERK_ENV, { lag = false } = {}) {
  const k = await fakeClerk(); const store = memoryStore({ lag });
  const core = createCore({ store, env, clerkFetch: k.fetch });
  const call = (m, path, body, bearer, ip = '1.1.1.1', cookies = {}) => core.handle(m, path, body || {}, ip, cookies, undefined, bearer);
  const me = async (claims, ip) => call('GET', '/api/me', {}, 'Bearer ' + await k.sign(claims), ip);
  return { k, store, core, call, me };
}

test('first sign-in mirrors the verified email into one account; the same session makes no more Clerk calls', async () => {
  const { k, store, me } = await site();
  k.addUser('user_1', [['Priya@Gmail.com', true]]);
  const r = await me();
  expect(r.status).toBe(200);
  expect(r.data.account).toMatchObject({ name: 'Priya Nair', email: 'priya@gmail.com', phone: '', blocked: false });
  expect(store.count('account')).toBe(1); expect(store.count('acctclerk')).toBe(1); expect(store.count('acctmail')).toBe(1);
  const calls = k.calls.user; await me(); await me();
  expect(k.calls.user, 'same sid: no Backend API call').toBe(calls);
  await me({ sid: 'sess_2' });
  expect(k.calls.user, 'a new session syncs once').toBe(calls + 1);
});

test('two first sign-ins at the same moment make one account', async () => {
  const { k, store, me } = await site(CLERK_ENV, { lag: true });
  k.addUser('user_1', [['priya@gmail.com', true]]);
  const rs = await Promise.all([me({ sid: 'a' }), me({ sid: 'b' }), me({ sid: 'c' })]);
  expect(rs.map(r => r.status)).toEqual([200, 200, 200]);
  expect(store.count('account')).toBe(1);
  expect(new Set(rs.map(r => r.data.account.email)).size).toBe(1);
});

test('an unverified primary email gets 403 and no rows; a re-created Clerk user with the same email keeps the account', async () => {
  const { k, store, me, call } = await site();
  k.addUser('user_1', [['new@gmail.com', false, 'from_oauth_google'], ['other@gmail.com', true]]);
  const r = await me();
  expect(r.status).toBe(403); expect(r.data.error).toBe('Verify your email in Manage account first.');
  expect(store.count('account') + store.count('acctmail') + store.count('acctclerk')).toBe(0);
  k.addUser('user_2', [['asha@gmail.com', true]]); await me({ sub: 'user_2' });
  const first = (await store.all('account'))[0];
  k.addUser('user_3', [['asha@gmail.com', true]]);                    // the old Clerk user was deleted, a new one signed up
  expect((await me({ sub: 'user_3', sid: 's3' })).status).toBe(200);
  expect(store.count('account')).toBe(1);
  expect((await store.get('acctclerk', 'user_3')).id).toBe(first.id);
  expect((await call('GET', '/api/me', {}, '')).status).toBe(401);
});

test('an email change in Clerk moves the email lock at the next session', async () => {
  const { k, store, me } = await site();
  k.addUser('user_1', [['old@gmail.com', true]]); await me();
  const id = (await store.get('acctmail', 'old@gmail.com')).id;
  k.addUser('user_1', [['new@gmail.com', true]]);
  expect((await me()).data.account.email, 'same session: not yet').toBe('old@gmail.com');
  expect((await me({ sid: 'sess_9' })).data.account.email).toBe('new@gmail.com');
  expect(await store.get('acctmail', 'old@gmail.com')).toBeNull();
  expect((await store.get('acctmail', 'new@gmail.com')).id).toBe(id);
});

test('the demo identity works only in demo mode; with sign-in off the answer is 503', async () => {
  const demo = await site(DEMO_ENV);
  const r = await demo.call('GET', '/api/me', {}, 'Bearer demo:asha.rao@gmail.com');
  expect(r.status).toBe(200); expect(r.data.account.email).toBe('asha.rao@gmail.com');
  expect((await demo.call('GET', '/api/me', {}, 'Bearer demo:not-an-email')).status).toBe(401);
  const real = await site();
  expect((await real.call('GET', '/api/me', {}, 'Bearer demo:asha.rao@gmail.com')).status).toBe(401);
  const off = await site({ SITE_URL: 'https://academia.legiloom.org', CLERK_PUBLISHABLE_KEY: PK_TEST, CLERK_SECRET_KEY: 'sk_test_only' });
  expect((await off.call('GET', '/api/me', {}, 'Bearer ' + await off.k.sign())).status).toBe(503);
  expect((await off.call('GET', '/api/health')).data.accounts).toBe('not configured');
  expect((await real.call('GET', '/api/health')).data.accounts).toBe('clerk');
  expect((await demo.call('GET', '/api/session')).data).toMatchObject({ accounts: 'demo', clerkKey: '' });
  expect((await real.call('GET', '/api/session')).data).toMatchObject({ accounts: 'clerk', clerkKey: PK_TEST });
});
