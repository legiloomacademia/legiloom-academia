// End-to-end walkthrough through the real UI: student, mentor, admin owner, team member.
// Runs in both projects (desktop and phone).
import { test } from '@playwright/test';
import fs from 'node:fs';
import { check as T, resetData, mentorLoginUI, toastHas, solveChallenge, watchErrors, ADMIN, signInAs } from './helpers.mjs';

test('full walkthrough: research desk, free booking, chat, Zoom link, feedback, admin, team, warnings', async ({ page }, info) => {
  const W = page.viewportSize().width;
  const phone = W < 760;
  const PDF = info.outputPath('test-paper.pdf');
  fs.writeFileSync(PDF, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n' + 'research text '.repeat(200));
  const BAD = info.outputPath('bad.exe');
  fs.writeFileSync(BAD, 'MZ');
  const p = page;
  const errs = watchErrors(p);
  const has = re => toastHas(p, re);
  const toast = async () => { try { await p.waitForSelector('.toast', { timeout: 4000 }); return await p.textContent('.toast'); } catch (e) { return ''; } };
  const sleep = ms => p.waitForTimeout(ms);

  await resetData();
  await signInAs(p, 'kriti@college.edu');   // booking and sending papers need a signed-in student
  await p.goto('/'); await sleep(1500);

  let rsId, bkId, bkLink;
  await test.step('career paths and AI guide', async () => {
    await p.click('.mentor-btn'); await sleep(400);
    const pathIds = await p.$$eval('[data-path]', els => els.map(e => e.dataset.path));
    T('paths: research first, no abroad, new ones present', pathIds[0] === 'research' && !pathIds.includes('abroad') && ['clat', 'moot', 'adr', 'internship', 'other'].every(x => pathIds.includes(x)), pathIds.join(','));
    await p.click('[data-path="clat"]'); await sleep(600);
    T('CLAT path shows the CLAT mentor', (await p.textContent('#book')).includes('Ritika Sharma'));
    await p.fill('#q', 'I wrote a research paper on the DPDP Act and want to publish it in a good law journal');
    await p.click('#ask button.btn'); await p.waitForSelector('[data-t="ai-card"]', { timeout: 20000 });
    const steps = await p.$$('[data-t="ai-card"] .ai-steps li'); const aiText = await p.textContent('[data-t="ai-card"]');
    T('AI answer is descriptive (summary, 4+ steps, how a mentor helps)', steps.length >= 4 && aiText.length > 400 && /How a mentor helps/.test(aiText), steps.length + ' steps, ' + aiText.length + ' chars');
    T('AI routes research to the research mentors', /See research mentors/.test(aiText) && !/free/i.test(aiText));
  });

  await test.step('research submission, spam check, failed payment and retry', async () => {
    await p.click('#research button:has-text("Submit my paper")'); await p.waitForSelector('#rs-form');
    await p.fill('[data-t="rs-name"]', 'Meera Joshi'); await p.fill('[data-t="rs-mobile"]', '9822011111'); await p.fill('[data-t="rs-title"]', 'Data protection and consent under the DPDP Act');
    await p.fill('[data-t="rs-college"]', 'ILS Law College, Pune');
    await p.check('input[value="remove"]'); await p.fill('[data-t="rs-words"]', '4000');
    await p.setInputFiles('[data-t="rs-file"]', PDF); await sleep(300);
    T('pay button disabled until agreement', await p.isDisabled('[data-t="rs-pay"]'));
    await p.check('[data-t="rs-adult-yes"]'); await p.check('[data-t="rs-agree"]');
    await p.waitForFunction(() => /\d+ \+ \d+/.test(document.querySelector('[data-t="rs-chal"]').parentElement.textContent));
    await p.fill('[data-t="rs-chal"]', '0'); await p.click('[data-t="rs-pay"]'); await sleep(1800);
    T('wrong spam-check answer rejected', /verification|check/i.test(await p.textContent('#rs-form .err') || ''));
    await solveChallenge(p, '[data-t="rs-chal"]');
    T('pay button shows the removal price', /₹600/.test(await p.textContent('[data-t="rs-pay"]')));
    await p.click('[data-t="rs-pay"]'); await p.waitForSelector('#rs-form .okbox', { timeout: 8000 });
    const okTxt = await p.textContent('#rs-form .okbox'); rsId = (okTxt.match(/RS-\d+/) || [])[0];
    T('submitted with an ID and the 48-hour promise', !!rsId && /48 hours/.test(okTxt), okTxt);
    T('the confirmation shows the submission link', new RegExp('/#track\\?id=' + rsId + '&t=[A-Za-z0-9_-]{22}$').test(await p.inputValue('#rs-form [data-t="my-link"]')));
    await p.click('#rs-form .okbox button:has-text("Track this submission")'); await p.waitForSelector('#rs-result');
    T('tracking shows hours left', /hours left/.test(await p.textContent('#rs-result')));
    await p.check('.demo-bar input[type=checkbox]');
    await p.click('#rs-form button:has-text("Close")').catch(() => {});
    await p.click('#research button:has-text("Submit my paper")'); await p.waitForSelector('[data-t="rs-name"]');
    T('the paper fields are blank after the previous submission; the account fills its own email and phone', (await p.inputValue('[data-t="rs-title"]')) === '' && (await p.inputValue('[data-t="rs-email"]')) === 'kriti@college.edu');
    await p.fill('[data-t="rs-name"]', 'Arjun Rao'); await p.fill('[data-t="rs-mobile"]', '9822022222'); await p.fill('[data-t="rs-title"]', 'Arbitrability of IP disputes in India');
    await p.fill('[data-t="rs-college"]', 'Symbiosis Law School');
    await p.setInputFiles('[data-t="rs-file"]', PDF); await p.check('[data-t="rs-adult-yes"]'); await p.check('[data-t="rs-agree"]');
    await solveChallenge(p, '[data-t="rs-chal"]'); await p.click('[data-t="rs-pay"]');
    await p.waitForSelector('#rs-form :text("Payment didn\'t go through")', { timeout: 8000 });
    await p.uncheck('.demo-bar input[type=checkbox]');
    await p.click('#rs-form button:has-text("Try payment again")'); await sleep(1200);
    T('payment retry moves the paper to the queue', /received|review queue/i.test((await toast()) + (await p.textContent('#rs-result'))));
    await p.click('#research button:has-text("Submit my paper")').catch(() => {});
    await p.setInputFiles('[data-t="rs-file"]', BAD);
    T('.exe upload refused in the browser', await has(/Only PDF/));
  });

  await test.step('free research booking, tracking and masked chat', async () => {
    await p.click('#research button:has-text("See research mentors")'); await sleep(500);
    await p.locator('#book article', { hasText: 'Kavita Rao' }).locator('button:text-is("Book")').click();
    await p.waitForSelector('#book button.chip[aria-label]:not([disabled])');
    const slots = p.locator('#book button.chip[aria-label]:not([disabled])'); const n = await slots.count(); await slots.nth(Math.min(n - 1, 4)).click();
    await p.click('[data-t="dur-20"]');
    await p.fill('[data-t="name"]', 'Kriti Nair'); await p.fill('[data-t="phone"]', '9822033333');
    await p.fill('[data-t="college"]', 'NMIMS School of Law'); await p.selectOption('[data-t="degree"]', 'BA LLB'); await p.selectOption('[data-t="sem"]', '8');
    await p.fill('[data-t="doubt"]', 'Please review my draft paper and suggest suitable journals for it.');
    await p.setInputFiles('[data-t="paper-file"]', PDF); await p.check('[data-t="f-adult-yes"]'); await p.check('[data-t="agree"]');
    T('research booking button says free', /Request free session/.test(await p.textContent('[data-t="pay"]')));
    await p.click('[data-t="pay"]'); await p.waitForSelector('#book :text("Request sent")', { timeout: 8000 });
    const doneTxt = await p.textContent('#book'); bkId = (doneTxt.match(/BK-\d+/) || [])[0];
    T('booking confirmed with an ID', !!bkId && !/PIN/.test(doneTxt), doneTxt.slice(0, 200));
    bkLink = await p.inputValue('#book [data-t="my-link"]');
    T('the confirmation shows the booking link and a Copy link button', new RegExp('/#track\\?id=' + bkId + '&t=[A-Za-z0-9_-]{22}$').test(bkLink) && await p.isVisible('#book button:has-text("Copy link")'), bkLink);
    await p.click('#book button:has-text("Track this booking")'); await p.waitForSelector('[data-t="trk-res"]');
    T('Zoom button hidden before the mentor confirms', !(await p.$('[data-t="trk-call"]')));
    await p.fill('[data-t="trk-chat"]', 'Hello! My number is 98220 33333, call me'); await p.click('#track .chatin button');
    T('student chat masks the phone number (toast)', await has(/hidden/));
    await sleep(500);
    T('masked text in the chat log', !/98220 33333/.test(await p.textContent('#track .chatlog')));
  });

  await test.step('mentor: privacy, paper, review, accept, Zoom link, mark held', async () => {
    await mentorLoginUI(p, 'Kavita');
    await p.locator('.row', { hasText: bkId }).click(); await sleep(300);
    const det = await p.textContent('#m-detail');
    T('mentor sees no student phone or email', !/98220|9822033333|kriti@/.test(det));
    T('mentor sees the student message, masked', /Hello!/.test(det) && /hidden/.test(det));
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 6000 }).catch(() => null), p.click('#m-detail button:has-text("Download paper")')]);
    T('mentor downloads the attached paper', dl && /test-paper/.test(dl.suggestedFilename()), dl && dl.suggestedFilename());
    await p.fill('[data-t="m-review"]', 'Strong topic. Tighten section 2 and cite the 2023 rules.'); await p.click('button:has-text("Save review")');
    T('review saved', await has(/Review saved/));
    await p.click('#m-detail button:has-text("Accept this slot")'); await sleep(900);
    T('Join on Zoom disabled until a link is saved', await p.isDisabled('[data-t="m-call"]'));
    T('Zoom privacy tips shown', /Personal Meeting ID/.test(await p.textContent('[data-t="m-link-tips"]')));
    await p.fill('[data-t="m-link"]', 'https://meet.google.com/abc-defg-hij'); await p.click('[data-t="m-link-save"]');
    T('non-Zoom link rejected in the UI', await has(/Paste a Zoom meeting link/));
    await p.fill('[data-t="m-link"]', 'https://us05web.zoom.us/j/12345678901?pwd=abc'); await p.click('[data-t="m-link-save"]');
    T('Zoom link saved in the UI', await has(/Link saved/));
    const [pop] = await Promise.all([p.context().waitForEvent('page', { timeout: 5000 }).catch(() => null), p.click('[data-t="m-call"]')]);
    T('Join on Zoom opens a new tab', !!pop);
    if (pop) await pop.close().catch(() => {});
    await p.fill('[data-t="m-chat"]', 'See you at the slot. Email me at kavita@gmail.com'); await p.click('#m-detail .chatin button'); await sleep(600);
    T('mentor email masked in chat', !/kavita@gmail/.test(await p.textContent('#m-detail .chatlog')));
    await p.click('#m-detail button:has-text("Mark session held")'); await sleep(800);
    T('marked held, waiting for admin verification', /admin will confirm/i.test(await p.textContent('#m-detail')));
    await Promise.all([p.waitForEvent('load'), p.click('button:has-text("Log out")')]);   // Log out ends with a fresh page
  });

  await test.step('student: review, feedback, "something else" form', async () => {
    await p.goto(bkLink);
    await p.waitForSelector('[data-t="trk-res"]'); await sleep(1200);
    let tr = await p.textContent('[data-t="trk-res"]');
    T('student sees the mentor review and message', /Tighten section 2/.test(tr) && /See you at the slot/.test(tr));
    T('Join on Zoom hidden once the session is held', !(await p.$('[data-t="trk-call"]')) && !/98765/.test(tr));
    await p.locator('.stars button').nth(4).click(); await p.fill('#track textarea', 'Very helpful review of my draft'); await p.click('[data-t="trk-fb"]');
    T('feedback submitted', await has(/Thank you/));
    tr = await p.textContent('[data-t="trk-res"]');
    T('mentor contact never shown to the student', !/98765|example\.com/.test(tr));
    await p.fill('[data-t="oth-note"]', 'Guidance for an LLM in the UK and the Chevening scholarship');
    await p.selectOption('[data-t="oth-price"]', '₹750'); await p.fill('[data-t="oth-name"]', 'Rohan Das'); await p.fill('[data-t="oth-phone"]', '9822044444'); await p.fill('[data-t="oth-email"]', 'rohan.das@gmail.com');
    await solveChallenge(p, '[data-t="oth-chal"]'); await p.click('[data-t="oth-send"]'); await sleep(800);
    T('"something else" request sent', /Thanks! Our team/.test(await p.textContent('#other')));
  });

  await test.step('admin owner: verify, research desk, payouts, alerts, requests, mentors, team, settings', async () => {
    await p.goto('/#/admin'); await sleep(900);
    await p.fill('input[type=email]', ADMIN.email); await p.fill('input[type=password]', ADMIN.password); await p.click('main button:has-text("Log in")');
    await p.waitForSelector('[data-tab="bookings"]');
    const tabs = await p.$$eval('[data-tab]', e => e.map(x => x.dataset.tab));
    T('owner sees all sections', ['bookings', 'tx', 'research', 'feedback', 'payouts', 'requests', 'alerts', 'mail', 'mentors', 'team', 'settings'].every(t => tabs.includes(t)), tabs.join(','));
    await p.click('.a-filters button:has-text("To verify")'); await sleep(300);
    if (phone) await p.locator('.m-card', { hasText: bkId }).click(); else await p.locator('tr', { hasText: bkId }).click();
    await p.waitForSelector('[data-t="verify-box"]');
    const vb = p.locator('[data-t="verify-box"]'); await vb.locator('input').nth(0).check(); await vb.locator('input').nth(1).check(); await vb.locator('button').click();
    T('admin verifies the session', await has(/counts for payout/));
    await sleep(500);
    T('student feedback visible to admin', /Very helpful review/.test(await p.textContent(phone ? '.sheet' : '.a-main')));
    if (phone) { await p.click('.sheet-back'); await sleep(400); }
    await p.click('[data-tab="research"]'); await sleep(300);
    await p.click(`[data-rs="${rsId}"]`); await p.waitForSelector('.modal');
    const [dl2] = await Promise.all([p.waitForEvent('download', { timeout: 6000 }).catch(() => null), p.click('.modal button:has-text("Download paper")')]);
    T('admin downloads the submitted paper', !!dl2);
    await p.selectOption('.modal select', { label: 'Sneha Pillai (team)' }).catch(async () => { const v = await p.$$eval('.modal select option', o => o[1].value); await p.selectOption('.modal select', v); });
    await p.click('.modal button:has-text("Save reviewer")');
    T('reviewer assigned', await has(/assigned|Sneha/i));
    await p.fill('[data-t="rf-plag"]', '9'); await p.fill('[data-t="rf-ai"]', '4'); await p.fill('[data-t="rf-summary"]', 'Low similarity. Two quotes in section 3 need citations.');
    await p.setInputFiles('.modal input[type=file]', PDF); await sleep(300);
    await p.click('[data-t="rf-save"]'); await sleep(900);
    T('result saved and dialog closed', !(await p.$('.modal')));
    await p.click('[data-tab="payouts"]'); await sleep(300);
    const payCard = p.locator('.m-card:has(button:has-text("paid"))').first();
    T('a payout is ready to pay', await payCard.count() > 0);
    if (await payCard.count()) { const mid = await payCard.getAttribute('data-pay'); await p.fill(`[data-t="ref-${mid}"]`, 'UTR998877'); await payCard.locator('button').click(); T('payout marked paid', await has(/paid/i)); }
    await p.click('[data-tab="alerts"]'); await sleep(300);
    T('alert shows Vikram at warning 2', /Vikram[\s\S]*Warning 2/.test(await p.textContent('.a-main')));
    await p.click('[data-tab="requests"]'); await sleep(300);
    T('"something else" request listed with its price', /₹750/.test(await p.textContent('.a-main')));
    await p.click('[data-tab="mentors"]'); await p.click('[data-t="add-mentor"]'); await p.waitForSelector('.modal');
    await p.fill('[data-t="mf-name"]', 'Adv. Sameer Khan'); await p.check('[data-t="mf-cat-adr"]'); await p.check('[data-t="mf-cat-moot"]'); await p.fill('[data-t="mf-phone"]', '9811199999');
    await p.fill('[data-t="mf-email"]', 'sameer.khan@example.com'); await p.fill('[data-t="mf-p10"]', '249'); await p.fill('[data-t="mf-p20"]', '449');
    await p.fill('.modal input[placeholder="name@okaxis"]', 'sameer@okaxis');
    await p.click('[data-t="mf-save"]'); await p.waitForSelector('[data-mentor="m13"]', { timeout: 10000 }).catch(() => {});   // the list reloads after saving
    T('mentor registered with fees', /Sameer Khan/.test(await p.textContent('.a-main')) && /₹249 · 20 min ₹449/.test(await p.textContent('[data-mentor="m13"]')) && !(await p.$('.modal')), await toast());
    T('mentor registered under both paths', /ADR Guidance · Moot Court/.test(await p.textContent('[data-mentor="m13"]')));
    await p.click('[data-tab="team"]'); await p.click('[data-t="add-team"]'); await p.waitForSelector('.modal');
    await p.fill('[data-t="tf-name"]', 'Priya Publications'); await p.fill('[data-t="tf-phone"]', '9000000199'); await p.fill('[data-t="tf-email"]', 'priya.pub@example.com');
    await p.locator('.modal .perm-list label', { hasText: /research/i }).locator('input').check();
    await p.click('[data-t="tf-save"]'); await sleep(900);
    T('team member added', /Priya Publications/.test(await p.textContent('.a-main')));
    await p.click('[data-tab="settings"]'); await p.fill('[data-t="set-check"]', '159'); await p.click('[data-t="set-save"]');
    T('settings saved', await has(/Settings saved/));
    await p.waitForSelector('[data-t="set-save"]:not([aria-busy])');   // a press is ignored while the save before it still reloads the list
    await p.fill('[data-t="fee10-m2"]', '179'); await p.click('[data-t="fees-save"]');
    T('mentor fees saved from Settings', await has(/Fees updated for 1 mentor/));
    await p.click('[data-tab="mail"]'); await sleep(300);
    const mails = await p.textContent('.a-main');
    T('Emails tab lists the walkthrough\'s emails', /kriti@college\.edu/.test(mails) && /Meeting link/.test(mails) && /Payment received|Request received/.test(mails) && /Report ready/.test(mails), mails.slice(0, 300));
    await Promise.all([p.waitForEvent('load'), p.click('.a-head button:has-text("Log out")')]);   // Log out ends with a fresh page
  });

  await test.step('team member sees only the granted section', async () => {
    await p.click('[data-t="team-tab"]'); await sleep(500);
    await p.waitForSelector('[data-t="t-demo"] option[value="priya.pub@example.com"]', { state: 'attached' });
    await p.selectOption('[data-t="t-demo"]', 'priya.pub@example.com');   // the demo sign-in as this team member
    await p.waitForSelector('[data-tab]');
    const ttabs = await p.$$eval('[data-tab]', e => e.map(x => x.dataset.tab));
    // Task 24 (F27): research staff also get the research mails in the Emails tab
    T('team member sees only the research desk and its emails', ttabs.join() === 'research,mail', ttabs.join());
    T('team member has no reset button', !(await p.$('.a-head button:has-text("Reset")')));
    await Promise.all([p.waitForEvent('load'), p.click('.a-head button:has-text("Log out")')]);   // Log out ends with a fresh page
  });

  await test.step('mentor decline warning', async () => {
    await mentorLoginUI(p, 'Vikram').catch(() => {});
    await p.waitForSelector('[data-t="m-warn"]', { timeout: 6000 }).catch(() => {});
    T('Vikram sees the decline warning banner', /Warning 2 of 3/.test(await p.textContent('body')));
  });

  T('no page or console errors', errs.length === 0, errs.join(' | '));
});
