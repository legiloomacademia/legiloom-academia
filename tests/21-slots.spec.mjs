// One winner per slot: the slots table decides who gets a time, in one statement.
// Store rules run against both the real D1 SQL (node:sqlite behind a small D1 shim) and the in-memory store.
import { test, expect } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { createCore, HOURS } from '../functions/lib/core.mjs';
import { d1Store } from '../functions/lib/store.mjs';
import { createSlots } from '../functions/lib/slots.mjs';
import { onlyDesktop, api, resetData, firstOpenSlot, student, sessKey, DEMO_ENV, SEEDED, studentAuth } from './helpers.mjs';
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
  test(`${kind}: bump counts up to its limit and no further`, async () => {
    const s = await make();
    expect([await s.bump('rate', 'k', 2), await s.bump('rate', 'k', 2), await s.bump('rate', 'k', 2)]).toEqual([true, true, false]);
    expect(await s.get('rate', 'k')).toEqual({ n: 2 });
    expect(await s.bump('rate', 'k', 3)).toBe(true);
    expect(await s.bump('rate', 'other', 1)).toBe(true);
  });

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

  test(`${kind}: saveBooked moves the booking to its one time and frees its other rows in the same write`, async () => {
    const s = await make();
    await claim(s, 'BK-1', { slot: '2026-12-20@10', state: 'offered', expiresAt: null });
    await claim(s, 'BK-1', { slot: '2026-12-20@12', state: 'offered', expiresAt: null });
    await claim(s, 'BK-1', { mentorId: 'm2', slot: '2026-12-20@12', state: 'booked', expiresAt: null });
    await claim(s, 'BK-2', { slot: '2026-12-20@15', state: 'booked', expiresAt: null });
    expect(await s.saveBooked({ ...doc('BK-1'), slot: '2026-12-20@12' })).toBe(true);
    expect((await s.slotsTaken('m1', 0)).sort()).toEqual(['2026-12-20@12', '2026-12-20@15']);
    expect(await s.slotsTaken('m2', 0)).toEqual([]);
    // a lost hold frees nothing
    expect(await s.saveBooked({ ...doc('BK-3'), slot: '2026-12-20@15' })).toBe(false);
    expect((await s.slotsTaken('m1', 0)).sort()).toEqual(['2026-12-20@12', '2026-12-20@15']);
  });

  test(`${kind}: slotRelease can keep a list of times`, async () => {
    const s = await make();
    for (const h of [10, 12, 15]) await claim(s, 'BK-1', { slot: '2026-12-20@' + h, state: 'offered', expiresAt: null });
    await s.slotRelease('BK-1', ['2026-12-20@10', '2026-12-20@15']);
    expect((await s.slotsTaken('m1', 0)).sort()).toEqual(['2026-12-20@10', '2026-12-20@15']);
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
  doubt: 'How should I prepare for my first court internship?', challenge: '', duration: 20, agree: true, adult: true, mentorId: 'm7', slot });

test('crash test: a failed save leaves no booking, and the slot frees up after 120 seconds', async () => {
  const store = memoryStore(); await store.put(...SEEDED); await store.put('mentor', 'm7', asha);
  const core = createCore({ store, env: { ...DEMO_ENV, SESSION_PEPPER: 'test-only-pepper' } });
  const call = body => core.handle('POST', '/api/bookings', body, '1.1.1.1', {}, undefined, studentAuth('POST', '/api/bookings'));
  const slot = (await core.handle('GET', '/api/slots', { mentor: 'm7' }, '1.1.1.1')).data.days.flatMap(d => d.slots).find(s => s.state === 'open').key;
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
    const store = memoryStore({ lag: true }); await store.put(...SEEDED); await store.put('mentor', 'm7', asha);
    const core = createCore({ store, env: { ...DEMO_ENV, SESSION_PEPPER: 'test-only-pepper' } });
    const slot = (await core.handle('GET', '/api/slots', { mentor: 'm7' }, '1.1.1.1')).data.days.flatMap(d => d.slots).find(s => s.state === 'open').key;
    oneWinner((await Promise.all(phones.map((p, i) => core.handle('POST', '/api/bookings', form(slot, p), '10.0.0.' + i, {}, undefined, studentAuth('POST', '/api/bookings'))))).map(r => r.status));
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

// ---- Task 19: the slot follows the booking through decline, pick, refund, reassign and verify ----
// Three free mentors with the same hours, an owner session and a session for Asha (m7).
async function desk() {
  const store = memoryStore(); await store.put(...SEEDED);
  for (const [id, name] of [['m7', 'Asha Rao'], ['m8', 'Bina Shah'], ['m9', 'Kiran Iyer']]) await store.put('mentor', id, { ...asha, id, name, email: id + '@example.com' });
  const exp = Date.now() + 400 * 86400000;
  for (const [tok, role, sub] of [['own', 'owner', 'x'], ['tm7', 'mentor', 'm7']]) await store.put('sess', sessKey(tok), { role, sub, exp });
  const core = createCore({ store, env: { ...DEMO_ENV, SESSION_PEPPER: 'test-only-pepper' } });
  const call = (method, path, body, tok = '') => core.handle(method, path, body, '1.1.1.1', { admin: tok, mentor: tok }, undefined, studentAuth(method, path));
  const grid = async mentor => (await call('GET', '/api/slots', { mentor })).data.days.flatMap(d => d.slots);
  let n = 0;
  return {
    store, call,
    open: (await grid('m7')).filter(s => s.state === 'open').map(s => s.key),
    stateOf: async (slot, mentor = 'm7') => (await grid(mentor)).find(s => s.key === slot).state,
    async book(slot, mentorId = 'm7') { const phone = '97' + String(10000000 + n++); const r = await call('POST', '/api/bookings', { ...form(slot, phone), mentorId }); return { ...r, phone, token: r.data.accessToken, id: r.data.booking && r.data.booking.id }; },
    decline: (id, alts) => call('POST', `/api/mentor/bookings/${id}/action`, { action: 'decline', alts }, 'tm7'),
    admin: (id, body) => call('POST', `/api/admin/bookings/${id}/action`, body, 'own'),
    edit: async (id, x) => store.put('booking', id, { ...(await store.get('booking', id)), ...x }),
  };
}
const later = async (ms, fn) => { const clock = Date.now; const t = clock(); try { Date.now = () => t + ms; return await fn(); } finally { Date.now = clock; } };
// A booking document written straight to the store, with no slot row: older data, or a failed payment (which never holds a time).
let seq = 0;
const putBooking = async (d, slot, x) => { const id = 'BK-' + (700 + seq++); await d.store.put('booking', id, { id, mentorId: 'm7', slot, duration: 20, student: 'Old Booking', phone: '9700099999', email: 'old@example.com', createdAt: Date.now(), alts: [], calls: [], ...x }); return { id }; };
const failedPayment = (d, slot) => putBooking(d, slot, { pay: 'failed', status: 'none', amount: 199, utr: '123456789012' });

test('declining claims the offered times and frees the declined one; another student gets 409 on an offered time', async () => {
  const d = await desk(); const [S, A, B] = d.open;
  const b = await d.book(S);
  expect((await d.decline(b.id, [A, B])).status).toBe(200);
  expect((await d.book(A)).status).toBe(409);
  expect(await d.stateOf(B)).toBe('taken');
  expect(await d.stateOf(S)).toBe('open');
});

test('an offered time lost to someone else is dropped; fewer than 2 left answers 400 and changes nothing', async () => {
  const d = await desk(); const [S, A, B, C, S2, E, F] = d.open;
  const b = await d.book(S); await d.book(B);
  expect((await d.decline(b.id, [A, B, C])).status).toBe(200);
  expect((await d.store.get('booking', b.id)).alts).toEqual([A, C]);
  // E is held by a booking still being written, but this read of the table missed it: the claim must still lose
  const b2 = await d.book(S2);
  expect(await d.store.slotClaim({ mentorId: 'm7', slot: E, bookingId: 'BK-X', state: 'held', expiresAt: Date.now() + 60000, now: Date.now() })).toBe(true);
  const taken = d.store.slotsTaken; d.store.slotsTaken = async () => [];
  const r = await d.decline(b2.id, [F, E]);
  d.store.slotsTaken = taken;
  expect(r.status).toBe(400);
  const after = await d.store.get('booking', b2.id);
  expect([after.status, after.alts]).toEqual(['await', []]);
  expect(await d.stateOf(F)).toBe('open');
  expect(await d.stateOf(S2)).toBe('taken');
});

test('picking an offered time books it and frees the other offered times and the original', async () => {
  const d = await desk(); const [S, A, B] = d.open;
  const b = await d.book(S); await d.decline(b.id, [A, B]);
  const r = await d.call('POST', `/api/bookings/${b.id}/pick`, { token: b.token, slot: A });
  expect(r.status).toBe(200);
  expect(r.data.booking.status).toBe('confirmed');
  expect(await d.store.slotsTaken('m7', Date.now())).toEqual([A]);
  expect([await d.stateOf(S), await d.stateOf(B)]).toEqual(['open', 'open']);
});

test('a refund frees the time for a new booking', async () => {
  const d = await desk(); const [S] = d.open;
  const b = await d.book(S); await d.edit(b.id, { pay: 'paid', amount: 199 });
  expect((await d.admin(b.id, { action: 'refund' })).status).toBe(200);
  expect((await d.book(S)).status).toBe(200);
});

test('reassign claims the new mentor\'s time, then frees the old one; a failed claim leaves the old one held', async () => {
  const d = await desk(); const [S] = d.open;
  const b = await d.book(S); await d.book(S, 'm8');
  expect((await d.admin(b.id, { action: 'reassign', mentorId: 'm8' })).status).toBe(409);
  expect((await d.store.get('booking', b.id)).mentorId).toBe('m7');
  expect(await d.stateOf(S)).toBe('taken');
  expect((await d.admin(b.id, { action: 'reassign', mentorId: 'm9' })).status).toBe(200);
  expect([await d.stateOf(S), await d.stateOf(S, 'm9')]).toEqual(['open', 'taken']);
  expect(await d.store.slotsTaken('m7', Date.now())).toEqual([]);
});

test('reassign writes the time and the booking together: a crash keeps the old booking and frees the new time after 120 s', async () => {
  const d = await desk(); const [S] = d.open;
  const b = await d.book(S);
  const save = d.store.saveBooked; d.store.saveBooked = async () => { throw new Error('worker died mid-save'); };
  expect((await d.admin(b.id, { action: 'reassign', mentorId: 'm9' })).status).toBe(500);
  d.store.saveBooked = save;
  expect((await d.store.get('booking', b.id)).mentorId).toBe('m7');
  expect(await d.stateOf(S)).toBe('taken');
  expect(await later(120000, () => d.stateOf(S, 'm9'))).toBe('open');
});

test('verify writes the time and the booking together: a crash leaves the payment unsettled and frees the time after 120 s', async () => {
  const d = await desk(); const [V] = d.open;
  const b = await failedPayment(d, V);
  const save = d.store.saveBooked; d.store.saveBooked = async () => { throw new Error('worker died mid-save'); };
  expect((await d.admin(b.id, { action: 'verify', proof: 'UPI matched' })).status).toBe(500);
  d.store.saveBooked = save;
  expect((await d.store.get('booking', b.id)).pay).toBe('failed');
  expect(await later(120000, () => d.stateOf(V))).toBe('open');
  expect((await d.admin(b.id, { action: 'verify', proof: 'UPI matched' })).status).toBe(200);
  expect((await d.store.get('booking', b.id)).status).toBe('await');
  expect(await d.stateOf(V)).toBe('taken');
});

test('verifying a failed payment whose time is gone claims its 4 new times as offered', async () => {
  const d = await desk(); const [V] = d.open;
  const b = await failedPayment(d, V); await d.book(V);
  expect((await d.admin(b.id, { action: 'verify', proof: 'UPI matched' })).status).toBe(200);
  const after = await d.store.get('booking', b.id);
  expect(after.status).toBe('repick');
  expect(after.alts.length).toBe(4);
  for (const k of after.alts) expect(await d.stateOf(k)).toBe('taken');
  expect((await d.book(after.alts[0])).status).toBe(409);
});

test('a waiting or confirmed booking with no slot row still blocks its time', async () => {
  const d = await desk(); const [L, M] = d.open;
  await putBooking(d, L, { status: 'confirmed', pay: 'free', amount: 0 });
  await putBooking(d, M, { status: 'await', pay: 'free', amount: 0 });
  expect([await d.stateOf(L), await d.stateOf(M)]).toEqual(['taken', 'taken']);
  expect((await d.book(L)).status).toBe(409);
  const other = await d.book(L, 'm8');
  expect((await d.admin(other.id, { action: 'reassign', mentorId: 'm7' })).status).toBe(409);
  const failed = await failedPayment(d, M);
  expect((await d.admin(failed.id, { action: 'verify', proof: 'UPI matched' })).status).toBe(200);
  expect((await d.store.get('booking', failed.id)).status).toBe('repick');
});
