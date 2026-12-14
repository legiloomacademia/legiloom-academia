// Task 26: Terms of Service and Privacy Policy pages, text from the client. (Task 25 adds the About checks to this file.)
// Task 26B: the client's answers fill the placeholders, and call recording is gone (so Terms has no section 8 and Privacy no section 5).
// Runs in both projects (desktop and phone).
import { test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { check, watchErrors, RECORDING_WORDS } from './helpers.mjs';

const TERMS = ['1. Introduction', '2. Business Information', '3. Nature of Services', '4. Nature and Limitations of Mentorship', '5. Registration and Eligibility', '6. Booking and Payment – Pay Per Call', '7. Cancellation, Rescheduling and Refunds', '9. Participant Responsibilities', '11. Intellectual Property', '12. Third-Party Services', '13. Suspension and Termination', '14. Limitation of Liability', '15. Changes to These Terms', '16. Governing Law and Jurisdiction', '17. Contact and Grievances', '18. Your Account'];   // 18 and 15: the account sections added with Clerk sign-in (Task 31), for the client to review
const PRIVACY = ['1. Introduction', '2. Business and Privacy Contact Details', '3. Information We May Collect', '4. How We Use Information', '6. Sharing of Information', '7. Data Security', '8. Data Retention', '9. Cookies and Website Technologies', "10. Children's Privacy", '11. Your Privacy Requests', '13. Changes to This Privacy Policy', '14. Contact and Privacy Grievances', '15. Accounts and Sign-in'];
const ADDRESS = 'Navi Nagar, Bihar Sharif, Nalanda, Bihar, 803101';
const GRIEVANCE = 'Badal Kumar, Grievance Officer, +91 93419 00487, support.legiloomacademia@gmail.com';
const sectionText = (page, h) => page.locator('#legal h2', { hasText: h }).evaluate(e => { let t = ''; while ((e = e.nextElementSibling) && e.tagName !== 'H2') t += e.textContent + '\n'; return t; });
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function open(page, hash) { await page.goto('about:blank'); await page.goto('/' + hash); await page.waitForSelector('#legal h1'); }
const h2s = page => page.$$eval('#legal h2', hs => hs.map(h => h.textContent.trim()));
async function axe(page, name) {
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  check(name + ': axe clean', r.violations.length === 0, r.violations.map(v => v.id + ' ' + v.nodes.length));
}

test.setTimeout(60000);
test('Terms of Service and Privacy Policy show the client text', async ({ page }) => {
  const errs = watchErrors(page);
  await open(page, '#/terms');
  check('terms title', (await page.textContent('#legal h1')).trim() === 'Terms of Service');
  const t = await h2s(page);
  check('terms headings, in order, numbered as the client did', JSON.stringify(t) === JSON.stringify(TERMS), t);
  const body = await page.textContent('#legal');
  check('terms: bullets are lists', (await page.locator('#legal ul li').count()) >= 30);
  const t2 = await sectionText(page, '2. Business Information'), t16 = await sectionText(page, '16. Governing Law'), t17 = await sectionText(page, '17. Contact and Grievances');
  check('terms 2: proprietor, address and website', /Legal name of proprietor: Badal Kumar\s/.test(t2) && t2.includes('Business address: ' + ADDRESS) && t2.includes('Website: https://academia.legiloom.org'), t2);
  check('terms 16: the courts at Dehradun only', t16.includes('the jurisdiction of the competent courts at Dehradun only') && !t16.includes('Delhi'), t16);
  check('terms 17: address and grievance contact', t17.includes('Address: ' + ADDRESS) && t17.includes('Grievance contact/person: ' + GRIEVANCE), t17);
  check('terms: no placeholder is left', !body.includes('['), body.match(/\[[^\]]*\]/g));
  check('terms: no recording wording', !RECORDING_WORDS.test(body), body.match(RECORDING_WORDS));
  check('terms 9: participants may not record a session, as the client wrote it', (await page.locator('#legal li').allTextContents()).includes('Not record, reproduce, distribute or publish a session without the necessary permission.'));
  check('terms: dated from the version constant', body.includes('Last updated 13 December 2026'));
  check('terms: placeholder note is gone', (await page.locator('[data-t="legal-note"]').count()) === 0);
  await axe(page, 'terms');

  await open(page, '#/privacy');
  check('privacy title', (await page.textContent('#legal h1')).trim() === 'Privacy Policy');
  const p = await h2s(page);
  check('privacy headings, in order, with no section 12', JSON.stringify(p) === JSON.stringify(PRIVACY), p);
  const pb = await page.textContent('#legal');
  const p2 = await sectionText(page, '2. Business and Privacy Contact Details'), p14 = await sectionText(page, '14. Contact and Privacy Grievances');
  check('privacy 2: proprietor, address and website', /Legal name of proprietor: Badal Kumar\s/.test(p2) && p2.includes('Business address: ' + ADDRESS) && p2.includes('Website: https://academia.legiloom.org'), p2);
  check('privacy 14: the new address and the grievance contact', p14.includes('Address: ' + ADDRESS) && p14.includes('Privacy/Grievance contact: ' + GRIEVANCE) && !p14.includes('Prem Nagar'), p14);
  check('privacy: no placeholder is left', !pb.includes('['), pb.match(/\[[^\]]*\]/g));
  check('privacy: no recording wording or 90-day line', !RECORDING_WORDS.test(pb) && !/90 days/.test(pb), pb.match(RECORDING_WORDS));
  check('privacy 10: recording of personal data stays as the client wrote it', pb.includes("the collection, use and recording of a minor's personal information."));
  check('privacy: dated from the version constant', pb.includes('Last updated 13 December 2026'));
  check('privacy: placeholder note is gone', (await page.locator('[data-t="legal-note"]').count()) === 0);
  const six = await page.locator('#legal h2', { hasText: '6. Sharing of Information' }).evaluate(h => { let e = h.nextElementSibling; while (e && e.tagName !== 'UL') e = e.nextElementSibling; return [...e.querySelectorAll('li')].map(l => l.textContent.trim()); }, null, { timeout: 3000 }).catch(() => []);
  check('privacy 6: one added AI bullet, worded as the plan says', six.length === 6 && six.includes("AI features: Where you use our AI features, the text you type is sent to Google's Gemini service to generate a response."), six);
  await axe(page, 'privacy');
  check('no page errors', errs.length === 0, errs);
});

test('the page has no recording wording on any screen', async ({ request }) => {
  const html = await (await request.get('/')).text();
  check('every screen is in this one file', html.includes('id="legal"') && html.includes('data-t="pay"') && html.includes('id="m-detail"'));
  check('no recording wording', !RECORDING_WORDS.test(html), html.match(RECORDING_WORDS));
});

test('footer links to About us, Terms of Service and Privacy Policy', async ({ page }) => {
  for (const [name, check_] of [['About us', async () => page.locator('#about').isVisible()], ['Terms of Service', async () => (await page.textContent('#legal h1')).trim() === 'Terms of Service'], ['Privacy Policy', async () => (await page.textContent('#legal h1')).trim() === 'Privacy Policy']]) {
    await page.goto('about:blank'); await page.goto('/'); await page.waitForSelector('footer .foot-links');
    await page.locator('footer .foot-links').getByRole('link', { name, exact: true }).click();
    await page.waitForTimeout(500);
    check(name + ' link opens its page', await check_());
  }
  await page.goto('/'); await axe(page, 'home with footer');
});

// Task 26C: the client's support address replaces the old one everywhere.
const SUPPORT = 'support.legiloomacademia@gmail.com', OLD_EMAIL = new RegExp('contact' + 'legiloom', 'i'); // built in parts so the old address never appears in the repo
test('the legal pages and footer show the support email and never the old one', async ({ page, request }) => {
  await open(page, '#/terms');
  const t2 = await sectionText(page, '2. Business Information'), t7 = await sectionText(page, '7. Cancellation'), t17 = await sectionText(page, '17. Contact and Grievances');
  check('terms 2: official email', t2.includes('Official email: ' + SUPPORT), t2);
  check('terms 7: cancellation requests go to it', t7.includes('sent to ' + SUPPORT + ' within 12 hours'), t7);
  check('terms 17: contact email', t17.replace(/\s+/g, ' ').includes('Email: ' + SUPPORT + ' Address:'), t17);
  check('terms: old address is gone', !OLD_EMAIL.test(await page.textContent('#legal')));
  await open(page, '#/privacy');
  const p2 = await sectionText(page, '2. Business and Privacy Contact Details'), p11 = await sectionText(page, '11. Your Privacy Requests'), p14 = await sectionText(page, '14. Contact and Privacy Grievances');
  check('privacy 2: privacy contact email', p2.includes('Privacy contact email: ' + SUPPORT), p2);
  check('privacy 11: requests go to it', p11.includes('sent to ' + SUPPORT + '.'), p11);
  check('privacy 14: contact email', p14.replace(/\s+/g, ' ').includes('Email: ' + SUPPORT + ' Address:'), p14);
  check('privacy: old address is gone', !OLD_EMAIL.test(await page.textContent('#legal')));
  await page.goto('/');
  await page.waitForSelector('footer .foot-links');
  check('footer: old address is not shown', !OLD_EMAIL.test(await page.textContent('footer')));
  check('the served page never mentions the old address', !OLD_EMAIL.test(await (await request.get('/')).text()));
});

// Task 26C: the website helpline is the client's number, with no placeholder note.
test('the helpline shows the client number in the footer, the help box and the legal pages', async ({ page, request }) => {
  const HELPLINE = '+91 93419 00487';
  await page.goto('/'); await page.waitForSelector('footer .foot-links');
  check('footer helpline', (await page.textContent('footer')).includes('Helpline: ' + HELPLINE));
  check('help group box helpline', (await page.textContent('#help')).includes('Helpline: ' + HELPLINE + '.'));
  await open(page, '#/terms');
  check('legal page helpline', (await page.textContent('#legal')).includes('helpline ' + HELPLINE));
  const html = await (await request.get('/')).text();
  const OLD = new RegExp('test ' + 'number|90000 ' + '12345|91423 ' + '34185', 'i');
  check('no placeholder note and no old number anywhere on the page', !OLD.test(html), html.match(OLD));
});
