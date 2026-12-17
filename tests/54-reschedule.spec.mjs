// Task 36: the admin changes a booking's time, the student says no offered time works, and reminders to pick a time.
import { test, expect } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { d1Store } from '../functions/lib/store.mjs';
import { HOURS } from '../public/config.mjs';
import { slotMs, slotLabel } from '../public/time.mjs';
import { sqliteD1 } from './sqlite-d1.mjs';
import { DEMO_ENV, SEEDED, sessKey, student, studentAuth, testClerk, STUDENT, api, resetData, firstOpenSlot, signIn, toastHas, watchErrors, trackLink, mentorToken } from './helpers.mjs';

const HOUR = 3600000;
const avail = [0, 1, 2, 3, 4, 5, 6].flatMap(d => HOURS.filter(h => h !== 12).map(h => d + '-' + h));   // noon is outside the mentor's hours
const ZOOM = 'https://zoom.us/j/123456789';
// The clock starts at 8 AM in India two days from now, so every run sees the same times of day. tick() moves it on.
const real = Date.now; let t0 = 0;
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
    async late() { const b = await s.book('repick'); await store.put('booking', b.id, { ...(await s.get(b.id)), payment_status: 'paid_needs_new_time' }); return b; },
    sweep: () => core.handle('GET', '/api/mentors', {}, '1.1.1.1', {}),
  };
  return s;
}

test.describe('server', () => {
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project');
  test.beforeEach(() => { const day = 24 * HOUR; t0 = Math.ceil(real() / day) * day + day + 2.5 * HOUR; const start = real(); Date.now = () => t0 + real() - start; });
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
});

// ---- the page, desktop and phone ----
test.describe('page', () => {
  let own;
  test.beforeEach(async () => { own = await resetData(); });
  const paid = async () => { const slot = await firstOpenSlot('m4'), r = await api('POST', '/api/bookings', student({ mentorId: 'm4', slot, phone: '9811133001' })); return { id: r.data.booking.id, token: r.data.accessToken, slot }; };
  const booking = async id => (await api('GET', '/api/admin/data', null, own)).data.bookings.find(b => b.id === id);
  const openAdmin = async (page, context, b, isMobile) => { await signIn(context, { admin: own }); await page.goto('/#/admin'); await page.locator(isMobile ? '.m-card' : 'tr.click', { hasText: b.id }).click(); };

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
});
