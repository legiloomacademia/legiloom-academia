// Limits that keep anonymous requests from using up the daily email quota, and the part of it kept for access-request emails.
// fetch is always stubbed, so no test sends anything.
import { test, expect } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { createMail } from '../functions/lib/mail.mjs';
import { network } from '../functions/lib/util.mjs';
import { HOURS } from '../public/config.mjs';
import { dateKey, istParts } from '../public/time.mjs';
import { memoryStore } from './memory-store.mjs';
import { onlyDesktop, MAIL_ENV, DEMO_ENV, SEEDED, withMailApi, student, paperBody, studentAuth, testClerk, STUDENT } from './helpers.mjs';

onlyDesktop(test);

const MIN = 60000, HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 11, 5, 1);   // early in a UTC day and on the hour, so no window ends inside a test by accident
const asha = { id: 'm1', name: 'Asha Rao', email: 'asha@example.com', phone: '9811100001', cat: 'research', active: true, avail: [0, 1, 2, 3, 4, 5, 6].flatMap(d => HOURS.map(h => d + '-' + h)) };

// A site on a clock the test moves. fn gets every email that reached the stubbed Brevo.
async function site(fn, env = MAIL_ENV, opts) {
  const store = memoryStore(opts), core = createCore({ store, env: { SESSION_PEPPER: 'test-only', ...env }, clerk: testClerk() });
  const clock = { t: T0 }, realNow = Date.now; Date.now = () => clock.t;
  const call = (path, body, ip = '1.1.1.1', method = 'POST') => core.handle(method, path, body || {}, ip, {}, undefined, studentAuth(method, path, STUDENT, false));
  try {
    if (!env.DEMO_MODE) {
      await store.put('mentor', 'm1', asha);
      await store.put('mentor', 'm2', { ...asha, id: 'm2', name: 'Paused Person', email: 'paused@example.com', phone: '9811100002', active: false });
    }
    await withMailApi(calls => fn({ store, clock, call, calls }));
  } finally { Date.now = realNow; }
}

// ---- the reserve ----
const quota = async (n, opts, env = MAIL_ENV) => {
  const store = memoryStore(opts); await store.put('mailcount', dateKey(istParts(T0)), { n });
  const { sendMail } = createMail({ store, now: () => T0, env, settings: async () => ({}), MAIL_TICK: { at: 0 } });
  const to = { email: 'riya@example.com', name: 'Riya', role: 'student' };
  return { store, send: kind => sendMail(kind, to, { b: { slot: '2026-12-13@17' }, r: {}, name: 'Riya' }) };
};

test('the last 60 of 280 emails a day are for access-request emails only', async () => {
  await withMailApi(async () => {
    const q = await quota(219);
    for (const want of ['sent', 'skipped']) expect(await q.send('student_link')).toBe(want);
    for (const kind of ['student_paid', 'mentor_request', 'research_paid', 'student_newlink']) expect(await q.send(kind), kind).toBe('skipped');
    const sent = []; for (let i = 0; i < 61; i++) sent.push(await q.send('access_received'));
    expect(sent.filter(s => s === 'sent')).toHaveLength(60);
    expect(sent[60]).toBe('skipped');
  });
});

test('reminders still give way before other email', async () => {
  await withMailApi(async () => {
    const q = await quota(197);
    for (const want of ['sent', 'skipped']) expect(await q.send('student_reminder')).toBe(want);
    expect(await q.send('student_link')).toBe('sent');
  });
});

test('a smaller MAIL_DAILY_CAP keeps a quarter for access-request emails', async () => {
  await withMailApi(async () => {
    const q = await quota(74, {}, { ...MAIL_ENV, MAIL_DAILY_CAP: '100' });
    for (const want of ['sent', 'skipped']) expect(await q.send('student_link')).toBe(want);
    expect(await q.send('access_received')).toBe('sent');
  });
});

test('emails sent at the same moment cannot share a count and eat into the reserve', async () => {
  await withMailApi(async calls => {
    const q = await quota(215, { lag: true });
    const out = await Promise.all(Array.from({ length: 20 }, () => q.send('student_link')));
    expect(out.filter(s => s === 'sent')).toHaveLength(5); expect(calls).toHaveLength(5);
  });
});

test('an IPv6 user is one network, whichever of their own addresses they use', async () => {
  expect(network('203.0.113.9')).toBe('203.0.113.9');
  expect(network('2401:4900:1c5e:12:aaaa:bbbb:cccc:dddd')).toBe('2401:4900:1c5e:12');
  expect(network('2401:4900:1c5e:12::7')).toBe('2401:4900:1c5e:12');
  expect(network('2401:4900::7')).toBe('2401:4900:0:0');
  expect(network('2401:4900::4:5:6:7:8')).toBe('2401:4900:0:4');
  expect(network('')).toBe('x');
});

// ---- free bookings and research requests ----
const TOO_MANY_B = { status: 429, data: { error: 'Too many free bookings from your network today. Please try again tomorrow.' } };
const TOO_MANY_R = { status: 429, data: { error: 'Too many submissions from your network today. Please try again tomorrow.' } };

test('one network makes 10 free bookings a day, whatever the phone numbers', async () => {
  await site(async ({ store, call }) => {
    await store.put(...SEEDED); await store.put('mentor', 'm1', asha);
    const open = (await call('/api/slots', { mentor: 'm1' }, '', 'GET')).data.days.flatMap(d => d.slots).filter(s => s.state === 'open');
    const book = (i, ip) => call('/api/bookings', student({ mentorId: 'm1', slot: open[i].key, phone: '98111' + (10000 + i) }), ip);
    for (let i = 0; i < 10; i++) expect((await book(i, '6.6.6.6')).status).toBe(200);
    const sent = store.count('mail');
    expect(await book(10, '6.6.6.6')).toEqual(TOO_MANY_B);
    expect(store.count('mail'), 'a refused booking sends nothing').toBe(sent);
    expect(store.count('booking')).toBe(10);
    expect((await book(10, '2.2.2.2')).status).toBe(200);
  }, DEMO_ENV);   // bookings exist only in demo mode until payments do
});

test('one network sends 10 research requests a day, whatever the phone numbers', async () => {
  const data = Buffer.from('%PDF-1.4\n' + 'x'.repeat(500)).toString('base64');
  await site(async ({ store, call }) => {
    const submit = async (i, ip, wrong = 0) => {
      const ch = (await call('/api/challenge', {}, ip, 'GET')).data; const [a, b] = ch.q.match(/\d+/g).map(Number);
      return call('/api/research', paperBody({ file: { name: 'paper.pdf', data }, chalId: ch.id, chalAns: String(a + b + wrong), phone: '98222' + (10000 + i) }), ip);
    };
    const before = (await call('/api/mentors', {}, '', 'GET'), store.count('research'));   // the first request adds the sample data
    expect((await submit(0, '6.6.6.6', 1)).status, 'a wrong answer does not count').toBe(400);
    for (let i = 0; i < 10; i++) expect((await submit(i, '6.6.6.6')).status).toBe(200);
    expect(await submit(10, '6.6.6.6')).toEqual(TOO_MANY_R);
    expect(store.count('research') - before).toBe(10);
    expect((await submit(10, '2.2.2.2')).status).toBe(200);
  }, DEMO_ENV);   // payments, so research requests too, exist only in demo mode
});
