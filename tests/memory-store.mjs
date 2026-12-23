// In-memory store for core-level specs. Mirrors the D1 store in functions/lib/store.mjs.
// lag: random 1-5 ms delay per operation, like D1 over the network. replaceAll, swap, slotClaim and saveBooked: one atomic step each, like D1.
// Payments run on the real D1 statements instead: sqlite-d1.mjs.
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function memoryStore({ lag = false } = {}) {
  let data = {};
  let slots = {};   // 'mentorId|slot' -> { mentorId, slot, bookingId, state, expiresAt }
  const wait = () => (lag ? sleep(1 + Math.random() * 4) : undefined);
  const cp = o => JSON.parse(JSON.stringify(o));
  return {
    async ping() { await wait(); },
    async all(t) { await wait(); return Object.values(data[t] || {}).map(cp); },
    async prefix(t, p) { await wait(); return Object.entries(data[t] || {}).filter(([k]) => k.startsWith(p)).map(([, v]) => cp(v)); },
    async get(t, id) { await wait(); const v = (data[t] || {})[id]; return v ? cp(v) : null; },
    async put(t, id, o) { await wait(); (data[t] = data[t] || {})[id] = cp(o); },
    async putMany(rows) { for (let i = 0; i < rows.length; i += 10) { await wait(); rows.slice(i, i + 10).forEach(r => { (data[r[0]] = data[r[0]] || {})[r[1]] = cp(r[2]); }); } },
    async add(t, id, o) { await wait(); data[t] = data[t] || {}; if (data[t][id]) return false; data[t][id] = cp(o); return true; },
    async bump(t, id, max) { await wait(); const r = ((data[t] = data[t] || {})[id] = data[t][id] || { n: 0 }); if (r.n >= max) return false; r.n++; return true; },
    async swap(t, id, prev, next) { await wait(); if (JSON.stringify((data[t] || {})[id]) !== JSON.stringify(prev)) return false; data[t][id] = cp(next); return true; },
    async del(t, id) { await wait(); if (data[t]) delete data[t][id]; },
    async delPrefix(t, p) { await wait(); for (const k of Object.keys(data[t] || {})) if (k.startsWith(p)) delete data[t][k]; },
    async clear() { await wait(); data = {}; },
    count(t) { return Object.keys(data[t] || {}).length; },
    dump() { return JSON.stringify(data); },
    async replaceAll(rows, slotRows = []) {
      await wait(); const next = {}; rows.forEach(r => { (next[r[0]] = next[r[0]] || {})[r[1]] = cp(r[2]); }); data = next;
      slots = {}; slotRows.forEach(r => { slots[r.mentorId + '|' + r.slot] = { ...r, expiresAt: r.expiresAt ?? null }; });
    },
    async slotClaim({ mentorId, slot, bookingId, state, expiresAt, now }) {
      await wait(); const k = mentorId + '|' + slot; const cur = slots[k];
      if (cur && cur.bookingId !== bookingId && !(cur.state === 'held' && cur.expiresAt !== null && cur.expiresAt <= now)) return false;
      slots[k] = { mentorId, slot, bookingId, state, expiresAt: expiresAt ?? null }; return true;
    },
    async saveBooked(b, prev) {
      await wait(); const cur = slots[b.mentorId + '|' + b.slot];
      if (!cur || cur.bookingId !== b.id || (prev && JSON.stringify((data.booking || {})[b.id]) !== JSON.stringify(prev))) return false;
      cur.state = 'booked'; cur.expiresAt = null; (data.booking = data.booking || {})[b.id] = cp(b);
      for (const k in slots) if (slots[k].bookingId === b.id && slots[k] !== cur) delete slots[k];
      return true;
    },
    async slotRelease(bookingId, keep = [], state = '') { await wait(); const k2 = [].concat(keep); for (const k in slots) if (slots[k].bookingId === bookingId && !k2.includes(slots[k].slot) && (!state || slots[k].state === state)) delete slots[k]; },
    async slotsTaken(mentorId, now, exceptBookingId = '') {
      await wait();
      return Object.values(slots).filter(r => r.mentorId === mentorId && r.bookingId !== exceptBookingId && (r.state !== 'held' || r.expiresAt > now)).map(r => r.slot);
    },
  };
}
