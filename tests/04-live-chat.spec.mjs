// Live chat between a student and a mentor in two separate browser windows.
import { test } from '@playwright/test';
import { api, check as T, resetData, mentorToken, firstOpenSlot, watchErrors, onlyDesktop } from './helpers.mjs';

onlyDesktop(test);

test('live chat: messages arrive without reload, unread badges, masking, Zoom button lifecycle', async ({ browser }) => {
  await resetData();
  const phone = '98' + String(Date.now()).slice(-8);
  const bk = (await api('POST', '/api/bookings', { mentorId: 'm2', slot: await firstOpenSlot('m2'), agree: true, name: 'Live Chat Tester', phone, college: 'Test College', degree: 'BA LLB', sem: '5', lang: 'English', doubt: 'Testing live chat between student and mentor', email: 'live@example.com' })).data.booking;
  T('booking created', bk && bk.id);
  const tok = await mentorToken('9876543211');
  await api('POST', '/api/mentor/bookings/' + bk.id + '/action', { action: 'accept' }, tok);

  await test.step('message endpoints are private and incremental', async () => {
    T('student messages: wrong phone blocked', (await api('POST', '/api/bookings/' + bk.id + '/msgs', { phone: '9811100000', since: 0 })).status === 404);
    T('mentor messages: no login blocked', (await api('GET', '/api/mentor/bookings/' + bk.id + '/msgs?since=0')).status >= 400);
    await api('POST', '/api/bookings/' + bk.id + '/msg', { phone, text: 'first' });
    const m1 = (await api('POST', '/api/bookings/' + bk.id + '/msgs', { phone, since: 0 })).data.messages;
    T('history comes back with timestamps', m1.length === 1 && m1[0].ts > 0, m1);
    T('"since" returns only newer messages', (await api('POST', '/api/bookings/' + bk.id + '/msgs', { phone, since: m1[0].ts })).data.messages.length === 0);
    T('mentor can read the messages', (await api('GET', '/api/mentor/bookings/' + bk.id + '/msgs?since=0', null, tok)).data.messages.length === 1);
  });

  const sc = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const mc = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await mc.addInitScript(t => { localStorage.setItem('mb_mtoken', t); localStorage.setItem('mb_mname', 'Rohan Deshpande'); }, tok);
  const sp = await sc.newPage(); const mp = await mc.newPage();
  const sErrs = watchErrors(sp), mErrs = watchErrors(mp);

  await test.step('two windows chat live', async () => {
    await sp.goto('/#track'); await sp.waitForTimeout(900);
    await sp.fill('[data-t="trk-id"]', bk.id); await sp.fill('[data-t="trk-phone"]', phone); await sp.click('#track button:has-text("Check status")');
    await sp.waitForSelector('[data-t="trk-res"]');
    T('student chat shows the Live marker', await sp.isVisible('[data-t="trk-live"]'));
    await mp.goto('/#/mentor'); await mp.waitForSelector('button.row');
    const row = mp.locator('button.row', { hasText: bk.id });
    await mp.locator('button.row').filter({ hasNotText: bk.id }).first().click(); await mp.waitForTimeout(300);
    await api('POST', '/api/bookings/' + bk.id + '/msg', { phone, text: 'second while mentor looks elsewhere' });
    T('mentor sees an unread badge on the other booking', await row.locator('[data-t="m-unread"]').waitFor({ timeout: 20000 }).then(() => true).catch(() => false));
    await row.click(); await mp.waitForSelector('[data-t="m-live"]');
    T('badge clears when the booking is opened', (await row.locator('[data-t="m-unread"]').count()) === 0);
    await mp.fill('[data-t="m-chat"]', 'Hi, mentor here. Live test 1'); await mp.click('#m-detail .chatin button');
    T('student receives the mentor message without reloading', await sp.waitForFunction(() => /Live test 1/.test(document.querySelector('#track .chatlog').textContent), null, { timeout: 8000 }).then(() => true).catch(() => false));
    await sp.fill('[data-t="trk-chat"]', 'Student reply, live test 2'); await sp.click('#track .chatin button');
    T('mentor receives the student message without reloading', await mp.waitForFunction(() => /live test 2/.test(document.querySelector('#m-detail .chatlog').textContent), null, { timeout: 8000 }).then(() => true).catch(() => false));
    await sp.waitForTimeout(3500);
    T('no duplicate messages after polling', (await sp.textContent('#track .chatlog')).split('live test 2').length - 1 === 1);
    await sp.fill('[data-t="trk-chat"]', 'call me 98220 11111'); await sp.click('#track .chatin button');
    T('a typed phone number arrives masked', await mp.waitForFunction(() => { const t = document.querySelector('#m-detail .chatlog').textContent; return /hidden/.test(t) && !/98220 11111/.test(t); }, null, { timeout: 8000 }).then(() => true).catch(() => false));
  });

  await test.step('read state survives a reload', async () => {
    await mp.locator('button.row').filter({ hasNotText: bk.id }).first().click(); await mp.waitForTimeout(400);
    await mp.reload(); await mp.waitForSelector('button.row'); await mp.waitForTimeout(800);
    await mp.locator('button.row').filter({ hasNotText: bk.id }).first().click(); await mp.waitForTimeout(400);
    T('no stale unread badge after reload', (await mp.locator('button.row', { hasText: bk.id }).locator('[data-t="m-unread"]').count()) === 0);
  });

  await test.step('student Zoom button appears with the link and goes away after the session', async () => {
    await api('POST', '/api/mentor/bookings/' + bk.id + '/link', { url: 'zoom.us/j/123456789' }, tok);
    await sp.click('#track button:has-text("Check status")'); await sp.waitForSelector('[data-t="trk-call"]', { timeout: 5000 }).catch(() => {});
    const [pop] = await Promise.all([sc.waitForEvent('page', { timeout: 5000 }).catch(() => null), sp.click('[data-t="trk-call"]').catch(() => {})]);
    T('student Join on Zoom opens the link in a new tab', !!pop);
    if (pop) await pop.close().catch(() => {});
    await api('POST', '/api/mentor/bookings/' + bk.id + '/action', { action: 'done' }, tok);
    await sp.click('#track button:has-text("Check status")'); await sp.waitForTimeout(1200);
    T('Join on Zoom hidden after the session is marked held', !(await sp.isVisible('[data-t="trk-call"]')));
  });

  T('no page errors in either window', sErrs.length === 0 && mErrs.length === 0, [...sErrs, ...mErrs]);
  await sc.close(); await mc.close();
});
