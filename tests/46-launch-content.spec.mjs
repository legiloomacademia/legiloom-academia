// Task 32a: the About text, the one helpline, and the mentor guidelines. Runs in both projects (desktop and phone).
import { test, expect } from '@playwright/test';
import { resetData, mentorLoginUI } from './helpers.mjs';
import { browserClerk } from './fake-clerk.mjs';
import { HELPLINE } from '../public/config.mjs';

const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
// The heading and the intro are separate blocks: the intro starts below the heading, with a gap.
const apart = async g => {
  const h = await g.locator('[data-t="g-head"]').boundingBox(), i = await g.locator('[data-t="g-intro"]').boundingBox();
  expect(i.y).toBeGreaterThanOrEqual(h.y + h.height + 4);
};
const GUIDE = ['Prohibited Conduct', "The following activities may constitute a breach of the mentor's professional obligations:",
  'Sharing personal mobile numbers or private email addresses with students to facilitate off-platform mentorship.', 'Accepting direct payments for platform-related mentorship services.',
  'Encouraging students to bypass the official booking system.', 'Soliciting students for independent paid consultations using confidential platform information.',
  'Disclosing confidential student information.', 'Misrepresenting professional qualifications or experience.', 'Repeatedly missing confirmed sessions without valid reasons.',
  'Misbehaving with, harassing or discriminating against students.', 'Making unauthorised commitments on behalf of the organisation.', "Misusing the platform's identity, brand or professional association."];

test('the helpline is one number, used by the site and by the emails', async ({ page, request }) => {
  expect(HELPLINE).toBe('+91 93419 00487');
  await page.goto('/'); await page.waitForSelector('footer .foot-links');
  expect(await page.textContent('footer')).toContain('Helpline: ' + HELPLINE);
  const src = await (await request.get('/index.html')).text() + await (await request.get('/config.mjs')).text();
  expect(src).not.toMatch(/91423|34185/);
});

test('About shows the client text with its headings and the ten-item list, on a fresh database, and fits a phone', async ({ page }) => {
  await resetData();
  await page.goto('/#about'); await page.waitForSelector('#about h2');
  const a = page.locator('#about');
  await expect(a.locator('h2')).toHaveText('About Legiloom Academia');
  await expect(a.locator('h3')).toHaveText(['Our Areas of Guidance and Mentorship Include:', 'Our Approach']);
  await expect(a.locator('li')).toHaveCount(10);
  await expect(a.locator('li').first()).toContainText('Judiciary and Judicial Services: Guidance regarding judicial careers');
  await expect(a.locator('li').last()).toContainText('Career Counselling and Professional Development: Personalised guidance');
  await expect(a).toContainText('professionals with approximately 3-4 years or more of experience');
  await expect(a).toContainText('We aim to create a meaningful connection between students seeking guidance');
  expect(await fits(page)).toBe(true);
});

test('the mentor portal has a Mentor guidelines area with the Prohibited Conduct text', async ({ page }) => {
  await resetData();
  await page.goto('/#/mentor'); await page.selectOption('[data-t="m-demo"]', 'meera.kulkarni@example.com');
  await expect(page.locator('main')).toContainText('Mentor portal: Adv. Meera Kulkarni');
  await page.click('[data-t="m-guide-tab"]');
  const g = page.locator('[data-t="guidelines"]');
  await expect(g.locator('[data-t="g-head"]')).toHaveText(GUIDE[0]);
  await expect(g.locator('[data-t="g-intro"]')).toHaveText(GUIDE[1]); await apart(g);
  await expect(g).toContainText(GUIDE[1]);
  await expect(g.locator('li')).toHaveText(GUIDE.slice(2));
  expect(await fits(page)).toBe(true);
});

test('the mentor access request form shows the guidelines before sending, and no new checkbox', async ({ page, context }) => {
  await resetData(); await browserClerk(context);
  await page.goto('/#/mentor'); await page.click('[data-t="m-login"]');
  await page.waitForSelector('.cl-modalBackdrop');
  await page.fill('[data-fake="email"]', 'new.mentor@gmail.com'); await page.click('[data-fake="next"]');
  await Promise.all([page.waitForEvent('load'), page.click('[data-fake="done"]')]);
  const form = page.locator('[data-t="req-form"]');
  await expect(form).toBeVisible();
  await form.locator('input[value="team"]').check();
  await expect(page.locator('[data-t="guidelines"]')).toHaveCount(0);   // only mentors are asked to read it
  await form.locator('input[value="mentor"]').check();
  const g = form.locator('[data-t="guidelines"]');
  await expect(g.locator('[data-t="g-head"]')).toHaveText(GUIDE[0]);
  await expect(g.locator('[data-t="g-intro"]')).toHaveText(GUIDE[1]); await apart(g);
  await expect(g.locator('li')).toHaveText(GUIDE.slice(2));
  await expect(form.locator('input[type="checkbox"]:not([data-t^="req-area-"])')).toHaveCount(0);   // only the career-path choices (Task 32b)
  expect(await fits(page)).toBe(true);
});
