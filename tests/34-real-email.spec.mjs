// Task 26D: real email through Brevo. fetch is always stubbed, so no test sends anything.
import { test, expect } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { createMail } from '../functions/lib/mail.mjs';
import { memoryStore } from './memory-store.mjs';
import { onlyDesktop, MAIL_ENV, withMailApi, resetData, signIn } from './helpers.mjs';

onlyDesktop(test);

const KEY = MAIL_ENV.BREVO_API_KEY;
const T0 = Date.UTC(2026, 11, 5, 6);
const asha = { id: 'm1', name: 'Asha Rao', email: 'asha@example.com', phone: '9811100001', cat: 'litigation', active: true };
const booking = { id: 'BK-1', mentorId: 'm1', student: 'Riya Shah', email: 'riya@example.com', slot: '2026-12-13@17', status: 'confirmed', createdAt: T0, pay: 'free' };
const COND = { status: 'confirmed', mentorId: 'm1', slot: booking.slot };
const toRiya = { email: booking.email, name: booking.student, role: 'student' };

async function mk(env = MAIL_ENV, store = memoryStore()) {
  const clock = { t: T0 };
  const make = () => createMail({ store, now: () => clock.t, env, settings: async () => ({}), MAIL_TICK: { at: 0 } });   // each call: another server instance
  await store.put('mentor', 'm1', asha); await store.put('booking', booking.id, booking);
  return { store, clock, make, ...make(), mails: () => store.all('mail') };
}

test('an email goes to Brevo with the sender, reply-to, recipient, subject and text', async () => {
  const m = await mk();
  await withMailApi(async calls => {
    await m.sendMail('student_link', toRiya, await m.mailCtx('BK-1'));
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(calls[0].init.method).toBe('POST');
    const h = new Headers(calls[0].init.headers);
    expect(h.get('api-key')).toBe(KEY); expect(h.get('content-type')).toBe('application/json');
    const [rec] = await m.mails();
    expect(calls[0].body).toEqual({
      sender: { name: 'Legiloom Academia', email: 'from@example.com' }, replyTo: { email: 'help@example.com' },
      to: [{ email: 'riya@example.com' }], subject: rec.subject, textContent: rec.body,
    });
    expect(rec.subject).toContain('Your session is confirmed'); expect(rec.status).toBe('sent');
  });
  expect(m.store.dump()).not.toContain(KEY);
});

for (const [name, env] of [
  ['demo mode', { ...MAIL_ENV, DEMO_MODE: 'true' }],
  ...['BREVO_API_KEY', 'MAIL_FROM_EMAIL', 'MAIL_REPLY_TO'].map(k => ['no ' + k, { ...MAIL_ENV, [k]: undefined }]),
]) {
  test(`${name}: emails are only recorded in the outbox, now and when due`, async () => {
    const m = await mk(env);
    await withMailApi(async calls => {
      await m.sendMail('student_link', toRiya, await m.mailCtx('BK-1'));
      await m.sendMail('student_reminder', toRiya, await m.mailCtx('BK-1'), { at: T0 + 1000, cond: COND });
      m.clock.t += 30000; await m.processMail();
      expect(calls).toHaveLength(0);
    });
    expect((await m.mails()).map(x => x.status)).toEqual(['sent', 'sent']);
  });
}

for (const [name, reply, why] of [
  ['Brevo refuses', () => new Response(JSON.stringify({ code: 'unauthorized', message: 'bad key ' + KEY }), { status: 401 }), 'email provider answered 401'],
  ['Brevo cannot be reached', () => { throw new TypeError('invalid header value ' + KEY); }, 'email provider could not be reached'],
]) {
  test(`${name}: the email is recorded as failed with a short reason, now and when due`, async () => {
    const m = await mk();
    await withMailApi(async () => {
      await m.sendMail('student_link', toRiya, await m.mailCtx('BK-1'));   // must not throw
      await m.sendMail('student_reminder', toRiya, await m.mailCtx('BK-1'), { at: T0 + 1000, cond: COND });
      m.clock.t += 30000; await m.processMail();
    }, reply);
    expect((await m.mails()).map(x => [x.status, x.why])).toEqual([['failed', why], ['failed', why]]);
    expect(m.store.dump()).not.toContain(KEY);
  });
}

test('a due reminder is sent once, even when two server instances check at the same time', async () => {
  const m = await mk(MAIL_ENV, memoryStore({ lag: true }));
  await withMailApi(async calls => {
    await m.sendMail('student_reminder', toRiya, await m.mailCtx('BK-1'), { at: T0 + 1000, cond: COND });
    expect(calls, 'nothing leaves before it is due').toHaveLength(0);
    m.clock.t += 30000;
    await Promise.all([m.make().processMail(), m.make().processMail()]);
    expect(calls).toHaveLength(1);
    expect(calls[0].body.textContent).toContain('starts in about 1 hour');
  });
  expect((await m.mails()).map(x => x.status)).toEqual(['sent']);
});

test('a reminder whose booking changed is cancelled, not sent', async () => {
  const m = await mk();
  await withMailApi(async calls => {
    await m.sendMail('student_reminder', toRiya, await m.mailCtx('BK-1'), { at: T0 + 1000, cond: COND });
    await m.store.put('booking', 'BK-1', { ...booking, status: 'cancelled' });
    m.clock.t += 30000; await m.processMail();
    expect(calls).toHaveLength(0);
  });
  expect((await m.mails())[0].status).toBe('cancelled');
});

test('over the daily limit an email is skipped, not sent', async () => {
  const m = await mk({ ...MAIL_ENV, MAIL_DAILY_CAP: '1' });
  await withMailApi(async calls => {
    for (let i = 0; i < 2; i++) await m.sendMail('student_link', toRiya, await m.mailCtx('BK-1'));
    expect(calls).toHaveLength(1);
  });
  expect((await m.mails()).map(x => x.status).sort()).toEqual(['sent', 'skipped']);
});

// ---- login codes ----
const SENT = { sent: true, message: "If this email is registered, we've sent a code." };
async function site(env, opts = {}) {
  const store = memoryStore(); const core = createCore({ store, env: { SESSION_PEPPER: 'test-only', ...env }, ...opts });
  await store.put('mentor', 'm1', asha); await store.put('staff', 's1', { id: 's1', name: 'Rahul Verma', email: 'rahul@example.com', phone: '9811100002', perms: [], active: true });
  return { store, call: (p, body) => core.handle('POST', p, body, '1.1.1.1') };
}

for (const [kind, email] of [['mentor', asha.email], ['team', 'rahul@example.com']]) {
  test(`${kind} login: the real email has the code; the reply, the store and the log never do`, async () => {
    const { store, call } = await site(MAIL_ENV); const seen = []; const real = { log: console.log, error: console.error, warn: console.warn };
    for (const k of Object.keys(real)) console[k] = (...a) => seen.push(a.join(' '));
    let code, reply, login;
    try {
      await withMailApi(async calls => {
        reply = await call(`/api/${kind}/otp`, { email });
        expect(calls).toHaveLength(1); expect(calls[0].body.to).toEqual([{ email }]);
        code = (calls[0].body.textContent.match(/login code is: (\d{6})\n/) || [])[1];
        expect(!!code, 'the real email has a 6-digit code').toBe(true);
        const [rec] = await store.all('mail');
        expect(rec.status).toBe('sent'); expect(rec.body).toContain('login code is: ••••••');
        expect(calls[0].body.textContent === rec.body.replace('••••••', code), 'otherwise the same text').toBe(true);
        expect(store.dump().includes(code), 'code found in the store').toBe(false);
        login = await call(`/api/${kind}/login`, { email, code });
      });
    } finally { Object.assign(console, real); }
    expect(reply).toEqual({ status: 200, data: { ...SENT, demoCode: undefined } });
    expect(login.status, 'the emailed code works').toBe(200);
    expect(store.dump()).not.toContain(KEY); expect(store.dump().includes(code)).toBe(false);
    expect(seen).toEqual([]);
  });
}

for (const k of ['BREVO_API_KEY', 'MAIL_FROM_EMAIL', 'MAIL_REPLY_TO']) {
  test(`outside demo mode without ${k} a code request answers 503 for every account and issues nothing`, async () => {
    const { store, call } = await site({ ...MAIL_ENV, [k]: '' });
    await withMailApi(async calls => {
      for (const kind of ['mentor', 'team']) for (const email of [asha.email, 'rahul@example.com', 'nobody@example.com']) {
        expect(await call(`/api/${kind}/otp`, { email })).toEqual({ status: 503, data: { error: 'Login codes cannot be emailed yet, so no code was sent.' } });
      }
      expect(calls).toHaveLength(0);
    });
    expect(store.count('otp') + store.count('mail')).toBe(0);
  });
}

// A slow or failed send would otherwise show that the account exists.
test('a code request answers before Brevo does, and the same when the send fails', async () => {
  const later = []; const { store, call } = await site(MAIL_ENV, { waitUntil: p => later.push(p) });
  let release; const held = new Promise(r => { release = r; });
  await withMailApi(async () => {
    const known = await call('/api/mentor/otp', { email: asha.email });
    expect(later).toHaveLength(1);
    expect(known).toEqual(await call('/api/mentor/otp', { email: 'nobody@example.com' }));
    release(); await Promise.all(later);
  }, async () => { await held; return new Response('{}', { status: 500 }); });
  expect((await store.all('mail')).map(x => [x.status, x.why])).toEqual([['failed', 'email provider answered 500']]);
});

// ---- the admin's Emails tab ----
test('the Emails tab shows a failed email as Failed, with its reason', async ({ page, context }) => {
  await signIn(context, { admin: await resetData() });
  await page.route('**/api/admin/data*', async r => {
    const res = await r.fetch(); const j = await res.json();
    j.mail = [{ ...j.mail[0], subject: 'A failed one', status: 'failed', why: 'email provider answered 401' }, ...j.mail.slice(1)];
    await r.fulfill({ response: res, json: j });
  });
  await page.goto('/#/admin');
  await page.click('[data-tab="mail"]');
  await page.click('[data-mf="failed"]');
  await expect(page.locator('[data-mail]')).toHaveCount(1);
  await expect(page.locator('[data-mail] .tag').first()).toContainText('Failed');
  await expect(page.locator('[data-mail]')).toContainText('email provider answered 401');
});
