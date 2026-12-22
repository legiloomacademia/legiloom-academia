// The config and time modules, checked directly.
import { test, expect } from '@playwright/test';
import { slotLabel, slotMs, weekKey } from '../public/time.mjs';
import { DURATIONS, demoMode } from '../public/config.mjs';
import { validateForm, normPhone } from '../public/validate.mjs';
import { maskContact, oneLine } from '../functions/lib/util.mjs';
import { d1Store } from '../functions/lib/store.mjs';
import { createFiles } from '../functions/lib/files.mjs';
import { classify, geminiClient } from '../functions/lib/ai.mjs';
import { createSeed, SEED_VERSION, demoToken } from '../functions/lib/seed.mjs';
import { createAuth } from '../functions/lib/auth.mjs';
import { createMail } from '../functions/lib/mail.mjs';
import { mentorFees, createBookings } from '../functions/lib/bookings.mjs';
import { createSlots } from '../functions/lib/slots.mjs';
import { memoryStore } from './memory-store.mjs';
import { onlyDesktop, DEMO_ENV } from './helpers.mjs';

onlyDesktop(test);

test('time.mjs and config.mjs', () => {
  expect(slotLabel('2026-12-13@17')).toBe('Sun 13 Dec, 5:00 PM');
  expect(slotMs('2026-12-13@17')).toBe(Date.UTC(2026, 11, 13, 11, 30));
  expect(weekKey(Date.UTC(2026, 11, 13, 12))).toBe('2026-12-07');
  expect(DURATIONS).toEqual([10, 20]);
  expect(demoMode({})).toBe(false);
});

test('validate.mjs', () => {
  expect(Object.keys(validateForm('booking', {})).sort()).toEqual(['adult', 'college', 'degree', 'doubt', 'duration', 'email', 'lang', 'name', 'phone', 'sem']);
  expect(validateForm('interest', { phone: '9811100001', email: 'a.b@gmail.com', price: '₹199' })).toEqual({});
  expect(normPhone('+91 98111 00001')).toBe('9811100001');
});

test('util.mjs, store.mjs and files.mjs', async () => {
  expect(maskContact('call 9811100001')).toContain('[number hidden]');
  expect(oneLine(' a\r\n\tb\u0000\u007f\u0085c\u2028d\u2029e\u202ef  g ', 80)).toBe('a b c d e f g');
  expect(oneLine('क्\u200dष कानून', 80), 'joiners that Indian scripts need stay').toBe('क्\u200dष कानून');
  expect([oneLine(null, 5), oneLine('abcdefgh', 5)]).toEqual(['', 'abcde']);
  expect(Object.keys(d1Store({}))).toEqual(['ping', 'init', 'all', 'prefix', 'get', 'put', 'putMany', 'add', 'bump', 'swap', 'del', 'delPrefix', 'clear', 'replaceAll', 'slotClaim', 'saveBooked', 'slotRelease', 'slotsTaken']);
  const files = createFiles({ store: memoryStore(), now: () => 1, env: {} });
  expect(files.checkFile({ name: 'a.exe', data: 'AAAA' }, 'paper').error).toBe('Only PDF, DOC or DOCX files are accepted.');
  const data = 'QUJD'.repeat(225000);
  const { id } = await files.saveFile({ name: 'a.pdf', mime: 'application/pdf', data }, { type: 'booking', id: 'BK-1' });
  expect((await files.loadFile(id)).data).toBe(data);
});

test('ai.mjs', () => {
  expect(classify('How do I prepare for CLAT?')).toBe('clat');
  expect(geminiClient('')).toBeNull();
});

test('the server core is not served from the public folder', async ({ request }) => {
  const r = await request.get('/core.mjs');
  const body = await r.text();
  expect(body).not.toContain('createCore');
  expect(body).not.toContain('Demo@2026');
});

test('seed.mjs', async () => {
  const store = memoryStore(); const now = () => Date.UTC(2026, 11, 5, 6);
  const env = DEMO_ENV;
  const { fileRows } = createFiles({ store, now, env });
  const { grantAccess, checkAccessToken } = createAuth({ store, now, pepper: 'demo-pepper' });
  const { seed, ensureSeed } = createSeed({ store, now, env, fileRows, compose: () => ({ subject: 's', body: 'b' }), grantAccess });
  expect(SEED_VERSION).toBe(13);
  const off = memoryStore();
  await createSeed({ store: off, now, env: {}, fileRows, compose: () => ({}) }).ensureSeed();
  expect(await off.all('mentor')).toEqual([]);
  await seed();
  expect((await store.all('mentor')).length).toBe(12);
  const ids = (await store.all('booking')).map(b => b.id);
  for (const id of ['BK-2001', 'BK-2002', 'BK-2003', 'BK-2004']) expect(ids).toContain(id);
  // every sample booking and submission opens with its known demo token, and with no other
  for (const t of ['booking', 'research']) for (const d of await store.all(t)) {
    expect(await checkAccessToken(d, demoToken(d.id)), d.id).toBe(true);
    expect(await checkAccessToken(d, demoToken('BK-9999')), d.id + ' with another token').toBe(false);
  }
  await ensureSeed();
});

test('auth.mjs', async () => {
  const store = memoryStore(); let t = 1000; const now = () => t;
  const { limit, newSession, actor, can, audit, checkChallenge } = createAuth({ store, now });
  expect(await actor('')).toBeNull();
  const tok = await newSession('owner', 'x', 1);
  expect((await actor(tok)).owner).toBe(true);
  t += 2 * 3600000;
  expect(await actor(tok)).toBeNull();
  await store.put('staff', 's1', { id: 's1', name: 'S', active: false, perms: [] });
  expect(await actor(await newSession('staff', 's1', 1))).toBeNull();
  await store.put('mentor', 'm1', { id: 'm1', name: 'M', active: false });
  expect(await actor(await newSession('mentor', 'm1', 1))).toBeNull();
  expect(can({ owner: true }, 'payouts')).toBe(true);
  expect(can({ perms: [] }, 'payouts')).toBe(false);
  expect(can(null, 'x')).toBe(false);
  expect([await limit('k', 2, 1000), await limit('k', 2, 1000), await limit('k', 2, 1000)]).toEqual([true, true, false]);
  await audit('me', 'did it');
  expect((await store.all('audit')).map(r => r.text)).toEqual(['did it']);
  expect(await checkChallenge({ website: 'spam' })).toBe('Request blocked.');
  await store.put('chal', 'c1', { a: '5', exp: t + 1000 });
  expect(await checkChallenge({ chalId: 'c1', chalAns: '5' })).toBeNull();
  expect(await checkChallenge({ chalId: 'c1', chalAns: '5' })).toBe('The verification question expired. Please answer the new one.');
});

test('mail.mjs', async () => {
  const store = memoryStore(); let t = Date.UTC(2026, 11, 5, 6); const now = () => t;
  const settings = async () => ({});
  const { compose, sendMail, processMail, mailCtx } = createMail({ store, now, env: {}, settings, MAIL_TICK: { at: 0 } });
  const b = { id: 'BK-1', mentorId: 'm1', student: 'Asha', email: 'a@x.in', slot: '2026-12-13@17', status: 'confirmed', createdAt: t };
  await store.put('mentor', 'm1', { id: 'm1', name: 'Mentor', email: 'm@x.in' });
  await store.put('booking', b.id, b);
  await sendMail('student_reminder', { email: b.email, name: b.student, role: 'student' }, await mailCtx(b.id), { at: t + 1000, cond: { status: 'confirmed', mentorId: 'm1', slot: b.slot } });
  expect((await store.all('mail'))[0].status).toBe('scheduled');
  await store.put('booking', b.id, { ...b, status: 'cancelled' });
  t += 30000;
  await processMail();
  expect((await store.all('mail'))[0].status).toBe('cancelled');
});

test('reminders are due 1 hour before the session and no text says 2 hours', async () => {
  const store = memoryStore(); const t = Date.UTC(2026, 11, 5, 6);
  const { compose, bookingMails, mailCtx } = createMail({ store, now: () => t, env: {}, settings: async () => ({}), MAIL_TICK: { at: 0 } });
  const b = { id: 'BK-2', mentorId: 'm1', student: 'Asha', email: 'a@x.in', slot: '2026-12-13@8', status: 'confirmed', createdAt: t, duration: 30 };
  await store.put('mentor', 'm1', { id: 'm1', name: 'Mentor', email: 'm@x.in' });
  await store.put('booking', b.id, b);
  await bookingMails('confirmed', b.id);
  const due = Object.fromEntries((await store.all('mail')).filter(m => m.status === 'scheduled').map(m => [m.kind, m.at]));
  expect(due.student_reminder).toBe(slotMs(b.slot) - 3600000);
  expect(due.mentor_today).toBe(slotMs(b.slot) - 3600000); // an 8 AM session: 1 hour before is earlier than the 8 AM morning mail
  const body = compose('student_reminder', await mailCtx(b.id)).body;
  expect(body).toContain('about 1 hour,');
  const { readFileSync } = await import('node:fs');
  for (const f of ['../functions/lib/mail.mjs', '../functions/lib/seed.mjs', '../public/index.html']) {
    // comments in mail.mjs may name other timings (the pick reminders go 2 hours after an offer); every email text is still checked
    const text = readFileSync(new URL(f, import.meta.url), 'utf8').replace(f.endsWith('mail.mjs') ? /(^|\s)\/\/.*$/gm : /$^/, '');
    expect(text, f).not.toMatch(/(?<![\d.])(2 hours|2-hour|two hours)/i);
  }
});

test('slots.mjs', async () => {
  const store = memoryStore(); const t = Date.UTC(2026, 11, 5, 6); const now = () => t;
  const bookings = async () => (await store.all('booking')).filter(b => !b.reserved);
  const { slotsFor, claimSlot } = createSlots({ store, now, bookings });
  await store.put('mentor', 'm1', { id: 'm1', active: false, avail: [] });
  expect(await slotsFor('m1')).toBeNull();
  await store.put('mentor', 'm1', { id: 'm1', active: true, avail: [] });
  const days = await slotsFor('m1');
  expect(days[0].slots.some(s => s.state === 'soon')).toBe(true);
  const slot = '2026-12-13@17';
  await store.put('booking', 'BK-1', { id: 'BK-1', mentorId: 'm1', slot, status: 'await' });
  expect(await claimSlot('m1', slot, 'BK-1')).toBe(true);
  expect(await claimSlot('m1', slot, 'BK-1')).toBe(true);
  await store.put('booking', 'BK-2', { id: 'BK-2', mentorId: 'm1', slot, status: 'await' });
  expect(await claimSlot('m1', slot, 'BK-2')).toBe(false);
});

test('bookings.mjs', async () => {
  expect(mentorFees({ cat: 'research' })).toEqual({ p10: 0, p20: 0 });
  expect(mentorFees({})).toEqual({ p10: 199, p20: 349 });
  const store = memoryStore(); const now = () => Date.UTC(2026, 11, 5, 6);
  const { cleanLink, msgsFor } = createBookings({ store, now, can: () => false });
  expect(cleanLink('https://evil.com/zoom.us')).toBe('');
  expect(cleanLink('zoom.us/j/123')).toBe('https://zoom.us/j/123');
  await store.put('msg', 'BK-1:1', { b: 'BK-1', from: 'student', text: 'hi', at: now() });
  expect((await msgsFor('BK-1')).map(m => m.text)).toEqual(['hi']);
});

test('routes: public, student and research leave other paths alone', async () => {
  const req = { method: 'GET', seg: ['admin', 'data'], body: {}, ip: '1.1.1.1', cookies: {} };
  for (const f of ['public', 'student', 'research']) {
    const { handle } = await import(`../functions/lib/routes/${f}.mjs`);
    expect(await handle({}, req), f).toBeNull();
  }
});

test('routes: login, mentor and admin leave other paths alone; core stays small', async () => {
  const req = { method: 'GET', seg: ['mentors'], body: {}, ip: '1.1.1.1', cookies: {} };
  for (const f of ['login', 'mentor', 'admin']) {
    const { handle } = await import(`../functions/lib/routes/${f}.mjs`);
    expect(await handle({}, req), f).toBeNull();
  }
  const { readFileSync } = await import('node:fs');
  expect(readFileSync(new URL('../functions/lib/core.mjs', import.meta.url), 'utf8').split('\n').length).toBeLessThan(120);
});

test('the participant and mentor emails the client wrote carry the contact line before the sign-off', async () => {
  const { compose } = createMail({ store: memoryStore(), now: () => 0, env: {}, settings: async () => ({}), MAIL_TICK: { at: 0 } });
  const c = { b: { id: 'BK-1', student: 'Asha Rao', slot: '2026-12-13@8', link: { url: 'https://zoom.us/j/1' } }, m: { name: 'Adv. Rao' }, wa: '', when: 'x IST', dur: '20-minute', fee: '₹199' };
  // the client's document puts the number in: payment received, confirmed (with the link), 1-hour reminder, and the mentor's new request
  for (const kind of ['student_paid', 'student_link', 'student_reminder', 'mentor_request'])
    expect(compose(kind, c).body, kind).toContain('\n\nContact: +91 93419 00487\n\nLegiloom Academia\n');
  // the document has no contact slot in the mentor's same-day reminder
  for (const kind of ['mentor_today']) expect(compose(kind, c).body, kind).not.toContain('Contact:');
});
