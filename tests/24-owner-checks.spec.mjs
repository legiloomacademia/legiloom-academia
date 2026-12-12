// Task 24: every route refuses the wrong caller, wrong student lookups are limited, and each admin sees only their part (F8, F10, F17, F22, F27).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createCore } from '../functions/lib/core.mjs';
import { demoToken } from '../functions/lib/seed.mjs';
import { PERM_IDS } from '../public/config.mjs';
import { memoryStore } from './memory-store.mjs';
import { DEMO_ENV, api, challenge, resetData, signIn, cookieToken, trackLink, studentAuth } from './helpers.mjs';

// A demo core on a memory store; OTP_IP_LIMIT is raised because this spec logs many people in from one address.
async function mk() {
  const store = memoryStore(); const core = createCore({ store, env: { ...DEMO_ENV, OTP_IP_LIMIT: '1000' } });
  const call = (m, p, b, t = '', ip = '1.1.1.1', bearer = studentAuth(m, p)) => core.handle(m, p, b || {}, ip, { admin: t, mentor: t }, undefined, bearer);
  await call('GET', '/api/mentors');   // seeds
  let n = 100;
  const login = async (kind, email) => cookieToken(await call('POST', `/api/${kind}/clerk-login`, {}, '', '1.1.1.1', 'Bearer demo:' + email));
  const owner = () => call('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' }).then(cookieToken);
  // A new active team member with exactly these permissions.
  const staff = async perms => { const id = 's' + n++, email = id + '@example.com'; await store.put('staff', id, { id, name: 'Staff ' + id, title: 'Test', phone: '', email, perms, active: true }); return login('team', email); };
  // Mentor mid, granted exactly these extra sections. One login per mentor: the code quota is 5 per 15 minutes, and perms are read on every call.
  const mtok = {};
  const mentor = async (mid, perms = []) => { const m = await store.get('mentor', mid); m.perms = perms; await store.put('mentor', mid, m); return (mtok[mid] = mtok[mid] || await login('mentor', m.email)); };
  return { store, call, login, owner, staff, mentor };
}
const except = p => PERM_IDS.filter(x => x !== p);

test.describe('core', () => {
  test.skip(({ isMobile }) => isMobile, 'core-level: runs once, in the desktop project');

  // routes/student.mjs and routes/research.mjs: every route that opens a record with its access token.
  const STUDENT = [
    { name: 'bookings lookup', own: 'BK-2001', req: (id, x) => ['/api/bookings/lookup', { id, ...x }] },
    { name: 'bookings pick', own: 'BK-2003', req: (id, x) => [`/api/bookings/${id}/pick`, x] },
    { name: 'bookings msgs', own: 'BK-2001', req: (id, x) => [`/api/bookings/${id}/msgs`, { since: 0, ...x }] },
    { name: 'bookings msg', own: 'BK-2001', req: (id, x) => [`/api/bookings/${id}/msg`, { text: 'Hello', ...x }] },
    { name: 'bookings room', own: 'BK-2001', req: (id, x) => [`/api/bookings/${id}/room`, x] },
    { name: 'bookings feedback', own: 'BK-2002', req: (id, x) => [`/api/bookings/${id}/feedback`, { rating: 5, ...x }] },
    { name: 'research lookup', own: 'RS-2001', req: (id, x) => ['/api/research/lookup', { id, ...x }] },
    { name: 'research report', own: 'RS-2001', req: (id, x) => ['/api/research/report', { id, ...x }] },
    { name: 'research retry', own: 'RS-2002', req: (id, x) => ['/api/research/retry', { id, ...x }] },
  ];

  test('student routes: no token, a wrong token or another record\'s token → 404', async () => {
    const { call } = await mk();
    for (const [i, rt] of STUDENT.entries()) {
      const ip = '10.0.0.' + i;   // one address per route keeps these few misses under the lookup limits
      const other = rt.own === 'BK-2004' ? 'BK-2001' : rt.own.startsWith('BK') ? 'BK-2004' : 'BK-2001';
      for (const [label, x] of [['no token', {}], ['wrong token', { token: 'x'.repeat(22) }], ['another record\'s token', { token: demoToken(other) }], ['phone alone', { phone: '9800000001' }]]) {
        const [p, body] = rt.req(rt.own, x);
        expect((await call('POST', p, body, '', ip)).status, `${rt.name}: ${label}`).toBe(404);
      }
    }
  });

  test('mentor routes: another mentor gets 404', async () => {
    const { store, call, mentor, staff } = await mk();
    const b = (await store.all('booking')).find(x => !x.reserved && x.status === 'confirmed');
    const otherId = b.mentorId === 'm1' ? 'm2' : 'm1';
    const fid = 'Ftest-owned';
    await store.put('file', fid, { id: fid, name: 'p.pdf', mime: 'application/pdf', size: 3, chunks: 1, owner: { type: 'booking', id: b.id }, at: 1 });
    await store.put('chunk', fid + ':0', { d: 'AAAA' });
    const MENTOR = [
      ['msgs', 'GET', `/api/mentor/bookings/${b.id}/msgs`, {}],
      ['msg', 'POST', `/api/mentor/bookings/${b.id}/msg`, { text: 'Hi' }],
      ['review', 'POST', `/api/mentor/bookings/${b.id}/review`, { text: 'A review' }],
      ['link', 'POST', `/api/mentor/bookings/${b.id}/link`, { url: '' }],
      ['room', 'POST', `/api/mentor/bookings/${b.id}/room`, {}],
      ['action', 'POST', `/api/mentor/bookings/${b.id}/action`, { action: 'undo' }],
      ['files', 'GET', `/api/mentor/files/${fid}`, {}],
    ];
    const other = await mentor(otherId), own = await mentor(b.mentorId), team = await staff(PERM_IDS);
    // every mentor route: no session, or a team session in the mentor cookie → 401
    for (const [m, p, body] of [['GET', '/api/mentor/me', {}], ['PUT', '/api/mentor/availability', { avail: [] }], ...MENTOR.map(r => r.slice(1))]) {
      expect((await call(m, p, body)).status, p + ': no session').toBe(401);
      expect((await call(m, p, body, team)).status, p + ': a team session').toBe(401);
    }
    for (const [name, m, p, body] of MENTOR) {
      const before = store.dump();
      expect((await call(m, p, body, other)).status, name + ' as another mentor').toBe(404);
      expect(store.dump() === before, name + ' as another mentor changed the store').toBe(true);
    }
    // the table is not vacuous: the booking's own mentor reaches each route
    for (const [name, m, p, body] of MENTOR) expect([401, 403, 404], name + ' as its own mentor').not.toContain((await call(m, p, body, own)).status);
  });

  test('admin routes: no session → 401, a mentor without access → 403, staff without the permission → 403', async () => {
    const { store, call, owner, staff, mentor } = await mk();
    const bookingFile = (await store.all('file')).find(f => f.owner && f.owner.type === 'booking');
    const researchFile = (await store.all('file')).find(f => f.owner && f.owner.type === 'research');
    // [name, method, path, body, the permission that opens it ('owner': only the owner; 'any': any granted section)]
    const ADMIN = [
      ['data', 'GET', '/api/admin/data', {}, 'any'],
      ['files (booking)', 'GET', `/api/admin/files/${bookingFile.id}`, {}, 'bookings'],
      ['files (research)', 'GET', `/api/admin/files/${researchFile.id}`, {}, 'research'],
      ['bookings access-link', 'POST', '/api/admin/bookings/BK-2001/access-link', {}, 'bookings'],
      ['research access-link', 'POST', '/api/admin/research/RS-2001/access-link', {}, 'research'],
      ['bookings action', 'POST', '/api/admin/bookings/BK-2001/action', { action: 'resend' }, 'bookings'],
      ['research action', 'POST', '/api/admin/research/RS-2001/action', { action: 'assign', to: '' }, 'research'],
      ['payouts', 'POST', '/api/admin/payouts', { mentorId: 'm1', week: 'x' }, 'payouts'],
      ['launch', 'POST', '/api/admin/launch', { id: 'corporate' }, 'requests'],
      ['settings', 'PUT', '/api/admin/settings', { checkFee: 499, removeFee: 999, declineLimit: 3 }, 'owner'],
      ['fees', 'PUT', '/api/admin/fees', { fees: { m1: { p10: 0, p20: 0 } } }, 'owner'],
      ['mentors add', 'POST', '/api/admin/mentors', { name: 'New Mentor' }, 'owner'],
      ['mentors action', 'POST', '/api/admin/mentors/m2/action', { action: 'cleardeclines' }, 'owner'],
      ['team add', 'POST', '/api/admin/team', { name: 'New Member' }, 'owner'],
      ['team action', 'POST', '/api/admin/team/s1/action', { action: 'perms', perms: ['bookings'] }, 'owner'],
      ['reset', 'POST', '/api/admin/reset', {}, 'owner'],
    ];
    const bare = await mentor('m3');   // a mentor with no granted section
    const fees = JSON.stringify((await store.all('mentor')).map(m => m.fees));
    for (const [name, m, p, body, perm] of ADMIN) {
      expect((await call(m, p, body)).status, name + ': no session').toBe(401);
      expect((await call(m, p, body, bare)).status, name + ': mentor without access').toBe(403);
      expect((await call(m, p, body, await staff([]))).status, name + ': staff with no permission').toBe(403);
      if (perm !== 'any') {
        const lacking = perm === 'owner' ? PERM_IDS : except(perm);
        expect((await call(m, p, body, await staff(lacking))).status, `${name}: staff with ${perm === 'owner' ? 'every' : 'every other'} permission`).toBe(403);
        expect((await call(m, p, body, await mentor('m4', lacking))).status, `${name}: mentor with ${perm === 'owner' ? 'every' : 'every other'} section`).toBe(403);
      }
    }
    expect(JSON.stringify((await store.all('mentor')).map(m => m.fees)), 'no fee changed').toBe(fees);
    // the table is not vacuous: the right caller gets past the checks (reset runs last: it replaces the sessions)
    const at = await owner();
    for (const [name, m, p, body, perm] of ADMIN) {
      const right = perm === 'owner' ? at : await staff(perm === 'any' ? ['feedback'] : [perm]);
      expect([401, 403], name + ' as ' + (perm === 'owner' ? 'the owner' : 'staff with ' + perm)).not.toContain((await call(m, p, body, right)).status);
    }
  });

  test('a file with no owner record: 404 for everyone but the owner', async () => {
    const { store, call, owner, staff, mentor } = await mk();
    const fid = 'Ftest-orphan';
    await store.put('file', fid, { id: fid, name: 'x.pdf', mime: 'application/pdf', size: 3, chunks: 1, at: 1 });
    await store.put('chunk', fid + ':0', { d: 'AAAA' });
    expect((await call('GET', `/api/admin/files/${fid}`, {}, await staff(PERM_IDS))).status, 'staff with every permission').toBe(404);
    expect((await call('GET', `/api/admin/files/${fid}`, {}, await mentor('m4', PERM_IDS))).status, 'mentor with every section').toBe(404);
    expect((await call('GET', `/api/mentor/files/${fid}`, {}, await mentor('m4'))).status, 'mentor portal').toBe(404);
    expect((await call('GET', `/api/admin/files/${fid}`, {}, await owner())).status, 'owner').toBe(200);
  });

  // F8, F10
  test('fees: owner only; staff with any one permission and a mentor with any one section → 403', async () => {
    const { store, call, owner, staff, mentor } = await mk();
    const body = { fees: { m1: { p10: 0, p20: 0 } } };
    for (const p of PERM_IDS) {
      expect((await call('PUT', '/api/admin/fees', body, await staff([p]))).status, 'staff with ' + p).toBe(403);
      expect((await call('PUT', '/api/admin/fees', body, await mentor('m2', [p]))).status, 'mentor with ' + p).toBe(403);
    }
    expect((await store.get('mentor', 'm1')).fees).not.toEqual({ p10: 0, p20: 0 });
    expect((await call('PUT', '/api/admin/fees', body, await owner())).status, 'owner').toBe(200);
    expect((await store.get('mentor', 'm1')).fees).toEqual({ p10: 0, p20: 0 });
  });

  // F22
  test('payouts-only staff get no Zoom link, question, challenge or review on any booking', async () => {
    const { store, call, staff, mentor } = await mk();
    const b = (await store.all('booking')).find(x => !x.reserved && x.link && x.doubt);
    b.review = 'A private review'; b.challenge = 'A private challenge'; b.proof = 'UPI proof note 7731'; await store.put('booking', b.id, b);
    const refs = (await store.all('booking')).flatMap(x => [x.utr, x.pid, x.order, x.proof]).filter(Boolean);
    expect(refs.length, 'sample bookings carry payment references').toBeGreaterThan(3);
    for (const [who, tok] of [['staff', await staff(['payouts'])], ['mentor', await mentor('m2', ['payouts'])]]) {
      const r = await call('GET', '/api/admin/data', {}, tok);
      expect(r.status).toBe(200);
      expect(r.data.bookings.length, who + ' still sees bookings for payouts').toBeGreaterThan(0);
      for (const x of r.data.bookings) for (const k of ['link', 'doubt', 'challenge', 'review', 'order', 'pid', 'utr', 'proof', 'pin']) expect(x[k], `${who}: ${x.id}.${k}`).toBeUndefined();
      const raw = JSON.stringify(r.data);
      for (const v of refs) expect(raw.includes(v), `${who}: a payment reference appears in the reply`).toBe(false);
      expect(r.data.payouts, who + ' payouts').toBeTruthy();
    }
    // staff with bookings still see them
    const full = (await call('GET', '/api/admin/data', {}, await staff(['bookings']))).data.bookings.find(x => x.id === b.id);
    expect(full.link && full.doubt && full.review && full.challenge).toBeTruthy();
    expect(full.utr && full.proof && full.pin, 'bookings staff keep the UPI reference, the proof note and the PIN').toBeTruthy();
    const txn = (await call('GET', '/api/admin/data', {}, await staff(['transactions']))).data.bookings.find(x => x.id === b.id);
    expect(txn.utr && txn.pin, 'transactions staff keep them too').toBeTruthy();
    for (const v of [full, txn]) expect([v.order, v.pid], 'Razorpay ids are for the owner only').toEqual([undefined, undefined]);
  });

  // F27
  test('outbox: bookings staff get no research or access-request mails; research staff get only research mails', async () => {
    const { store, call, owner, staff } = await mk();
    expect((await call('POST', '/api/access-request', { role: 'team', name: 'New Person', phone: '9811144466' }, '', '1.1.1.1', 'Bearer demo:new.person@gmail.com')).status, 'access_received and access_owner rows').toBe(200);
    const c = (await call('GET', '/api/challenge')).data; const [x, y] = c.q.match(/\d+/g).map(Number);
    expect((await call('POST', '/api/research', { name: 'QA Student', phone: '9811100001', email: 'qa.student@gmail.com', college: 'ILS Law College, Pune', title: 'A test paper on arbitration', ptype: 'Journal article', service: 'check', agree: true, adult: true,
      file: { name: 'p.pdf', data: Buffer.from('%PDF-1.4 ' + 'x'.repeat(4000)).toString('base64') }, chalId: c.id, chalAns: String(x + y) })).status, 'a research_paid row').toBe(200);
    const kinds = r => [...new Set(r.data.mail.map(m => m.kind))];
    const all = kinds(await call('GET', '/api/admin/data', {}, await owner()));
    expect(all, 'the outbox has every kind').toEqual(expect.arrayContaining(['access_received', 'access_owner', 'research_paid', 'student_paid']));
    const bk = kinds(await call('GET', '/api/admin/data', {}, await staff(['bookings'])));
    expect(bk.length).toBeGreaterThan(0);
    expect(bk.filter(k => k.startsWith('research_') || k.startsWith('access_')), 'bookings-only staff').toEqual([]);
    const rs = kinds(await call('GET', '/api/admin/data', {}, await staff(['research'])));
    expect(rs.length).toBeGreaterThan(0);
    expect(rs.filter(k => !k.startsWith('research_')), 'research-only staff').toEqual([]);
    expect((await call('GET', '/api/admin/data', {}, await staff(['feedback']))).data.mail, 'staff with neither').toBeUndefined();
  });
});

test.describe('lookup limits', () => {
  test.skip(({ isMobile }) => isMobile, 'core-level: runs once, in the desktop project');
  const wrong = 'x'.repeat(22);
  // Cycles through the student routes, so every route counts towards one limit.
  const tries = [
    id => ['/api/bookings/lookup', { id }], id => [`/api/bookings/${id}/msgs`, {}], id => [`/api/bookings/${id}/msg`, { text: 'Hi' }],
    id => [`/api/bookings/${id}/room`, {}], id => [`/api/bookings/${id}/pick`, {}], id => [`/api/bookings/${id}/feedback`, { rating: 5 }],
  ];
  const at = (call, i, id, token, ip) => { const [p, b] = (id.startsWith('RS') ? (x => ['/api/research/lookup', { id: x }]) : tries[i % tries.length])(id); return call('POST', p, { ...b, token }, '', ip); };

  test('after 10 wrong tokens for one ID from one IP in an hour, that IP gets the unknown-ID 404 even with the right token', async () => {
    const { call } = await mk();
    const missing = await call('POST', '/api/bookings/lookup', { id: 'BK-9999', token: wrong }, '', '9.9.9.9');
    for (let i = 0; i < 10; i++) expect((await at(call, i, 'BK-2001', wrong, '2.2.2.2')).status, 'wrong token ' + (i + 1)).toBe(404);
    const r = await at(call, 0, 'BK-2001', wrong, '2.2.2.2');
    expect(r, '11th').toEqual(missing);
    expect(await at(call, 0, 'BK-2001', demoToken('BK-2001'), '2.2.2.2'), 'the right token from the blocked IP').toEqual(missing);
    expect((await call('POST', '/api/bookings/lookup', { id: 'BK-2001', token: demoToken('BK-2001') }, '', '3.3.3.3')).status, 'the right token from another IP').toBe(200);
    expect((await at(call, 0, 'BK-2002', wrong, '2.2.2.2')).status, 'another ID from the same IP').toBe(404);
  });

  test('research: after 10 wrong tokens for one submission, the right token from that IP → 404', async () => {
    const { call } = await mk();
    for (let i = 0; i < 10; i++) expect((await at(call, i, 'RS-2001', wrong, '2.2.2.2')).status).toBe(404);
    expect((await at(call, 0, 'RS-2001', demoToken('RS-2001'), '2.2.2.2')).status).toBe(404);
    expect((await call('POST', '/api/research/report', { id: 'RS-2001', token: demoToken('RS-2001') }, '', '3.3.3.3')).status, 'the right token from another IP').toBe(200);
  });

  test('40 wrong lookups from one IP across IDs do not lock out that IP (only 10 per ID count)', async () => {
    const { store, call } = await mk();
    const ids = ['BK-2002', 'BK-2003', 'BK-2004', 'RS-2002', 'BK-9998', 'BK-9997', 'RS-9998', 'RS-9997'];   // unknown IDs included
    for (let i = 0; i < 40; i++) expect((await at(call, i, ids[i % ids.length], wrong, '4.4.4.4')).status, 'miss ' + (i + 1)).toBe(404);
    expect((await call('POST', '/api/bookings/lookup', { id: 'BK-2001', token: demoToken('BK-2001') }, '', '4.4.4.4')).status, 'the right token from the same IP').toBe(200);
    expect((await call('POST', '/api/research/lookup', { id: 'RS-2001', token: demoToken('RS-2001') }, '', '4.4.4.4')).status, 'research, same IP').toBe(200);
    expect(store.dump()).not.toContain(wrong);
    const keys = Object.keys(JSON.parse(store.dump()).rate || {}).filter(k => k.startsWith('lookfail:4.4.4.4'));
    expect(keys.some(k => k.startsWith('lookfail:4.4.4.4:BK-2002:')), 'the per-ID key for a real ID exists').toBe(true);
    expect(keys.every(k => k.split(':').length === 4), 'no per-IP total key').toBe(true);
  });

  test('right lookups are never counted', async () => {
    const { store, call } = await mk();
    for (let i = 0; i < 40; i++) expect((await call('POST', '/api/bookings/lookup', { id: 'BK-2001', token: demoToken('BK-2001') }, '', '6.6.6.6')).status).toBe(200);
    expect(store.dump()).not.toContain('lookfail');
    for (let i = 0; i < 10; i++) expect((await at(call, i, 'BK-2001', wrong, '6.6.6.6')).status, 'wrong ' + (i + 1)).toBe(404);
    expect((await at(call, 0, 'BK-2001', demoToken('BK-2001'), '6.6.6.6')).status, 'the 10 wrong ones were counted').toBe(404);
  });

  test('a missing booking, a wrong token and a missing token give one body', async () => {
    const { call } = await mk();
    const bodies = [
      await call('POST', '/api/bookings/lookup', { id: 'BK-9999', token: wrong }, '', '7.7.7.1'),
      await call('POST', '/api/bookings/lookup', { id: 'BK-2001', token: wrong }, '', '7.7.7.2'),
      await call('POST', '/api/bookings/lookup', { id: 'BK-2001' }, '', '7.7.7.3'),
    ];
    expect(bodies.map(b => b.status)).toEqual([404, 404, 404]);
    expect(bodies[1].data).toEqual(bodies[0].data); expect(bodies[2].data).toEqual(bodies[0].data);
  });
});

// The page polls the chat every 3 s: once its link is replaced, it must stop, or it runs up the lookup limit for the student's network.
test.describe('stale link', () => {
  test.skip(({ isMobile }) => isMobile, 'runs once, in the desktop project');

  test('a tab on a replaced link stops asking the server', async ({ page }) => {
    const at = await resetData();
    await page.goto(trackLink('BK-2001', demoToken('BK-2001')));
    await expect(page.locator('[data-t="trk-res"]')).toBeVisible();
    expect((await api('POST', '/api/admin/bookings/BK-2001/access-link', {}, at)).status).toBe(200);
    await expect(page.locator('#track .err')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('[data-t="trk-res"]')).toHaveCount(0);
    const sent = []; page.on('request', r => { if (r.url().includes('/api/bookings')) sent.push(r.url()); });
    await page.waitForTimeout(16000);   // longer than both pollers: chat every 3 s, booking every 15 s
    expect(sent, 'requests after the link was replaced').toEqual([]);
  });
});

// F17: the admin CSV export runs in the page.
test.describe('csv export', () => {
  test.skip(({ isMobile }) => isMobile, 'runs once, in the desktop project');

  test('cells starting =, +, -, @, tab or carriage return are prefixed with \'', async ({ page }) => {
    const at = await resetData();
    const note = '=HYPERLINK("http://x","y") please call me back about this';
    expect((await api('POST', '/api/interest', { path: 'other', name: 'Formula Tester', phone: '9811124001', email: 'formula.tester@gmail.com', price: '+1 or more', note, ...(await challenge()) })).status).toBe(200);
    // the API strips tabs and carriage returns, so those rows are added to the page's copy of the data
    await page.route('**/api/admin/data', async route => {
      const res = await route.fetch(); const d = await res.json();
      d.other = (d.other || []).concat(['-2+3 minus', '@SUM(1) at', '\tTAB tab', '\rCR return'].map((t, i) => ({ name: 'Row ' + i, phone: '', email: '', price: '', note: t, at: '' })));
      await route.fulfill({ response: res, json: d });
    });
    await signIn(page.context(), { admin: at });
    await page.goto('/#/admin'); await page.click('[data-tab="requests"]');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Export requests (CSV)")')]);
    const csv = readFileSync(await dl.path(), 'utf8');
    expect(csv).toContain(`"'=HYPERLINK(""http://x"",""y"") please call me back about this"`);
    expect(csv).toContain('"\'+1 or more"');
    for (const t of ['-2+3 minus', '@SUM(1) at', '\tTAB tab', '\rCR return']) expect(csv, JSON.stringify(t)).toContain(`"'${t}"`);
    expect(csv, 'plain cells are unchanged').toContain('"Formula Tester"');
    expect(csv, 'phone numbers start with +91, so they are prefixed too').toMatch(/"'\+91 98111 24001"/);
  });
});
