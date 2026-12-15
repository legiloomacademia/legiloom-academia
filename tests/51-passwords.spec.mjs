// Task 33: "Set or change password" in the mentor portal, the team console and the student menu opens Clerk's own account window on
// Security; the login screens say how to get a password; nothing in the page stops Clerk's "Forgot password" step.
// The page runs with the fake clerk-js (tests/fake-clerk.mjs); nothing here calls Clerk. The phone project runs this at 390px.
import { test, expect } from '@playwright/test';
import { resetData, signIn, mentorToken } from './helpers.mjs';
import { browserClerk } from './fake-clerk.mjs';

const HINT = "Joined with Google or an email code? Log in that way once, then set a password from your portal menu. Forgot your password? Use 'Forgot password' in the sign-in window, or log in with the email code.";
const NAME = 'Set or change password';
const fake = page => page.evaluate(() => window.__fakeClerk);
const toast = page => page.locator('.toast');
const profile = page => page.locator('[data-fake="profile"]');
async function openClerk(page, screen) {
  if (screen === 'team') { await page.goto('/#/admin'); await page.click('[data-t="team-tab"]'); await page.click('[data-t="t-login"]'); }
  else if (screen === 'mentor') { await page.goto('/#/mentor'); await page.click('[data-t="m-login"]'); }
  else { await page.goto('/'); await page.waitForSelector('.mentor-btn'); await page.click('[data-t="log-in"]'); }
  await page.waitForSelector('.cl-modalBackdrop');
}
async function logIn(page, screen, email) {
  await openClerk(page, screen);
  await page.fill('[data-fake="email"]', email);
  await Promise.all([page.waitForEvent('load'), page.click('[data-fake="done"]')]);
}
async function opensSecurity(page, button) {
  await button.click();
  await expect(profile(page)).toHaveCount(1);
  const f = await fake(page);
  expect(f.profile).toBe(1);
  expect(f.profileProps).toEqual({ __experimental_startPath: '/security' });   // Clerk's account window, on its Security page
}
// The button is wholly on screen and the page does not scroll sideways.
async function fits(page, button) {
  const b = await button.boundingBox(), w = page.viewportSize().width;
  expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(w);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test('mentor: the portal header opens Clerk\'s Security page', async ({ page, context }) => {
  await resetData(); await browserClerk(context);
  await logIn(page, 'mentor', 'meera.kulkarni@example.com');
  const b = page.getByRole('button', { name: NAME }); await expect(b).toBeVisible();
  await fits(page, b); await opensSecurity(page, b);
});

test('team: the console header opens Clerk\'s Security page', async ({ page, context }) => {
  await resetData(); await browserClerk(context);
  await logIn(page, 'team', 'sneha.pillai@example.com');
  const b = page.locator('.a-head').getByRole('button', { name: NAME }); await expect(b).toBeVisible();
  await fits(page, b); await fits(page, page.locator('.a-head').getByRole('button', { name: 'Log out' }));
  await opensSecurity(page, b);
});

test('student: the account menu opens Clerk\'s Security page, and Manage account still opens its first page', async ({ page, context }) => {
  await resetData(); await browserClerk(context);
  await logIn(page, 'student', 'clerk.student@gmail.com');
  await page.click('[data-t="acct-btn"]');
  const b = page.locator('#acct-menu').getByRole('button', { name: NAME }); await expect(b).toBeVisible();
  await fits(page, b); await opensSecurity(page, b);
  await expect(page.locator('#acct-menu')).toHaveCount(0);
  await page.click('[data-t="acct-btn"]'); await page.getByRole('button', { name: 'Manage account' }).click();
  await expect(profile(page)).toHaveCount(2);
  expect((await fake(page)).profileProps).toBeNull();
});

test('logged out: no such button on the home page, the mentor login or the team login', async ({ page, context }) => {
  await resetData(); await browserClerk(context);
  await page.goto('/'); await expect(page.locator('[data-t="log-in"]')).toBeVisible();
  await expect(page.getByText(NAME)).toHaveCount(0);
  await page.goto('/#/mentor'); await expect(page.locator('[data-t="m-login"]')).toBeVisible();
  await expect(page.getByRole('button', { name: NAME })).toHaveCount(0);
  await page.goto('/#/admin'); await page.click('[data-t="team-tab"]'); await expect(page.locator('[data-t="t-login"]')).toBeVisible();
  await expect(page.getByRole('button', { name: NAME })).toHaveCount(0);
});

test('the owner login does not use Clerk, so the admin header has no such button', async ({ page, context }) => {
  const owner = await resetData(); await browserClerk(context);
  await signIn(context, { admin: owner });
  await page.goto('/#/admin'); await expect(page.locator('.kpis')).toContainText('Bookings');
  await expect(page.getByRole('button', { name: NAME })).toHaveCount(0);
});

test('the mentor and team login screens say how to set or reset a password', async ({ page, context }) => {
  await resetData(); await browserClerk(context);
  await page.goto('/#/mentor'); await expect(page.locator('[data-t="m-pass"]')).toHaveText(HINT);
  await page.goto('/#/admin'); await expect(page.locator('main')).not.toContainText('Forgot your password?');   // the owner form
  await page.click('[data-t="team-tab"]'); await expect(page.locator('[data-t="t-pass"]')).toHaveText(HINT);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('Clerk did not load, or has no sign-in here: the button says so, and works once Clerk is back', async ({ page, context }) => {
  await resetData();
  const { fix } = await browserClerk(context, { broken: true });
  await signIn(context, { mentor: await mentorToken('meera.kulkarni@example.com') });
  await page.goto('/#/mentor');
  const b = page.getByRole('button', { name: NAME }); await b.click();
  await expect(toast(page)).toContainText('Sign-in did not load');
  fix();
  await b.click(); await expect(toast(page)).toContainText('Log out, log in again');   // our session, no Clerk one
  expect((await fake(page)).profile).toBe(0);
  await page.evaluate(() => { localStorage.setItem('fake_clerk_email', 'meera.kulkarni@example.com'); localStorage.setItem('lg_auth', '1'); document.cookie = '__client_uat=1765000000; path=/'; });
  await page.reload(); await opensSecurity(page, b);
});

test('opened right after a sign-in without a reload, the account window is not swept away with the sign-in window', async ({ page, context }) => {
  await resetData(); await browserClerk(context, { live: true, inPage: 60000 });
  await openClerk(page, 'mentor');
  await page.fill('[data-fake="email"]', 'meera.kulkarni@example.com'); await page.click('[data-fake="done"]');
  await page.getByRole('button', { name: NAME }).click({ timeout: 3000 });
  await expect(profile(page)).toHaveCount(1);
  await page.waitForTimeout(5500);   // past the 4 s check that clears a stuck sign-in window
  await expect(profile(page)).toHaveCount(1);
});

test('Forgot password: the page hides no Clerk step and leaves the window open while the code is fetched; then the login finishes', async ({ page, context }) => {
  await resetData(); await browserClerk(context, { live: true, known: ['meera.kulkarni@example.com'] });
  await openClerk(page, 'mentor');
  const f = await fake(page);
  expect(Object.keys(f.opened[0].props).sort()).toEqual(['forceRedirectUrl', 'signInForceRedirectUrl', 'signUpForceRedirectUrl', 'withSignUp']);
  expect(Object.keys(f.loadOpts.appearance).sort()).toEqual(['options', 'variables']);   // no "elements": the way to hide a Clerk link
  expect(f.loadOpts.localization.signIn).toBeUndefined();   // Clerk's own wording for the link
  expect(await page.evaluate(() => [...document.styleSheets].filter(s => !s.href).flatMap(s => [...s.cssRules]).filter(r => /\.cl-/.test(r.cssText)).length)).toBe(0);
  await page.fill('[data-fake="email"]', 'meera.kulkarni@example.com'); await page.click('[data-fake="next"]');
  await page.waitForTimeout(6000);   // reading the email
  await expect(page.locator('.cl-modalBackdrop')).toBeVisible();
  expect(await page.evaluate(() => [localStorage.getItem('lg_auth'), !!sessionStorage.getItem('lg_pending')])).toEqual(['1', true]);
  await page.click('[data-fake="done"]');
  await expect(page.locator('main')).toContainText('Mentor portal: Adv. Meera Kulkarni', { timeout: 10000 });
});
