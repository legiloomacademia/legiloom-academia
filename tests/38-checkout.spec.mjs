// Task 29, the page: Razorpay Checkout, its failed, closed and waiting screens, the tracking states and the owner's Transactions view.
// The browser talks to a core in this process (test keys, real SQL), and a stand-in replaces checkout.js, so nothing reaches Razorpay.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import { createCore } from '../functions/lib/core.mjs';
import { d1Store } from '../functions/lib/store.mjs';
import { HOURS } from '../public/config.mjs';
import { slotMs } from '../public/time.mjs';
import { sqliteD1 } from './sqlite-d1.mjs';
import { DEMO_ENV, SEEDED, PAY_TEST, paidReply, hookSign, fakeRazorpay, sessKey, signIn, student, paperBody, solveChallenge, trackLink, watchErrors, toastHas, studentAuth, signInAs } from './helpers.mjs';

const avail = [0, 1, 2, 3, 4, 5, 6].flatMap(d => HOURS.map(h => d + '-' + h));
const PDF = { name: 'paper.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 ' + 'x'.repeat(400)) };
const CHECKOUT = 'https://checkout.razorpay.com/v1/checkout.js';
const STAND_IN = 'window.rzOpened=0;window.Razorpay=class{constructor(o){this.o=o;this.h={};window.rz=this}on(e,f){this.h[e]=f}open(){window.rzOpened++}};';

async function site(page, { checkout = r => r.fulfill({ contentType: 'text/javascript', body: STAND_IN }) } = {}) {
  await signInAs(page);   // the same student s.book() and s.paper() send as, so retries and My bookings match
  const store = d1Store(sqliteD1()), rz = fakeRazorpay(), env = { SESSION_PEPPER: 'test-only', ...DEMO_ENV, ...PAY_TEST };
  const core = createCore({ store, env, razorpay: rz });
  await store.put(...SEEDED);
  await store.put('mentor', 'm1', { id: 'm1', name: 'Asha Rao', cat: 'judiciary', active: true, fees: { p10: 0, p20: 349 }, avail, email: 'asha@example.com', phone: '9811100001', role: '', exp: '', about: '', langs: 'English' });
  await store.put('staff', 's2', { id: 's2', name: 'Desk', email: 's2@example.com', active: true, perms: ['bookings', 'transactions'] });
  for (const [tok, role, sub] of [['own', 'owner', 'x'], ['desk', 'staff', 's2']]) await store.put('sess', sessKey(tok), { role, sub, exp: Date.now() + 4e10 });
  const call = (m, p, body, tok = '') => core.handle(m, p, body || {}, '1.1.1.1', { admin: tok, mentor: '' }, undefined, studentAuth(m, p));
  await page.route('**/api/**', async route => {
    const q = route.request(), u = new URL(q.url()), jar = await q.headerValue('cookie') || '';
    const r = await core.handle(q.method(), u.pathname, q.method() === 'GET' ? Object.fromEntries(u.searchParams) : q.postDataJSON() || {}, '1.1.1.1', { admin: (jar.match(/__Host-lg_admin=([^;]+)/) || [])[1] || '', mentor: '' }, undefined, await q.headerValue('authorization') || '');
    await route.fulfill({ status: r.status, json: r.data }).catch(() => {});   // the page may be gone
  });
  await page.route(CHECKOUT, checkout);
  const slots = (await call('GET', '/api/slots', { mentor: 'm1' })).data.days.flatMap(d => d.slots).filter(s => s.state === 'open' && slotMs(s.key) > Date.now() + 30 * 3600000).map(s => s.key);
  let n = 0;
  return {
    store, rz, call, slots,
    book: async x => (await call('POST', '/api/bookings', student({ mentorId: 'm1', slot: slots[0], phone: '98111' + (10000 + n++), ...x }))).data,
    paper: async x => { const c = (await call('GET', '/api/challenge')).data, [a, b] = c.q.match(/\d+/g).map(Number); return (await call('POST', '/api/research', paperBody({ file: { name: 'p.pdf', data: PDF.buffer.toString('base64') }, chalId: c.id, chalAns: String(a + b), ...x }))).data; },
    hook(event, payload) { const raw = JSON.stringify({ event, payload: Object.fromEntries(Object.entries(payload).map(([k, entity]) => [k, { entity }])) }); return core.webhook(new TextEncoder().encode(raw), hookSign(raw), 'evt_' + ++n); },
    paid(orderId) { return this.hook('payment.captured', { payment: rz.pay(orderId) }); },
  };
}
async function fillBooking(page) {
  await page.goto('/'); await page.click('.b-tabs button:has-text("Judiciary")');
  await page.locator('#book article button:text-is("Book")').click(); await page.click('[data-t="dur-20"]');
  await page.locator('#book button.chip').filter({ hasText: /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)/ }).nth(2).click();   // a whole day: tomorrow may have few times left
  await page.locator('#book button.chip[aria-label]:not([disabled])').nth(3).click();
  for (const [k, v] of Object.entries({ name: 'Riya Sharma', phone: '9811190012', college: 'ILS Law College, Pune', doubt: 'How should I plan judiciary preparation with my final year exams?' })) await page.fill(`#book [data-t="${k}"]`, v);
  await page.selectOption('[data-t="degree"]', 'BA LLB'); await page.selectOption('[data-t="sem"]', '7');
  await page.check('[data-t="f-adult-yes"]'); await page.check('[data-t="agree"]');
}
async function fillPaper(page) {
  await page.goto('/'); await page.click('[data-t="rs-open"]');
  for (const [k, v] of Object.entries({ name: 'Arjun Rao', mobile: '9822022222', title: 'Arbitrability of IP disputes in India', college: 'Symbiosis Law School' })) await page.fill(`[data-t="rs-${k}"]`, v);
  await page.setInputFiles('[data-t="rs-file"]', PDF); await page.check('[data-t="rs-adult-yes"]'); await page.check('[data-t="rs-agree"]');
  await solveChallenge(page, '[data-t="rs-chal"]');
}
const opened = (page, n = 1) => page.waitForFunction(k => window.rzOpened === k, n);
const orderOf = page => page.evaluate(() => window.rz.o.order_id);
// What Razorpay's window does: hand over a success, report a failure (and close), or be closed by the student.
const succeed = (page, reply) => page.evaluate(r => { window.rz.o.handler(r); }, reply);
const decline = page => page.evaluate(() => { window.rz.h['payment.failed']({ error: { description: 'declined' } }); window.rz.o.modal.ondismiss(); });
const dismiss = page => page.evaluate(() => { window.rz.o.modal.ondismiss(); });
const noOverflow = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

test('a booking is paid through Checkout, and the page shows Paid only after the server confirmed it', async ({ page }) => {
  const errors = watchErrors(page), s = await site(page);
  await fillBooking(page);
  await page.click('[data-t="pay"]'); await opened(page);
  await expect(page.locator('#book [data-t="px-open"]')).toContainText('Razorpay window');
  const o = await page.evaluate(() => JSON.parse(JSON.stringify(window.rz.o)));
  expect(o).toMatchObject({ key: PAY_TEST.RAZORPAY_KEY_ID, amount: 34900, currency: 'INR', name: 'Legiloom Academia', retry: { enabled: false }, prefill: { name: 'Riya Sharma', email: 'test.student@gmail.com', contact: '+919811190012' } });
  expect(JSON.stringify(o)).not.toContain(PAY_TEST.RAZORPAY_KEY_SECRET);
  const p = s.rz.pay(o.order_id);
  await succeed(page, paidReply(o.order_id, p.id));
  await expect(page.locator('#book')).toContainText('Paid! Your request is with Asha Rao');
  await expect(page.locator('#book [data-t="my-link"]')).toHaveValue(/#track\?id=BK-\d+&t=[\w-]{22}$/);
  expect((await s.store.all('booking'))[0]).toMatchObject({ payment_status: 'paid', amount_received_paise: 34900, pid: p.id });
  expect(await page.content()).not.toContain(p.id);
  expect(errors).toEqual([]);
});

test('a forged success from the browser does not confirm anything', async ({ page }) => {
  const s = await site(page); await fillBooking(page);
  await page.click('[data-t="pay"]'); await opened(page);
  const id = await orderOf(page);
  await succeed(page, paidReply(id, s.rz.pay(id).id, 'another-secret'));
  await expect(page.locator('#book [data-t="px-waiting"]')).toContainText('We could not confirm this payment');
  await expect(page.locator('#book')).not.toContainText('Paid!');
  expect((await s.store.all('booking'))[0].payment_status).toBe('pending');
});

test('a declined payment offers another try on the same order, and the second try books the time', async ({ page }) => {
  const s = await site(page); await fillBooking(page);
  await page.click('[data-t="pay"]'); await opened(page);
  const first = await orderOf(page);
  await decline(page);
  const box = page.locator('#book [data-t="px-failed"]');
  await expect(box).toContainText("Payment didn't go through"); await noOverflow(page);
  await box.locator('button:has-text("Try again")').click(); await opened(page, 2);
  expect(await orderOf(page)).toBe(first);
  await succeed(page, paidReply(first, s.rz.pay(first).id));
  await expect(page.locator('#book')).toContainText('Paid!');
  expect(await s.store.all('booking')).toHaveLength(1);
});

test('closing the window says nothing is booked; a payment that still arrives shows up by itself', async ({ page }) => {
  const s = await site(page); await fillBooking(page);
  await page.click('[data-t="pay"]'); await opened(page);
  const id = await orderOf(page); await dismiss(page);
  await expect(page.locator('#book [data-t="px-failed"]')).toContainText('You closed the payment window');
  await s.paid(id);
  await expect(page.locator('#book')).toContainText('Paid!', { timeout: 10000 });
});

test('paid, but Razorpay is slow: the page waits, says not to pay again, and confirms when the webhook comes', async ({ page }) => {
  const s = await site(page); await fillBooking(page);
  await page.click('[data-t="pay"]'); await opened(page);
  const id = await orderOf(page), p = s.rz.pay(id, { status: 'authorized' });
  await succeed(page, paidReply(id, p.id));
  const box = page.locator('#book [data-t="px-waiting"]');
  await expect(box).toContainText('Waiting for confirmation'); await expect(box).toContainText('Do not pay again'); await noOverflow(page);
  await expect(box.locator('button:has-text("Try again")')).toHaveCount(0);
  // the hold ends before Razorpay confirms: the page must not call this payment failed
  const b = (await s.store.all('booking'))[0]; await s.store.put('booking', b.id, { ...b, pay: 'failed', payment_status: 'expired' });
  await page.waitForResponse(/bookings\/lookup/); await page.waitForResponse(/bookings\/lookup/); await expect(box).toBeVisible();
  await s.hook('payment.captured', { payment: { ...p, status: 'captured' } });
  await expect(page.locator('#book')).toContainText('Paid!', { timeout: 10000 });
});

test('Checkout cannot load: the page says so and the next try works', async ({ page }) => {
  let down = true;
  await site(page, { checkout: r => (down ? r.abort() : r.fulfill({ contentType: 'text/javascript', body: STAND_IN })) });
  await fillBooking(page); await page.click('[data-t="pay"]');
  const box = page.locator('#book [data-t="px-failed"]');
  await expect(box).toContainText('The payment window did not open');
  down = false; await box.locator('button:has-text("Try again")').click(); await opened(page);
});

test('trying again after the time went to someone else goes back to the form, with what was typed', async ({ page }) => {
  const s = await site(page); await fillBooking(page);
  await page.click('[data-t="pay"]'); await opened(page); await decline(page);
  const b = (await s.store.all('booking'))[0];
  await s.store.slotRelease(b.id); expect((await s.book({ slot: b.slot })).order).toBeTruthy();
  await page.click('#book [data-t="px-failed"] button:has-text("Try again")');
  await expect(page.locator('#book .err')).toContainText('no longer free');
  await expect(page.locator('#book [data-t="name"]')).toHaveValue('Riya Sharma');
  await expect(page.locator('[data-t="pay"]')).toBeDisabled();
});

test('a late payment opens the tracking page with new times, and picking one sends it to the mentor', async ({ page }) => {
  const s = await site(page); await fillBooking(page);
  await page.click('[data-t="pay"]'); await opened(page);
  const id = await orderOf(page), b = (await s.store.all('booking'))[0];
  await dismiss(page); await s.store.slotRelease(b.id); await s.book({ slot: b.slot });
  await s.paid(id);
  const box = page.locator('[data-t="trk-res"]');
  await expect(box).toContainText('We received your payment', { timeout: 10000 });
  await expect(box).toContainText('that time was no longer free'); await expect(box).not.toContainText("can't make the original time");
  await box.locator('.chip').first().click();
  await expect(box).toContainText('Waiting for mentor to confirm'); expect(await toastHas(page, /Asha Rao will confirm/)).toBe(true);
  expect(await s.store.get('booking', b.id)).toMatchObject({ status: 'await', payment_status: 'paid' });
});

test('tracking shows the true payment state and lets the student pay from there', async ({ page }) => {
  const s = await site(page), r = await s.book();
  await page.goto(trackLink(r.booking.id, r.accessToken));
  const box = page.locator('[data-t="trk-res"]');
  await expect(box).toContainText('Waiting for payment'); await expect(box).not.toContainText('did not go through');
  const b = await s.store.get('booking', r.booking.id);
  await s.store.put('booking', b.id, { ...b, pay: 'failed', payment_status: 'expired' }); await page.reload();
  await expect(box).toContainText('not finished within 10 minutes');
  await box.locator('button:has-text("Pay ₹349 now")').click(); await opened(page);
  expect(await orderOf(page)).toBe(r.order.id);
  await succeed(page, paidReply(r.order.id, s.rz.pay(r.order.id).id));
  await expect(box).toContainText('Waiting for mentor to confirm'); await noOverflow(page);
});

test('a paper: declined, paid on the second try, and the result card follows', async ({ page }) => {
  const s = await site(page); await fillPaper(page);
  await expect(page.locator('#rs-form')).toContainText('Test payment: no money is taken');
  await page.click('[data-t="rs-pay"]'); await opened(page);
  await expect(page.locator('#rs-form [data-t="px-open"]')).toContainText('Razorpay window');
  expect(await page.evaluate(() => window.rz.o.amount)).toBe(14900);
  const id = await orderOf(page); await decline(page);
  await expect(page.locator('#rs-form')).toContainText("Payment didn't go through");
  await page.click('#rs-form button:has-text("Try payment again")'); await opened(page, 2);
  await succeed(page, paidReply(id, s.rz.pay(id).id));
  await expect(page.locator('#rs-form .okbox')).toContainText('Submitted! Your ID is RS-');
  await page.click('#rs-form button:has-text("Track this submission")');
  await expect(page.locator('#rs-result')).toContainText('hours left');
});

test('a paper tracked before it is paid shows no due date, and can be paid there', async ({ page }) => {
  const s = await site(page), r = await s.paper();
  await page.goto(trackLink(r.submission.id, r.accessToken));
  const card = page.locator('#rs-result');
  await expect(card).toContainText('Waiting for payment'); await expect(card).not.toContainText('hours left');
  await card.locator('button:has-text("Pay ₹149 now")').click(); await opened(page);
  await succeed(page, paidReply(r.order.id, s.rz.pay(r.order.id).id));
  await expect(card).toContainText('hours left');
});

// Razorpay tells the server about a failed payment while the student is still on the page, and the server deletes the file.
const failOn = (s, id) => s.hook('payment.failed', { payment: s.rz.pay(id, { status: 'failed', captured: false }) });
test('a paper declined and then paid on the same page: the page sends the deleted file again by itself', async ({ page }) => {
  const s = await site(page); await fillPaper(page);
  await page.click('[data-t="rs-pay"]'); await opened(page); const id = await orderOf(page);
  await failOn(s, id); await decline(page); expect((await s.store.all('file'))).toHaveLength(0);
  const box = page.locator('#rs-form [data-t="px-failed"]');
  await expect(box.locator('button:has-text("Copy tracking link")')).toBeVisible(); await noOverflow(page);
  await box.locator('button:has-text("Try payment again")').click(); await opened(page, 2);
  await succeed(page, paidReply(id, s.rz.pay(id).id));
  await expect(page.locator('#rs-form .okbox')).toContainText('Submitted! Your ID is RS-');
  await expect.poll(async () => (await s.store.all('research'))[0].file?.name).toBe('paper.pdf');
  await expect(page.locator('#rs-form .okbox')).not.toContainText('attach your file again');
});
for (const kind of ['a booking', 'a paper']) test(`${kind} that was not paid: the tracking page says so, takes the payment, then asks for the deleted file`, async ({ page }) => {
  const s = await site(page), bk = kind === 'a booking'; const m = await s.store.get('mentor', 'm1'); await s.store.put('mentor', 'm1', { ...m, cat: 'research' });
  const r = bk ? await s.book({ paper: { name: 'draft.pdf', data: PDF.buffer.toString('base64') } }) : await s.paper(), rec = r.booking || r.submission;
  await failOn(s, r.order.id);
  await page.goto(trackLink(rec.id, r.accessToken));
  const card = page.locator(bk ? '[data-t="trk-res"]' : '#rs-result'), again = card.locator('[data-t="file-again"]');
  await expect(card).toContainText('Payment not completed'); await expect(card).toContainText('try again'); await expect(again).toHaveCount(0);
  await card.locator('button:has-text("Pay ₹")').click(); await opened(page);
  await succeed(page, paidReply(r.order.id, s.rz.pay(r.order.id).id));
  await expect(again).toContainText(bk ? 'draft.pdf' : 'p.pdf'); await expect(card).not.toContainText('hours left'); await noOverflow(page);
  await page.waitForTimeout(400);   // the card fades in
  expect((await new AxeBuilder({ page }).include(bk ? '[data-t="trk-res"]' : '#rs-result').analyze()).violations.map(v => v.id)).toEqual([]);
  await again.locator('input[type="file"]').setInputFiles(PDF); await again.locator('button').click();
  await expect(again).toHaveCount(0); if (!bk) await expect(card).toContainText('hours left');
  const d = await s.store.get(bk ? 'booking' : 'research', rec.id); expect((d.paper || d.file).name).toBe('paper.pdf');
});
test('the research desk opens a paper whose file was deleted', async ({ page, context }) => {
  const s = await site(page), r = await s.paper(); await failOn(s, r.order.id); await signIn(context, { admin: 'own' });
  const errors = watchErrors(page); await page.goto('/#/admin'); await page.click('[data-tab="research"]'); await page.click('button:has-text("Unpaid")');
  await page.locator(`text=${r.submission.id}`).first().click();
  await expect(page.locator('[role="dialog"]')).toContainText('No file'); expect(errors).toEqual([]);
});

test('students see a refund as started, then as done', async ({ page }) => {
  const s = await site(page), r = await s.book(), q = await s.paper();
  for (const x of [r, q]) await s.paid(x.order.id);
  for (const [kind, id] of [['bookings', r.booking.id], ['research', q.submission.id]]) expect((await s.call('POST', `/api/admin/${kind}/${id}/action`, { action: 'refund' }, 'own')).status).toBe(200);
  for (const [tbl, x, rec, where] of [['booking', r, r.booking, '[data-t="trk-res"]'], ['research', q, q.submission, '#rs-result']]) {
    await page.goto('about:blank'); await page.goto(trackLink(rec.id, x.accessToken));
    await expect(page.locator(where)).toContainText('Refund started'); await expect(page.locator(where)).toContainText('5 to 7 working days');
    const d = await s.store.get(tbl, rec.id);
    await s.hook('refund.processed', { payment: s.rz.payments[d.pid], refund: { id: d.refund.id, payment_id: d.pid, amount: d.amount_received_paise } });
    await page.reload();
    await expect(page.locator(where)).toContainText('refunded'); await expect(page.locator(where)).not.toContainText('Refund started');
  }
});

test('a session length without a fee cannot be chosen once real payments are on', async ({ page }) => {
  await site(page); await page.goto('/'); await page.click('.b-tabs button:has-text("Judiciary")');
  await expect(page.locator('#book article')).not.toContainText(/free/i);
  await page.locator('#book article button:text-is("Book")').click();
  await expect(page.locator('[data-t="dur-10"]')).toBeDisabled(); await expect(page.locator('[data-t="dur-10"]')).toContainText('Not set yet');
  await expect(page.locator('[data-t="dur-20"]')).toBeEnabled();
});

// ---- admin ----
// Two paid records and one that needs a new time. The first student's name is a spreadsheet formula.
async function ledger(page) {
  const s = await site(page);
  const a = await s.book({ name: 'Riya Shah' }), late = await s.book({ name: 'Dev Patel', slot: s.slots[2] }), q = await s.paper();
  await s.paid(a.order.id); await s.paid(q.order.id);
  const d = await s.store.get('booking', late.booking.id); await s.store.slotRelease(d.id);
  await s.book({ slot: d.slot }); await s.paid(late.order.id);
  return { s, a: a.booking.id, late: late.booking.id, q: q.submission.id };
}
test('the owner sees every transaction, and refunds one after a confirm step', async ({ page, context }) => {
  const { s, a, late, q } = await ledger(page); await signIn(context, { admin: 'own' });
  await page.goto('/#/admin'); await page.click('[data-tab="tx"]');
  await expect(page.locator('[data-tab="tx"]')).toContainText('Transactions');
  const row = id => page.locator(`[data-tx="${id}"]`);
  for (const id of [a, late, q]) await expect(row(id)).toHaveCount(1);
  const pid = (await s.store.get('booking', a)).pid;
  await expect(row(a)).toContainText('Session'); await expect(row(a)).toContainText('₹349'); await expect(row(a)).toContainText(pid); await expect(row(q)).toContainText('Paper');
  const queue = page.locator('[data-t="tx-queue"]');
  await expect(queue).toContainText(late); await expect(queue).toContainText('needs new time'); await expect(queue).not.toContainText(a);
  await expect(queue.locator('button:has-text("Refund ₹349")')).toBeVisible(); await noOverflow(page);

  await row(a).locator('button:has-text("Refund ₹349")').click();
  const dlg = page.locator('[role="dialog"]');
  await expect(dlg).toContainText('Riya Shah'); expect(s.rz.calls.filter(c => c[0] === 'refund')).toHaveLength(0);
  await page.keyboard.press('Escape'); await expect(dlg).toHaveCount(0); expect(s.rz.calls.filter(c => c[0] === 'refund')).toHaveLength(0);
  await row(a).locator('button:has-text("Refund ₹349")').click(); await dlg.locator('[data-t="refund-go"]').click();
  await expect(row(a)).toContainText('Refund started'); await expect(dlg).toHaveCount(0);
  expect(s.rz.calls.filter(c => c[0] === 'refund').map(c => c.slice(1, 3))).toEqual([[pid, 34900]]);
  await expect(row(a).locator('button:has-text("Refund")')).toHaveCount(0);
});
test('a refund that Razorpay refuses keeps the dialog open and says why', async ({ page, context }) => {
  const { s, a } = await ledger(page); await signIn(context, { admin: 'own' });
  await page.goto('/#/admin'); await page.click('[data-tab="tx"]');
  await page.click(`[data-tx="${a}"] button:has-text("Refund ₹349")`);
  s.rz.fail = Object.assign(new Error('no'), { status: 400, description: 'Your account does not have enough balance.' });
  await page.click('[data-t="refund-go"]');
  await expect(page.locator('[role="dialog"] [role="alert"]')).toContainText('enough balance');
  expect((await s.store.get('booking', a)).payment_status).toBe('paid');
});
test('the CSV has every transaction and keeps formulas as text', async ({ page, context }) => {
  const { s, a, q } = await ledger(page);
  await s.store.put('booking', a, { ...(await s.store.get('booking', a)), student: '=HYPERLINK("http://x")' });
  await signIn(context, { admin: 'own' }); await page.goto('/#/admin'); await page.click('[data-tab="tx"]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Export CSV")')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`); expect(csv).not.toContain('"=HYPERLINK');
  expect(csv).toContain(q); expect(csv).toContain((await s.store.get('booking', a)).pid);
});
test('staff without the owner login get the calling list, but no transactions, payment ids or refund button', async ({ page, context }) => {
  const { s, a, late } = await ledger(page); const f = await s.book({ name: 'Unpaid Student', slot: s.slots.at(-1) });   // the late payer holds the 4 earliest free times
  expect(f.order).toBeTruthy();
  await signIn(context, { admin: 'desk' }); await page.goto('/#/admin');
  await expect(page.locator('[data-tab="tx"]')).toContainText('Failed payments');
  await page.click('[data-tab="tx"]');
  await expect(page.locator('main')).toContainText('Unpaid Student'); await expect(page.locator('[data-tx], [data-t="tx-queue"]')).toHaveCount(0);
  await page.click('[data-tab="bookings"]');
  for (const id of [a, late]) { await page.locator(`text=${id}`).first().click(); await expect(page.locator('button:has-text("Refund")')).toHaveCount(0); if (await page.locator('.sheet-back').count()) await page.click('.sheet-back'); }
  expect(await page.content()).not.toMatch(/pay_FAKE|order_FAKE/);
});
test('the new screens have no accessibility violations', async ({ page, context }) => {
  const scan = async name => {
    await page.waitForTimeout(400);   // the cards fade in
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    expect(r.violations.map(v => v.id + ': ' + v.nodes.map(x => x.target.join(' ')).join(' ; ')), name).toEqual([]);
  };
  const { s, a } = await ledger(page);
  await fillBooking(page); await page.click('[data-t="pay"]'); await opened(page); await scan('paying');
  const id = await orderOf(page); await decline(page); await scan('failed');
  await page.click('#book [data-t="px-failed"] button:has-text("Try again")'); await opened(page, 2);
  await succeed(page, paidReply(id, s.rz.pay(id, { status: 'authorized' }).id)); await expect(page.locator('[data-t="px-waiting"]')).toBeVisible(); await scan('waiting');
  await page.goto('about:blank');   // only a new load reads the sign-in
  await signIn(context, { admin: 'own' }); await page.goto('/#/admin'); await page.click('[data-tab="tx"]'); await expect(page.locator('[data-t="tx-queue"]')).toBeVisible(); await scan('transactions');
  await page.click(`[data-tx="${a}"] button:has-text("Refund ₹349")`); await scan('refund dialog');
});
test('paying from the tracking page also says when Checkout does not load, or when the server refuses the confirmation', async ({ page }) => {
  let down = true;
  const s = await site(page, { checkout: r => (down ? r.abort() : r.fulfill({ contentType: 'text/javascript', body: STAND_IN })) });
  const r = await s.book(); await page.goto(trackLink(r.booking.id, r.accessToken));
  const pay = page.locator('[data-t="trk-res"] button:has-text("Pay ₹349 now")'), err = page.locator('#track .err');
  await pay.click(); await expect(err).toContainText('The payment window did not open');
  down = false; await pay.click(); await opened(page); await expect(err).toHaveCount(0);
  await succeed(page, paidReply(r.order.id, s.rz.pay(r.order.id).id, 'another-secret'));
  await expect(err).toContainText('We could not confirm this payment');
});
