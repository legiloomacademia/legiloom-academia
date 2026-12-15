// Shared helpers for the Legiloom Academia Playwright suite.
import { expect } from '@playwright/test';
import { createHash, createHmac } from 'node:crypto';
import { SEED_VERSION } from '../functions/lib/seed.mjs';
export { demoToken } from '../functions/lib/seed.mjs';

export const BASE = `http://127.0.0.1:${process.env.PORT || 8788}`;
// Local demo owner login. Override with ADMIN_EMAIL / ADMIN_PASSWORD if your .dev.vars changes them.
export const ADMIN = { email: process.env.ADMIN_EMAIL || 'admin@demo.in', password: process.env.ADMIN_PASSWORD || 'Demo@2026' };

/** Named soft check: the test keeps going and the report lists every failed check by name. */
export function check(name, ok, info) {
  const detail = ok || info === undefined ? '' : ' | ' + (typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 300);
  expect.soft(!!ok, name + detail).toBe(true);
}

/** The demo student every booking and paper is made as, unless a test says otherwise. */
export const STUDENT = 'test.student@gmail.com';
const STUDENT_WRITES = /^\/api\/(bookings|research)(\/[^/]+\/retry|\/retry)?$/;
/** For core-level specs: the Authorization a student write carries. demo: the demo identity (demo-mode cores);
 * otherwise `Bearer test:<email>`, which testClerk() accepts (cores built with clerk: testClerk()). */
export const studentAuth = (method, path, who = STUDENT, demo = true) => (method === 'POST' && STUDENT_WRITES.test(path) ? 'Bearer ' + (demo ? 'demo:' : 'test:') + who : '');
/** A stand-in for Clerk in core-level specs outside demo mode: `Bearer test:<email>` is a signed-in user whose email is verified. */
export function testClerk(mode = 'clerk') {   // 'demo': a demo site with no Clerk keys, where the demo identity works
  const sub = email => 'user_' + Buffer.from(email).toString('hex');
  return {
    mode, key: 'pk_test_' + Buffer.from('test-app.clerk.accounts.dev$').toString('base64'),
    async verify(b) { const m = /^Bearer test:(.+@.+)$/.exec(b || ''); return m ? { sub: sub(m[1]), sid: 'sess_test' } : { status: 401, error: 'Please log in again.' }; },
    async user(id) { const email = Buffer.from(String(id).slice(5), 'hex').toString(); return { id, primary: email, emails: [email], name: '' }; },
    async remove() { return true; },
    async invite() { return { id: 'inv_test' }; },
    async closeInvites() { return true; }
  };
}

/** Calls the API directly, sending `token` as both session cookies. GET bodies become query strings.
 * `as`: the demo student (an email) sent as `Bearer demo:<email>`; false sends none. By default only the four student writes
 * (a booking, a paper and their payment retries) are sent as STUDENT, so lookups still test their access tokens.
 * Returns { status, data }, plus token: the session cookie the reply set, when it set one. */
export async function api(method, path, body, token, as) {
  let url = BASE + path;
  const opts = { method, headers: { 'content-type': 'application/json', origin: BASE } };
  if (token) opts.headers.cookie = `__Host-lg_admin=${token}; __Host-lg_mentor=${token}`;
  const who = as === undefined ? (method === 'POST' && STUDENT_WRITES.test(path) ? STUDENT : '') : as;
  if (who) opts.headers.authorization = 'Bearer demo:' + who;
  if (method === 'GET' && body) url += '?' + new URLSearchParams(body);
  else if (body) opts.body = JSON.stringify(body);
  const r = await fetch(url, opts);
  let data;
  try { data = await r.json(); } catch (e) { data = { raw: true }; }
  const set = r.headers.getSetCookie().map(c => c.split(';')[0]).find(c => /^__Host-lg_\w+=./.test(c));
  return set ? { status: r.status, data, token: set.slice(set.indexOf('=') + 1) } : { status: r.status, data };
}

/** The session token in a core reply's Set-Cookie values ('' when there is none). */
export const cookieToken = r => ((r.cookies || [])[0] || '').split(';')[0].split('=')[1] || '';

/** Signs a browser context in: adds the session cookies a login would set. */
export async function signIn(context, { admin, mentor } = {}) {
  // domain + path, not url: Chromium refuses a Secure cookie given an http:// url.
  const c = (name, value) => ({ name: '__Host-lg_' + name, value, domain: new URL(BASE).hostname, path: '/', httpOnly: true, secure: true, sameSite: 'Strict' });
  await context.addCookies([admin && c('admin', admin), mentor && c('mentor', mentor)].filter(Boolean));
}

/** The sess row key for a session token: its SHA-256 hex. The row never holds the token. */
export const sessKey = tok => createHash('sha256').update(tok).digest('hex');

export async function adminToken() {
  const r = await api('POST', '/api/admin/login', ADMIN);
  if (!r.token) throw new Error('Admin login failed. Set ADMIN_EMAIL / ADMIN_PASSWORD to match your local .dev.vars.');
  return r.token;
}

/** Restores the sample data. Returns a fresh owner token (the reset ends older sessions). */
export async function resetData() {
  await api('POST', '/api/admin/reset', {}, await adminToken());
  return adminToken();
}

/** Logs a mentor or team member in through Clerk's demo identity: `who` is their email, or a mentor's mobile number. Returns the session token. */
export async function mentorToken(who, kind = 'mentor') {
  let email = who;
  if (!String(who).includes('@')) email = (await api('GET', `/api/${kind}/demo-accounts`)).data.accounts.find(a => a.phone.replace(/\D/g, '').endsWith(String(who))).email;
  return (await api('POST', `/api/${kind}/clerk-login`, {}, '', email)).token;
}
/** The same for a core-level spec: logs in on `core` directly and returns the cookie token ('' when refused). */
export async function coreLogin(core, kind, email, ip = '1.1.1.1') {
  return cookieToken(await core.handle('POST', `/api/${kind}/clerk-login`, {}, ip, {}, undefined, 'Bearer demo:' + email));
}

/** A complete, valid booking for the API. Pass fields to override, e.g. student({ mentorId: 'm4', phone: '9811150000' }). */
export function student(x) {
  return Object.assign({ name: 'Test Student', phone: '9811100099', email: 'test.student@gmail.com', college: 'ILS Law College, Pune', degree: 'BA LLB', sem: '7', lang: 'English',
    doubt: 'How should I plan my preparation alongside final year exams?', challenge: '', duration: 20, agree: true, adult: true }, x || {});
}
/** A complete, valid research submission (add the spam-check answer with challenge()). */
export function paperBody(x) {
  return Object.assign({ name: 'QA Student', phone: '9811100001', email: 'qa.student@gmail.com', college: 'ILS Law College, Pune', title: 'Test paper on arbitration in India', ptype: 'Journal article', service: 'check', agree: true, adult: true }, x || {});
}

/** Answers the "a + b" spam check that public forms ask for. */
export async function challenge() {
  const r = (await api('GET', '/api/challenge')).data;
  const [a, b] = r.q.match(/\d+/g).map(Number);
  return { chalId: r.id, chalAns: String(a + b) };
}

/** The page address a student's access link opens: the token stays in the fragment. */
export const trackLink = (id, token) => `/#track?id=${id}&t=${token}`;

export async function firstOpenSlot(mentorId) {
  const r = await api('GET', '/api/slots', { mentor: mentorId });
  return r.data.days.flatMap(d => d.slots).find(s => s.state === 'open').key;
}

/** Logs in to the mentor portal through the UI: picking a demo account signs in as it (demo sign-in) and opens the portal. */
export async function mentorLoginUI(page, nameContains) {
  await page.goto('/#/mentor');
  await page.waitForSelector('main select option:nth-child(2)', { state: 'attached' });
  const v = await page.$$eval('main select option', (o, w) => (o.find(x => x.textContent.includes(w)) || {}).value, nameContains);
  await page.selectOption('main select', v);
  await page.waitForSelector('.row');
}

/** Signs the page in as a student with the demo identity, before its first load. Call before page.goto.
 * Once per tab: the tab keeps the sign-in across reloads itself, and a Log out (which reloads the page) must stay logged out. */
export async function signInAs(page, email = STUDENT) {
  await page.addInitScript(e => { try { if (sessionStorage.getItem('lg_seeded')) return; sessionStorage.setItem('lg_seeded', '1'); sessionStorage.setItem('lg_demo', e); localStorage.setItem('lg_auth', '1'); } catch (x) {} }, email);
}

/** True when the toast shows text matching `re` within 5 s. */
export async function toastHas(page, re) {
  try {
    await page.waitForFunction(src => { const t = document.querySelector('.toast'); return t && new RegExp(src, 'i').test(t.textContent); }, re.source, { timeout: 5000 });
    return true;
  } catch (e) { return false; }
}

/** Fills a spam-check input by reading the "a + b" question next to it. */
export async function solveChallenge(page, selector) {
  await page.waitForFunction(sel => /\d+ \+ \d+/.test(document.querySelector(sel).parentElement.textContent), selector);
  const label = await page.locator(selector).locator('xpath=..').textContent();
  const m = label.match(/(\d+)\s*\+\s*(\d+)/);
  await page.fill(selector, String(+m[1] + +m[2]));
}

/** Call-recording wording (Task 26B: the client dropped recording). Business "records", "record-keeping" Privacy 10's "recording of a minor's personal information" and Terms 9's ban on participants recording are fine. */
export const RECORDING_WORDS = /\brecord(ing|ings|ed)?\b(?!-keeping| of a minor's personal information|, reproduce, distribute or publish a session)/i;

/** Collects page errors and console errors (ignoring blocked web fonts and expected 400s). */
export function watchErrors(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL|fonts|status of 400|ERR_PROXY|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push(m.text()); });
  return errors;
}

// Call at the top of a spec file to limit it to one project.
export const onlyDesktop = (test) => test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project');
export const onlyPhone = (test) => test.skip(({ isMobile }) => !isMobile, 'Phone-only checks');

/** Env that turns demo mode on: it counts only with a local or staging SITE_URL. */
export const DEMO_ENV = { DEMO_MODE: 'true', SITE_URL: 'http://localhost' };
/** The store row (spread into put) that says the sample data is loaded, so a demo-mode core keeps the test's own rows. */
export const SEEDED = ['meta', 'seed', { at: 1, v: SEED_VERSION }];

/** Env that turns real email on. Made-up values: every test that uses it also stubs fetch. */
export const MAIL_ENV = { BREVO_API_KEY: 'brevo-key-test-only', MAIL_FROM_NAME: 'Legiloom Academia', MAIL_FROM_EMAIL: 'from@example.com', MAIL_REPLY_TO: 'help@example.com' };

/** Replaces fetch while fn(calls) runs. reply(call) returns the Response or throws; by default Brevo accepts. */
export async function withMailApi(fn, reply = () => new Response('{"messageId":"<1@example.com>"}', { status: 201 })) {
  const real = globalThis.fetch; const calls = [];
  globalThis.fetch = async (url, init) => { const c = { url: String(url), init, body: JSON.parse(init.body) }; calls.push(c); return reply(c); };
  try { return await fn(calls); } finally { globalThis.fetch = real; }
}

/** Env that turns Razorpay on. Made-up values: every test that uses them also passes fakeRazorpay() or stubs fetch. */
export const PAY_TEST = { RAZORPAY_KEY_ID: 'rzp_test_FAKEKEYFORTEST', RAZORPAY_KEY_SECRET: 'fake-key-secret-tests-only', RAZORPAY_WEBHOOK_SECRET: 'fake-webhook-secret-tests-only' };
export const PAY_LIVE = { ...PAY_TEST, RAZORPAY_KEY_ID: 'rzp_live_FAKEKEYFORTEST' };
const sign = (secret, data) => createHmac('sha256', secret).update(data).digest('hex');
/** What Razorpay Checkout hands the page after a payment. */
export const paidReply = (orderId, paymentId, secret = PAY_TEST.RAZORPAY_KEY_SECRET) => ({ razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: sign(secret, orderId + '|' + paymentId) });
/** The signature header of a webhook body. */
export const hookSign = (raw, secret = PAY_TEST.RAZORPAY_WEBHOOK_SECRET) => sign(secret, raw);

/** Stands in for functions/lib/razorpay.mjs. pay() adds a captured payment; calls lists what the site asked for. */
export function fakeRazorpay() {
  const f = { calls: [], payments: {}, refundStatus: 'pending', fail: null, n: 0,
    pay(orderId, x) { const o = f.orders[orderId]; const p = { id: 'pay_FAKE' + String(++f.n).padStart(8, '0'), order_id: orderId, amount: o.amount, currency: o.currency, status: 'captured', captured: true, created_at: Math.floor(Date.now() / 1000), ...x }; f.payments[p.id] = p; return p; },
    orders: {},
    async order(o) { f.calls.push(['order', o]); if (f.fail) throw f.fail; const id = 'order_FAKE' + String(++f.n).padStart(8, '0'); return (f.orders[id] = { id, amount: o.amount, currency: o.currency, status: 'created' }); },
    async payment(id) { f.calls.push(['payment', id]); if (f.fail) throw f.fail; return f.payments[id]; },
    async orderPayments(id) { f.calls.push(['orderPayments', id]); if (f.fail) throw f.fail; return Object.values(f.payments).filter(p => p.order_id === id); },
    async refund(id, amount, key) { f.calls.push(['refund', id, amount, key]); if (f.fail) throw f.fail; return { id: 'rfnd_FAKE' + String(++f.n).padStart(8, '0'), payment_id: id, amount, status: f.refundStatus }; },
  };
  return f;
}
