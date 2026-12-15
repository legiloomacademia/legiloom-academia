// Task 34: registering a mentor also sends Clerk's invitation email, and its link opens the mentor portal.
// Server: a core with a fake Clerk. Page: the fake clerk-js over the demo server. Nothing here calls Clerk or Brevo.
import { test, expect } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { memoryStore } from './memory-store.mjs';
import { fakeClerk, browserClerk, CLERK_ENV, STAGING } from './fake-clerk.mjs';
import { resetData, api, adminToken, mentorToken, signIn, cookieToken, withMailApi, DEMO_ENV, MAIL_ENV } from './helpers.mjs';

const ENV = { ...CLERK_ENV, ...MAIL_ENV, SESSION_PEPPER: 'test-only', ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'test-only' };
const NEW = { name: 'Bina Shah', cats: ['litigation'], phone: '9811100055', email: 'Bina@Example.com', fees: { p10: 199, p20: 349 } };
const EM = 'bina@example.com';

async function site({ lag = false, env = ENV, login = { email: 'owner@example.com', password: 'test-only' } } = {}) {
  const k = await fakeClerk(), store = memoryStore({ lag });
  const core = createCore({ store, env, clerkFetch: k.fetch });
  const call = (m, p, b, cookie = '', bearer = '') => core.handle(m, p, b || {}, '1.1.1.1', { admin: cookie }, undefined, bearer);
  const owner = cookieToken(await call('POST', '/api/admin/login', login));
  const register = x => call('POST', '/api/admin/mentors', { ...NEW, ...x }, owner);
  const act = (id, action, cookie = owner) => call('POST', `/api/admin/mentors/${id}/action`, { action }, cookie);
  const state = async id => (await call('GET', '/api/admin/data', {}, owner)).data.mentorsFull.find(m => m.id === id).invite;
  // Moves the last invitation into the past.
  const age = async (id, ms) => { const m = await store.get('mentor', id); m.invite.at -= ms; await store.put('mentor', id, m); };
  return { k, store, call, owner, register, act, state, age };
}

test.describe('server', () => {
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project');

  test('registering sends one Clerk invitation to the registered email, landing on /#/mentor, and nothing through Brevo', async () => {
    const s = await site();
    await withMailApi(async mails => {
      const r = await s.register();
      expect(r.status, JSON.stringify(r.data)).toBe(200);
      expect(r.data).toMatchObject({ done: true, invite: 'sent' });
      expect(r.data.msg).toBe('Registered Bina Shah. They log in with ' + EM + '. Invitation email sent.');
      expect(s.k.invites).toEqual([{ email_address: EM, redirect_url: STAGING + '/#/mentor', notify: true, ignore_existing: true, expires_in_days: 30 }]);
      expect(await s.state(r.data.id)).toMatchObject({ state: 'invited', expired: false });
      expect(mails).toEqual([]);
    });
  });

  for (const [name, set, reason] of [
    ['Clerk is down', k => k.setDown(true), 'the sign-in service did not answer'],
    ['the hourly limit is reached', k => k.refuseInvites({ status: 429, headers: { 'retry-after': '1500' } }), 'too many invitations were sent this hour, try again in 25 minutes'],
    ['Clerk refuses the address', k => k.refuseInvites({ status: 422 }), 'the sign-in service refused it (422), check the email address'],
    ['Clerk refuses our key', k => k.refuseInvites({ status: 401 }), 'the sign-in service answered 401'],
  ]) {
    test('registering works when ' + name + ': the mentor is saved, the reason is shown, and it can be sent again at once', async () => {
      const s = await site(); set(s.k);
      const logs = [], real = console.error; console.error = (...a) => logs.push(a.join(' '));
      let r; try { r = await s.register(); } finally { console.error = real; }
      expect(r.status).toBe(200);
      expect(r.data).toMatchObject({ done: true, invite: 'failed', msg: 'Mentor registered. The invitation email could not be sent: ' + reason + '. You can resend it.' });
      expect(await s.store.get('mentor', r.data.id)).toMatchObject({ email: EM, active: true });
      expect(await s.state(r.data.id)).toMatchObject({ state: 'none' });
      expect(logs.length).toBe(1);
      expect(logs[0]).not.toMatch(/bina|sk_test|secret detail/i);   // the status code only
      s.k.setDown(false); s.k.refuseInvites(null);
      expect((await s.act(r.data.id, 'invite')).data).toMatchObject({ done: true, invite: 'sent' });
      expect(await s.state(r.data.id)).toMatchObject({ state: 'invited' });
    });
  }

  test('a double press sends one email; within 5 minutes a resend sends nothing; afterwards it replaces the old invitation', async () => {
    const s = await site({ lag: true });
    await s.store.put('mentor', 'm1', { id: 'm1', name: 'Asha Rao', cat: 'litigation', phone: '9811100001', email: 'asha@example.com', active: true });
    const two = await Promise.all([s.act('m1', 'invite'), s.act('m1', 'invite')]);
    expect(two.map(r => r.status)).toEqual([200, 200]);
    expect(two.map(r => r.data.invite).sort()).toEqual(['sent', 'wait']);
    expect(s.k.invites.length).toBe(1);
    const again = await s.act('m1', 'invite');
    expect(again.data).toMatchObject({ invite: 'wait', msg: 'An invitation was just sent to Asha Rao. You can resend it in 5 minutes.' });
    expect(s.k.invites.length).toBe(1);
    await s.age('m1', 5 * 60000);
    expect((await s.act('m1', 'invite')).data.invite).toBe('sent');
    expect(s.k.invites.length).toBe(2);
    expect(s.k.revoked).toEqual(['inv_1']);   // one working link per mentor
  });

  // What staging showed on 15 December: Clerk sent the email, its answer did not reach us, and Admin said "Not invited" while the link worked.
  test('Clerk sends the email but its answer is lost: the row and the message say sent, and the next resend closes that link', async () => {
    const s = await site(); s.k.loseAnswers({ listed: true });
    const r = await s.register(), id = r.data.id;
    expect(r.data).toMatchObject({ invite: 'sent', msg: 'Registered Bina Shah. They log in with ' + EM + '. Invitation email sent.' });
    expect((await s.store.get('mentor', id)).invite.id).toBe('inv_1');
    expect(await s.state(id)).toMatchObject({ state: 'invited' });
    s.k.loseAnswers(null); await s.age(id, 5 * 60000);
    expect((await s.act(id, 'invite')).data.invite).toBe('sent');
    expect(s.k.revoked).toEqual(['inv_1']);
    expect(s.k.open.map(i => i.id)).toEqual(['inv_2']);
  });

  test('the answer is lost and Clerk lists nothing yet: the message says it may still arrive, and the next send closes that link first', async () => {
    const s = await site(); s.k.loseAnswers({ listed: false });
    const r = await s.register(), id = r.data.id;
    expect(r.data).toMatchObject({ invite: 'failed', msg: 'Mentor registered. The sign-in service did not confirm the invitation email, so it may still arrive. Sending it again closes that link.' });
    expect(await s.state(id)).toMatchObject({ state: 'none' });
    s.k.open.unshift({ id: 'inv_1', email_address: EM, status: 'pending' }); s.k.loseAnswers(null);   // Clerk lists it a moment later
    expect((await s.act(id, 'invite')).data.invite).toBe('sent');
    expect(s.k.open.map(i => i.id)).toEqual(['inv_2']);
    expect(await s.state(id)).toMatchObject({ state: 'invited' });
  });

  test('never two open links: the earlier one closes before a new one is sent, and if it cannot close, nothing is sent', async () => {
    const s = await site(); const id = (await s.register()).data.id;
    await s.age(id, 5 * 60000);
    const seen = [], real = s.k.revoked.push; s.k.revoked.push = function (...a) { seen.push(s.k.invites.length); return real.apply(this, a); };
    await s.act(id, 'invite');
    expect(seen, 'invitations sent when the old link closed').toEqual([1]);
    await s.age(id, 5 * 60000); s.k.refuseInvites({ status: 500 }); await s.act(id, 'invite'); s.k.refuseInvites(null);
    expect(s.k.invites.length).toBe(2); expect(s.k.open.map(i => i.id)).toEqual(['inv_2']);
    // an invitation this site has no ID for, as after a lost answer, closes on Revoke too
    s.k.open.unshift({ id: 'inv_x', email_address: EM, status: 'pending' });
    expect((await s.act(id, 'uninvite')).status).toBe(200);
    expect(s.k.open).toEqual([]);
  });

  test('the earlier link is closed but the new invitation is refused: the row says not invited, as Clerk has it', async () => {
    const s = await site(); const id = (await s.register()).data.id;
    await s.age(id, 5 * 60000);
    const real = s.k.revoked.push; s.k.revoked.push = function (...a) { s.k.refuseInvites({ status: 429 }); return real.apply(this, a); };
    expect((await s.act(id, 'invite')).data).toMatchObject({ invite: 'failed', msg: 'The invitation email could not be sent: too many invitations were sent this hour, try again later. You can resend it.' });
    expect(s.k.open).toEqual([]);
    expect(await s.state(id)).toMatchObject({ state: 'none' });
  });

  test('sign-in is not set up: the mentor is saved, the reason is shown and Clerk is never called', async () => {
    const s = await site({ env: { ...ENV, CLERK_SECRET_KEY: '' } }); const id = (await s.register()).data;
    expect(id).toMatchObject({ invite: 'failed', msg: 'Mentor registered. The invitation email could not be sent: sign-in is not set up on this site. You can resend it.' });
    expect(s.k.invites).toEqual([]);
  });

  test('closing the page while Clerk answers does not stop the save', async () => {
    const kept = [], k = await fakeClerk(), store = memoryStore();
    const core = createCore({ store, env: ENV, clerkFetch: k.fetch, waitUntil: p => kept.push(p) });
    const owner = cookieToken(await core.handle('POST', '/api/admin/login', { email: 'owner@example.com', password: 'test-only' }, '1.1.1.1', {}));
    const r = await core.handle('POST', '/api/admin/mentors', NEW, '1.1.1.1', { admin: owner });
    expect(r.data.invite).toBe('sent'); expect(await Promise.all(kept)).toContainEqual({ invite: 'sent' });
  });

  test('a failed resend keeps the earlier invitation', async () => {
    const s = await site(); const id = (await s.register()).data.id;
    await s.age(id, 5 * 60000); s.k.refuseInvites({ status: 500 });
    expect((await s.act(id, 'invite')).data).toMatchObject({ invite: 'failed', msg: 'The invitation email could not be sent: the earlier link could not be closed. You can resend it.' });
    expect((await s.store.get('mentor', id)).invite.id).toBe('inv_1');
    expect(await s.state(id)).toMatchObject({ state: 'invited' });
  });

  test('revoke closes the invitation in Clerk, and does not reset the cooldown', async () => {
    const s = await site(); const id = (await s.register()).data.id;
    expect((await s.act(id, 'uninvite')).data.msg).toBe('Bina Shah: invitation revoked');
    expect(s.k.revoked).toEqual(['inv_1']);
    expect(await s.state(id)).toMatchObject({ state: 'none' });
    expect((await s.act(id, 'invite')).data.invite).toBe('wait');
    expect((await s.act(id, 'uninvite')).status).toBe(400);   // nothing to revoke
    await s.age(id, 5 * 60000); await s.act(id, 'invite'); s.k.setDown(true);
    expect((await s.act(id, 'uninvite')).status).toBe(503);
    expect(await s.state(id)).toMatchObject({ state: 'invited' });   // still open in Clerk, so still shown
  });

  test('Joined once the mentor logs in with the registered email; a changed email starts over; 30 days old shows as expired', async () => {
    const s = await site(); const id = (await s.register()).data.id;
    await s.age(id, 31 * 86400000);
    expect(await s.state(id)).toMatchObject({ state: 'invited', expired: true });
    s.k.addUser('user_b', [[EM, true]], 'Bina Shah');
    const login = await s.call('POST', '/api/mentor/clerk-login', {}, '', 'Bearer ' + await s.k.sign({ sub: 'user_b' }));
    expect(login.status, JSON.stringify(login.data)).toBe(200);
    expect(await s.state(id)).toMatchObject({ state: 'joined' });
    expect((await s.act(id, 'invite')).status).toBe(409);
    expect((await s.register({ id, email: 'bina.new@example.com' })).status).toBe(200);
    expect(await s.state(id)).toMatchObject({ state: 'none' });
    expect(s.k.invites.length, 'editing a mentor sends nothing').toBe(1);
    expect((await s.act(id, 'invite')).data.invite).toBe('sent');   // a new address has no cooldown
    expect(s.k.invites[1].email_address).toBe('bina.new@example.com');
  });

  test('only the owner can register, invite or revoke; a team member\'s data and the public list never show the invitation', async () => {
    const s = await site(); const id = (await s.register()).data.id;
    await s.store.put('staff', 's1', { id: 's1', name: 'Desk', email: 'desk@example.com', active: true, perms: ['bookings', 'transactions', 'research', 'feedback', 'requests', 'payouts', 'alerts'] });
    s.k.addUser('user_d', [['desk@example.com', true]]);
    const desk = cookieToken(await s.call('POST', '/api/team/clerk-login', {}, '', 'Bearer ' + await s.k.sign({ sub: 'user_d' })));
    expect(desk).not.toBe('');
    await s.age(id, 5 * 60000);
    for (const a of ['invite', 'uninvite']) { expect((await s.act(id, a, desk)).status).toBe(403); expect((await s.act(id, a, '')).status).toBe(401); }
    expect((await s.call('POST', '/api/admin/mentors', { ...NEW, phone: '9811100056', email: 'x@example.com' }, desk)).status).toBe(403);
    expect(s.k.invites.length).toBe(1); expect(s.k.revoked).toEqual([]);
    expect(JSON.stringify((await s.call('GET', '/api/admin/data', {}, desk)).data)).not.toContain('inv_1');
    expect(JSON.stringify((await s.call('GET', '/api/mentors')).data)).not.toMatch(/inv_1|invite/);
    expect(JSON.stringify((await s.call('GET', '/api/admin/data', {}, s.owner)).data)).not.toContain('inv_1');
  });

  test('demo mode shows the state and sends nothing', async () => {
    const s = await site({ env: DEMO_ENV, login: { email: 'admin@demo.in', password: 'Demo@2026' } });
    const r = await s.register();
    expect(r.data).toMatchObject({ invite: 'demo', msg: 'Registered Bina Shah. They log in with ' + EM + '. Demo site: no invitation email is sent.' });
    expect(await s.state(r.data.id)).toMatchObject({ state: 'invited' });
    expect((await s.act(r.data.id, 'uninvite')).status).toBe(200);
    expect(s.k.invites.length + s.k.revoked.length).toBe(0);
  });
});

// ---- the invitation link ----
const link = (email, status = 'sign_up') => `/?__clerk_ticket=tkt_${email}&__clerk_status=${status}#/mentor`;
const MEERA = 'meera.kulkarni@example.com';
const fake = page => page.evaluate(() => window.__fakeClerk);
const noSideScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const portal = page => expect(page.locator('main')).toContainText('Mentor portal: Adv. Meera Kulkarni', { timeout: 10000 });
const ready = async page => { const e = page.locator('.cl-modalBackdrop [data-fake="email"]'); await expect(e).toHaveValue(MEERA); await expect(e).toHaveJSProperty('readOnly', true); };   // Clerk accepted the ticket
const sends = page => page.evaluate(() => Number(sessionStorage.getItem('fake_tickets') || 0));   // times a ticket went to Clerk, across reloads
const noTicket = page => expect.poll(() => page.url()).not.toMatch(/__clerk_|tkt_/);
const USED = 'This invitation link has already been used or has expired. Log in with your email or Google below.';
const tidy = async page => { await expect.poll(() => page.url()).not.toMatch(/__clerk_|tkt_|signedin/); expect(new URL(page.url()).hash).toBe('#/mentor'); await expect(page.locator('.cl-modalBackdrop')).toHaveCount(0); };

for (const [name, url] of [['query', link(MEERA)], ['fragment', `/#/mentor?__clerk_ticket=tkt_${MEERA}&__clerk_status=sign_up`]]) {
  test(`invitation link, ticket in the ${name}: sign-up opens by itself with the email locked, then the mentor portal`, async ({ page, context }) => {
    await resetData();
    await browserClerk(context, { live: true });
    await page.goto(url);
    await ready(page);
    const o = (await fake(page)).opened;
    expect(o.map(x => x.kind)).toEqual(['sign-up']);
    expect(o[0].props.forceRedirectUrl).toMatch(/\/\?signedin=\d+#\/mentor$/);   // the ticket never travels on
    await page.click('[data-fake="done"]');
    await portal(page); await tidy(page);
  });
}

test('invitation link when the email already has a Clerk account: the portal opens with no window and no typing, and a reload sends nothing again', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true, known: [MEERA] });
  await page.goto(link(MEERA, 'sign_in'));
  await portal(page); await tidy(page);
  expect((await fake(page)).opened).toEqual([]);
  await page.reload(); await portal(page);
  expect(await sends(page)).toBe(1);
});

test('existing account, the page reloads before Clerk answers: the ticket is not sent again and the portal opens', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true, ticketMs: 1500 });
  await page.goto(link(MEERA, 'sign_in'));
  await expect.poll(() => sends(page)).toBe(1); await noTicket(page);
  // Clerk signed this browser in; the page never heard
  await page.evaluate(e => { localStorage.setItem('fake_clerk_email', e); document.cookie = '__client_uat=1765000000; path=/'; }, MEERA);
  await page.reload();
  await portal(page); await tidy(page);
  expect(await sends(page)).toBe(1);
});

test('existing account and Clerk wants one more step: the normal sign-in opens with the email filled in', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true, known: [MEERA], ticket: 'needs_first_factor' });
  await page.goto(link(MEERA, 'sign_in'));
  await expect(page.locator('.cl-modalBackdrop [data-fake="email"]')).toHaveValue(MEERA);
  await noTicket(page);
  const o = (await fake(page)).opened;
  expect(o.map(x => x.kind)).toEqual(['sign-in']); expect(o[0].props.withSignUp).toBe(true);
  expect(await page.locator('.cl-modalBackdrop').getAttribute('data-ticket')).toBeNull();
  await page.click('[data-fake="done"]');
  await portal(page); await tidy(page);
  expect(await sends(page)).toBe(1);
});

for (const [name, url, opts] of [
  ['a revoked sign-up link', link(MEERA), { ticket: 'revoked' }],
  ['a revoked sign-up link, ticket after the #', `/#/mentor?__clerk_ticket=tkt_${MEERA}&__clerk_status=sign_up`, { ticket: 'revoked' }],
  ['a used sign-in link', link(MEERA, 'sign_in'), { used: true }],
]) {
  test(name + ': no Clerk window, the reason on the login screen, and the normal login works', async ({ page, context }) => {
    await resetData();
    await browserClerk(context, { live: true, ...opts });
    if (opts.used) await context.addInitScript(k => localStorage.setItem(k, '1'), 'fake_used_tkt_' + MEERA);
    await page.goto(url);
    await expect(page.locator('main [role="alert"]')).toHaveText(USED);
    await tidy(page);
    await expect(page.locator('[data-t="invited"]')).toHaveCount(0);
    const btn = page.locator('[data-t="m-login"]'); await expect(btn).toHaveText('Log in with email or Google'); await expect(btn).toBeEnabled();
    await page.waitForTimeout(1300);   // the closed window is noticed a second later: the message must outlast that
    await expect(page.locator('main [role="alert"]')).toHaveText(USED);
    expect(await sends(page)).toBe(1);
    await page.reload(); await expect(btn).toBeVisible(); await page.waitForTimeout(500);
    expect(await sends(page), 'a reload sends nothing').toBe(1); await expect(page.locator('.cl-modalBackdrop')).toHaveCount(0);
    await btn.click(); await page.fill('[data-fake="email"]', MEERA); await page.click('[data-fake="done"]');
    await portal(page);
  });
}

test('Clerk does not answer about the ticket: the page says to open the link again, and never calls it used', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true, ticket: 'down' });
  await page.goto(link(MEERA, 'sign_in'));
  await expect(page.locator('main [role="alert"]')).toHaveText('Sign-in is not available right now. Please open the link in your email again in a few minutes.');
  await tidy(page);
});

test('new account: the page names the invited email while Clerk\'s window is open, above it and on screen; a reload does not reuse the ticket', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true });
  await page.goto(link(MEERA)); await ready(page);
  const line = page.locator('[data-t="invited"]');
  await expect(line).toHaveText('You were invited as ' + MEERA + '. Choose a password to finish.');
  const box = await line.boundingBox(), w = page.viewportSize().width;
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(w);
  expect(await noSideScroll(page)).toBe(true);
  await noTicket(page);
  await page.reload();
  await expect(page.locator('main [role="alert"]')).toHaveText('Sign-up did not finish. Open the invitation link in your email again, or log in below.');
  await expect(page.locator('.cl-modalBackdrop')).toHaveCount(0); await expect(line).toHaveCount(0);
  expect(await sends(page)).toBe(1);
});

test('invitation link finished with Google', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true });
  await page.goto(link(MEERA)); await ready(page);
  await page.click('[data-fake="google"]');
  await portal(page); await tidy(page);
});

test('invitation link, Clerk\'s redirect loads no page: the portal still opens', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true, noLoad: true });
  await page.goto(link(MEERA)); await ready(page);
  await page.click('[data-fake="done"]');
  await portal(page); await tidy(page);
});

test('closing the invitation window forgets the ticket; the normal login still works', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true });
  await page.goto(link(MEERA)); await ready(page);
  await page.click('[data-fake="cancel"]');
  await tidy(page); await expect(page.locator('[data-t="invited"]')).toHaveCount(0);
  await page.click('[data-t="m-login"]');
  await expect(page.locator('.cl-modalBackdrop')).toBeVisible();
  expect((await fake(page)).opened.map(x => x.kind)).toEqual(['sign-up', 'sign-in']);
  expect(await page.locator('.cl-modalBackdrop').getAttribute('data-ticket')).toBeNull();
  await page.fill('[data-fake="email"]', MEERA); await page.click('[data-fake="done"]');
  await portal(page);
});

test('invitation link in a browser signed in as someone else: named, and Use a different account opens the invitation', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true });
  await page.goto('/'); await page.evaluate(() => { localStorage.setItem('fake_clerk_email', 'other@gmail.com'); localStorage.setItem('lg_auth', '1'); document.cookie = '__client_uat=1765000000; path=/'; });
  await page.goto('/#/terms'); await page.goto(link(MEERA));
  await expect(page.locator('[data-t="req-form"]')).toContainText('You signed in as other@gmail.com.');
  await page.click('[data-t="m-switch"]');
  await expect(page.locator('.cl-modalBackdrop [data-fake="email"]')).toHaveValue(MEERA);
  await page.click('[data-fake="done"]');
  await portal(page); await tidy(page);
});

test('invitation link in a browser signed in to Clerk as the invited email: straight to the portal, the ticket unused', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true });
  await page.goto('/'); await page.evaluate(e => { localStorage.setItem('fake_clerk_email', e); document.cookie = '__client_uat=1765000000; path=/'; }, MEERA);
  await page.goto('/#/terms'); await page.goto(link(MEERA, 'sign_in'));
  await portal(page); await tidy(page);
  expect(await sends(page)).toBe(0); expect((await fake(page)).opened).toEqual([]);
});

test('Use a different account, existing Clerk account: signs in with the invitation', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true });
  await page.goto('/'); await page.evaluate(() => { localStorage.setItem('fake_clerk_email', 'other@gmail.com'); document.cookie = '__client_uat=1765000000; path=/'; });
  await page.goto('/#/terms'); await page.goto(link(MEERA, 'sign_in'));
  await expect(page.locator('[data-t="req-form"]')).toContainText('You signed in as other@gmail.com.');
  expect(await sends(page)).toBe(0);
  await page.click('[data-t="m-switch"]');
  await portal(page); await tidy(page);
});

test('invitation link opened again by a mentor who is logged in: straight to the portal, no window', async ({ page, context }) => {
  await resetData();
  await browserClerk(context, { live: true });
  await signIn(context, { mentor: await mentorToken(MEERA) });
  await page.goto(link(MEERA, 'complete'));
  await portal(page); await tidy(page);
});

// ---- Admin -> Mentors ----

test('Admin Mentors shows Not invited, Invited and Joined with the right buttons, and fits the screen', async ({ page, context }) => {
  const owner = await resetData();
  await mentorToken(MEERA);   // logs in once
  await signIn(context, { admin: owner });
  await page.goto('/#/admin'); await page.click('[data-tab="mentors"]');
  const id = async email => (await api('GET', '/api/admin/data', null, owner)).data.mentorsFull.find(m => m.email === email).id;
  const joined = page.locator(`[data-mentor="${await id(MEERA)}"]`);
  await expect(joined.locator('[data-t="inv-state"]')).toHaveText('Joined');
  await expect(joined.locator('[data-t="inv-send"]')).toHaveCount(0);
  const card = page.locator('[data-mentor]', { has: page.locator('[data-t="inv-send"]') }).first(), mid = await card.getAttribute('data-mentor');
  const c = page.locator(`[data-mentor="${mid}"]`);
  await expect(c.locator('[data-t="inv-state"]')).toHaveText('Not invited');
  await expect(c.locator('[data-t="inv-send"]')).toHaveText('Send invitation');
  await expect(c.locator('[data-t="inv-revoke"]')).toHaveCount(0);
  await c.locator('[data-t="inv-send"]').click();
  await expect(c.locator('[data-t="inv-state"]')).toContainText('Invited');
  await expect(c.locator('[data-t="inv-send"]')).toHaveText('Resend invitation');
  expect(await noSideScroll(page)).toBe(true);
  for (const b of await c.locator('.a-actions button').all()) { const box = await b.boundingBox(); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width); expect(box.height).toBeGreaterThanOrEqual(32); }
  await c.locator('[data-t="inv-revoke"]').click();
  await expect(c.locator('[data-t="inv-state"]')).toHaveText('Not invited');
});

test('a failed invitation after registering stays on screen long enough to read', async ({ page, context }) => {
  await signIn(context, { admin: await resetData() });
  const msg = 'Mentor registered. The invitation email could not be sent: the sign-in service did not answer. You can resend it.';
  await page.route('**/api/admin/mentors', r => r.fulfill({ json: { done: true, id: 'm99', invite: 'failed', msg } }));
  await page.goto('/#/admin'); await page.click('[data-tab="mentors"]'); await page.click('[data-t="add-mentor"]'); await page.click('[data-t="mf-save"]');
  await expect(page.locator('.toast')).toHaveText(msg);
  await page.waitForTimeout(6000);
  await expect(page.locator('.toast')).toHaveText(msg);
});
