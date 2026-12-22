// Task 36: the admin changes a booking's time, the student says no offered time works, and reminders to pick a time.
import { test, expect } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { d1Store } from '../functions/lib/store.mjs';
import { HOURS } from '../public/config.mjs';
import { slotMs, slotLabel, dateKey, istParts } from '../public/time.mjs';
import { sqliteD1 } from './sqlite-d1.mjs';
import { DEMO_ENV, SEEDED, sessKey, student, studentAuth, testClerk, STUDENT, api, resetData, firstOpenSlot, signIn, toastHas, watchErrors, trackLink, mentorToken } from './helpers.mjs';

const HOUR = 3600000;
const avail = [0, 1, 2, 3, 4, 5, 6].flatMap(d => HOURS.filter(h => h !== 12).map(h => d + '-' + h));   // noon is outside the mentor's hours
const ZOOM = 'https://zoom.us/j/123456789';
// Each test starts at 8 AM in India, 10 days after the one before: always the same time of day, and the mail timer all sites share never sees the clock go back. tick() moves it on.
const real = Date.now, DAY = 24 * HOUR; let t0 = 0, first = Math.ceil(real() / DAY) * DAY + 2.5 * HOUR;
const tick = ms => { t0 += ms; };

async function site({ lag = false, env = {} } = {}) {
  const db = sqliteD1({ lag }), store = d1Store(db);
  const core = createCore({ store, env: { ...DEMO_ENV, SESSION_PEPPER: 'test-only', ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'test-only', CRON_SECRET: 'cron-test-only', ...env }, clerk: testClerk('demo') });
  await store.put(...SEEDED);
  const m = { cat: 'litigation', active: true, fees: { p10: 199, p20: 349 }, avail };
  await store.put('mentor', 'm1', { ...m, id: 'm1', name: 'Asha Rao', email: 'asha@example.com', phone: '9811100001' });
  await store.put('mentor', 'm2', { ...m, id: 'm2', name: 'Bina Shah', email: 'bina@example.com', phone: '9811100002' });
  for (const [id, perms] of [['s1', ['payouts', 'transactions']], ['s2', ['bookings']]]) await store.put('staff', id, { id, name: 'Staff ' + id, email: id + '@example.com', active: true, perms });
  for (const [tok, role, sub] of [['own', 'owner', 'x'], ['pay', 'staff', 's1'], ['desk', 'staff', 's2'], ['m1', 'mentor', 'm1'], ['m2', 'mentor', 'm2']]) await store.put('sess', sessKey(tok), { role, sub, exp: Date.now() + 400 * 24 * HOUR });
  const call = (method, path, body, tok = '') => core.handle(method, path, body || {}, '1.1.1.1', { admin: tok, mentor: tok }, undefined, studentAuth(method, path, STUDENT));
  const open = (await call('GET', '/api/slots', { mentor: 'm1' })).data.days.flatMap(d => d.slots).filter(s => s.state === 'open' && slotMs(s.key) > Date.now() + 48 * HOUR).map(s => s.key);
  let seq = 0;
  const s = {
    store, call, open,
    act: (id, body, tok = 'desk') => call('POST', `/api/admin/bookings/${id}/action`, body, tok),
    move: (id, slot, tok) => s.act(id, { action: 'time', slot }, tok),
    grid: async (id, tok = 'desk') => (await call('GET', `/api/admin/bookings/${id}/slots`, {}, tok)).data.days.flatMap(d => d.slots),
    get: id => store.get('booking', id),
    rows: id => db.rows(`SELECT slot, state FROM slots WHERE booking_id = '${id}' ORDER BY slot`).map(r => r.slot + ' ' + r.state),
    mails: async (id, status = 'sent') => (await store.all('mail')).filter(m => m.bookingId === id && m.status === status),
    kinds: async (id, status) => (await s.mails(id, status)).map(m => m.kind).sort(),
    log: async () => (await store.all('audit')).map(l => l.who + ' ' + l.text),
    // A paid booking at `slot`, taken to `status` the way the site does it.
    async book(status = 'await', slot = open[0], x = {}) {
      const r = await call('POST', '/api/bookings', student({ mentorId: 'm1', slot, phone: '98111' + (20000 + seq++), ...x }));
      expect(r.status).toBe(200); const id = r.data.booking.id, m = (p, b) => call('POST', `/api/mentor/bookings/${id}/${p}`, b, 'm1');
      if (status === 'confirmed') await m('action', { action: 'accept' });
      if (status === 'repick') expect((await m('action', { action: 'decline', alts: open.slice(10, 13) })).status).toBe(200);
      const token = r.data.accessToken;
      return { id, token, slot, mentor: m, send: (p, b) => call('POST', `/api/bookings/${id}/${p}`, { token, ...b }), look: async () => (await call('POST', '/api/bookings/lookup', { id, token })).data.booking };
    },
    // Paid after its time was gone: the mentor has not seen it.
    async late(slot = open[2]) { const b = await s.book('repick', slot); await store.put('booking', b.id, { ...(await s.get(b.id)), payment_status: 'paid_needs_new_time' }); return b; },
    cron: () => { tick(21000); return core.handle('GET', '/api/mentors', {}, '1.1.1.1', {}); },   // any visit sends what is due, at most every 20 seconds
  };
  return s;
}

test.describe('server', () => {
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project');
  test.beforeEach(() => { t0 = first += 10 * DAY; const start = real(); Date.now = () => t0 + real() - start; });
  test.afterEach(() => { Date.now = real; });

  // ---- 1. the admin changes the time ----
  for (const status of ['await', 'confirmed', 'repick']) test(`Change time, booking ${status}: confirmed at the new time, the old and offered times are free, both are told`, async () => {
    const s = await site(), b = await s.book(status), to = s.open[5], had = await s.kinds(b.id), paid = await s.get(b.id);
    const r = await s.move(b.id, to); expect(r.status).toBe(200);
    expect(await s.get(b.id)).toEqual({ ...paid, slot: to, status: 'confirmed', alts: [] });   // payment and everything else untouched
    expect(s.rows(b.id)).toEqual([to + ' booked']);
    expect(await s.log()).toContain(`Staff s2 ${b.id} time changed from ${slotLabel(b.slot)} to ${slotLabel(to)}`);
    const kinds = await s.kinds(b.id); for (const k of had) kinds.splice(kinds.indexOf(k), 1);
    expect(kinds).toEqual(['mentor_confirmed', 'student_time_changed']);
    const mail = (await s.mails(b.id)).find(m => m.kind === 'student_time_changed');
    expect(mail).toMatchObject({ to: STUDENT, subject: expect.stringContaining('Your session time has changed') }); expect(mail.body).toContain(slotLabel(to) + ' IST');
    const due = await s.mails(b.id, 'scheduled'); expect(due.map(m => m.kind).sort()).toEqual(['mentor_today', 'student_reminder']);
    expect(due.every(m => m.cond.slot === to)).toBe(true); expect(due.find(m => m.kind === 'student_reminder').at).toBe(slotMs(to) - HOUR);
  });
  test('the meeting link stays, and the student gets one email with it', async () => {
    const s = await site(), b = await s.book('confirmed'); await b.mentor('link', { url: ZOOM });
    const links = (await s.kinds(b.id)).filter(k => k === 'student_link').length;
    await s.move(b.id, s.open[5]); expect((await s.get(b.id)).link.url).toBe(ZOOM);
    expect((await s.mails(b.id)).find(m => m.kind === 'student_time_changed').body).toContain(ZOOM);
    expect((await s.kinds(b.id)).filter(k => k === 'student_link')).toHaveLength(links);
  });
  test('a second click on the same time, later or at the same moment, changes nothing and sends nothing', async () => {
    const s = await site({ lag: true }), b = await s.book('confirmed'), to = s.open[5];
    expect((await Promise.all([s.move(b.id, to), s.move(b.id, to)])).map(r => r.status)).toEqual([200, 200]);
    const d = await s.get(b.id); expect((await s.move(b.id, to)).status).toBe(200); expect(await s.get(b.id)).toEqual(d);
    expect((await s.kinds(b.id)).filter(k => k === 'student_time_changed')).toHaveLength(1); expect(s.rows(b.id)).toEqual([to + ' booked']);
    expect((await s.log()).filter(l => l.includes('time changed'))).toHaveLength(1);
  });
  test('two admins pick different times at the same moment: one wins and the other time is not left blocked', async () => {
    const s = await site({ lag: true }), b = await s.book('confirmed');
    const rs = await Promise.all([s.move(b.id, s.open[5]), s.move(b.id, s.open[6], 'own')]);
    expect(rs.map(r => r.status).sort()).toEqual([200, 409]); expect(s.rows(b.id)).toEqual([(await s.get(b.id)).slot + ' booked']);
  });
  test('a time booked by someone else is refused, also when it was free a moment ago; nothing changes', async () => {
    const s = await site(), b = await s.book('confirmed'), other = await s.book('await', s.open[5]), before = await s.get(b.id), sent = await s.kinds(b.id);
    const r = await s.move(b.id, other.slot); expect(r.status).toBe(409); expect(r.data.error).toMatch(/taken/);
    expect((await s.grid(b.id)).find(x => x.key === other.slot).state).toBe('taken');
    const claim = s.store.slotClaim; s.store.slotClaim = async () => false;
    const late = await s.move(b.id, s.open[6]); s.store.slotClaim = claim; expect(late.status).toBe(409); expect(late.data.error).toMatch(/just taken/);
    expect(await s.get(b.id)).toEqual(before); expect(s.rows(b.id)).toEqual([b.slot + ' booked']); expect(await s.kinds(b.id)).toEqual(sent);
  });
  test('a refund that lands while the admin changes the time wins, and no time stays blocked', async () => {
    const s = await site(), b = await s.book('confirmed'), claim = s.store.slotClaim;
    s.store.slotClaim = async x => { const ok = await claim(x); s.store.slotClaim = claim; await s.store.put('booking', b.id, { ...(await s.get(b.id)), status: 'cancelled', payment_status: 'refunded' }); await s.store.slotRelease(b.id, x.slot); return ok; };
    expect((await s.move(b.id, s.open[5])).status).toBe(409);
    expect(await s.get(b.id)).toMatchObject({ status: 'cancelled', payment_status: 'refunded' }); expect(s.rows(b.id)).toEqual([]);
  });
  test('the grid: from 1 hour away, the mentor\'s closed hours can be used, and a time under 1 hour away cannot', async () => {
    const s = await site(), b = await s.book('repick'), grid = await s.grid(b.id);
    const at = (h, day = 0) => grid.filter(x => x.key.endsWith('@' + h))[day];   // 8 AM now
    tick(1);   // 9 AM is now less than 1 hour away
    expect((await s.grid(b.id)).find(x => x.key === at('09').key).state).toBe('soon');
    expect([at('10').state, at('12').state, at('12', 1).state]).toEqual(['open', 'closed', 'closed']);
    expect(grid.find(x => x.key === s.open[10]).state, 'a time offered to this student').toBe('open');
    for (const slot of [at('09').key, 'x', '', null, '2020-01-01@10', s.open[0].replace(/@.*/, '@11')]) expect((await s.move(b.id, slot)).status, String(slot)).toBe(400);
    expect((await s.move(b.id, at('12').key)).status).toBe(200); expect((await s.get(b.id)).slot).toBe(at('12').key);
  });
  test('a closed time that another student has already is shown as taken', async () => {
    const s = await site(), b = await s.book(), other = await s.book('await', s.open[5]), noon = (await s.grid(b.id)).find(x => x.state === 'closed').key;
    await s.move(other.id, noon); expect((await s.grid(b.id)).find(x => x.key === noon).state).toBe('taken'); expect((await s.move(b.id, noon)).status).toBe(409);
  });
  test('only people with Bookings access, and only for a paid booking that is still open', async () => {
    const s = await site(), b = await s.book('confirmed');
    expect((await s.move(b.id, s.open[5], 'pay')).status).toBe(403); expect((await s.call('GET', `/api/admin/bookings/${b.id}/slots`, {}, 'pay')).status).toBe(403);
    expect((await s.call('GET', '/api/admin/bookings/BK-404/slots', {}, 'desk')).status).toBe(404);
    const d = await s.get(b.id);
    for (const x of [{ status: 'done' }, { status: 'cancelled', payment_status: 'refunded' }, { status: 'none', pay: 'pending', payment_status: 'pending' }]) { await s.store.put('booking', b.id, { ...d, ...x }); expect((await s.move(b.id, s.open[5])).status, x.status).toBe(400); }
    for (const pay of ['manual', 'free']) { await s.store.put('booking', b.id, { ...d, pay }); expect((await s.move(b.id, s.open[pay === 'free' ? 5 : 6])).status, pay).toBe(200); }
  });
  test('a request still waiting for the mentor cannot be "changed" to the time it already has', async () => {
    const s = await site(), b = await s.book(); expect((await s.move(b.id, b.slot)).status).toBe(400); expect((await s.get(b.id)).status).toBe('await');
  });
  test('paid, needs a new time: the change confirms it and the mentor sees it', async () => {
    const s = await site(), b = await s.late(), seen = async () => (await s.call('GET', '/api/mentor/me', {}, 'm1')).data.bookings.find(x => x.id === b.id);
    expect(await seen()).toBeUndefined(); expect((await s.move(b.id, s.open[5])).status).toBe(200);
    expect(await s.get(b.id)).toMatchObject({ status: 'confirmed', payment_status: 'paid' }); expect(await seen()).toMatchObject({ status: 'confirmed', slot: s.open[5] });
  });
  for (const x of [{ active: false }, { hidden: true }]) test(`the mentor is ${x.hidden ? 'hidden' : 'paused'}: the admin can still change the time, students cannot book`, async () => {
    const s = await site(), b = await s.book('confirmed'); await s.store.put('mentor', 'm1', { ...(await s.store.get('mentor', 'm1')), ...x });
    expect((await s.grid(b.id)).some(g => g.state === 'open')).toBe(true); expect((await s.move(b.id, s.open[5])).status).toBe(200);
    expect((await s.call('GET', '/api/slots', { mentor: 'm1' })).status).toBe(404);
  });

  // ---- 2. none of the offered times work ----
  const flags = async (s, id, tok = 'desk') => { const b = (await s.call('GET', '/api/admin/data', {}, tok)).data.bookings.find(x => x.id === id); return { needsTime: !!b.needsTime, attention: b.attention }; };
  test('none of these times work: the status stays, the admin is emailed once and sees it, and the student can still pick', async () => {
    const s = await site({ lag: true }), b = await s.book('repick'), before = await s.get(b.id);
    expect((await b.look()).needsTime).toBe(false); expect((await flags(s, b.id)).needsTime).toBe(false);
    const rs = await Promise.all([b.send('notime'), b.send('notime')]); expect(rs.map(r => r.status)).toEqual([200, 200]); expect((await b.send('notime')).data.booking.needsTime).toBe(true);
    const d = await s.get(b.id); expect(d).toEqual({ ...before, needsTime: { at: expect.any(Number) } });
    const mails = (await s.mails(b.id)).filter(m => m.kind === 'admin_needs_time'); expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe('owner@example.com'); expect(mails[0].subject).toContain(b.id); expect(mails[0].body).toContain('/#/admin');
    expect((await flags(s, b.id)).needsTime).toBe(true); expect((await s.log()).filter(l => l.includes(b.id + ' said none of the offered times work'))).toHaveLength(1);
    expect((await b.send('pick', { slot: d.alts[0] })).status).toBe(200); expect((await s.get(b.id)).needsTime).toBeUndefined();
  });
  test('it is refused unless the mentor offered times: not while waiting, not when the payment came late, not without the link', async () => {
    const s = await site(), a = await s.book('await'), late = await s.late(), c = await s.book('confirmed', s.open[1]);
    for (const x of [a, late, c]) expect((await x.send('notime')).status).toBe(400);
    expect((await s.call('POST', `/api/bookings/${late.id}/notime`, { token: 'x'.repeat(22) })).status).toBe(404);
    expect((await s.store.all('mail')).some(m => m.kind === 'admin_needs_time')).toBe(false);
  });
  test('the admin changes the time or the mentor: the badge goes, and a later round of offered times starts clean', async () => {
    const s = await site(), b = await s.book('repick'); await b.send('notime');
    await s.move(b.id, s.open[5]); expect((await s.get(b.id)).needsTime).toBeUndefined();
    const c = await s.book('repick', s.open[1], {}); await c.send('notime'); expect((await s.act(c.id, { action: 'reassign', mentorId: 'm2' })).status).toBe(200); expect((await s.get(c.id)).needsTime).toBeUndefined();
  });
  test('the owner\'s email address is not shown to staff in the Emails tab', async () => {
    const s = await site(), b = await s.book('repick'); await b.send('notime'); const seen = async tok => JSON.stringify((await s.call('GET', '/api/admin/data', {}, tok)).data.mail);
    expect(await seen('own')).toContain('admin_needs_time'); expect(await seen('desk')).not.toContain('owner@example.com');
  });

  // ---- 3. reminders to pick ----
  const PICK = 'student_pick_reminder';
  const hours = async (s, n) => { tick(n * HOUR); await s.cron(); };
  test('times offered: reminders 2 hours after and 6 hours before the earliest offered time, also past the old session time; "needs attention" after 24 hours', async () => {
    // the first free time is 2 to 3 days away; the mentor answers late, so the old time passes before the second reminder
    const s = await site(), b = await s.book('await'); tick(slotMs(b.slot) - Date.now() - 20 * HOUR);
    const alts = (await s.call('GET', '/api/mentor/me', {}, 'm1')).data.altChoices.slice(-3).map(a => a.key); await b.mentor('action', { action: 'decline', alts });
    const at = Date.now(), first = Math.min(...alts.map(slotMs)), due = (await s.mails(b.id, 'scheduled')).filter(m => m.kind === PICK);
    const min = x => Math.round(x / 60000); expect(due.map(m => min(m.at)).sort((x, y) => x - y)).toEqual([min(at + 2 * HOUR), min(first - 6 * HOUR)]); expect(due[0].cond).toEqual({ status: 'repick', mentorId: 'm1', slot: b.slot });
    const sent = async () => (await s.mails(b.id)).filter(m => m.kind === PICK);
    await hours(s, 1); expect(await sent()).toHaveLength(0);
    await hours(s, 2); expect(await sent()).toHaveLength(1); expect((await sent())[0].body).toContain(slotLabel(alts[2]) + ' IST'); expect((await flags(s, b.id)).attention).toBe(false);
    await hours(s, 22); expect((await flags(s, b.id)).attention).toBe(true);
    tick(first - 6 * HOUR - Date.now() + 60000); await s.cron(); expect(await sent()).toHaveLength(2);
    await b.send('pick', { slot: alts[2] }); expect((await flags(s, b.id)).attention).toBe(false);
  });
  for (const [name, end] of [['a pick', (s, b) => b.send('pick', { slot: s.open[10] })], ['a change by the admin', (s, b) => s.move(b.id, s.open[5])], ['a change by the admin back to the old time', (s, b) => s.move(b.id, b.slot)], ['"none of these times work"', (s, b) => b.send('notime')]])
    test(`${name} ends the reminders`, async () => {
      const s = await site(), b = await s.book('repick', undefined), due = (await s.mails(b.id, 'scheduled')).filter(m => m.kind === PICK); expect(due).toHaveLength(2);
      expect((await end(s, b)).status).toBe(200); tick(Math.max(...due.map(m => m.at)) - Date.now() + HOUR); await s.cron();
      expect((await s.kinds(b.id)).filter(k => k === PICK)).toEqual([]); expect((await s.kinds(b.id, 'scheduled')).filter(k => k === PICK)).toEqual([]);
    });
  test('a payment that came late gets the reminders too, with its own wording, and the same 24 hours', async () => {
    const s = await site(), b = await s.book(), d = await s.get(b.id);
    await s.store.put('booking', b.id, { ...d, pay: 'failed', payment_status: 'failed', status: 'none' }); const claim = s.store.slotClaim;
    s.store.slotClaim = async x => (x.state === 'held' ? false : claim(x));   // its time is gone
    expect((await s.act(b.id, { action: 'verify', proof: 'bank credit seen' }, 'own')).status).toBe(200); s.store.slotClaim = claim;
    expect((await s.get(b.id)).payment_status).toBe('paid_needs_new_time'); await hours(s, 13);
    const m = (await s.mails(b.id)).find(x => x.kind === PICK); expect(m.body).toContain('pick'); expect(m.body).not.toContain('offered');
    expect((await flags(s, b.id)).attention).toBe(false); await hours(s, 12); expect((await flags(s, b.id)).attention).toBe(true);
  });
  test('no reminder when there is no time left to pick', async () => {
    const s = await site(), b = await s.book('repick'); await s.store.put('booking', b.id, { ...(await s.get(b.id)), alts: ['2020-01-01@10'] });
    await hours(s, 25); expect((await s.kinds(b.id)).filter(k => k === PICK)).toEqual([]);
  });
  test('reminders to pick stop first when the daily email limit is close', async () => {
    const s = await site({ env: { MAIL_DAILY_CAP: '100' } }), b = await s.book('repick'); tick(13 * HOUR);   // 75 for everything but access requests, 67.5 of it for reminders
    await s.store.put('mailcount', dateKey(istParts(Date.now())), { n: 70 }); await s.cron();
    expect((await s.mails(b.id, 'scheduled')).find(m => m.kind === PICK && m.why)).toBeTruthy();
  });

  // ---- Task 37: offered times that pass unseen, the link in the new-times email, the Zoom link in Admin ----
  const passedBy = async (s, b) => { const alts = b.alts || (await s.get(b.id)).alts; tick(Math.max(...alts.map(slotMs)) - Date.now() + 60000); };
  test('BK-1057: every offered time passed: the page says so, the booking needs a new time, the admin is emailed once and sees "Needs attention"', async () => {
    const s = await site(), b = await s.book('repick'); await passedBy(s, b);
    const v = await b.look(); expect(v.alts).toEqual([]); expect(v.altsPassed).toBe(true); expect(v.needsTime).toBe(true);
    await b.look(); await s.cron();
    expect((await s.get(b.id)).needsTime).toEqual({ at: expect.any(Number), passed: true });
    const mails = (await s.store.all('mail')).filter(m => m.bookingId === b.id && m.kind === 'admin_offers_passed');
    const sent = mails.find(m => m.status === 'sent'); expect(mails.filter(m => m.status === 'sent')).toHaveLength(1); expect(mails.filter(m => m.status === 'scheduled')).toEqual([]);
    expect(sent.to).toBe('owner@example.com'); expect(sent.body).toContain('/#/admin');
    expect(await flags(s, b.id)).toEqual({ needsTime: true, attention: true });
    expect((await s.log()).filter(l => l.includes(b.id + ': every offered time passed'))).toHaveLength(1);
  });
  test('only some offered times passed: the rest are shown and nothing is marked', async () => {
    const s = await site(), b = await s.book('repick'), d = await s.get(b.id); await s.store.put('booking', b.id, { ...d, alts: ['2020-01-01@10', ...d.alts] });
    const v = await b.look(); expect(v.alts.map(a => a.key)).toEqual(d.alts); expect(v.altsPassed).toBe(false);
    expect((await s.get(b.id)).needsTime).toBeUndefined(); expect((await flags(s, b.id)).attention).toBe(false);
  });
  test('nobody opens the page: the scheduled check marks it when the last offered time passes and emails the admin once', async () => {
    const s = await site(), b = await s.book('repick');
    const check = (await s.mails(b.id, 'scheduled')).find(m => m.kind === 'admin_offers_passed'); expect(check.at).toBe(Math.max(...(await s.get(b.id)).alts.map(slotMs)));
    await passedBy(s, b); await s.cron(); await s.cron();
    expect((await s.get(b.id)).needsTime).toEqual({ at: expect.any(Number), passed: true }); expect((await s.kinds(b.id)).filter(k => k === 'admin_offers_passed')).toHaveLength(1);
    await b.look(); expect((await s.kinds(b.id)).filter(k => k.startsWith('admin_'))).toEqual(['admin_offers_passed']);
  });
  test('a pick or "none of these times work" cancels the scheduled check', async () => {
    for (const end of [b => b.send('pick', { slot: b.alts[0] }), b => b.send('notime')]) {
      const s = await site(), b = await s.book('repick'), d = await s.get(b.id); expect((await end({ ...b, alts: d.alts })).status).toBe(200); await passedBy(s, { id: b.id, ...d }); await s.cron();
      expect((await s.kinds(b.id)).filter(k => k === 'admin_offers_passed')).toEqual([]);
    }
  });
  test('the new-times email has a new link; the old link still works; the outbox masks it', async () => {
    const s = await site(), b = await s.book('repick');
    const m = (await s.mails(b.id)).find(x => x.kind === 'student_newtimes'); expect(m.body).toContain('Open your booking page: '); expect(m.body).toContain('/#track?id=' + b.id + '&t=••••••');
    expect((await s.get(b.id)).tokHashes).toHaveLength(1); expect((await b.look()).id).toBe(b.id);
    expect((await s.log()).filter(l => l.includes(b.id + ' access link added'))).toHaveLength(1);
    const admin = (await s.call('GET', '/api/admin/data', {}, 'own')).data.bookings.find(x => x.id === b.id); expect(admin.tokHashes).toBeUndefined();
  });
  test('extra access tokens: the 3 newest work beside the first; a new link from the admin ends them all', async () => {
    const { createAuth } = await import('../functions/lib/auth.mjs');
    const s = await site(), auth = createAuth({ store: s.store, now: Date.now, pepper: 'test-only' }), d = { id: 'BK-9', email: 'x@example.com' };
    const t0 = await auth.grantAccess(d), extra = []; for (let i = 0; i < 4; i++) { tick(1000); extra.push(await auth.addAccess(d)); } await s.store.put('booking', d.id, d);
    const opens = async t => !!(await auth.openWithToken('booking', d.id, t, '9.9.9.9')).doc;
    expect(await Promise.all([t0, ...extra].map(opens))).toEqual([true, false, true, true, true]);
    tick(1000); const fresh = await auth.reissueAccess('booking', d.id);
    expect(await Promise.all([t0, ...extra, fresh].map(opens))).toEqual([false, false, false, false, false, true]);
  });
  test('the Zoom link reaches full admin views, not payouts-only ones', async () => {
    const s = await site(), b = await s.book('confirmed'); expect((await b.mentor('link', { url: ZOOM })).status).toBe(200);
    await s.store.put('staff', 's3', { id: 's3', name: 'Staff s3', email: 's3@example.com', active: true, perms: ['payouts'] }); await s.store.put('sess', sessKey('po'), { role: 'staff', sub: 's3', exp: Date.now() + DAY });
    const seen = async tok => ((await s.call('GET', '/api/admin/data', {}, tok)).data.bookings.find(x => x.id === b.id) || {}).link;
    expect((await seen('own')).url).toBe(ZOOM); expect((await seen('desk')).url).toBe(ZOOM); expect(await seen('po')).toBeUndefined();
  });
});

// ---- the page, desktop and phone ----
test.describe('page', () => {
  let own;
  test.beforeEach(async () => { own = await resetData(); });
  const paid = async () => { const slot = await firstOpenSlot('m4'), r = await api('POST', '/api/bookings', student({ mentorId: 'm4', slot, phone: '9811133001' })); return { id: r.data.booking.id, token: r.data.accessToken, slot }; };
  const booking = async id => (await api('GET', '/api/admin/data', null, own)).data.bookings.find(b => b.id === id);
  const openAdmin = async (page, context, b, isMobile) => { await signIn(context, { admin: own }); await page.goto('/#/admin'); await page.reload(); await page.locator(isMobile ? '.m-card' : 'tr.click', { hasText: b.id }).click(); };

  test('Change time: pick a day and a time, a warning outside the mentor\'s hours, then the new time shows', async ({ page, context, isMobile }) => {
    const errors = watchErrors(page), b = await paid(); await openAdmin(page, context, b, isMobile);
    await page.getByRole('button', { name: 'Change time' }).click();
    const box = page.locator('[data-t="move-box"]'), save = box.getByRole('button', { name: 'Save new time' });
    await expect(save).toBeDisabled();
    await box.locator('[data-day="3"]').click();
    const noon = box.locator('[data-slot$="@12"]'); await noon.click();   // no sample mentor opens noon
    await expect(box.locator('[data-t="move-warn"]')).toContainText('outside');
    await box.locator('[data-slot$="@12"] + [data-slot]').click();
    const to = await noon.getAttribute('data-slot'); await noon.click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await save.click(); await expect(box).toHaveCount(0); expect(await toastHas(page, /time changed from/)).toBe(true);
    expect(await booking(b.id)).toMatchObject({ slot: to, status: 'confirmed', payment_status: 'paid' });
    await expect(page.locator('dl.kv').first()).toContainText(slotLabel(to)); expect(errors).toEqual([]);
  });
  test('Change time is not offered for a session that is over', async ({ page, context, isMobile }) => {
    const b = await paid(); await api('POST', `/api/admin/bookings/${b.id}/action`, { action: 'done' }, own); await openAdmin(page, context, b, isMobile);
    await expect(page.getByRole('button', { name: 'Reassign' })).toBeVisible(); await expect(page.getByRole('button', { name: 'Change time' })).toHaveCount(0);
  });
  const offered = async () => { const b = await paid(), mt = await mentorToken('vikram.patil@example.com'), alts = (await api('GET', '/api/mentor/me', null, mt)).data.altChoices.slice(-2).map(a => a.key);
    expect((await api('POST', `/api/mentor/bookings/${b.id}/action`, { action: 'decline', alts }, mt)).status).toBe(200); return { ...b, alts }; };
  test('the student says none of the times work, sees what happens next, and the admin sees the badge', async ({ page, context, isMobile }) => {
    const errors = watchErrors(page), b = await offered(); await page.goto(trackLink(b.id, b.token));
    const none = page.getByRole('button', { name: 'None of these times work for me' }); await none.click();
    await expect(page.locator('[data-t="trk-res"]')).toContainText('We will contact you with a new time or a refund'); await expect(none).toHaveCount(0);
    expect(await booking(b.id)).toMatchObject({ status: 'repick' }); await page.reload(); await expect(page.locator('[data-t="trk-res"]')).toContainText('We will contact you');
    await openAdmin(page, context, b, isMobile);
    await expect(page.locator(isMobile ? '.m-card' : 'tr.click', { hasText: b.id })).toContainText('Student needs another time'); await expect(page.locator('[data-t="bk-tags"]')).toContainText('Student needs another time');
    expect(errors).toEqual([]);
  });
  test('a late payment that needs a new time has no "None of these times" button', async ({ page }) => {
    const b = await offered(); await page.route('**/api/bookings/lookup', async r => { const x = await r.fetch(), d = await x.json(); d.booking.payment_status = 'paid_needs_new_time'; await r.fulfill({ json: d }); });
    await page.goto(trackLink(b.id, b.token)); await expect(page.locator('[data-t="trk-res"]')).toContainText('We received your payment'); await expect(page.getByRole('button', { name: /None of these/ })).toHaveCount(0);
  });
  test('"Needs attention" shows on a booking the server marks', async ({ page, context, isMobile }) => {
    const b = await offered(); await page.route('**/api/admin/data*', async r => { const x = await r.fetch(), d = await x.json(); d.bookings.find(y => y.id === b.id).attention = true; await r.fulfill({ json: d }); });
    await openAdmin(page, context, b, isMobile); await expect(page.locator('[data-t="bk-tags"]')).toContainText('Needs attention');
  });
  test('every offered time passed: the page says so, with no empty "Pick one" and no "None of these" button', async ({ page }) => {
    const b = await offered(); await page.route('**/api/bookings/lookup', async r => { const x = await r.fetch(), d = await x.json(); Object.assign(d.booking, { alts: [], altsPassed: true, needsTime: true }); await r.fulfill({ json: d }); });
    await page.goto(trackLink(b.id, b.token)); const res = page.locator('[data-t="trk-res"]');
    await expect(res).toContainText('The times your mentor offered have passed. We will contact you with a new time or a refund.');
    await expect(res).not.toContainText('Pick one'); await expect(page.getByRole('button', { name: /None of these/ })).toHaveCount(0);
  });
  test('Admin shows the mentor\'s Zoom link with Open and Copy', async ({ page, context, isMobile }) => {
    const b = await paid(), mt = await mentorToken('vikram.patil@example.com'), url = 'https://zoom.us/j/987654321';
    await api('POST', `/api/mentor/bookings/${b.id}/action`, { action: 'accept' }, mt); expect((await api('POST', `/api/mentor/bookings/${b.id}/link`, { url }, mt)).status).toBe(200);
    await openAdmin(page, context, b, isMobile); await expect(page.locator('[data-t="bk-zoom"]')).toHaveText(url);
    const open = page.getByRole('link', { name: 'Open', exact: true }); await expect(open).toHaveAttribute('href', url); await expect(open).toHaveAttribute('target', '_blank');
    await expect(page.getByRole('button', { name: 'Copy', exact: true })).toBeVisible();
  });
});
