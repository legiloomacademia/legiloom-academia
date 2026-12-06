// Task 26: Terms of Service and Privacy Policy pages, text from the client. (Task 25 adds the About checks to this file.)
// Runs in both projects (desktop and phone).
import { test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { check, watchErrors } from './helpers.mjs';

const TERMS = ['1. Introduction', '2. Business Information', '3. Nature of Services', '4. Nature and Limitations of Mentorship', '5. Registration and Eligibility', '6. Booking and Payment – Pay Per Call', '7. Cancellation, Rescheduling and Refunds', '8. Call Recording and Consent', '9. Participant Responsibilities', '11. Intellectual Property', '12. Third-Party Services', '13. Suspension and Termination', '14. Limitation of Liability', '15. Changes to These Terms', '16. Governing Law and Jurisdiction', '17. Contact and Grievances'];
const PRIVACY = ['1. Introduction', '2. Business and Privacy Contact Details', '3. Information We May Collect', '4. How We Use Information', '5. Call Recording and Storage', '6. Sharing of Information', '7. Data Security', '8. Data Retention', '9. Cookies and Website Technologies', "10. Children's Privacy", '11. Your Privacy Requests', '13. Changes to This Privacy Policy', '14. Contact and Privacy Grievances'];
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
  check('terms: placeholders stay as written', body.includes('[Insert proprietor’s full legal name]') && body.includes('[Insert complete business address]') && body.includes('[Insert website URL]') && body.includes('[Insert name or designation]'));
  check('terms: dated from the version constant', body.includes('Last updated 26 November 2026'));
  check('terms: placeholder note is gone', (await page.locator('[data-t="legal-note"]').count()) === 0);
  await axe(page, 'terms');

  await open(page, '#/privacy');
  check('privacy title', (await page.textContent('#legal h1')).trim() === 'Privacy Policy');
  const p = await h2s(page);
  check('privacy headings, in order, with no section 12', JSON.stringify(p) === JSON.stringify(PRIVACY), p);
  const pb = await page.textContent('#legal');
  check('privacy: retention line as written', pb.includes('Recording retention period:, 90 days.'));
  check('privacy: dated from the version constant', pb.includes('Last updated 26 November 2026'));
  check('privacy: placeholder note is gone', (await page.locator('[data-t="legal-note"]').count()) === 0);
  const six = await page.locator('#legal h2', { hasText: '6. Sharing of Information' }).evaluate(h => { let e = h.nextElementSibling; while (e && e.tagName !== 'UL') e = e.nextElementSibling; return [...e.querySelectorAll('li')].map(l => l.textContent.trim()); }, null, { timeout: 3000 }).catch(() => []);
  check('privacy 6: one added AI bullet, worded as the plan says', six.length === 6 && six.includes("AI features: Where you use our AI features, the text you type is sent to Google's Gemini service to generate a response."), six);
  await axe(page, 'privacy');
  check('no page errors', errs.length === 0, errs);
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
