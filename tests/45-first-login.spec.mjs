// A mentor's or team member's first login: the admin registered their email, but they have no Clerk account yet.
// The page opens Clerk's sign-in window withSignUp, so an unknown email moves on to sign-up with the email kept, never a dead end.
// The page runs with a fake clerk-js (tests/fake-clerk.mjs); nothing here calls Clerk.
import { test, expect } from '@playwright/test';
import { resetData } from './helpers.mjs';
import { browserClerk } from './fake-clerk.mjs';

const fake = page => page.evaluate(() => window.__fakeClerk);
// Types the email in Clerk's window, presses Continue, and returns the step Clerk moved to.
async function typeEmail(page, email) {
  await page.waitForSelector('.cl-modalBackdrop');
  await page.fill('[data-fake="email"]', email); await page.click('[data-fake="next"]');
  return page.locator('.cl-modalBackdrop').getAttribute('data-step');
}
const finish = page => Promise.all([page.waitForEvent('load'), page.click('[data-fake="done"]')]);   // the emailed code, or Google

test('a registered mentor with no Clerk account moves on to sign-up with the email filled in, then reaches the mentor portal', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  await page.goto('/#/mentor'); await page.click('[data-t="m-login"]');
  expect(await typeEmail(page, 'meera.kulkarni@example.com')).toBe('sign-up');
  expect((await fake(page)).opened[0].props.withSignUp).toBe(true);
  await expect(page.locator('[data-fake="email"]')).toHaveValue('meera.kulkarni@example.com');
  await finish(page);
  await expect(page.locator('main')).toContainText('Mentor portal: Adv. Meera Kulkarni');
  await expect(page.locator('[data-t="m-login"]')).toHaveCount(0);
});

test('a team member who already has a Clerk account signs in, with no sign-up step, and reaches the team console', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { known: ['sneha.pillai@example.com'] });
  await page.goto('/#/admin'); await page.click('[data-t="team-tab"]'); await page.click('[data-t="t-login"]');
  expect(await typeEmail(page, 'sneha.pillai@example.com')).toBe('sign-in');
  await finish(page);
  await expect(page.locator('.a-head')).toContainText('Team console');
  await expect(page.locator('[data-t="t-login"]')).toHaveCount(0);
});

test('a verified email the admin never registered still gets the access request form after the sign-up step', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  await page.goto('/#/mentor'); await page.click('[data-t="m-login"]');
  expect(await typeEmail(page, 'new.mentor@gmail.com')).toBe('sign-up');
  await finish(page);
  await expect(page.locator('[data-t="req-form"]')).toContainText('new.mentor@gmail.com');
});

test('the student Log in window opens the same way: an unknown email moves on to sign-up', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  await page.goto('/'); await page.waitForSelector('.mentor-btn'); await page.click('[data-t="log-in"]');
  expect(await typeEmail(page, 'first.student@gmail.com')).toBe('sign-up');
  await finish(page);
  await expect(page.locator('[data-t="acct-btn"]')).toContainText('First');
});

test('the login screens tell first-timers about the code and fit a phone; the demo picker still logs in', async ({ page }) => {
  await resetData();
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  await page.goto('/#/admin'); await page.click('[data-t="team-tab"]');
  await expect(page.locator('[data-t="t-first"]')).toContainText('code sent to your registered email');
  expect(await fits()).toBe(true);
  await page.goto('/#/mentor');
  await expect(page.locator('[data-t="m-first"]')).toContainText('code sent to your registered email');
  expect(await fits()).toBe(true);
  await page.selectOption('[data-t="m-demo"]', 'meera.kulkarni@example.com');
  await expect(page.locator('main')).toContainText('Mentor portal: Adv. Meera Kulkarni');
});
