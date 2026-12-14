// Task 31e: Log out ends everything (Clerk, our cookies, this browser's flags) and survives a reload, Back and a second tab;
// sign-in starts loading before the click; action buttons go busy and ignore repeat clicks; a repeated accept gives one result.
// The page runs with the fake clerk-js (tests/fake-clerk.mjs) where Clerk matters; nothing here calls Clerk.
import { test, expect } from '@playwright/test';
import { api, resetData, mentorToken, mentorLoginUI, signIn, signInAs, onlyDesktop } from './helpers.mjs';
import { browserClerk, CLERK_HOST } from './fake-clerk.mjs';
import { createMail } from '../functions/lib/mail.mjs';
import { memoryStore } from './memory-store.mjs';

const MENTOR = 'Vikram';
const stored = page => page.evaluate(() => ({ auth: localStorage.getItem('lg_auth') || '', demo: sessionStorage.getItem('lg_demo') || '', team: localStorage.getItem('mb_team') || '' }));
const who = page => page.evaluate(async () => (await (await fetch('/api/session', { cache: 'no-store' })).json()));
const mentorEmail = async () => (await api('GET', '/api/mentor/demo-accounts')).data.accounts.find(a => a.name.includes(MENTOR)).email;
// Signed in to Clerk as `email` before the page loads, as after Google sign-in: the fake keeps it in __client_uat and localStorage.
const clerkSignedIn = (context, email) => context.addInitScript(e => {
  if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
  localStorage.setItem('lg_auth', '1'); localStorage.setItem('fake_clerk_email', e); document.cookie = '__client_uat=' + Math.floor(Date.now() / 1000) + '; path=/';
}, email);
const clerkCookie = page => page.evaluate(() => (document.cookie.match(/(?:^|; )__client_uat=([^;]*)/) || [])[1] || '');
async function logOut(page, button) {
  await Promise.all([page.waitForEvent('load'), button.click()]);   // the last step is a fresh page
}

test.describe('API', () => {
  onlyDesktop(test);
  test('signed-in answers are never cached', async () => {
    await resetData();
    const tok = await mentorToken(await mentorEmail());
    for (const [path, as] of [['/api/session', undefined], ['/api/mentor/me', undefined], ['/api/admin/data', undefined], ['/api/me', 'test.student@gmail.com']]) {
      const r = await fetch('http://127.0.0.1:' + (process.env.PORT || 8788) + path, { headers: { cookie: `__Host-lg_admin=${tok}; __Host-lg_mentor=${tok}`, ...(as && { authorization: 'Bearer demo:' + as }) } });
      expect(r.headers.get('cache-control'), path).toBe('no-store');
    }
  });

  test('accepting twice, one after the other or at once, gives one result and one email', async () => {
    const owner = await resetData();
    const tok = await mentorToken('meera.kulkarni@example.com');   // m1 has several requests waiting
    const [a, b] = (await api('GET', '/api/mentor/me', null, tok)).data.bookings.filter(x => x.status === 'await');
    const act = id => api('POST', '/api/mentor/bookings/' + id + '/action', { action: 'accept' }, tok);
    expect((await act(a.id)).status).toBe(200);
    const again = await act(a.id);
    expect(again.status).toBe(200); expect(again.data.done).toBe(true);
    const both = await Promise.all([act(b.id), act(b.id)]);
    expect(both.map(r => r.status)).toEqual([200, 200]);
    const mail = (await api('GET', '/api/admin/data', null, owner)).data.mail;
    for (const id of [a.id, b.id]) expect(mail.filter(m => m.bookingId === id && m.kind === 'mentor_confirmed').length, id).toBe(1);
    const mine = (await api('GET', '/api/mentor/me', null, tok)).data.bookings;
    expect(mine.filter(x => x.id === a.id || x.id === b.id).map(x => x.status)).toEqual(['confirmed', 'confirmed']);
  });

  test('approving an access request twice gives one result and one email', async () => {
    const owner = await resetData();
    const email = 'new.mentor@example.com';
    const sent = await api('POST', '/api/access-request', { role: 'team', name: 'Neha Rao', phone: '9876543210' }, '', email);
    expect(sent.status).toBe(200);
    const act = () => api('POST', '/api/admin/access-requests/' + encodeURIComponent(email) + '/action', { action: 'approve' }, owner);
    expect((await act()).status).toBe(200);
    const again = await act();
    expect(again.status).toBe(200); expect(again.data.done).toBe(true);
    const mail = (await api('GET', '/api/admin/data', null, owner)).data.mail;
    expect(mail.filter(m => m.kind === 'access_approved').length).toBe(1);
  });

  test('with real email, email work runs after the reply; in demo mode it runs in line; a failure never reaches the caller', async () => {
    const queued = [], base = { store: memoryStore(), now: Date.now, settings: async () => ({}), MAIL_TICK: { at: 0 }, waitUntil: p => queued.push(p) };
    const live = createMail({ ...base, env: { BREVO_API_KEY: 'k', MAIL_FROM_EMAIL: 'a@b.in', MAIL_REPLY_TO: 'a@b.in' } }).later;
    expect(live(Promise.reject(new Error('provider down')))).toBeUndefined();   // the reply does not wait
    expect(queued).toHaveLength(1); await expect(queued[0]).resolves.toBeUndefined();   // and the failure is only logged
    const demo = createMail({ ...base, env: { DEMO_MODE: 'true' } }).later;
    await expect(demo(Promise.resolve(7))).resolves.toBe(7); expect(queued).toHaveLength(1);
  });

  test('logout as all ends the mentor and the admin session in one call', async () => {
    const owner = await resetData();
    const tok = await mentorToken(await mentorEmail());
    const r = await fetch('http://127.0.0.1:' + (process.env.PORT || 8788) + '/api/logout', { method: 'POST', headers: { 'content-type': 'application/json', cookie: `__Host-lg_admin=${owner}; __Host-lg_mentor=${tok}` }, body: JSON.stringify({ as: 'all' }) });
    expect(r.status).toBe(200);
    expect(r.headers.getSetCookie().map(c => c.split('=')[0]).sort()).toEqual(['__Host-lg_admin', '__Host-lg_mentor']);
    expect((await api('GET', '/api/mentor/me', null, tok)).status).toBe(401);
    expect((await api('GET', '/api/admin/data', null, owner)).status).toBe(401);
  });
});

test('mentor: Log out ends Clerk and our cookie, and stays signed out after a reload and after Back', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  const email = await mentorEmail();
  await signIn(context, { mentor: await mentorToken(email) });
  await clerkSignedIn(context, email);
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await page.goto('/#/mentor'); await page.waitForSelector('.row');
  await logOut(page, page.getByRole('button', { name: 'Log out' }));
  await expect(page.locator('[data-t="m-login"]')).toBeVisible();
  await expect(page.locator('.toast')).toContainText('logged out');
  expect(await clerkCookie(page)).toBe('0');   // Clerk's session ended
  expect((await who(page)).mentor).toBeNull();
  expect(await stored(page)).toEqual({ auth: '', demo: '', team: '' });
  await page.reload(); await expect(page.locator('[data-t="m-login"]')).toBeVisible();
  await expect(page.getByText('Signed in as')).toHaveCount(0);
  await page.goBack(); await page.waitForSelector('.mentor-btn');
  await expect(page.locator('[data-t="log-in"]')).toBeVisible();   // the home page, signed out
  await page.goForward(); await expect(page.locator('[data-t="m-login"]')).toBeVisible();
});

test('mentor signed in with the demo identity: Log out clears it, so a reload stays signed out', async ({ page }) => {
  await resetData();
  await mentorLoginUI(page, MENTOR);
  expect((await stored(page)).demo).not.toBe('');
  await logOut(page, page.getByRole('button', { name: 'Log out' }));
  await page.reload(); await expect(page.locator('[data-t="m-login"]')).toBeVisible();
  expect(await stored(page)).toEqual({ auth: '', demo: '', team: '' });
  await page.goto('/'); await expect(page.locator('[data-t="log-in"]')).toBeVisible();
});

test('student: Log out ends Clerk and stays signed out after a reload and after Back', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  await clerkSignedIn(context, 'clerk.student@gmail.com');
  await page.goto('/#about'); await page.goto('/'); await expect(page.locator('[data-t="acct-btn"]')).toBeVisible();
  await page.click('[data-t="acct-btn"]');
  await logOut(page, page.locator('[data-t="log-out"]'));
  await expect(page.locator('[data-t="log-in"]')).toBeVisible();
  await expect(page.locator('.toast')).toContainText('logged out');
  expect(await clerkCookie(page)).toBe('0');
  await page.reload(); await expect(page.locator('[data-t="log-in"]')).toBeVisible();
  await page.goBack(); await expect(page.locator('[data-t="log-in"]')).toBeVisible();
  expect((await stored(page)).auth).toBe('');
});

test('team: Log out stays signed out after a reload', async ({ page }) => {
  await resetData();
  await page.goto('/#/admin'); await page.waitForSelector('.hint');   // the app is up (demo login hint)
  await page.click('[data-t="team-tab"]');
  await page.waitForSelector('[data-t="t-demo"] option[value="rahul.verma@example.com"]', { state: 'attached' });
  await page.selectOption('[data-t="t-demo"]', 'rahul.verma@example.com');
  const out = page.locator('.a-head').getByRole('button', { name: 'Log out' }); await expect(out).toBeVisible();
  await logOut(page, out);
  await page.reload();
  await expect(page.locator('[data-t="team-tab"]')).toBeVisible();
  expect((await who(page)).admin).toBeNull();
  expect(await stored(page)).toEqual({ auth: '', demo: '', team: '' });
});

test('a second tab signs out too when the first logs out', async ({ context }) => {
  await resetData();
  await browserClerk(context);
  const email = await mentorEmail();
  await signIn(context, { mentor: await mentorToken(email) });
  await clerkSignedIn(context, email);
  const [one, two] = [await context.newPage(), await context.newPage()];
  for (const p of [one, two]) { await p.goto('/#/mentor'); await p.waitForSelector('.row'); }
  await logOut(one, one.getByRole('button', { name: 'Log out' }));
  await expect(two.locator('[data-t="m-login"]')).toBeVisible({ timeout: 10000 });
  await two.reload(); await expect(two.locator('[data-t="m-login"]')).toBeVisible();
});

test('mentor login: Clerk loads while the screen is open, and the button goes busy at once and opens one window', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  let release, asked = 0; const gate = new Promise(r => { release = r; });
  await context.route(u => u.host === CLERK_HOST, async r => { asked++; await gate; r.fallback(); });
  await page.goto('/#/mentor', { waitUntil: 'domcontentloaded' });   // Clerk's scripts, held below, keep the load event waiting
  const btn = page.locator('[data-t="m-login"]'); await expect(btn).toBeVisible();
  await expect.poll(() => asked).toBeGreaterThan(0);   // asked for before any click
  await btn.click(); await btn.click({ force: true });
  await expect(btn).toBeDisabled(); await expect(btn).toHaveText('Opening sign-in…');
  release();
  await page.waitForSelector('.cl-modalBackdrop');
  expect((await page.evaluate(() => window.__fakeClerk)).opened.length).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('student login: hovering or focusing Log in starts loading Clerk', async ({ page, context }) => {
  await resetData();
  const { seen } = await browserClerk(context);
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  expect(seen).toEqual([]);   // a first visit still loads nothing from Clerk
  await page.locator('[data-t="log-in"]').focus();
  await expect.poll(() => seen.length).toBeGreaterThan(0);
});

test('Accept goes busy at once and a double click sends one request', async ({ page }) => {
  await resetData();
  let calls = 0, release; const gate = new Promise(r => { release = r; });
  await page.route('**/api/mentor/bookings/*/action', async r => { calls++; await gate; r.fallback(); });
  await mentorLoginUI(page, MENTOR);
  await page.locator('.row', { hasText: 'Awaiting your reply' }).first().click();
  const btn = page.getByRole('button', { name: 'Accept this slot' });
  await btn.dblclick(); await btn.click({ force: true });
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  release();
  await expect(page.locator('.toast')).toContainText('Accepted');
  expect(calls).toBe(1);
});
