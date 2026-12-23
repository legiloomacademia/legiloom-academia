// Health check: it asks the database, and answers before table setup, sample data and email.
import { test, expect } from '@playwright/test';
import { onRequest } from '../functions/api/[[path]].js';
import { onlyDesktop, MAIL_ENV } from './helpers.mjs';

onlyDesktop(test);

const DOWN = { ok: false, db: false, error: 'The service is not available right now.' };

// A D1 stand-in that records every statement. query: what each statement does when it runs.
function fakeDb(query = async () => null) {
  const prepared = [];
  const stmt = { bind: () => stmt, first: query, all: query, run: query };
  return { prepared, db: { prepare(sql) { prepared.push(sql); return stmt; }, batch: query } };
}

// One request to the Pages Function, with everything it writes to console.error.
async function call(env, path = '/api/health') {
  const logs = []; const args = []; const real = console.error;
  console.error = (...a) => { logs.push(a.join(' ')); args.push(a); };
  try {
    const r = await onRequest({ request: new Request('http://localhost' + path), env });
    return { status: r.status, body: await r.json(), logs, args };
  } finally { console.error = real; }
}

for (const env of [{}, { DEMO_MODE: 'true' }]) {
  const mode = env.DEMO_MODE ? 'demo mode' : 'live mode';

  test(`database up, ${mode}: 200 after SELECT 1 and nothing else`, async () => {
    const f = fakeDb();
    const r = await call({ ...env, DB: f.db });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, db: true, ai: false, calls: 'zoom', mail: env.DEMO_MODE ? 'outbox' : 'not configured', payments: env.DEMO_MODE ? 'demo' : 'not configured', maxMB: 10, accounts: env.DEMO_MODE ? 'demo' : 'not configured', demo: !!env.DEMO_MODE });
    expect(f.prepared).toEqual(['SELECT 1']);
    expect(r.logs).toEqual([]);
  });

  test(`query rejects, ${mode}: 503, the cause goes to the log only`, async () => {
    const boom = new Error('D1_ERROR: secret detail', { cause: new Error('socket closed') });
    const f = fakeDb(async () => { throw boom; });
    const r = await call({ ...env, DB: f.db });
    expect(r.status).toBe(503);
    expect(r.body).toEqual(DOWN);
    expect(f.prepared).toEqual(['SELECT 1']);
    expect(r.logs).toHaveLength(1);
    expect(r.logs[0]).toContain('D1_ERROR: secret detail');
    expect(r.args[0], 'the error itself, so the stack and cause reach the log').toContain(boom);
  });
}

for (const [name, env, mail] of [
  ['real sending configured', MAIL_ENV, 'brevo'],
  ['demo mode wins over the mail settings', { ...MAIL_ENV, DEMO_MODE: 'true' }, 'outbox'],
  ['no API key', { ...MAIL_ENV, BREVO_API_KEY: '' }, 'not configured'],
  ['no sender address', { ...MAIL_ENV, MAIL_FROM_EMAIL: '' }, 'not configured'],
  ['no reply-to address', { ...MAIL_ENV, MAIL_REPLY_TO: '' }, 'not configured'],
]) {
  test(`mail is "${mail}": ${name}`, async () => {
    const r = await call({ ...env, DB: fakeDb().db });
    expect(r.body.mail).toBe(mail);
    expect(JSON.stringify(r.body)).not.toContain(MAIL_ENV.BREVO_API_KEY);
  });
}

test('one trailing slash is the same health check', async () => {
  const f = fakeDb();
  const r = await call({ DB: f.db }, '/api/health/');
  expect(r.status).toBe(200);
  expect(r.body.db).toBe(true);
  expect(f.prepared).toEqual(['SELECT 1']);
});

test('prepare throws: 503', async () => {
  const r = await call({ DB: { prepare() { throw new Error('D1_ERROR: secret detail'); } } });
  expect(r.status).toBe(503);
  expect(r.body).toEqual(DOWN);
  expect(r.logs).toHaveLength(1);
  expect(r.logs[0]).toContain('D1_ERROR: secret detail');
});

test('query never settles: 503 after 3 seconds', async () => {
  const f = fakeDb(() => new Promise(() => {}));
  const t = Date.now();
  const r = await call({ DB: f.db });
  const ms = Date.now() - t;
  expect(ms).toBeGreaterThanOrEqual(2900);
  expect(ms).toBeLessThan(5000);
  expect(r.status).toBe(503);
  expect(r.body).toEqual(DOWN);
  expect(f.prepared).toEqual(['SELECT 1']);
  expect(r.logs).toHaveLength(1);
  expect(r.logs[0]).toContain('timed out');
});

for (const path of ['/api/health', '/api/mentors']) {
  test(`no DB binding, ${path}: 503, the setup hint goes to the log only`, async () => {
    const r = await call({}, path);
    expect(r.status).toBe(503);
    expect(r.body).toEqual(DOWN);
    expect(r.logs).toHaveLength(1);
    expect(r.logs[0]).toContain('add a D1 binding named DB');
  });
}

test('health reports the upload limit in force, which the page uses', async () => {
  expect((await call({ MAX_FILE_MB: '2', DB: fakeDb().db })).body.maxMB).toBe(2);
});
