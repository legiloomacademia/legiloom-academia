// The page with accounts: browsing stays open; booking and papers ask for sign-in and keep the visitor's choices.
// The local server runs in demo mode, so "Log in" opens the demo sign-in (any email), which reloads the page like Google does.
// No test loads anything from Clerk.
import { test, expect } from '@playwright/test';
import { resetData, signInAs, api, mentorLoginUI, adminToken, ADMIN } from './helpers.mjs';
const clerkCalls = page => { const seen = []; page.on('request', r => { if (/clerk/i.test(new URL(r.url()).host)) seen.push(r.url()); }); return seen; };

// Opens Meera's booking form with a session length and the first open time.
async function chooseTime(page) {
  await page.click('.mentor-btn'); await page.click('[data-path="judiciary"]');
  await page.locator('#book article', { hasText: 'Meera Kulkarni' }).locator('button:text-is("Book")').click();
  await page.click('[data-t="dur-20"]');
  const slot = page.locator('#book button.chip[aria-label]:not([disabled])').first();
  const label = await slot.getAttribute('aria-label'); await slot.click();
  return label;
}

test('signed out: browsing works, the header offers Log in, Sign up and the staff login, and nothing loads from Clerk', async ({ page }) => {
  await resetData();
  const clerk = clerkCalls(page);
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await expect(page.locator('[data-t="log-in"]')).toBeVisible();
  await expect(page.locator('[data-t="sign-up"]')).toBeVisible();
  const staff = page.getByRole('link', { name: 'Mentor / Team login' });
  if ((page.viewportSize() || {}).width > 860) await expect(staff.first()).toBeVisible();
  else { await page.click('[data-t="menu-btn"]'); await expect(page.locator('#main-menu').getByRole('link', { name: 'Mentor / Team login' })).toBeVisible(); await page.click('[data-t="menu-btn"]'); }
  await expect(page.locator('#my')).toHaveCount(0);
  await chooseTime(page);
  await expect(page.locator('[data-t="book-gate"]')).toContainText('Log in or sign up to book this time');
  await expect(page.locator('[data-t="book-gate"]')).toContainText('By signing up you agree to the Terms and Privacy Policy');
  await expect(page.locator('[data-t="name"]')).toHaveCount(0);
  await expect(page.locator('[data-t="pay"]')).toBeDisabled();
  expect(clerk).toEqual([]);
});

test('signing in from the booking gate comes back to the same mentor, length and time, with the email filled', async ({ page }) => {
  await resetData();
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  const label = await chooseTime(page);
  await page.click('[data-t="gate-login"]');
  await expect(page.getByRole('dialog', { name: 'Log in to the demo site' })).toBeVisible();
  await page.fill('[data-t="demo-email"]', 'not an email'); await page.click('[data-t="demo-go"]');
  await expect(page.getByRole('dialog').locator('.err')).toHaveText('Enter a valid email address.');
  await page.fill('[data-t="demo-email"]', 'gate.student@gmail.com');
  await Promise.all([page.waitForEvent('load'), page.click('[data-t="demo-go"]')]);   // the demo sign-in reloads, as Google does
  await page.waitForSelector('[data-t="name"]');
  await expect(page.locator('#book')).toContainText('Meera Kulkarni');
  await expect(page.locator('[data-t="dur-20"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator(`#book button.chip[aria-label="${label}"]`)).toHaveClass(/\bon\b/);
  await expect(page.locator('[data-t="email"]')).toHaveValue('gate.student@gmail.com');
  await expect(page.locator('[data-t="email"]')).toHaveAttribute('readonly', '');
  await expect(page.locator('[data-t="acct-btn"]')).toContainText('Gate');   // the first name of the account

  await page.fill('[data-t="name"]', 'Gate Student'); await page.fill('[data-t="phone"]', '9811177001');
  await page.fill('[data-t="college"]', 'ILS Law College, Pune'); await page.selectOption('[data-t="degree"]', 'BA LLB'); await page.selectOption('[data-t="sem"]', '7');
  await page.fill('[data-t="doubt"]', 'How should I plan judiciary preparation with my final year exams?');
  await page.check('[data-t="f-adult-yes"]'); await page.check('[data-t="agree"]'); await page.click('[data-t="pay"]');
  await page.waitForSelector('#book :text("Paid!")', { timeout: 8000 });
  await expect(page.locator('#my [data-my^="BK-"]')).toHaveCount(1);
  await page.locator('#my [data-my^="BK-"] button:has-text("Open")').click();
  await expect(page.locator('[data-t="trk-res"]')).toContainText('Meera Kulkarni');
});

test('a time taken while signing in is reported, and the visitor picks again', async ({ page }) => {
  await resetData();
  await page.goto('/'); await page.waitForSelector('.mentor-btn');
  await chooseTime(page);
  await page.click('[data-t="gate-login"]'); await page.keyboard.press('Escape');   // the page saved the choice before the sign-in opened
  // someone else books that time meanwhile: the saved key no longer names an open time
  await page.evaluate(() => { const p = JSON.parse(sessionStorage.getItem('lg_pending')); p.slot = '2001-01-01@10'; sessionStorage.setItem('lg_pending', JSON.stringify(p)); });
  await page.evaluate(() => { sessionStorage.setItem('lg_demo', 'late.student@gmail.com'); localStorage.setItem('lg_auth', '1'); });
  await page.reload();
  await expect(page.locator('#book .err')).toHaveText('That time was taken while you signed in. Please pick another.');
});

test('the paper button asks for sign-in first; signed in, the form opens with the account email', async ({ page }) => {
  await resetData();
  await page.goto('/#research'); await page.waitForSelector('[data-t="rs-open"]');
  await page.click('[data-t="rs-open"]');
  await expect(page.getByRole('dialog', { name: 'Log in to the demo site' })).toBeVisible();
  await expect(page.locator('#rs-form')).toHaveCount(0);
  await page.fill('[data-t="demo-email"]', 'paper.writer@gmail.com');
  await Promise.all([page.waitForEvent('load'), page.click('[data-t="demo-go"]')]);
  await page.waitForSelector('#rs-form');
  await expect(page.locator('[data-t="rs-email"]')).toHaveValue('paper.writer@gmail.com');
});

test('the account menu logs out and deletes the account; Escape closes the dialog', async ({ page }) => {
  await resetData();
  await signInAs(page, 'menu.student@gmail.com');
  await page.goto('/'); await page.waitForSelector('[data-t="acct-btn"]');
  await expect(page.locator('#my [data-t="my-empty"]')).toBeVisible();
  await page.click('[data-t="acct-btn"]');
  await page.click('[data-t="del-open"]');
  const dlg = page.getByRole('dialog', { name: 'Delete your account?' });
  await expect(dlg).toContainText('We keep');
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await page.click('[data-t="acct-btn"]'); await page.click('[data-t="del-open"]');
  await Promise.all([page.waitForEvent('load'), page.click('[data-t="del-go"]')]);   // deleting logs out, which loads a fresh page
  await expect(page.locator('.toast')).toHaveText(/Your account is deleted|You are logged out/);
  await expect(page.locator('[data-t="log-in"]')).toBeVisible();
  expect((await api('GET', '/api/admin/data', null, await adminToken())).data.log.join('\n')).toMatch(/deleted by the student/);
});

test('an unregistered email asks for mentor access from the mentor login, and the owner approves it', async ({ page, browser }) => {
  await resetData();
  await signInAs(page, 'new.mentor@gmail.com');
  await page.goto('/#/mentor'); await page.waitForSelector('[data-t="m-login"]');
  await page.click('[data-t="m-login"]');
  await page.waitForSelector('[data-t="req-form"]');
  await expect(page.locator('[data-t="req-form"]')).toContainText('new.mentor@gmail.com');
  await page.click('[data-t="req-send"]');
  await expect(page.locator('[data-t="req-form"] .ferr').first()).toBeVisible();
  await page.fill('[data-t="req-name"]', 'Kavya Iyer'); await page.fill('[data-t="req-phone"]', '9811144455');
  await page.check('[data-t="req-area-litigation"]'); await page.check('[data-t="req-area-adr"]');   // Task 32b: one or more requested paths
  await page.fill('[data-t="req-bio"]', 'Five years in the district courts of Pune, drafting and arguing civil matters.');
  await page.fill('[data-t="req-years"]', '5');
  await page.click('[data-t="req-send"]');
  await expect(page.locator('[data-t="req-sent"]')).toHaveText('Request sent. Waiting for admin approval.');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-t="req-pending"]')).toBeVisible();

  const own = await browser.newPage();
  await own.goto('/#/admin'); await own.fill('input[type=email]', ADMIN.email); await own.fill('input[type=password]', ADMIN.password); await own.click('main button:has-text("Log in")');
  await own.click('[data-tab="access"]');
  const card = own.locator('[data-req="new.mentor@gmail.com"]');
  await expect(card).toContainText('Kavya Iyer'); await expect(card).toContainText('Five years in the district courts');
  await expect(card).toContainText('Asks for: Litigation · ADR Guidance');
  await card.locator('button:has-text("Approve")').click();
  // the admin's tick-list: the requested paths come ticked; the admin unticks one and adds another
  await expect(own.locator('[data-t="ap-cat-litigation"]')).toBeChecked(); await expect(own.locator('[data-t="ap-cat-adr"]')).toBeChecked();
  await own.uncheck('[data-t="ap-cat-litigation"]'); await own.check('[data-t="ap-cat-moot"]');
  await own.click('[data-t="ap-save"]');
  await expect(own.locator('.toast')).toContainText('Kavya Iyer approved');
  await own.click('[data-tab="mentors"]');
  const m = own.locator('.m-card', { hasText: 'Kavya Iyer' });
  await expect(m).toContainText('Not public yet');
  await expect(m).toContainText('ADR Guidance · Moot Court');
  await api('GET', '/api/me', null, '', 'menu.student@gmail.com');   // a student account to list: opening the mentor login no longer makes one
  await own.click('[data-tab="accounts"]');
  await expect(own.locator('[data-acct]').first()).toBeVisible();
  await own.close();

  await page.reload(); await page.waitForSelector('[data-t="m-login"]');
  await page.click('[data-t="m-login"]');
  await page.waitForSelector('.m-tabs, .row, [data-t="m-warn"], h1.sr-only', { state: 'attached' });
  await expect(page.locator('main.login')).toHaveCount(0);
});

test('a mentor picked from the demo list opens the portal', async ({ page }) => {
  await resetData();
  await mentorLoginUI(page, 'Meera');
  await expect(page.locator('.row').first()).toBeVisible();
});
