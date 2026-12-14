// Sign-in with Clerk across a page reload: Google and the emailed-code step both end with a full page load.
// The page runs with a fake clerk-js (tests/fake-clerk.mjs); nothing here calls Clerk.
import { test, expect } from '@playwright/test';
import { resetData } from './helpers.mjs';
import { browserClerk } from './fake-clerk.mjs';

const flag = page => page.evaluate(() => localStorage.getItem('lg_auth') || '');
const fake = page => page.evaluate(() => window.__fakeClerk);
async function signInThroughClerk(page, how = 'log-in', email = 'clerk.student@gmail.com') {
  await page.click(`[data-t="${how}"]`);
  await page.waitForSelector('.cl-modalBackdrop');
  await page.fill('[data-fake="email"]', email);
  await Promise.all([page.waitForEvent('load'), page.click('[data-fake="done"]')]);
}
async function chooseTime(page) {
  await page.click('.mentor-btn'); await page.click('[data-path="judiciary"]');
  await page.locator('#book article', { hasText: 'Meera Kulkarni' }).locator('button:text-is("Book")').click();
  await page.click('[data-t="dur-20"]');
  const slot = page.locator('#book button.chip[aria-label]:not([disabled])').first();
  const label = await slot.getAttribute('aria-label'); await slot.click();
  return label;
}

test('a first visit with no Clerk cookie and no flag loads nothing from Clerk, nor does a signed-out cookie', async ({ page, context }) => {
  await resetData();
  const { seen } = await browserClerk(context);
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await expect(page.locator('[data-t="log-in"]')).toBeVisible();
  await context.addCookies([{ name: '__client_uat', value: '0', url: page.url() }]);
  await page.reload(); await page.waitForSelector('.mentor-btn');
  await expect(page.locator('[data-t="log-in"]')).toBeVisible();
  expect(seen).toEqual([]);
});

test('starting sign-in sets the flag before the window opens and keeps it while Clerk works; closing the window clears it', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await page.click('[data-t="sign-up"]'); await page.waitForSelector('.cl-modalBackdrop');
  const o = (await fake(page)).opened[0];
  expect(o.kind).toBe('sign-up');
  expect(o.flag).toBe('1');
  expect(o.props.forceRedirectUrl.replace(/\?signedin=\d+/, '')).toBe(page.url());   // marked so Clerk's return loads a page (Task 31g)
  expect(await flag(page)).toBe('1');   // still set after Clerk reported "no user yet"
  const opts = (await fake(page)).loadOpts;
  expect(opts.appearance.options.termsPageUrl).toMatch(/\/#\/terms$/);
  expect(opts.appearance.options.privacyPageUrl).toMatch(/\/#\/privacy$/);
  await page.click('[data-fake="cancel"]');
  await expect.poll(() => flag(page)).toBe('');
  await expect(page.locator('[data-t="log-in"]')).toBeVisible();
});

test('after the sign-in reload the header is signed in with no click; refresh and a new tab keep it; log out clears it', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await signInThroughClerk(page, 'log-in', 'reload.student@gmail.com');
  await expect(page.locator('[data-t="acct-btn"]')).toContainText('Reload');
  await expect(page.locator('#my')).toBeVisible();
  await page.reload(); await expect(page.locator('[data-t="acct-btn"]')).toBeVisible();
  const tab = await context.newPage();
  await tab.goto('/'); await expect(tab.locator('[data-t="acct-btn"]')).toBeVisible();
  await tab.close();
  await page.click('[data-t="acct-btn"]'); await page.click('text=Manage account');
  expect((await fake(page)).profile).toBe(1);
  await page.click('[data-t="acct-btn"]'); await Promise.all([page.waitForEvent('load'), page.click('[data-t="log-out"]')]);   // Log out ends with a fresh page
  await expect(page.locator('[data-t="log-in"]')).toBeVisible();
  expect(await flag(page)).toBe('');
  expect(await page.evaluate(() => document.cookie)).toMatch(/(^|; )__client_uat=0(;|$)/);   // Clerk's session ended
  await page.reload(); await page.waitForSelector('.mentor-btn');
  await expect(page.locator('[data-t="log-in"]')).toBeVisible();
});

test('the Clerk cookie alone (no flag, as after a sign-in made before this fix) brings the signed-in header back on load', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await page.evaluate(() => { localStorage.setItem('fake_clerk_email', 'cookie.student@gmail.com'); localStorage.removeItem('lg_auth'); });
  await context.addCookies([{ name: '__client_uat_AbC123xy', value: String(Math.floor(Date.now() / 1000)), url: page.url() }, { name: '__client_uat', value: String(Math.floor(Date.now() / 1000)), url: page.url() }]);
  await page.reload();
  await expect(page.locator('[data-t="acct-btn"]')).toContainText('Cookie');
  expect(await flag(page)).toBe('1');
});

test('signing up from the booking gate comes back after the reload with the same mentor, length and time', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  const label = await chooseTime(page);
  await page.locator('[data-t="book-gate"] button:text-is("Sign up")').click();
  await page.waitForSelector('.cl-modalBackdrop');
  expect(JSON.parse((await fake(page)).opened[0].pending)).toMatchObject({ kind: 'book', dur: 20 });
  await page.fill('[data-fake="email"]', 'gate.clerk@gmail.com');
  await Promise.all([page.waitForEvent('load'), page.click('[data-fake="done"]')]);
  await page.waitForSelector('[data-t="name"]');
  await expect(page.locator('#book')).toContainText('Meera Kulkarni');
  await expect(page.locator('[data-t="dur-20"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator(`#book button.chip[aria-label="${label}"]`)).toHaveClass(/\bon\b/);
  await expect(page.locator('[data-t="email"]')).toHaveValue('gate.clerk@gmail.com');
  await expect(page.locator('[data-t="acct-btn"]')).toBeVisible();
});

test('a Clerk script that fails to load shows a message and Retry instead of Log in, and Retry works', async ({ page, context }) => {
  await resetData();
  const { fix } = await browserClerk(context, { broken: true });
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await page.evaluate(() => { localStorage.setItem('fake_clerk_email', 'retry.student@gmail.com'); localStorage.setItem('lg_auth', '1'); });
  await context.addCookies([{ name: '__client_uat', value: String(Math.floor(Date.now() / 1000)), url: page.url() }]);
  await page.reload();
  await expect(page.locator('[data-t="auth-down"]')).toContainText('Sign-in did not load');
  await expect(page.locator('[data-t="log-in"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);   // fits a phone header
  expect(await flag(page)).toBe('1');   // a failed load does not forget the sign-in
  fix();
  await page.click('[data-t="auth-retry"]');
  await expect(page.locator('[data-t="acct-btn"]')).toContainText('Retry');
  await expect(page.locator('[data-t="auth-down"]')).toHaveCount(0);
});

test('a mentor login through Clerk survives the reload and goes on to the access request form', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  await page.goto('/#/mentor'); await page.waitForSelector('[data-t="m-login"]');
  await page.click('[data-t="m-login"]'); await page.waitForSelector('.cl-modalBackdrop');
  expect((await fake(page)).opened[0].flag).toBe('1');
  await page.fill('[data-fake="email"]', 'clerk.mentor@gmail.com');
  await Promise.all([page.waitForEvent('load'), page.click('[data-fake="done"]')]);
  await expect(page.locator('[data-t="req-form"]')).toContainText('clerk.mentor@gmail.com');
});

test('Delete account with Clerk signs out, clears the flag and stays signed out after a reload', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await signInThroughClerk(page, 'sign-up', 'delete.student@gmail.com');
  await page.click('[data-t="acct-btn"]'); await page.click('[data-t="del-open"]');
  await Promise.all([page.waitForEvent('load'), page.click('[data-t="del-go"]')]);
  await expect(page.locator('[data-t="log-in"]')).toBeVisible();
  expect(await flag(page)).toBe('');
  expect(await page.evaluate(() => document.cookie)).toMatch(/(^|; )__client_uat=0(;|$)/);
  await page.reload(); await page.waitForSelector('.mentor-btn');
  await expect(page.locator('[data-t="log-in"]')).toBeVisible();
});

// Where the page stands after the sign-in reload: the details heading in view, not under anything, and the first empty field focused.
const landing = page => page.evaluate(() => {
  const box = document.getElementById('book-details'), h = box && box.querySelector('h3'), r = h && h.getBoundingClientRect();
  const empty = box && [...box.querySelectorAll('input:not([readonly]):not([type=file]),select,textarea')].find(x => !x.value);
  return { y: scrollY, top: r ? Math.round(r.top) : null, onTop: !!r && r.top >= 0 && r.bottom <= innerHeight && h.contains(document.elementFromPoint(r.left + 4, r.top + r.height / 2)),
    focused: document.activeElement && document.activeElement.dataset.t, firstEmpty: empty && empty.dataset.t, pending: sessionStorage.getItem('lg_pending') || '' };
});

test('after the sign-in reload from the booking gate the page lands on "Tell your mentor about you" with the first empty field focused, once', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await chooseTime(page);
  await page.click('[data-t="gate-login"]'); await page.waitForSelector('.cl-modalBackdrop');
  expect(JSON.parse((await fake(page)).opened[0].pending)).toMatchObject({ kind: 'book', spot: 'book-details', y: expect.any(Number) });
  await page.fill('[data-fake="email"]', 'land.student@gmail.com');
  await page.evaluate(() => { history.scrollRestoration = 'manual'; });   // Clerk's redirect back is a fresh load at the top, not a reload
  await Promise.all([page.waitForEvent('load'), page.click('[data-fake="done"]')]);
  await page.waitForSelector('[data-t="name"]');
  await expect.poll(async () => (await landing(page)).onTop).toBe(true);
  const at = await landing(page);
  expect(at.firstEmpty).toBeTruthy();
  expect(at.focused).toBe(at.firstEmpty);
  expect(at.pending).toBe('');
  await page.reload(); await page.waitForSelector('[data-t="acct-btn"]');   // once: a plain reload afterwards does not jump
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => document.getElementById('book-details'))).toBeNull();
});

test('cancelling the Clerk window clears the saved position; a later reload does not scroll', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await chooseTime(page);
  await page.click('[data-t="gate-login"]'); await page.waitForSelector('.cl-modalBackdrop');
  await page.click('[data-fake="cancel"]');
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('lg_pending') || '')).toBe('');
  await page.evaluate(() => { history.scrollRestoration = 'manual'; scrollTo(0, 0); });
  await page.reload(); await page.waitForSelector('.mentor-btn'); await page.waitForTimeout(500);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('an expired or broken saved position, or a missing section, leaves the page at the top and does not throw', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await page.evaluate(() => { localStorage.setItem('fake_clerk_email', 'old.student@gmail.com'); localStorage.setItem('lg_auth', '1'); history.scrollRestoration = 'manual'; });
  await context.addCookies([{ name: '__client_uat', value: String(Math.floor(Date.now() / 1000)), url: page.url() }]);
  for (const p of [{ kind: 'book', mentorId: 'm1', dur: 20, spot: 'book-details', y: 4000, at: Date.now() - 31 * 60000 },
    { kind: 'spot', spot: 'no-such-section', y: 4000, at: Date.now() }, '{broken']) {
    await page.evaluate(v => { scrollTo(0, 0); sessionStorage.setItem('lg_pending', typeof v === 'string' ? v : JSON.stringify(v)); }, p);
    await page.reload(); await page.waitForSelector('[data-t="acct-btn"]'); await page.waitForTimeout(500);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    expect(await page.evaluate(() => sessionStorage.getItem('lg_pending') || '')).toBe('');
  }
  expect(errors).toEqual([]);
});

test('a student sent through sign-in from "Pay now" on a tracked booking comes back to the Track section', async ({ page, context }) => {
  await resetData();
  await browserClerk(context);
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await page.evaluate(() => { history.scrollRestoration = 'manual'; document.getElementById('track').scrollIntoView(); });
  await page.evaluate(() => document.querySelector('#app')._vnode.component.proxy.payRetry('booking', 'BK-X', 't'));
  await page.waitForSelector('.cl-modalBackdrop');
  expect(JSON.parse((await fake(page)).opened[0].pending)).toMatchObject({ kind: 'spot', spot: 'track' });
  await page.evaluate(() => scrollTo(0, 0));
  await Promise.all([page.waitForEvent('load'), page.click('[data-fake="done"]')]);
  await page.waitForSelector('[data-t="acct-btn"]');
  await expect.poll(() => page.evaluate(() => Math.abs(Math.round(document.getElementById('track').getBoundingClientRect().top)) < 40)).toBe(true);
});
