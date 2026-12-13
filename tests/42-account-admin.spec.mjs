// The owner blocks and finds students; a student deletes their own account.
// Runs on a core with a fake Clerk (no test calls Clerk), and on a demo core for a blocked student's booking.
import { test, expect } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { createAuth } from '../functions/lib/auth.mjs';
import { memoryStore } from './memory-store.mjs';
import { fakeClerk, CLERK_ENV } from './fake-clerk.mjs';
import { onlyDesktop, DEMO_ENV, cookieToken, student, firstOpenSlot } from './helpers.mjs';

onlyDesktop(test);
const ENV = { ...CLERK_ENV, SESSION_PEPPER: 'test-only', ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'test-only' };
const PRIYA = 'priya.nair@gmail.com';

// failDelete: Clerk answers lookups but refuses to delete users.
async function site({ failDelete } = {}) {
  const k = await fakeClerk(), store = memoryStore();
  const clerkFetch = (url, opts = {}) => (failDelete && opts.method === 'DELETE' ? new Response('{}', { status: 500 }) : k.fetch(url, opts));
  const core = createCore({ store, env: ENV, clerkFetch });
  const call = (m, p, b, cookie = '', bearer = '') => core.handle(m, p, b || {}, '1.1.1.1', { admin: cookie }, undefined, bearer);
  const owner = cookieToken(await call('POST', '/api/admin/login', { email: 'owner@example.com', password: 'test-only' }));
  k.addUser('user_p', [[PRIYA, true]], 'Priya Nair');
  const bearer = async (sub = 'user_p') => 'Bearer ' + await k.sign({ sub, sid: 'sess_' + sub });
  const me = async () => call('GET', '/api/me', {}, '', await bearer());
  await me();
  const acct = (await store.get('acctmail', PRIYA)).id;
  return { k, store, call, owner, bearer, me, acct };
}

test('the owner finds accounts by email; only the owner', async () => {
  const s = await site();
  s.k.addUser('user_r', [['rohan@gmail.com', true]], 'Rohan Das');
  await s.call('GET', '/api/me', {}, '', await s.bearer('user_r'));
  const all = await s.call('GET', '/api/admin/accounts', {}, s.owner);
  expect(all.status).toBe(200);
  expect(all.data.accounts.map(a => a.email)).toEqual(['rohan@gmail.com', PRIYA]);   // newest first
  expect(all.data.accounts[1]).toMatchObject({ id: s.acct, name: 'Priya Nair', blocked: false, bookings: 0, papers: 0 });
  expect((await s.call('GET', '/api/admin/accounts', { q: 'PRIYA' }, s.owner)).data.accounts.map(a => a.email)).toEqual([PRIYA]);
  await s.store.put('staff', 's1', { id: 's1', name: 'Desk', email: 'desk@example.com', active: true, perms: ['bookings'] });
  s.k.addUser('user_d', [['desk@example.com', true]]);
  const desk = cookieToken(await s.call('POST', '/api/team/clerk-login', {}, '', await s.bearer('user_d')));
  expect((await s.call('GET', '/api/admin/accounts', {}, desk)).status).toBe(403);
});

test('a blocked student reads their records but cannot book, send a paper or retry; unblock restores them', async () => {
  const s = await site();
  const blk = await s.call('POST', `/api/admin/accounts/${s.acct}/action`, { action: 'block' }, s.owner);
  expect(blk.status).toBe(200);
  expect((await s.store.get('account', s.acct)).blocked).toMatchObject({ by: 'Admin' });
  const me = await s.me();
  expect(me.status).toBe(200); expect(me.data.account.blocked).toBe(true);
  const BLOCKED = { status: 403, data: { error: 'This account is blocked. Please contact support.' } };
  for (const p of ['/api/bookings', '/api/research', '/api/research/retry', '/api/bookings/BK-1/retry']) expect(await s.call('POST', p, {}, '', await s.bearer()), p).toEqual(BLOCKED);
  expect((await s.call('GET', '/api/admin/accounts', { q: 'priya' }, s.owner)).data.accounts[0].blocked).toBe(true);
  expect((await s.call('POST', `/api/admin/accounts/${s.acct}/action`, { action: 'unblock' }, s.owner)).status).toBe(200);
  expect((await s.me()).data.account.blocked).toBe(false);
  const log = (await s.call('GET', '/api/admin/data', {}, s.owner)).data.log.join('\n');
  expect(log).toMatch(new RegExp(`Admin · blocked student p•••@gmail\\.com \\(${s.acct}\\)`));
  expect(log).toMatch(/Admin · unblocked student/);
  expect(log).not.toContain(PRIYA);
  expect((await s.call('POST', '/api/admin/accounts/Anope/action', { action: 'block' }, s.owner)).status).toBe(404);
});

test('a blocked student on the demo site cannot book', async () => {
  const store = memoryStore(); const core = createCore({ store, env: DEMO_ENV });
  const call = (m, p, b, cookie = '', bearer = '') => core.handle(m, p, b || {}, '1.1.1.1', { admin: cookie }, undefined, bearer);
  const owner = cookieToken(await call('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' }));
  await call('GET', '/api/me', {}, '', 'Bearer demo:' + PRIYA);
  const id = (await store.get('acctmail', PRIYA)).id;
  await call('POST', `/api/admin/accounts/${id}/action`, { action: 'block' }, owner);
  const slot = (await call('GET', '/api/slots', { mentor: 'm1' })).data.days.flatMap(d => d.slots).find(x => x.state === 'open').key;
  expect((await call('POST', '/api/bookings', student({ mentorId: 'm1', slot }), '', 'Bearer demo:' + PRIYA)).status).toBe(403);
  expect((await store.all('booking')).some(b => b.account === id)).toBe(false);
});

// A finished booking and paper of this account, with everything a student can give us.
async function records(s) {
  const auth = createAuth({ store: s.store, now: Date.now, pepper: 'test-only' });
  const b = { id: 'BK-7001', account: s.acct, mentorId: 'm1', duration: 20, amount: 349, student: 'Priya Nair', phone: '9811100001', email: PRIYA, college: 'ILS Law College', degree: 'BA LLB', sem: '6', lang: 'English', doubt: 'How do I prepare?', challenge: 'Time', guardian: { name: 'Asha Nair', email: 'asha@gmail.com', agree: true }, link: { url: 'https://zoom.us/j/1' },
    pay: 'paid', status: 'done', slot: '2026-12-01@17', createdAt: 1, utr: '123456789012', pid: 'pay_X', order: 'order_X', payment_status: 'paid', amount_received_paise: 34900, adult: false, consent: { terms: '2026-12-10', privacy: '2026-12-10', at: 1 } };
  await auth.grantAccess(b); b.tokHashMail = b.tokHash; b.tokHashMailAt = 2;
  const r = { id: 'RS-7001', account: s.acct, name: 'Priya Nair', phone: '9811100001', email: PRIYA, college: 'ILS Law College', title: 'Consent under the DPDP Act', ptype: 'Journal article', fee: 149, pay: 'paid', payment_status: 'paid', status: 'done', createdAt: 1, notes: 'Please check', file: { id: 'F1', name: 'p.pdf' }, result: { plag: 3, ai: 1, summary: 'Fine', report: { id: 'F2', name: 'r.pdf' } } };
  await auth.grantAccess(r);
  for (const [tbl, x] of [['booking', b], ['research', r]]) await s.store.put(tbl, x.id, x);
  await s.store.put('access', 'booking:BK-7001', { tokHash: 'ab'.repeat(32), at: 3 });
  for (const f of ['F1', 'F2']) { await s.store.put('file', f, { id: f, chunks: 1 }); await s.store.put('chunk', f + ':0', { d: 'x' }); }
  await s.store.put('msg', 'BK-7001:1:0', { b: 'BK-7001', from: 'student', text: 'Thank you', at: 1 });
  await s.store.put('feedback', 'BK-7001', { bookingId: 'BK-7001', mentorId: 'm1', rating: 5, text: 'Very helpful, Priya here', held: 'yes', at: 1 });
  return { b, r };
}

test('deleting an account removes personal data and the Clerk user, and keeps what the business must keep', async () => {
  const s = await site(); await records(s);
  const r = await s.call('POST', '/api/me/delete', {}, '', await s.bearer());
  expect(r).toEqual({ status: 200, data: { deleted: true } });
  expect(s.k.calls.del).toBe(1); expect(s.k.users.user_p).toBeUndefined();
  for (const [tbl, id] of [['account', s.acct], ['acctclerk', 'user_p'], ['acctmail', PRIYA], ['access', 'booking:BK-7001'], ['file', 'F1'], ['file', 'F2'], ['chunk', 'F1:0'], ['msg', 'BK-7001:1:0']]) expect(await s.store.get(tbl, id), tbl + ' ' + id).toBeNull();
  const b = await s.store.get('booking', 'BK-7001');
  expect(b).toMatchObject({ id: 'BK-7001', mentorId: 'm1', duration: 20, amount: 349, pay: 'paid', status: 'done', slot: '2026-12-01@17', utr: '123456789012', pid: 'pay_X', order: 'order_X', payment_status: 'paid', amount_received_paise: 34900, consent: { terms: '2026-12-10', privacy: '2026-12-10', at: 1 }, account: null, student: 'Deleted account' });
  for (const f of ['phone', 'email', 'college', 'degree', 'sem', 'lang', 'doubt', 'challenge', 'guardian', 'link', 'tokHash', 'tokHashMail']) expect(b[f] || '', 'booking ' + f).toBeFalsy();
  const p = await s.store.get('research', 'RS-7001');
  expect(p).toMatchObject({ id: 'RS-7001', fee: 149, pay: 'paid', payment_status: 'paid', account: null, name: 'Deleted account' });
  for (const f of ['phone', 'email', 'college', 'title', 'notes', 'file', 'tokHash']) expect(p[f] || '', 'paper ' + f).toBeFalsy();
  expect(p.result).toMatchObject({ plag: 3, ai: 1 }); expect(p.result.report).toBeFalsy(); expect(p.result.summary || '').toBe('');
  expect(await s.store.get('feedback', 'BK-7001')).toMatchObject({ rating: 5, text: '' });
  expect(JSON.stringify(s.store.dump())).not.toContain('Priya');
  expect(JSON.stringify(s.store.dump())).not.toContain('9811100001');
  const log = (await s.call('GET', '/api/admin/data', {}, s.owner)).data.log.join('\n');
  expect(log).toMatch(new RegExp(`${s.acct} deleted by the student`));
});

test('deleting is refused while a session or paper is in progress', async () => {
  const s = await site(); const { b, r } = await records(s);
  for (const [tbl, x, change] of [['booking', b, { status: 'confirmed' }], ['booking', b, { status: 'await' }], ['booking', b, { payment_status: 'pending', pay: 'pending' }], ['booking', b, { payment_status: 'refund_started' }], ['research', r, { status: 'review' }]]) {
    await s.store.put(tbl, x.id, { ...x, ...change });
    const out = await s.call('POST', '/api/me/delete', {}, '', await s.bearer());
    expect(out, JSON.stringify(change)).toEqual({ status: 409, data: { error: 'You have a session or paper in progress. Delete your account after it is finished, or contact support.' } });
    await s.store.put(tbl, x.id, x);
  }
  // a failed payment that never went through does not hold the account
  await s.store.put('booking', b.id, { ...b, pay: 'failed', payment_status: '', status: 'await' });
  expect((await s.call('POST', '/api/me/delete', {}, '', await s.bearer())).status).toBe(200);
});

test('when Clerk fails, our copy is already gone and a retry finishes the job', async () => {
  const s = await site(); await records(s);
  const tok = await s.bearer();   // signed before Clerk goes down: the token itself stays valid
  s.k.setDown(true);
  const r = await s.call('POST', '/api/me/delete', {}, '', tok);
  expect(r).toEqual({ status: 502, data: { error: 'Your details here are removed, but we could not close your sign-in. Please try again.' } });
  expect(await s.store.get('account', s.acct)).toBeNull();
  expect((await s.store.get('booking', 'BK-7001')).student).toBe('Deleted account');
  s.k.setDown(false);
  expect((await s.call('POST', '/api/me/delete', {}, '', await s.bearer())).status).toBe(200);
  expect(s.k.users.user_p).toBeUndefined();
});

test('deleting needs a signed-in student, and 5 tries a day for one Clerk user', async () => {
  const s = await site({ failDelete: true });
  expect((await s.call('POST', '/api/me/delete', {}, '', '')).status).toBe(401);
  for (let i = 0; i < 5; i++) expect((await s.call('POST', '/api/me/delete', {}, '', await s.bearer())).status).toBe(502);   // each retry makes a fresh empty account
  expect(await s.call('POST', '/api/me/delete', {}, '', await s.bearer())).toEqual({ status: 429, data: { error: 'Too many tries today. Please try again tomorrow or contact support.' } });
});
