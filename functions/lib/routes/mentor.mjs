// Mentor portal routes.
import { DAY, slotMs, stamp } from '../../../public/time.mjs';
import { rnd, clean, maskContact } from '../util.mjs';
import { CHANGED, isMoving, mentorFees, catsOf } from '../bookings.mjs';
import { cleanAvail } from '../slots.mjs';

export async function handle(ctx, req) {
  const { store, now, MAIL_OFF, ok, err, audit, addAccess, bookingMails, later, actor, settings, bookings, declinesThisMonth, msgsFor, mentorView, altChoicesFor, takenSet, offerSlots, cleanLink, loadFile } = ctx;
  const { method, seg, body, ip, cookies } = req;
  const p0 = seg[0], p1 = seg[1], p2 = seg[2], p3 = seg[3];
    if (p0 === 'mentor') {
      const a = await actor(cookies.mentor); if (!a || a.kind !== 'mentor') return err(401, 'Please log in again.');
      const m = a.mentor; const sets = await settings();
      const declines = async () => { const n = (await declinesThisMonth(m.id, m)).length; return { count: n, limit: sets.declineLimit, autoPause: sets.autoPause !== false, level: n === 0 ? 'none' : n < sets.declineLimit ? 'warning' : n === sets.declineLimit ? 'final' : 'over' }; };
      if (p1 === 'me' && method === 'GET') {
        // independent reads, so they run together
        const [fbs, all, msgs, altChoices, dec] = await Promise.all([store.all('feedback'), bookings(), store.all('msg'), altChoicesFor(m.id), declines()]);
        const fb = {}; fbs.forEach(f => { fb[f.bookingId] = f; });
        const mine = all.filter(b => b.mentorId === m.id && (b.pay === 'paid' || b.pay === 'manual' || b.pay === 'free') && b.status !== 'cancelled' && b.payment_status !== 'paid_needs_new_time');   // that one reaches the mentor once the student picks a time
        const ids = new Set(mine.map(b => b.id)); const mm = {};
        msgs.filter(x => ids.has(x.b)).sort((x, y) => x.at - y.at).forEach(x => { (mm[x.b] = mm[x.b] || []).push({ from: x.from, text: x.text, at: stamp(x.at), ts: x.at }); });
        return ok({ name: m.name, cat: m.cat, cats: catsOf(m), fees: mentorFees(m), avail: m.avail || [], perms: a.perms, bookings: mine.map(b => mentorView(b, fb, mm, sets)), altChoices, declines: dec });
      }
      if (p1 === 'availability' && method === 'PUT') { m.avail = cleanAvail(body.avail); await store.put('mentor', m.id, m); return ok({ saved: true }); }
      if (p1 === 'files' && p2 && method === 'GET') {
        const f = await loadFile(p2); if (!f || !f.owner || f.owner.type !== 'booking') return err(404, 'File not found');
        const b = await store.get('booking', f.owner.id); if (!b || b.mentorId !== m.id) return err(404, 'File not found');
        return ok({ file: { name: f.name, mime: f.mime, data: f.data } });
      }
      if (p1 === 'bookings' && p2) {
        const b = await store.get('booking', p2); if (!b || b.mentorId !== m.id) return err(404, 'Booking not found');
        const prev = structuredClone(b), save = () => store.swap('booking', b.id, prev, b);   // false: a refund or another change came first
        if (p3 === 'msgs' && method === 'GET') return ok({ messages: await msgsFor(b.id, Number(body.since) || 0), status: b.status });
        if (p3 === 'msg' && method === 'POST') {
          const text = maskContact(clean(body.text, 600)); if (!text) return err(400, 'Type a message first.');
          await store.put('msg', b.id + ':' + now() + ':' + rnd(3), { b: b.id, from: 'mentor', text, at: now() });
          return ok({ sent: true, masked: text !== clean(body.text, 600) });
        }
        if (p3 === 'review' && method === 'POST') { b.review = clean(body.text, 2000); if (!(await save())) return err(409, CHANGED); await audit(m.name, b.id + ' paper review saved'); return ok({ saved: true }); }
        if (p3 === 'link' && method === 'POST') {
          if (!['confirmed', 'done'].includes(b.status)) return err(400, 'Accept the session first.');
          const raw = String(body.url || '').trim();
          if (!raw) { delete b.link; if (!(await save())) return err(409, CHANGED); await audit(m.name, b.id + ' removed the session link'); return ok({ link: '' }); }
          const url = cleanLink(raw); if (!url) return err(400, 'Paste a Zoom meeting link. It must start with https:// and be on zoom.us.');
          const changed = !b.link || b.link.url !== url;
          b.link = { url, at: now() }; if (!(await save())) return err(409, CHANGED); await audit(m.name, b.id + ' added a session link');
          if (changed && b.status === 'confirmed') await later(bookingMails('link', b.id));
          return ok({ link: url, emailed: changed && b.status === 'confirmed' && !MAIL_OFF });
        }
        if (p3 === 'room' && method === 'POST') {
          if (b.status === 'done') return err(400, 'This session is marked held, so the Zoom link is closed.');
          if (b.status !== 'confirmed') return err(400, 'Accept the session first.');
          if (!(b.link && b.link.url)) return err(400, 'Add your Zoom meeting link first.');
          b.calls = (b.calls || []).concat([{ by: 'mentor', at: now(), via: 'zoom' }]).slice(-20); await save();   // only a log of who opened it
          await audit(m.name, b.id + ' opened the Zoom link');
          return ok({ mode: 'link', url: b.link.url });
        }
        if (p3 === 'action' && method === 'POST') {
          const act = body.action, moving = isMoving(b); let warn = null, token;
          if ((act === 'accept' || act === 'decline') && body.slot && body.slot !== b.slot) return err(409, CHANGED);   // the admin changed the time after this page was loaded
          // A repeat (a double click, a second tab) finds the booking where the first one left it: the same answer, and no second email.
          const AFTER = { accept: 'confirmed', decline: 'repick', done: 'done' };
          if (AFTER[act] && b.status === AFTER[act]) return ok({ done: true, declines: null });
          if (act === 'accept' && moving && slotMs(b.slot) <= now()) return err(400, 'This time has passed. Offer other times instead.');
          if (act === 'accept' && b.status === 'await') { b.status = 'confirmed'; delete b.moved; }
          else if (act === 'decline' && b.status === 'await') {
            const taken = await takenSet(m.id, b.id); const asked = [...new Set((body.alts || []).filter(k => /^\d{4}-\d\d-\d\d@\d\d(:30)?$/.test(k) && slotMs(k) >= now() + DAY - 3600000 && k !== b.slot && !taken.has(k)))];
            const few = () => err(400, 'Pick at least 2 free slots that are at least 24 hours away.');
            if (asked.length < 2) return few();
            // Claim each time before the booking offers it, so no other student can book it; a time lost meanwhile is dropped.
            const alts = await offerSlots(m.id, asked, b.id, 8);
            if (alts.length < 2) { await store.slotRelease(b.id, b.slot); return few(); }
            await store.slotRelease(b.id, alts);   // the declined time is free again
            b.alts = alts; b.status = 'repick';
            if (moving) { b.slot = b.moved.from || b.slot; delete b.moved; }   // the student never saw the admin's time, so the booking shows the one before it
            token = await addAccess(b);   // the new-times email carries a link; the student's older links keep working
          }
          else if (act === 'done' && b.status === 'confirmed') { b.status = 'done'; b.mentorMarked = true; b.verify = b.verify || { mentor: false, student: false }; }
          else if (act === 'undo' && b.status === 'confirmed') b.status = 'await';
          else return err(400, 'That action is not possible right now.');
          if (!(await save())) {
            const st = (await store.get('booking', b.id)).status;
            if (st === 'cancelled') await store.slotRelease(b.id);   // times offered just now
            else if (act === 'accept' && st === 'confirmed') return ok({ done: true, declines: null });   // a parallel accept saved first and sent the emails
            return err(409, CHANGED);
          }
          await later(bookingMails(act === 'accept' ? (moving ? 'moved' : 'confirmed') : act === 'decline' ? 'newtimes' : 'changed', b.id, token));
          if (act === 'decline') {
            await audit(m.name, b.id + ' access link added to the new-times email');
            await store.put('declog', m.id + ':' + now() + ':' + rnd(3), { mentorId: m.id, bookingId: b.id, at: now(), ...(moving && { adminTime: true }) });   // adminTime: the mentor did not pick that time, so it never counts as a decline
            if (moving) { await audit(m.name, b.id + ' cannot make the time the admin set, new slots offered (not counted as a decline)'); return ok({ done: true, declines: null }); }
            const d = await declines();
            warn = d;
            await audit(m.name, b.id + ' declined, new slots offered (decline ' + d.count + ' of ' + d.limit + ' this month)');
            if (d.count > d.limit && sets.autoPause) { m.active = false; m.pausedAt = now(); m.pausedWhy = 'Declined ' + d.count + ' sessions this month (limit ' + d.limit + ')'; await store.put('mentor', m.id, m); await audit('system', m.name + ' access paused automatically after ' + d.count + ' declines this month'); warn.paused = true; }
          } else await audit(m.name, b.id + ' ' + ({ accept: moving ? 'confirmed the new time' : 'accepted', done: 'marked held (awaiting admin verification)', undo: 'acceptance undone' })[act]);
          return ok({ done: true, declines: warn });
        }
      }
      return err(404, 'Not found');
    }
  return null;
}
