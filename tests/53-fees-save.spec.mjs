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
