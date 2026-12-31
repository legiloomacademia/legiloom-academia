// Task 42: the email a new team member gets, the student's email and reply reminders after a reassignment, and admin filter rows that wrap on a phone.
import { test, expect } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { d1Store } from '../functions/lib/store.mjs';
import { HOURS } from '../public/config.mjs';
import { slotMs, slotLabel } from '../public/time.mjs';
import { sqliteD1 } from './sqlite-d1.mjs';
import { DEMO_ENV, SEEDED, MAIL_ENV, ADMIN, sessKey, student, studentAuth, testClerk, withMailApi, api, resetData, adminToken, signIn } from './helpers.mjs';

const HOUR = 3600000, SITE = 'https://staging.example';
const avail = [0, 1, 2, 3, 4, 5, 6].flatMap(d => HOURS.map(h => d + '-' + h));
const real = Date.now;
let ahead = 0;

async function site(env = {}) {
  const db = sqliteD1({}), store = d1Store(db);
  const core = createCore({ store, env: { ...DEMO_ENV, SITE_URL: SITE, SESSION_PEPPER: 'test-only', ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'test-only', ...env }, clerk: testClerk('demo') });
  await store.put(...SEEDED);
  const m = { cat: 'litigation', active: true, fees: { p10: 199, p20: 349 }, avail };
  await store.put('mentor', 'm1', { ...m, id: 'm1', name: 'Asha Rao', email: 'asha@example.com', phone: '9811100001' });
  await store.put('mentor', 'm2', { ...m, id: 'm2', name: 'Bina Shah', email: 'bina@example.com', phone: '9811100002' });
  await store.put('sess', sessKey('own'), { role: 'owner', sub: 'x', exp: real() + 400 * 24 * HOUR });
  for (const id of ['m1', 'm2']) await store.put('sess', sessKey(id), { role: 'mentor', sub: id, exp: real() + 400 * 24 * HOUR });
  const call = (method, path, body, tok = 'own') => core.handle(method, path, body || {}, '1.1.1.1', { admin: tok, mentor: tok }, undefined, studentAuth(method, path));
  const mails = async kind => (await store.all('mail')).filter(x => !kind || x.kind === kind);
  return { store, call, mails };
}
const member = { name: 'Kavya Iyer', phone: '9811144477', email: 'Kavya@Example.com', title: 'Desk', perms: ['bookings', 'research'] };
const add = (s, x) => s.call('POST', '/api/admin/team', { ...member, ...x });
const text = (access) => `Hi Kavya,

You have been added to Legiloom Academia as a team member.

${access}

Log in here and choose the Team member tab:
${SITE}/#/admin

Email address to log in with: kavya@example.com

Legiloom Academia
`;

test.describe('server', () => {
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project');
  test.beforeEach(() => { ahead = 0; Date.now = () => real() + ahead; });
  test.afterEach(() => { Date.now = real; });

  test('adding a team member sends one email with the sections, the link and the address', async () => {
    const s = await site(), r = await add(s);
    expect(r.data.msg).toBe('Added Kavya Iyer. They log in from Admin → Team member with kavya@example.com. Demo site: no invitation email is sent.');
    const [m, ...more] = await s.mails();
    expect(more).toEqual([]);
    expect(m).toMatchObject({ kind: 'team_added', to: 'kavya@example.com', toName: 'Kavya Iyer', role: 'team', status: 'sent', subject: 'You have been added to Legiloom Academia' });
    expect(m.body.startsWith(text('You can access:\n- Bookings & sessions\n- Research desk (publications)'))).toBe(true);
    expect((await s.call('GET', '/api/admin/data')).data.mail[0].label).toBe('Team member added');
  });

  test('only the owner sees the team member email in the mail list', async () => {
    const s = await site(); await add(s);
    await s.store.put('mentor', 'm1', { ...(await s.store.get('mentor', 'm1')), perms: ['bookings'] });
    await s.store.put('staff', 's9', { id: 's9', name: 'Desk', email: 'desk@example.com', active: true, perms: ['bookings'] });
    await s.store.put('sess', sessKey('desk'), { role: 'staff', sub: 's9', exp: real() + 400 * 24 * HOUR });
    await s.call('POST', '/api/bookings', student({ mentorId: 'm2', slot: (await s.call('GET', '/api/slots', { mentor: 'm2' })).data.days.flatMap(d => d.slots).find(x => x.state === 'open').key }), '');
    const list = async tok => (await s.call('GET', '/api/admin/data', {}, tok)).data.mail;
    expect((await list('own')).filter(m => m.kind === 'team_added')).toHaveLength(1);
    for (const tok of ['desk', 'm1']) {
      const mail = await list(tok);
      expect.soft(mail.map(m => m.kind), tok).toContain('mentor_request');   // their bookings mail is still there
      expect.soft(mail.filter(m => m.kind === 'team_added' || m.to === 'kavya@example.com'), tok).toEqual([]);
    }
  });

  test('with no sections the email says the admin will give access', async () => {
    const s = await site(); await add(s, { perms: [] });
    expect((await s.mails())[0].body.startsWith(text('The admin will give you access to the sections you work on.'))).toBe(true);
  });

  test('only a changed email address sends it again', async () => {
    const s = await site(), id = (await add(s)).data.id;
    const edit = x => add(s, { id, ...x }), act = action => s.call('POST', `/api/admin/team/${id}/action`, { action, perms: ['alerts'] });
    for (const x of [{}, { name: 'Kavya R Iyer' }, { phone: '9811144478' }, { title: 'Ops' }, { perms: [] }, { email: 'KAVYA@example.com' }]) expect((await edit(x)).data.msg).not.toMatch(/invitation/i);
    for (const a of ['perms', 'revoke', 'restore']) expect((await act(a)).status).toBe(200);
    expect(await s.mails()).toHaveLength(1);
    const r = await edit({ email: 'kavya.new@example.com' });
    expect(r.data.msg).toBe('Saved Kavya Iyer. They log in from Admin → Team member with kavya.new@example.com. Demo site: no invitation email is sent.');
    expect((await s.mails()).map(m => m.to).sort()).toEqual(['kavya.new@example.com', 'kavya@example.com']);
    await act('revoke'); await edit({ email: 'kavya.third@example.com' });   // revoked: they cannot log in, so nothing to tell them
    await act('remove');
    expect(await s.mails()).toHaveLength(2);
  });

  test('on a live site the message says the email was sent', async () => {
    await withMailApi(async calls => {
      const s = await site({ ...MAIL_ENV, DEMO_MODE: 'false' }), r = await add(s);
      expect(r.data.msg).toBe('Added Kavya Iyer. They log in from Admin → Team member with kavya@example.com. Invitation email sent.');
      expect(calls.map(c => c.body.to[0].email)).toEqual(['kavya@example.com']);
    });
  });

  const FAILED = 'Added Kavya Iyer. They log in from Admin → Team member with kavya@example.com. The invitation email could not be sent, so please send them the login link yourself: ' + SITE + '/#/admin';
  test('a mail failure still saves the member and says so', async () => {
    await withMailApi(async () => {
      const s = await site({ ...MAIL_ENV, DEMO_MODE: 'false' }), r = await add(s);
      expect([r.status, r.data.msg]).toEqual([200, FAILED]);
      expect(await s.store.get('staff', r.data.id)).toMatchObject({ email: 'kavya@example.com' });
      expect((await s.mails())[0].status).toBe('failed');
    }, () => new Response('no', { status: 500 }));
  });

  test('an error while preparing the email still saves the member', async () => {
    const s = await site(), put = s.store.put;
    s.store.put = async (t, ...a) => { if (t === 'mail') throw new Error('database'); return put(t, ...a); };
    const r = await add(s);
    expect([r.status, r.data.msg]).toEqual([200, 'Added Kavya Iyer. They log in from Admin → Team member with kavya@example.com. Demo site: no invitation email is sent.']);
    expect(await s.store.get('staff', r.data.id)).toBeTruthy();
  });

  // At 6 hours the old mentor has had one reminder and has one to come; at 30 hours both have gone.
  for (const [age, had] of [[6, 1], [30, 2]]) test(`reassigning a ${age}-hour-old booking times the new mentor's reminders from the reassignment`, async () => {
    const s = await site();
    // The reminder cron, with real email and a stubbed provider. Not a visit: visits sweep on a timer that other specs in this process move.
    const cron = createCore({ store: s.store, env: { ...MAIL_ENV, SITE_URL: SITE, CRON_SECRET: 'cron-test-only' }, clerk: testClerk() });
    const visit = () => withMailApi(async () => expect((await cron.handle('POST', '/api/cron/mail', {}, '1.1.1.1', {}, 'cron-test-only')).data.ran).toBe(true));
    const open = (await s.call('GET', '/api/slots', { mentor: 'm1' })).data.days.flatMap(d => d.slots).filter(x => x.state === 'open' && slotMs(x.key) > Date.now() + 96 * HOUR);
    const id = (await s.call('POST', '/api/bookings', student({ mentorId: 'm1', slot: open[0].key }), '')).data.booking.id;
    const made = (await s.store.get('booking', id)).createdAt;
    const pending = async (status, to) => (await s.mails('mentor_pending')).filter(m => m.status === status && m.to === to + '@example.com');
    expect((await pending('scheduled', 'asha')).map(m => m.at - made).sort((a, b) => a - b)).toEqual([4 * HOUR, 9 * HOUR]);   // a new booking: unchanged

    ahead = age * HOUR; await visit();
    const at = Date.now();
    expect((await s.call('POST', `/api/admin/bookings/${id}/action`, { action: 'reassign', mentorId: 'm2' })).status).toBe(200);
    expect(await pending('sent', 'bina')).toEqual([]);
    expect((await pending('scheduled', 'bina')).map(m => Math.round((m.at - at) / HOUR)).sort((a, b) => a - b)).toEqual([4, 9]);
    expect(await pending('cancelled', 'asha')).toHaveLength(2 - had);
    expect((await s.mails('mentor_request')).map(m => m.to).sort()).toEqual(['asha@example.com', 'bina@example.com']);

    ahead += 10 * HOUR; await visit();
    expect(await pending('sent', 'bina')).toHaveLength(2);
    expect(await pending('sent', 'asha')).toHaveLength(had);
  });
  const ZOOM = 'https://zoom.us/j/123456789';
  // A paid booking with Asha, and what each later step emails.
  async function booked() {
    const s = await site();
    const open = (await s.call('GET', '/api/slots', { mentor: 'm1' })).data.days.flatMap(d => d.slots).filter(x => x.state === 'open' && slotMs(x.key) > Date.now() + 96 * HOUR).map(x => x.key);
    const made = (await s.call('POST', '/api/bookings', student({ mentorId: 'm1', slot: open[0] }), '')).data;
    const id = made.booking.id, mentor = (who, p, b) => s.call('POST', `/api/mentor/bookings/${id}/${p}`, b, who);
    const act = async body => expect((await s.call('POST', `/api/admin/bookings/${id}/action`, body)).status).toBe(200);
    const sentBy = async step => { const had = new Set((await s.mails()).map(m => m.id)); await step(); return (await s.mails()).filter(m => !had.has(m.id) && m.status === 'sent'); };
    const confirm = async () => { await mentor('m1', 'action', { action: 'accept' }); expect((await mentor('m1', 'link', { url: ZOOM })).status).toBe(200); };
    const look = async () => (await s.call('POST', '/api/bookings/lookup', { id, token: made.accessToken }, '')).data.booking;
    const reassign = (to = 'm2') => sentBy(() => act({ action: 'reassign', mentorId: to }));
    return { s, id, open, mentor, act, sentBy, confirm, look, reassign };
  }
  const kinds = mails => mails.map(m => m.kind).sort();
  const toStudent = mails => mails.find(m => m.to === 'test.student@gmail.com');
  const changed = (id, slot, warn) => `Hi Test,

The mentor for booking ${id} has changed to Bina Shah.

Requested time: ${slotLabel(slot)} IST

${warn ? 'Please do not join with the earlier link.\n\n' : ''}We will email you a confirmation, with the meeting link, once Bina Shah accepts and adds it. There is no extra cost.

To open your booking page, use the link from the first email`;

  test('reassigning a request not yet accepted tells the student the mentor changed, not that payment was received', async () => {
    const b = await booked(), sent = await b.reassign(), m = toStudent(sent);
    expect(kinds(sent)).toEqual(['mentor_request', 'student_reassigned']);
    expect(m.subject).toBe(`Your mentor has changed for booking ${b.id}`);
    expect(m.body.startsWith(changed(b.id, b.open[0], false))).toBe(true);
    expect((await b.s.call('GET', '/api/admin/data')).data.mail.find(x => x.id === m.id).label).toBe('Mentor changed');
  });

  test('a confirmed student is told not to use the earlier link, and that link is gone', async () => {
    const b = await booked(); await b.confirm();
    const m = toStudent(await b.reassign());
    expect(m.body.startsWith(changed(b.id, b.open[0], true))).toBe(true);
    expect(m.body).not.toMatch(/zoom/i);
    expect((await b.look()).link).toBe('');
    expect((await b.s.store.get('booking', b.id)).link).toBeUndefined();
    const accepted = await b.sentBy(() => b.mentor('m2', 'action', { action: 'accept' }));
    expect(accepted.map(x => x.body).join()).not.toContain(ZOOM);
  });

  test('the warning stays when the time was changed first, or the booking is reassigned again', async () => {
    const b = await booked(); await b.confirm();
    await b.act({ action: 'time', slot: b.open[5] });
    expect(toStudent(await b.reassign()).body).toContain('do not join with the earlier link');
    expect(toStudent(await b.reassign('m1')).body).toContain('do not join with the earlier link');
  });

  test('Resend confirmations on a reassigned booking sends the mentor-changed email and the new request', async () => {
    const b = await booked(); await b.reassign();
    const sent = await b.sentBy(() => b.act({ action: 'resend' }));
    expect(kinds(sent)).toEqual(['mentor_request', 'student_reassigned']);
    expect(toStudent(sent).body.startsWith(changed(b.id, b.open[0], false))).toBe(true);
    await b.mentor('m2', 'action', { action: 'accept' });
    await b.mentor('m2', 'action', { action: 'undo' });
    expect(kinds(await b.sentBy(() => b.act({ action: 'resend' })))).toEqual(['mentor_request', 'student_reassigned']);
  });

  test('a new booking, a resend of it and a manually verified payment still send Payment received', async () => {
    const b = await booked();
    expect(kinds(await b.s.mails()).filter(k => k !== 'mentor_pending')).toEqual(['mentor_request', 'student_paid']);
    expect(kinds(await b.sentBy(() => b.act({ action: 'resend' })))).toEqual(['mentor_request', 'student_paid']);
    await b.s.store.put('booking', b.id, { ...(await b.s.store.get('booking', b.id)), pay: 'failed', payment_status: 'failed', status: 'none' });
    expect(kinds(await b.sentBy(() => b.act({ action: 'verify', proof: 'bank statement' })))).toEqual(['mentor_request', 'student_paid']);
  });
});

test.describe('page', () => {
  test.beforeEach(async ({ page }) => { await resetData(); await page.route(/fonts\.(googleapis|gstatic)/, r => r.abort()); });
  const open = async (page, context) => { await signIn(context, { admin: await adminToken() }); await page.goto('/#/admin'); await page.waitForSelector('[data-tab]'); };

  test('a double click on Save adds one member and sends one email', async ({ page, context, isMobile }) => {
    test.skip(isMobile, 'Runs once, in the desktop project');
    const errors = []; let posts = 0;
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/api/admin/team')) posts++; });
    await open(page, context);
    await page.click('[data-tab="team"]'); await page.click('[data-t="add-team"]');
    for (const [f, v] of [['name', 'Double Click'], ['email', 'double.click@example.com'], ['phone', '9811155566']]) await page.fill(`[data-t="tf-${f}"]`, v);
    await page.dblclick('[data-t="tf-save"]');
    await expect(page.locator('.toast')).toContainText('Demo site: no invitation email is sent.');
    const data = (await api('GET', '/api/admin/data', null, await adminToken())).data;
    expect(data.mail.filter(m => m.to === 'double.click@example.com')).toHaveLength(1);
    expect(posts).toBe(1); expect(errors).toEqual([]);
  });

  for (const width of [390, 360]) test(`phone: every admin filter is on screen at ${width}px`, async ({ page, context, isMobile }) => {
    test.skip(!isMobile, 'Phone layout only');
    await page.setViewportSize({ width, height: 844 });
    await open(page, context);
    for (const [tab, rows] of [['bookings', 1], ['tx', 1], ['research', 1], ['payouts', 1], ['mail', 1]]) {
      await page.click(`[data-tab="${tab}"]`);
      const row = page.locator('.a-filters:visible');
      await expect(row).toHaveCount(rows);
      const off = await row.locator('button, input').evaluateAll((els, w) => els.map(e => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > w || r.width === 0 ? (e.innerText || e.placeholder) : ''; }).filter(Boolean), width);
      expect.soft(off, tab).toEqual([]);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${width}-${tab}.png` });
    }
  });
});
