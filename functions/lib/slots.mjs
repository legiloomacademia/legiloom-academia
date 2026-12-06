// Slot grid and booking: which slots are open, taken or too soon. The slots table (store.slotClaim) picks one winner per time.
import { HOURS } from '../../public/config.mjs';
import { DAY, nextDays, slotKey, slotMs, hourLabel, slotLabel } from '../../public/time.mjs';

export const HOLD_MS = 120000;   // a new booking holds its time this long while it is being written

export function createSlots({ store, now }) {
  async function slotsFor(mentorId) {
    const m = await store.get('mentor', mentorId); if (!m || m.active === false) return null;
    const taken = await takenSet(mentorId);
    const earliest = now() + DAY; const av = new Set(m.avail || []);
    return nextDays(now(), 6, 1).map(d => ({
      key: d.key, dow: d.dowLabel, label: d.label,
      slots: HOURS.map(h => { const k = slotKey(d.key, h); const state = slotMs(k) < earliest ? 'soon' : !av.has(d.dow + '-' + h) ? 'closed' : taken.has(k) ? 'taken' : 'open'; return { key: k, label: hourLabel(h), state }; })
    }));
  }
  const claimSlot = (mentorId, slot, bookingId) => store.slotClaim({ mentorId, slot, bookingId, state: 'booked', expiresAt: null, now: now() });
  const holdSlot = (mentorId, slot, bookingId) => store.slotClaim({ mentorId, slot, bookingId, state: 'held', expiresAt: now() + HOLD_MS, now: now() });
  async function takenSet(mentorId, exceptId) { return new Set(await store.slotsTaken(mentorId, now(), exceptId)); }
  async function altChoicesFor(mentorId, exceptSlot) {
    const taken = await takenSet(mentorId); const earliest = now() + DAY; const out = [];
    for (const d of nextDays(now(), 6, 1)) for (const h of HOURS) { const k = slotKey(d.key, h); if (slotMs(k) >= earliest && !taken.has(k) && k !== exceptSlot) out.push({ key: k, label: slotLabel(k) }); }
    return out.slice(0, 12);
  }
  async function isOpen(mentorId, key) { const days = await slotsFor(mentorId); if (!days) return false; for (const d of days) for (const s of d.slots) if (s.key === key) return s.state === 'open'; return false; }

  return { slotsFor, claimSlot, holdSlot, takenSet, altChoicesFor, isOpen };
}
