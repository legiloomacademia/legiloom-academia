// Problem pages (Task 6A, part 2a): not found, something went wrong, offline.
// Only calls marked `page` may open one; everything else keeps today's inline message.
// Runs in both projects (desktop and phone).
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import { api, student, firstOpenSlot, resetData, solveChallenge, mentorToken, adminToken, ADMIN, signIn, signInAs } from './helpers.mjs';

const SUPPORT = 'support.legiloomacademia@gmail.com';
const PAGES = {
  notfound: ['Page not found', 'There is no page at this address.', ['Go to the home page']],
  broken: ['Something went wrong', 'We could not finish that. Please try again.', ['Try again', 'Go to the home page']],
  offline: ['You are offline', 'Check your internet connection, then try again.', ['Try again', 'Go to the home page']]
};
const shown = page => page.locator('main:visible');
const heading = (page, kind) => shown(page).getByRole('heading', { level: 1, name: PAGES[kind][0], exact: true });
const anyProblem = page => page.getByRole('heading', { level: 1 }).filter({ hasText: /^(Page not found|Something went wrong|You are offline)$/ });

async function expectPage(page, kind) {
  const [h, m, actions] = PAGES[kind];
  await expect(shown(page)).toHaveCount(1);
  await expect(heading(page, kind)).toBeVisible();
  await expect(heading(page, kind)).toBeFocused();
  await expect(shown(page).getByText(m, { exact: true })).toBeVisible();
  await expect(shown(page).locator('button, a.btn, a.btn-ghost')).toHaveText(actions);
  await expect(shown(page).getByText('Need help? Email ' + SUPPORT, { exact: true })).toBeVisible();
  await expect(shown(page).getByRole('link', { name: SUPPORT, exact: true })).toHaveAttribute('href', 'mailto:' + SUPPORT);
}

// Counts the requests to an API path and method, so "it stayed inline" can prove the call was made.
function count(page, method, re) {
  const n = { v: 0 };
  page.on('request', r => { if (r.method() === method && re.test(new URL(r.url()).pathname)) n.v++; });
  return n;
}

const phone = () => '98' + String(Date.now()).slice(-8);

// The page follows a track link once its first load is done (the mentor list is its last step).
const ready = page => page.waitForSelector('#book article');
// Opens a track link in the loaded page: only the fragment changes, so the lookup is the one request it makes.
const openLink = (page, id = 'BK-1001', t = 'x'.repeat(22)) => page.evaluate(h => { location.hash = h; }, `#track?id=${id}&t=${t}`);
async function trackLookup(page, id, t) {
  await page.goto('about:blank'); await page.goto('/#track'); await ready(page);
  await openLink(page, id, t);
}

// The free research mentor, filled through the UI and ready to send.
async function fillBooking(page) {
  await signInAs(page, 'error.page@gmail.com');   // booking needs a signed-in student
  await page.goto('about:blank'); await page.goto('/#book');
  await page.locator('#book article', { hasText: 'Kavita Rao' }).locator('button:text-is("Book")').click();
  await page.locator('#book button.chip[aria-label]:not([disabled])').first().click();
  await page.click('[data-t="dur-20"]');
  await page.fill('[data-t="name"]', 'Error Page Student'); await page.fill('[data-t="phone"]', phone());
  await page.fill('[data-t="college"]', 'ILS Law College, Pune'); await page.selectOption('[data-t="degree"]', 'BA LLB'); await page.selectOption('[data-t="sem"]', '7');
  await page.fill('[data-t="doubt"]', 'Please help me choose a topic for my seminar paper.');
  await page.check('[data-t="f-adult-yes"]'); await page.check('[data-t="agree"]');
}

async function fillPaper(page, info) {
  const PDF = info.outputPath('paper.pdf');
  fs.writeFileSync(PDF, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n' + 'research text '.repeat(200));
  await page.click('#research button:has-text("Submit my paper")'); await page.waitForSelector('#rs-form');
  await page.fill('[data-t="rs-name"]', 'Error Page Writer'); await page.fill('[data-t="rs-mobile"]', phone()); await page.fill('[data-t="rs-title"]', 'Consent under the DPDP Act');
  await page.fill('[data-t="rs-college"]', 'ILS Law College, Pune');
  await page.setInputFiles('[data-t="rs-file"]', PDF); await page.check('[data-t="rs-adult-yes"]'); await page.check('[data-t="rs-agree"]');
  await solveChallenge(page, '[data-t="rs-chal"]');
}

async function adminLogin(page) {
  await page.goto('/#/admin');
  await page.fill('input[type=email]', ADMIN.email); await page.fill('input[type=password]', ADMIN.password);
  await page.click('main button:has-text("Log in")'); await page.waitForSelector('[data-tab="bookings"]');
}

// One API token each per run: logins are rate limited.
let mTok, aTok;
async function mentorSession(page) {
  mTok = mTok || await mentorToken('9876543216'); // Dr. Kavita Rao (m7)
  await signIn(page.context(), { mentor: mTok });
  return mTok;
}
async function adminSession(page) {
  aTok = aTok || await adminToken();
  await signIn(page.context(), { admin: aTok });
  return aTok;
}

// Answers a path with `how.reply` while it is set, and lets the call through otherwise.
async function failing(page, url, reply) {
  const how = { reply };
  await page.route(url, r => (how.reply ? r.fulfill(how.reply) : r.continue()));
  return how;
}
const E500 = { status: 500, json: { error: 'x' } };
const BUSY = { error: 'The service is busy. Try in a minute.' };
const tryAgain = page => shown(page).getByRole('button', { name: 'Try again' }).click();
const goHomeLink = page => shown(page).getByRole('link', { name: 'Go to the home page' });
const mondayCell = page => page.locator('button.cell[aria-label="Mon 10am"]');

test.beforeAll(async () => { await resetData(); mTok = aTok = undefined; });

// ---------- the pages ----------

test('not found: an unknown hash route', async ({ page }) => {
  for (const hash of ['#/nope', '#/']) {
    await page.goto('about:blank'); await page.goto('/' + hash);
    await expectPage(page, 'notfound');
  }
});

test('not found: an unknown path still loads the script and the module', async ({ page }) => {
  const assets = [];
  page.on('response', r => { const p = new URL(r.url()).pathname; if (/vue\.global\.prod\.js|validate\.mjs/.test(p)) assets.push([p, r.headers()['content-type'] || '']); });
  await page.goto('/a/b');
  await expectPage(page, 'notfound');
  expect(assets.map(a => a[0]).sort()).toEqual(['/validate.mjs', '/vue.global.prod.js']);
  for (const [, type] of assets) expect(type).toMatch(/javascript/);
});

test('known routes and plain anchors are not "not found"', async ({ page }) => {
  for (const [hash, h1] of [['#track', null], ['#research', null], ['#/mentor', 'Mentor login'], ['#/terms', 'Terms of Service'], ['#/privacy', 'Privacy Policy'], ['#/admin', 'Admin login']]) {
    await page.goto('about:blank'); await page.goto('/' + hash);
    if (h1) await expect(page.getByRole('heading', { level: 1, name: h1 })).toBeVisible();
    else await expect(page.locator(hash)).toBeVisible();
    await expect(anyProblem(page)).toHaveCount(0);
  }
});

test('broken: no reply, a reply that is not JSON, or a 500 on a marked call', async ({ page }) => {
  for (const handler of [r => r.abort(), r => r.fulfill({ contentType: 'text/html', body: '<p>oops</p>' }), r => r.fulfill({ status: 500, json: { error: 'x' } })]) {
    await page.unrouteAll();
    await page.route('**/api/bookings/lookup', handler);
    await trackLookup(page);
    await expectPage(page, 'broken');
  }
});

test('offline: a marked call with no reply while the browser is offline', async ({ page, context }) => {
  await page.goto('/#track'); await ready(page);
  await context.setOffline(true);
  await openLink(page);
  await expectPage(page, 'offline');
  await context.setOffline(false);
});

test('offline on load: the error screen says so', async ({ page, context }) => {
  await page.route('**/api/health', async r => { await context.setOffline(true); await r.abort(); });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'You are offline', exact: true })).toBeVisible();
  await expect(page.getByText('Check your internet connection, then try again.', { exact: true })).toBeVisible();
  await context.setOffline(false);
});

test('a 500 never shows the server text or the status code', async ({ page }) => {
  await page.route('**/api/bookings/lookup', r => r.fulfill({ status: 500, json: { error: 'D1_ERROR: secret detail' } }));
  await trackLookup(page);
  await expectPage(page, 'broken');
  const clean = async where => { const t = await where.innerText(); expect(t).not.toContain('D1_ERROR'); expect(t).not.toContain('secret detail'); expect(t).not.toMatch(/\b500\b/); };
  await clean(shown(page));
  await shown(page).getByRole('link', { name: 'Go to the home page' }).click();
  await expect(page.locator('#track')).toBeVisible();
  await clean(page.locator('#track'));
  // The home page has its own "500" in its copy, so the whole body is checked for the server text only.
  expect(await page.locator('body').innerText()).not.toContain('secret detail');
});

test('each page fits 360x640, focuses its heading, and passes axe', async ({ page, context }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const open = {
    notfound: async () => { await page.goto('/#/nope'); },
    broken: async () => { await page.route('**/api/bookings/lookup', r => r.abort()); await trackLookup(page); },
    offline: async () => { await page.unrouteAll(); await page.goto('/#track'); await ready(page); await context.setOffline(true); await openLink(page, 'BK-1'); }
  };
  for (const kind of Object.keys(open)) {
    await page.goto('about:blank'); await open[kind]();
    await expectPage(page, kind);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), kind + ' scroll').toBeLessThanOrEqual(360);
    for (const b of await shown(page).locator('button, a.btn, a.btn-ghost').all()) expect((await b.boundingBox()).height, kind + ' action height').toBeGreaterThanOrEqual(44);
    expect((await new AxeBuilder({ page }).analyze()).violations, kind + ' axe').toEqual([]);
    await context.setOffline(false);
  }
});

// ---------- leaving ----------

test('Go to the home page works offline, without a page load', async ({ page, context }) => {
  await page.goto('/#track'); await ready(page);
  await context.setOffline(true);
  await openLink(page);
  await expectPage(page, 'offline');
  const nav = []; page.on('request', r => { if (r.isNavigationRequest()) nav.push(r.url()); });
  await shown(page).getByRole('link', { name: 'Go to the home page' }).click();
  await expect(page.locator('#top')).toBeVisible();
  await expect(anyProblem(page)).toHaveCount(0);
  await expect(page.locator('#app h1:visible')).toBeFocused();
  expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe('/');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(nav).toEqual([]);
  await context.setOffline(false);
});

test('Go to the home page from an unknown path', async ({ page }) => {
  await page.goto('/a/b#x');
  await expectPage(page, 'notfound');
  await goHomeLink(page).click();
  await expect(page.locator('#top')).toBeVisible();
  await expect(page.locator('#app h1:visible')).toBeFocused();
  expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe('/');
});

test('a hashchange clears the page', async ({ page }) => {
  await page.goto('/#/nope');
  await expectPage(page, 'notfound');
  await page.evaluate(() => { location.hash = '#/terms'; });
  await expect(page.getByRole('heading', { level: 1, name: 'Terms of Service' })).toBeVisible();
  await expect(anyProblem(page)).toHaveCount(0);
});

test('a failed save, then Try again: typed fields stay, data reloads, no POST is sent', async ({ page }) => {
  await adminLogin(page);
  await page.click('[data-tab="settings"]');
  await page.fill('[data-t="set-wa"]', 'https://chat.whatsapp.com/TypedButNotSaved');
  await page.fill('[data-t="fee10-m1"]', '211');
  await page.route('**/api/admin/settings', r => r.fulfill({ status: 500, json: { error: 'x' } }));
  await page.click('[data-t="set-save"]');
  await expectPage(page, 'broken');
  const sent = []; page.on('request', r => { const p = new URL(r.url()).pathname; if (p.startsWith('/api/')) sent.push(r.method() + ' ' + p); });
  await shown(page).getByRole('button', { name: 'Try again' }).click();
  await expect(anyProblem(page)).toHaveCount(0);
  await expect.poll(() => sent).toContain('GET /api/admin/data');
  await page.waitForTimeout(500);
  await expect(page.locator('[data-t="set-wa"]')).toHaveValue('https://chat.whatsapp.com/TypedButNotSaved');
  await expect(page.locator('[data-t="fee10-m1"]')).toHaveValue('211');
  await expect(page.locator('[data-t="set-save"]')).toBeFocused();
  expect(sent.filter(s => !s.startsWith('GET '))).toEqual([]);
});

test('while a page shows, the open dialog is left alone and Escape does nothing', async ({ page }) => {
  await adminLogin(page);
  await page.click('[data-tab="mentors"]'); await page.click('[data-t="add-mentor"]'); await page.waitForSelector('.modal');
  await page.fill('[data-t="mf-name"]', 'Adv. Typed Name');
  await expect(page.locator('body')).toHaveClass(/noscroll/);
  await page.route('**/api/admin/mentors', r => r.fulfill({ status: 500, json: { error: 'x' } }));
  await page.click('[data-t="mf-save"]');
  await expectPage(page, 'broken');
  await expect(page.locator('body')).not.toHaveClass(/noscroll/);
  await page.keyboard.press('Escape');
  await expectPage(page, 'broken');
  await shown(page).getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.modal')).toBeVisible();
  await expect(page.locator('[data-t="mf-name"]')).toHaveValue('Adv. Typed Name');
});

test('a failed screen load opens the page, and Try again loads the screen', async ({ page }) => {
  let n = 0;
  await page.route('**/api/mentors', r => (++n === 1 ? r.fulfill({ status: 500, json: { error: 'x' } }) : r.continue()));
  await page.goto('/');
  await expectPage(page, 'broken');
  await shown(page).getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#book article').first()).toBeVisible();
  await expect(anyProblem(page)).toHaveCount(0);
  expect(n).toBe(2);
});

test('an open page is not replaced by a later failure', async ({ page }) => {
  // On load the route shows "not found" first, then the marked mentor list load fails.
  const mentors = page.waitForResponse(r => new URL(r.url()).pathname === '/api/mentors');
  await page.route('**/api/mentors', r => r.fulfill({ status: 500, json: { error: 'x' } }));
  await page.goto('/#/nope');
  expect((await mentors).status()).toBe(500);
  await page.waitForTimeout(300);
  await expectPage(page, 'notfound');
});

test('mentor screen: Try again after a failed first load shows the saved review', async ({ page }) => {
  const tok = await mentorSession(page);
  // The newest booking is the one the portal shows first.
  const data = Buffer.from('%PDF-1.4\n%%EOF\n' + 'text '.repeat(200)).toString('base64');
  const made = await api('POST', '/api/bookings', student({ mentorId: 'm7', slot: await firstOpenSlot('m7'), phone: phone(), paper: { name: 'paper.pdf', data } }));
  expect(made.status).toBe(200);
  const id = made.data.booking.id;
  expect((await api('POST', '/api/mentor/bookings/' + id + '/review', { text: 'Saved review text' }, tok)).status).toBe(200);
  const me = await failing(page, '**/api/mentor/me', E500);
  await page.goto('/#/mentor');
  await expectPage(page, 'broken');
  me.reply = null;
  await tryAgain(page);
  await expect(page.locator('main:visible .row.on')).toContainText(id);
  await expect(page.locator('[data-t="m-review"]')).toHaveValue('Saved review text');
});

test('mentor screen: Try again loads it, and unsaved availability survives a failed save', async ({ page }) => {
  await mentorSession(page);
  const me = await failing(page, '**/api/mentor/me', E500);
  await page.goto('/#/mentor');
  await expectPage(page, 'broken');
  me.reply = null;
  await tryAgain(page);
  await expect(page.locator('main:visible .row').first()).toBeVisible();
  await expect(anyProblem(page)).toHaveCount(0);

  await page.click('button.chip:has-text("My availability")');
  const after = (await mondayCell(page).getAttribute('aria-pressed')) === 'true' ? 'false' : 'true';
  await mondayCell(page).click();
  await page.route('**/api/mentor/availability', r => r.fulfill(E500));
  await page.click('button:has-text("Save availability")');
  await expectPage(page, 'broken');
  const reload = page.waitForResponse(r => new URL(r.url()).pathname === '/api/mentor/me');
  const put = count(page, 'PUT', /^\/api\/mentor\/availability$/);
  await tryAgain(page);
  await reload;
  await page.waitForTimeout(300);
  await expect(mondayCell(page)).toHaveAttribute('aria-pressed', after);
  expect(put.v).toBe(0);
});

test('a toast from the failed action is gone after leaving the page', async ({ page }) => {
  await mentorSession(page);
  await page.goto('/#/mentor');
  await page.click('button.chip:has-text("My availability")');
  await page.route('**/api/mentor/availability', r => r.fulfill(E500));
  await page.click('button:has-text("Save availability")');
  await expectPage(page, 'broken');
  await expect(page.locator('.toast')).toHaveCount(1); // set behind the page
  await tryAgain(page);
  await expect(anyProblem(page)).toHaveCount(0);
  // Counted once, without waiting: the toast would expire by itself after 3.2 s.
  expect(await page.locator('.toast').count()).toBe(0);
});

test('a failed slot load, then Try again: slots show, no old error, first open day selected', async ({ page }) => {
  let n = 0;
  await page.route('**/api/slots*', async r => {
    if (++n === 1) return r.fulfill(E500);
    const res = await r.fetch(); const j = await res.json();
    // Close the first day, so "first open day" differs from the default selection.
    j.days[0].slots.forEach(s => { s.state = 'taken'; });
    await r.fulfill({ response: res, json: j });
  });
  await page.goto('/#book');
  await page.locator('#book article', { hasText: 'Kavita Rao' }).locator('button:text-is("Book")').click();
  await expectPage(page, 'broken');
  await tryAgain(page);
  await expect(page.locator('#book button.chip', { hasText: 'Tomorrow' })).toBeVisible();
  await expect(anyProblem(page)).toHaveCount(0);
  await expect(page.locator('#book .err')).toHaveCount(0);
  await expect(page.locator('#book button.chip', { hasText: 'Tomorrow' })).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#book button.chip[aria-label]:not([disabled])').first()).toBeVisible();
});

test('after a full admin reload, polls refresh the settings form again', async ({ page }) => {
  const tok = await adminSession(page);
  const sets = (await api('GET', '/api/admin/data', null, tok)).data.settings;
  const save = async waGroup => expect((await api('PUT', '/api/admin/settings', Object.assign({}, sets, { waGroup }), tok)).status).toBe(200);
  await save('');
  await page.clock.install();
  await page.goto('/#/admin');
  await page.click('[data-tab="settings"]');
  const wa = page.locator('[data-t="set-wa"]');
  await wa.fill('https://chat.whatsapp.com/TypedButNotSaved');
  // Leaving the screen and coming back replaces the whole form from the server.
  await page.evaluate(() => { location.hash = '#/terms'; });
  await expect(page.getByRole('heading', { level: 1, name: 'Terms of Service' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/admin'; });
  await expect(wa).toHaveValue('');
  await save('https://chat.whatsapp.com/FromAnotherAdmin');
  await page.clock.runFor(15000);
  await expect(wa).toHaveValue('https://chat.whatsapp.com/FromAnotherAdmin');
  await save(sets.waGroup || '');
});

test('mentors that failed at start load on the next refresh, not on Go to the home page', async ({ page }) => {
  await page.clock.install();
  const mentors = await failing(page, '**/api/mentors', E500);
  await page.goto('/');
  await expectPage(page, 'broken');
  mentors.reply = null;
  const n = count(page, 'GET', /^\/api\/mentors$/);
  await goHomeLink(page).click();
  await expect(page.locator('#top')).toBeVisible();
  await page.waitForTimeout(300);
  expect(n.v).toBe(0);
  await page.clock.runFor(15000);
  await expect(page.locator('#book article').first()).toBeVisible();
  await page.clock.runFor(15000);
  expect(n.v).toBe(1);
  await expect(anyProblem(page)).toHaveCount(0);
});

for (const [screen, path, session, status] of [['mentor', '/api/mentor/me', mentorSession, 503], ['admin', '/api/admin/data', adminSession, 429]]) {
  test(`${screen} screen: Try again shows the message of a ${status}`, async ({ page }) => {
    await session(page);
    const how = await failing(page, '**' + path, E500);
    await page.goto('/#/' + screen);
    await expectPage(page, 'broken');
    how.reply = { status, json: BUSY };
    await tryAgain(page);
    await expect(page.locator('.toast')).toHaveText(BUSY.error);
    await expect(anyProblem(page)).toHaveCount(0);
  });
}

// ---------- stays inline ----------

test('a marked call answered with a JSON 503 stays inline', async ({ page }) => {
  const n = count(page, 'POST', /^\/api\/bookings\/lookup$/);
  await page.route('**/api/bookings/lookup', r => r.fulfill({ status: 503, json: BUSY }));
  await trackLookup(page);
  await expect(page.locator('#track .err')).toHaveText(BUSY.error);
  expect(n.v).toBe(1);
  await expect(anyProblem(page)).toHaveCount(0);
});

test('booking 409 and 400 stay inline', async ({ page }) => {
  for (const [status, json, text] of [[409, { error: 'That slot was just taken. Please pick another.' }, 'That slot was just taken'], [400, { error: 'Please fix the highlighted fields.', fields: { email: 'Enter a real email' } }, 'Please fix the highlighted fields']]) {
    await page.unrouteAll();
    const n = count(page, 'POST', /^\/api\/bookings$/);
    await page.route('**/api/bookings', r => r.request().method() === 'POST' ? r.fulfill({ status, json }) : r.continue());
    await fillBooking(page);
    await page.click('[data-t="pay"]');
    await expect(page.locator('#book')).toContainText(text);
    expect(n.v).toBe(1);
    await expect(anyProblem(page)).toHaveCount(0);
  }
});

test('owner login 401 and code request 429 stay inline', async ({ page }) => {
  const login = count(page, 'POST', /^\/api\/admin\/login$/);
  await page.goto('/#/admin');
  await page.fill('input[type=email]', ADMIN.email); await page.fill('input[type=password]', 'wrong-password');
  await page.click('main button:has-text("Log in")');
  await expect(page.locator('main .err')).toHaveText('Wrong email or password.');
  expect(login.v).toBe(1);
  await expect(anyProblem(page)).toHaveCount(0);

  const otp = count(page, 'POST', /^\/api\/mentor\/clerk-login$/);
  await page.route('**/api/mentor/clerk-login', r => r.fulfill({ status: 429, json: { error: 'Too many login attempts. Wait 15 minutes.' } }));
  await page.goto('/#/mentor');
  await page.waitForSelector('[data-t="m-demo"] option[value="meera.kulkarni@example.com"]', { state: 'attached' });
  await page.selectOption('[data-t="m-demo"]', 'meera.kulkarni@example.com');
  await expect(page.locator('main .err')).toHaveText('Too many login attempts. Wait 15 minutes.');
  expect(otp.v).toBe(1);
  await expect(anyProblem(page)).toHaveCount(0);
});

const FAILS = {
  500: [r => r.fulfill({ status: 500, json: { error: 'Something broke on our side.' } }), 'Something broke on our side.'],
  'no reply': [r => r.abort(), 'Network problem. Check your connection and try again.']
};
for (const [name, [handler, message]] of Object.entries(FAILS)) {
  test(`booking POST, ${name}: stays inline`, async ({ page }) => {
    const n = count(page, 'POST', /^\/api\/bookings$/);
    await page.route('**/api/bookings', r => r.request().method() === 'POST' ? handler(r) : r.continue());
    await fillBooking(page);
    await page.click('[data-t="pay"]');
    await expect(page.locator('#book .err').first()).toBeVisible();
    await expect(page.locator('[data-t="name"]')).toHaveValue('Error Page Student');
    expect(n.v).toBe(1);
    await expect(anyProblem(page)).toHaveCount(0);
  });

  test(`research POST, ${name}: stays inline`, async ({ page }, info) => {
    const n = count(page, 'POST', /^\/api\/research$/);
    await signInAs(page, 'error.writer@gmail.com');   // sending a paper needs a signed-in student
    await page.goto('/#research');
    await fillPaper(page, info);
    await page.route('**/api/research', handler);
    await page.click('[data-t="rs-pay"]');
    await expect(page.locator('#rs-form .err')).toBeVisible();
    expect(n.v).toBe(1);
    await expect(anyProblem(page)).toHaveCount(0);
  });

  test(`research retry POST, ${name}: stays inline`, async ({ page }, info) => {
    await signInAs(page, 'error.writer@gmail.com');   // sending a paper needs a signed-in student
    await page.goto('/#research');
    await page.check('.demo-bar input[type=checkbox]');
    await fillPaper(page, info);
    await page.click('[data-t="rs-pay"]');
    await page.waitForSelector('#rs-form :text("Payment didn\'t go through")', { timeout: 8000 });
    await page.uncheck('.demo-bar input[type=checkbox]');
    const n = count(page, 'POST', /^\/api\/research\/retry$/);
    await page.route('**/api/research/retry', handler);
    await page.click('#rs-form button:has-text("Try payment again")');
    await expect(page.locator('.toast')).toHaveText(message);
    expect(n.v).toBe(1);
    await expect(anyProblem(page)).toHaveCount(0);
    await expect(page.locator('#rs-form :text("Payment didn\'t go through")')).toBeVisible();
  });
}

// ---------- never opens a page ----------

test('a failing slots reload after a successful booking keeps the confirmation', async ({ page }) => {
  await fillBooking(page);
  const slots = count(page, 'GET', /^\/api\/slots$/);
  await page.route('**/api/slots*', r => r.fulfill({ status: 500, json: { error: 'x' } }));
  await page.click('[data-t="pay"]');
  await expect(page.locator('#book')).toContainText('Request sent', { timeout: 8000 });
  await expect.poll(() => slots.v).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  await expect(page.locator('#book')).toContainText(/BK-\d+/);
  await expect(anyProblem(page)).toHaveCount(0);
});

async function trackRealBooking(page, patch) {
  const made = (await api('POST', '/api/bookings', student({ mentorId: 'm1', slot: await firstOpenSlot('m1'), phone: phone() }))).data;
  const bk = made.booking;
  if (patch) await page.route('**/api/bookings/lookup', async r => { const res = await r.fetch(); const j = await res.json(); Object.assign(j.booking, patch); await r.fulfill({ response: res, json: j }); });
  await trackLookup(page, bk.id, made.accessToken);
  await expect(page.locator('[data-t="trk-res"]')).toContainText(bk.id);
  return bk;
}

test('a failing chat poll never opens a page', async ({ page }) => {
  await trackRealBooking(page);
  const polls = count(page, 'POST', /^\/api\/bookings\/[^/]+\/msgs$/);
  await page.route('**/api/bookings/*/msgs', r => r.fulfill({ status: 500, json: { error: 'x' } }));
  await expect.poll(() => polls.v, { timeout: 10000 }).toBeGreaterThan(1);
  await expect(anyProblem(page)).toHaveCount(0);
  await expect(page.locator('[data-t="trk-res"]')).toBeVisible();
});

test('a failing room call from Join on Zoom never opens a page', async ({ page }) => {
  await page.addInitScript(() => { window.open = () => null; });
  await trackRealBooking(page, { status: 'confirmed', link: 'https://us05web.zoom.us/j/12345678901' });
  const room = count(page, 'POST', /^\/api\/bookings\/[^/]+\/room$/);
  await page.route('**/api/bookings/*/room', r => r.abort());
  await page.click('[data-t="trk-call"]');
  await expect.poll(() => room.v).toBe(1);
  await page.waitForTimeout(300);
  await expect(anyProblem(page)).toHaveCount(0);
  await expect(page.locator('[data-t="trk-res"]')).toBeVisible();
});

test('a failing reload after an admin save never opens a page', async ({ page }) => {
  await adminLogin(page);
  await page.click('[data-tab="settings"]');
  const save = count(page, 'PUT', /^\/api\/admin\/settings$/);
  const reload = count(page, 'GET', /^\/api\/(admin\/data|mentors)$/);
  await page.route(/\/api\/(admin\/data|mentors)$/, r => r.fulfill({ status: 500, json: { error: 'x' } }));
  const put = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/api/admin/settings'));
  await page.click('[data-t="set-save"]');
  expect((await put).status()).toBe(200);
  expect(save.v).toBe(1);
  await expect.poll(() => reload.v).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(300);
  await expect(anyProblem(page)).toHaveCount(0);
  await expect(page.locator('[data-t="set-save"]')).toBeVisible();
});

// The 15 s refresh. Each case proves the request fired before looking for a page or a message.
async function pollFails(page, method, re) {
  await page.route(u => re.test(u.pathname), r => r.fulfill(E500));
  const failed = page.waitForResponse(r => r.request().method() === method && re.test(new URL(r.url()).pathname) && r.status() === 500);
  await page.clock.runFor(15000);
  await failed;
  await page.waitForTimeout(300);
  await expect(anyProblem(page)).toHaveCount(0);
  await expect(page.locator('.toast')).toHaveCount(0);
}

test('a failing 15 s refresh on the admin screen never opens a page', async ({ page }) => {
  await adminSession(page);
  await page.clock.install();
  await page.goto('/#/admin');
  await page.click('[data-tab="settings"]');
  await pollFails(page, 'GET', /^\/api\/admin\/data$/);
  await expect(page.locator('[data-t="set-save"]')).toBeVisible();
});

test('a failing 15 s refresh on the mentor screen never opens a page', async ({ page }) => {
  await mentorSession(page);
  await page.clock.install();
  await page.goto('/#/mentor');
  await expect(page.locator('main:visible .row').first()).toBeVisible();
  await pollFails(page, 'GET', /^\/api\/mentor\/me$/);
  await expect(page.locator('main:visible .row').first()).toBeVisible();
});

test('a failing 15 s refresh of a tracked booking never opens a page', async ({ page }) => {
  await page.clock.install();
  const bk = await trackRealBooking(page);
  await pollFails(page, 'POST', /^\/api\/bookings\/lookup$/);
  await expect(page.locator('[data-t="trk-res"]')).toContainText(bk.id);
});
