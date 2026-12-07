// Task 27D: Gemini receives only the redacted question, and nothing from Gemini's errors comes back out.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import * as aiMod from '../functions/lib/ai.mjs';
import { createCore } from '../functions/lib/core.mjs';
import { memoryStore } from './memory-store.mjs';
import { onlyDesktop, cookieToken } from './helpers.mjs';

onlyDesktop(test);

const KEY = 'AIza-test-only';
const Q = 'I am Asha Rao, asha.rao@example.com, 98111 00001, +91-9811100001, booking BK-2001, see https://x.test/a. How do I prepare for CLAT?';
const GOOD = { candidates: [{ content: { parts: [{ text: JSON.stringify({ category: 'clat', summary: 'Read daily.', steps: ['Take mocks.'], mentor: 'A mentor helps.' }) }] } }] };

// Replaces fetch with a spy for one call. reply(url, init) returns { status, body }.
async function withFetch(reply, fn) {
  const real = globalThis.fetch; const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const r = reply(String(url), init);
    return new Response(JSON.stringify(r.body), { status: r.status });
  };
  try { await fn(calls); } finally { globalThis.fetch = real; }
}
const mkCore = (env = {}, store = memoryStore()) => {
  const core = createCore({ store, env, ai: aiMod.geminiClient(KEY) });
  return { store, call: (m, p, b, t = '') => core.handle(m, p, b || {}, '1.1.1.1', { admin: t, mentor: t }) };
};

test('the one request to Gemini carries only the redacted question', async () => {
  await withFetch(() => ({ status: 200, body: GOOD }), async calls => {
    const { call } = mkCore();
    const r = await call('POST', '/api/guide', { q: Q });
    expect(r.status).toBe(200);
    expect(calls).toHaveLength(1);
    const body = JSON.parse(calls[0].init.body);
    expect(Object.keys(body).sort()).toEqual(['contents', 'generationConfig', 'systemInstruction']);
    expect(body.contents).toHaveLength(1);
    expect(body.contents[0].role).toBe('user');
    expect(body.contents[0].parts).toHaveLength(1);
    const sent = body.contents[0].parts[0].text;
    expect(sent).toBe(aiMod.redactForAi(Q));
    for (const s of ['asha.rao@example.com', '9811100001', '98111 00001', 'BK-2001', 'https://x.test']) expect(sent, s).not.toContain(s);
    expect(sent).toContain('How do I prepare for CLAT?');
    // Nothing identifying anywhere in the payload, system prompt included.
    const all = calls[0].init.body;
    for (const s of ['asha.rao', '9811100001', 'BK-2001', 'x.test']) expect(all, s).not.toContain(s);
  });
});

test('redactForAi replaces emails, numbers, ids and links', () => {
  expect(aiMod.redactForAi('mail a.b@x.in or call +91 98111 00001, 9811100001, ref bk-12 RS-7 see http://x.test/a?b=1 end'))
    .toBe('mail [email] or call [number], [number], ref [id] [id] see [link] end');
  expect(aiMod.redactForAi('3rd year, 2 internships')).toBe('3rd year, 2 internships');
});

test('no booking, login or token detail ever reaches Gemini, and the prompt never changes', async () => {
  const store = memoryStore();
  const bk = { id: 'BK-2001', student: 'Asha Rao', email: 'asha.rao@example.com', phone: '9811100001', college: 'ILS Law College, Pune', slot: '2026-12-13@17', token: 'tok-secret-abc', mentorId: 'm1', status: 'confirmed', at: 1 };
  await store.put('booking', bk.id, bk);
  await withFetch(() => ({ status: 200, body: GOOD }), async calls => {
    const { call } = mkCore({ DEMO_MODE: 'true' }, store);
    const admin = cookieToken(await call('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' }));
    expect(admin).toBeTruthy();
    const mo = await call('POST', '/api/mentor/otp', { phone: '9811100001' });
    const mentor = mo.data.demoCode ? cookieToken(await call('POST', '/api/mentor/login', { phone: '9811100001', code: mo.data.demoCode })) : 'mentor-token';
    for (const t of [admin, mentor, bk.token, '']) await call('POST', '/api/guide', { q: 'How do I prepare for CLAT in my third year?' }, t);
    expect(calls.length).toBeGreaterThanOrEqual(4);
    const secrets = [bk.student, bk.email, bk.phone, bk.college, bk.id, bk.token, bk.slot, admin, mentor].filter(Boolean);
    for (const c of calls) for (const s of secrets) expect(c.init.body, s).not.toContain(s);
    const sys = new Set(calls.map(c => JSON.stringify(JSON.parse(c.init.body).systemInstruction)));
    expect(sys.size).toBe(1);
  });
});

test('only content-type and the key header are sent, and the url has no query string', async () => {
  await withFetch(() => ({ status: 200, body: GOOD }), async calls => {
    await mkCore().call('POST', '/api/guide', { q: 'How do I prepare for CLAT in my third year?' });
    expect(Object.keys(calls[0].init.headers).sort()).toEqual(['content-type', 'x-goog-api-key']);
    expect(calls[0].url).not.toContain('?');
  });
});

test('an upstream failure leaks no upstream text, key or project id', async () => {
  const logs = []; const real = {};
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) { real[k] = console[k]; console[k] = (...a) => logs.push(a.map(String).join(' ')); }
  let r;
  try {
    await withFetch(() => ({ status: 400, body: { error: { message: 'API key AIza-test-only invalid for project p-123' } } }), async () => {
      r = await mkCore().call('POST', '/api/guide', { q: Q });
    });
  } finally { Object.assign(console, real); }
  expect(r.status).toBe(200);
  expect(r.data.source).toBe('demo');
  expect(r.data.aiStatus).toMatch(/^[\w.-]+:\d{3}( [\w.-]+:\d{3})*$/);
  expect(JSON.stringify(r.data)).not.toMatch(/AIza|p-123/);
  const seen = logs.join('\n');
  for (const s of ['asha.rao', '9811100001', 'BK-2001', 'AIza', 'p-123']) expect(seen, s).not.toContain(s);
});

test('a short question is refused without echoing it', async () => {
  await withFetch(() => ({ status: 200, body: GOOD }), async calls => {
    const r = await mkCore().call('POST', '/api/guide', { q: 'secret@x.in' });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.data)).not.toContain('secret@x.in');
    expect(calls).toHaveLength(0);
  });
});

test('the page tells students what not to type', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  expect(html).toContain("Don't include your name, phone number, email or college. Your question is sent to Google's Gemini to write the answer.");
});
