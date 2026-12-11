// Task 26D: real email through Brevo. fetch is always stubbed, so no test sends anything.
import { test, expect } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { createMail } from '../functions/lib/mail.mjs';
import { createAuth } from '../functions/lib/auth.mjs';
import { memoryStore } from './memory-store.mjs';
import { onlyDesktop, MAIL_ENV, withMailApi, resetData, signIn, sessKey, DEMO_ENV } from './helpers.mjs';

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

for (const [name, env, status] of [
  ['demo mode', { ...MAIL_ENV, ...DEMO_ENV }, 'sent'],
  ...['BREVO_API_KEY', 'MAIL_FROM_EMAIL', 'MAIL_REPLY_TO'].map(k => ['no ' + k, { ...MAIL_ENV, [k]: undefined }, 'held']),
]) {
  test(`${name}: emails are only recorded in the outbox as ${status}, now and when due`, async () => {
    const m = await mk(env);
    await withMailApi(async calls => {
      await m.sendMail('student_link', toRiya, await m.mailCtx('BK-1'));
      await m.sendMail('student_reminder', toRiya, await m.mailCtx('BK-1'), { at: T0 + 1000, cond: COND });
      m.clock.t += 30000; await m.processMail();
      expect(calls).toHaveLength(0);
    });
    expect((await m.mails()).map(x => x.status)).toEqual([status, status]);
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
  return { store, call: (m, p, body, cookies) => core.handle(m, p, body || {}, '1.1.1.1', cookies) };
}

for (const [kind, email] of [['mentor', asha.email], ['team', 'rahul@example.com']]) {
  test(`${kind} login: the real email has the code; the reply, the store and the log never do`, async () => {
    const { store, call } = await site(MAIL_ENV); const seen = []; const real = { log: console.log, error: console.error, warn: console.warn };
    for (const k of Object.keys(real)) console[k] = (...a) => seen.push(a.join(' '));
    let code, reply, login;
    try {
      await withMailApi(async calls => {
        reply = await call('POST', `/api/${kind}/otp`, { email });
        expect(calls).toHaveLength(1); expect(calls[0].body.to).toEqual([{ email }]);
        code = (calls[0].body.textContent.match(/login code is: (\d{6})\n/) || [])[1];
        expect(!!code, 'the real email has a 6-digit code').toBe(true);
        const [rec] = await store.all('mail');
        expect(rec.status).toBe('sent'); expect(rec.body).toContain('login code is: ••••••');
        expect(calls[0].body.textContent === rec.body.replace('••••••', code), 'otherwise the same text').toBe(true);
        expect(store.dump().includes(code), 'code found in the store').toBe(false);
        login = await call('POST', `/api/${kind}/login`, { email, code });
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
        expect(await call('POST', `/api/${kind}/otp`, { email })).toEqual({ status: 503, data: { error: 'Login codes cannot be emailed yet, so no code was sent.' } });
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
    const known = await call('POST', '/api/mentor/otp', { email: asha.email });
    expect(later).toHaveLength(1);
    expect(known).toEqual(await call('POST', '/api/mentor/otp', { email: 'nobody@example.com' }));
    release(); await Promise.all(later);
  }, async () => { await held; return new Response('{}', { status: 500 }); });
  expect((await store.all('mail')).map(x => [x.status, x.why])).toEqual([['failed', 'email provider answered 500']]);
});

// ---- access links ----
const FROM_FIRST = what => `use the link from the first email we sent you about this ${what}. If we have sent you a newer link since then, use that one. Cannot find it? Reply to this email and we will send you a new one.`;
const paper = { id: 'RS-1', name: 'Riya Shah', email: 'riya@example.com', phone: '9800000001', title: 'Consent notices', fee: 149, pay: 'paid', status: 'received', createdAt: T0, dueAt: T0, result: { plag: 4, ai: 2 } };
const TOKEN = 'tok-test-only_123';

// A paper saved before titles were cleaned can still hold line breaks.
test('the emails about a paid paper show its title on one line and short', async () => {
  const m = await mk(); const r = { ...paper, title: 'Consent\r\n\r\nnotices\u2028in\u0000India ' + 'and more '.repeat(20) };
  for (const kind of ['research_paid', 'research_refund_started', 'research_refund', 'research_result']) {
    const shown = m.compose(kind, { r }).body.match(/"([^"]*)"/)[1];
    expect(shown, kind).toMatch(/^Consent notices in India and more .*…$/); expect(shown.length, kind).toBeLessThanOrEqual(80);
    expect(m.compose(kind, { r: paper }).body, kind).toContain('"Consent notices"');
  }
});
test('only the paid and new-link emails carry a link; the others point to the first email, with no masked link', async () => {
  const m = await mk(); const c = { ...(await m.mailCtx('BK-1')), r: paper };
  for (const kind of ['student_paid', 'student_newlink']) expect(m.compose(kind, { ...c, token: TOKEN }).body, kind).toContain('/#track?id=BK-1&t=' + TOKEN + '\n');
  for (const kind of ['research_paid', 'research_newlink']) expect(m.compose(kind, { ...c, token: TOKEN }).body, kind).toContain('/#track?id=RS-1&t=' + TOKEN + '\n');
  for (const kind of ['student_link', 'student_reminder', 'student_newtimes', 'research_result']) {
    const body = m.compose(kind, { ...c, token: TOKEN }).body;   // even if a token were passed
    expect(body, kind).toContain(FROM_FIRST(kind === 'research_result' ? 'paper' : 'booking'));
    expect(body, kind).not.toMatch(/••|#track|tok-test/);
  }
  // a resend, or a payment the admin confirms by hand: there is no token at that moment
  for (const [kind, what] of [['student_paid', 'booking'], ['research_paid', 'paper']]) {
    expect(m.compose(kind, c).body, kind).toContain(FROM_FIRST(what)); expect(m.compose(kind, c).body, kind).not.toMatch(/••|#track/);
  }
});

// A live site with an owner session, one paid booking and one paper. said: everything written to the console.
async function linkSite(fn, reply) {
  const env = { ...MAIL_ENV, SITE_URL: 'https://example.test' }, { store, call } = await site(env);
  await store.put('sess', sessKey('own'), { role: 'owner', sub: 'x', exp: Date.now() + 1e6 });
  const rec = { ...paper }; await createAuth({ store, now: Date.now, pepper: 'test-only' }).grantAccess(rec); await store.put('research', rec.id, rec);
  // Production takes no booking until payments exist, so this one is stored directly and its first emails go out as the booking route sends them.
  const b = { ...booking, status: 'await', pay: 'paid', amount: 349, duration: 20, createdAt: Date.now() }, accessToken = await createAuth({ store, now: Date.now, pepper: 'test-only' }).grantAccess(b); await store.put('booking', b.id, b);
  const { bookingMails } = createMail({ store, now: Date.now, env, settings: async () => ({}), MAIL_TICK: { at: 0 } });
  const said = [], real = { log: console.log, error: console.error, warn: console.warn };
  for (const k of Object.keys(real)) console[k] = (...a) => said.push(a.join(' '));
  try {
    await withMailApi(async calls => {
      await bookingMails('booked', b.id, accessToken);
      await fn({ store, call, calls, booked: { id: b.id, accessToken }, own: { admin: 'own' } });
    }, reply);
  } finally { Object.assign(console, real); }
  expect(said).toEqual([]);
}
const linkIn = text => (text.match(/https:\/\/example\.test\/#track\?id=(\S+?)&t=(\S+)/) || []).slice(1);
const noTrace = (store, token) => expect(store.dump().includes(token), 'token found in the store (outbox and audit log included)').toBe(false);

test('a new booking: the delivered email has the working link, the outbox copy is masked', async () => {
  await linkSite(async ({ store, call, calls, booked }) => {
    const mine = calls.filter(c => c.body.to[0].email === 'riya@example.com');
    expect(mine).toHaveLength(1);
    const [id, token] = linkIn(mine[0].body.textContent);
    expect(token === booked.accessToken, 'the link has the booking\'s token').toBe(true);
    expect((await call('POST', '/api/bookings/lookup', { id, token })).status).toBe(200);
    expect((await store.all('mail')).find(m => m.kind === 'student_paid').body).toContain(`/#track?id=${id}&t=••••••`);
    expect(calls.filter(c => c !== mine[0]).some(c => c.body.textContent.includes(token)), 'token in the mentor\'s email').toBe(false);
    noTrace(store, token);
  });
});

for (const [path, kind, lookup] of [['bookings', 'student_newlink', '/api/bookings/lookup'], ['research', 'research_newlink', '/api/research/lookup']]) {
  test(`Replace student link, ${path}: the student is emailed the new working link, and it is stored nowhere`, async () => {
    await linkSite(async ({ store, call, calls, booked, own }) => {
      const id = path === 'bookings' ? booked.id : 'RS-1'; calls.length = 0;
      const r = await call('POST', `/api/admin/${path}/${id}/access-link`, {}, own);
      expect(r.status).toBe(200); expect(r.data.mail).toBe('sent');
      expect(calls).toHaveLength(1); expect(calls[0].body.to).toEqual([{ email: 'riya@example.com' }]);
      const [sentId, token] = linkIn(calls[0].body.textContent);
      expect(sentId).toBe(id); expect(token === r.data.accessToken, 'the link has the new token').toBe(true);
      expect((await call('POST', lookup, { id, token })).status).toBe(200);
      expect((await store.all('mail')).find(m => m.kind === kind).body).toContain(`/#track?id=${id}&t=••••••`);
      noTrace(store, token);
    });
  });
}

test('Replace student link when the email fails: the admin still gets the link and is told', async () => {
  await linkSite(async ({ store, call, booked, own }) => {
    const r = await call('POST', `/api/admin/bookings/${booked.id}/access-link`, {}, own);
    expect(r.status).toBe(200); expect(r.data.mail).toBe('failed'); expect(!!r.data.accessToken).toBe(true);
    noTrace(store, r.data.accessToken);
  }, () => new Response('{}', { status: 500 }));
});

test('a retried research payment emails the link the student already holds', async () => {
  // Payments exist only in demo mode, so this reads the outbox: a masked link there means the delivered copy has the real one.
  const { store, call } = await site(DEMO_ENV); await call('GET', '/api/mentors');
  const rec = { ...paper, pay: 'failed', status: 'unpaid' };
  const token = await createAuth({ store, now: Date.now, pepper: 'test-only' }).grantAccess(rec); await store.put('research', rec.id, rec);
  expect((await call('POST', '/api/research/retry', { id: rec.id, token })).status).toBe(200);
  expect((await store.all('mail')).find(m => m.bookingId === 'RS-1').body).toContain('/#track?id=RS-1&t=••••••');
  noTrace(store, token);
});

for (const [mail, said] of [['sent', 'New link emailed to the student. The old one no longer works.'], ['failed', 'New link ready, but the email was not sent. Copy the link and send it yourself. The old one no longer works.']]) {
  test(`the page tells the admin when the new link email is ${mail}`, async ({ page, context }) => {
    await signIn(context, { admin: await resetData() });
    await page.route('**/api/health', async r => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...(await res.json()), mail: 'brevo' } }); });
    await page.route('**/access-link', async r => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...(await res.json()), mail } }); });
    await page.goto('/#/admin');
    await page.click('button:has-text("BK-2001"), tr:has-text("BK-2001"), .m-card:has-text("BK-2001")');
    await page.click('[data-t="a-newlink"]');
    await expect(page.getByText(said, { exact: true })).toBeVisible();
  });
}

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
