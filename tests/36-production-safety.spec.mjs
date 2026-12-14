// Task 26E: a production site refuses demo settings, never says an email was sent when it was not, and takes no free or unpaid requests.
import { test, expect } from '@playwright/test';
import { onRequest } from '../functions/api/[[path]].js';
import { createCore } from '../functions/lib/core.mjs';
import { createSeed } from '../functions/lib/seed.mjs';
import { HOURS } from '../public/config.mjs';
import { memoryStore } from './memory-store.mjs';
import { onlyDesktop, MAIL_ENV, DEMO_ENV, withMailApi, resetData, signIn, sessKey, student, paperBody, studentAuth, testClerk, STUDENT } from './helpers.mjs';

onlyDesktop(test);

const LIVE = 'https://academia.legiloom.org';
const CLOSED = { status: 503, data: { error: 'The service is not available right now.' } };
const asha = { id: 'm1', name: 'Asha Rao', email: 'asha@example.com', phone: '9811100001', cat: 'litigation', active: true, fees: { p10: 199, p20: 349 }, avail: [0, 1, 2, 3, 4, 5, 6].flatMap(d => HOURS.map(h => d + '-' + h)) };
const ownerIn = store => store.put('sess', sessKey('own'), { role: 'owner', sub: 'x', exp: Date.now() + 1e6 });

// A site with one mentor, one paid booking and a signed-in owner (cookie 'own').
async function site(env) {
  const store = memoryStore(), core = createCore({ store, env, clerk: testClerk() });
  await store.put('mentor', 'm1', asha);
  await store.put('booking', 'BK-1', { id: 'BK-1', mentorId: 'm1', student: 'Riya Shah', email: 'riya@example.com', slot: '2030-12-13@17', status: 'confirmed', pay: 'paid', amount: 349, createdAt: 1 });
  await ownerIn(store);
  return { store, call: (m, p, body) => core.handle(m, p, body || {}, '1.1.1.1', { admin: 'own' }, undefined, studentAuth(m, p, STUDENT, false)),
    signIn: () => core.handle('GET', '/api/me', {}, '1.1.1.1', {}, undefined, 'Bearer test:' + STUDENT) };
}
// A demo site with the sample data loaded and a signed-in owner.
async function demoSite() {
  const s = await site(DEMO_ENV); await s.call('GET', '/api/mentors'); await ownerIn(s.store);
  return s;
}
// The local server runs in demo mode, which the page learns only from health, so this shows the page as production does.
const asProduction = page => page.route('**/api/health', async r => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...(await res.json()), demo: false, payments: 'not configured', mail: 'not configured' } }); });

// ---- 1. demo settings ----
const ON = { DEMO_MODE: 'true' };
for (const [name, env] of [
  ['DEMO_MODE=true', { ...ON, SITE_URL: LIVE }],
  ['DEMO_MODE=false', { DEMO_MODE: 'false', SITE_URL: LIVE }],
  ['DEMO_SHOW_OTP alone', { DEMO_SHOW_OTP: 'true', SITE_URL: LIVE }],
  ['both, with real email set up', { ...MAIL_ENV, ...ON, DEMO_SHOW_OTP: 'false', SITE_URL: LIVE }],
  ['the project address', { ...ON, SITE_URL: 'https://legiloom.pages.dev' }],
  ['no SITE_URL', ON],
  ['a SITE_URL that is not an address', { ...ON, SITE_URL: 'staging' }],
  ['"staging" outside the host', { ...ON, SITE_URL: 'https://staging@academia.legiloom.org/staging?staging=localhost' }],
  ['a host that only starts like localhost', { ...ON, SITE_URL: 'https://localhost.example.com' }],
]) {
  test(`demo guard, ${name}: every route answers 503, the data is untouched and health says why`, async () => {
    const { store, call } = await site({ SESSION_PEPPER: 'test-only', ...env }); const before = store.dump();
    await withMailApi(async calls => {
      for (const [m, p, body] of [['GET', '/api/mentors'], ['GET', '/api/session'], ['GET', '/api/admin/hint'], ['GET', '/api/admin/data'], ['POST', '/api/admin/reset'],
        ['POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' }], ['GET', '/api/mentor/demo-accounts'], ['POST', '/api/mentor/clerk-login'],
        ['POST', '/api/bookings', student({ mentorId: 'm1' })], ['GET', '/api/nothing']]) expect(await call(m, p, body), p).toEqual(CLOSED);
      expect(calls).toHaveLength(0);
    });
    expect(store.dump()).toBe(before);
    const h = await call('GET', '/api/health');
    expect(h.status).toBe(503);
    expect(h.data).toMatchObject({ ok: false, db: true, demo: false });
    expect(h.data.error).toMatch(/DEMO_MODE.*DEMO_SHOW_OTP.*SITE_URL/);
  });
}
for (const SITE_URL of ['https://legiloom-staging.pages.dev', 'http://localhost:8788', 'http://127.0.0.1:8788']) {
  test(`demo guard: demo mode works on ${SITE_URL}`, async () => {
    const core = createCore({ store: memoryStore(), env: { ...ON, SITE_URL } });
    expect((await core.handle('GET', '/api/mentors', {}, '1.1.1.1')).data.mentors).toHaveLength(12);
    const h = await core.handle('GET', '/api/health');
    expect(h.status).toBe(200); expect(h.data).toMatchObject({ ok: true, demo: true }); expect(h.data.error).toBeUndefined();
  });
}
test('demo guard: the cron run is refused too, so a closed site sends no due reminder', async () => {
  const { store } = await site({});
  const env = { ...MAIL_ENV, SESSION_PEPPER: 'test-only', CRON_SECRET: 'cron-test-only', DEMO_SHOW_OTP: 'true', SITE_URL: LIVE };
  await store.put('mail', 'ML1', { id: 'ML1', kind: 'student_reminder', to: 'riya@example.com', toName: 'Riya Shah', role: 'student', bookingId: 'BK-1', at: 1, status: 'scheduled', cond: { status: 'confirmed' } });
  const before = store.dump();
  await withMailApi(async calls => {
    expect(await createCore({ store, env }).handle('POST', '/api/cron/mail', {}, '1.1.1.1', {}, 'cron-test-only')).toEqual(CLOSED);
    expect(calls).toHaveLength(0);
  });
  expect(store.dump()).toBe(before);
});
test('demo guard: a production site without the demo settings works', async () => {
  const { call } = await site({ SITE_URL: LIVE });
  expect((await call('GET', '/api/mentors')).data.mentors).toHaveLength(1);
  expect((await call('GET', '/api/health')).data).toMatchObject({ ok: true, demo: false });
});
test('demo guard: the seed itself refuses to replace data on a production host', async () => {
  const store = memoryStore(); await store.put('booking', 'BK-1', { id: 'BK-1' }); const before = store.dump();
  const s = createSeed({ store, now: Date.now, env: { ...ON, SITE_URL: LIVE }, fileRows: () => [], compose: () => ({}), grantAccess: async () => '' });
  await expect(s.seed()).rejects.toThrow('demo'); await expect(s.seedOnce()).rejects.toThrow('demo'); await s.ensureSeed();
  expect(store.dump()).toBe(before);
});
test('demo guard: the server uses the address of the request when SITE_URL is not set', async () => {
  const stmt = { bind: () => stmt, first: async () => null };
  const health = async (host, env) => (await onRequest({ request: new Request(`https://${host}/api/health`), env: { ...env, DB: { prepare: () => stmt } } })).status;
  expect(await health('academia.legiloom.org', ON)).toBe(503);
  expect(await health('legiloom-staging.pages.dev', ON)).toBe(200);
  expect(await health('legiloom-staging.pages.dev', { ...ON, SITE_URL: LIVE })).toBe(503);
});

// ---- 2. email not set up ----
const WHY = 'email is not set up on this site';
// Scheduled emails that fall due: 34-real-email.
test('email not set up: emails are held, not sent, and use none of the daily limit', async () => {
  const { call } = await site({ SITE_URL: LIVE, SESSION_PEPPER: 'test-only' });
  await withMailApi(async calls => {
    const link = await call('POST', '/api/admin/bookings/BK-1/access-link');
    expect(link.status).toBe(200); expect(link.data.mail).toBe('held');
    expect((await call('POST', '/api/admin/bookings/BK-1/action', { action: 'resend' })).data.msg).toBe('emails not sent: ' + WHY);
    expect(calls).toHaveLength(0);
  });
  const d = (await call('GET', '/api/admin/data')).data;
  expect(d.mail.map(m => m.kind).sort()).toEqual(['mentor_confirmed', 'student_link', 'student_newlink']);
  for (const m of d.mail) expect([m.kind, m.status, m.why]).toEqual([m.kind, 'held', WHY]);
  expect(d.mailToday).toBe(0);
});
test('demo mode still records emails as sent', async () => {
  const { call } = await demoSite();
  expect((await call('POST', '/api/admin/bookings/BK-2001/access-link')).data.mail).toBe('sent');
});
test('the Emails tab shows held emails as not sent', async ({ page, context }) => {
  await signIn(context, { admin: await resetData() }); await asProduction(page);
  await page.route('**/api/admin/data*', async r => {
    const res = await r.fetch(); const j = await res.json();
    j.mail = [{ ...j.mail[0], status: 'held', why: WHY }, ...j.mail.slice(1)];
    await r.fulfill({ response: res, json: j });
  });
  await page.goto('/#/admin'); await page.click('[data-tab="mail"]');
  await expect(page.locator('[data-t="mail-off"]')).toContainText('Email is not set up');
  await page.click('[data-mf="held"]');
  await expect(page.locator('[data-mail]')).toHaveCount(1);
  await expect(page.locator('[data-mail] .tag').first()).toContainText('Not sent');
  await expect(page.locator('[data-mail]')).toContainText(WHY);
});

// ---- 3. About ----
test('About has no placeholder people and no demo note', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#about')).toContainText('LEGILOOM Academia is a career guidance and professional mentorship platform');
  await expect(page.locator('[data-t="team-member"], [data-t="about-note"]')).toHaveCount(0);
  expect(await page.textContent('#about')).not.toMatch(/founder|team member|short description|demo/i);
});

// ---- 4. every session and research request is paid ----
const NO_PAY = { status: 503, data: { error: 'Payments are not open yet. Please check back soon.' } };
test('production takes no booking and no paper, whatever the fee', async () => {
  const { store, call, signIn } = await site({ SITE_URL: LIVE, SESSION_PEPPER: 'test-only', ...MAIL_ENV });
  await store.put('mentor', 'm7', { ...asha, id: 'm7', cat: 'research', fees: { p10: 0, p20: 0 } });
  expect((await signIn()).status).toBe(200);   // signing in writes the account; the refused booking and paper write nothing more
  const before = store.dump();
  for (const mentorId of ['m1', 'm7']) expect(await call('POST', '/api/bookings', student({ mentorId, slot: '2030-12-14@17' }))).toEqual(NO_PAY);
  expect(await call('POST', '/api/research', paperBody({ file: { name: 'paper.pdf', data: 'A'.repeat(200) } }))).toEqual(NO_PAY);
  expect(store.dump()).toBe(before);
});
test('production fees start at ₹1; demo mode keeps 0', async () => {
  const { store, call } = await site({ SITE_URL: LIVE });
  const mentor = { name: 'Bina Shah', cat: 'research', phone: '9811100055', email: 'bina@example.com', fees: { p10: 0, p20: 100 } };
  const settings = { checkFee: 149, removeFee: 499, declineLimit: 3, waGroup: '' };
  const r = await call('POST', '/api/admin/mentors', mentor);
  expect(r.status).toBe(400); expect(r.data.error).toContain('₹1 or more');
  expect((await call('PUT', '/api/admin/fees', { fees: { m1: { p10: 199, p20: 0 } } })).status).toBe(400);
  for (const k of ['checkFee', 'removeFee']) expect((await call('PUT', '/api/admin/settings', { ...settings, [k]: 0 })).status, k).toBe(400);
  expect(store.count('mentor')).toBe(1); expect((await store.get('mentor', 'm1')).fees).toEqual(asha.fees); expect(await store.get('meta', 'settings')).toBeNull();
  expect((await call('POST', '/api/admin/mentors', { ...mentor, fees: { p10: 1, p20: 1 } })).status).toBe(200);
  expect((await call('PUT', '/api/admin/settings', settings)).status).toBe(200);
  expect((await (await demoSite()).call('PUT', '/api/admin/fees', { fees: { m1: { p10: 0, p20: 0 } } })).status).toBe(200);
});
test("the AI guide's built-in research answer does not say free", async () => {
  const { call } = await site({ SITE_URL: LIVE });
  const { status, data } = await call('POST', '/api/guide', { q: 'How do I publish my research paper in a law journal?' });
  expect(status).toBe(200); expect(data.category).toBe('research'); expect(data.free).toBe(false);
  expect([data.summary, ...data.steps, data.mentor].join(' ')).not.toMatch(/free/i);
});
test('the production page says Opening soon, and nowhere says free, Razorpay or demo', async ({ page }) => {
  await resetData(); await asProduction(page);
  await page.goto('/'); await page.click('.mentor-btn');
  await page.click('.b-tabs button:has-text("Judiciary")');
  const book = page.locator('#book article button');
  await expect(book.first()).toBeVisible();
  for (const b of await book.all()) { await expect(b).toHaveText('Opening soon'); await expect(b).toBeDisabled(); }
  await expect(page.locator('#book [data-t="soon"]')).toContainText('Booking opens soon');
  const paper = page.locator('[data-t="rs-open"]');
  await expect(paper).toHaveText('Opening soon'); await expect(paper).toBeDisabled();
  await page.click('.b-tabs button:has-text("Research")');   // the sample research mentors have a fee of 0
  expect(await page.locator('#app').textContent()).not.toMatch(/\bfree\b|razorpay|\bdemo\b/i);
  expect(await page.locator('meta[name="description"]').getAttribute('content')).not.toMatch(/free/i);
});
test('the demo page still takes bookings and papers', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#book article button').first()).toHaveText('Book');
  await expect(page.locator('[data-t="rs-open"]')).toHaveText('Submit my paper');
  await expect(page.locator('[data-t="soon"]')).toHaveCount(0);
});

// ---- 5. request counter ----
test('the demand counter starts at 0 on production and keeps its sample start in demo mode', async () => {
  const live = await site({ SITE_URL: LIVE }), demo = await demoSite();
  const corporate = async s => (await s.call('GET', '/api/admin/data')).data.demand.find(d => d.id === 'corporate');
  expect(await corporate(live)).toMatchObject({ count: 0, real: 0 });
  await live.store.put('interest', 'corporate:9811100002', { path: 'corporate', phone: '9811100002', email: 'a@example.com', price: '₹299', at: 1 });
  expect(await corporate(live)).toMatchObject({ count: 1, real: 1 });
  const d = await corporate(demo); expect(d.count).toBe(d.real + 15);
});
