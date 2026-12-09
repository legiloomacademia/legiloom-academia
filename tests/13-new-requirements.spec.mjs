// November requirements: hero layout, per-mentor 10/20-minute fees (no platform fee), email notifications and
// email login codes, form validation, WhatsApp help group, About, Terms/Privacy, real student reviews,
// two admin devices at once.
import { test } from '@playwright/test';
import { api, check, resetData, adminToken, mentorToken, firstOpenSlot, watchErrors, student, signIn } from './helpers.mjs';

const mails = async (tok, bookingId) => ((await api('GET', '/api/admin/data', null, tok)).data.mail || []).filter(m => !bookingId || m.bookingId === bookingId);

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop checks');

  test('pricing, emails, logins, reviews and admin sessions (API)', async () => {
    let own = await resetData();
    // per-mentor fees, research free, no platform fee
    let r = (await api('GET', '/api/mentors')).data;
    const m1 = r.mentors.find(m => m.id === 'm1'), m7 = r.mentors.find(m => m.id === 'm7');
    check('Meera: 10 min ₹199, 20 min ₹349', m1.fees.p10 === 199 && m1.fees.p20 === 349, m1.fees);
    check('research mentor is free', m7.fees.p10 === 0 && m7.fees.p20 === 0, m7.fees);
    check('no booking/platform fee anywhere', !('session' in r.fees), r.fees);
    check('WhatsApp help group link is public', /^https:\/\/chat\.whatsapp\.com\//.test(r.waGroup), r.waGroup);

    // validation
    let x = await api('POST', '/api/bookings', student({ mentorId: 'm1', slot: await firstOpenSlot('m1'), email: '', college: '', degree: '', sem: '', doubt: 'jsjksjsyj .', duration: 30, name: '1234' }));
    check('booking validation names every bad field', x.status === 400 && ['name', 'email', 'college', 'degree', 'sem', 'doubt', 'duration'].every(k => x.data.fields && x.data.fields[k]), x.data);
    x = await api('POST', '/api/bookings', student({ mentorId: 'm1', slot: await firstOpenSlot('m1'), email: 'riya@gmail', phone: '5123456789' }));
    check('email without a domain ending and a mobile starting with 5 are rejected', x.status === 400 && x.data.fields.email && x.data.fields.phone, x.data);

    // 10-minute booking charges the 10-minute fee; emails go out
    const b = (await api('POST', '/api/bookings', student({ mentorId: 'm1', slot: await firstOpenSlot('m1'), duration: 10, email: 'pricing.test@gmail.com', phone: '9811190001' }))).data.booking;
    check('10-minute booking charged ₹199', b.duration === 10 && b.amount === 199 && b.pay === 'paid', b);
    let ml = await mails(own, b.id);
    const has = (kind, status) => ml.some(m => m.kind === kind && m.status === status);
    check('student got "payment received", mentor got "new request"', has('student_paid', 'sent') && has('mentor_request', 'sent'), ml.map(m => m.kind + ':' + m.status));
    check('two reply reminders are scheduled for the mentor', ml.filter(m => m.kind === 'mentor_pending' && m.status === 'scheduled').length === 2);
    const paid = ml.find(m => m.kind === 'student_paid');
    check('payment email says ₹199, 10 minutes and the 12-hour reply time', /₹199/.test(paid.body) && /10-minute/.test(paid.body) && /12 hours/.test(paid.body) && paid.to === 'pricing.test@gmail.com', paid.body);

    // mentor logs in by email, accepts, adds the link
    const o = (await api('POST', '/api/mentor/otp', { email: 'meera.kulkarni@example.com' })).data;
    const SENT = "If this email is registered, we've sent a code.";
    check('login code is emailed (uniform message, no address)', o.sent && o.message === SENT && !('to' in o) && /^\d{6}$/.test(o.demoCode), o.message);
    const nobody = await api('POST', '/api/mentor/otp', { email: 'nobody@example.com' });
    check('unknown email gets the same reply and no code', nobody.status === 200 && nobody.data.message === SENT && !('demoCode' in nobody.data), nobody.status);
    const nl = await api('POST', '/api/mentor/login', { email: 'nobody@example.com', code: '123456' });
    check('login with the unknown email fails with the generic wrong-code reply', nl.status === 400 && nl.data.error === 'Wrong code. Check and try again.', nl.data);
    const mt = (await api('POST', '/api/mentor/login', { email: 'meera.kulkarni@example.com', code: o.demoCode })).token;
    check('mentor logs in with email + code', !!mt);
    const code = (await mails(own)).find(m => m.kind === 'login_code' && m.to === 'meera.kulkarni@example.com');
    check('outbox keeps the login email but never the code', code && !code.body.includes(o.demoCode) && /••••••/.test(code.body), code && code.body);
    await api('POST', '/api/mentor/bookings/' + b.id + '/action', { action: 'accept' }, mt);
    ml = await mails(own, b.id);
    check('accepting emails the mentor a confirmation', ml.some(m => m.kind === 'mentor_confirmed' && m.status === 'sent'));
    check('reply reminders are cancelled once the mentor replies', ml.filter(m => m.kind === 'mentor_pending').every(m => m.status === 'cancelled'), ml.filter(m => m.kind === 'mentor_pending').map(m => m.status));
    check('1-hour student reminder and "session today" mentor reminder scheduled', ml.some(m => m.kind === 'student_reminder' && m.status === 'scheduled') && ml.some(m => m.kind === 'mentor_today' && m.status === 'scheduled'));
    const lr = (await api('POST', '/api/mentor/bookings/' + b.id + '/link', { url: 'https://us05web.zoom.us/j/12345678901?pwd=abc' }, mt)).data;
    ml = await mails(own, b.id);
    const link = ml.find(m => m.kind === 'student_link');
    check('saving the Zoom link emails it to the student', lr.emailed && link && link.status === 'sent' && link.body.includes('us05web.zoom.us/j/12345678901'), link && link.body);
    const again = (await api('POST', '/api/mentor/bookings/' + b.id + '/link', { url: 'https://us05web.zoom.us/j/12345678901?pwd=abc' }, mt)).data;
    check('saving the same link again sends no second email', !again.emailed && (await mails(own, b.id)).filter(m => m.kind === 'student_link').length === 1);

    // admin edits fees; the site shows them
    x = await api('PUT', '/api/admin/fees', { fees: { m1: { p10: 250, p20: 450 } } }, own);
    check('owner changes Meera\'s fees', x.status === 200 && x.data.saved === 1, x.data);
    check('new fees are public', (await api('GET', '/api/mentors')).data.mentors.find(m => m.id === 'm1').fees.p20 === 450);
    check('fees must be whole rupees', (await api('PUT', '/api/admin/fees', { fees: { m1: { p10: 99.5, p20: 450 } } }, own)).status === 400);
    const b2 = (await api('POST', '/api/bookings', student({ mentorId: 'm1', slot: await firstOpenSlot('m1'), duration: 20, phone: '9811190002', email: 'second.booking@gmail.com' }))).data.booking;
    check('new booking uses the new 20-minute fee', b2.amount === 450, b2);
    const so = (await api('POST', '/api/team/otp', { email: 'sneha.pillai@example.com' })).data;
    const tm = (await api('POST', '/api/team/login', { email: 'sneha.pillai@example.com', code: so.demoCode })).token;
    // Task 24 (F27): research staff see only the research desk's mails
    const smail = tm && (await api('GET', '/api/admin/data', null, tm)).data.mail;
    check('team member without bookings access sees only research mails in the outbox', !!smail && smail.every(m => m.kind.startsWith('research_')), smail && smail.map(m => m.kind));

    // reviews from real feedback
    const rv = (await api('GET', '/api/reviews')).data;
    check('reviews endpoint lists student feedback with an average', rv.count >= 5 && rv.avg >= 1 && rv.avg <= 5 && rv.reviews.length === rv.count, rv);
    check('reviews show first name + initial only, no phone or email', rv.reviews.every(v => /^\S+( \S\.)?$/.test(v.who)) && !/\d{10}|@/.test(JSON.stringify(rv.reviews)));

    // two admin devices stay signed in, even through a reset
    const t1 = await adminToken(), t2 = await adminToken();
    check('two owner logins at once both work', (await api('GET', '/api/admin/data', null, t1)).status === 200 && (await api('GET', '/api/admin/data', null, t2)).status === 200);
    await api('POST', '/api/admin/reset', {}, t1);
    check('the second device stays signed in after a reset on the first', (await api('GET', '/api/admin/data', null, t2)).status === 200);
  });

  test('student site: hero, pricing, validation, help group, about, reviews, legal pages', async ({ page }) => {
    const errs = watchErrors(page);
    await resetData();
    await page.goto('/'); await page.waitForTimeout(900);
    const box = n => page.locator(n).boundingBox();
    const card = await box('.hero-card'), h1 = await box('#top h1');
    check('desktop hero: mentor image on the left, text on the right', card.x + card.width <= h1.x + 5, { card, h1 });
    check('hero uses the new mentor image', await page.evaluate(() => { const i = document.querySelector('.hc-photo'); return i.complete && i.naturalWidth === 600; }));

    // mentor cards show both fees
    await page.click('.mentor-btn'); await page.click('[data-path="judiciary"]'); await page.waitForTimeout(700);
    const meera = page.locator('#book article', { hasText: 'Meera Kulkarni' });
    check('mentor card shows 10 and 20 minute fees', /10 min ₹199/.test(await meera.textContent()) && /20 min ₹349/.test(await meera.textContent()), await meera.textContent());
    check('no booking fee text left', !/booking fee/i.test(await page.textContent('#book')));
    await meera.locator('button:text-is("Book")').click(); await page.waitForSelector('[data-t="dur-10"]');
    check('session length options show the prices', /₹199/.test(await page.textContent('[data-t="dur-10"]')) && /₹349/.test(await page.textContent('[data-t="dur-20"]')));

    // validation in the browser
    await page.locator('#book button.chip[aria-label]:not([disabled])').first().click();
    await page.fill('[data-t="name"]', '12'); await page.fill('[data-t="email"]', 'abc'); await page.fill('[data-t="doubt"]', 'jsjksjsyj .');
    await page.check('[data-t="f-adult-yes"]'); await page.check('[data-t="agree"]'); await page.click('[data-t="pay"]'); await page.waitForTimeout(400);
    const errTexts = await page.locator('#book .ferr').allInnerTexts();
    check('inline errors for name, mobile, email, college, degree, semester, doubt and length', errTexts.length === 8, errTexts);
    check('focus moves to the first problem', await page.evaluate(() => !!document.activeElement.closest('.fld.bad, .dur.bad')));
    await page.click('[data-t="dur-20"]');
    await page.fill('[data-t="name"]', 'Riya Sharma'); await page.fill('[data-t="phone"]', '9811190011'); await page.fill('[data-t="email"]', 'riya.sharma@gmail.com');
    await page.fill('[data-t="college"]', 'ILS Law College, Pune'); await page.selectOption('[data-t="degree"]', 'BA LLB'); await page.selectOption('[data-t="sem"]', '7');
    await page.fill('[data-t="doubt"]', 'How should I plan judiciary preparation with my final year exams?');
    await page.waitForTimeout(300);
    check('errors clear as the fields are fixed', (await page.locator('#book .ferr').count()) === 0);
    check('pay button shows the mentor fee only', /Pay ₹349 & request slot/.test(await page.textContent('[data-t="pay"]')), await page.textContent('[data-t="pay"]'));
    await page.click('[data-t="pay"]'); await page.waitForSelector('#book :text("Paid!")', { timeout: 8000 });
    const done = await page.textContent('#book');
    check('confirmation shows ₹349, 20 minutes and the email it was sent to', /₹349 received for a 20-minute session/.test(done) && /r•••@gmail\.com/.test(done), done.slice(0, 400));

    // failed payment shows the help group
    await page.check('.demo-bar input[type=checkbox]');
    await page.click('#book button:has-text("Book another session")');
    await page.locator('#book article', { hasText: 'Meera Kulkarni' }).locator('button:text-is("Book")').click(); await page.waitForSelector('[data-t="dur-10"]');
    await page.click('[data-t="dur-10"]'); await page.locator('#book button.chip[aria-label]:not([disabled])').first().click();
    await page.fill('[data-t="name"]', 'Riya Sharma'); await page.fill('[data-t="phone"]', '9811190012'); await page.fill('[data-t="email"]', 'riya.sharma@gmail.com');
    await page.fill('[data-t="college"]', 'ILS Law College, Pune'); await page.selectOption('[data-t="degree"]', 'BA LLB'); await page.selectOption('[data-t="sem"]', '7');
    await page.fill('[data-t="doubt"]', 'How should I plan judiciary preparation with my final year exams?');
    await page.check('[data-t="f-adult-yes"]'); await page.check('[data-t="agree"]'); await page.click('[data-t="pay"]'); await page.waitForSelector('#book :text("Payment didn\'t go through")', { timeout: 8000 });
    check('payment-failed screen links the WhatsApp help group', /chat\.whatsapp\.com/.test(await page.locator('#book [data-t="wa-group"]').getAttribute('href')));
    await page.uncheck('.demo-bar input[type=checkbox]');

    check('help section with the WhatsApp group', /chat\.whatsapp\.com/.test(await page.locator('#help [data-t="wa-group"]').getAttribute('href')));
    check('About section lists the team', (await page.locator('[data-t="team-member"]').count()) >= 4 && /Founder/.test(await page.textContent('#about')) && /Co-founder/.test(await page.textContent('#about')));
    const reviews = await page.locator('[data-t="review"]').count();
    check('reviews come from real student feedback', reviews >= 5 && /average from \d+ student review/.test(await page.textContent('#feedback')) && !/Sample review/.test(await page.textContent('#feedback')), reviews);
    for (const [link, title] of [['Terms of Service', 'Terms of Service'], ['Privacy Policy', 'Privacy Policy']]) {
      await page.goto('/'); await page.waitForTimeout(600);
      await page.locator('footer a', { hasText: link }).click(); await page.waitForTimeout(500);
      check(title + ' page opens from the footer', (await page.textContent('#legal h1')).trim() === title);
    }
    check('no page errors', errs.length === 0, errs);
  });

  test('admin: fees table, help group setting and Emails tab', async ({ page }) => {
    const errs = watchErrors(page);
    const at = await resetData();
    await signIn(page.context(), { admin: at });
    await page.goto('/#/admin'); await page.waitForSelector('[data-tab="settings"]');
    await page.click('[data-tab="settings"]');
    check('fees table lists all 12 mentors', (await page.locator('[data-fee]').count()) === 12);
    await page.fill('[data-t="fee20-m3"]', '499'); await page.click('[data-t="fees-save"]'); await page.waitForTimeout(800);
    check('fee change saved and public', (await api('GET', '/api/mentors')).data.mentors.find(m => m.id === 'm3').fees.p20 === 499);
    await page.fill('[data-t="set-wa"]', 'https://example.com/not-whatsapp'); await page.click('[data-t="set-save"]'); await page.waitForTimeout(500);
    check('a non-WhatsApp help link is refused', /WhatsApp group invite link/.test(await page.textContent('.toast')));
    await page.click('[data-tab="mail"]'); await page.waitForTimeout(400);
    check('Emails tab shows sent and scheduled emails', (await page.locator('[data-mail]').count()) >= 10 && /Scheduled/.test(await page.textContent('.a-main')));
    await page.click('[data-mf="scheduled"]'); await page.waitForTimeout(200);
    check('filter: scheduled only', (await page.locator('.a-main .m-card .tag.t-wait').count()) === (await page.locator('[data-mail]').count()));
    await page.click('[data-mf="all"]'); await page.locator('[data-mail="student_link"]').first().click(); await page.waitForSelector('.mailcard');
    check('email preview shows the full message with the meeting link', /zoom\.us/.test(await page.textContent('.mailcard')) && /Subject:/.test(await page.textContent('.mailcard')));
    check('no page errors', errs.length === 0, errs);
  });
});

test.describe('phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'Phone checks');
  test('phone hero: mentor image first, then the text', async ({ page }) => {
    await page.goto('/'); await page.waitForTimeout(900);
    const card = await page.locator('.hero-card').boundingBox(), h1 = await page.locator('#top h1').boundingBox();
    check('mentor card sits above the heading on a phone', card.y + card.height <= h1.y, { card, h1 });
    check('"Hi! I\'m your mentor" is visible without scrolling', await page.evaluate(() => { const r = document.querySelector('.hc-bubble').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
    check('no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  });
});
