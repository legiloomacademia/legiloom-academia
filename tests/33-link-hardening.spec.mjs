// Task 24B: a replaced student link stays dead under a race, and one shared IP cannot lock everyone out.
import { test, expect } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { demoToken } from '../functions/lib/seed.mjs';
import { memoryStore } from './memory-store.mjs';
import { cookieToken } from './helpers.mjs';

// A demo core on a memory store; lag makes parallel calls interleave like D1 over the network.
async function mk(opts = { lag: true }) {
  const store = memoryStore(opts); const core = createCore({ store, env: { DEMO_MODE: 'true', OTP_IP_LIMIT: '1000' } });
  const call = (m, p, b, t = '', ip = '1.1.1.1') => core.handle(m, p, b || {}, ip, { admin: t, mentor: t });
  await call('GET', '/api/mentors');   // seeds
  const owner = () => call('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' }).then(cookieToken);
  return { store, call, owner };
}
// Lookups come from their own IP, so the race's wrong-token misses cannot rate-limit them.
const lookup = (call, id, token) => call('POST', '/api/bookings/lookup', { id, token }, '', '7.7.7.7');
const wrong = 'x'.repeat(22);

test.describe('core', () => {
  test.skip(({ isMobile }) => isMobile, 'core-level: runs once, in the desktop project');

  test('(a) /room calls racing a link re-issue never bring the old token back (5 rounds)', async () => {
    for (let round = 1; round <= 5; round++) {
      const { call, owner } = await mk(); const old = demoToken('BK-2001'), own = await owner();
      const [reissue, ...rooms] = await Promise.all([
        call('POST', '/api/admin/bookings/BK-2001/access-link', {}, own),
        ...Array.from({ length: 20 }, () => call('POST', '/api/bookings/BK-2001/room', { token: old })),
      ]);
      expect(reissue.status, 'round ' + round).toBe(200);
      expect(rooms.some(r => r.status === 200), 'some /room call ran before the re-issue, so the stale write is real (round ' + round + ')').toBe(true);
      expect((await lookup(call, 'BK-2001', old)).status, 'old token, round ' + round).toBe(404);
      expect((await lookup(call, 'BK-2001', reissue.data.accessToken)).status, 'new token, round ' + round).toBe(200);
    }
  });

  test('(a) a failed pick racing a re-issue leaves the old token dead', async () => {
    const { store, call, owner } = await mk(); const old = demoToken('BK-2003'), own = await owner();
    const b = await store.get('booking', 'BK-2003');
    await store.slotRelease('BK-2003');   // the offered times go to someone else, so the pick fails
    for (const k of b.alts) expect(await store.slotClaim({ mentorId: b.mentorId, slot: k, bookingId: 'BK-OTHER', state: 'booked', expiresAt: null, now: Date.now() })).toBe(true);
    const [reissue, pick] = await Promise.all([
      call('POST', '/api/admin/bookings/BK-2003/access-link', {}, own),
      call('POST', '/api/bookings/BK-2003/pick', { token: old, slot: b.alts[0] }),
    ]);
    expect(pick.status, 'the pick fails (409 time taken, or 404 if the link was already replaced)').toBeGreaterThanOrEqual(400);
    expect(reissue.status).toBe(200);
    expect((await lookup(call, 'BK-2003', old)).status, 'old token').toBe(404);
    expect((await lookup(call, 'BK-2003', reissue.data.accessToken)).status, 'new token').toBe(200);
  });

  test('(a) the new access token appears nowhere in the stored data, and its hash sits in an access row', async () => {
    const { store, call, owner } = await mk({ lag: false }); const own = await owner(); let research;
    for (const [path, id, tbl] of [['bookings', 'BK-2001', 'booking'], ['research', 'RS-2001', 'research']]) {
      const r = await call('POST', `/api/admin/${path}/${id}/access-link`, {}, own);
      expect(r.status).toBe(200);
      expect(r.data.id).toBe(id);
      if (id === 'RS-2001') research = r.data.accessToken;
      expect(store.dump().includes(r.data.accessToken), id + ': raw token in the store').toBe(false);
      expect((await store.get('access', tbl + ':' + id)).tokHash, id + ': access row').toMatch(/^[0-9a-f]{64}$/);
    }
    expect((await call('POST', '/api/research/lookup', { id: 'RS-2001', token: demoToken('RS-2001') }, '', '7.7.7.7')).status, 'research: old token').toBe(404);
    expect((await call('POST', '/api/research/lookup', { id: 'RS-2001', token: research }, '', '7.7.7.7')).status, 'research: new token').toBe(200);
    const audit = (await store.all('audit')).map(a => JSON.stringify(a)).join('\n');
    expect(audit).toContain('BK-2001 access link replaced');
  });

  test('(a) the access-link route still 404s for a missing record and leaves other records alone', async () => {
    const { call, owner } = await mk({ lag: false }); const own = await owner();
    expect((await call('POST', '/api/admin/bookings/BK-9999/access-link', {}, own)).status).toBe(404);
    expect((await call('POST', '/api/admin/research/RS-9999/access-link', {}, own)).status).toBe(404);
    expect((await lookup(call, 'BK-2001', demoToken('BK-2001'))).status, 'untouched record').toBe(200);
  });

  test('(b) 50 wrong lookups on 50 unknown IDs all give the unknown-ID 404 and leave no rate row', async () => {
    const { store, call } = await mk({ lag: false });
    const base = await call('POST', '/api/bookings/lookup', { id: 'BK-9000', token: wrong }, '', '5.5.5.5');
    expect(base.status).toBe(404);
    for (let i = 0; i < 50; i++) {
      const id = 'BK-' + (9100 + i);
      const a = await call('POST', '/api/bookings/lookup', { id, token: wrong }, '', '5.5.5.5');
      const b = await call('POST', `/api/bookings/${i === 0 ? 'Z'.repeat(200) : id}/room`, { token: wrong }, '', '5.5.5.5');
      expect([a.status, b.status], 'miss ' + (i + 1)).toEqual([404, 404]);
      expect(a.data).toEqual(base.data); expect(b.data).toEqual(base.data);
    }
    expect(store.dump().includes('lookfail:'), 'rate rows for unknown IDs').toBe(false);
  });

  test('(b) the 11th wrong token for one ID is still 429 with the 404 body, and the rate keys hold no token', async () => {
    const { store, call } = await mk({ lag: false });
    const missing = await call('POST', '/api/bookings/lookup', { id: 'BK-9999', token: wrong }, '', '9.9.9.9');
    for (let i = 0; i < 10; i++) expect((await call('POST', '/api/bookings/lookup', { id: 'BK-2001', token: wrong }, '', '2.2.2.2')).status).toBe(404);
    const r = await call('POST', '/api/bookings/lookup', { id: 'BK-2001', token: wrong }, '', '2.2.2.2');
    expect(r.status).toBe(429);
    expect(r.data).toEqual(missing.data);
    expect(store.dump().includes(wrong), 'wrong token in the store').toBe(false);
  });
});
