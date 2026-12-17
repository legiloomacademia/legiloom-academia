// Slot grid and booking: which slots are open, taken or too soon. The slots table (store.slotClaim) picks one winner per time.
import { HOURS, BLOCKING } from '../../public/config.mjs';
import { DAY, nextDays, slotKey, slotMs, hourLabel, slotLabel } from '../../public/time.mjs';

export const HOLD_MS = 120000;   // a new booking holds its time this long while it is being written
// A weekly pattern as sent by a mentor or the admin: only real day-time keys ('1-18.5' = Monday 6:30 PM), each once.
const AVAIL_KEYS = new Set([0, 1, 2, 3, 4, 5, 6].flatMap(d => HOURS.map(h => d + '-' + h)));
export const cleanAvail = list => [...new Set(Array.isArray(list) ? list : [])].filter(k => AVAIL_KEYS.has(k));

export function createSlots({ store, now, bookings }) {
  // bookingId: the admin's grid for a new time of that booking. It starts 1 hour from now, the booking's own times count as free, and a paused or hidden mentor has one too.
  async function slotsFor(mentorId, bookingId) {
    const m = await store.get('mentor', mentorId); if (!m || (!bookingId && (m.active === false || m.hidden))) return null;   // hidden: approved, not yet activated
    const taken = await takenSet(mentorId, bookingId);
    const earliest = now() + (bookingId ? 3600000 : DAY); const av = new Set(m.avail || []);
    return (bookingId ? nextDays(now(), 7, 0) : nextDays(now(), 6, 1)).map(d => ({
      key: d.key, dow: d.dowLabel, label: d.label,
      slots: HOURS.map(h => { const k = slotKey(d.key, h); const state = slotMs(k) < earliest ? 'soon' : taken.has(k) ? 'taken' : !av.has(d.dow + '-' + h) ? 'closed' : 'open'; return { key: k, label: hourLabel(h), state }; })
    }));
  }
  const claim = async (mentorId, slot, bookingId, state, expiresAt) => !(await takenSet(mentorId, bookingId)).has(slot) && store.slotClaim({ mentorId, slot, bookingId, state, expiresAt, now: now() });
  const claimSlot = (mentorId, slot, bookingId, state = 'booked') => claim(mentorId, slot, bookingId, state, null);
  const holdSlot = (mentorId, slot, bookingId, ms = HOLD_MS) => claim(mentorId, slot, bookingId, 'held', now() + ms);
  // Claims the times in order as 'offered' to this booking until max are won; returns the ones won.
  async function offerSlots(mentorId, keys, bookingId, max) { const won = []; for (const k of keys) if (won.length < max && await claimSlot(mentorId, k, bookingId, 'offered')) won.push(k); return won; }
  // The slots table, plus what the booking documents say: a booking saved before the table existed has no row.
  // shortcut: reads every booking on each call; drop the document half once every live booking has a slot row (a later release).
  async function takenSet(mentorId, exceptId) {
    const set = new Set(await store.slotsTaken(mentorId, now(), exceptId));
    for (const b of await bookings()) {
      if (b.mentorId !== mentorId || b.id === exceptId) continue;
      if (BLOCKING.includes(b.status)) set.add(b.slot);
      if (b.status === 'repick') (b.alts || []).forEach(k => set.add(k));
    }
    return set;
  }
  async function altChoicesFor(mentorId, exceptSlot) {
    const taken = await takenSet(mentorId); const earliest = now() + DAY; const out = [];
    for (const d of nextDays(now(), 6, 1)) for (const h of HOURS) { const k = slotKey(d.key, h); if (slotMs(k) >= earliest && !taken.has(k) && k !== exceptSlot) out.push({ key: k, label: slotLabel(k) }); }
    return out.slice(0, 12);
  }
  async function isOpen(mentorId, key) { const days = await slotsFor(mentorId); if (!days) return false; for (const d of days) for (const s of d.slots) if (s.key === key) return s.state === 'open'; return false; }

  return { slotsFor, claimSlot, holdSlot, offerSlots, takenSet, altChoicesFor, isOpen };
}
