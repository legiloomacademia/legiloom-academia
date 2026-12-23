// Task 29: Razorpay payments for sessions (BK-) and papers (RS-). Razorpay itself is never called: fakeRazorpay() stands in, and signatures use made-up secrets.
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { onRequest } from '../functions/api/[[path]].js';
import { createCore } from '../functions/lib/core.mjs';
import { d1Store } from '../functions/lib/store.mjs';
import { paymentsMode } from '../functions/lib/payments.mjs';
import { razorpayClient } from '../functions/lib/razorpay.mjs';
import { HOURS } from '../public/config.mjs';
import { slotMs } from '../public/time.mjs';
import { sqliteD1 } from './sqlite-d1.mjs';
import { onlyDesktop, DEMO_ENV, MAIL_ENV, SEEDED, PAY_TEST, PAY_LIVE, paidReply, hookSign, fakeRazorpay, withMailApi, sessKey, student, paperBody, studentAuth, testClerk, STUDENT } from './helpers.mjs';

onlyDesktop(test);

const LIVE = 'https://academia.legiloom.org', STAGING = 'https://legiloom-staging.pages.dev';
const PROD = { ...MAIL_ENV, ...PAY_LIVE, SITE_URL: LIVE };
const KIT = { SESSION_PEPPER: 'test-only', CRON_SECRET: 'cron-test-only' };
const MIN = 60000;
const avail = [0, 1, 2, 3, 4, 5, 6].flatMap(d => HOURS.map(h => d + '-' + h));
const later = async (ms, fn) => { const real = Date.now, t = real(); try { Date.now = () => t + ms; return await fn(); } finally { Date.now = real; } };

// A site on a real SQL store: two mentors, an owner (own), payouts-only staff (pay), bookings staff (desk), research staff (rsd), a mentor with payouts access (m2).
// Staging with Razorpay test keys unless env says otherwise.
async function site(env = { ...DEMO_ENV, ...PAY_TEST, SITE_URL: STAGING }, { lag = false } = {}) {
  const db = sqliteD1({ lag }), store = d1Store(db), rz = fakeRazorpay();
  const core = createCore({ store, env: { ...KIT, ...env }, razorpay: rz, clerk: testClerk() });
  await store.put(...SEEDED);
  const m = { name: 'Asha Rao', cat: 'litigation', active: true, fees: { p10: 199, p20: 349 }, avail };
  await store.put('mentor', 'm1', { ...m, id: 'm1', email: 'asha@example.com', phone: '9811100001' });
  await store.put('mentor', 'm2', { ...m, id: 'm2', name: 'Bina Shah', cat: 'research', email: 'bina@example.com', phone: '9811100002', perms: ['payouts'] });
  for (const [id, perms] of [['s1', ['payouts']], ['s2', ['bookings', 'transactions']], ['s3', ['research']]]) await store.put('staff', id, { id, name: 'Staff ' + id, email: id + '@example.com', active: true, perms });
  const exp = Date.now() + 400 * 86400000;
  for (const [tok, role, sub] of [['own', 'owner', 'x'], ['pay', 'staff', 's1'], ['desk', 'staff', 's2'], ['rsd', 'staff', 's3'], ['m1', 'mentor', 'm1'], ['m2', 'mentor', 'm2']]) await store.put('sess', sessKey(tok), { role, sub, exp });
  const call = (method, path, body, tok = '', ip = '1.1.1.1') => core.handle(method, path, body || {}, ip, { admin: tok, mentor: tok }, undefined, studentAuth(method, path, (body && body.email) || STUDENT, false));   // the email a test types is the signed-in account
  const slots = (await call('GET', '/api/slots', { mentor: 'm1' })).data.days.flatMap(d => d.slots).filter(s => s.state === 'open' && slotMs(s.key) > Date.now() + 30 * 3600000).map(s => s.key);   // still open a few hours later
  let seq = 0;
  const s = {
    db, store, rz, core, call, slots,
    // A started payment: { tbl, id, token, order, confirm(payment, reply) }.
    async book(x = {}) {
      const r = await call('POST', '/api/bookings', student({ mentorId: 'm1', slot: slots[0], phone: '98111' + String(10000 + seq++), ...x }));
      return started('booking', r, r.data.booking, x.email || STUDENT);
    },
    async paper(x = {}) {
      const c = (await call('GET', '/api/challenge')).data, [a, b] = c.q.match(/\d+/g).map(Number);
      const r = await call('POST', '/api/research', paperBody({ phone: '98112' + String(10000 + seq++), file: { name: 'p.pdf', data: Buffer.from('%PDF-1.4 ' + 'x'.repeat(400)).toString('base64') }, chalId: c.id, chalAns: String(a + b), ...x }));
      return started('research', r, r.data.submission, x.email || paperBody().email);
    },
    start: kind => (kind === 'BK' ? s.book() : s.paper()),
    hook(event, payload, { id = 'evt_' + ++seq, secret = env.RAZORPAY_WEBHOOK_SECRET, sig } = {}) {
      const raw = JSON.stringify({ entity: 'event', event, payload: Object.fromEntries(Object.entries(payload).map(([k, entity]) => [k, { entity }])) });
      return core.webhook(new TextEncoder().encode(raw), sig ?? hookSign(raw, secret), id);
    },
    captured: (p, o) => s.hook('payment.captured', { payment: p }, o),
    sweep: () => core.handle('POST', '/api/cron/mail', {}, '1.1.1.1', {}, KIT.CRON_SECRET),
    refund: (p, tok = 'own') => call('POST', `/api/admin/${p.tbl === 'booking' ? 'bookings' : 'research'}/${p.id}/action`, { action: 'refund' }, tok),
    mails: async () => (await store.all('mail')).sort((a, b) => a.created - b.created),
    kinds: async (status = 'sent') => (await s.mails()).filter(m => m.status === status).map(m => m.kind).sort(),
    stateOf: async (slot, mentor = 'm1') => (await call('GET', '/api/slots', { mentor })).data.days.flatMap(d => d.slots).find(x => x.key === slot).state,
  };
  // who: the account that made the record; a payment retry must come from it
  const started = (tbl, r, rec, who) => ({ r, status: r.status, tbl, id: rec && rec.id, token: r.data.accessToken, order: r.data.order,
    get: () => store.get(tbl, rec.id),
    look: async () => { const l = await call('POST', tbl === 'booking' ? '/api/bookings/lookup' : '/api/research/lookup', { id: rec.id, token: r.data.accessToken }); return l.data.booking || l.data.submission; },
    confirm: (p, reply) => call('POST', tbl === 'booking' ? `/api/bookings/${rec.id}/confirm` : '/api/research/confirm', { id: rec.id, token: r.data.accessToken, ...(reply || paidReply(r.data.order.id, p.id)) }),
    retry: () => call('POST', tbl === 'booking' ? `/api/bookings/${rec.id}/retry` : '/api/research/retry', { id: rec.id, token: r.data.accessToken, email: who }),
  });
  return s;
}
const PAID = { BK: ['mentor_request', 'student_paid'], RS: ['research_paid'] };
const DONE_STATUS = { BK: 'await', RS: 'received' };

// ---- when payments are open ----
test.describe('payments open only for the right host and keys', () => {
  const K = { ...PAY_LIVE }, T = { ...PAY_TEST };
  const without = (o, k) => ({ ...o, [k]: '' });
  for (const [name, env, mode] of [
    ['production, live keys', { SITE_URL: LIVE, ...K }, 'live'],
    ['production, no keys', { SITE_URL: LIVE }, 'off'],
    ['production, no key id', { SITE_URL: LIVE, ...without(K, 'RAZORPAY_KEY_ID') }, 'off'],
    ['production, no key secret', { SITE_URL: LIVE, ...without(K, 'RAZORPAY_KEY_SECRET') }, 'off'],
    ['production, no webhook secret', { SITE_URL: LIVE, ...without(K, 'RAZORPAY_WEBHOOK_SECRET') }, 'off'],
    ['production, test key', { SITE_URL: LIVE, ...T }, 'off'],
    ['production, a key id of another shape', { SITE_URL: LIVE, ...K, RAZORPAY_KEY_ID: 'live_rzp_x' }, 'off'],
    ['production over http', { SITE_URL: 'http://academia.legiloom.org', ...K }, 'off'],
    ['no SITE_URL', K, 'off'],
    ['a SITE_URL that is not an address', { SITE_URL: 'academia', ...K }, 'off'],
    ['staging, test keys', { ...DEMO_ENV, SITE_URL: STAGING, ...T }, 'test'],
    ['localhost, test keys', { ...DEMO_ENV, ...T }, 'test'],
    ['staging, live key', { ...DEMO_ENV, SITE_URL: STAGING, ...K }, 'off'],
    ['localhost, live key', { ...DEMO_ENV, ...K }, 'off'],
    ['staging, no keys: the pretend payment', { ...DEMO_ENV, SITE_URL: STAGING }, 'demo'],
    ['staging, only some keys: not the pretend payment', { ...DEMO_ENV, SITE_URL: STAGING, ...without(T, 'RAZORPAY_WEBHOOK_SECRET') }, 'off'],
    ['staging without demo mode, no keys', { SITE_URL: STAGING }, 'off'],
  ]) {
    test(`${name}: ${mode}`, async () => {
      expect(paymentsMode(env)).toBe(mode);
      const s = await site(env);
      const h = (await s.core.handle('GET', '/api/health')).data;
      expect(h.payments).toBe(mode === 'off' ? 'not configured' : mode);
      for (const v of [...Object.values(PAY_TEST), PAY_LIVE.RAZORPAY_KEY_ID]) expect(JSON.stringify(h)).not.toContain(v);
      if (mode !== 'off') return;
      const CLOSED = { status: 503, data: { error: 'Payments are not open yet. Please check back soon.' } };
      expect((await s.book()).r).toEqual(CLOSED); expect((await s.paper()).r).toEqual(CLOSED);
      expect((await s.captured({ order_id: 'order_x', amount: 1, currency: 'INR' }, { secret: PAY_LIVE.RAZORPAY_WEBHOOK_SECRET })).status).toBe(404);
      expect(s.rz.calls).toEqual([]);
    });
  }
  test('the server never takes the address from the request: without SITE_URL live keys open nothing', async () => {
    const health = async env => (await onRequest({ request: new Request('https://academia.legiloom.org/api/health'), env: { ...env, DB: sqliteD1() } })).json();
    expect((await health(PAY_LIVE)).payments).toBe('not configured');
    expect((await health({ ...PAY_LIVE, SITE_URL: LIVE })).payments).toBe('live');
  });
});

// ---- starting a payment ----
test('a session request is pending, holds its time for 10 minutes and returns only the order id, public key and amount', async () => {
  const s = await site(); const b = await s.book({ amount: 1, fee: 1, price: 1 });   // prices from the browser are ignored
  expect(b.status).toBe(200);
  expect(b.order).toEqual({ id: expect.stringMatching(/^order_/), keyId: PAY_TEST.RAZORPAY_KEY_ID, amount: 34900 });
  expect(s.rz.calls).toEqual([['order', expect.objectContaining({ amount: 34900, currency: 'INR' })]]);
  expect(JSON.stringify(s.rz.calls), 'no personal details go to the order').not.toMatch(/Test Student|gmail|98111/);
  expect(await b.get()).toMatchObject({ payment_status: 'pending', status: 'none', pay: 'pending' });
  expect(await b.look()).toMatchObject({ payment_status: 'pending', status: 'none' });
  expect(await s.stateOf(s.slots[0])).toBe('taken');
  expect((await s.book()).status, 'someone else asks for the held time').toBe(409);
  expect(await s.mails(), 'no email and no link before the payment').toEqual([]);
  expect(await later(10 * MIN, () => s.stateOf(s.slots[0]))).toBe('open');
});
test('a paper is saved as pending and charged at the admin\'s price', async () => {
  const s = await site(); const r = await s.paper({ service: 'remove', words: 4000, price: 600, fee: 1 });
  expect(r.order).toEqual({ id: expect.any(String), keyId: PAY_TEST.RAZORPAY_KEY_ID, amount: 60000 });
  expect(await r.get()).toMatchObject({ payment_status: 'pending', status: 'unpaid' });
  expect(await s.mails()).toEqual([]);
});
test('a mentor without a fee cannot be booked, and the fee cannot be saved under ₹1', async () => {
  const s = await site(); const m = await s.store.get('mentor', 'm1'); await s.store.put('mentor', 'm1', { ...m, fees: { p10: 0, p20: 0 } });
  expect((await s.book()).status).toBe(400); expect(s.rz.calls).toEqual([]);
  expect((await s.call('PUT', '/api/admin/fees', { fees: { m1: { p10: 0, p20: 5 } } }, 'own')).status).toBe(400);
});
test('Razorpay is down: nothing is stored and the time is free again', async () => {
  const s = await site(); s.rz.fail = new Error('down');
  for (const x of [await s.book(), await s.paper()]) { expect(x.status).toBe(502); expect(x.r.data.error).toMatch(/nothing was charged/i); }
  expect((await s.store.all('booking')).concat(await s.store.all('research'))).toEqual([]);
  expect(await s.stateOf(s.slots[0])).toBe('open');
});
test('a paid research session keeps the attached paper', async () => {
  const s = await site(); const b = await s.book({ mentorId: 'm2', paper: { name: 'draft.pdf', data: Buffer.from('%PDF ' + 'x'.repeat(200)).toString('base64') } });
  expect((await b.get()).paper.name).toBe('draft.pdf');
});
test('one network can start 30 session payments a day', async () => {
  const s = await site(); for (let i = 0; i < 30; i++) expect((await s.book({ slot: s.slots[i % 20], mentorId: i < 20 ? 'm1' : 'm2', email: `s${i}@gmail.com` })).status, String(i)).toBe(200);
  expect((await s.book({ slot: s.slots[25], email: 's99@gmail.com' })).status).toBe(429);
});
test('one account can start 10 session payments a day, from any network', async () => {
  const s = await site(); for (let i = 0; i < 10; i++) expect((await s.call('POST', '/api/bookings', student({ mentorId: 'm1', slot: s.slots[i], phone: '98111' + (20000 + i) }), '', '10.0.0.' + i)).status, String(i)).toBe(200);
  const r = await s.call('POST', '/api/bookings', student({ mentorId: 'm1', slot: s.slots[11], phone: '9811130000' }), '', '10.9.9.9');
  expect(r.status).toBe(429); expect(r.data.error).toBe('Too many bookings were started from your account today. Please try again tomorrow.');
});

// ---- confirming ----
for (const kind of ['BK', 'RS']) test.describe(kind, () => {
  const unpaid = async (p, s) => { expect((await p.get()).payment_status).toBe('pending'); expect((await p.get()).pid || '').toBe(''); expect(await s.mails()).toEqual([]); };

  test('a valid signature marks it paid, with the time and amount received', async () => {
    const s = await site(); const p = await s.start(kind), pay = s.rz.pay(p.order.id); const t = Date.now();
    const r = await p.confirm(pay); expect(r.status).toBe(200);
    expect((r.data.booking || r.data.submission)).toMatchObject({ payment_status: 'paid', status: DONE_STATUS[kind] });
    const d = await p.get();
    expect(d).toMatchObject({ payment_status: 'paid', pay: 'paid', status: DONE_STATUS[kind], amount_received_paise: p.order.amount, pid: pay.id });
    expect(d.payment_received_at).toBeGreaterThanOrEqual(t);
    expect(await s.kinds()).toEqual(PAID[kind]);
    if (kind === 'BK') expect(await later(60 * MIN, () => s.stateOf(s.slots[0]))).toBe('taken');
    else expect(d.dueAt - d.payment_received_at).toBe(2 * 86400000);
  });
  test('a forged signature, another order, or another record\'s payment changes nothing', async () => {
    const s = await site(); const p = await s.start(kind), pay = s.rz.pay(p.order.id);
    const other = await s.paper(), theirs = s.rz.pay(other.order.id); const good = paidReply(p.order.id, pay.id);
    for (const [name, reply] of [
      ['wrong secret', paidReply(p.order.id, pay.id, 'guess')], ['webhook secret', paidReply(p.order.id, pay.id, PAY_TEST.RAZORPAY_WEBHOOK_SECRET)],
      ['last character', { ...good, razorpay_signature: good.razorpay_signature.slice(0, -1) + (good.razorpay_signature.endsWith('0') ? '1' : '0') }],
      ['empty', { ...good, razorpay_signature: '' }], ['missing', { razorpay_order_id: p.order.id, razorpay_payment_id: pay.id }], ['not text', { ...good, razorpay_signature: [good.razorpay_signature] }],
      ['payment id swapped', { ...good, razorpay_payment_id: theirs.id }], ['a valid reply for another order', paidReply(other.order.id, theirs.id)],
    ]) expect((await p.confirm(null, reply)).status, name).toBe(400);
    await unpaid(p, s); expect(s.rz.calls.filter(c => c[0] === 'payment'), 'Razorpay is not asked').toEqual([]);
  });
  test('a signed payment that Razorpay lists under another order is not accepted', async () => {
    const s = await site(); const p = await s.start(kind), pay = s.rz.pay(p.order.id, { order_id: 'order_OTHER' });
    expect((await p.confirm(pay)).status).toBe(200); await unpaid(p, s);
  });
  test('the confirmation needs the access token', async () => {
    const s = await site(); const p = await s.start(kind), pay = s.rz.pay(p.order.id);
    const path = kind === 'BK' ? `/api/bookings/${p.id}/confirm` : '/api/research/confirm';
    expect((await s.call('POST', path, { id: p.id, token: 'x'.repeat(22), ...paidReply(p.order.id, pay.id) })).status).toBe(404);
    await unpaid(p, s);
  });
  for (const [name, x] of [['wrong amount', { amount: 100 }], ['wrong currency', { currency: 'USD' }]]) {
    test(`${name}: not confirmed by the page or the webhook, and the owner sees it`, async () => {
      const s = await site(); const p = await s.start(kind), pay = s.rz.pay(p.order.id, x);
      expect((await p.confirm(pay)).status).toBe(409);
      expect((await s.captured(pay)).status).toBe(200);
      await unpaid(p, s);
      expect((await s.call('GET', '/api/admin/data', {}, 'own')).data.transactions.find(t => t.id === p.id).note).toMatch(/different amount/);
    });
  }
  test('the same confirmation twice, or at the same moment, confirms once', async () => {
    const s = await site(undefined, { lag: true }); const p = await s.start(kind), pay = s.rz.pay(p.order.id);
    const rs = await Promise.all([p.confirm(pay), p.confirm(pay), s.captured(pay), s.captured(pay)]);
    expect(rs.map(r => r.status)).toEqual([200, 200, 200, 200]);
    const d = await p.get(); expect((await p.confirm(pay)).status).toBe(200);
    expect(await p.get()).toEqual(d); expect(d.payment_status).toBe('paid');
    expect(await s.kinds()).toEqual(PAID[kind]);
    if (kind === 'BK') expect(s.db.rows('SELECT state, booking_id FROM slots').map(r => ({ ...r }))).toEqual([{ state: 'booked', booking_id: p.id }]);
  });
  test('Razorpay has not captured it yet, or does not answer: still pending, and the webhook confirms it', async () => {
    const s = await site(); const p = await s.start(kind), pay = s.rz.pay(p.order.id, { status: 'authorized', captured: false });
    let r = await p.confirm(pay); expect(r.status).toBe(200); expect((r.data.booking || r.data.submission).payment_status).toBe('pending');
    s.rz.fail = new Error('down'); r = await p.confirm(pay); expect(r.status).toBe(200); await unpaid(p, s);
    await s.captured({ ...pay, status: 'captured' }); expect((await p.get()).payment_status).toBe('paid');
  });

  // ---- webhook ----
  test('page closed: the webhook alone confirms it, and the same event three times changes nothing more', async () => {
    const s = await site(); const p = await s.start(kind), pay = s.rz.pay(p.order.id);
    expect((await s.captured(pay, { id: 'evt_A' })).status).toBe(200);
    const all = JSON.stringify(s.db.rows('SELECT * FROM docs ORDER BY tbl, id')); expect((await p.get()).payment_status).toBe('paid');
    for (let i = 0; i < 2; i++) expect(await s.captured(pay, { id: 'evt_A' })).toEqual({ status: 200, data: { ok: true, duplicate: true } });
    expect(JSON.stringify(s.db.rows('SELECT * FROM docs ORDER BY tbl, id'))).toBe(all);
    expect(await s.store.get('payevent', 'evt_A')).toMatchObject({ event: 'payment.captured' });
    expect(await s.kinds()).toEqual(PAID[kind]);
    // the event id is not part of the signature: a replay under a new id must change nothing either
    const d = await p.get(); await s.captured(pay, { id: 'evt_B' }); expect(await p.get()).toEqual(d); expect(await s.kinds()).toEqual(PAID[kind]);
  });
  test('the webhook before the page confirms: both agree, one email', async () => {
    const s = await site(); const p = await s.start(kind), pay = s.rz.pay(p.order.id);
    await s.captured(pay); const r = await p.confirm(pay);
    expect((r.data.booking || r.data.submission).payment_status).toBe('paid'); expect(await s.kinds()).toEqual(PAID[kind]);
  });
  test('a webhook with a bad signature is refused before anything is read', async () => {
    const s = await site(); const p = await s.start(kind), pay = s.rz.pay(p.order.id);
    for (const o of [{ secret: 'guess' }, { secret: PAY_TEST.RAZORPAY_KEY_SECRET }, { sig: '' }, { sig: 'zz' }]) expect((await s.captured(pay, { id: 'evt_bad', ...o })).status).toBe(400);
    await unpaid(p, s); expect(await s.store.all('payevent')).toEqual([]);
  });
  test('a failed payment is marked failed, sends no email, and can be tried again on the same order', async () => {
    const s = await site(); const p = await s.start(kind);
    const bad = s.rz.pay(p.order.id, { status: 'failed', captured: false });
    await s.hook('payment.failed', { payment: bad }); await s.hook('payment.failed', { payment: bad });
    expect(await p.get()).toMatchObject({ payment_status: 'failed' }); expect((await p.look()).payment_status).toBe('failed');
    expect(await s.mails(), 'nobody has proved this address is theirs').toEqual([]);
    if (kind === 'BK') expect(await s.stateOf(s.slots[0])).toBe('open');
    const r = await p.retry(); expect(r.status).toBe(200); expect(r.data.order).toEqual(p.order);
    expect((await p.get()).payment_status).toBe('pending'); if (kind === 'BK') expect(await s.stateOf(s.slots[0])).toBe('taken');
    await p.confirm(s.rz.pay(p.order.id)); expect((await p.get()).payment_status).toBe('paid');
    // a late "failed" for the first try cannot undo it
    await s.hook('payment.failed', { payment: bad }); expect((await p.get()).payment_status).toBe('paid');
    expect((await p.retry()).data.order, 'a paid record gets no new order').toBeUndefined();
  });
  test('a late "failed" for an earlier try does not end the try in progress', async () => {
    const s = await site(); const p = await s.start(kind); const bad = s.rz.pay(p.order.id, { status: 'failed', created_at: Math.floor(Date.now() / 1000) - 60 });
    await s.hook('payment.failed', { payment: bad }); expect((await p.get()).payment_status).toBe('pending');
  });
  test('not paid in 10 minutes: expired, no email, and a later payment is still honoured', async () => {
    const s = await site(); const p = await s.start(kind);
    await later(9 * MIN, s.sweep); expect((await p.get()).payment_status).toBe('pending');
    await later(11 * MIN, async () => { await s.sweep(); await s.sweep(); });
    expect((await p.get()).payment_status).toBe('expired'); expect(await s.mails()).toEqual([]);
    await later(12 * MIN, () => s.captured(s.rz.pay(p.order.id)));
    expect(await p.get()).toMatchObject({ payment_status: 'paid', status: DONE_STATUS[kind] });
  });
  test('the hold ended but Razorpay has the money (its webhook never came): confirmed, not expired', async () => {
    const s = await site(); const p = await s.start(kind); s.rz.pay(p.order.id);
    await later(11 * MIN, s.sweep); expect((await p.get()).payment_status).toBe('paid'); expect(await s.kinds()).toEqual(PAID[kind]);
  });
  test('Razorpay does not answer when the hold ends: it waits instead of telling the student it failed', async () => {
    const s = await site(); const p = await s.start(kind); s.rz.fail = new Error('down'); const log = console.error; console.error = () => {};
    try { await later(11 * MIN, s.sweep); } finally { console.error = log; }
    await unpaid(p, s);
    s.rz.fail = null; await later(12 * MIN, s.sweep); expect((await p.get()).payment_status).toBe('expired');
  });

  // ---- refunds ----
  const paid = async s => { const p = await s.start(kind), pay = s.rz.pay(p.order.id); await p.confirm(pay); return { ...p, pay }; };
  const REFUND = kind === 'BK' ? 'student_refund' : 'research_refund';
  test('refund by the owner: the full amount, "refund started" until Razorpay confirms, then "refunded" once', async () => {
    const s = await site(); const p = await paid(s); const t = Date.now();
    expect((await s.refund(p)).status).toBe(200);
    expect(s.rz.calls.filter(c => c[0] === 'refund')).toEqual([['refund', p.pay.id, p.order.amount, expect.stringMatching(/^[\w-]{10,}$/)]]);
    let d = await p.get(); expect(d).toMatchObject({ payment_status: 'refund_started', status: 'cancelled', refund: { started_by: 'Admin' } });
    expect(d.refund.started_at).toBeGreaterThanOrEqual(t);
    if (kind === 'BK') expect(await s.stateOf(s.slots[0])).toBe('open');
    expect((await s.refund(p)).status, 'a second press').toBe(400); expect(s.rz.calls.filter(c => c[0] === 'refund')).toHaveLength(1);
    const rf = { id: d.refund.id, payment_id: p.pay.id, amount: p.order.amount, status: 'processed' };
    for (const id of ['evt_R', 'evt_R', 'evt_R2']) expect((await s.hook('refund.processed', { refund: rf, payment: p.pay }, { id })).status).toBe(200);
    d = await p.get(); expect(d.payment_status).toBe('refunded'); expect(d.refund.done_at).toBeTruthy();
    expect((await s.kinds()).filter(k => k.includes('refund'))).toEqual([REFUND, REFUND + '_started']);
    expect((await s.store.all('audit')).map(a => a.who + ' ' + a.text).join('\n')).toContain('Admin ' + p.id + ' refund of ₹');
    // a late "captured" cannot bring it back
    await s.captured(p.pay); expect((await p.get()).payment_status).toBe('refunded');
  });
  test('Razorpay confirms the refund in its reply: refunded at once, one email', async () => {
    const s = await site(); const p = await paid(s); s.rz.refundStatus = 'processed';
    expect((await s.refund(p)).status).toBe(200); expect((await p.get()).payment_status).toBe('refunded');
    expect((await s.kinds()).filter(k => k.includes('refund'))).toEqual([REFUND]);
  });
  test('only the owner can start a refund', async () => {
    const s = await site(); const p = await paid(s);
    for (const tok of ['pay', 'desk', 'rsd', 'm1', 'm2']) expect((await s.refund(p, tok)).status, tok).toBe(403);
    expect((await s.refund(p, '')).status).toBe(401);
    expect((await p.get()).payment_status).toBe('paid'); expect(s.rz.calls.filter(c => c[0] === 'refund')).toEqual([]);
  });
  test('an unpaid record cannot be refunded', async () => {
    const s = await site(); const p = await s.start(kind);
    expect((await s.refund(p)).status).toBe(400); expect((await p.get()).payment_status).toBe('pending');
  });
  test('no answer from Razorpay: a second try uses the same key, so the money goes back once; a refusal gets a new key', async () => {
    const s = await site(); const p = await paid(s); const keys = () => s.rz.calls.filter(c => c[0] === 'refund').map(c => c[3]);
    s.rz.fail = Object.assign(new Error('timeout'), { status: 0 }); expect((await s.refund(p)).status).toBe(502);
    expect((await p.get()).payment_status).toBe('refund_started'); expect((await s.kinds()).some(k => k.includes('refund'))).toBe(false);
    s.rz.fail = Object.assign(new Error('refused'), { status: 400, description: 'Your account does not have enough balance' });
    const r = await s.refund(p); expect(r.status).toBe(502); expect(r.data.error).toContain('enough balance');
    s.rz.fail = null; expect((await s.refund(p)).status).toBe(200);
    const [a, b, c] = keys(); expect(a).toBe(b); expect(c).not.toBe(a);
  });
  test('refund.failed shows the owner a problem and lets them try again', async () => {
    const s = await site(); const p = await paid(s); await s.refund(p); const id = (await p.get()).refund.id;
    await s.hook('refund.failed', { refund: { id, payment_id: p.pay.id, amount: p.order.amount, status: 'failed' }, payment: p.pay });
    expect((await p.get()).refund.problem).toBeTruthy(); expect((await s.refund(p)).status).toBe(200); expect((await p.get()).refund.problem).toBe('');
  });
  test('a refund made in the Razorpay dashboard: the full amount cancels it, part of it does not', async () => {
    const s = await site(); const p = await paid(s); const rf = amount => ({ refund: { id: 'rfnd_x' + amount, payment_id: p.pay.id, amount, status: 'processed' }, payment: p.pay });
    await s.hook('refund.processed', rf(100)); expect((await p.get()).payment_status).toBe('paid');
    await s.hook('refund.processed', rf(p.order.amount)); expect(await p.get()).toMatchObject({ payment_status: 'refunded', status: 'cancelled', refund: { started_by: 'Razorpay dashboard' } });
  });

  // ---- who sees what ----
  test('no secret, payment reference or token leaks to students, staff, logs, emails or the audit log', async () => {
    const s = await site(); const lines = []; const real = ['log', 'error', 'warn'].map(k => [k, console[k]]);
    for (const [k] of real) console[k] = (...a) => lines.push(a.join(' '));
    let p, views = {};
    try {
      p = await paid(s); await p.confirm(null, paidReply(p.order.id, p.pay.id, 'guess'));
      for (const tok of ['pay', 'desk', 'rsd', 'm2']) views[tok] = (await s.call('GET', '/api/admin/data', {}, tok)).data;
      views.mentor = (await s.call('GET', '/api/mentor/me', {}, 'm1')).data; views.student = await p.look();
      await s.refund(p);
      for (const tok of ['pay', 'm2', 'desk', 'rsd']) views[tok + ' after'] = (await s.call('GET', '/api/admin/data', {}, tok)).data;
      views['student after'] = await p.look();
    } finally { for (const [k, f] of real) console[k] = f; }
    const refund = (await p.get()).refund.id, secrets = [PAY_TEST.RAZORPAY_KEY_SECRET, PAY_TEST.RAZORPAY_WEBHOOK_SECRET];
    for (const [who, v] of Object.entries(views)) { for (const x of [...secrets, p.pay.id, p.order.id, refund]) expect(JSON.stringify(v), who).not.toContain(x); expect(v.transactions, who).toBeUndefined(); }
    for (const who of ['pay after', 'm2 after']) expect(JSON.stringify(views[who]), who).not.toMatch(/refund/i);
    const kept = JSON.stringify([lines, await s.store.all('mail'), await s.store.all('audit'), await s.store.all('payevent')]);
    for (const x of [...secrets, PAY_TEST.RAZORPAY_KEY_ID, p.pay.id, p.order.id, refund, p.token]) expect(kept).not.toContain(x);
    for (const x of secrets) expect(JSON.stringify(s.db.rows('SELECT * FROM docs'))).not.toContain(x);
    const row = (await s.call('GET', '/api/admin/data', {}, 'own')).data.transactions.find(t => t.id === p.id);
    expect(row).toMatchObject({ type: kind === 'BK' ? 'Session' : 'Paper', amount: p.order.amount / 100, status: 'refund_started', paymentId: p.pay.id });
  });
});

// ---- the link is emailed after the payment ----
for (const kind of ['BK', 'RS']) {
  test(`${kind} on production: the real link is emailed only once paid, and the link on the page keeps working`, async () => {
    const s = await site(PROD);
    await withMailApi(async sent => {
      const p = await s.start(kind); expect(p.order.keyId).toBe(PAY_LIVE.RAZORPAY_KEY_ID); expect(sent).toHaveLength(0);
      const open = token => s.call('POST', kind === 'BK' ? '/api/bookings/lookup' : '/api/research/lookup', { id: p.id, token }).then(r => r.status);
      await s.captured(s.rz.pay(p.order.id));   // the webhook does not know the page's token, so the email carries a second one
      const link = sent[0].body.textContent.match(/&t=([\w-]{22})/)[1];
      expect(link).not.toBe(p.token); expect([await open(link), await open(p.token)]).toEqual([200, 200]);
      // replacing the link ends both
      const again = (await s.call('POST', `/api/admin/${kind === 'BK' ? 'bookings' : 'research'}/${p.id}/access-link`, {}, 'own')).data.accessToken;
      expect([await open(link), await open(p.token), await open(again)]).toEqual([404, 404, 200]);
    });
  });
  test(`${kind} on production: confirmed by the page, the email carries the same link`, async () => {
    const s = await site(PROD);
    await withMailApi(async sent => { const p = await s.start(kind); await p.confirm(s.rz.pay(p.order.id)); expect(sent[0].body.textContent).toContain('&t=' + p.token); });
  });
}

// ---- text typed by a visitor ----
// Anyone can type someone else's address and never pay, so these emails carry nothing the visitor typed. A name may contain dots, so it can look like a link.
const BAD_TITLE = 'A study of bail law\r\n\r\nYour account is blocked:\nhttps://evil.example/pay\u2028Act\u0085now\u0007', TYPED = /evil|bail law|blocked/i;
for (const kind of ['BK', 'RS']) test(`${kind}: an unpaid record's emails name it by its ID and repeat nothing the visitor typed`, async () => {
  const s = await site();
  const typed = { name: 'Www.evil.example', college: 'Evil College', email: 'victim@example.com' };
  const p = kind === 'BK' ? await s.book({ ...typed, doubt: 'Please read https://evil.example/pay before you reply', challenge: 'evil' }) : await s.paper({ ...typed, title: BAD_TITLE, notes: 'evil' });
  expect(p.status).toBe(200);
  await later(11 * MIN, s.sweep);
  // staff can send a new link for a record that was never paid
  expect((await s.call('POST', `/api/admin/${kind === 'BK' ? 'bookings' : 'research'}/${p.id}/access-link`, {}, 'own')).status).toBe(200);
  const mails = await s.mails(); expect(mails.map(m => m.kind)).toEqual([kind === 'BK' ? 'student_newlink' : 'research_newlink']);
  for (const m of mails) {
    expect(m.to).toBe('victim@example.com');
    expect(m.subject + '\n' + m.body, m.kind).not.toMatch(TYPED);
    expect(m.subject, m.kind).toContain(p.id); expect(m.body, m.kind).toMatch(/^Hi there,\n/); expect(m.body, m.kind).toContain((kind === 'BK' ? 'booking ' : 'paper ') + p.id);
  }
});
test('single-line fields are saved without line breaks or control characters', async () => {
  const s = await site(); const file = { name: 'my\npaper\u2028.pdf', data: Buffer.from('%PDF-1.4 ' + 'x'.repeat(400)).toString('base64') };
  const r = await (await s.paper({ title: BAD_TITLE, name: 'Riya\nShah', college: 'ILS\r\nLaw\u0085College', file })).get();
  expect(r).toMatchObject({ title: 'A study of bail law Your account is blocked: https://evil.example/pay Act now', name: 'Riya Shah', college: 'ILS Law College', file: { name: 'my paper .pdf' } });
  const b = await (await s.book({ name: 'Riya\nShah', college: 'ILS\r\nLaw\u2029College', doubt: 'How do I prepare for court?\nAnd what should I read?' })).get();
  expect(b).toMatchObject({ student: 'Riya Shah', college: 'ILS Law College', doubt: 'How do I prepare for court?\nAnd what should I read?' });   // a long answer keeps its lines
  const c = (await s.call('GET', '/api/challenge')).data, [x, y] = c.q.match(/\d+/g).map(Number);
  expect((await s.call('POST', '/api/interest', { path: 'other', name: 'Riya\nShah', phone: '9811100001', email: 'riya@example.com', price: '₹199\n\u0000now', note: 'I need help with patent law', chalId: c.id, chalAns: String(x + y) })).status).toBe(200);
  expect((await s.store.all('interest'))[0]).toMatchObject({ name: 'Riya Shah', price: '₹199 now' });
});

// ---- files of records nobody has paid for ----
const MB = 1048576, pdf = (size = 900000) => ({ name: 'draft.pdf', data: 'QUJD'.repeat(Math.ceil(size / 3)) });   // 900 kB: three chunks
const withFile = (s, kind, x = {}) => (kind === 'BK' ? s.book({ mentorId: 'm2', paper: pdf(), ...x }) : s.paper({ file: pdf(), ...x }));
const fileOf = d => d.paper || d.file;
const left = s => Object.fromEntries(['file', 'chunk', 'unpaidfile'].map(t => [t, s.db.rows(`SELECT id FROM docs WHERE tbl = '${t}'`).length]));
const NONE = { file: 0, chunk: 0, unpaidfile: 0 }, KEPT = { file: 1, chunk: 3, unpaidfile: 0 };
const failed = (s, p) => s.hook('payment.failed', { payment: s.rz.pay(p.order.id, { status: 'failed', captured: false }) });
const attach = (s, p, file = pdf(), token = p.token) => s.call('POST', p.tbl === 'booking' ? `/api/bookings/${p.id}/file` : '/api/research/file', { id: p.id, token, file });
for (const kind of ['BK', 'RS']) test.describe(`${kind}, the attached file`, () => {
  test('is deleted when the payment fails', async () => {
    const s = await site(); const p = await withFile(s, kind); expect(left(s)).toEqual({ ...KEPT, unpaidfile: 1 });
    expect((await failed(s, p)).status).toBe(200);
    expect(left(s)).toEqual(NONE); expect(fileOf(await p.get())).toBeFalsy(); expect((await p.look()).fileRemoved).toBe('draft.pdf');
  });
  test('is deleted by the cron run when nobody pays, and not before the 10 minutes end', async () => {
    const s = await site(); const p = await withFile(s, kind);
    await later(9 * MIN, s.sweep); expect(left(s).file).toBe(1);
    await later(11 * MIN, s.sweep); expect((await p.get()).payment_status).toBe('expired'); expect(left(s)).toEqual(NONE);
  });
  test('stays with a paid record, whatever comes later', async () => {
    const s = await site(); const p = await withFile(s, kind), id = fileOf(await p.get()).id; await p.confirm(s.rz.pay(p.order.id));
    expect(left(s)).toEqual(KEPT);
    await failed(s, p); await later(11 * MIN, s.sweep); await later(60 * MIN, s.sweep);
    expect(left(s)).toEqual(KEPT); expect(fileOf(await p.get()).id).toBe(id);
    expect((await s.call('GET', '/api/admin/files/' + id, {}, 'own')).data.file.data).toBe(pdf().data);
  });
  test('stays when staff mark the record paid by hand', async () => {
    const s = await site(); const p = await withFile(s, kind);
    expect((await s.call('POST', `/api/admin/${kind === 'BK' ? 'bookings' : 'research'}/${p.id}/action`, { action: kind === 'BK' ? 'verify' : 'markpaid', proof: 'bank credit seen' }, 'own')).status).toBe(200);
    await later(11 * MIN, s.sweep); expect(left(s)).toEqual(KEPT);
  });
  test('stays while Razorpay cannot say whether it was paid', async () => {
    const s = await site(); const p = await withFile(s, kind); s.rz.fail = new Error('down'); const log = console.error; console.error = () => {};
    try { await later(11 * MIN, s.sweep); } finally { console.error = log; }
    expect((await p.get()).payment_status).toBe('pending'); expect(left(s).file).toBe(1);
  });
  test('paid after it was deleted: the email and the tracking page ask for it again, and it is stored once', async () => {
    const s = await site(PROD);
    await withMailApi(async sent => {
      const p = await withFile(s, kind); await failed(s, p);
      const early = await attach(s, p); expect(early.status, 'not before it is paid').toBe(400); expect(left(s)).toEqual(NONE);
      expect((await p.retry()).status).toBe(200); await p.confirm(s.rz.pay(p.order.id));
      expect(sent.find(m => m.body.to[0].email.endsWith('@gmail.com')).body.textContent).toContain('attach it again');
      expect((await p.look())).toMatchObject({ payment_status: 'paid', fileRemoved: 'draft.pdf' });
      expect((await attach(s, p, pdf(), 'x'.repeat(22))).status).toBe(404);
      expect((await attach(s, p, { name: 'a.exe', data: pdf().data })).status).toBe(400);
      const r = await later(60 * MIN, () => attach(s, p)); expect(r.status).toBe(200);
      expect((r.data.booking || r.data.submission).fileRemoved).toBe(''); expect(left(s)).toEqual(KEPT);
      const d = await p.get(); expect(fileOf(d).name).toBe('draft.pdf'); if (kind === 'RS') expect(d.dueAt - d.payment_received_at, 'the 48 hours start with the file').toBeGreaterThan(48.9 * 60 * MIN);
      expect((await attach(s, p)).status, 'only once').toBe(400); expect(left(s)).toEqual(KEPT);
    });
  });
  test('attached twice at the same moment: one file is stored', async () => {
    const s = await site(undefined, { lag: true }); const p = await withFile(s, kind); await failed(s, p); await p.confirm(s.rz.pay(p.order.id));
    const rs = await Promise.all([attach(s, p), attach(s, p)]);
    expect(rs.map(r => r.status).sort()).toEqual([200, 409]); expect(left(s)).toEqual(KEPT);
  });
  test('Razorpay gives no order: the file is not kept', async () => {
    const s = await site(); s.rz.fail = new Error('down'); const log = console.error; console.error = () => {};
    try { expect((await withFile(s, kind)).status).toBe(502); } finally { console.error = log; }
    expect(left(s)).toEqual(NONE);
  });
});
test('the files of all unpaid records together stop at 125 MB; paid records and requests without a file go on', async () => {
  const s = await site(); const big = pdf(10 * MB - 3), full = [];
  const early = await withFile(s, 'RS'); await failed(s, early); await early.confirm(s.rz.pay(early.order.id));   // paid, its file still to come
  for (let i = 0; i < 12; i++) { full.push(await withFile(s, 'BK', { slot: s.slots[i], paper: big, email: `f${i}@gmail.com` })); expect(full[i].status, String(i)).toBe(200); }
  const orders = () => s.rz.calls.filter(c => c[0] === 'order').length, n = orders(), docs = t => s.db.rows(`SELECT id FROM docs WHERE tbl = '${t}'`).length, had = [docs('booking'), docs('research')];
  for (const r of [await withFile(s, 'BK', { slot: s.slots[12], paper: big }), await s.paper({ file: big })]) {
    expect(r.status).toBe(503); expect(r.r.data.error).toMatch(/try again in about 15 minutes/i); expect(r.r.data.error).toMatch(/nothing was charged/i);
  }
  expect([docs('booking'), docs('research')], 'nothing is left of a refused request').toEqual(had); expect(orders()).toBe(n); expect(left(s).file).toBe(12);
  expect(await s.stateOf(s.slots[12], 'm2')).toBe('open');
  expect((await withFile(s, 'BK', { slot: s.slots[12], paper: undefined })).status, 'without a file').toBe(200);
  expect((await attach(s, early, big)).status, 'a paid record').toBe(200);
  await full[0].confirm(s.rz.pay(full[0].order.id)); expect(fileOf(await full[0].get()).name).toBe('draft.pdf');
  expect((await withFile(s, 'BK', { slot: s.slots[13], paper: big })).status, 'a paid file no longer counts').toBe(200);
  await later(11 * MIN, async () => { await s.sweep(); await s.sweep(); expect(left(s)).toEqual({ file: 2, chunk: 70, unpaidfile: 0 }); expect((await withFile(s, 'BK', { slot: s.slots[14], paper: big })).status).toBe(200); });
});
test('requests at the same moment cannot pass the 125 MB together', async () => {
  const s = await site(undefined, { lag: true }); await s.store.put('unpaidfile', 'Fx', { id: 'Fx', size: 115 * MB, chunks: 1, owner: { type: 'booking', id: 'BK-1' }, at: Date.now() });
  const rs = await Promise.all([0, 1, 2, 3].map(i => withFile(s, 'BK', { slot: s.slots[i], paper: pdf(10 * MB - 3) })));
  expect(rs.filter(r => r.status === 200).length).toBeLessThanOrEqual(1); expect((await s.store.all('unpaidfile')).reduce((n, f) => n + f.size, 0)).toBeLessThanOrEqual(125 * MB);
});
// what each statement sends to D1, to hold uploads and deletes inside its limits
const watch = db => { const seen = [], real = db.prepare; db.prepare = sql => { const st = real(sql); return { ...st, bind: (...a) => { seen.push({ sql, a }); return st.bind(...a); } }; }; return seen; };
const real10 = () => ({ name: 'draft.pdf', data: randomBytes(10 * MB).toString('base64') });
for (const kind of ['BK', 'RS']) test(`${kind}: a real 10 MB file is stored, downloaded unchanged and swept, inside D1's limits`, async () => {
  const s = await site(); const big = real10(), seen = watch(s.db);
  const p = await withFile(s, kind, kind === 'BK' ? { paper: big } : { file: big }); expect(p.status).toBe(200);
  expect(left(s)).toEqual({ file: 1, chunk: 35, unpaidfile: 1 });
  for (const q of seen) {
    expect(q.a.length, 'bound parameters').toBeLessThanOrEqual(100);
    expect(q.a.reduce((n, v) => n + String(v).length, 0), 'bytes bound to one statement').toBeLessThan(4.1 * MB);
  }
  const got = await s.call('GET', '/api/admin/files/' + fileOf(await p.get()).id, {}, 'own');
  expect(got.data.file.data === big.data, 'downloaded unchanged').toBe(true);
  seen.length = 0; await later(11 * MIN, s.sweep); expect(left(s)).toEqual(NONE);
  expect(seen.filter(q => q.sql.startsWith('DELETE FROM docs') && q.a[0] === 'chunk'), 'one statement clears the chunks').toHaveLength(1);
});
test('a file of exactly 10 MB is accepted and one byte more is refused', async () => {
  const s = await site();
  for (const extra of [0, 1, 2]) {
    const r = await s.paper({ file: { name: 'p.pdf', data: Buffer.alloc(10 * MB + extra, 1).toString('base64') } });
    expect([r.status, r.r.data.error], `10 MB + ${extra}`).toEqual(extra ? [400, 'File is too large. The limit is 10 MB.'] : [200, undefined]);
  }
});
test('a save that fails half way leaves no file rows behind', async () => {
  const s = await site(); let inserts = 0; const real = s.db.prepare;
  s.db.prepare = sql => { if (sql.includes('(?, ?, ?), (') && ++inserts === 2) throw new Error('D1 is down'); return real(sql); };   // the second statement of the save
  expect((await withFile(s, 'BK', { paper: real10() })).status).toBe(500); expect(inserts).toBe(2); expect(left(s)).toEqual(NONE);
});
test('a file left behind by a request that died half way is deleted by the cron run', async () => {
  const s = await site(); const p = await withFile(s, 'BK'); await s.store.del('booking', p.id);
  await later(9 * MIN, s.sweep); expect(left(s).file).toBe(1);
  await later(11 * MIN, s.sweep); expect(left(s)).toEqual(NONE);
});
test('nothing else a visitor sends before paying is stored at any length', async () => {
  const s = await site(); const long = 'Law College of Pune '.repeat(50000), junk = { junk: long, status: long, notes: long, college: long, guardian: { name: long }, mentorNote: long };
  const b = await s.book({ ...junk, adult: true }), r = await s.paper({ ...junk, adult: true, file: { name: long + '.pdf', data: pdf(100).data } });
  expect(r.status, 'the name is cut before its ending is checked').toBe(400);
  const r2 = await s.paper({ ...junk, adult: true }); expect([b.status, r2.status]).toEqual([200, 200]);
  await failed(s, b); await failed(s, r2);
  for (const d of s.db.rows("SELECT tbl, id, data FROM docs WHERE tbl NOT IN ('mentor', 'staff', 'sess', 'chunk')")) expect(d.id.length + d.data.length, d.tbl + ' ' + d.id).toBeLessThan(5000);
});

// ---- emails to an address nobody has proved is theirs ----
test('230 abandoned bookings send nothing, and a student who pays afterwards still gets the receipt', async () => {
  const s = await site(PROD);
  await withMailApi(async sent => {
    const p = await s.book(), d = await p.get();
    for (let i = 0; i < 230; i++) { const id = 'BK-X' + i; await s.store.put('booking', id, { ...d, id, email: `victim${i}@example.com` }); await s.store.put('payhold', id + ':' + d.payment_hold_until, { tbl: 'booking', id, until: d.payment_hold_until }); }
    await later(11 * MIN, async () => {
      for (let i = 0; i < 24; i++) await s.sweep();
      expect((await s.store.all('booking')).every(b => b.payment_status === 'expired')).toBe(true); expect(sent).toEqual([]);
      const ok = await s.book({ slot: s.slots[1], email: 'paying@example.com' }); await ok.confirm(s.rz.pay(ok.order.id));
      expect(sent.map(m => m.body.to[0].email)).toEqual(['paying@example.com', 'asha@example.com']);
    });
  });
});
test('a new link for an unpaid record has its own small daily limit; one for a paid record does not', async () => {
  const s = await site(PROD);
  await withMailApi(async () => {
    const p = await s.book(), paid = await s.book({ slot: s.slots[1] }); await paid.confirm(s.rz.pay(paid.order.id));
    const link = x => s.call('POST', `/api/admin/bookings/${x.id}/access-link`, {}, 'own').then(r => { expect(r.data.accessToken).toBeTruthy(); return r.data.mail; });
    for (let i = 0; i < 20; i++) expect(await link(p), String(i)).toBe('sent');
    expect(await link(p), 'staff still get the link to pass on').toBe('skipped'); expect(await link(paid)).toBe('sent');
  });
});

// ---- late payment, the time is gone ----
test('paid after the hold ended and the time went to someone else: new times, not a confirmed session', async () => {
  const s = await site(PROD);
  await withMailApi(async sent => {
    const late = await s.book();
    await later(11 * MIN, async () => {
      const other = await s.book(); await other.confirm(s.rz.pay(other.order.id)); sent.length = 0;
      await s.captured(s.rz.pay(late.order.id));
      const d = await late.get();
      expect(d).toMatchObject({ payment_status: 'paid_needs_new_time', status: 'repick', amount_received_paise: 34900 }); expect(d.alts.length).toBeGreaterThan(1);
      expect((await other.get()).status, 'the other student keeps the time').toBe('await');
      expect(sent).toHaveLength(1); expect(sent[0].body.to[0].email).toBe('test.student@gmail.com');
      expect(sent[0].body.textContent).toMatch(/pick/i); expect(sent[0].body.textContent).toMatch(/&t=[\w-]{22}/); expect(sent[0].body.textContent).not.toContain('cannot make your original time');
      expect((await s.call('GET', '/api/admin/data', {}, 'own')).data.transactions.find(t => t.id === late.id).status).toBe('paid_needs_new_time');
      // the student picks: the mentor, who never saw it, is asked now
      const r = await s.call('POST', `/api/bookings/${late.id}/pick`, { token: late.token, slot: d.alts[0] });
      expect(r.data.booking).toMatchObject({ payment_status: 'paid', status: 'await' }); expect(await s.kinds()).toContain('mentor_request');
      expect(s.db.rows(`SELECT slot FROM slots WHERE booking_id = '${late.id}'`).map(x => x.slot)).toEqual([d.alts[0]]);
    });
  });
});
test('a late payment that needs a new time can be refunded, which frees the offered times', async () => {
  const s = await site(); const late = await s.book();
  await later(11 * MIN, async () => {
    await s.book(); await s.captured(s.rz.pay(late.order.id)); const { alts } = await late.get();
    expect(await s.stateOf(alts[0])).toBe('taken'); expect((await s.refund(late)).status).toBe(200); expect(await s.stateOf(alts[0])).toBe('open');
  });
});
test('a late payment for a time that is too close for the mentor to answer needs a new time', async () => {
  const s = await site(); const late = await s.book();
  await later(slotMs(s.slots[0]) - Date.now() - 2 * 60 * MIN, () => s.captured(s.rz.pay(late.order.id)));
  expect((await late.get()).payment_status).toBe('paid_needs_new_time');
});
test('trying again after the time went to someone else is refused before any payment', async () => {
  const s = await site(); const b = await s.book();
  await later(11 * MIN, async () => { await s.book(); const r = await b.retry(); expect(r.status).toBe(409); expect(r.data.order).toBeUndefined(); });
});

// ---- by hand, and the admin's other actions ----
test('a session marked paid by hand has no Razorpay payment to refund, and a later real payment is attached to it', async () => {
  const s = await site(); const b = await s.book(); const act = x => s.call('POST', `/api/admin/bookings/${b.id}/action`, x, 'own');
  expect((await act({ action: 'verify', proof: 'bank credit seen' })).status).toBe(200);
  expect(await b.get()).toMatchObject({ pay: 'manual', payment_status: 'paid', amount_received_paise: 34900 });
  const r = await s.refund(b); expect(r.status).toBe(400); expect(r.data.error).toMatch(/by hand/);
  await later(11 * MIN, s.sweep); expect((await b.get()).payment_status).toBe('paid');
  const pay = s.rz.pay(b.order.id); await s.captured(pay); expect((await b.get()).pid).toBe(pay.id); expect((await s.refund(b)).status).toBe(200);
});
test('an unpaid or refunded session cannot be completed, verified for payout or given to another mentor', async () => {
  const s = await site(); const b = await s.book(); const act = x => s.call('POST', `/api/admin/bookings/${b.id}/action`, x, 'own');
  for (const x of [{ action: 'done' }, { action: 'reassign', mentorId: 'm2' }]) expect((await act(x)).status, x.action).toBe(400);
  await b.confirm(s.rz.pay(b.order.id)); await s.refund(b);
  for (const x of [{ action: 'done' }, { action: 'reassign', mentorId: 'm2' }]) expect((await act(x)).status, x.action).toBe(400);
});
// A request that read the booking just before a refund or a payment changed it must not write its old copy back.
test.describe('a payment change while another request is working on the same booking', () => {
  const refunding = d => ({ ...d, payment_status: 'refund_started', status: 'cancelled', refund: { id: '', key: 'refund_x', started_by: 'Owner', started_at: 1, problem: '' } });
  // The next read of this booking still gets the old copy; the change lands right after it.
  const meanwhile = (s, id, change) => {
    const get = s.store.get;
    s.store.get = async (tbl, key) => { const d = await get(tbl, key); if (tbl === 'booking' && key === id) { s.store.get = get; await s.store.put(tbl, id, change(d)); } return d; };
  };
  const LINK = { url: 'https://zoom.us/j/123456789' };
  for (const [name, status, req] of [
    ['mentor accepts', 'await', (s, b) => s.call('POST', `/api/mentor/bookings/${b.id}/action`, { action: 'accept' }, 'm1')],
    ['mentor offers other times', 'await', (s, b) => s.call('POST', `/api/mentor/bookings/${b.id}/action`, { action: 'decline', alts: s.slots.slice(1, 4) }, 'm1')],
    ['mentor saves a review', 'confirmed', (s, b) => s.call('POST', `/api/mentor/bookings/${b.id}/review`, { text: 'Read it.' }, 'm1')],
    ['mentor adds the Zoom link', 'confirmed', (s, b) => s.call('POST', `/api/mentor/bookings/${b.id}/link`, LINK, 'm1')],
    ['mentor removes the Zoom link', 'confirmed', (s, b) => s.call('POST', `/api/mentor/bookings/${b.id}/link`, { url: '' }, 'm1')],
    ['mentor opens the room', 'confirmed', (s, b) => s.call('POST', `/api/mentor/bookings/${b.id}/room`, {}, 'm1')],
    ['student opens the room', 'confirmed', (s, b) => s.call('POST', `/api/bookings/${b.id}/room`, { token: b.token })],
    ['student picks a new time', 'repick', (s, b) => s.call('POST', `/api/bookings/${b.id}/pick`, { token: b.token, slot: s.slots[1] })],
    ['staff give it to another mentor', 'await', (s, b) => s.call('POST', `/api/admin/bookings/${b.id}/action`, { action: 'reassign', mentorId: 'm2' }, 'desk')],
  ]) test(`${name} while the owner refunds: it stays refunded`, async () => {
    const s = await site(); const b = await s.book(); await b.confirm(s.rz.pay(b.order.id));
    await s.store.put('booking', b.id, { ...(await b.get()), status, link: LINK, alts: status === 'repick' ? [s.slots[1]] : [] });
    const before = (await s.mails()).length;
    meanwhile(s, b.id, refunding);
    const r = await req(s, b);
    expect(await b.get()).toMatchObject({ payment_status: 'refund_started', status: 'cancelled', refund: { key: 'refund_x' } });
    if (!name.includes('room')) expect(r.status).toBe(409);
    expect((await s.mails()).length, 'no email about a session that is being refunded').toBe(before);
    expect(s.db.rows("SELECT slot FROM slots WHERE state = 'offered' AND booking_id = '" + b.id + "'"), 'no offered time stays blocked').toEqual([]);
  });
  test('staff mark it paid by hand while the real payment arrives: the Razorpay payment id is kept', async () => {
    const s = await site(); const b = await s.book(), p = s.rz.pay(b.order.id);
    meanwhile(s, b.id, d => ({ ...d, pay: 'paid', payment_status: 'paid', pid: p.id, status: 'await', amount_received_paise: 34900, payment_received_at: 1 }));
    expect((await s.call('POST', `/api/admin/bookings/${b.id}/action`, { action: 'verify', proof: 'bank statement' }, 'desk')).status).toBe(409);
    expect(await b.get()).toMatchObject({ pay: 'paid', pid: p.id });
  });
});
test('every record has a payment status, also one saved before this field existed', async () => {
  const s = await site(); await s.store.put('booking', 'BK-1', { id: 'BK-1', mentorId: 'm1', student: 'Old', email: 'o@example.com', slot: '2026-01-05@10', pay: 'manual', status: 'done', amount: 199, createdAt: 1, alts: [] });
  const d = (await s.call('GET', '/api/admin/data', {}, 'own')).data;
  expect(d.bookings.find(b => b.id === 'BK-1').payment_status).toBe('paid'); expect(d.transactions.find(t => t.id === 'BK-1').status).toBe('paid');
});

// ---- the routes as deployed, and the client module ----
test('the webhook route checks the raw bytes: spacing counts, and events for other orders are accepted and ignored', async () => {
  const DB = sqliteD1(), env = { ...KIT, ...PROD, DB }, raw = '{ "event":"payment.captured",  "payload":{"payment":{"entity":{"id":"pay_X","order_id":"order_other","amount":1,"currency":"INR"}}} }';
  const post = (body, headers, method = 'POST') => onRequest({ env, request: new Request(LIVE + '/api/payments/webhook', { method, headers, body }) });
  const ok = await post(raw, { 'x-razorpay-signature': hookSign(raw), 'x-razorpay-event-id': 'evt_1' });
  expect([ok.status, await ok.json()]).toEqual([200, { ok: true }]);
  expect((await post(JSON.stringify(JSON.parse(raw)), { 'x-razorpay-signature': hookSign(raw) })).status).toBe(400);
  expect((await post(raw, {})).status).toBe(400);
  expect((await post('not json', { 'x-razorpay-signature': hookSign('not json') })).status).toBe(400);
  expect((await onRequest({ env, request: new Request(LIVE + '/api/payments/webhook') })).status).toBe(404);
});
test('razorpay.mjs: the calls it makes, and errors that never carry the key', async () => {
  expect(razorpayClient({})).toBeNull();
  const rz = razorpayClient(PAY_TEST), real = globalThis.fetch, seen = []; let reply;
  globalThis.fetch = async (url, init) => { seen.push({ url, ...init }); if (reply instanceof Error) throw reply; return reply; };
  const j = (o, status = 200) => new Response(JSON.stringify(o), { status });
  try {
    reply = j({ id: 'order_1', amount: 100, currency: 'INR' }); expect((await rz.order({ amount: 100, currency: 'INR', receipt: 'r' })).id).toBe('order_1');
    reply = j({ items: [{ id: 'pay_1' }] }); expect(await rz.orderPayments('order_1')).toEqual([{ id: 'pay_1' }]);
    reply = j({ id: 'rfnd_1', status: 'pending' }); await rz.refund('pay_1', 100, 'refund_key_1');
    expect(seen.map(c => c.method + ' ' + c.url)).toEqual(['POST https://api.razorpay.com/v1/orders', 'GET https://api.razorpay.com/v1/orders/order_1/payments', 'POST https://api.razorpay.com/v1/payments/pay_1/refund']);
    expect(seen[0].headers.authorization).toBe('Basic ' + Buffer.from(PAY_TEST.RAZORPAY_KEY_ID + ':' + PAY_TEST.RAZORPAY_KEY_SECRET).toString('base64'));
    expect(seen[2].headers['x-refund-idempotency']).toBe('refund_key_1'); expect(JSON.parse(seen[2].body)).toEqual({ amount: 100, speed: 'normal' });
    for (const [r, status, description] of [[j({ error: { description: 'No balance' } }, 400), 400, 'No balance'], [new Response('<html>', { status: 502 }), 502, ''], [new Error('net ' + PAY_TEST.RAZORPAY_KEY_SECRET), 0, '']]) {
      reply = r; const e = await rz.payment('pay_1').catch(x => x);
      expect([e.status, e.description]).toEqual([status, description]); expect(String(e.stack) + JSON.stringify(e)).not.toContain(PAY_TEST.RAZORPAY_KEY_SECRET);
    }
  } finally { globalThis.fetch = real; }
});
