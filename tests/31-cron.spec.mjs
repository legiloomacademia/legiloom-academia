// Task 27C: the scheduled reminder run, and the Worker that starts it. fetch and the clock are always stubbed, so no test sends anything.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { onRequest } from '../functions/api/[[path]].js';
import { createCore } from '../functions/lib/core.mjs';
import { createMail } from '../functions/lib/mail.mjs';
import { dateKey, istParts, slotMs } from '../public/time.mjs';
import worker from '../workers/cron/index.mjs';
import { memoryStore } from './memory-store.mjs';
import { onlyDesktop, MAIL_ENV, withMailApi, resetData, signIn } from './helpers.mjs';

onlyDesktop(test);

const MIN = 60000, HOUR = 60 * MIN;
const SECRET = 'cron-secret-test-only';
const ENV = { ...MAIL_ENV, SESSION_PEPPER: 'test-only', CRON_SECRET: SECRET };
const SLOT = '2026-12-13@17', S = slotMs(SLOT);
const asha = { id: 'm1', name: 'Asha Rao', email: 'asha@example.com', phone: '9811100001', cat: 'litigation', active: true };
const booking = { id: 'BK-1', mentorId: 'm1', student: 'Riya Shah', email: 'riya@example.com', slot: SLOT, status: 'confirmed', createdAt: S - 48 * HOUR, pay: 'free' };
const REFUSED = { status: 404, data: { error: 'Not found' } };
const NONE = { sent: 0, failed: 0, waiting: 0, skipped: 0, cancelled: 0 };

// A live site on a clock the test moves, with one booking confirmed a day before it starts. said: everything written to the console.
// cron(): one scheduled run. mails(event, id): what the site does when a booking changes. quota(n): n emails already counted that day.
async function site(fn, { env = ENV, reply, at = S - 24 * HOUR, b = booking, lag = false } = {}) {
  const store = memoryStore({ lag }), clock = { t: at }, realNow = Date.now; Date.now = () => clock.t;
  const said = [], real = { log: console.log, error: console.error, warn: console.warn };
  for (const k of Object.keys(real)) console[k] = (...a) => said.push(a.map(String).join(' '));
  const cron = (key = SECRET, method = 'POST') => createCore({ store, env }).handle(method, '/api/cron/mail', {}, '1.1.1.1', {}, key);
  const mails = (event, id) => createMail({ store, now: () => clock.t, env, settings: async () => ({}), MAIL_TICK: { at: 0 } }).bookingMails(event, id);
  const mail = async kind => (await store.all('mail')).find(m => m.kind === kind);
  const quota = n => store.put('mailcount', dateKey(istParts(clock.t)), { n });
  try {
    await store.put('mentor', 'm1', asha); await store.put('booking', b.id, b);
    await withMailApi(async calls => {
      await mails(b.status === 'await' ? 'booked' : 'confirmed', b.id); calls.length = 0;
      await fn({ store, clock, cron, mails, mail, calls, said, quota });
    }, reply);
  } finally { Date.now = realNow; Object.assign(console, real); }
}
const to = (calls, who) => calls.filter(c => c.body.to[0].email === who.email);

// ---- who may start a run ----
for (const [name, key, method, env] of [
  ['no secret', null, 'POST', ENV],
  ['an empty secret', '', 'POST', ENV],
  ['a wrong secret', 'cron-secret-test-onlY', 'POST', ENV],
  ['only the start of the secret', SECRET.slice(0, -1), 'POST', ENV],
  ['the right secret on a GET', SECRET, 'GET', ENV],
  ['a site with no CRON_SECRET, and none given', null, 'POST', { ...ENV, CRON_SECRET: undefined }],
  ['a site with an empty CRON_SECRET, and an empty one given', '', 'POST', { ...ENV, CRON_SECRET: '' }],
  ['a site with no CRON_SECRET, asked with the word undefined', 'undefined', 'POST', { ...ENV, CRON_SECRET: undefined }],
]) {
  test(`refused like an unknown address, and nothing is sent: ${name}`, async () => {
    await site(async ({ store, clock, cron, calls, said }) => {
      clock.t = S - HOUR; const before = store.dump();
      expect(await cron(key, method)).toEqual(REFUSED);
      expect(calls).toHaveLength(0); expect(store.dump()).toBe(before); expect(said).toEqual([]);
      expect(await createCore({ store: memoryStore(), env }).handle('POST', '/api/no-such-thing', {}, '1.1.1.1', {})).toEqual(REFUSED);
    }, { env });
  });
}

test('the Pages Function takes the secret from the x-cron-secret header only', async () => {
  const stmt = { bind: () => stmt, first: async () => null, all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 0 } }) };
  const env = { ...ENV, DB: { prepare: () => stmt, batch: async () => [] } };
  const post = (headers, query = '') => onRequest({ env, request: new Request('https://example.test/api/cron/mail' + query, { method: 'POST', headers, body: JSON.stringify({ 'x-cron-secret': SECRET }) }) });
  const ok = await post({ 'x-cron-secret': SECRET });
  expect(ok.status).toBe(200); expect(await ok.json()).toEqual({ ran: true, ...NONE });
  for (const [h, q] of [[{}], [{ authorization: 'Bearer ' + SECRET }], [{ cookie: 'x-cron-secret=' + SECRET }], [{}, '?x-cron-secret=' + SECRET]]) {
    const r = await post(h, q); expect(r.status).toBe(404); expect(await r.json()).toEqual(REFUSED.data);
  }
});

// ---- off switches ----
for (const [name, extra, why] of [
  ['demo mode', { DEMO_MODE: 'true' }, 'demo mode is on'],
  ...['BREVO_API_KEY', 'MAIL_FROM_EMAIL', 'MAIL_REPLY_TO'].map(k => ['no ' + k, { [k]: '' }, 'real email is not set up']),
]) {
  test(`${name}: a run does nothing and says why`, async () => {
    await site(async ({ store, clock, cron, calls }) => {
      clock.t = S - HOUR; const before = store.dump();
      expect(await cron()).toEqual({ status: 200, data: { ran: false, why } });
      expect(calls).toHaveLength(0); expect(store.dump()).toBe(before);
    }, { env: { ...ENV, ...extra } });
  });
}

// ---- when ----
test('the student reminder goes out 1 hour before the session, not a moment earlier, and once', async () => {
  await site(async ({ clock, cron, calls }) => {
    clock.t = S - HOUR - 1; await cron();
    expect(to(calls, booking)).toHaveLength(0);
    clock.t = S - HOUR;
    expect((await cron()).data).toEqual({ ran: true, ...NONE, sent: 1 });
    expect(to(calls, booking)).toHaveLength(1); expect(to(calls, booking)[0].body.textContent).toContain('starts in about 1 hour');
    expect((await cron()).data).toEqual({ ran: true, ...NONE });
    clock.t += 5 * MIN; await cron();
    expect(to(calls, booking)).toHaveLength(1);
  });
});

for (const [slot, at, when] of [['2026-12-13@17', slotMs('2026-12-13@08'), 'a 5 PM session: 8 AM'], ['2026-12-13@08', slotMs('2026-12-13@07'), 'an 8 AM session: 7 AM']]) {
  test(`the mentor's "session today" email, ${when}`, async () => {
    await site(async ({ clock, cron, calls }) => {
      clock.t = at - 1; await cron(); expect(to(calls, asha)).toHaveLength(0);
      clock.t = at; await cron(); expect(to(calls, asha)).toHaveLength(1);
      expect(to(calls, asha)[0].body.subject).toMatch(/^Today: session with/);
    }, { b: { ...booking, slot } });
  });
}

test('a run ignores the 20-second pause that visitors share', async () => {
  await site(async ({ clock, store, cron, calls }) => {
    clock.t = S - HOUR - 1; await createCore({ store, env: ENV }).handle('GET', '/api/mentors', {}, '1.1.1.1', {});   // a visitor, same server instance
    clock.t = S - HOUR; await cron();
    expect(to(calls, booking)).toHaveLength(1);
  });
});

for (const change of [{ status: 'cancelled' }, { slot: '2026-12-14@17' }]) {
  test(`no reminder when the booking changed: ${Object.keys(change)}`, async () => {
    await site(async ({ clock, store, cron, calls }) => {
      await store.put('booking', 'BK-1', { ...booking, ...change });
      clock.t = S - HOUR; expect((await cron()).data).toEqual({ ran: true, ...NONE, cancelled: 2 });
      expect(calls).toHaveLength(0);
    });
  });
}

test('a reminder is never sent once the session has started', async () => {
  await site(async ({ clock, cron, calls, mail }) => {
    clock.t = S; await cron();
    expect(calls).toHaveLength(0);
    for (const k of ['student_reminder', 'mentor_today']) expect(await mail(k)).toMatchObject({ status: 'cancelled', why: 'the session had already started' });
  });
});

test('a booking confirmed after its time gets no reminders', async () => {
  await site(async ({ mail }) => {
    expect(await mail('mentor_confirmed')).toBeTruthy(); expect(await mail('student_reminder')).toBeUndefined(); expect(await mail('mentor_today')).toBeUndefined();
  }, { at: S });
});

// ---- once ----
test('overlapping runs on several server instances send each reminder once', async () => {
  await site(async ({ clock, cron, calls }) => {
    clock.t = S - HOUR; await Promise.all([cron(), cron(), cron()]);
    expect(to(calls, booking)).toHaveLength(1); expect(to(calls, asha)).toHaveLength(1);
  }, { lag: true });
});

test('a failed send is recorded as failed and never tried again', async () => {
  await site(async ({ clock, cron, calls, mail }) => {
    clock.t = S - HOUR; expect((await cron()).data).toEqual({ ran: true, ...NONE, failed: 2 });
    for (let i = 0; i < 5; i++) { clock.t += 5 * MIN; await cron(); }
    expect(calls).toHaveLength(2);
    expect(await mail('student_reminder')).toMatchObject({ status: 'failed', why: 'email provider answered 500' });
  }, { reply: () => new Response('{}', { status: 500 }) });
});

test('a run that died after sending but before recording is marked failed later, not sent twice or left as scheduled', async () => {
  await site(async ({ clock, store, cron, calls }) => {
    clock.t = S - HOUR; const put = store.put;
    store.put = async (t, ...a) => { if (t === 'mail') throw new Error('D1 went away'); return put(t, ...a); };
    expect((await cron()).status).toBe(500); store.put = put;
    expect(calls).toHaveLength(1); const who = calls[0].body.to[0].email;
    const { id } = (await store.all('mail')).find(m => m.to === who && m.status === 'scheduled');
    clock.t += 5 * MIN; await cron();
    expect((await store.get('mail', id)).status, 'another run could still be sending it').toBe('scheduled');
    clock.t += 6 * MIN; await cron();
    expect(await store.get('mail', id)).toMatchObject({ status: 'failed', why: 'sending was interrupted, so it may not have arrived' });
    expect(calls.filter(c => c.body.to[0].email === who)).toHaveLength(1);
  });
});

test('one reminder that cannot be prepared does not stop the others, and the log names it without personal details', async () => {
  await site(async ({ clock, store, mails, cron, calls, said, mail }) => {
    await store.put('booking', 'BK-2', { ...booking, id: 'BK-2', student: 'Kabir Das', email: 'kabir@example.com' }); await mails('confirmed', 'BK-2'); calls.length = 0;
    const get = store.get; store.get = async (t, id) => { if (t === 'booking' && id === 'BK-1') throw new Error('bad row for riya@example.com'); return get(t, id); };
    clock.t = S - HOUR; await cron();
    expect(to(calls, { email: 'kabir@example.com' })).toHaveLength(1); expect(to(calls, booking)).toHaveLength(0);
    const bad = await mail('student_reminder'); expect(bad).toMatchObject({ bookingId: 'BK-1', status: 'failed', why: 'the email could not be prepared' });
    expect(said).toContain('Email not sent: ' + bad.id + ' student_reminder');
    expect(said.join('\n')).not.toMatch(/@example\.com|Riya|Asha|https?:/);
  });
});

// ---- the daily limit ----
const WAITING = 'waiting: the daily email limit for reminders is reached';

test('a reminder over the limit waits, says so, and goes out later the same day once there is room', async () => {
  await site(async ({ clock, cron, calls, mail, quota }) => {
    clock.t = S - HOUR; await quota(198);
    expect((await cron()).data).toEqual({ ran: true, ...NONE, waiting: 2 });
    expect(calls).toHaveLength(0);
    expect(await mail('student_reminder')).toMatchObject({ status: 'scheduled', at: S - HOUR, why: WAITING });
    await quota(197); clock.t += 5 * MIN;   // room for one
    expect((await cron()).data).toEqual({ ran: true, ...NONE, sent: 1, waiting: 1 });
    await quota(0); clock.t += 5 * MIN; await Promise.all([cron(), cron()]);
    expect(to(calls, booking)).toHaveLength(1); expect(to(calls, asha)).toHaveLength(1);
    const r = await mail('student_reminder'); expect(r.status).toBe('sent'); expect(r.why || '').toBe('');
  });
});

test('waiting uses up none of the limit, so the part kept for login codes stays whole', async () => {
  await site(async ({ clock, store, cron, quota }) => {
    clock.t = S - HOUR; await quota(198);
    for (let i = 0; i < 10; i++) { expect((await cron()).data.waiting).toBe(2); clock.t += 5 * MIN; }
    expect(await store.get('mailcount', '2026-12-13')).toEqual({ n: 198 });
  });
});

test('a waiting reminder is given up when the session starts', async () => {
  await site(async ({ clock, cron, calls, mail, quota }) => {
    clock.t = S - HOUR; await quota(198); await cron();
    clock.t = S; await quota(0); expect((await cron()).data).toEqual({ ran: true, ...NONE, skipped: 2 });
    expect(calls).toHaveLength(0);
    expect(await mail('student_reminder')).toMatchObject({ status: 'skipped', why: 'daily email limit reached' });
  });
});

test('a waiting reply reminder is given up at midnight in India, so old ones do not pile up on the mentor', async () => {
  const at = S - 48 * HOUR;
  await site(async ({ clock, cron, calls, mail, quota }) => {
    clock.t = at + 4 * HOUR; await quota(198); await cron();
    expect(await mail('mentor_pending')).toMatchObject({ status: 'scheduled', why: WAITING });
    clock.t = slotMs('2026-12-12@00'); await cron();
    expect(await mail('mentor_pending')).toMatchObject({ status: 'skipped', why: 'daily email limit reached' });
    expect(calls).toHaveLength(0);
  }, { at, b: { ...booking, status: 'await', createdAt: at } });
});

test('a booking confirmed inside its last hour while the limit is reached also waits', async () => {
  await site(async ({ clock, store, mails, cron, calls, mail, quota }) => {
    for (const m of await store.all('mail')) await store.del('mail', m.id);
    clock.t = S - 30 * MIN; await quota(198); await mails('confirmed', 'BK-1');
    expect(await mail('student_reminder')).toMatchObject({ status: 'scheduled', why: WAITING });
    calls.length = 0; await quota(0); clock.t += 5 * MIN; await cron();
    expect(to(calls, booking)).toHaveLength(1);
  });
});

test('the Emails tab shows a waiting reminder as On hold, with its reason', async ({ page, context }) => {
  await signIn(context, { admin: await resetData() });
  await page.route('**/api/admin/data*', async r => {
    const res = await r.fetch(); const j = await res.json();
    j.mail = [{ ...j.mail[0], status: 'scheduled', why: WAITING }, { ...j.mail[1], status: 'scheduled', why: '' }];
    await r.fulfill({ response: res, json: j });
  });
  await page.goto('/#/admin'); await page.click('[data-tab="mail"]'); await page.click('[data-mf="scheduled"]');
  await expect(page.locator('[data-mail]')).toHaveCount(2);
  await expect(page.locator('[data-mail]').first()).toContainText(WAITING);
  await expect(page.locator('[data-mail] .tag.t-wait')).toContainText([/^On hold/, /^Scheduled/]);
});

// ---- the Worker ----
const WENV = { SITE_URL: 'https://example.test/', CRON_SECRET: SECRET };
async function runWorker(env, answer) {
  const real = { fetch: globalThis.fetch, log: console.log }, seen = [], logs = [];
  globalThis.fetch = async (url, init) => { seen.push({ url: String(url), init }); return answer(); };
  console.log = (...a) => logs.push(a.join(' '));
  try { await worker.scheduled({ cron: '*/5 * * * *' }, env, {}); return { seen, logs, error: '' }; }
  catch (e) { return { seen, logs, error: e.message }; }
  finally { globalThis.fetch = real.fetch; console.log = real.log; }
}

test('the Worker posts the secret in a header to the site and logs the result', async () => {
  const r = await runWorker(WENV, () => Response.json({ ran: true, sent: 2 }));
  expect(r.error).toBe(''); expect(r.seen).toHaveLength(1);
  expect(r.seen[0].url).toBe('https://example.test/api/cron/mail');
  expect(r.seen[0].init).toMatchObject({ method: 'POST', redirect: 'manual', headers: { 'x-cron-secret': SECRET } });
  expect(r.logs).toEqual(['Reminder run: {"ran":true,"sent":2}']);
});

for (const status of [302, 404, 500]) {
  test(`the Worker fails the run when the site answers ${status}, without logging the answer`, async () => {
    const r = await runWorker(WENV, () => new Response('some page', { status }));
    expect(r.error).toBe('The site answered ' + status); expect(r.logs).toEqual([]);
  });
}

test('the Worker calls nothing when a setting is missing or the address is not https', async () => {
  for (const env of [{}, { ...WENV, CRON_SECRET: '' }, { ...WENV, SITE_URL: '' }, { ...WENV, SITE_URL: 'http://example.test' }]) {
    const r = await runWorker(env, () => Response.json({}));
    expect(r.seen).toHaveLength(0); expect(r.error).toBe('Set SITE_URL (starting with https://) and CRON_SECRET on this Worker');
  }
});

test('the Worker config: every 5 minutes, no public address, no values, no database', () => {
  const toml = fs.readFileSync('workers/cron/wrangler.toml', 'utf8');
  expect(toml.match(/crons = .*/g)).toEqual(['crons = ["*/5 * * * *"]']);
  expect(toml).toMatch(/^workers_dev = false$/m); expect(toml).toMatch(/^keep_vars = true$/m);
  expect(toml).not.toMatch(/\[vars\]|d1_databases|DEMO_MODE|mentor-demo|legiloom-prod|^routes?\b/m);
  expect(Object.keys(worker)).toEqual(['scheduled']);
});
