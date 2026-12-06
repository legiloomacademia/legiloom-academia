// Slot grid and booking: which slots are open, taken or too soon, and the one claim that stops double booking.
import { HOURS, BLOCKING } from '../../public/config.mjs';
import { DAY, nextDays, slotKey, slotMs, hourLabel, slotLabel } from '../../public/time.mjs';

export function createSlots({ store, now, bookings }) {
  async function slotsFor(mentorId) {
    const m = await store.get('mentor', mentorId); if (!m || m.active === false) return null;
    const taken = await takenSet(mentorId);
    const earliest = now() + DAY; const av = new Set(m.avail || []);
    return nextDays(now(), 6, 1).map(d => ({
      key: d.key, dow: d.dowLabel, label: d.label,
      slots: HOURS.map(h => { const k = slotKey(d.key, h); const state = slotMs(k) < earliest ? 'soon' : !av.has(d.dow + '-' + h) ? 'closed' : taken.has(k) ? 'taken' : 'open'; return { key: k, label: hourLabel(h), state }; })
    }));
  }
  async function claimSlot(mentorId, slot, bookingId) {
    const id = mentorId + '|' + slot;
    if ((await takenSet(mentorId, bookingId)).has(slot)) return false;
    if (await store.add('lock', id, { b: bookingId })) return true;
    const l = await store.get('lock', id); const holder = l && (await store.get('booking', l.b));
    if (!holder || holder.id === bookingId || holder.mentorId !== mentorId || holder.slot !== slot || !BLOCKING.includes(holder.status)) { await store.put('lock', id, { b: bookingId }); return true; }
    return false;
  }
  async function takenSet(mentorId, exceptId) {
    const set = new Set();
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

  return { slotsFor, claimSlot, takenSet, altChoicesFor, isOpen };
}
