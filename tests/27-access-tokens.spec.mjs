// Task 23A: a student opens a booking or a research submission with its access token, never with a phone number.
import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { createCore } from '../functions/lib/core.mjs';
import { createAuth } from '../functions/lib/auth.mjs';
import { demoToken } from '../functions/lib/seed.mjs';
import { memoryStore } from './memory-store.mjs';
import { DEMO_ENV, api, resetData, firstOpenSlot, student, cookieToken, studentAuth } from './helpers.mjs';

const TOKEN = /^[A-Za-z0-9_-]{22,}$/;

// A demo core on a memory store: the showcase bookings BK-2001..2004 and RS-2001..2002 have known tokens.
function mk() {
  const store = memoryStore(); const core = createCore({ store, env: DEMO_ENV });
  const call = (m, p, b, t = '', ip = '1.1.1.1', bearer = studentAuth(m, p)) => core.handle(m, p, b || {}, ip, { admin: t, mentor: t }, undefined, bearer);
  return { store, call };
}
const login = async (call, kind, email) => cookieToken(await call('POST', `/api/${kind}/clerk-login`, {}, '', '1.1.1.1', 'Bearer demo:' + email));
async function newBooking(call, x) {
  const slot = (await call('GET', '/api/slots', { mentor: 'm1' })).data.days.flatMap(d => d.slots).find(s => s.state === 'open').key;
  return call('POST', '/api/bookings', student({ mentorId: 'm1', slot, ...x }));
}
async function newPaper(call) {
  const c = (await call('GET', '/api/challenge')).data; const [a, b] = c.q.match(/\d+/g).map(Number);
  return call('POST', '/api/research', { name: 'QA Student', phone: '9811100001', email: 'qa.student@gmail.com', college: 'ILS Law College, Pune', title: 'A test paper on arbitration', ptype: 'Journal article', service: 'check', agree: true, adult: true, file: { name: 'p.pdf', data: Buffer.from('%PDF-1.4 ' + 'x'.repeat(4000)).toString('base64') }, chalId: c.id, chalAns: String(a + b) });
}

// The 8 student routes a token opens. Payment retries also need the signed-in account that made the record (39-accounts). own: the record the route works on when it succeeds; req(id, extra): its path and body.
const ROUTES = [
  { name: 'bookings lookup', own: 'BK-2001', req: (id, x) => ['/api/bookings/lookup', { id, ...x }] },
  { name: 'bookings pick', own: 'BK-2003', req: (id, x) => [`/api/bookings/${id}/pick`, { ...x }] },
  { name: 'bookings msgs', own: 'BK-2001', req: (id, x) => [`/api/bookings/${id}/msgs`, { since: 0, ...x }] },
  { name: 'bookings msg', own: 'BK-2001', req: (id, x) => [`/api/bookings/${id}/msg`, { text: 'Hello from the test', ...x }] },
  { name: 'bookings room', own: 'BK-2001', req: (id, x) => [`/api/bookings/${id}/room`, { ...x }] },
  { name: 'bookings feedback', own: 'BK-2002', req: (id, x) => [`/api/bookings/${id}/feedback`, { rating: 5, text: 'Helpful', held: 'yes', ...x }] },
  { name: 'research lookup', own: 'RS-2001', req: (id, x) => ['/api/research/lookup', { id, ...x }] },
  { name: 'research report', own: 'RS-2001', req: (id, x) => ['/api/research/report', { id, ...x }] },
];
const unknownId = own => own.slice(0, 3) + '9999';
const otherBooking = own => (own === 'BK-2004' ? 'BK-2001' : 'BK-2004');

test.describe('core', () => {
  test.skip(({ isMobile }) => isMobile, 'core-level: runs once, in the desktop project');

  test('newAccessToken: 128 random bits as base64url, and an HMAC hex hash', async () => {
    const auth = createAuth({ store: memoryStore(), now: Date.now, pepper: 'test-only-pepper' });
    const a = await auth.newAccessToken(), b = await auth.newAccessToken();
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.token).not.toBe(b.token);
    expect(a.hash).not.toContain(a.token);
  });

  test('checkAccessToken: only the right token, compared as whole hashes', async () => {
    const auth = createAuth({ store: memoryStore(), now: Date.now, pepper: 'test-only-pepper' });
    const { token, hash } = await auth.newAccessToken();
    const flip = (s, i) => s.slice(0, i) + (s[i] === 'a' ? 'b' : 'a') + s.slice(i + 1);
    expect(await auth.checkAccessToken({ tokHash: hash }, token)).toBe(true);
    expect(await auth.checkAccessToken({}, token), 'no tokHash').toBe(false);
    for (const t of [undefined, null, 12345, [token], { token }]) expect(await auth.checkAccessToken({ tokHash: hash }, t), 'token ' + typeof t).toBe(false);
    expect(await auth.checkAccessToken({ tokHash: hash.slice(2) }, token), 'shorter hash').toBe(false);
    expect(await auth.checkAccessToken({ tokHash: hash + '00' }, token), 'longer hash').toBe(false);
    expect(await auth.checkAccessToken({ tokHash: flip(hash, 0) }, token), 'hash differs at the first character').toBe(false);
    expect(await auth.checkAccessToken({ tokHash: flip(hash, 63) }, token), 'hash differs at the last character').toBe(false);
    expect(await auth.checkAccessToken({ tokHash: hash }, flip(token, 0)), 'token differs at the first character').toBe(false);
    expect(await auth.checkAccessToken({ tokHash: hash }, flip(token, 21)), 'token differs at the last character').toBe(false);
    // the same token under another pepper does not open the record
    const other = createAuth({ store: memoryStore(), now: Date.now, pepper: 'another-pepper' });
    expect(await other.checkAccessToken({ tokHash: hash }, token)).toBe(false);
  });

  test('only auth.mjs names tokHash, and nothing compares it with === or startsWith', () => {
    const dir = new URL('../functions/lib/', import.meta.url);
    const files = [...readdirSync(dir).filter(f => f.endsWith('.mjs')), ...readdirSync(new URL('routes/', dir)).map(f => 'routes/' + f)];
    const naming = files.filter(f => readFileSync(new URL(f, dir), 'utf8').includes('tokHash'));
    expect(naming).toEqual(['auth.mjs']);
    const src = readFileSync(new URL('auth.mjs', dir), 'utf8');
    expect(src).not.toMatch(/tokHash\s*[!=]==|[!=]==\s*\w*\.?tokHash|tokHash\.startsWith/);
  });

  test('a new booking and a new submission reply with a token; only its hash is stored', async () => {
    const { store, call } = mk();
    const b = await newBooking(call); const r = await newPaper(call);
    expect(b.status).toBe(200); expect(r.status).toBe(200);
    expect(b.data.accessToken).toMatch(TOKEN); expect(r.data.accessToken).toMatch(TOKEN);
    const bk = await store.get('booking', b.data.booking.id), rs = await store.get('research', r.data.submission.id);
    expect(bk.tokHash).toMatch(/^[0-9a-f]{64}$/); expect(rs.tokHash).toMatch(/^[0-9a-f]{64}$/);
    const all = store.dump();
    for (const t of [b.data.accessToken, r.data.accessToken]) expect(all).not.toContain(t);
    expect(all).not.toContain('accessToken');
  });

  test('a failed payment still gets a token, so the student can open it and pay again', async () => {
    const { call } = mk();
    const b = await newBooking(call, { simulateFail: true });
    expect(b.data.booking.pay).toBe('failed'); expect(b.data.accessToken).toMatch(TOKEN);
    expect((await call('POST', '/api/bookings/lookup', { id: b.data.booking.id, token: b.data.accessToken })).status).toBe(200);
  });

  test('every student route: wrong, missing, wrong-type and another record\'s token give the unknown-ID 404, and change nothing', async () => {
    const { store, call } = mk();
    await call('GET', '/api/mentors');   // seeds, and runs the mail sweep before the store is compared
    // every table but rate: a miss adds to the lookup counters (Task 24)
    const records = () => { const d = JSON.parse(store.dump()); delete d.rate; return JSON.stringify(d); };
    for (const [i, rt] of ROUTES.entries()) {
      const ip = '10.0.1.' + i;   // one address per route keeps its 11 misses under the Task 24 lookup limits
      const [upath, ubody] = rt.req(unknownId(rt.own), { token: demoToken(rt.own) });
      const unknown = await call('POST', upath, ubody, '', ip);
      expect(unknown.status, rt.name + ' unknown ID').toBe(404);
      const bad = [
        ['wrong token', { token: 'x'.repeat(22) }],
        ['no token', {}],
        ['empty token', { token: '' }],
        ['number token', { token: 12345 }],
        ['array token', { token: [demoToken(rt.own)] }],
        ['object token', { token: { t: demoToken(rt.own) } }],
        ['phone alone', { phone: '9800000001' }],
        ['phone and a wrong token', { phone: '9800000001', token: 'x'.repeat(22) }],
        ['another booking\'s token', { token: demoToken(otherBooking(rt.own)) }],
        [rt.own.startsWith('BK') ? 'a research token' : 'a booking token', { token: demoToken(rt.own.startsWith('BK') ? 'RS-2001' : 'BK-2001') }],
      ];
      for (const [label, x] of bad) {
        const before = records();
        const [p, body] = rt.req(rt.own, x);
        const r = await call('POST', p, body, '', ip);
        expect({ status: r.status, data: r.data }, `${rt.name}: ${label}`).toEqual({ status: unknown.status, data: unknown.data });
        expect(records() === before, `${rt.name}: ${label} changed the store`).toBe(true);
      }
    }
  });

  test('a booking ID on a research route and a research ID on a booking route, each with its own token, give 404', async () => {
    const { call } = mk();
    expect((await call('POST', '/api/research/lookup', { id: 'BK-2001', token: demoToken('BK-2001') })).status).toBe(404);
    expect((await call('POST', '/api/bookings/lookup', { id: 'RS-2001', token: demoToken('RS-2001') })).status).toBe(404);
    expect((await call('POST', '/api/bookings/RS-2001/msgs', { token: demoToken('RS-2001') })).status).toBe(404);
  });

  test('every student route works with the right token', async () => {
    const { call } = mk();
    const alt = (await call('POST', '/api/bookings/lookup', { id: 'BK-2003', token: demoToken('BK-2003') })).data.booking.alts[0].key;
    for (const rt of ROUTES) {
      const [p, body] = rt.req(rt.own, { token: demoToken(rt.own), ...(rt.name === 'bookings pick' ? { slot: alt } : {}) });
      const r = await call('POST', p, body);
      expect(r.status, rt.name + ' ' + JSON.stringify(r.data).slice(0, 200)).toBe(200);
    }
  });

  test('a payment retry with the right token but no owning account gives the same 404', async () => {
    const { call } = mk();
    const r = await call('POST', '/api/research/retry', { id: 'RS-2002', token: demoToken('RS-2002') });
    expect(r.status).toBe(404); expect(r.data.error).toBe('That link did not work. It may be wrong or replaced by a newer one.');
  });

  test('a record from before accounts (no account) can be retried by a student signed in with its email, and by nobody else', async () => {
    const { store, call } = mk();
    const retry = (id, email) => call('POST', `/api/${id.startsWith('RS') ? 'research/retry' : 'bookings/' + id + '/retry'}`, { id, token: demoToken(id) }, '', '1.1.1.1', 'Bearer demo:' + email);
    await call('GET', '/api/mentors');   // seeds
    expect((await store.get('research', 'RS-2002')).account).toBeFalsy();
    expect((await retry('RS-2002', 'someone.else@gmail.com')).status).toBe(404);
    const r = await retry('RS-2002', 'Ananya.Verma@example.com');   // the same verified email is the same person
    expect(r.status, JSON.stringify(r.data)).toBe(200);
  });

  test('the old ID-plus-phone lookup is gone', async () => {
    const { call } = mk();
    const b = await newBooking(call, { phone: '9811100099' });
    expect((await call('POST', '/api/bookings/lookup', { id: b.data.booking.id, phone: '9811100099' })).status).toBe(404);
    expect((await call('POST', '/api/research/lookup', { id: 'RS-2001', phone: '9800000001' })).status).toBe(404);
  });

  test('no token in console output, the audit log, the outbox or any later reply', async () => {
    const { store, call } = mk();
    const seen = []; const real = {};
    for (const k of ['log', 'info', 'warn', 'error']) { real[k] = console[k]; console[k] = (...a) => { seen.push(a.map(x => { try { return typeof x === 'string' ? x : JSON.stringify(x) + String(x); } catch (e) { return String(x); } }).join(' ')); }; }
    const replies = [];
    let tokens;
    try {
      const b = await newBooking(call); const id = b.data.booking.id, t = b.data.accessToken;
      const r = await newPaper(call); const rid = r.data.submission.id, rt = r.data.accessToken;
      tokens = [t, rt];
      const at = cookieToken(await call('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' }));
      const alt = (await call('POST', '/api/bookings/lookup', { id: 'BK-2003', token: demoToken('BK-2003') })).data.booking.alts[0].key;
      for (const [p, body, tok] of [
        ['/api/bookings/lookup', { id }, t], [`/api/bookings/${id}/msg`, { text: 'Hello mentor' }, t], [`/api/bookings/${id}/msgs`, { since: 0 }, t],
        [`/api/bookings/${id}/room`, {}, t], [`/api/bookings/${id}/feedback`, { rating: 5 }, t], [`/api/bookings/${id}/pick`, { slot: alt }, t],
        [`/api/bookings/${id}/msg`, { text: 'x' }, 'wrong'],
        ['/api/research/lookup', { id: rid }, rt], ['/api/research/report', { id: rid }, rt], ['/api/research/retry', { id: rid }, rt], ['/api/research/lookup', { id: rid }, 'wrong'],
      ]) replies.push(await call('POST', p, { ...body, token: tok }));
      replies.push(await call('POST', `/api/admin/bookings/${id}/access-link`, {}, at));
      replies.push(await call('GET', '/api/admin/data', {}, at));
    } finally { Object.assign(console, real); }
    const audit = JSON.stringify(await store.all('audit')), mail = await store.all('mail');
    for (const t of tokens) {
      expect(seen.join('\n'), 'console').not.toContain(t);
      expect(audit, 'audit log').not.toContain(t);
      expect(JSON.stringify(mail), 'outbox').not.toContain(t);
      expect(JSON.stringify(replies), 'replies').not.toContain(t);
    }
    const paid = mail.find(m => m.kind === 'student_paid' && m.body && m.body.includes('/#track?id='));
    expect(paid, 'the booking email links to the track page').toBeTruthy();
    expect(paid.body).toMatch(/\/#track\?id=BK-\d+&t=••••••/);
    expect(mail.find(m => m.kind === 'research_paid').body).toMatch(/\/#track\?id=RS-\d+&t=••••••/);
  });

  test('admin, mentor, student and research views never carry tokHash', async () => {
    const { call } = mk();
    await newBooking(call); await newPaper(call);
    const at = cookieToken(await call('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' }));
    const admin = await call('GET', '/api/admin/data', {}, at);
    expect(admin.data.bookings.length).toBeGreaterThan(0); expect(admin.data.research.length).toBeGreaterThan(0);
    expect(JSON.stringify(admin.data)).not.toContain('tokHash');
    const mt = await login(call, 'mentor', 'meera.kulkarni@example.com');
    const me = await call('GET', '/api/mentor/me', {}, mt);
    expect(me.status).toBe(200); expect(JSON.stringify(me.data)).not.toContain('tokHash');
    for (const [p, id] of [['/api/bookings/lookup', 'BK-2001'], ['/api/research/lookup', 'RS-2001']]) {
      const r = await call('POST', p, { id, token: demoToken(id) });
      expect(r.status).toBe(200); expect(JSON.stringify(r.data)).not.toContain('tokHash');
    }
  });

  test('admin access link: a new token replaces the old one, and needs the right permission', async () => {
    const { store, call } = mk();
    const rahul = await login(call, 'team', 'rahul.verma@example.com');   // bookings, no research
    const sneha = await login(call, 'team', 'sneha.pillai@example.com');  // research, no bookings
    expect((await call('POST', '/api/admin/bookings/BK-2001/access-link', {})).status, 'no session').toBe(401);
    expect((await call('POST', '/api/admin/bookings/BK-2001/access-link', {}, sneha)).status, 'staff without bookings').toBe(403);
    expect((await call('POST', '/api/admin/research/RS-2001/access-link', {}, rahul)).status, 'staff without research').toBe(403);
    expect((await call('POST', '/api/admin/bookings/BK-9999/access-link', {}, rahul)).status, 'unknown booking').toBe(404);

    const r = await call('POST', '/api/admin/bookings/BK-2001/access-link', {}, rahul);
    expect(r.status).toBe(200); expect(r.data.accessToken).toMatch(TOKEN); expect(r.data.id).toBe('BK-2001');
    expect((await call('POST', '/api/bookings/lookup', { id: 'BK-2001', token: demoToken('BK-2001') })).status, 'old token').toBe(404);
    expect((await call('POST', '/api/bookings/lookup', { id: 'BK-2001', token: r.data.accessToken })).status, 'new token').toBe(200);

    const s = await call('POST', '/api/admin/research/RS-2001/access-link', {}, sneha);
    expect(s.status).toBe(200); expect(s.data.accessToken).toMatch(TOKEN);
    expect((await call('POST', '/api/research/lookup', { id: 'RS-2001', token: demoToken('RS-2001') })).status, 'old research token').toBe(404);
    expect((await call('POST', '/api/research/lookup', { id: 'RS-2001', token: s.data.accessToken })).status, 'new research token').toBe(200);

    const audit = await store.all('audit');
    const line = audit.find(a => /BK-2001/.test(a.text) && /access link/i.test(a.text));
    expect(line, 'audit names the booking').toBeTruthy();
    expect(JSON.stringify(audit)).not.toContain(r.data.accessToken);
    expect(JSON.stringify(audit)).not.toContain(s.data.accessToken);
  });
});

test.describe('page', () => {
  test.beforeAll(async () => { await resetData(); });

  // Watches every request URL, Referer header and console message for the token.
  function watch(page) {
    const seen = [];
    page.on('request', r => { seen.push(r.url()); const h = r.headers(); if (h.referer) seen.push(h.referer); });
    page.on('console', m => seen.push(m.text()));
    return seen;
  }

  test('the confirmation link opens the booking, keeps the fragment and stores nothing', async ({ page }) => {
    const b = (await api('POST', '/api/bookings', student({ mentorId: 'm1', slot: await firstOpenSlot('m1'), phone: '9811127001' }))).data;
    const seen = watch(page);
    const hash = `#track?id=${b.booking.id}&t=${b.accessToken}`;
    await page.goto('/' + hash);
    await expect(page.locator('[data-t="trk-res"]')).toContainText(b.booking.id);
    expect(await page.evaluate(() => location.hash)).toBe(hash);
    const stored = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
    expect(stored).not.toContain(b.accessToken);
    await page.fill('[data-t="trk-chat"]', 'Hello from the link test'); await page.click('#track .chatin button');
    await expect(page.locator('#track .chatlog')).toContainText('Hello from the link test');
    expect(seen.filter(s => s.includes(b.accessToken))).toEqual([]);
  });

  test('a research link opens the submission', async ({ page }) => {
    await page.goto(`/#track?id=RS-2001&t=${demoToken('RS-2001')}`);
    await expect(page.locator('#rs-result')).toContainText('RS-2001');
  });

  test('a visit with no token asks for the link and has no phone field', async ({ page }) => {
    await page.goto('/#track');
    await expect(page.locator('#track')).toContainText('Open the link from your confirmation. Lost it? Contact us.');
    await expect(page.locator('#research')).toContainText('Open the link from your confirmation. Lost it? Contact us.');
    await expect(page.locator('[data-t="trk-phone"], [data-t="rs-phone"]')).toHaveCount(0);
  });

  test('a wrong token shows an error, not the booking', async ({ page }) => {
    await page.goto(`/#track?id=BK-2001&t=${'x'.repeat(22)}`);
    await expect(page.locator('#track .err')).toBeVisible();
    await expect(page.locator('[data-t="trk-res"]')).toHaveCount(0);
  });
});
