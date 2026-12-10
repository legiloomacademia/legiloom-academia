// Student routes: book a session, look it up, pick a new slot, chat, open the room, leave feedback.
import { DAY } from '../../../public/time.mjs';
import { consentOf } from '../consent.mjs';
import { rnd, digits, clean, num, maskContact, network } from '../util.mjs';
import { mentorFees } from '../bookings.mjs';
import { validateForm, normPhone, txt } from '../../../public/validate.mjs';

export async function handle(ctx, req) {
  const { store, now, DEMO, NO_PAY, PEPPER, ok, err, badFields, limit, take, audit, openWithToken, grantAccess, checkFile, saveFile, newId, msgsFor, studentView, isOpen, holdSlot, bookingMails } = ctx;
  // One reply for an unknown ID, a missing, wrong or another booking's token, and too many misses, so none tells the caller anything.
  const NO_LINK = 'That link did not work. It may be wrong or replaced by a newer one.';
  const TAKEN = 'That slot was just taken or is less than 24 hours away. Please pick another.';
  const { method, seg, body, ip } = req;
  const p0 = seg[0], p1 = seg[1], p2 = seg[2], p3 = seg[3];
    if (p0 === 'bookings' && !p1 && method === 'POST') {
      const m = await store.get('mentor', body.mentorId); if (!m || m.active === false) return err(400, 'Pick a mentor');
      const fe = validateForm('booking', body); if (Object.keys(fe).length) return badFields(fe);
      const phone = normPhone(body.phone); const name = clean(body.name, 80).replace(/\s+/g, ' ');
      if (!body.agree) return err(400, 'Please accept the privacy note and terms.');
      const duration = Number(body.duration); const amount = mentorFees(m)['p' + duration];
      const free = amount === 0;
      if (!DEMO) return err(503, NO_PAY);   // every session is paid, so a fee of 0 opens nothing
      if (!PEPPER) return err(503, 'Booking is not set up yet.');   // the access token is hashed with SESSION_PEPPER
      let paper = null;
      if (free && body.paper && body.paper.data) { const c = checkFile(body.paper, 'paper'); if (c.error) return err(400, c.error); paper = c.file; }
      if (!(await isOpen(m.id, body.slot))) return err(409, TAKEN);
      if (free && !(await take('book-net:' + network(ip), 10, DAY))) return err(429, 'Too many free bookings from your network today. Please try again tomorrow.');
      if (!(await limit('book:' + phone, 25, DAY))) return err(429, 'Too many booking attempts from this number today.');
      const fail = !free && !!body.simulateFail;
      const bid = await newId('booking', 'seq', 'BK-', 1042);
      if (!fail && !(await holdSlot(m.id, body.slot, bid))) { await store.del('booking', bid); return err(409, TAKEN); }
      const b = { id: bid, mentorId: m.id, duration, amount, student: name, phone, email: clean(body.email, 120).toLowerCase(), college: clean(body.college, 120), degree: clean(body.degree, 40), sem: clean(body.sem, 20), lang: clean(body.lang, 20), doubt: clean(body.doubt, 600), challenge: clean(body.challenge, 600),
        slot: body.slot, pay: free ? 'free' : fail ? 'failed' : 'paid', status: fail ? 'none' : 'await', createdAt: now(), order: free ? '' : 'order_' + rnd(14), pid: free || fail ? '' : 'pay_' + rnd(14), utr: free ? '' : digits(12), alts: [], pin: digits(4), calls: [] };
      Object.assign(b, consentOf(body, b.createdAt));
      const accessToken = await grantAccess(b);
      if (paper) b.paper = await saveFile(paper, { type: 'booking', id: bid });
      if (fail) await store.put('booking', b.id, b);
      // the hold ran out and someone else took the time while this booking was being written
      else if (!(await store.saveBooked(b))) { await store.del('booking', bid); return err(409, TAKEN); }
      if (!fail) await bookingMails('booked', b.id, accessToken);
      return ok({ booking: await studentView(b), accessToken });   // the token leaves only here and in the student's first email
    }
    if (p0 === 'bookings' && p1 === 'lookup' && method === 'POST') {
      const { doc: b, status } = await openWithToken('booking', clean(body.id, 20).toUpperCase(), body.token, ip);
      if (!b) return err(status, NO_LINK);
      return ok({ booking: await studentView(b) });
    }
    if (p0 === 'bookings' && p1 && p2) {
      const { doc: b, status } = await openWithToken('booking', clean(p1, 20).toUpperCase(), body.token, ip);
      if (!b) return err(status, NO_LINK);
      if (p2 === 'pick' && method === 'POST') {
        if (b.status !== 'repick' || !(b.alts || []).includes(body.slot)) return err(400, 'That slot is no longer offered.');
        const picked = { ...b, slot: body.slot, status: 'confirmed', alts: [] };
        // saveBooked books the picked time, writes the booking and frees the other offered times in one write
        if (!(await holdSlot(b.mentorId, body.slot, b.id)) || !(await store.saveBooked(picked))) { b.alts = b.alts.filter(k => k !== body.slot); await store.put('booking', b.id, b); return err(409, 'Sorry, that time was just taken. Please pick another of the offered slots.'); }
        await audit(b.student, b.id + ' picked a new slot');
        await bookingMails('confirmed', b.id);
        return ok({ booking: await studentView(picked) });
      }
      if (p2 === 'msgs' && method === 'POST') return ok({ messages: await msgsFor(b.id, Number(body.since) || 0), status: b.status });
      if (p2 === 'msg' && method === 'POST') {
        const text = maskContact(clean(body.text, 600)); if (text.length < 1) return err(400, 'Type a message first.');
        if (['none', 'cancelled'].includes(b.status)) return err(400, 'Chat opens once the booking is confirmed.');
        if (!(await limit('msg:' + b.id, 60, DAY))) return err(429, 'Too many messages today.');
        await store.put('msg', b.id + ':' + now() + ':' + rnd(3), { b: b.id, from: 'student', text, at: now() });
        return ok({ booking: await studentView(b), masked: text !== clean(body.text, 600) });
      }
      if (p2 === 'room' && method === 'POST') {
        if (b.status === 'done') return err(400, 'This session is over, so the Zoom link is closed.');
        if (b.status !== 'confirmed') return err(400, 'The session link opens once your mentor confirms the session.');
        if (!(b.link && b.link.url)) return err(400, 'Your mentor has not added the Zoom link yet. It will appear here before the session.');
        b.calls = (b.calls || []).concat([{ by: 'student', at: now(), via: 'zoom' }]).slice(-20); await store.put('booking', b.id, b);
        await audit(b.student, b.id + ' opened the Zoom link');
        return ok({ mode: 'link', url: b.link.url });
      }
      if (p2 === 'feedback' && method === 'POST') {
        if (b.status !== 'done') return err(400, 'Feedback opens after the session is completed.');
        const rating = num(body.rating, 1, 5); if (!rating || rating !== Math.round(rating)) return err(400, 'Choose a rating from 1 to 5 stars.');
        if (txt(body.text).length > 800) return err(400, 'Keep your comment under 800 characters.');
        const held = body.held === 'no' ? 'no' : 'yes';
        await store.put('feedback', b.id, { bookingId: b.id, mentorId: b.mentorId, rating, text: clean(body.text, 800), held, at: now() });
        await audit(b.student, b.id + ' left ' + rating + '-star feedback');
        return ok({ booking: await studentView(b) });
      }
      return err(404, 'Not found');
    }
  return null;
}
