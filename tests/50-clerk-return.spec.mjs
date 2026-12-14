// Task 31g: the mentor and team login never stay under a dim, empty Clerk window. Live clerk-js (production keys) goes to
// forceRedirectUrl with nothing added; when that address differs from the page's only by its hash, no page loads and clerk-js never
// reports the user. The page sends Clerk to an address that always loads, and finishes the login itself if Clerk still stalls.
// Also: the phone account menu stays on screen. The page runs with the fake clerk-js (tests/fake-clerk.mjs); nothing here calls Clerk.
import { test, expect } from '@playwright/test';
import { resetData } from './helpers.mjs';
import { browserClerk } from './fake-clerk.mjs';

const fake = page => page.evaluate(() => window.__fakeClerk);
const loads = page => { const n = { loads: 0 }; page.on('load', () => n.loads++); return n; };
async function openClerk(page, screen) {
  if (screen === 'team') { await page.goto('/#/admin'); await page.click('[data-t="team-tab"]'); await page.click('[data-t="t-login"]'); }
  else { await page.goto('/#/mentor'); await page.click('[data-t="m-login"]'); }
  await page.waitForSelector('.cl-modalBackdrop');
}
// Types the email and presses Next (the backdrop goes and comes back), then finishes Clerk's window.
async function finish(page, email, how = 'done') {
  await page.fill('[data-fake="email"]', email); await page.click('[data-fake="next"]');
  await page.waitForTimeout(300); await page.waitForSelector('.cl-modalBackdrop');
  await page.click(`[data-fake="${how}"]`);
}
const portal = page => expect(page.locator('main')).toContainText('Mentor portal: Adv. Meera Kulkarni', { timeout: 10000 });
const noBackdrop = page => expect(page.locator('.cl-modalBackdrop')).toHaveCount(0);

test('mentor first sign-up: Clerk is sent to an address that loads a page, then the portal opens; the address is tidied', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true });
  const n = loads(page);
  await openClerk(page, 'mentor');
  const url = (await fake(page)).opened[0].props.forceRedirectUrl;
  expect(url).toMatch(/\/\?signedin=\d+#\/mentor$/);
  expect((await fake(page)).opened[0].props.signUpForceRedirectUrl).toBe(url);
  await finish(page, 'meera.kulkarni@example.com');
  await portal(page); await noBackdrop(page);
  await expect.poll(() => n.loads).toBe(2);   // the portal can show before the load event
  expect(page.url()).not.toContain('signedin');
  expect(new URL(page.url()).hash).toBe('#/mentor');
});

test('the backdrop going and coming back between Clerk\'s steps does not cancel the login', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true });
  await openClerk(page, 'mentor');
  await page.fill('[data-fake="email"]', 'meera.kulkarni@example.com'); await page.click('[data-fake="next"]');
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => [localStorage.getItem('lg_auth'), !!sessionStorage.getItem('lg_pending')])).toEqual(['1', true]);
});

test('team returning sign-in on /#/admin reaches the team console', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true, known: ['sneha.pillai@example.com'] });
  await openClerk(page, 'team');
  await finish(page, 'sneha.pillai@example.com');
  await expect(page.locator('.a-head')).toContainText('Team console', { timeout: 10000 });
  await noBackdrop(page);
  expect(page.url()).not.toContain('signedin');
});

test('Clerk\'s redirect loads no page: after 4 seconds the window goes and the login finishes here', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true, noLoad: true });
  const n = loads(page);
  await openClerk(page, 'mentor');
  await finish(page, 'meera.kulkarni@example.com');
  await page.waitForTimeout(2000);
  await expect(page.locator('.cl-modalBackdrop')).toHaveCount(1);   // Clerk may still be leaving: wait
  await portal(page); await noBackdrop(page);
  expect((await fake(page)).setActive).toBe(1);
  expect(n.loads).toBe(1);
  expect(await page.evaluate(() => [document.body.style.overflow, document.getElementById('app').hasAttribute('inert')])).toEqual(['', false]);
});

test('team: Clerk\'s redirect loads no page, the team console still opens', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true, noLoad: true });
  await openClerk(page, 'team');
  await finish(page, 'sneha.pillai@example.com');
  await expect(page.locator('.a-head')).toContainText('Team console', { timeout: 10000 });
  await noBackdrop(page);
});

test('Clerk reports the user with its window still up: the window closes and the portal opens at once', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true, inPage: 60000 });
  await openClerk(page, 'mentor');
  await finish(page, 'meera.kulkarni@example.com');
  await expect(page.locator('main')).toContainText('Mentor portal: Adv. Meera Kulkarni', { timeout: 3000 });
  await noBackdrop(page);
  expect((await fake(page)).closed).toBeGreaterThan(0);
});

test('a Google-style return loads the page and opens the portal', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true });
  await openClerk(page, 'mentor');
  await Promise.all([page.waitForURL(/signedin=/), finish(page, 'meera.kulkarni@example.com', 'google')]);
  await portal(page); await noBackdrop(page);
  await expect.poll(() => page.url()).not.toContain('signedin');
});

test('an unregistered email still gets the request form, named, with Use a different account and Log out', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true });
  await openClerk(page, 'mentor');
  await finish(page, 'wrong.account@gmail.com');
  await expect(page.locator('[data-t="req-form"]')).toContainText('You signed in as wrong.account@gmail.com.', { timeout: 10000 });
  await expect(page.locator('[data-t="m-switch"]')).toBeVisible();
  await expect(page.locator('[data-t="m-out"]')).toBeVisible();
  await noBackdrop(page);
});

test('unregistered email, redirect loads no page: the request form still shows', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true, noLoad: true });
  await openClerk(page, 'team');
  await finish(page, 'wrong.team@gmail.com');
  await expect(page.locator('[data-t="req-form"]')).toContainText('You signed in as wrong.team@gmail.com.', { timeout: 10000 });
  await expect(page.locator('[data-t="t-out"]')).toBeVisible();
  await noBackdrop(page);
});

test('Log out from the portal, then a reload, stays logged out', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true });
  await openClerk(page, 'mentor');
  await finish(page, 'meera.kulkarni@example.com');
  await portal(page);
  await Promise.all([page.waitForEvent('load'), page.locator('header button:visible', { hasText: 'Log out' }).click()]);
  await expect(page.locator('[data-t="m-login"]')).toHaveText('Log in with email or Google');
  await page.reload();
  await expect(page.locator('[data-t="m-login"]')).toHaveText('Log in with email or Google');
  await expect(page.locator('main')).not.toContainText('Mentor portal');
});

test('student login on the home page is unchanged: one reload, signed in', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true });
  const n = loads(page);
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await page.click('[data-t="log-in"]'); await page.waitForSelector('.cl-modalBackdrop');
  await finish(page, 'clerk.student@gmail.com');
  await expect(page.locator('[data-t="acct-btn"]')).toContainText('Clerk', { timeout: 10000 });
  await expect.poll(() => n.loads).toBe(2);   // the portal can show before the load event
  expect(page.url()).not.toContain('signedin');
});

for (const width of [360, 390, 430, 1280]) {
  test(`the account menu stays fully on screen at ${width}px`, async ({ page, context }) => {
    await resetData();
    await browserClerk(context);
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/'); await page.waitForSelector('.mentor-btn');
    await page.click('[data-t="log-in"]'); await page.waitForSelector('.cl-modalBackdrop');
    await page.fill('[data-fake="email"]', 'clerk.student@gmail.com');
    await Promise.all([page.waitForEvent('load'), page.click('[data-fake="done"]')]);
    await page.click('[data-t="acct-btn"]');
    const box = await page.locator('#acct-menu').boundingBox(), btn = await page.locator('[data-t="acct-btn"]').boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (width < 761) expect(Math.abs(box.x - btn.x)).toBeLessThanOrEqual(1);   // phones: opens under the button's left edge
  });
}
