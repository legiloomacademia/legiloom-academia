// Student routes: book a session, look it up, pick a new slot, chat, open the room, leave feedback.
import { DAY, slotMs } from '../../../public/time.mjs';
import { consentOf } from '../consent.mjs';
import { rnd, digits, clean, oneLine, num, maskContact, network } from '../util.mjs';
import { CHANGED, mentorFees, catsOf } from '../bookings.mjs';
import { FULL, PAY_HOLD_MS, paidFields, paymentStatus } from '../payments.mjs';
import { owns } from '../accounts.mjs';
import { validateForm, normPhone, txt } from '../../../public/validate.mjs';

export async function handle(ctx, req) {
  const savePhone = async (id, phone) => { const a = await ctx.store.get('account', id); if (a && phone && a.phone !== phone) { a.phone = phone; await ctx.store.put('account', id, a); } };
  const { store, now, NO_PAY, payments, PEPPER, ok, err, badFields, limit, take, audit, openWithToken, grantAccess, checkFile, saveFile, dropFile, newId, msgsFor, studentView, isOpen, claimSlot, holdSlot, bookingMails, sendMail, mailCtx, later, ADMIN_EMAIL, signedIn, writerOf, offersPassed } = ctx;
  // One reply for an unknown ID, a missing, wrong or another booking's token, and too many misses, so none tells the caller anything.
  const NO_LINK = 'That link did not work. It may be wrong or replaced by a newer one.';
  const NO_ORDER = 'We could not start the payment. Nothing was charged. Please try again in a minute.';
  const TAKEN = 'That slot was just taken or is less than 24 hours away. Please pick another.';
  const { method, seg, ip } = req; let { body } = req;
  const p0 = seg[0], p1 = seg[1], p2 = seg[2], p3 = seg[3];
    if (p0 === 'bookings' && !p1 && method === 'POST') {
      const s = await writerOf(req); if (!s.account) return err(s.status, s.error);
      body = { ...body, email: s.account.email };   // the address Clerk verified, never the one typed
      const m = await store.get('mentor', body.mentorId); if (!m || m.active === false || m.hidden) return err(400, 'Pick a mentor');
      const fe = validateForm('booking', body); if (Object.keys(fe).length) return badFields(fe);
      const phone = normPhone(body.phone); const name = oneLine(body.name, 80);
      if (!body.agree) return err(400, 'Please accept the privacy note and terms.');
      const duration = Number(body.duration); const amount = mentorFees(m)['p' + duration];
      const free = amount === 0;
      if (payments.mode === 'off') return err(503, NO_PAY);
      if (free && payments.real) return err(400, 'This mentor cannot be booked yet. Please pick another.');   // every session is paid; the owner has not set this fee
      if (!PEPPER) return err(503, 'Booking is not set up yet.');   // the access token is hashed with SESSION_PEPPER
      let paper = null;
      if ((free || catsOf(m).includes('research')) && body.paper && body.paper.data) { const c = checkFile(body.paper, 'paper'); if (c.error) return err(400, c.error); paper = c.file; }
      if (!(await isOpen(m.id, body.slot))) return err(409, TAKEN);
      if (free && !(await take('book-net:' + network(ip), 10, DAY))) return err(429, 'Too many free bookings from your network today. Please try again tomorrow.');
      // an unpaid request holds a time for 10 minutes, so one network cannot fill a mentor's week
      if (payments.real && !(await take('pay-net:' + network(ip), 30, DAY))) return err(429, 'Too many bookings were started from your network today. Please try again tomorrow.');
      if (payments.real && !(await take('pay-acct:' + s.account.id, 10, DAY))) return err(429, 'Too many bookings were started from your account today. Please try again tomorrow.');
      if (!(await limit('book:' + phone, 25, DAY))) return err(429, 'Too many booking attempts from this number today.');
      const fail = payments.mode === 'demo' && !free && !!body.simulateFail;
      const bid = await newId('booking', 'seq', 'BK-', 1042);
      if (!fail && !(await holdSlot(m.id, body.slot, bid, payments.real ? PAY_HOLD_MS : undefined))) { await store.del('booking', bid); return err(409, TAKEN); }
      const b = { id: bid, mentorId: m.id, duration, amount, student: name, phone, email: clean(body.email, 120).toLowerCase(), college: oneLine(body.college, 120), degree: clean(body.degree, 40), sem: clean(body.sem, 20), lang: clean(body.lang, 20), doubt: clean(body.doubt, 600), challenge: clean(body.challenge, 600),
        slot: body.slot, pay: free ? 'free' : fail ? 'failed' : 'paid', status: fail ? 'none' : 'await', createdAt: now(), account: s.account.id, order: free ? '' : 'order_' + rnd(14), pid: free || fail ? '' : 'pay_' + rnd(14), utr: free ? '' : digits(12), alts: [], pin: digits(4), calls: [] };
      Object.assign(b, consentOf(body, b.createdAt));
      if (paper && fail) b.fileRemoved = paper.name;   // an unpaid record that has ended keeps no file
      else if (paper) {
        b.paper = await saveFile(paper, { type: 'booking', id: bid }, payments.real);
        if (!b.paper) { await store.slotRelease(bid); await store.del('booking', bid); return err(503, FULL); }
      }
      let order;
      if (payments.real) {
        Object.assign(b, { status: 'none', order: '', pid: '', utr: '' });
        order = await payments.open('booking', b);
        if (!order) { if (b.paper) await dropFile(b.paper.id); await store.slotRelease(bid); await store.del('booking', bid); return err(502, NO_ORDER); }
      } else Object.assign(b, fail ? { payment_status: 'failed' } : paidFields('booking', b, b.createdAt));
      const accessToken = await grantAccess(b);
      if (fail || order) await store.put('booking', b.id, b);
      // the hold ran out and someone else took the time while this booking was being written
      else if (!(await store.saveBooked(b))) { if (b.paper) await dropFile(b.paper.id); await store.del('booking', bid); return err(409, TAKEN); }
      if (!fail && !order) await bookingMails('booked', b.id, accessToken);   // with Razorpay the first email waits for the payment
      await savePhone(s.account.id, phone);
      return ok({ booking: await studentView(b), accessToken, order });   // the token leaves only here and in the student's first email
    }
    if (p0 === 'bookings' && p1 === 'lookup' && method === 'POST') {
      const { doc: b, status } = await openWithToken('booking', clean(body.id, 20).toUpperCase(), body.token, ip, await signedIn(req));
      if (!b) return err(status, NO_LINK);
      return ok({ booking: await studentView(await offersPassed(b)) });
    }
    if (p0 === 'bookings' && p1 && p2) {
      // A payment retry needs the signed-in account that made the booking; the token alone is not enough.
      const s = p2 === 'retry' ? await writerOf(req) : null; if (s && !s.account) return err(s.status, s.error);
      const { doc: b, status } = await openWithToken('booking', clean(p1, 20).toUpperCase(), body.token, ip, s ? s.account : await signedIn(req));
      if (!b || (s && !owns(s.account, b))) return err(b ? 404 : status, NO_LINK);
      if (p2 === 'confirm' && method === 'POST') {
        const bad = await payments.confirm('booking', b, body); if (bad) return bad;
        return ok({ booking: await studentView(await store.get('booking', b.id)) });
      }
      if (p2 === 'retry' && method === 'POST') {
        if (!payments.real) return err(503, NO_PAY);
        if (!['pending', 'failed', 'expired'].includes(paymentStatus(b))) return err(400, 'This booking is already paid.');
        const m = await store.get('mentor', b.mentorId);
        if (!(await take('repay:' + b.id, 10, DAY))) return err(429, 'Too many tries for this booking today. Please make a new booking.');
        if (!m || m.active === false || m.hidden || slotMs(b.slot) < now() + DAY - 3600000 || !(await holdSlot(b.mentorId, b.slot, b.id, PAY_HOLD_MS))) return err(409, 'That time is no longer free, so nothing was charged. Please make a new booking.');
        const next = { ...b }, order = await payments.open('booking', next);
        if (!order) return err(502, NO_ORDER);
        // the first try was confirmed in the meantime: the hold above must not stay a hold
        if (!(await store.swap('booking', b.id, b, next))) { const d = await store.get('booking', b.id); if (d.status === 'await') await claimSlot(d.mentorId, d.slot, d.id); return ok({ booking: await studentView(d) }); }
        return ok({ booking: await studentView(next), order });
      }
      if (p2 === 'file' && method === 'POST') {
        const bad = await payments.attach('booking', b, body.file); if (bad) return bad;
        return ok({ booking: await studentView(await store.get('booking', b.id)) });
      }
      if (p2 === 'pick' && method === 'POST') {
        if (b.status !== 'repick' || !(b.alts || []).includes(body.slot)) return err(400, 'That slot is no longer offered.');
        const unseen = b.payment_status === 'paid_needs_new_time';   // the payment came too late for the first time, so the mentor has not seen this request
        const picked = { ...b, slot: body.slot, status: unseen ? 'await' : 'confirmed', alts: [], needsTime: undefined, ...(unseen && { payment_status: 'paid', createdAt: now() }) };
        // saveBooked books the picked time, writes the booking and frees the other offered times in one write
        if (!(await holdSlot(b.mentorId, body.slot, b.id)) || !(await store.saveBooked(picked, b))) { await store.swap('booking', b.id, b, { ...b, alts: b.alts.filter(k => k !== body.slot) }); return err(409, 'Sorry, that time was just taken. Please pick another of the offered slots.'); }
        await audit(b.student, b.id + ' picked a new slot');
        await (unseen ? bookingMails('booked', b.id, body.token) : bookingMails('confirmed', b.id));
        return ok({ booking: await studentView(picked) });
      }
      // "None of these times work for me": the offered times stay open, and the admin takes over.
      if (p2 === 'notime' && method === 'POST') {
        if (b.status !== 'repick' || paymentStatus(b) === 'paid_needs_new_time') return err(400, 'Your mentor has not offered new times for this booking.');
        if (b.needsTime) return ok({ booking: await studentView(b) });   // a second press: no second email
        const next = { ...b, needsTime: { at: now() } };
        if (!(await store.swap('booking', b.id, b, next))) { const d = await store.get('booking', b.id); return d.needsTime ? ok({ booking: await studentView(d) }) : err(409, CHANGED); }
        await audit(b.student, b.id + ' said none of the offered times work');
        await later(mailCtx(b.id).then(c => sendMail('admin_needs_time', { email: ADMIN_EMAIL, name: 'Admin', role: 'owner' }, c)));
        return ok({ booking: await studentView(next) });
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
        await store.swap('booking', b.id, b, { ...b, calls: (b.calls || []).concat([{ by: 'student', at: now(), via: 'zoom' }]).slice(-20) });   // only a log of who opened it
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
