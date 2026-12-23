// Task 39: uploads up to 10 MB. The page and the server share one limit, and a full-size file survives the round trip through local D1.
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { api, adminToken, resetData, student, paperBody, challenge, firstOpenSlot, signInAs, onlyDesktop } from './helpers.mjs';

onlyDesktop(test);

const MB = 1048576, TEN = 10 * MB;
const file = (name, bytes) => ({ name, data: bytes.toString('base64') });

test('a 10 MB booking paper and research paper go up and come back byte for byte', async () => {
  await resetData();
  const mentor = (await api('GET', '/api/mentors')).data.mentors.find(m => m.cats.includes('research'));
  const paper = file('booking.pdf', randomBytes(TEN)), research = file('research.pdf', randomBytes(TEN));
  const who = 'upload.test@gmail.com';
  const b = await api('POST', '/api/bookings', student({ mentorId: mentor.id, slot: await firstOpenSlot(mentor.id), email: who, paper }), '', who);
  expect(b.status, b.data.error).toBe(200);
  const r = await api('POST', '/api/research', paperBody({ file: research, ...(await challenge()) }), '', who);
  expect(r.status, r.data.error).toBe(200);
  const own = await adminToken();
  const data = (await api('GET', '/api/admin/data', null, own)).data;
  for (const [kind, id, sent] of [['bookings', b.data.booking.id, paper], ['research', r.data.submission.id, research]]) {
    const rec = data[kind === 'bookings' ? 'bookings' : 'research'].find(x => x.id === id);
    const got = await api('GET', '/api/admin/files/' + (rec.paper || rec.file).id, {}, own);
    expect(got.status).toBe(200);
    expect(got.data.file.data === sent.data, id + ' came back unchanged').toBe(true);
  }
});

const openPaperForm = async page => {
  await signInAs(page); await page.goto('/'); await page.click('[data-t="rs-open"]'); await page.waitForSelector('#rs-form');
};

test('the page takes its limit from the server', async ({ page }) => {
  await page.route('**/api/health', r => r.fulfill({ json: { ok: true, db: true, demo: true, payments: 'demo', maxMB: 2 } }));
  await openPaperForm(page);
  await expect(page.locator('#rs-file-label').locator('xpath=..')).toContainText('up to 2 MB');
});

test('the page accepts a file of exactly 10 MB and refuses one byte more', async ({ page }) => {
  await openPaperForm(page);
  const box = page.locator('#rs-file-label').locator('xpath=..'), input = page.locator('[data-t="rs-file"]');
  await expect(box).toContainText('up to 10 MB');
  await input.setInputFiles({ name: 'full.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(TEN, 1) });
  await expect(page.locator('#rs-form')).toContainText('full.pdf · 10.0 MB');
  await input.setInputFiles({ name: 'over.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(TEN + 1, 1) });
  await expect(page.locator('.toast')).toContainText('File is too large. The limit is 10 MB.');
});
