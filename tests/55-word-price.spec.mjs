// Task 38: the removal price by word count, free papers, "Reject: word count mismatch", the contact footer in every email, the Zoom row.
import { test, expect } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { createMail } from '../functions/lib/mail.mjs';
import { d1Store } from '../functions/lib/store.mjs';
import * as config from '../public/config.mjs';
import * as validate from '../public/validate.mjs';
import { sqliteD1 } from './sqlite-d1.mjs';
import { memoryStore } from './memory-store.mjs';
import { DEMO_ENV, MAIL_ENV, SEEDED, PAY_TEST, PAY_LIVE, paidReply, hookSign, fakeRazorpay, withMailApi, sessKey, paperBody, student, studentAuth, testClerk, STUDENT, resetData, api, signIn, signInAs, challenge, solveChallenge, trackLink, toastHas, firstOpenSlot, mentorToken } from './helpers.mjs';

const LIVE = 'https://academia.legiloom.org', PDF = { name: 'p.pdf', data: Buffer.from('%PDF-1.4 ' + 'x'.repeat(400)).toString('base64') };
const SETTINGS = { checkFee: 149, removePct: 15, declineLimit: 3, autoPause: true, waGroup: '' };
const FOOTER = `Website: ${LIVE}\nEmail: support.legiloomacademia@gmail.com\nHelpline: +91 93419 00487`;

// A core on a real SQL store. env {}: staging with Razorpay test keys. Tokens: own (owner), rsd (research staff), desk (bookings staff).
async function site(env = PAY_TEST, demo = DEMO_ENV) {
  const store = d1Store(sqliteD1()), rz = fakeRazorpay(), full = { SESSION_PEPPER: 'test-only', ...demo, ...env };
  const core = createCore({ store, env: full, razorpay: rz, clerk: testClerk() });
  await store.put(...SEEDED);
  for (const [id, perms] of [['s1', ['research']], ['s2', ['bookings']]]) await store.put('staff', id, { id, name: 'Staff ' + id, email: id + '@example.com', active: true, perms });
  for (const [tok, role, sub] of [['own', 'owner', 'x'], ['rsd', 'staff', 's1'], ['desk', 'staff', 's2']]) await store.put('sess', sessKey(tok), { role, sub, exp: Date.now() + 1e8 });
  const call = (method, path, body, tok = '', ip = '1.1.1.1', who = STUDENT) => core.handle(method, path, body || {}, ip, { admin: tok }, undefined, studentAuth(method, path, who, false));
  let seq = 0;
  const s = {
    store, rz, call,
    set: x => call('PUT', '/api/admin/settings', { ...SETTINGS, ...x }, 'own'),
    async send({ ip, email, ...x } = {}) {
      const c = (await call('GET', '/api/challenge')).data, [a, b] = c.q.match(/\d+/g).map(Number);
      return call('POST', '/api/research', paperBody({ service: 'remove', words: 4000, price: 600, phone: '98112' + (10000 + seq++), file: PDF, chalId: c.id, chalAns: String(a + b), ...x }), '', ip, email);
    },
    pay: async r => { const p = rz.pay(r.data.order.id); expect((await call('POST', '/api/research/confirm', { id: r.data.submission.id, token: r.data.accessToken, ...paidReply(r.data.order.id, p.id) })).status).toBe(200); return p; },
    async paid(x) { const r = await s.send(x); expect(r.status, JSON.stringify(r.data)).toBe(200); const p = await s.pay(r); return { id: r.data.submission.id, token: r.data.accessToken, p }; },
    async free(x) { await s.set({ removePct: 0 }); const r = await s.send({ price: 0, ...x }); expect(r.status, JSON.stringify(r.data)).toBe(200); return { id: r.data.submission.id, token: r.data.accessToken, r }; },
    act: (id, body, tok = 'own') => call('POST', `/api/admin/research/${id}/action`, body, tok),
    reject: (id, tok = 'own', found = 6200) => s.act(id, { action: 'reject', found }, tok),
    get: id => store.get('research', id),
    look: async p => (await call('POST', '/api/research/lookup', { id: p.id, token: p.token })).data.submission,
    hook: async (event, refund) => { const raw = JSON.stringify({ event, payload: { refund: { entity: refund } , payment: { entity: rz.payments[refund.payment_id] } } }); return core.webhook(new TextEncoder().encode(raw), hookSign(raw), 'evt_' + ++seq); },
    mails: async () => (await store.all('mail')).sort((a, b) => a.created - b.created),
    kinds: async () => (await s.mails()).map(m => m.kind).sort(),
    log: async () => (await store.all('audit')).map(l => l.who + ' ' + l.text),
  };
  return s;
}

test.describe('server', () => {
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project');

  test('the price: words x rate, nearest rupee, no minimum but ₹1', () => {
    for (const [words, pct, want] of [[4000, 15, 600], [4003, 15, 600], [4004, 15, 601], [4010, 15, 602], [4030, 15, 605], [150, 1, 2], [700, 0.07, 1], [100, 2.5, 3], [101, 33.33, 34], [100000, 100, 100000], [200, 15, 30], [100, 0.01, 1], [100, 0, 0], [100000, 0, 0], [5000, 0.29, 15]])
      expect(validate.removePrice(words, pct), words + ' x ' + pct).toBe(want);
  });
  test('the word count is required for "remove" only: a whole number from 100 to 100000', () => {
    const bad = x => validate.validateForm('research', paperBody({ service: 'remove', ...x })).words;
    for (const words of [undefined, null, '', 0, 99, 100001, 4000.5, -400, '4,000', 'many', true, {}, [], 1e9]) expect(bad({ words }), String(words)).toMatch(/100 to 100000/);
    for (const words of [100, 4000, '4000', 100000]) expect(bad({ words }), String(words)).toBeUndefined();
    expect(bad({ service: 'check' })).toBeUndefined();
  });
  test('the server charges its own price and saves words, rate and fee', async () => {
    const s = await site(), r = await s.send({ fee: 1, removePct: 1, words: '4000' });
    expect(r.status).toBe(200); expect(r.data.order.amount).toBe(60000);
    expect(await s.get(r.data.submission.id)).toMatchObject({ words: 4000, removePct: 15, fee: 600, pay: 'pending' });
    expect((await s.call('GET', '/api/mentors')).data.fees).toEqual({ check: 149, removePct: 15 });
  });
  test('a result below the check fee is charged as it is; a rate that rounds to ₹0 charges ₹1', async () => {
    const s = await site(); expect((await s.send({ words: 200, price: 30 })).data.order.amount).toBe(3000);
    expect((await s.set({ removePct: 0.01 })).status).toBe(200); expect((await s.send({ words: 100, price: 1 })).data.order.amount).toBe(100);
  });
  test('the check keeps its fixed fee and stores no words', async () => {
    const s = await site(), r = await s.send({ service: 'check', words: 9000, price: undefined });
    expect(r.data.order.amount).toBe(14900); const d = await s.get(r.data.submission.id); expect(d.fee).toBe(149); expect('words' in d || 'removePct' in d).toBe(false);
  });
  test('a changed or tampered price is refused with the new price, before any record, file or payment', async () => {
    const s = await site(); await s.set({ removePct: 20 });
    for (const price of [600, 1, 0, -800, '800x', undefined, null]) {
      const r = await s.send({ price }); expect(r.status, String(price)).toBe(409);
      expect(r.data).toMatchObject({ price: 800, removePct: 20, fields: { price: r.data.error } }); expect(r.data.error).toMatch(/^The price has changed.*₹800/);
    }
    await s.set({ removePct: 0 }); const f = await s.send(); expect(f.status).toBe(409); expect(f.data.error).toMatch(/free/);
    for (const t of ['research', 'file', 'unpaidfile', 'payorder', 'mail']) expect(await s.store.all(t), t).toEqual([]);
    expect(s.rz.calls).toEqual([]);
  });
  test('an old stored removeFee of 499 is never a rate: 15 applies until the owner saves one', async () => {
    const s = await site(); await s.store.put('meta', 'settings', { checkFee: 199, removeFee: 499, declineLimit: 3 });
    expect((await s.call('GET', '/api/mentors')).data.fees).toEqual({ check: 199, removePct: 15 });
    expect((await s.call('GET', '/api/admin/data', {}, 'own')).data.settings).toMatchObject({ removePct: 15 });
    expect((await s.send()).data.order.amount).toBe(60000);
  });
  test('settings: 0 to 100 with up to 2 decimals, 0 on production too, an empty box is an error', async () => {
    for (const s of [await site(), await site({ ...PAY_LIVE, ...MAIL_ENV, SITE_URL: LIVE }, {})]) {
      for (const removePct of ['', null, undefined, ' ', 'x', -1, 100.01, 101, 499, 1.234, true, [], NaN]) { const r = await s.set({ removePct }); expect(r.status, String(removePct)).toBe(400); expect(r.data.error).toMatch(/rate.*0 to 100/); }
      for (const removePct of [0, 100, 12.5, 0.01, '7.25']) { expect((await s.set({ removePct })).status, String(removePct)).toBe(200); expect((await s.store.get('meta', 'settings')).removePct).toBe(Number(removePct)); }
    }
    const s = await site(); expect((await s.call('PUT', '/api/admin/settings', SETTINGS, 'rsd')).status).toBe(403);
    expect((await s.call('GET', '/api/admin/data', {}, 'rsd')).data.settings).toEqual({ checkFee: 149, removePct: 15 });
  });
  test('an existing paper keeps its stored fee when its payment is tried again', async () => {
    const s = await site(), r = await s.send(), id = r.data.submission.id, old = await s.send(), oldId = old.data.submission.id;
    const { words, removePct, ...d } = await s.get(oldId); await s.store.put('research', oldId, { ...d, fee: 499, order: '' });   // from before this task
    await s.set({ removePct: 50 });
    const retry = (x, i) => s.call('POST', '/api/research/retry', { id: i, token: x.data.accessToken });
    expect((await retry(r, id)).data.order.amount).toBe(60000); expect((await retry(old, oldId)).data.order.amount).toBe(49900);
  });

  test('free papers: no order, straight into the queue, an email without a payment, no transaction and no refund', async () => {
    const s = await site(), f = await s.free();
    expect(f.r.data.order).toBeUndefined(); expect(s.rz.calls).toEqual([]);
    expect(f.r.data.submission).toMatchObject({ pay: 'free', fee: 0, status: 'received', payment_status: 'paid', words: 4000 });
    expect(await s.get(f.id)).toMatchObject({ pay: 'free', fee: 0, status: 'received', words: 4000, removePct: 0 });
    const [m] = await s.mails(); expect(m.kind).toBe('research_paid'); expect(m.body).toContain('We have received your paper "'); expect(m.body.split('Website:')[0]).not.toMatch(/payment of|₹/);
    const d = (await s.call('GET', '/api/admin/data', {}, 'own')).data;
    expect(d.transactions).toEqual([]); expect(d.research.map(r => r.id)).toEqual([f.id]);
    expect((await s.act(f.id, { action: 'refund' })).status).toBe(400);
    expect((await s.act(f.id, { action: 'result', plag: 5, ai: 5, summary: 'All sections look fine.' }, 'rsd')).status).toBe(200);
  });
  test('free papers keep the spam check, the consent and the daily limit; closed payments stay closed', async () => {
    const s = await site(); await s.set({ removePct: 0 });
    expect((await s.send({ price: 0, chalAns: '0' })).status).toBe(400); expect((await s.send({ price: 0, agree: false })).status).toBe(400); expect((await s.send({ price: 0, adult: null })).status).toBe(400);
    for (let i = 0; i < 9; i++) expect((await s.send({ price: 0 })).status, String(i)).toBe(200);
    const last = [await s.send({ price: 0 }), await s.send({ price: 0 })]; expect(last.at(-1).status).toBe(429);
    const off = await site({ SITE_URL: LIVE }, {}); await off.set({ removePct: 0 }); expect((await off.send({ price: 0 })).status).toBe(503);
  });

  // ---- security scan of PR #72: F1 email quota, F2 storage ----
  const DAY = 86400000, FULL = 'We cannot take more files right now';
  // network n, so the limit of one network does not get in the way
  const flood = async (s, n, x) => { let last; for (let i = 0; i < n; i++) last = await s.send({ price: 0, ip: '10.0.' + i + '.1', email: `f${i}@gmail.com`, ...x }); return last; };
  test('F1: the site takes 20 free papers a day; the 21st is refused with nothing saved, and paid papers go on', async () => {
    const s = await site(); await s.set({ removePct: 0 }); expect((await flood(s, 20)).status).toBe(200);
    const r = await s.send({ price: 0, ip: '10.9.9.9', email: 'new@gmail.com' }); expect(r.status).toBe(429); expect(r.data.error).toBe('We have reached the limit for free submissions today. Please try again tomorrow.');
    expect(await s.store.all('research')).toHaveLength(20); expect(await s.store.all('file')).toHaveLength(20);
    expect((await s.send({ service: 'check', ip: '10.9.9.9', email: 'new@gmail.com' })).status).toBe(200);
    const real = Date.now, t = real(); try { Date.now = () => t + DAY; expect((await s.send({ price: 0, ip: '10.9.9.9', email: 'new@gmail.com' })).status).toBe(200); } finally { Date.now = real; }
  });
  test('F1: every email about a free paper counts toward the unpaid cap, and a paid paper is still emailed', async () => withMailApi(async calls => {
    const s = await site({ ...PAY_LIVE, ...MAIL_ENV, SITE_URL: LIVE, MAIL_DAILY_CAP: '40' }, {}); await s.set({ removePct: 0 });   // 40 a day: 30 for ordinary email, 3 of them for unpaid
    await flood(s, 5); expect((await s.mails()).map(m => m.status).sort()).toEqual(['sent', 'sent', 'sent', 'skipped', 'skipped']);
    const id = (await s.store.all('research'))[0].id; expect((await s.reject(id)).status).toBe(200); expect((await s.mails()).find(m => m.kind === 'research_rejected')).toMatchObject({ status: 'skipped', why: expect.stringContaining('unpaid') });
    await s.set({ removePct: 15 }); await s.paid({ ip: '10.9.9.9' }); expect(calls).toHaveLength(4); expect(calls.at(-1).body.textContent).toContain('your payment of ₹600');
  }));
  test('F2: free papers waiting for review hold at most 125 MB; a reviewed one makes room; paid uploads are never blocked', async () => {
    const s = await site(); await s.set({ removePct: 0 }); const first = await s.send({ price: 0 }), id = first.data.submission.id;
    const d = await s.get(id); await s.store.put('research', id, { ...d, status: 'review', file: { ...d.file, size: 125 * 1048576 - 100 } });
    const tables = async () => Object.fromEntries(await Promise.all(['research', 'file', 'chunk', 'unpaidfile', 'mail', 'payorder'].map(async t => [t, (await s.store.all(t)).length]))), before = await tables();
    const r = await s.send({ price: 0 }); expect(r.status).toBe(503); expect(r.data.error).toContain(FULL); expect(await tables()).toEqual(before);
    expect((await s.send({ service: 'check' })).status).toBe(200); await s.set({ removePct: 15 }); expect((await s.send()).status).toBe(200);
    await s.set({ removePct: 0 }); expect((await s.act(id, { action: 'result', plag: 5, ai: 5, summary: 'All sections look fine.' })).status).toBe(200); expect((await s.send({ price: 0 })).status).toBe(200);
  });
  test('F2: a free file never counts toward the limit for files of unpaid records', async () => {
    const s = await site(); await s.free(); expect(await s.store.all('unpaidfile')).toEqual([]);
    await s.set({ removePct: 15 }); await s.send(); expect(await s.store.all('unpaidfile')).toHaveLength(1);
  });
  test('F2: a full unpaid-file limit does not block a free paper', async () => {
    const s = await site(); await s.store.put('unpaidfile', 'Fx', { id: 'Fx', size: 125 * 1048576, chunks: 0, owner: { type: 'research', id: 'RS-9' }, at: Date.now() });
    expect((await s.send()).status).toBe(503); await s.free();
  });

  test('reject a paid paper: owner only, full refund, reason stored and shown, one email', async () => {
    const s = await site(), p = await s.paid();
    expect((await s.reject(p.id, 'rsd')).status).toBe(403); expect((await s.reject(p.id, 'desk')).status).toBe(403); expect((await s.reject(p.id, '')).status).toBe(401);
    for (const found of [undefined, '', 0, -5, 12.5, 'x', 4000]) expect((await s.reject(p.id, 'own', found ?? null)).status, String(found)).toBe(400);
    expect(await s.get(p.id)).toMatchObject({ status: 'received', payment_status: 'paid' }); expect((await s.get(p.id)).rejection).toBeUndefined(); expect((await s.look(p)).rejection).toBeNull();
    const r = await s.reject(p.id); expect(r.status, JSON.stringify(r.data)).toBe(200);
    expect(s.rz.calls.filter(c => c[0] === 'refund').map(c => c.slice(1, 3))).toEqual([[p.p.id, 60000]]);
    expect(await s.get(p.id)).toMatchObject({ status: 'cancelled', payment_status: 'refund_started', rejection: { reason: 'word_count', words: 4000, found: 6200, by: 'Admin' } });
    expect((await s.look(p)).rejection).toEqual({ words: 4000, found: 6200 });
    expect(await s.kinds()).toEqual(['research_paid', 'research_refund_started', 'research_rejected']);
    const m = (await s.mails()).find(x => x.kind === 'research_rejected');
    for (const t of ['does not match', 'Words you entered: 4000', 'Words we found: 6200', 'full refund of ₹600', '/#research']) expect(m.body).toContain(t);
    expect((await s.log()).filter(l => /rejected/.test(l))).toEqual([expect.stringMatching(new RegExp('^Admin ' + p.id + ' rejected: word count mismatch .*4000.*6200'))]);
    // Razorpay finishes: the existing refund email, not a second rejection
    const f = await s.get(p.id); expect((await s.hook('refund.processed', { id: f.refund.id, payment_id: p.p.id, amount: 60000 })).status).toBe(200);
    expect(await s.kinds()).toEqual(['research_paid', 'research_refund', 'research_refund_started', 'research_rejected']); expect((await s.look(p)).rejection).toEqual({ words: 4000, found: 6200 });
  });
  test('reject a free paper: anyone with the research permission, no refund', async () => {
    const s = await site(), f = await s.free(); await s.act(f.id, { action: 'start' }, 'rsd');
    expect((await s.reject(f.id, 'desk')).status).toBe(403);
    expect((await s.reject(f.id, 'rsd')).status).toBe(200);
    expect(await s.get(f.id)).toMatchObject({ status: 'cancelled', rejection: { words: 4000, found: 6200, by: 'Staff s1' } }); expect(s.rz.calls).toEqual([]);
    const m = (await s.mails()).find(x => x.kind === 'research_rejected'); expect(m.body).not.toMatch(/refund/i); expect(m.body).toContain('/#research');
    for (const body of [{ action: 'reject', found: 7000 }, { action: 'result', plag: 1, ai: 1, summary: 'Looks fine to me.' }, { action: 'assign', to: 'staff:s1' }, { action: 'start' }]) expect((await s.act(f.id, body)).status, body.action).toBe(400);
    expect((await s.get(f.id)).status).toBe('cancelled'); expect(await s.kinds()).toEqual(['research_paid', 'research_rejected']);
  });
  test('Razorpay refuses the refund: not rejected, no email, and it can be rejected later', async () => {
    const s = await site(), p = await s.paid(), before = await s.get(p.id);
    s.rz.fail = Object.assign(new Error('no'), { status: 400, description: 'Not enough balance' });
    const r = await s.reject(p.id); expect(r.status).toBe(502); expect(r.data.error).toContain('Not enough balance');
    expect(await s.get(p.id)).toEqual(before); expect(await s.kinds()).toEqual(['research_paid']); expect((await s.look(p)).rejection).toBeNull(); expect((await s.log()).join()).not.toMatch(/rejected/);
    s.rz.fail = null; expect((await s.reject(p.id, 'own', 6300)).status).toBe(200); expect((await s.get(p.id)).rejection.found).toBe(6300);
  });
  for (const how of ['Refund again', 'the webhook']) test(`Razorpay does not answer: no rejection email until ${how} settles it, then exactly one`, async () => {
    const s = await site(), p = await s.paid();
    s.rz.fail = Object.assign(new Error('silent'), { status: 0 });
    const r = await s.reject(p.id); expect(r.status).toBe(502); expect(r.data.error).toContain('Press Refund again');
    expect(await s.kinds()).toEqual(['research_paid']); expect((await s.call('GET', '/api/admin/data', {}, 'own')).data.transactions[0].canRefund).toBe(true);
    s.rz.fail = null;
    if (how === 'Refund again') expect((await s.act(p.id, { action: 'refund' })).status).toBe(200);
    else await s.hook('refund.processed', { id: 'rfnd_X', payment_id: p.p.id, amount: 60000 });
    expect((await s.kinds()).filter(k => k === 'research_rejected')).toHaveLength(1);
    const keys = s.rz.calls.filter(c => c[0] === 'refund').map(c => c[3]); expect(new Set(keys).size).toBe(1);
    expect((await s.look(p)).rejection).toEqual({ words: 4000, found: 6200 });
  });
  test('a paper marked paid by hand: the existing message, and it is not rejected', async () => {
    const s = await site(), r = await s.send(), id = r.data.submission.id; expect((await s.act(id, { action: 'markpaid', proof: 'bank credit seen' })).status).toBe(200);
    const before = await s.get(id), x = await s.reject(id); expect(x.status).toBe(400); expect(x.data.error).toContain('marked paid by hand');
    expect(await s.get(id)).toEqual(before); expect(await s.kinds()).toEqual(['research_paid']);
  });
  for (const kind of ['paid', 'free']) test(`a double click rejects a ${kind} paper once`, async () => {
    const s = await site(), p = await s[kind]();
    const all = await Promise.all([s.reject(p.id), s.reject(p.id), s.reject(p.id)]); expect(all.filter(r => r.status === 200)).toHaveLength(1);
    expect((await s.reject(p.id)).status).toBe(400);
    expect((await s.kinds()).filter(k => k === 'research_rejected')).toHaveLength(1); expect(new Set(s.rz.calls.filter(c => c[0] === 'refund').map(c => c[3])).size).toBe(kind === 'paid' ? 1 : 0);
    expect((await s.kinds()).filter(k => /refund/.test(k))).toHaveLength(kind === 'paid' ? 1 : 0);
    expect((await s.log()).filter(l => /rejected/.test(l))).toHaveLength(1); expect((await s.get(p.id)).status).toBe('cancelled');
  });
  test('only a received or in-review "remove" paper without a result can be rejected', async () => {
    const s = await site(), c = await s.send({ service: 'check' }); await s.pay(c); expect((await s.reject(c.data.submission.id)).status).toBe(400);
    const unpaid = await s.send(); expect((await s.reject(unpaid.data.submission.id)).status).toBe(400);
    const done = await s.paid(); await s.act(done.id, { action: 'result', plag: 5, ai: 5, summary: 'All sections look fine.' }); expect((await s.reject(done.id)).status).toBe(400);
    expect(await s.kinds()).not.toContain('research_rejected'); expect(s.rz.calls.filter(x => x[0] === 'refund')).toEqual([]);
  });
  test('an ordinary refund sends no rejection email and shows no reason', async () => {
    const s = await site(), p = await s.paid(); expect((await s.act(p.id, { action: 'refund' })).status).toBe(200);
    expect(await s.kinds()).toEqual(['research_paid', 'research_refund_started']); expect((await s.look(p)).rejection).toBeNull();
  });

  test('every email kind ends with the website, email and helpline, once', () => {
    const { compose, MAIL_LABEL } = createMail({ store: memoryStore(), now: () => 0, env: { SITE_URL: LIVE + '/' }, settings: async () => ({}), MAIL_TICK: { at: 0 } });
    expect(Object.keys(MAIL_LABEL).length).toBeGreaterThan(24); expect(MAIL_LABEL.research_rejected).toBeTruthy();
    const c = { b: { id: 'BK-1', student: 'Asha Rao', slot: '2026-12-13@8', alts: [] }, m: { name: 'Adv. Rao' }, r: { id: 'RS-1', name: 'Asha', title: 'A title', fee: 600, words: 4000, rejection: { words: 4000, found: 6200 } }, q: { name: 'Asha', role: 'mentor', email: 'a@b.in' }, wa: '', when: 'x IST', dur: '20-minute', fee: '₹199' };
    for (const kind of Object.keys(MAIL_LABEL)) {
      const { subject, body } = compose(kind, c); expect(subject, kind).not.toBe(kind);
      expect(body.endsWith('\n\n' + FOOTER), kind).toBe(true); expect(body.split('93419 00487').length, kind).toBe(2); expect(body, kind).toContain('Legiloom Academia\nEvery aspiration');
    }
    expect(config.SUPPORT_EMAIL).toBe('support.legiloomacademia@gmail.com');
  });
  test('a delivered email carries the footer', async () => withMailApi(async calls => {
    const s = await site({ ...PAY_LIVE, ...MAIL_ENV, SITE_URL: LIVE }, {}); await s.free();
    expect(calls.map(c => c.body.textContent.endsWith(FOOTER))).toEqual([true]);
  }));
});

// ---- the page, desktop and phone ----
test.describe('page', () => {
  let own;
  test.beforeEach(async () => { own = await resetData(); });
  const rate = removePct => api('PUT', '/api/admin/settings', { ...SETTINGS, removePct }, own);
  const paper = async x => { const r = await api('POST', '/api/research', paperBody({ service: 'remove', words: 4000, price: 600, file: PDF, ...(await challenge()), ...x })); expect(r.status, JSON.stringify(r.data)).toBe(200); return { id: r.data.submission.id, token: r.data.accessToken }; };
  const admin = async (page, tab) => { await signIn(page.context(), { admin: own }); await page.goto('/#/admin'); await page.reload(); await page.click(`[data-tab="${tab}"]`); };
  const form = async page => {
    await signInAs(page); await page.goto('/'); await page.click('[data-t="rs-open"]'); await page.waitForSelector('#rs-form');
    for (const [k, v] of [['name', 'Meera Joshi'], ['mobile', '9822011111'], ['title', 'Data protection and consent under the DPDP Act'], ['college', 'ILS Law College, Pune']]) await page.fill(`[data-t="rs-${k}"]`, v);
    await page.setInputFiles('[data-t="rs-file"]', { name: 'p.pdf', mimeType: 'application/pdf', buffer: Buffer.from(PDF.data, 'base64') });
    await page.check('[data-t="rs-adult-yes"]'); await page.check('[data-t="rs-agree"]'); await solveChallenge(page, '[data-t="rs-chal"]');
  };
  const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  test('Settings: the rate with a live example, free at 0, an empty box is refused', async ({ page }) => {
    await admin(page, 'settings'); const box = page.getByLabel('Check + removal help rate (% of word count)'), eg = page.locator('[data-t="pct-example"]');
    await expect(box).toHaveValue('15'); await expect(eg).toHaveText('₹15 per 100 words. Example: 4,000 words = ₹600');
    await box.fill('12.5'); await expect(eg).toHaveText('₹12.5 per 100 words. Example: 4,000 words = ₹500'); await box.fill('0'); await expect(eg).toHaveText('Free for students');
    await box.fill(''); await expect(eg).toHaveText('Enter a rate from 0 to 100.'); await page.click('[data-t="set-save"]'); expect(await toastHas(page, /rate/)).toBe(true);
    expect((await api('GET', '/api/mentors')).data.fees.removePct).toBe(15);
    await box.fill('10'); await page.click('[data-t="set-save"]:not([aria-busy])'); expect(await toastHas(page, /Settings saved/)).toBe(true);
    await page.goto('/'); await expect(page.locator('#research')).toContainText('Example: 4,000 words = ₹400'); await expect(page.locator('#research')).not.toContainText(/minimum/i);
  });
  test('the home page card: two rows, label left and price right, then an example; Free and no example at 0%', async ({ page }) => {
    await page.goto('/'); const list = page.locator('[data-t="rs-prices"]'), rows = list.locator('div'), eg = page.locator('[data-t="rs-example"]');
    await expect(rows).toHaveText([/^Check only\s*₹149$/, /^Check \+ removal help\s*₹15 per 100 words$/]); await expect(eg).toHaveText('Example: 4,000 words = ₹600');
    const card = await list.boundingBox();
    for (const row of await rows.all()) {
      const l = await row.locator('dt').boundingBox(), v = await row.locator('dd').boundingBox();
      expect(l.x + l.width).toBeLessThanOrEqual(v.x); expect(Math.abs(v.x + v.width - card.x - card.width)).toBeLessThan(2); expect(Math.abs(l.y - v.y)).toBeLessThan(4);
    }
    expect(await fits(page)).toBe(true);
    await rate(0); await page.reload(); await expect(rows).toHaveText([/₹149$/, /^Check \+ removal help\s*Free$/]); await expect(eg).toHaveCount(0);
  });
  test('the form asks for the word count, shows the calculation and charges it', async ({ page }) => {
    await form(page); const words = page.getByLabel(/Number of words in your paper/), pay = page.locator('[data-t="rs-pay"]');
    await expect(words).toHaveCount(0); await expect(pay).toHaveText('Pay ₹149 & submit');
    await page.check('input[value="remove"]'); await expect(words).toBeVisible(); await expect(page.locator('#rs-form')).toContainText('Example: 4,000 words = ₹600');
    await expect(page.locator('#rs-form .svc')).toContainText(['Check only · ₹149', 'Check + removal help · ₹15 per 100 words']); await expect(page.locator('#rs-form')).not.toContainText('%');
    await expect(page.locator('#rs-form')).toContainText('Enter the correct word count. If it does not match your paper, we will reject the submission and refund you.');
    await pay.click(); await expect(page.locator('#rs-form .ferr')).toContainText('100 to 100000');
    await words.fill('200'); await expect(page.locator('[data-t="rs-calc"]')).toHaveText('Your price: ₹30 for 200 words'); await expect(pay).toHaveText('Pay ₹30 & submit'); expect(await fits(page)).toBe(true);
    await words.fill('4000'); await expect(page.locator('[data-t="rs-calc"]')).toHaveText('Your price: ₹600 for 4,000 words'); await words.fill('200');
    await pay.click(); await expect(page.locator('#rs-form .okbox')).toContainText('₹30 paid');
  });
  test('the price changed while the form was open: the new price is shown and nothing is sent', async ({ page }) => {
    await form(page); await page.check('input[value="remove"]'); await page.fill('[data-t="rs-words"]', '4000'); await rate(20);
    const pay = page.locator('[data-t="rs-pay"]'); await expect(pay).toHaveText('Pay ₹600 & submit'); await pay.click();
    await expect(page.locator('#rs-form .err')).toContainText('The price has changed'); await expect(pay).toHaveText('Pay ₹800 & submit'); await expect(page.locator('[data-t="rs-words"]')).toHaveValue('4000');
    await solveChallenge(page, '[data-t="rs-chal"]'); await pay.click(); await expect(page.locator('#rs-form .okbox')).toContainText('₹800 paid');
  });
  test('at 0% the paper is submitted for free, and no text speaks of a payment or a refund', async ({ page }) => {
    await rate(0); await form(page); await page.check('input[value="remove"]'); await page.fill('[data-t="rs-words"]', '4000');
    const f = page.locator('#rs-form'); await expect(f).toContainText('we will reject the submission.'); await expect(f).not.toContainText('refund you');
    await expect(f.locator('.svc').nth(1)).toContainText('Check + removal help · Free'); await expect(f).not.toContainText('Example:'); await expect(page.locator('[data-t="rs-calc"]')).toHaveCount(0);
    await expect(page.locator('[data-t="rs-pay"]')).toHaveText('Submit for free'); await page.click('[data-t="rs-pay"]');
    const ok = f.locator('.okbox'); await expect(ok).toContainText('Submitted! Your ID is'); await expect(ok).not.toContainText(/₹|paid/);
    await ok.getByRole('button', { name: 'Track this submission' }).click(); await expect(page.locator('#rs-result .steps')).toContainText('Free'); await expect(page.locator('#rs-result .steps')).not.toContainText('Paid');
  });
  test('Admin rejects a paid paper; the student sees why', async ({ page }) => {
    const p = await paper(); await admin(page, 'research'); await page.locator(`[data-rs="${p.id}"]`).click(); const m = page.locator('.modal');
    await expect(m).toContainText('4,000 words at ₹15 per 100 words = ₹600'); await m.getByRole('button', { name: 'Reject: word count mismatch' }).click();
    const go = page.locator('[data-t="rej-go"]'); await expect(go).toBeDisabled(); await m.getByLabel('Actual word count').fill('6200'); await expect(go).toHaveText('Reject and refund ₹600'); expect(await fits(page)).toBe(true);
    await go.click(); await expect(m).toHaveCount(0); await expect(page.locator(`[data-rs="${p.id}"]`)).toHaveCount(0);   // out of "To do"
    await page.goto(trackLink(p.id, p.token)); const res = page.locator('#rs-result'); await expect(res).toContainText('the word count does not match'); await expect(res).toContainText('You entered 4000 words. We found 6200.');
  });
  test('a refused refund is explained in the dialog and the paper stays', async ({ page }) => {
    const p = await paper(); await page.route('**/action', r => r.fulfill({ status: 502, json: { error: 'Razorpay refused the refund: Not enough balance' } }));
    await admin(page, 'research'); await page.locator(`[data-rs="${p.id}"]`).click(); await page.getByRole('button', { name: 'Reject: word count mismatch' }).click(); await page.getByLabel('Actual word count').fill('6200'); await page.click('[data-t="rej-go"]');
    await expect(page.locator('.modal [role="alert"]')).toContainText('Not enough balance'); await expect(page.getByLabel('Actual word count')).toHaveValue('6200');
  });
  test('Admin rejects a free paper; it says Rejected, not Free, to the student', async ({ page }) => {
    await rate(0); const p = await paper({ price: 0 }); await admin(page, 'research'); await page.locator(`[data-rs="${p.id}"]`).click();
    await page.getByRole('button', { name: 'Reject: word count mismatch' }).click(); await page.getByLabel('Actual word count').fill('6200'); await expect(page.locator('[data-t="rej-go"]')).toHaveText('Reject paper'); await page.click('[data-t="rej-go"]'); await expect(page.locator('.modal')).toHaveCount(0);
    await page.click('.pill:has-text("All")'); const card = page.locator(`[data-rs="${p.id}"]`); await expect(card).toContainText('Rejected'); await expect(card).not.toContainText('h left');
    await card.click(); await expect(page.locator('.modal')).toContainText('found 6200'); await expect(page.locator('[data-t="rf-save"]')).toHaveCount(0);
    await page.goto(trackLink(p.id, p.token)); await expect(page.locator('#rs-result')).toContainText('We found 6200.'); await expect(page.locator('#rs-result')).not.toContainText(/refund|hours left/i);
  });
  test('research staff can reject free papers but not paid ones', async ({ page }) => {
    const p = await paper(); await rate(0); const f = await paper({ price: 0, phone: '9811100077' }); const tok = await mentorToken('sneha.pillai@example.com', 'team');
    await signIn(page.context(), { admin: tok }); await page.goto('/#/admin'); await page.reload(); const b = page.getByRole('button', { name: 'Reject: word count mismatch' });
    await page.click('[data-tab="research"]'); await page.locator(`[data-rs="${p.id}"]`).click(); await expect(page.locator('.modal')).toContainText('4,000 words at ₹15 per 100 words'); await expect(b).toHaveCount(0); await page.keyboard.press('Escape');
    await page.locator(`[data-rs="${f.id}"]`).click(); await expect(b).toBeVisible();
  });
  test('the booking detail shows the Zoom link row before the mentor adds a link', async ({ page, isMobile }) => {
    const mk = async phone => (await api('POST', '/api/bookings', student({ mentorId: 'm4', slot: await firstOpenSlot('m4'), phone }))).data.booking.id, id = await mk('9811133001');
    const open = async tab => { await page.goto('/#/admin'); await page.reload(); if (tab) await page.click(`[data-tab="${tab}"]`); await page.locator(isMobile ? '.m-card' : 'tr.click', { hasText: id }).first().click(); };
    await signIn(page.context(), { admin: own }); await open('bookings');
    await expect(page.locator('dl.kv').first()).toContainText('Zoom link'); await expect(page.locator('[data-t="bk-nozoom"]')).toHaveText('Not added yet by the mentor');
  });
});
