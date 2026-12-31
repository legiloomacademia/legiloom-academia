// Task 35: saving fees skips untouched rows, saves the valid changed rows, and names the rest.
import { test, expect } from '@playwright/test';
import { onRequest } from '../functions/api/[[path]].js';
import { createCore } from '../functions/lib/core.mjs';
import { HOURS } from '../public/config.mjs';
import { memoryStore } from './memory-store.mjs';
import { sessKey, studentAuth, testClerk, STUDENT, resetData, api, signIn } from './helpers.mjs';

const LIVE = 'https://academia.legiloom.org';
const mentor = (id, name, fees, x = {}) => ({ id, name, email: id + '@example.com', phone: '98111000' + id.slice(1).padStart(2, '0'), cat: 'litigation', active: true, fees, avail: [0, 1, 2, 3, 4, 5, 6].flatMap(d => HOURS.map(h => d + '-' + h)), ...x });

// A production site: m1 and m4 are priced, m2 and m3 are approved mentors whose fees are not set yet.
async function site() {
  const store = memoryStore(), core = createCore({ store, env: { SITE_URL: LIVE }, clerk: testClerk() });
  await store.put('mentor', 'm1', mentor('m1', 'Asha Rao', { p10: 49, p20: 99 }));
  await store.put('mentor', 'm2', mentor('m2', 'Bina Shah', { p10: 0, p20: 0 }, { hidden: true }));
  await store.put('mentor', 'm3', mentor('m3', 'Chitra Nair', { p10: 0, p20: 0 }, { active: false }));
  await store.put('mentor', 'm4', mentor('m4', 'Dev Rao', { p10: 49, p20: 99 }));
  await store.put('sess', sessKey('own'), { role: 'owner', sub: 'x', exp: Date.now() + 1e6 });
  const put = fees => core.handle('PUT', '/api/admin/fees', { fees }, '1.1.1.1', { admin: 'own' }, undefined, studentAuth('PUT', '/api/admin/fees', STUDENT, false));
  const fee = async id => (await store.get('mentor', id)).fees;
  return { put, fee };
}
test.describe('server', () => {
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project');
  test('an untouched row with 0 or an empty box never blocks a save', async () => {
    const s = await site();
    const r = await s.put({ m1: { p10: 11, p20: 11 }, m2: { p10: 0, p20: 0 }, m3: { p10: '', p20: '' }, m4: { p10: 49, p20: 99 } });
    expect(r.status).toBe(200); expect(r.data.saved).toBe(1); expect(r.data.msg).toContain('Students see the new prices now');
    expect(await s.fee('m1')).toEqual({ p10: 11, p20: 11 });
  });
  test('valid changed rows are saved and each invalid changed row is named', async () => {
    const s = await site();
    const r = await s.put({ m1: { p10: 11, p20: 11 }, m2: { p10: 0, p20: 20 }, m3: { p10: 5.5, p20: 5 }, m4: { p10: 60, p20: 120 } });
    expect(r.status).toBe(200); expect(r.data.saved).toBe(2);
    expect(Object.keys(r.data.fields).sort()).toEqual(['m2', 'm3']);
    expect(r.data.msg).toMatch(/Saved 2 mentors\. Not saved: Bina Shah.*Chitra Nair/);
    expect(await s.fee('m4')).toEqual({ p10: 60, p20: 120 }); expect(await s.fee('m2')).toEqual({ p10: 0, p20: 0 });
  });
  test('when no changed row is valid the answer is a 400 with {error, fields} and nothing is saved', async () => {
    const s = await site();
    const r = await s.put({ m1: { p10: 0, p20: 99 } });
    expect(r.status).toBe(400); expect(r.data.error).toContain('Asha Rao'); expect(Object.keys(r.data.fields)).toEqual(['m1']);
    expect(await s.fee('m1')).toEqual({ p10: 49, p20: 99 });
  });
});

test.describe('page', () => {
  test('both Save fees buttons save the valid row, name the bad one in the card, and flag its box', async ({ page }) => {
    const at = await resetData();
    await api('POST', '/api/admin/mentors/m5/action', { action: 'pause' }, at); await api('PUT', '/api/admin/fees', { fees: { m5: { p10: 0, p20: 0 } } }, at);
    await signIn(page.context(), { admin: at });
    await page.goto('/#/admin'); await page.click('[data-tab="settings"]');
    await expect(page.locator('[data-fee="m5"]')).toContainText('Not set yet');
    await expect(page.locator('[data-fee="m1"]')).not.toContainText('Not set yet');
    await page.fill('[data-t="fee10-m1"]', '77'); await page.fill('[data-t="fee10-m3"]', '99.5');
    await page.click('[data-t="fees-save-top"]');
    const msg = page.locator('[data-t="fees-msg"]');
    await expect(msg).toContainText('Saved 1 mentor'); await expect(msg).toContainText('Not saved:');
    await expect(page.locator('[data-t="fee10-m3"]')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('[data-t="fee10-m1"]')).not.toHaveAttribute('aria-invalid', 'true');
    expect((await api('GET', '/api/mentors')).data.mentors.find(m => m.id === 'm1').fees.p10).toBe(77);
    await expect(page.locator('[data-t="fee10-m3"]')).toHaveValue('99.5');   // the bad row keeps what was typed
    await page.fill('[data-t="fee10-m3"]', '123'); await page.click('[data-t="fees-save"]');
    await expect(msg).toContainText('Students see the new prices now'); await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

// Task 40: the fees card on a phone, and saves that are never undone by an older reply.
test.describe('phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'Phone project only');
  test.use({ viewport: { width: 375, height: 812 } });

  async function openFees(page) {
    const at = await resetData();
    await signIn(page.context(), { admin: at });
    await page.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
    await page.clock.install();   // lets a test fire the console's 15 second refresh
    await page.goto('/#/admin'); await page.click('[data-tab="settings"]');
    await expect(page.locator('[data-t="fee10-m1"]')).toHaveValue(/\d/);
    return at;
  }
  const box = (page, id, n) => page.locator(`[data-t="fee${n}-${id}"]`);
  const fees = async id => (await api('GET', '/api/mentors')).data.mentors.find(m => m.id === id).fees;
  // Starts the console's refresh now and keeps its reply, read before any later save, until release() is called.
  async function holdRefresh(page) {
    let release, held; const gate = new Promise(r => release = r), got = new Promise(r => held = r);
    await page.route('**/api/admin/data', async route => { const response = await route.fetch(); held(); await gate; await route.fulfill({ response }); }, { times: 1 });
    await page.clock.fastForward(15000); await got;
    return async () => { const done = page.waitForEvent('requestfinished', r => r.url().endsWith('/api/admin/data')); release(); await done; await page.waitForTimeout(300); };
  }
  async function save(page) {
    const done = page.waitForResponse('**/api/admin/data');
    await page.click('[data-t="fees-save"]'); await done;
  }

  for (const width of [360, 375, 760]) {
    test(`both fee boxes are fully on screen at ${width}px, side by side and 16px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      await openFees(page);
      // Bounding boxes, before anything is filled or clicked in the card: fill() scrolls sideways and would hide the bug.
      for (const row of await page.locator('[data-fee]').all()) {
        const [a, b] = await Promise.all((await row.locator('input').all()).map(i => i.boundingBox()));
        for (const r of [a, b]) { expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x + r.width).toBeLessThanOrEqual(width); }
        expect(a.y).toBe(b.y); expect(b.x).toBeGreaterThan(a.x + a.width);
      }
      await expect(box(page, 'm1', 10)).toHaveCSS('font-size', '16px');
      await expect(page.locator('[data-fee="m1"]').getByText('10-minute fee (₹)')).toBeVisible();
      await expect(page.locator('[data-fee="m1"]').getByText('20-minute fee (₹)')).toBeVisible();
    });
  }

  test('a delayed old reply does not bring back the old fee', async ({ page }) => {
    await openFees(page);
    const release = await holdRefresh(page);
    await box(page, 'm1', 10).fill('77'); await save(page);
    await release();
    await expect(box(page, 'm1', 10)).toHaveValue('77');
    await page.click('[data-t="fees-save"]');
    await expect(page.locator('[data-t="fees-msg"]')).toContainText('No fee changed');
    expect((await fees('m1')).p10).toBe(77);
  });

  test('a delayed old reply does not bring back old settings', async ({ page }) => {
    await openFees(page);
    const release = await holdRefresh(page);
    await page.fill('[data-t="set-check"]', '321');
    const done = page.waitForResponse('**/api/admin/data'); await page.click('[data-t="set-save"]'); await done;
    await release();
    await expect(page.locator('[data-t="set-check"]')).toHaveValue('321');
  });

  test('Save sends only changed rows, so a second Save never writes an old price', async ({ page }) => {
    const at = await openFees(page);
    await api('PUT', '/api/admin/fees', { fees: { m2: { p10: 222, p20: 333 } } }, at);   // changed on another device
    const sent = [];
    page.on('request', r => { if (r.method() === 'PUT') sent.push(Object.keys(r.postDataJSON().fees)); });
    await box(page, 'm1', 10).fill('77'); await save(page);
    await box(page, 'm3', 10).fill('88'); await save(page);
    expect(sent).toEqual([['m1'], ['m3']]);
    expect(await fees('m2')).toEqual({ p10: 222, p20: 333 });
  });

  test('a box typed in while a save is running keeps its value and is sent next time', async ({ page }) => {
    await openFees(page);
    let release; const gate = new Promise(r => release = r);
    await page.route('**/api/admin/fees', async route => { await gate; await route.continue(); }, { times: 1 });
    await box(page, 'm1', 10).fill('77'); await page.click('[data-t="fees-save"]');
    await box(page, 'm1', 20).fill('155'); await box(page, 'm3', 10).fill('88');
    const done = page.waitForResponse('**/api/admin/data'); release(); await done;
    await expect(box(page, 'm1', 20)).toHaveValue('155'); await expect(box(page, 'm3', 10)).toHaveValue('88');
    await save(page);
    expect((await fees('m1')).p20).toBe(155); expect((await fees('m3')).p10).toBe(88);
  });

  test('a refused fee is explained beside that mentor and at the top', async ({ page }) => {
    await openFees(page);
    await box(page, 'm3', 10).fill('99.5'); await page.click('[data-t="fees-save"]');
    await expect(page.locator('[data-t="fees-msg"]')).toContainText('Not saved:');
    await expect(page.locator('[data-fee="m3"] [data-t="fee-err-m3"]')).toHaveText(/^Not saved: enter a whole rupee amount from \d+$/);
    await expect(page.locator('[data-t^="fee-err-"]')).toHaveCount(1);
    await box(page, 'm3', 10).fill('99');   // typing clears it
    await expect(page.locator('[data-t="fee-err-m3"]')).toHaveCount(0);
  });
});
