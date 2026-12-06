// One winner per slot: the slots table decides who gets a time, in one statement.
// Store rules run against both the real D1 SQL (node:sqlite behind a small D1 shim) and the in-memory store.
import { test, expect } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { createCore, HOURS } from '../functions/lib/core.mjs';
import { d1Store } from '../functions/lib/store.mjs';
import { createSlots } from '../functions/lib/slots.mjs';
import { onlyDesktop, api, resetData, firstOpenSlot, student } from './helpers.mjs';
import { memoryStore } from './memory-store.mjs';

onlyDesktop(test);

// Just enough of the D1 API for d1Store: prepare/bind/run/first/all, and batch as one transaction.
function d1(db) {
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  return {
    prepare: sql => stmt(sql),
    async batch(list) {
      db.exec('BEGIN');
      try { const out = []; for (const s of list) out.push(await s.run()); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}
// d1Store creates its tables once per isolate, so every D1 case shares one database, emptied per test.
const sqlite = d1(new DatabaseSync(':memory:'));
const STORES = {
  d1: async () => { const s = d1Store(sqlite); await s.init(); await s.replaceAll([], []); return s; },
  memory: async () => memoryStore(),
};
const claim = (s, bookingId, x) => s.slotClaim({ mentorId: 'm1', slot: '2026-12-20@10', bookingId, state: 'held', expiresAt: 1000, now: 0, ...x });
const doc = id => ({ id, mentorId: 'm1', slot: '2026-12-20@10', status: 'await' });
const real = async s => (await s.all('booking')).filter(b => !b.reserved);

for (const [kind, make] of Object.entries(STORES)) {
  test(`${kind}: an unexpired hold blocks others; at its expiry another booking takes it over`, async () => {
    const s = await make();
    expect(await claim(s, 'BK-1')).toBe(true);
    expect(await claim(s, 'BK-2', { now: 999 })).toBe(false);
    expect(await s.slotsTaken('m1', 999)).toEqual(['2026-12-20@10']);
    expect(await s.slotsTaken('m1', 1000)).toEqual([]);
    expect(await claim(s, 'BK-2', { now: 1000, expiresAt: 5000 })).toBe(true);
    expect(await s.slotsTaken('m1', 1000)).toEqual(['2026-12-20@10']);
    expect(await s.slotsTaken('m1', 1000, 'BK-2')).toEqual([]);
  });

  test(`${kind}: the same booking may claim twice; a booked row is never taken over`, async () => {
    const s = await make();
    expect(await claim(s, 'BK-1')).toBe(true);
    expect(await claim(s, 'BK-1')).toBe(true);
    expect(await s.saveBooked(doc('BK-1'))).toBe(true);
    expect((await s.get('booking', 'BK-1')).status).toBe('await');
    expect(await claim(s, 'BK-2', { now: 1e15 })).toBe(false);
    expect(await claim(s, 'BK-2', { now: 1e15, state: 'booked', expiresAt: null })).toBe(false);
    expect(await s.slotsTaken('m1', 1e15)).toEqual(['2026-12-20@10']);
  });

  test(`${kind}: saveBooked after another booking took the expired hold returns false and writes nothing`, async () => {
    const s = await make();
    await claim(s, 'BK-1');
    expect(await claim(s, 'BK-2', { now: 1000, expiresAt: 5000 })).toBe(true);
    expect(await s.saveBooked(doc('BK-1'))).toBe(false);
    expect(await s.get('booking', 'BK-1')).toBeNull();
    expect(await s.saveBooked(doc('BK-2'))).toBe(true);
    expect((await real(s)).map(b => b.id)).toEqual(['BK-2']);
  });

  test(`${kind}: slotRelease frees a booking's rows, except the one it keeps`, async () => {
    const s = await make();
    await claim(s, 'BK-1', { slot: '2026-12-20@10', state: 'offered', expiresAt: null });
    await claim(s, 'BK-1', { slot: '2026-12-20@12', state: 'offered', expiresAt: null });
    await claim(s, 'BK-2', { slot: '2026-12-20@15', state: 'booked', expiresAt: null });
    await s.slotRelease('BK-1', '2026-12-20@12');
    expect((await s.slotsTaken('m1', 0)).sort()).toEqual(['2026-12-20@12', '2026-12-20@15']);
    await s.slotRelease('BK-1');
    expect(await s.slotsTaken('m1', 0)).toEqual(['2026-12-20@15']);
  });

  test(`${kind}: replaceAll swaps documents and slot rows together`, async () => {
    const s = await make();
    await claim(s, 'BK-9', { slot: '2026-12-21@10' });
    await s.replaceAll([['booking', 'BK-1', doc('BK-1')]], [{ mentorId: 'm1', slot: '2026-12-20@10', bookingId: 'BK-1', state: 'booked', expiresAt: null }]);
    expect(await s.slotsTaken('m1', 0)).toEqual(['2026-12-20@10']);
    expect((await real(s)).map(b => b.id)).toEqual(['BK-1']);
  });
}

// ---- the booking route ----
const asha = { id: 'm7', name: 'Asha Rao', email: 'asha@example.com', phone: '9811100001', cat: 'research', active: true, avail: [0, 1, 2, 3, 4, 5, 6].flatMap(d => HOURS.map(h => d + '-' + h)) };
const form = (slot, phone) => ({ name: 'Ananya Verma', phone, email: 'ananya@example.com', college: 'ILS Law College, Pune', degree: 'BA LLB', sem: '7', lang: 'English',
  doubt: 'How should I prepare for my first court internship?', challenge: '', duration: 20, agree: true, mentorId: 'm7', slot });

test('crash test: a failed save leaves no booking, and the slot frees up after 120 seconds', async () => {
  const store = memoryStore(); await store.put('mentor', 'm7', asha);
  const core = createCore({ store, env: {} });
  const call = body => core.handle('POST', '/api/bookings', body, '', '1.1.1.1');
  const slot = (await core.handle('GET', '/api/slots', { mentor: 'm7' }, '', '1.1.1.1')).data.days.flatMap(d => d.slots).find(s => s.state === 'open').key;
  const save = store.saveBooked;
  store.saveBooked = async () => { throw new Error('worker died mid-save'); };
  expect((await call(form(slot, '9800000001'))).status).toBe(500);
  store.saveBooked = save;
  expect(await real(store)).toEqual([]);
  expect((await call(form(slot, '9800000002'))).status).toBe(409);
  const clock = Date.now;
  try {
    const t = clock(); Date.now = () => t + 120000;
    const r = await call(form(slot, '9800000003'));
    expect(r.status).toBe(200);
  } finally { Date.now = clock; }
  expect((await real(store)).map(b => b.phone)).toEqual(['9800000003']);
});

const phones = Array.from({ length: 50 }, (_, i) => '98222' + String(10000 + i).slice(1) + '0');
const oneWinner = codes => {
  expect(codes.filter(c => c === 200).length, codes.join(',')).toBe(1);
  expect(codes.filter(c => c === 409).length, codes.join(',')).toBe(49);
};

test('50 students book one slot at once over HTTP: one 200, 49 × 409, one booking', async () => {
  const own = await resetData();
  const slot = await firstOpenSlot('m4');
  oneWinner((await Promise.all(phones.map(phone => api('POST', '/api/bookings', student({ mentorId: 'm4', slot, phone }))))).map(r => r.status));
  // the sample data may already hold a declined booking on this time, so count only these 50 students
  const list = (await api('GET', '/api/admin/data', null, own)).data.bookings.filter(b => b.mentorId === 'm4' && b.slot === slot && phones.includes(b.phone));
  expect(list.length).toBe(1);
});

test('50 students book one slot at once, interleaved like D1 over the network: one booking', async () => {
  for (let round = 1; round <= 10; round++) {
    const store = memoryStore({ lag: true }); await store.put('mentor', 'm7', asha);
    const core = createCore({ store, env: {} });
    const slot = (await core.handle('GET', '/api/slots', { mentor: 'm7' }, '', '1.1.1.1')).data.days.flatMap(d => d.slots).find(s => s.state === 'open').key;
    oneWinner((await Promise.all(phones.map(p => core.handle('POST', '/api/bookings', form(slot, p), '', '1.1.1.1')))).map(r => r.status));
    expect((await real(store)).length, 'round ' + round).toBe(1);
  }
});

test('a claim whose booking is not saved yet still blocks everyone else', async () => {
  const store = memoryStore(); const t = Date.UTC(2026, 11, 5, 6);
  const { claimSlot } = createSlots({ store, now: () => t, bookings: async () => real(store) });
  await store.add('booking', 'BK-1', { reserved: true, createdAt: t });
  expect(await claimSlot('m1', '2026-12-13@17', 'BK-1')).toBe(true);
  expect(await claimSlot('m1', '2026-12-13@17', 'BK-2')).toBe(false);
});
