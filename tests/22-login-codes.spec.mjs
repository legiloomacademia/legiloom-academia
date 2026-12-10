// Hashed, single-use login codes: at most 5 guesses each, even in parallel, and no reply tells whether an account exists.
import { test, expect } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { createCore } from '../functions/lib/core.mjs';
import { createAuth } from '../functions/lib/auth.mjs';
import { onlyDesktop, api, resetData, mentorLoginUI, MAIL_ENV } from './helpers.mjs';
import { memoryStore } from './memory-store.mjs';

onlyDesktop(test);

const PEPPER = 'test-only';   // a throwaway value for in-memory tests, never a real secret
const SENT_EMAIL = { sent: true, message: "If this email is registered, we've sent a code." };
const SENT_PHONE = { sent: true, message: "If this phone number is registered, we've sent a code." };
const WRONG = { status: 400, data: { error: 'Wrong code. Check and try again.' } };
const LOCKED = { status: 429, data: { error: 'Too many wrong codes. Request a new one.' } };
// Compare a login reply without its session token, so a failing test never prints one.
const noToken = ({ status, data }) => ({ status, data });
const other = code => String((Number(code) + 1) % 1e6).padStart(6, '0');
const noCode = ({ demoCode, ...rest }) => rest;

// ---- auth.mjs: issueCode and checkCode ----
test('a code is stored only as an HMAC of the pepper, the account, a nonce and the code', async () => {
  const store = memoryStore(); const auth = createAuth({ store, now: () => 1000, pepper: PEPPER });
  const code = await auth.issueCode('mentor:m1');
  expect(/^\d{6}$/.test(code), 'six digits').toBe(true);
  const row = await store.get('otp', 'mentor:m1');
  expect(Object.keys(row).sort()).toEqual(['exp', 'hash', 'nonce']);
  expect(row.exp).toBe(1000 + 600000);
  expect(row.hash === createHmac('sha256', PEPPER).update('mentor:m1:' + row.nonce + ':' + code).digest('hex'), 'hash is the HMAC').toBe(true);
  expect(store.dump().includes(code), 'code found in the store').toBe(false);
});

test('a code works once, then is refused, even when the right code is sent twice at once', async () => {
  const store = memoryStore({ lag: true }); const auth = createAuth({ store, now: () => 1000, pepper: PEPPER });
  let code = await auth.issueCode('mentor:m1');
  expect(await auth.checkCode('mentor:m1', code)).toBe('ok');
  expect(await auth.checkCode('mentor:m1', code)).toBe('expired');
  code = await auth.issueCode('mentor:m1');
  expect((await Promise.all([auth.checkCode('mentor:m1', code), auth.checkCode('mentor:m1', code)])).sort()).toEqual(['expired', 'ok']);
});

test('a code row left by the old plain-text format is refused as expired, not a crash', async () => {
  const store = memoryStore(); const auth = createAuth({ store, now: () => 1000, pepper: PEPPER });
  await store.put('otp', 'mentor:m1', { code: '123456', exp: 2000, tries: 0 });
  expect(await auth.checkCode('mentor:m1', '123456')).toBe('expired');
});

test('a code expires after 10 minutes', async () => {
  let t = 0; const auth = createAuth({ store: memoryStore(), now: () => t, pepper: PEPPER });
  const code = await auth.issueCode('team:s1');
  t = 600001;
  expect(await auth.checkCode('team:s1', code)).toBe('expired');
});

test('20 parallel wrong guesses: 5 are checked, the rest and then the right code are locked out', async () => {
  const auth = createAuth({ store: memoryStore({ lag: true }), now: () => 1000, pepper: PEPPER });
  const code = await auth.issueCode('mentor:m1');
  const out = await Promise.all(Array.from({ length: 20 }, () => auth.checkCode('mentor:m1', other(code))));
  expect(out.filter(x => x === 'wrong').length).toBe(5);
  expect(out.filter(x => x === 'locked').length).toBe(15);
  expect(await auth.checkCode('mentor:m1', code)).toBe('locked');
});

// ---- core: settings and limits ----
const asha = { id: 'm1', name: 'Asha Rao', email: 'asha@example.com', phone: '9811100001', cat: 'litigation', active: true };
const OWNER = { ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'test-only' };
const mk = (env, store = memoryStore()) => { const core = createCore({ store, env }); return { store, call: (m, path, body, ip = '1.1.1.1') => core.handle(m, path, body || {}, ip) }; };

test('without SESSION_PEPPER outside demo mode, mentor and team logins answer 503', async () => {
  const { store, call } = mk({ ...OWNER }); await store.put('mentor', 'm1', asha);
  const off = { status: 503, data: { error: 'Login is not set up yet.' } };
  for (const kind of ['mentor', 'team']) {
    expect(await call('POST', `/api/${kind}/otp`, { email: 'asha@example.com' })).toEqual(off);
    expect(await call('POST', `/api/${kind}/login`, { email: 'asha@example.com', code: '123456' })).toEqual(off);
  }
  expect(store.count('otp')).toBe(0);
  // Demo mode falls back to a fixed pepper, so local and staging logins work without the variable.
  expect((await mk({ DEMO_MODE: 'true' }).call('POST', '/api/mentor/otp', { email: 'asha@example.com' })).status).toBe(200);
});

test('the 21st code request from one IP in 15 minutes is refused, whatever the emails', async () => {
  const { call } = mk({ SESSION_PEPPER: PEPPER, ...MAIL_ENV });   // unknown emails, so nothing is sent
  for (let i = 1; i <= 20; i++) expect((await call('POST', '/api/mentor/otp', { email: `person${i}@example.com` })).status).toBe(200);
  expect((await call('POST', '/api/mentor/otp', { email: 'person21@example.com' })).status).toBe(429);
  expect((await call('POST', '/api/mentor/otp', { email: 'person21@example.com' }, '2.2.2.2')).status).toBe(200);
});

test('20 parallel wrong owner passwords: at most 8 are checked, then the right one is refused too', async () => {
  const { call } = mk({ ...OWNER, SESSION_PEPPER: PEPPER }, memoryStore({ lag: true }));
  const out = await Promise.all(Array.from({ length: 20 }, () => call('POST', '/api/admin/login', { email: OWNER.ADMIN_EMAIL, password: 'wrong' })));
  expect(out.filter(r => r.status === 401).length).toBeLessThanOrEqual(8);
  expect(out.filter(r => r.status === 429).length).toBeGreaterThanOrEqual(12);
  expect((await call('POST', '/api/admin/login', { email: OWNER.ADMIN_EMAIL, password: OWNER.ADMIN_PASSWORD })).status).toBe(429);
});

// ---- over HTTP, against the local D1 ----
test.describe('login routes', () => {
  let own;
  test.beforeEach(async () => { own = await resetData(); });

  test('the code request answers the same for unknown, paused and active accounts', async () => {
    await api('POST', '/api/admin/mentors/m2/action', { action: 'pause', reason: 'Testing' }, own);
    await api('POST', '/api/admin/team/s1/action', { action: 'revoke' }, own);
    const cases = { mentor: ['nobody@example.com', 'rohan.deshpande@example.com', 'meera.kulkarni@example.com'], team: ['nobody@example.com', 'rahul.verma@example.com', 'sneha.pillai@example.com'] };
    for (const [kind, [unknown, paused, active]] of Object.entries(cases)) {
      for (const email of [unknown, paused]) {
        const r = await api('POST', `/api/${kind}/otp`, { email });
        expect({ status: r.status, data: noCode(r.data) }, `${kind} ${email}`).toEqual({ status: 200, data: SENT_EMAIL });
        expect('demoCode' in r.data, `${kind} ${email} gets no code`).toBe(false);
      }
      const r = await api('POST', `/api/${kind}/otp`, { email: active });
      expect(r.status).toBe(200); expect(noCode(r.data)).toEqual(SENT_EMAIL); expect(/^\d{6}$/.test(r.data.demoCode), 'active account gets a demo code').toBe(true);
    }
    const p = await api('POST', '/api/mentor/otp', { phone: '9876543210' });
    expect(noCode(p.data)).toEqual(SENT_PHONE);
    const u = await api('POST', '/api/mentor/otp', { phone: '9000000000' });
    expect({ status: u.status, data: noCode(u.data) }).toEqual({ status: 200, data: SENT_PHONE });
    expect('demoCode' in u.data).toBe(false);
  });

  test('a wrong code never reveals whether the account exists', async () => {
    for (const [kind, real] of [['mentor', 'meera.kulkarni@example.com'], ['team', 'sneha.pillai@example.com']]) {
      const login = (email, code) => api('POST', `/api/${kind}/login`, { email, code }).then(noToken);
      const fake = 'nobody.' + kind + '@example.com';
      expect(await login(fake, '000000'), 'no code requested').toEqual(await login(real, '000000'));
      const code = (await api('POST', `/api/${kind}/otp`, { email: real })).data.demoCode;
      await api('POST', `/api/${kind}/otp`, { email: fake });
      for (let i = 0; i < 5; i++) {
        expect(await login(real, other(code)), 'registered, guess ' + (i + 1)).toEqual(WRONG);
        expect(await login(fake, other(code)), 'unknown, guess ' + (i + 1)).toEqual(WRONG);
      }
      expect(await login(real, other(code))).toEqual(LOCKED);
      expect(await login(fake, other(code))).toEqual(LOCKED);
    }
  });

  test('a login code works once and then is refused', async () => {
    const code = (await api('POST', '/api/mentor/otp', { email: 'meera.kulkarni@example.com' })).data.demoCode;
    const first = await api('POST', '/api/mentor/login', { email: 'meera.kulkarni@example.com', code });
    expect(first.status).toBe(200); expect(first.token).toBeTruthy();
    expect(noToken(await api('POST', '/api/mentor/login', { email: 'meera.kulkarni@example.com', code }))).toEqual({ status: 400, data: { error: 'Code expired. Request a new one.' } });
  });

  test('20 parallel wrong codes: at most 5 answer "Wrong code", then the right code is refused', async () => {
    const code = (await api('POST', '/api/mentor/otp', { email: 'meera.kulkarni@example.com' })).data.demoCode;
    const out = await Promise.all(Array.from({ length: 20 }, () => api('POST', '/api/mentor/login', { email: 'meera.kulkarni@example.com', code: other(code) })));
    expect(out.filter(r => r.status === 400).length).toBeLessThanOrEqual(5);
    expect(out.filter(r => r.status === 429).length).toBeGreaterThanOrEqual(15);
    expect(noToken(await api('POST', '/api/mentor/login', { email: 'meera.kulkarni@example.com', code }))).toEqual(LOCKED);
  });

  test('five fresh codes allow at most 25 wrong guesses in 15 minutes, then 429', async () => {
    const email = 'rahul.verma@example.com'; let wrong = 0;
    for (let n = 0; n < 5; n++) {
      const code = (await api('POST', '/api/team/otp', { email })).data.demoCode;
      for (let i = 0; i < 6; i++) if ((await api('POST', '/api/team/login', { email, code: other(code) })).status === 400) wrong++;
    }
    expect(wrong).toBe(25);
    expect((await api('POST', '/api/team/otp', { email })).status).toBe(429);
  });

  test('6 parallel code requests for one email: at most 5 are accepted', async () => {
    const out = await Promise.all(Array.from({ length: 6 }, () => api('POST', '/api/mentor/otp', { email: 'parallel.quota@example.com' })));
    expect(out.filter(r => r.status === 200).length).toBeLessThanOrEqual(5);
    expect(out.filter(r => r.status === 429).length).toBeGreaterThanOrEqual(1);
  });
});

// ---- the page ----
test.describe('login screens', () => {
  test.beforeEach(async () => { await resetData(); });

  test('the mentor and team login screens show the reply message', async ({ page }) => {
    await page.goto('/#/mentor');
    await page.fill('[data-t="m-email"]', 'meera.kulkarni@example.com');
    await page.click('button:has-text("Email me a code")');
    await expect(page.locator('[data-t="m-sent"]')).toHaveText(SENT_EMAIL.message);
    await page.goto('/#/admin');
    await page.click('[data-t="team-tab"]');
    await page.fill('[data-t="t-email"]', 'sneha.pillai@example.com');
    await page.click('button:has-text("Email me a code")');
    await expect(page.locator('[data-t="t-sent"]')).toHaveText(SENT_EMAIL.message);
  });

  // A mentor's team console runs on the mentor session: leaving it keeps the portal; leaving the portal ends both.
  for (const first of ['team console', 'mentor portal']) {
    test(`a mentor with extra access who logs out of the ${first}`, async ({ page }) => {
      const own = await resetData();
      await api('POST', '/api/admin/mentors/m1/action', { action: 'perms', perms: ['research'] }, own);
      await mentorLoginUI(page, 'Meera');
      await page.click('button:has-text("Team console")');
      await expect(page.locator('.a-head-actions')).toContainText('(mentor)');
      await page.reload();
      await expect(page.locator('.a-head-actions'), 'the team console survives a reload').toContainText('(mentor)');
      if (first === 'team console') {
        await page.click('.a-head-actions button:has-text("Log out")');
        await expect(page).toHaveURL(/#\/mentor$/);
        await page.reload();
        await expect(page.getByText('Signed in as')).toBeVisible();
        await page.waitForSelector('.row');
      } else {
        await page.goto('/#/mentor'); await page.reload();
        await page.click('header button:has-text("Log out")');
        await expect(page.locator('h1:has-text("Mentor login")')).toBeVisible();
        await page.goto('/#/admin'); await page.reload();
        await expect(page.locator('h1:has-text("Admin login")')).toBeVisible();
      }
    });
  }
});
