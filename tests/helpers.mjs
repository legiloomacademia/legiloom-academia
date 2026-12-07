// Shared helpers for the Legiloom Academia Playwright suite.
import { expect } from '@playwright/test';
import { createHash } from 'node:crypto';

export const BASE = `http://127.0.0.1:${process.env.PORT || 8788}`;
// Local demo owner login. Override with ADMIN_EMAIL / ADMIN_PASSWORD if your .dev.vars changes them.
export const ADMIN = { email: process.env.ADMIN_EMAIL || 'admin@demo.in', password: process.env.ADMIN_PASSWORD || 'Demo@2026' };

/** Named soft check: the test keeps going and the report lists every failed check by name. */
export function check(name, ok, info) {
  const detail = ok || info === undefined ? '' : ' | ' + (typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 300);
  expect.soft(!!ok, name + detail).toBe(true);
}

/** Calls the API directly. GET bodies become query strings. Returns { status, data }. */
export async function api(method, path, body, token) {
  let url = BASE + path;
  const opts = { method, headers: { 'content-type': 'application/json', origin: BASE } };
  if (token) opts.headers.authorization = 'Bearer ' + token;
  if (method === 'GET' && body) url += '?' + new URLSearchParams(body);
  else if (body) opts.body = JSON.stringify(body);
  const r = await fetch(url, opts);
  let data;
  try { data = await r.json(); } catch (e) { data = { raw: true }; }
  return { status: r.status, data };
}

/** The sess row key for a session token: its SHA-256 hex. The row never holds the token. */
export const sessKey = tok => createHash('sha256').update(tok).digest('hex');

export async function adminToken() {
  const r = await api('POST', '/api/admin/login', ADMIN);
  if (!r.data.token) throw new Error('Admin login failed. Set ADMIN_EMAIL / ADMIN_PASSWORD to match your local .dev.vars.');
  return r.data.token;
}

/** Restores the sample data. Returns a fresh owner token (the reset ends older sessions). */
export async function resetData() {
  await api('POST', '/api/admin/reset', {}, await adminToken());
  return adminToken();
}

export async function mentorToken(phone) {
  const o = await api('POST', '/api/mentor/otp', { phone });
  return (await api('POST', '/api/mentor/login', { phone, code: o.data.demoCode })).data.token;
}

/** A complete, valid booking for the API. Pass fields to override, e.g. student({ mentorId: 'm4', phone: '9811150000' }). */
export function student(x) {
  return Object.assign({ name: 'Test Student', phone: '9811100099', email: 'test.student@gmail.com', college: 'ILS Law College, Pune', degree: 'BA LLB', sem: '7', lang: 'English',
    doubt: 'How should I plan my preparation alongside final year exams?', challenge: '', duration: 20, agree: true }, x || {});
}
/** A complete, valid research submission (add the spam-check answer with challenge()). */
export function paperBody(x) {
  return Object.assign({ name: 'QA Student', phone: '9811100001', email: 'qa.student@gmail.com', college: 'ILS Law College, Pune', title: 'Test paper on arbitration in India', ptype: 'Journal article', service: 'check', agree: true }, x || {});
}

/** Answers the "a + b" spam check that public forms ask for. */
export async function challenge() {
  const r = (await api('GET', '/api/challenge')).data;
  const [a, b] = r.q.match(/\d+/g).map(Number);
  return { chalId: r.id, chalAns: String(a + b) };
}

export async function firstOpenSlot(mentorId) {
  const r = await api('GET', '/api/slots', { mentor: mentorId });
  return r.data.days.flatMap(d => d.slots).find(s => s.state === 'open').key;
}

/** Logs in to the mentor portal through the UI with the demo code the page shows. */
export async function mentorLoginUI(page, nameContains) {
  await page.goto('/#/mentor');
  await page.waitForSelector('main select');
  const v = await page.$$eval('main select option', (o, w) => (o.find(x => x.textContent.includes(w)) || {}).value, nameContains);
  await page.selectOption('main select', v);
  await page.click('button:has-text("Email me a code")');
  await page.waitForSelector('.hint b');
  await page.fill('input[autocomplete="one-time-code"]', (await page.textContent('.hint b')).trim());
  await page.click('button:has-text("Verify")');
  await page.waitForSelector('.row');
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
