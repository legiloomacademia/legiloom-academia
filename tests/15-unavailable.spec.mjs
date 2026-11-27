// When the server cannot be reached the page shows an error screen. It never runs a demo in the browser.
// Runs in both projects (desktop and phone).
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const HEALTH = '**/api/health';
const OK = { ok: true, db: true, demo: false };
const heading = page => page.getByRole('heading', { level: 1, name: "We'll be right back", exact: true });
const retryButton = page => page.getByRole('button', { name: 'Try again', exact: true });

// Records API calls, and the start-up intervals.
async function watch(page) {
  const seen = { health: 0, other: [] };
  page.on('request', r => {
    const p = new URL(r.url()).pathname;
    if (p === '/api/health') seen.health++; else if (p.startsWith('/api/')) seen.other.push(p);
  });
  await page.addInitScript(() => {
    window.__intervals = [];
    const real = window.setInterval;
    window.setInterval = (fn, ms, ...a) => { window.__intervals.push(ms); return real(fn, ms, ...a); };
  });
  return seen;
}
const polls = page => page.evaluate(() => (window.__intervals || []).filter(ms => ms === 3000 || ms === 15000).sort((a, b) => a - b));

async function onlyErrorScreen(page) {
  await expect(heading(page)).toBeVisible();
  await expect(retryButton(page)).toBeVisible();
  await expect(page.locator('main')).toHaveCount(1);
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('#book, #rs-form, form, input, textarea, select, .demo-bar, [role=dialog]')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('mbdemo:v3'))).toBeNull();
}

const DOWN = {
  'the request fails': r => r.abort(),
  'health returns 500 with ok and db true': r => r.fulfill({ status: 500, json: { ok: true, db: true } }),
  'health returns 503': r => r.fulfill({ status: 503, json: { ok: false, db: false } }),
  'health returns 200 with ok:false': r => r.fulfill({ json: { ok: false, db: true } }),
  'health returns 200 without a database': r => r.fulfill({ json: { ok: true, db: false } }),
  'health returns something that is not JSON': r => r.fulfill({ contentType: 'text/html', body: '<p>oops</p>' })
};
for (const [name, handler] of Object.entries(DOWN)) {
  test(`error screen when ${name}`, async ({ page }) => {
    const seen = await watch(page);
    await page.route(HEALTH, handler);
    await page.goto('/');
    await onlyErrorScreen(page);
    expect(seen.health, 'one try and one retry').toBe(2);
    expect(seen.other, 'no data loads while down').toEqual([]);
    expect(await polls(page), 'no polling while down').toEqual([]);
  });
}

test('error screen replaces the mentor, admin, terms and privacy screens', async ({ page }) => {
  await page.route(HEALTH, r => r.abort());
  for (const hash of ['#/mentor', '#/admin', '#/terms', '#/privacy']) {
    await page.goto('about:blank'); await page.goto('/' + hash);
    await onlyErrorScreen(page);
  }
});

test('one failed try followed by a good one starts the page', async ({ page }) => {
  let n = 0;
  await page.route(HEALTH, r => (++n === 1 ? r.abort() : r.continue()));
  await page.goto('/');
  await expect(page.locator('#book article').first()).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
  expect(n).toBe(2);
});

test('each try waits 8 seconds, and the page stays up during the first check', async ({ page }) => {
  const seen = await watch(page);
  await page.clock.install();
  await page.route(HEALTH, () => {});
  await page.goto('/');
  await expect.poll(() => seen.health).toBe(1);
  await page.clock.runFor(6000);
  expect(seen.health).toBe(1);
  await expect(page.locator('#track')).toBeVisible();
  await page.clock.runFor(2500);
  await expect.poll(() => seen.health).toBe(2);
  await expect(heading(page)).toHaveCount(0);
  await page.clock.runFor(8500);
  await onlyErrorScreen(page);
  expect(seen.health).toBe(2);
});

test('Try again: pending state, one check per press, then the page starts once', async ({ page }) => {
  const seen = await watch(page);
  await page.route(HEALTH, r => r.abort());
  await page.goto('/');
  await expect(heading(page)).toBeVisible();
  const button = page.locator('main button');

  // Still down: the check is held open so the pending state can be seen.
  const held = [];
  await page.unroute(HEALTH);
  await page.route(HEALTH, r => { held.push(r); });
  await button.focus(); await page.keyboard.press('Enter');
  await expect(button).toBeDisabled();
  await expect(button).toHaveText('Checking…');
  await button.evaluate(b => { b.click(); b.click(); });
  await expect.poll(() => held.length).toBe(1);
  await held[0].abort();
  await expect.poll(() => held.length).toBe(2);
  await held[1].abort();
  await expect(retryButton(page)).toBeEnabled();
  await expect(retryButton(page)).toBeFocused();
  await expect(page.getByRole('status')).toContainText('Still not loading');
  expect(held.length).toBe(2);
  expect(seen.other).toEqual([]);

  // Back up.
  await page.unroute(HEALTH);
  await retryButton(page).click();
  await expect(page.locator('#book article').first()).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
  await expect.poll(() => polls(page)).toEqual([3000, 15000]);
  expect(seen.other.filter(p => p === '/api/mentors')).toHaveLength(1);
});

test('Try again opens the screen that was asked for', async ({ page }) => {
  await page.route(HEALTH, r => r.abort());
  await page.goto('/#/mentor');
  await expect(heading(page)).toBeVisible();
  await page.unroute(HEALTH);
  await page.route(HEALTH, r => r.fulfill({ json: OK }));
  await retryButton(page).click();
  await expect(page.getByRole('heading', { name: 'Mentor login' })).toBeVisible();
});

test('the error screen takes focus on its heading when it appears', async ({ page }) => {
  await page.route(HEALTH, r => r.abort());
  await page.goto('/');
  await expect(heading(page)).toBeFocused();
});

test('Try again scrolls to the section in the address', async ({ page }) => {
  await page.route(HEALTH, r => r.abort());
  await page.goto('/#track');
  await expect(heading(page)).toBeVisible();
  await page.unroute(HEALTH);
  await retryButton(page).click();
  await expect(page.locator('#track')).toBeInViewport();
});

test('error screen fits a 360px phone and passes axe', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.route(HEALTH, r => r.abort());
  await page.goto('/');
  await expect(heading(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const box = await retryButton(page).boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.y + box.height).toBeLessThanOrEqual(640);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
