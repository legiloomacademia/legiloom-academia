// Showcase sample data used by the client's demo guide: fixed IDs, mobile 98000 00001 (and 98000 00002 for Meera's request).
// Checks each item shows the feature the guide points to, that the actions work, and that a reset brings them back.
import { test } from '@playwright/test';
import { api, check, resetData, mentorLoginUI, watchErrors, onlyDesktop } from './helpers.mjs';

onlyDesktop(test);
const PHONE = '9800000001';

async function track(page, id, phone = PHONE) {
  await page.goto('/'); await page.waitForTimeout(600);
  await page.fill('[data-t="trk-id"]', id); await page.fill('[data-t="trk-phone"]', phone);
  await page.click('#track button:has-text("Check status")');
  await page.waitForSelector('[data-t="trk-res"]');
  return page.locator('[data-t="trk-res"]');
}
async function rsTrack(page, id) {
  await page.goto('/'); await page.waitForTimeout(600);
  await page.fill('[data-t="rs-id"]', id);
  const tel = page.locator('#research .card', { hasText: 'Track my submission' }).locator('input[type=tel]');
  await tel.fill(PHONE);
  await page.click('#research button:has-text("Check status")');
  await page.waitForSelector('#rs-result');
  return page.locator('#rs-result');
}

test('showcase data: every guide example shows its feature and the actions work', async ({ page }) => {
  const errs = watchErrors(page);
  await resetData();

  // BK-2001: confirmed with Meera, Zoom link set, chat with a hidden number
  let res = await track(page, 'BK-2001');
  const t1 = await res.innerText();
  check('BK-2001 is confirmed with Adv. Meera Kulkarni', /Meera Kulkarni/.test(t1) && /confirm/i.test(t1), t1.slice(0, 200));
  check('BK-2001 shows "Join on Zoom"', await page.locator('[data-t="trk-call"]').isVisible());
  check('BK-2001 chat shows 4 messages', (await page.locator('[data-t="trk-res"] .msg').count()) === 4);
  check('BK-2001 chat shows a hidden phone number', t1.includes('[number hidden]'));
  await page.fill('[data-t="trk-chat"]', 'Call me on 98000 00001 please');
  await page.keyboard.press('Enter'); await page.waitForTimeout(800);
  check('a new student message with a number is masked', (await res.innerText()).includes('Call me on [number hidden] please'));

  // BK-2002: finished free research session with the mentor's review and a feedback form
  res = await track(page, 'BK-2002');
  const t2 = await res.innerText();
  check('BK-2002 is with Dr. Kavita Rao', /Kavita Rao/.test(t2), t2.slice(0, 200));
  check('BK-2002 shows the mentor\'s paper review', /review of your paper/i.test(t2) && /OSCOLA/.test(t2));
  check('BK-2002 asks for feedback', /How was your session\?/.test(t2));
  await page.locator('.stars button').nth(4).click();
  await page.click('[data-t="trk-fb"]'); await page.waitForTimeout(800);
  check('feedback is accepted', /Thanks for your feedback \(5★\)/.test(await res.innerText()));

  // BK-2003: mentor offered new times; the student picks one
  res = await track(page, 'BK-2003');
  const t3 = await res.innerText();
  check('BK-2003 shows two offered slots', /offered these slots/.test(t3) && (await res.locator('button.chip').count()) === 2, t3.slice(0, 300));
  await res.locator('button.chip').first().click(); await page.waitForTimeout(900);
  check('picking a slot confirms BK-2003', (await api('POST', '/api/bookings/lookup', { id: 'BK-2003', phone: PHONE })).data.booking.status === 'confirmed');

  // RS-2001: finished check with a report; RS-2002: payment failed, pay again
  let rs = await rsTrack(page, 'RS-2001');
  const r1 = await rs.innerText();
  check('RS-2001 shows the result (12% similarity, 6% AI)', /12%/.test(r1) && /6%/.test(r1), r1.slice(0, 300));
  check('RS-2001 report downloads', (await api('POST', '/api/research/report', { id: 'RS-2001', phone: PHONE })).data.file?.name === 'Report RS-2001.pdf');
  rs = await rsTrack(page, 'RS-2002');
  check('RS-2002 says the payment failed and offers to pay', /didn't go through/.test(await rs.innerText()));
  await rs.locator('button', { hasText: 'now' }).click(); await page.waitForTimeout(900);
  check('paying again moves RS-2002 to received', (await api('POST', '/api/research/lookup', { id: 'RS-2002', phone: PHONE })).data.submission.status === 'received');

  // A wrong mobile shows the error and hides the earlier result (the Check status button used to fail silently)
  await track(page, 'BK-2004', '9800000002');
  await page.fill('[data-t="trk-phone"]', PHONE);
  await page.click('#track button:has-text("Check status")'); await page.waitForTimeout(1200);
  check('wrong mobile: "No booking found" is shown', (await page.locator('#track .err').allInnerTexts()).join(' ').includes('No booking found'));
  check('wrong mobile: the earlier result is hidden', (await page.locator('[data-t="trk-res"]').count()) === 0);
  await page.fill('[data-t="trk-id"]', 'BK-9999'); await page.click('#track button:has-text("Check status")'); await page.waitForTimeout(1200);
  check('unknown booking ID: "No booking found" is shown', (await page.locator('#track .err').allInnerTexts()).join(' ').includes('No booking found'));

  // Mentor side: Meera sees BK-2004 waiting and BK-2001 with its link
  await mentorLoginUI(page, 'Meera');
  const portal = await page.locator('main').innerText();
  check('Meera sees Rohan Gupta\'s request', /Rohan Gupta/.test(portal), portal.slice(0, 400));
  check('Meera sees Ananya Verma\'s confirmed session', /Ananya Verma/.test(portal));

  // Reset brings every showcase item back to its starting state
  await resetData();
  const back = await Promise.all([['BK-2001', PHONE], ['BK-2002', PHONE], ['BK-2003', PHONE], ['BK-2004', '9800000002']].map(([id, phone]) => api('POST', '/api/bookings/lookup', { id, phone })));
  check('after reset: BK-2001..2004 are confirmed, done (no feedback), repick, await', back.map(b => b.data.booking.status + (b.data.booking.feedback ? '+fb' : '')).join(',') === 'confirmed,done,repick,await', back.map(b => b.data.booking?.status));
  check('after reset: RS-2002 payment is failed again', (await api('POST', '/api/research/lookup', { id: 'RS-2002', phone: PHONE })).data.submission.pay === 'failed');
  const real = errs.filter(e => !/status of 404/.test(e)); // the wrong-mobile lookups above answer 404 on purpose
  check('no page errors', real.length === 0, real);
});
