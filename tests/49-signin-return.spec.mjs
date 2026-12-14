// Task 31f: after a Clerk sign-in the page never goes back silently to the plain login screen. Real clerk-js shows the user in the
// page, then goes to forceRedirectUrl (a full load on staging, ?__clerk_db_jwt=...): the server's answer must survive that load.
// The page runs with the fake clerk-js (tests/fake-clerk.mjs); nothing here calls Clerk.
import { test, expect } from '@playwright/test';
import { resetData } from './helpers.mjs';
import { browserClerk } from './fake-clerk.mjs';

const fake = page => page.evaluate(() => window.__fakeClerk);
const clerkCookie = page => page.evaluate(() => (document.cookie.match(/(?:^|; )__client_uat=([^;]*)/) || [])[1] || '');
// Counts the page's loads and its calls to `path`.
function watch(page, path) {
  const n = { loads: 0, calls: 0 };
  page.on('load', () => n.loads++);
  page.on('request', r => { if (new URL(r.url()).pathname === path) n.calls++; });
  return n;
}
async function openClerk(page, screen) {
  if (screen === 'team') { await page.goto('/#/admin'); await page.click('[data-t="team-tab"]'); await page.click('[data-t="t-login"]'); }
  else { await page.goto('/#/mentor'); await page.click('[data-t="m-login"]'); }
  await page.waitForSelector('.cl-modalBackdrop');
}
// Finishes Clerk's window as `email`; with the in-page fake the full load comes later, with ?__clerk_db_jwt.
async function finish(page, email, inPage) {
  await page.fill('[data-fake="email"]', email);
  await Promise.all([inPage ? page.waitForURL(/__clerk_db_jwt=/) : page.waitForEvent('load'), page.click('[data-fake="done"]')]);
}
const noSideScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('mentor: an unregistered email gets the request form, named, after Clerk\'s reload; one call, no loop; Log out ends it all', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { inPage: 1500 });
  const n = watch(page, '/api/mentor/clerk-login');
  await openClerk(page, 'mentor');
  await finish(page, 'wrong.account@gmail.com', true);
  const form = page.locator('[data-t="req-form"]');
  await expect(form).toContainText('You signed in as wrong.account@gmail.com. This email is not registered as a mentor. Request access below, or log out and use the email the admin registered.');
  await page.waitForTimeout(2000);
  expect(n.calls).toBe(1);   // the reloaded page shows the answer; it does not ask again
  expect(n.loads).toBe(2);   // the first load and Clerk's: no loop
  expect(await noSideScroll(page)).toBe(true);
  await Promise.all([page.waitForEvent('load'), page.click('[data-t="m-out"]')]);
  await expect(page.locator('[data-t="m-login"]')).toHaveText('Log in with email or Google');
  expect(await clerkCookie(page)).toBe('0');
  await page.reload(); await expect(page.locator('[data-t="m-login"]')).toBeVisible();
  await expect(page.locator('[data-t="req-form"]')).toHaveCount(0);
  await expect(page.locator('[data-t="m-who"]')).toHaveCount(0);
});

test('team: an unregistered email gets the request form, named, after Clerk\'s reload', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { inPage: 1500 });
  await openClerk(page, 'team');
  await finish(page, 'wrong.team@gmail.com', true);
  await expect(page.locator('[data-t="req-form"]')).toContainText('You signed in as wrong.team@gmail.com. This email is not registered as a team member.');
  await expect(page.locator('[data-t="t-out"]')).toBeVisible();
});

test('"Signing you in…" shows until the server answers', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  let release; const held = new Promise(r => { release = r; });
  await page.route('**/api/mentor/clerk-login', async r => { await held; await r.continue(); });
  await openClerk(page, 'mentor');
  await finish(page, 'meera.kulkarni@example.com');
  await expect(page.locator('[data-t="m-login"]')).toHaveText('Signing you in…');
  release();
  await expect(page.locator('main')).toContainText('Mentor portal: Adv. Meera Kulkarni');
});

test('mentor: a server error is tried once more, then a message with Try again and Log out; Try again logs in', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { inPage: 1500 });
  const n = watch(page, '/api/mentor/clerk-login');
  await page.route('**/api/mentor/clerk-login', r => r.fulfill({ status: 500, json: { error: 'Something went wrong. Please try again.' } }));
  await openClerk(page, 'mentor');
  await finish(page, 'meera.kulkarni@example.com', true);
  await expect(page.locator('.login .err')).toHaveText('Something went wrong. Please try again.');
  await expect(page.locator('[data-t="m-who"]')).toContainText('You signed in as meera.kulkarni@example.com.');
  await expect(page.locator('[data-t="m-out"]')).toBeVisible();
  await expect(page.locator('main.down')).toHaveCount(0);   // stays on the login screen
  await page.waitForTimeout(2500);
  expect(n.calls).toBe(2); expect(n.loads).toBe(2);
  await page.unroute('**/api/mentor/clerk-login');
  await page.click('[data-t="m-login"]:text-is("Try again")');
  await expect(page.locator('main')).toContainText('Mentor portal: Adv. Meera Kulkarni');
});

test('offline: tried once more, then a message, no loop', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  const n = watch(page, '/api/mentor/clerk-login');
  await page.route('**/api/mentor/clerk-login', r => r.abort('internetdisconnected'));
  await openClerk(page, 'mentor');
  await finish(page, 'meera.kulkarni@example.com');
  await expect(page.locator('.login .err')).toContainText('Network problem');
  await expect(page.locator('[data-t="m-login"]')).toHaveText('Try again');
  await page.waitForTimeout(1500);
  expect(n.calls).toBe(2); expect(n.loads).toBe(2);
});

test('a refusal (403) or a rate limit (429) is never retried and shows its message', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  const n = watch(page, '/api/mentor/clerk-login');
  await openClerk(page, 'mentor');
  await finish(page, 'sneha.pillai@example.com');   // a team email at the mentor login
  await expect(page.locator('.login .err')).toHaveText('This email is a team login. Use Team login.');
  await expect(page.locator('[data-t="m-who"]')).toContainText('sneha.pillai@example.com');
  await page.waitForTimeout(1500);
  expect(n.calls).toBe(1);
  await page.route('**/api/mentor/clerk-login', r => r.fulfill({ status: 429, json: { error: 'Too many login attempts. Wait 15 minutes.' } }));
  await page.click('[data-t="m-login"]');
  await expect(page.locator('.login .err')).toHaveText('Too many login attempts. Wait 15 minutes.');
  await page.waitForTimeout(1500);
  expect(n.calls).toBe(2);
});

test('"Use a different account" signs out of Clerk, opens sign-in again, and the right account gets in', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { inPage: 1500 });
  await openClerk(page, 'mentor');
  await finish(page, 'wrong.account@gmail.com', true);
  await expect(page.locator('[data-t="req-form"]')).toBeVisible();
  await page.click('[data-t="m-switch"]');
  await page.waitForSelector('.cl-modalBackdrop');
  expect((await fake(page)).signOuts.length).toBe(1);
  await finish(page, 'meera.kulkarni@example.com', true);
  await expect(page.locator('main')).toContainText('Mentor portal: Adv. Meera Kulkarni');
});

test('student: a server error after sign-in shows a message with Try again and Log out, never silence', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  const n = watch(page, '/api/me');
  await page.route('**/api/me', r => r.fulfill({ status: 500, json: { error: 'Something went wrong. Please try again.' } }));
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await page.click('[data-t="log-in"]'); await page.waitForSelector('.cl-modalBackdrop');
  await finish(page, 'clerk.student@gmail.com');
  await expect(page.locator('[data-t="me-err"]')).toHaveText('Something went wrong. Please try again.');
  await expect(page.locator('[data-t="me-out"]')).toBeVisible();
  await page.waitForTimeout(1500);
  expect(n.calls).toBe(2); expect(n.loads).toBe(2);
  expect(await noSideScroll(page)).toBe(true);
  await page.unroute('**/api/me');
  await page.click('[data-t="me-retry"]');
  await expect(page.locator('[data-t="acct-btn"]')).toContainText('Clerk');
});

test('student: "Signing you in…" shows until the account loads', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  let release; const held = new Promise(r => { release = r; });
  await page.route('**/api/me', async r => { await held; await r.continue(); });
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await page.click('[data-t="log-in"]'); await page.waitForSelector('.cl-modalBackdrop');
  await finish(page, 'clerk.student@gmail.com');
  await expect(page.locator('[data-t="me-wait"]')).toHaveText('Signing you in…');
  release();
  await expect(page.locator('[data-t="acct-btn"]')).toContainText('Clerk');
});
