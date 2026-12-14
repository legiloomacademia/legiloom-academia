// Task 32b: default time slots (half hours included) for every mentor, and a mentor in more than one career path, set only by the admin.
// Runs on a demo core with the in-memory store. No test calls Clerk, Razorpay or a live site.
import { test, expect } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { defaultAvail } from '../functions/lib/seed.mjs';
import { slotKey, slotMs, slotLabel, hourLabel } from '../public/time.mjs';
import { HOURS } from '../public/config.mjs';
import { memoryStore } from './memory-store.mjs';
import { onlyDesktop, DEMO_ENV, cookieToken, coreLogin, studentAuth, student, resetData, signIn, mentorLoginUI } from './helpers.mjs';

onlyDesktop(test);
const TIMES = [9, 10, 18, 18.5, 19, 19.5, 20, 20.5, 21, 21.5];
const NEW = { name: 'Kavya Iyer', email: 'kavya.iyer@example.com', phone: '9811144455', fees: { p10: 199, p20: 349 }, payout: { method: 'upi', upi: 'kavya@okaxis' } };

async function site() {
  const store = memoryStore(); const core = createCore({ store, env: { ...DEMO_ENV, SESSION_PEPPER: 'test-only-pepper' } });
  const call = (m, p, b, cookie = '', bearer = studentAuth(m, p)) => core.handle(m, p, b || {}, '1.1.1.1', { admin: cookie, mentor: cookie }, undefined, bearer);
  await call('GET', '/api/mentors');   // seeds the demo data
  const owner = cookieToken(await call('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' }));
  const data = async () => (await call('GET', '/api/admin/data', {}, owner)).data;
  const pub = async () => (await call('GET', '/api/mentors')).data;
  return { store, core, call, owner, data, pub };
}

test('times: half hours get their own key and label; whole-hour keys keep the old form', () => {
  expect(slotKey('2026-12-15', 9)).toBe('2026-12-15@09');
  expect(slotKey('2026-12-15', 18.5)).toBe('2026-12-15@18:30');
  expect(slotMs('2026-12-15@18:30') - slotMs('2026-12-15@18')).toBe(1800000);
  expect(slotLabel('2026-12-15@18:30')).toBe('Tue 15 Dec, 6:30 PM');
  expect(slotLabel('2026-12-15@10')).toBe('Tue 15 Dec, 10:00 AM');
  expect([hourLabel(9), hourLabel(21.5), hourLabel(12)]).toEqual(['9:00 AM', '9:30 PM', '12:00 PM']);
  expect(HOURS, 'the old times stay, so no time a mentor opened disappears').toEqual(expect.arrayContaining([10, 12, 15, 17, 19, 21, ...TIMES]));
});

test('default slots: 9 and 10 AM, then every half hour 6:00 to 9:30 PM, every day', () => {
  const d = defaultAvail();
  expect(d.length).toBe(70);
  for (let dow = 0; dow < 7; dow++) expect(d.filter(k => k.startsWith(dow + '-')).sort()).toEqual(TIMES.map(h => dow + '-' + h).sort());
});

test('a newly registered mentor gets the defaults, students see 6:30 PM, and a half-hour slot books', async () => {
  const s = await site();
  const r = await s.call('POST', '/api/admin/mentors', { ...NEW, cats: ['litigation'] }, s.owner);
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  expect((await s.store.get('mentor', r.data.id)).avail.sort()).toEqual(defaultAvail().sort());
  const days = (await s.call('GET', '/api/slots', { mentor: r.data.id })).data.days;
  const half = days.flatMap(d => d.slots).find(x => x.label === '6:30 PM' && x.state === 'open');
  expect(half.key).toMatch(/@18:30$/);
  const b = await s.call('POST', '/api/bookings', student({ mentorId: r.data.id, slot: half.key, phone: '9811100077' }));
  expect(b.status, JSON.stringify(b.data)).toBe(200);
  expect((await s.call('GET', '/api/slots', { mentor: r.data.id })).data.days.flatMap(d => d.slots).find(x => x.key === half.key).state).toBe('taken');
});

test('My availability takes half hours and drops unknown times; the mentor cannot change their paths', async () => {
  const s = await site();
  const tok = await coreLogin(s.core, 'mentor', 'meera.kulkarni@example.com');
  const r = await s.call('PUT', '/api/mentor/availability', { avail: [...defaultAvail(), '1-12', '1-11', '7-9', 'x', '1-18.25'], cats: ['adr'], cat: 'adr' }, tok);
  expect(r.status).toBe(200);
  const m = await s.store.get('mentor', 'm1');
  expect(m.avail.sort()).toEqual([...defaultAvail(), '1-12'].sort());
  expect([m.cat, m.cats || [m.cat]]).toEqual(['judiciary', ['judiciary']]);
});

test('the admin can set a mentor\'s availability from Edit mentor', async () => {
  const s = await site();
  const m = (await s.data()).mentorsFull.find(x => x.id === 'm3');
  expect(m.avail.length).toBeGreaterThan(0);
  const r = await s.call('POST', '/api/admin/mentors', { ...m, avail: ['2-18.5', '2-9', 'bad'] }, s.owner);
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  expect((await s.store.get('mentor', 'm3')).avail.sort()).toEqual(['2-18.5', '2-9']);
  const again = await s.call('POST', '/api/admin/mentors', { ...m, avail: undefined }, s.owner);   // a form without the grid keeps what is there
  expect(again.status).toBe(200);
  expect((await s.store.get('mentor', 'm3')).avail.sort()).toEqual(['2-18.5', '2-9']);
});

test('Apply default slots: every mentor gets the defaults, bookings and booked times stay; a second run changes nothing; owner only', async () => {
  const s = await site();
  // Production mentors still have the old pattern, or one they changed themselves.
  for (const m of await s.store.all('mentor')) await s.store.put('mentor', m.id, { ...m, avail: m.id === 'm2' ? ['1-12', '3-15'] : ['1-10', '1-12', '1-17', '1-19', '6-15', '0-12'] });
  const before = { bookings: await s.store.all('booking'), taken: {} };
  const ms = await s.store.all('mentor');
  for (const m of ms) before.taken[m.id] = (await s.store.slotsTaken(m.id, Date.now())).sort();
  expect(Object.values(before.taken).flat().length, 'some times are booked').toBeGreaterThan(0);

  const staff = await coreLogin(s.core, 'team', 'rahul.verma@example.com');
  expect((await s.call('POST', '/api/admin/mentors/default-slots', {}, staff)).status).toBe(403);

  const r = await s.call('POST', '/api/admin/mentors/default-slots', {}, s.owner);
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  expect(r.data.changed).toBe(ms.length);
  for (const m of await s.store.all('mentor')) {
    expect(m.avail.sort()).toEqual(defaultAvail().sort());
    const old = ms.find(x => x.id === m.id); delete old.avail; delete m.avail;
    expect(m, 'only avail changes').toEqual(old);
  }
  expect(await s.store.all('booking')).toEqual(before.bookings);
  for (const m of ms) expect((await s.store.slotsTaken(m.id, Date.now())).sort()).toEqual(before.taken[m.id]);

  const twice = await s.call('POST', '/api/admin/mentors/default-slots', {}, s.owner);
  expect(twice.data.changed).toBe(0);
  expect(twice.data.msg).toMatch(/already/);
});

test('paths: the admin registers a mentor under two paths; they show under both and only those', async () => {
  const s = await site();
  const r = await s.call('POST', '/api/admin/mentors', { ...NEW, cats: ['corporate', 'adr', 'adr'] }, s.owner);
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  const m = await s.store.get('mentor', r.data.id);
  expect([m.cats, m.cat]).toEqual([['corporate', 'adr'], 'corporate']);
  const p = await s.pub();
  expect(p.mentors.find(x => x.id === m.id).cats).toEqual(['corporate', 'adr']);
  expect(p.paths.find(x => x.id === 'corporate').avail, 'a path with a mentor opens').toBe(true);
  expect(p.mentors.find(x => x.id === 'm1').cats, 'an older mentor with one path').toEqual(['judiciary']);
  expect((await s.data()).mentorsFull.find(x => x.id === m.id).cats).toEqual(['corporate', 'adr']);
});

test('paths: at least one real path; the old single cat field still works', async () => {
  const s = await site();
  for (const cats of [[], ['other'], ['nope']]) {
    const r = await s.call('POST', '/api/admin/mentors', { ...NEW, cats }, s.owner);
    expect(r.status).toBe(400); expect(r.data.error).toMatch(/at least one/i);
  }
  const old = await s.call('POST', '/api/admin/mentors', { ...NEW, cat: 'moot' }, s.owner);
  expect(old.status).toBe(200);
  expect((await s.store.get('mentor', old.data.id)).cats).toEqual(['moot']);
});

test('paths: the admin adds and removes paths later; bookings are untouched', async () => {
  const s = await site();
  const m = (await s.data()).mentorsFull.find(x => x.id === 'm1');
  const before = await s.store.all('booking');
  expect(before.some(b => b.mentorId === 'm1')).toBe(true);
  const r = await s.call('POST', '/api/admin/mentors', { ...m, cats: ['litigation', 'moot'] }, s.owner);
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  expect((await s.pub()).mentors.find(x => x.id === 'm1').cats).toEqual(['litigation', 'moot']);
  expect(await s.store.all('booking')).toEqual(before);
});

test('access request: a mentor asks for several paths; they stay requests until the admin picks the allowed ones', async () => {
  const s = await site();
  const ask = (email, body) => s.call('POST', '/api/access-request', body, '', 'Bearer demo:' + email);
  const base = { role: 'mentor', name: 'Neha Rao', phone: '9811144400', bio: 'Practising advocate for six years in the Bombay High Court, civil and arbitration matters.', years: 6 };
  const bad = await ask('neha@gmail.com', { ...base, areas: ['other'] });
  expect(bad.status).toBe(400); expect(Object.keys(bad.data.fields)).toEqual(['area']);
  expect((await ask('neha@gmail.com', { ...base, areas: ['litigation', 'adr', 'litigation'] })).status).toBe(200);
  const row = (await s.data()).accessRequests.find(x => x.email === 'neha@gmail.com');
  expect(row).toMatchObject({ areas: ['litigation', 'adr'], areaNames: ['Litigation', 'ADR Guidance'], area: 'litigation', areaName: 'Litigation' });
  expect((await s.pub()).mentors.some(x => x.name === 'Neha Rao'), 'a request alone lists nobody').toBe(false);

  const act = (email, extra) => s.call('POST', `/api/admin/access-requests/${encodeURIComponent(email)}/action`, { action: 'approve', ...extra }, s.owner);
  expect((await act('neha@gmail.com', { cats: ['other'] })).status).toBe(400);
  const ok = await act('neha@gmail.com', { cats: ['adr', 'moot'] });
  expect(ok.status, JSON.stringify(ok.data)).toBe(200);
  const m = (await s.store.all('mentor')).find(x => x.email === 'neha@gmail.com');
  expect([m.cats, m.cat, m.hidden]).toEqual([['adr', 'moot'], 'adr', true]);
  expect(m.avail.sort()).toEqual(defaultAvail().sort());

  // An older page sends no list: the requested paths, which the tick-list shows ticked, are approved.
  await ask('old.page@gmail.com', { ...base, phone: '9811144401', area: 'cs' });
  expect((await act('old.page@gmail.com')).status).toBe(200);
  expect((await s.store.all('mentor')).find(x => x.email === 'old.page@gmail.com').cats).toEqual(['cs']);
});

// ---- in the browser (local server) ----
test('browser: Edit mentor sets two paths and a time; the public list shows the mentor under both; Apply default slots resets the time', async ({ page, context }) => {
  const tok = await resetData(); await signIn(context, { admin: tok });
  await page.goto('/#/admin'); await page.click('[data-tab="mentors"]');
  await page.locator('[data-mentor="m1"] button:has-text("Edit")').click();
  await expect(page.locator('[data-t="mf-cat-judiciary"]')).toBeChecked();
  await page.check('[data-t="mf-cat-litigation"]');
  await page.click('[data-t="mf-avail-box"] summary');
  const cell = page.locator('[data-t="mf-avail"] button.cell[aria-label="Mon 6:30pm"]');
  await expect(cell).toHaveAttribute('aria-pressed', 'true');
  await cell.click(); await expect(cell).toHaveAttribute('aria-pressed', 'false');
  await page.click('[data-t="mf-save"]');
  await expect(page.locator('[data-mentor="m1"]')).toContainText('Judiciary · Litigation');

  await page.click('[data-t="apply-defaults"]');
  await expect(page.locator('[data-t="apply-defaults"]')).toHaveText('Press again to apply to every mentor');
  await page.click('[data-t="apply-defaults"]');
  await expect(page.locator('.toast')).toContainText('Default slots applied to 1 mentor');

  await page.goto('/#book'); await page.waitForSelector('#book .mcard');
  for (const tab of ['Judiciary', 'Litigation']) {
    await page.locator('#book .b-tabs button', { hasText: tab }).click();
    await expect(page.locator('#book .mcard', { hasText: 'Meera Kulkarni' })).toHaveCount(1);
  }
  await page.locator('#book .b-tabs button', { hasText: 'Moot Court' }).click();
  await expect(page.locator('#book .mcard', { hasText: 'Meera Kulkarni' })).toHaveCount(0);
});

test('browser: My availability lists the half-hour times', async ({ page }) => {
  await resetData();
  await mentorLoginUI(page, 'Meera');
  await page.click('button[aria-pressed]:has-text("My availability")');
  for (const t of ['Mon 9am', 'Mon 6:30pm', 'Sun 9:30pm']) await expect(page.locator(`[data-t="m-avail"] button.cell[aria-label="${t}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-t="m-avail"] button.cell[aria-label="Mon 12pm"]')).toHaveAttribute('aria-pressed', 'false');
});
