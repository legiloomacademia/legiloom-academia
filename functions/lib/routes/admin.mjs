// Admin console routes: login, data, bookings, research, payouts, mentors, team, settings.
import { PATHS, PERMS, PERM_IDS, BLOCKING, demoMode } from '../../../public/config.mjs';
import { DAY, istParts, dateKey, slotMs, slotLabel, stamp, monthStart, weekKey, weekLabel } from '../../../public/time.mjs';
import { clean, num, maskAcc } from '../util.mjs';
import { validEmail, validName, normPhone, showPhone, txt, wholeNumber } from '../../../public/validate.mjs';
import { CHANGED, isMoving, mentorFees, catsOf, cleanCats } from '../bookings.mjs';
import { defaultAvail } from '../seed.mjs';
import { cleanAvail } from '../slots.mjs';
import { paidFields, paymentStatus } from '../payments.mjs';
import { maskEmail } from '../accounts.mjs';
import { inviteState, createInvites } from '../invites.mjs';

const DEMAND_BASE = { corporate: { count: 15, price: '₹299' } };   // demo mode only
// The next free ID for a new mentor (m) or team member (s).
const nextId = (rows, prefix) => prefix + (rows.reduce((mx, x) => Math.max(mx, parseInt(x.id.slice(1)) || 0), 0) + 1);

export async function handle(ctx, req) {
  const { store, env, now, DEMO, MAIL_OFF, ok, err, take, audit, endSessionsOf, reissueAccess, sendMail, rejected, bookingMails, later, newSession, endSession, actor, can, settings, settingsFor, mentors, bookings, pathsLive, payments, paidView, adminView, slotsFor, altChoicesFor, holdSlot, offerSlots, mailCtx, compose, MAIL_LABEL, MAIL_CAP, clerk, waitUntil, seedOnce, loadFile, checkFile, saveFile, SHOW_OTP, ADMIN_EMAIL, ADMIN_PASSWORD, sessionCookie } = ctx;
  const { method, seg, body, ip, cookies } = req;
  const p0 = seg[0], p1 = seg[1], p2 = seg[2], p3 = seg[3];
    if (p0 === 'admin' && p1 === 'login' && method === 'POST') {
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return err(503, 'Admin login is not set up yet.');
      if (!(await take('alogin:' + (ip || 'x'), 8, 900000))) return err(429, 'Too many attempts. Wait 15 minutes.');
      if (String(body.email || '').trim().toLowerCase() !== ADMIN_EMAIL || String(body.password || '') !== ADMIN_PASSWORD) return err(401, 'Wrong email or password.');
      await audit('admin', 'logged in');
      const tok = await newSession('owner', ADMIN_EMAIL, 12);
      return ok({ done: true }, [sessionCookie('admin', tok, 12)]);
    }
    if (p0 === 'admin' && p1 === 'hint' && method === 'GET') return SHOW_OTP && !env.ADMIN_PASSWORD ? ok({ show: true, email: ADMIN_EMAIL, password: ADMIN_PASSWORD }) : ok({ show: false });
    if (p0 === 'admin') {
      // The admin cookie, else a mentor with extra access.
      const a = (await actor(cookies.admin)) || (await actor(cookies.mentor)); if (!a) return err(401, 'Please log in again.');
      if (!a.owner && a.perms.length === 0) return err(403, 'You do not have access to the admin console.');
      const deny = () => err(403, 'You do not have access to this. Ask the admin to grant it.');
      const MIN_FEE = payments.mode === 'demo' ? 0 : 1;   // every session and paper is paid; the sample research mentors have 0
      const OWNER_ONLY = 'Only the owner admin can do this.';
      const sets = await settings();

      if (p1 === 'data' && method === 'GET') {
        const ms = await mentors(); const mmap = {}; ms.forEach(m => { mmap[m.id] = m; });
        const fbs = await store.all('feedback'); const fbmap = {}; fbs.forEach(f => { fbmap[f.bookingId] = f; });
        const all = await bookings();
        const out = { me: { kind: a.kind, name: a.name, owner: !!a.owner, perms: a.perms }, settings: settingsFor(a, sets), permList: PERMS, paths: (await pathsLive(ms)).filter(p => !p.other).map(p => ({ id: p.id, name: p.name })),
          mentors: ms.map(m => ({ id: m.id, name: m.name, cat: m.cat, cats: catsOf(m), active: m.active !== false })) };
        const fullContact = can(a, 'bookings') || can(a, 'transactions');
        // attention: the student was offered times 24 hours ago or more (the mentor declined, or the payment came late) and has not picked one
        const offered = {}; for (const d of await store.all('declog')) offered[d.bookingId] = Math.max(offered[d.bookingId] || 0, d.at);
        // or every offered time has passed
        const attention = b => b.status === 'repick' && (now() - Math.max(offered[b.id] || 0, b.payment_received_at || b.createdAt) >= DAY || ((b.alts || []).length > 0 && b.alts.every(k => slotMs(k) <= now())));
        if (can(a, 'bookings') || can(a, 'transactions') || can(a, 'payouts')) out.bookings = all.filter(b => fullContact || !paymentStatus(b).startsWith('refund')).map(b => Object.assign(adminView(b, mmap, fbmap, fullContact, can(a, 'bookings'), a.owner), { attention: attention(b) }));   // payouts-only staff see no refunds
        if (can(a, 'research')) {
          const staff = await store.all('staff');
          out.research = (await store.all('research')).filter(r => !r.reserved).sort((x, y) => y.createdAt - x.createdAt).map(r => { const v = Object.assign(paidView(r, a.owner), { created: stamp(r.createdAt), due: stamp(r.dueAt), hoursLeft: Math.ceil((r.dueAt - now()) / 3600000), phoneShown: showPhone(r.phone),
            assigneeName: r.assignee ? (r.assignee.kind === 'staff' ? (staff.find(s => s.id === r.assignee.id) || {}).name : (mmap[r.assignee.id] || {}).name) || '' : '', resultAt: r.result ? stamp(r.result.at) : '' }); if (!can(a, 'bookings')) delete v.guardian; return v; });   // the guardian: owner and bookings only, as on bookings
          out.reviewers = staff.filter(s => s.active && (s.perms || []).includes('research')).map(s => ({ key: 'staff:' + s.id, name: s.name + ' (team)' })).concat(ms.filter(m => m.active !== false && (catsOf(m).includes('research') || (m.perms || []).includes('research'))).map(m => ({ key: 'mentor:' + m.id, name: m.name + ' (mentor)' })));
        }
        if (can(a, 'feedback')) out.feedback = fbs.sort((x, y) => y.at - x.at).map(f => { const b = all.find(x => x.id === f.bookingId) || {}; return Object.assign({}, f, { at: stamp(f.at), student: b.student || '', mentor: (mmap[f.mentorId] || {}).name || '', slotLabel: slotLabel(b.slot) }); });
        if (can(a, 'requests')) {
          const ints = await store.all('interest'); const live = (await store.get('meta', 'live')) || {};
          out.demand = PATHS.filter(x => x.id === 'corporate').map(x => { const base = (DEMO && DEMAND_BASE[x.id]) || { count: 0, price: 'not given' }; const mine = ints.filter(i => i.path === x.id); return { id: x.id, name: x.name, count: base.count + mine.length, real: mine.length, price: base.price, latest: mine.length ? stamp(Math.max(...mine.map(i => i.at))) : 'none yet', live: !!live[x.id] || ms.some(m => catsOf(m).includes(x.id) && m.active !== false), contacts: mine.map(i => ({ name: i.name || '', phone: showPhone(i.phone), email: i.email, price: i.price, note: i.note })) }; });
          out.other = ints.filter(i => i.path === 'other').sort((x, y) => y.at - x.at).map(i => ({ name: i.name || '', phone: showPhone(i.phone), email: i.email, price: i.price, note: i.note, at: stamp(i.at) }));
        }
        if (can(a, 'payouts')) {
          const pays = await store.all('payout'); const weeks = [0, 1, 2, 3].map(k => weekKey(now() - k * 7 * DAY));
          out.payouts = weeks.map(wk => ({ week: wk, label: weekLabel(wk), current: wk === weeks[0], rows: ms.map(m => {
            const done = all.filter(b => b.mentorId === m.id && b.status === 'done' && weekKey(slotMs(b.slot)) === wk);
            const ver = done.filter(b => b.verified); const paid = pays.find(p => p.mentorId === m.id && p.week === wk);
            const po = m.payout || {};
            const details = a.owner ? (po.method === 'bank' ? po.holder + ' · ' + po.bank + ' · A/c ' + po.acc + ' · ' + po.ifsc : po.method === 'upi' ? 'UPI ' + po.upi : 'Not added') : (po.method === 'bank' ? po.bank + ' · A/c ' + maskAcc(po.acc) : po.method === 'upi' ? 'UPI ' + String(po.upi || '').replace(/^(.{2}).*(@.*)$/, '$1•••$2') : 'Not added');
            return { mentorId: m.id, mentor: m.name, sessions: done.length, verified: ver.length, pending: done.length - ver.length, feedback: done.filter(b => fbmap[b.id]).length, amount: ver.reduce((x, b) => x + (b.amount || 0), 0), fees: mentorFees(m), details, hasDetails: !!po.method, paid: paid ? { ref: paid.ref, amount: paid.amount, at: stamp(paid.paidAt) } : null, list: done.map(b => ({ id: b.id, student: b.student, slotLabel: slotLabel(b.slot), amount: b.amount || 0, verified: !!b.verified, feedback: !!fbmap[b.id] })) };
          }).filter(r => r.sessions > 0 || r.paid) }));
        }
        if (can(a, 'alerts')) {
          const ms0 = monthStart(now()); const dl = (await store.all('declog')).filter(d => d.at >= ms0 && !d.adminTime);
          out.alerts = ms.map(m => { const n = dl.filter(d => d.mentorId === m.id && d.at >= ((m.declineReset) || 0)).length; return { mentorId: m.id, mentor: m.name, count: n, limit: sets.declineLimit, level: n === 0 ? 'none' : n < sets.declineLimit ? 'warning' : n === sets.declineLimit ? 'final' : 'over', active: m.active !== false, pausedWhy: m.pausedWhy || '' }; }).filter(x => x.count > 0 || !x.active).sort((x, y) => y.count - x.count);
        }
        if (a.owner) {
          const tx = (d, type, name, amount) => ({ id: d.id, type, name, amount, status: paymentStatus(d), received: d.amount_received_paise === undefined ? null : d.amount_received_paise / 100, paymentId: d.pid || '', manual: d.pay === 'manual', created: stamp(d.createdAt), receivedAt: d.payment_received_at ? stamp(d.payment_received_at) : '',
            refund: d.refund ? { by: d.refund.started_by, started: stamp(d.refund.started_at), done: d.refund.done_at ? stamp(d.refund.done_at) : '', problem: d.refund.problem || '' } : null, canRefund: payments.canRefund(d), note: d.payment_problem || '', ts: d.createdAt });
          out.transactions = all.filter(b => b.pay !== 'free').map(b => tx(b, 'Session', b.student, b.amount || 0)).concat((await store.all('research')).filter(r => !r.reserved && r.pay !== 'free').map(r => tx(r, 'Paper', r.name, r.fee || 0))).sort((x, y) => y.ts - x.ts);
          out.mentorsFull = ms.map(m => ({ id: m.id, hidden: !!m.hidden, fees: mentorFees(m), name: m.name, role: m.role, cat: m.cat, cats: catsOf(m), avail: m.avail || [], about: m.about, exp: m.exp, langs: m.langs, phone: m.phone, phoneShown: showPhone(m.phone), email: m.email || '', payout: m.payout || { method: '' }, active: m.active !== false, perms: m.perms || [], pausedWhy: m.pausedWhy || '', invite: inviteState(m, now()), sessions: all.filter(b => b.mentorId === m.id && b.status === 'done').length }));
          out.staff = (await store.all('staff')).sort((x, y) => x.id.localeCompare(y.id)).map(s => Object.assign({}, s, { phoneShown: showPhone(s.phone) }));
          // Pending first, then newest.
          out.accessRequests = (await store.all('accessreq')).sort((x, y) => (x.status === 'pending' ? 0 : 1) - (y.status === 'pending' ? 0 : 1) || y.at - x.at)
            .map(r => ({ email: r.email, role: r.role, name: r.name, phone: r.phone, phoneShown: showPhone(r.phone), area: r.area || '', areaName: (PATHS.find(p => p.id === r.area) || {}).name || '', areas: catsOf({ cats: r.areas, cat: r.area }), areaNames: catsOf({ cats: r.areas, cat: r.area }).map(c => (PATHS.find(p => p.id === c) || {}).name || c), bio: r.bio || '', years: r.years ?? null, status: r.status, at: stamp(r.at), ts: r.at, decided: r.decidedAt ? stamp(r.decidedAt) + ' by ' + r.decidedBy : '', why: r.why || '' }));
        }
        // Email outbox: what each student and mentor was sent (and what is scheduled). Access tokens are never shown.
        // Research mails need 'research'; access-request mails, team member mails and mails to the owner only the owner; every other mail 'bookings'.
        const mailFor = x => a.owner || (String(x.kind).startsWith('research_') ? can(a, 'research') : !/^(access|admin|team)_/.test(x.kind) && can(a, 'bookings'));
        if (a.owner || can(a, 'bookings') || can(a, 'research')) {
          const mails = (await store.all('mail')).filter(mailFor).sort((x, y) => y.at - x.at).slice(0, 300);
          out.mail = []; const cache = {};
          for (const x of mails) {
            let body = x.body;
            if (!body && x.bookingId) { cache[x.bookingId] = cache[x.bookingId] || await mailCtx(x.bookingId); if (cache[x.bookingId]) body = compose(x.kind, cache[x.bookingId]).body; }
            out.mail.push({ id: x.id, kind: x.kind, label: MAIL_LABEL[x.kind] || x.kind, to: x.to, toName: x.toName, role: x.role, subject: x.subject, body: body || '', status: x.status, why: x.why || '', bookingId: x.bookingId, at: stamp(x.at), ts: x.at });
          }
          out.mailCap = MAIL_CAP; out.mailToday = ((await store.get('mailcount', dateKey(istParts(now())))) || { n: 0 }).n;
        }
        // The owner sees everyone's activity; a team member or mentor sees only their own.
        out.log = (await store.all('audit')).filter(l => a.owner || l.who === a.name).sort((x, y) => y.at - x.at).slice(0, 50).map(l => stamp(l.at) + ' · ' + l.who + ' · ' + l.text);
        return ok(out);
      }

      if (p1 === 'files' && p2 && method === 'GET') {
        const f = await loadFile(p2); if (!f || (!f.owner && !a.owner)) return err(404, 'File not found');
        if (f.owner && f.owner.type === 'research' && !can(a, 'research')) return deny();
        if (f.owner && f.owner.type === 'booking' && !can(a, 'bookings')) return deny();
        return ok({ file: { name: f.name, mime: f.mime, data: f.data } });
      }

      // A new access link for a student who lost theirs. The old token stops working; the new one goes to the admin and to the student's email, and is never logged or stored.
      if ((p1 === 'bookings' || p1 === 'research') && p2 && p3 === 'access-link' && method === 'POST') {
        if (!can(a, p1)) return deny();
        const tbl = p1 === 'bookings' ? 'booking' : 'research';
        const d = await store.get(tbl, p2); if (!d || d.reserved) return err(404, p1 === 'bookings' ? 'Booking not found' : 'Submission not found');
        const accessToken = await reissueAccess(tbl, d.id);
        await audit(a.name, d.id + ' access link replaced');
        const opts = { secret: { token: accessToken }, unpaid: ['pending', 'failed', 'expired'].includes(paymentStatus(d)) };
        const mail = p1 === 'bookings' ? await sendMail('student_newlink', { email: d.email, name: d.student, role: 'student' }, await mailCtx(d.id), opts)
          : await sendMail('research_newlink', { email: d.email, name: d.name, role: 'student' }, { r: d, wa: sets.waGroup }, opts);
        return ok({ id: d.id, accessToken, mail });   // mail: 'sent', 'failed', 'skipped' or 'held'
      }

      // ----- bookings & payments -----
      // The mentor's times for "Change time".
      if (p1 === 'bookings' && p3 === 'slots' && method === 'GET') {
        if (!can(a, 'bookings')) return deny();
        const b = await store.get('booking', p2), days = b && !b.reserved && (await slotsFor(b.mentorId, b.id));
        return days ? ok({ days }) : err(404, 'Booking not found');
      }
      if (p1 === 'bookings' && p3 === 'action' && method === 'POST') {
        const b = await store.get('booking', p2); if (!b || b.reserved) return err(404, 'Booking not found');
        const act = body.action; let msg = ''; const prev = structuredClone(b);
        if (act === 'refund') return a.owner ? payments.refund('booking', b.id, a.name) : err(403, OWNER_ONLY);
        // save: the booking takes its held time in one write with saveBooked; release: it gives up every time it holds
        let save = false, release = false;
        const needs = { verify: 'transactions' }[act] || 'bookings';
        if (!can(a, needs) && !(needs === 'transactions' && can(a, 'bookings'))) return deny();
        const ps = paymentStatus(b);
        if ((act === 'done' || act === 'held') && ps !== 'paid' || act === 'reassign' && !ps.startsWith('paid')) return err(400, 'This booking is not paid, or it was refunded.');
        if (act === 'reassign') { const m = await store.get('mentor', body.mentorId); if (!m || m.active === false || m.hidden) return err(400, 'Pick an active mentor'); if (m.id === b.mentorId) return err(400, 'Already with ' + m.name + '.');
          const next = b.status !== 'none' && b.status !== 'done' ? 'await' : b.status;
          if (BLOCKING.includes(next) && next !== 'done' && slotMs(b.slot) > now()) { if (!(await holdSlot(m.id, b.slot, b.id))) return err(409, m.name + ' already has a session at ' + slotLabel(b.slot) + '. Pick another mentor.'); save = true; } else release = true;
          const told = b.status === 'confirmed' || !!b.moved?.told || !!b.reassigned?.told;   // the student may hold a link from before
          b.mentorId = m.id; b.status = next; delete b.needsTime; delete b.moved; if (next === 'await') { b.alts = []; b.payment_status = 'paid'; b.reassigned = { told }; delete b.link; } msg = 'reassigned to ' + m.name; b._mail = b.status === 'await' ? 'reassigned' : ''; }
        else if (act === 'time') {
          if (!ps.startsWith('paid') || !['await', 'confirmed', 'repick'].includes(b.status)) return err(400, 'The time can be changed only for a paid session that is not over.');
          if (b.status === 'confirmed' && b.slot === body.slot) return ok({ done: true, msg: 'is already at ' + slotLabel(b.slot) });   // a repeat (a double click): no second email
          if (isMoving(b) && b.slot === body.slot) return ok({ done: true, msg: 'is already waiting for the mentor to confirm ' + slotLabel(b.slot) });
          const s = ((await slotsFor(b.mentorId, b.id)) || []).flatMap(d => d.slots).find(x => x.key === body.slot);
          if (!s || s.state === 'soon') return err(400, 'Pick a time at least 1 hour away.');
          if (b.status === 'await' && b.slot === s.key) return err(400, 'This is already the requested time. Pick another one.');
          if (s.state === 'taken' || !(await holdSlot(b.mentorId, s.key, b.id))) return err(409, 'That time was just taken. Pick another one.');
          msg = 'time changed from ' + slotLabel(b.slot) + ' to ' + slotLabel(s.key) + ', waiting for ' + (await store.get('mentor', b.mentorId)).name + ' to confirm';
          const was = isMoving(b) ? b.moved : { from: '', told: false }, tell = b.status === 'confirmed';   // a second change keeps the time before the first one
          b.moved = { from: [was.from, b.slot].find(k => k && k !== s.key) || '', told: was.told || tell };
          Object.assign(b, { slot: s.key, status: 'await', alts: [] }); delete b.needsTime; if (ps === 'paid_needs_new_time') b.payment_status = 'paid';   // else the mentor would not see it
          save = true; b._mail = tell ? 'moving_told' : 'moving';
        }
        else if (act === 'done') { b.status = 'done'; b.verify = b.verify || { mentor: false, student: false }; msg = 'marked completed'; }
        else if (act === 'held') {
          if (b.status !== 'done' && b.status !== 'confirmed') return err(400, 'Only confirmed or completed sessions can be verified.');
          b.status = 'done'; b.verify = { mentor: !!body.mentorOk, student: !!body.studentOk, at: now(), by: a.name };
          b.verified = b.verify.mentor && b.verify.student;
          msg = b.verified ? 'verified as held (mentor and student confirmed on call): counts for payout' : 'verification saved (' + (b.verify.mentor ? 'mentor confirmed' : 'mentor not confirmed') + ', ' + (b.verify.student ? 'student confirmed' : 'student not confirmed') + ')';
        }
        else if (act === 'resend') { msg = MAIL_OFF ? 'emails not sent: email is not set up on this site' : 'confirmation emails resent'; b._mail = b.status === 'confirmed' ? 'resend' : isMoving(b) ? 'resendmoving' : b.status === 'await' ? 'resendreq' : ''; }
        else if (act === 'verify') { if (b.pay !== 'failed' && b.pay !== 'pending') return err(400, 'This payment is already settled.'); if (!clean(body.proof, 200)) return err(400, 'Note what proof you checked.'); b.pay = 'manual'; b.proof = clean(body.proof, 200); Object.assign(b, paidFields('booking', b, now())); const upi = b.utr ? ' (UPI ' + b.utr + ')' : ''; if (slotMs(b.slot) > now() + 3600000 && await holdSlot(b.mentorId, b.slot, b.id)) { b.status = 'await'; b.createdAt = now(); save = true; msg = 'manually booked after checking the payment' + upi + ': ' + b.proof; b._mail = 'booked'; } else { b.alts = await offerSlots(b.mentorId, (await altChoicesFor(b.mentorId)).map(x => x.key), b.id, 4); b.status = 'repick'; b.payment_status = 'paid_needs_new_time'; msg = 'payment verified' + upi + '; original slot was taken, so the student was sent ' + b.alts.length + ' new slots to pick from'; b._mail = 'newtimes'; } }
        else return err(400, 'Unknown action');
        const mailEv = b._mail; delete b._mail;
        if (release) await store.slotRelease(b.id);
        if (save && !(await store.saveBooked(b, prev))) {
          if (act !== 'time') return err(409, 'That time was just taken. Please try again.');
          // the booking changed meanwhile: give back the time just held, keep what it has now
          const d = await store.get('booking', b.id); await store.slotRelease(b.id, d.status === 'cancelled' ? [] : d.status === 'repick' ? d.alts : d.slot);
          return ['await', 'confirmed'].includes(d.status) && d.slot === b.slot ? ok({ done: true, msg }) : err(409, CHANGED);   // ok: the same click, twice at once
        }
        if (!save && !(await store.swap('booking', b.id, prev, b))) return err(409, CHANGED);   // a payment or refund event arrived meanwhile
        await audit(a.name, b.id + ' ' + msg);
        const resend = async (toStudent, toMentor) => { const c = await mailCtx(b.id); if (toStudent) await sendMail(toStudent, { email: b.email, name: b.student, role: 'student' }, c); await sendMail(toMentor, { email: c.m.email, name: c.m.name, role: 'mentor' }, c); };
        await later(mailEv === 'resend' ? resend('student_link', 'mentor_confirmed') : mailEv === 'resendmoving' ? resend(b.moved.told && 'student_moving', 'mentor_moved') : mailEv === 'resendreq' ? resend(b.reassigned ? 'student_reassigned' : 'student_paid', 'mentor_request') : bookingMails(mailEv || 'changed', b.id));
        return ok({ done: true, msg });
      }

      // ----- research desk -----
      if (p1 === 'research' && p3 === 'action' && method === 'POST') {
        if (!can(a, 'research')) return deny();
        const r = await store.get('research', p2); if (!r || r.reserved) return err(404, 'Submission not found');
        const act = body.action; let msg = ''; const prev = structuredClone(r);
        if (act === 'refund') return a.owner ? payments.refund('research', r.id, a.name) : err(403, OWNER_ONLY);
        if (act === 'reject') {
          if (r.pay !== 'free' && !a.owner) return err(403, OWNER_ONLY);
          if (r.service !== 'remove' || !r.words || paymentStatus(r) !== 'paid' || !['received', 'review'].includes(r.status) || r.result) return err(400, 'Only a paper with a word count that is new or in review, without a result, can be rejected.');
          if (!wholeNumber(body.found, 1, 1000000)) return err(400, 'Enter the actual word count as a whole number.');
          const found = Number(body.found); if (found === r.words) return err(400, 'That is the word count the student entered, so there is no mismatch.');
          r.rejection = { reason: 'word_count', words: r.words, found, by: a.name, at: now() };
          if (r.pay === 'free') r.status = 'cancelled';
          if (!(await store.swap('research', r.id, prev, r))) return err(409, CHANGED);
          if (r.pay === 'free') { await rejected(r); return ok({ done: true, msg: 'rejected' }); }
          // The rejection is saved before the refund, so a refund that is confirmed later (a retry, the webhook) still tells the student why.
          const out = await payments.refund('research', r.id, a.name), d = await store.get('research', r.id);
          if (out.status !== 200 && d.status !== 'cancelled') { const { rejection, ...kept } = d; await store.swap('research', r.id, d, kept); }   // no refund: not rejected
          return out.status === 200 ? ok({ done: true, msg: 'rejected, ' + out.data.msg }) : out;
        }
        if (r.rejection) return err(400, 'This paper is rejected.');
        if (act === 'assign') {
          if (!body.to) { r.assignee = null; msg = 'unassigned'; }
          else { const [kind, id] = String(body.to).split(':'); const who = kind === 'staff' ? await store.get('staff', id) : kind === 'mentor' ? await store.get('mentor', id) : null; if (!who) return err(400, 'Pick a reviewer'); r.assignee = { kind, id }; if (r.status === 'received') r.status = 'review'; msg = 'assigned to ' + who.name; }
        } else if (act === 'start') { if (r.status !== 'received') return err(400, 'Already in review or done.'); r.status = 'review'; if (!r.assignee && a.kind !== 'owner') r.assignee = { kind: a.kind, id: a.id }; msg = 'review started'; }
        else if (act === 'result') {
          if (paymentStatus(r) !== 'paid') return err(400, 'Payment is not complete for this submission.');
          const plag = num(body.plag, 0, 100), aiP = num(body.ai, 0, 100), summary = clean(body.summary, 2000);
          if (plag === null || aiP === null) return err(400, 'Enter similarity and AI-content percentages between 0 and 100.');
          if (summary.length < 10) return err(400, 'Write a short summary for the student.');
          let report = r.result && r.result.report || null;
          if (body.report && body.report.data) { const c = checkFile(body.report, 'report'); if (c.error) return err(400, c.error); report = await saveFile(c.file, { type: 'research', id: r.id }); }
          r.result = { plag, ai: aiP, summary, report, at: now(), by: a.name }; r.status = 'done'; msg = 'result uploaded (similarity ' + plag + '%, AI ' + aiP + '%)'; r._mail = 'research_result';
        } else if (act === 'markpaid') { if (r.pay !== 'failed' && r.pay !== 'pending') return err(400, 'Payment is already settled.'); if (!clean(body.proof, 200)) return err(400, 'Note what proof you checked.'); r.pay = 'manual'; Object.assign(r, paidFields('research', r, now())); r.status = 'received'; r.dueAt = now() + 2 * DAY; msg = 'payment verified manually (' + clean(body.proof, 200) + ')'; r._mail = 'research_paid'; }
        else return err(400, 'Unknown action');
        const rm = r._mail; delete r._mail;
        if (!(await store.swap('research', r.id, prev, r))) return err(409, CHANGED);
        await audit(a.name, r.id + ' ' + msg);
        if (rm) await sendMail(rm, { email: r.email, name: r.name, role: 'student' }, { r, wa: sets.waGroup });
        return ok({ done: true, msg });
      }

      // ----- payouts -----
      if (p1 === 'payouts' && method === 'POST') {
        if (!can(a, 'payouts')) return deny();
        const m = await store.get('mentor', body.mentorId); if (!m) return err(404, 'Mentor not found');
        const wk = String(body.week || ''); if (!/^\d{4}-\d\d-\d\d$/.test(wk)) return err(400, 'Pick a week');
        if (wk === weekKey(now())) return err(400, 'Payouts are made after the week ends. This week is still running.');
        const ref = clean(body.ref, 60); if (ref.length < 4) return err(400, 'Enter the payment reference (UTR or transaction ID).');
        if (await store.get('payout', m.id + '|' + wk)) return err(400, 'This week is already marked paid for ' + m.name + '.');
        const ver = (await bookings()).filter(b => b.mentorId === m.id && b.status === 'done' && b.verified && weekKey(slotMs(b.slot)) === wk);
        if (!ver.length) return err(400, 'No verified sessions to pay for this week.');
        const amount = ver.reduce((x, b) => x + (b.amount || 0), 0);
        if (!amount) return err(400, 'These were free sessions, so there is nothing to pay.');
        await store.put('payout', m.id + '|' + wk, { mentorId: m.id, week: wk, sessions: ver.length, amount, ref, paidAt: now(), by: a.name });
        await audit(a.name, 'paid ₹' + amount + ' to ' + m.name + ' for ' + ver.length + ' session(s), week ' + weekLabel(wk) + ' (' + ref + ')');
        return ok({ done: true, msg: '₹' + amount + ' marked paid to ' + m.name });
      }

      // ----- requests -----
      if (p1 === 'launch' && method === 'POST') { if (!can(a, 'requests')) return deny(); const live = (await store.get('meta', 'live')) || {}; live[body.id] = true; await store.put('meta', 'live', live); await audit(a.name, 'opened path ' + body.id); return ok({ done: true }); }

      // ----- owner-only: mentors, team, settings, fees, reset -----
      if (['mentors', 'team', 'settings', 'fees', 'reset', 'access-requests', 'accounts'].includes(p1) && !a.owner) return err(403, OWNER_ONLY);
      const invites = createInvites({ store, now, clerk, audit, waitUntil });
      const emailTaken = async em => [...(await mentors()), ...(await store.all('staff'))].some(x => String(x.email || '').toLowerCase() === em);
      if (p1 === 'reset' && method === 'POST') { if (!demoMode(env)) return err(403, 'Reset is only available on the demo site.'); await seedOnce(); await endSession(cookies.admin); const tok = await newSession('owner', ADMIN_EMAIL, 12); await audit('admin', 'demo data reset'); return ok({ done: true }, [sessionCookie('admin', tok, 12)]); }
      if (p1 === 'settings' && method === 'PUT') {
        const v = { checkFee: num(body.checkFee, MIN_FEE, 100000), declineLimit: num(body.declineLimit, 1, 20) };
        for (const k in v) if (v[k] === null || v[k] !== Math.round(v[k])) return err(400, 'Check the value for ' + ({ checkFee: 'plagiarism check fee', declineLimit: 'decline limit' })[k] + ' (whole numbers only).');
        if (!/^\d+(\.\d{1,2})?$/.test(txt(body.removePct)) || Number(body.removePct) > 100) return err(400, 'Check the check + removal help rate: a number from 0 to 100, with up to 2 decimals. Enter 0 to make it free.');
        v.removePct = Number(body.removePct);
        const wa = txt(body.waGroup);
        if (wa && !/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]{10,40}$/.test(wa)) return err(400, 'Paste the WhatsApp group invite link, for example https://chat.whatsapp.com/AbCdEf123456');
        const next = Object.assign({}, sets, v, { autoPause: !!body.autoPause, waGroup: wa });
        delete next.basePrice; delete next.sessionFee;
        await store.put('meta', 'settings', next); await audit('admin', 'settings updated');
        return ok({ saved: true });
      }
      // Session fees for every mentor at once: { fees: { m1: { p10, p20 }, ... } }
      if (p1 === 'fees' && method === 'PUT') {
        const ms = await mentors(); const changes = [], fields = {};
        for (const m of ms) {
          const f = (body.fees || {})[m.id]; if (!f) continue;
          const old = mentorFees(m); if (Number(f.p10) === old.p10 && Number(f.p20) === old.p20) continue;   // untouched rows (even a 0 or empty box) are never checked
          const p10 = num(f.p10, MIN_FEE, 100000), p20 = num(f.p20, MIN_FEE, 100000);
          if (p10 === null || p20 === null || p10 !== Math.round(p10) || p20 !== Math.round(p20)) { fields[m.id] = m.name + ' (enter a whole rupee amount from ' + MIN_FEE + ')'; continue; }
          m.fees = { p10, p20 }; changes.push(m);
        }
        const bad = Object.values(fields).join(', ');
        if (bad && !changes.length) return { status: 400, data: { error: 'Not saved: ' + bad, fields } };
        for (const m of changes) { await store.put('mentor', m.id, m); await audit('admin', 'session fees for ' + m.name + ' set to ₹' + m.fees.p10 + ' (10 min) and ₹' + m.fees.p20 + ' (20 min)'); }
        const n = changes.length, mw = n + ' mentor' + (n > 1 ? 's' : '');
        return ok({ saved: n, fields, msg: bad ? 'Saved ' + mw + '. Not saved: ' + bad : n ? 'Fees updated for ' + mw + '. Students see the new prices now.' : 'No fee changed.' });
      }
      if (p1 === 'mentors' && !p2 && method === 'POST') {
        const name = clean(body.name, 80), role = clean(body.role, 80), cats = cleanCats(Array.isArray(body.cats) ? body.cats : [body.cat]), catId = cats[0], phone = normPhone(body.phone), email = clean(body.email, 120);
        if (name.length < 3) return err(400, 'Enter the mentor’s full name.');
        if (!cats.length) return err(400, 'Choose at least one career path.');
        if (!validName(name)) return err(400, 'Enter the mentor’s full name using letters only.');
        if (!validEmail(email)) return err(400, 'Enter a valid email address. The mentor logs in with it and gets every notification there.');
        if (!phone) return err(400, 'Enter a valid 10-digit mobile number.');
        const f10 = num(body.fees && body.fees.p10, MIN_FEE, 100000), f20 = num(body.fees && body.fees.p20, MIN_FEE, 100000);
        if (f10 === null || f20 === null || f10 !== Math.round(f10) || f20 !== Math.round(f20)) return err(400, 'Enter the 10-minute and 20-minute fees in whole rupees' + (DEMO ? ' (0 for free).' : ', ₹1 or more.'));
        const ms = await mentors(); const staff = await store.all('staff'); const em = email.toLowerCase();
        if (ms.some(m => m.phone === phone && m.id !== body.id) || staff.some(s => s.phone === phone)) return err(409, 'This mobile number is already registered.');
        if (ms.some(m => String(m.email || '').toLowerCase() === em && m.id !== body.id) || staff.some(s => String(s.email || '').toLowerCase() === em)) return err(409, 'This email is already registered.');
        const po = body.payout || {}; let payout = { method: '' };
        if (po.method === 'upi') { const upi = clean(po.upi, 60); if (!/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(upi)) return err(400, 'Enter a valid UPI ID, for example name@okaxis.'); payout = { method: 'upi', upi }; }
        else if (po.method === 'bank') { const acc = String(po.acc || '').replace(/\s/g, ''), ifsc = clean(po.ifsc, 11).toUpperCase(); if (!/^\d{9,18}$/.test(acc)) return err(400, 'Enter a valid bank account number (9 to 18 digits).'); if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return err(400, 'Enter a valid IFSC code, for example HDFC0001234.'); payout = { method: 'bank', holder: clean(po.holder, 80) || name, acc, ifsc, bank: clean(po.bank, 60) }; }
        let m;
        if (body.id) { m = await store.get('mentor', body.id); if (!m) return err(404, 'Mentor not found'); Object.assign(m, { name, role: role || m.role, cat: catId, cats, about: clean(body.about, 400) || m.about, exp: clean(body.exp, 40) || m.exp, langs: clean(body.langs, 80) || m.langs, phone, email: em, fees: { p10: f10, p20: f20 }, payout: payout.method ? payout : m.payout }); if (Array.isArray(body.avail)) m.avail = cleanAvail(body.avail); }
        else {
          m = { id: nextId(ms, 'm'), cat: catId, cats, name, role: role || (PATHS.find(p => p.id === catId).name + ' mentor'), about: clean(body.about, 400) || 'New mentor on Legiloom Academia.', exp: clean(body.exp, 40) || 'Experienced mentor', langs: clean(body.langs, 80) || 'English', phone, email: em, fees: { p10: f10, p20: f20 }, payout, avail: Array.isArray(body.avail) ? cleanAvail(body.avail) : defaultAvail(), active: true, perms: [], joined: now() };
        }
        await store.put('mentor', m.id, m); await audit('admin', (body.id ? 'updated mentor ' : 'registered mentor ') + m.name + ' (' + cats.join(', ') + ')');
        const msg = (body.id ? 'Saved ' : 'Registered ') + m.name + '. They log in with ' + em + '.';
        if (body.id) return ok({ done: true, id: m.id, msg });
        // Clerk's invitation email comes after the mentor is saved, and its failure never undoes that.
        const i = await invites.send(m.id);
        return ok({ done: true, id: m.id, invite: i.invite, msg: i.invite === 'failed' ? 'Mentor registered. ' + i.why : msg + (i.invite === 'demo' ? ' Demo site: no invitation email is sent.' : ' Invitation email sent.') });
      }
      // Sets every mentor's weekly pattern to the default slots. Only the avail field changes: bookings and booked times are separate
      // records and stay as they are. Running it again changes nothing. swap: a pause or edit made meanwhile is kept, then retried.
      if (p1 === 'mentors' && p2 === 'default-slots' && !p3 && method === 'POST') {
        const def = defaultAvail(), same = m => JSON.stringify([...(m.avail || [])].sort()) === JSON.stringify([...def].sort());
        let changed = 0, kept = 0, missed = [];
        for (const { id } of await mentors()) {
          let done = false;
          for (let i = 0; i < 3 && !done; i++) {
            const m = await store.get('mentor', id); if (!m) { done = true; break; }
            if (same(m)) { kept++; done = true; } else if (await store.swap('mentor', id, m, { ...m, avail: def })) { changed++; done = true; }
          }
          if (!done) missed.push(id);
        }
        await audit(a.name, 'applied the default slots to ' + changed + ' mentor(s)' + (missed.length ? ', not to ' + missed.join(', ') : ''));
        const msg = changed ? 'Default slots applied to ' + changed + ' mentor' + (changed > 1 ? 's' : '') + (kept ? '; ' + kept + ' already had them' : '') + '. Bookings were not changed.' : 'Every mentor already has the default slots. Nothing changed.';
        return ok({ done: true, changed, kept, missed, msg: msg + (missed.length ? ' Not changed, please try again: ' + missed.join(', ') + '.' : '') });
      }
      if (p1 === 'mentors' && p2 && p3 === 'action' && method === 'POST') {
        const m = await store.get('mentor', p2); if (!m) return err(404, 'Mentor not found');
        let msg = '';
        // Both write the mentor's row themselves: Clerk can take seconds to answer, and the copy read above may be old by then.
        if (body.action === 'invite') {
          if (inviteState(m, now()).state === 'joined') return err(409, m.name + ' has already joined.');
          if (m.active === false) return err(400, 'Restore access first.');
          const i = await invites.send(m.id);
          return ok({ done: true, invite: i.invite, msg: { sent: 'Invitation sent to ' + m.name + '.', demo: 'Demo site: no invitation email is sent. ' + m.name + ' shows as invited.', failed: i.why,
            wait: 'An invitation was just sent to ' + m.name + '. You can resend it in ' + i.minutes + ' minute' + (i.minutes > 1 ? 's' : '') + '.' }[i.invite] });
        }
        if (body.action === 'uninvite') {
          const r = await invites.revoke(m); if (r !== true) return err(r.status, r.error);
          await audit(a.name, m.name + ' invitation revoked');
          return ok({ done: true, msg: m.name + ': invitation revoked' });
        }
        if (body.action === 'pause') { m.active = false; m.pausedAt = now(); m.pausedWhy = clean(body.reason, 120) || 'Paused by admin'; msg = 'access revoked'; }
        else if (body.action === 'restore') { m.active = true; m.pausedWhy = ''; m.declineReset = now(); msg = 'access restored (decline warnings reset)'; }
        else if (body.action === 'perms') { m.perms = (body.perms || []).filter(p => PERM_IDS.includes(p)); msg = 'extra access set to: ' + (m.perms.join(', ') || 'none'); }
        else if (body.action === 'cleardeclines') { m.declineReset = now(); msg = 'decline warnings cleared'; }
        else if (body.action === 'activate') {   // an approved request's mentor goes public only with fees and payout
          const f = mentorFees(m);
          if (!(f.p10 >= MIN_FEE && f.p20 >= MIN_FEE && (m.payout || {}).method)) return err(400, 'Add the fees and payout details first.');
          m.hidden = false; msg = 'activated: now on the public page';
        } else if (body.action === 'remove') {
          if ((await bookings()).some(b => b.mentorId === m.id)) return err(409, 'This mentor has bookings. Pause them instead.');
          await store.del('mentor', m.id); await endSessionsOf('mentor', m.id); await audit(a.name, m.name + ' removed');
          return ok({ done: true, msg: m.name + ' removed.' });
        } else return err(400, 'Unknown action');
        await store.put('mentor', m.id, m); if (m.active === false) await endSessionsOf('mentor', m.id); await audit(a.name, m.name + ' ' + msg);
        return ok({ done: true, msg: m.name + ': ' + msg });
      }
      if (p1 === 'team' && !p2 && method === 'POST') {
        const name = clean(body.name, 80), phone = normPhone(body.phone), email = clean(body.email, 120);
        if (name.length < 3) return err(400, 'Enter the team member’s full name.');
        if (!validName(name)) return err(400, 'Enter the team member’s full name using letters only.');
        if (!validEmail(email)) return err(400, 'Enter a valid email address. Team members log in with it.');
        if (!phone) return err(400, 'Enter a valid 10-digit mobile number.');
        const staff = await store.all('staff'); const ms = await mentors(); const em = email.toLowerCase();
        if (staff.some(s => s.phone === phone && s.id !== body.id) || ms.some(m => m.phone === phone)) return err(409, 'This mobile number is already registered.');
        if (staff.some(s => String(s.email || '').toLowerCase() === em && s.id !== body.id) || ms.some(m => String(m.email || '').toLowerCase() === em)) return err(409, 'This email is already registered.');
        const perms = (body.perms || []).filter(p => PERM_IDS.includes(p));
        let s;
        let was = '';
        if (body.id) { s = await store.get('staff', body.id); if (!s) return err(404, 'Team member not found'); was = String(s.email || '').toLowerCase(); Object.assign(s, { name, phone, email: em, title: clean(body.title, 60), perms }); }
        else { s = { id: nextId(staff, 's'), name, phone, email: em, title: clean(body.title, 60) || 'Team member', perms, active: true, joined: now() }; }
        await store.put('staff', s.id, s); await audit('admin', (body.id ? 'updated team member ' : 'added team member ') + s.name + ' (access: ' + (perms.join(', ') || 'none') + ')');
        let msg = (body.id ? 'Saved ' : 'Added ') + s.name + '. They log in from Admin → Team member with ' + em + '.';
        // Only for a new member or a new address, never to someone revoked. The member is already saved, whatever happens to the email.
        if (was !== em && s.active) {
          const status = await sendMail('team_added', { email: em, name: s.name, role: 'team' }, { q: s }).catch(() => console.error('The team member email failed.'));
          msg += DEMO ? ' Demo site: no invitation email is sent.' : status === 'sent' ? ' Invitation email sent.' : ' The invitation email could not be sent, so please send them the login link yourself: ' + String(env.SITE_URL || '').replace(/\/+$/, '') + '/#/admin';
        }
        return ok({ done: true, id: s.id, msg });
      }
      if (p1 === 'team' && p2 && p3 === 'action' && method === 'POST') {
        const s = await store.get('staff', p2); if (!s) return err(404, 'Team member not found');
        let msg = '';
        if (body.action === 'revoke') { s.active = false; msg = 'access revoked'; }
        else if (body.action === 'restore') { s.active = true; msg = 'access restored'; }
        else if (body.action === 'perms') { s.perms = (body.perms || []).filter(p => PERM_IDS.includes(p)); msg = 'access set to: ' + (s.perms.join(', ') || 'none'); }
        else if (body.action === 'remove') {
          await store.del('staff', s.id); await endSessionsOf('staff', s.id); await audit(a.name, s.name + ' removed');
          return ok({ done: true, msg: s.name + ' removed.' });
        } else return err(400, 'Unknown action');
        await store.put('staff', s.id, s); if (!s.active) await endSessionsOf('staff', s.id); await audit(a.name, s.name + ' ' + msg);
        return ok({ done: true, msg: s.name + ': ' + msg });
      }
      // Student accounts: search by email (up to 50, newest first) and block or unblock. A blocked student can read but not book or send papers.
      if (p1 === 'accounts' && !p2 && method === 'GET') {
        const q = clean(body.q, 120).toLowerCase(), bks = await bookings(), papers = await store.all('research');
        const list = (await store.all('account')).filter(x => x.email.includes(q)).sort((x, y) => y.createdAt - x.createdAt).slice(0, 50);
        return ok({ accounts: list.map(x => ({ id: x.id, email: x.email, name: x.name, phone: x.phone || '', phoneShown: x.phone ? showPhone(x.phone) : '', blocked: !!x.blocked, blockedAt: x.blocked ? stamp(x.blocked.at) + ' by ' + x.blocked.by : '',
          created: stamp(x.createdAt), seen: stamp(x.seenAt || x.createdAt), bookings: bks.filter(b => b.account === x.id).length, papers: papers.filter(r => r.account === x.id).length })) });
      }
      if (p1 === 'accounts' && p2 && p3 === 'action' && method === 'POST') {
        const x = await store.get('account', p2); if (!x) return err(404, 'Account not found');
        if (body.action !== 'block' && body.action !== 'unblock') return err(400, 'Unknown action');
        x.blocked = body.action === 'block' ? { at: now(), by: a.name } : null;
        await store.put('account', x.id, x); await audit(a.name, body.action + 'ed student ' + maskEmail(x.email) + ' (' + x.id + ')');
        return ok({ done: true, msg: maskEmail(x.email) + (x.blocked ? ' is blocked.' : ' is unblocked.') });
      }
      // An access request: approve makes the mentor (hidden until activated) or team member (no sections); reject starts the 7-day wait.
      if (p1 === 'access-requests' && p2 && p3 === 'action' && method === 'POST') {
        let em; try { em = decodeURIComponent(p2).toLowerCase(); } catch { return err(404, 'Request not found'); }
        const r = await store.get('accessreq', em);
        // A repeated approve (a double click, a second tab) finds the request gone and the email registered: the same answer, no second email.
        // shortcut: two approves at the very same moment can both pass; the page sends one at a time. Claim the row first if two admins ever race.
        if (!r) return body.action === 'approve' && (await emailTaken(em)) ? ok({ done: true, msg: 'This email already has access.' }) : err(404, 'Request not found');
        if (r.status !== 'pending') return err(409, 'This request was already decided.');
        const what = (r.role === 'mentor' ? 'mentor' : 'team') + ' access for ' + maskEmail(em);
        if (body.action === 'approve') {
          if (await emailTaken(em)) return err(409, 'This email is already registered.');
          if (r.role === 'mentor') {
            // The admin's tick-list decides; the request alone gives no path. An older page sends none: the requested ones, ticked by default.
            const cats = cleanCats(Array.isArray(body.cats) ? body.cats : catsOf({ cats: r.areas, cat: r.area }));
            if (!cats.length) return err(400, 'Choose at least one career path for this mentor.');
            const path = PATHS.find(p => p.id === cats[0]) || {}, id = nextId(await mentors(), 'm');
            await store.put('mentor', id, { id, cat: cats[0], cats, name: r.name, role: (path.name || 'Legal') + ' mentor', about: r.bio, exp: r.years + ' yrs experience', langs: 'English', phone: r.phone, email: em, fees: { p10: 0, p20: 0 }, payout: { method: '' }, avail: defaultAvail(), active: true, hidden: true, joined: now() });
          } else {
            const id = nextId(await store.all('staff'), 's');
            await store.put('staff', id, { id, name: r.name, phone: r.phone, email: em, title: 'Team member', perms: [], active: true, joined: now() });
          }
          await store.del('accessreq', em); await audit(a.name, 'approved ' + what);
          await later(sendMail('access_approved', { email: em, name: r.name, role: r.role }, { q: r }));
          return ok({ done: true, msg: r.name + ' approved.' + (r.role === 'mentor' ? ' Add their fees and payout details, then activate them.' : ' Give them the sections they need in Team.') });
        }
        if (body.action === 'reject') {
          await store.put('accessreq', em, { ...r, status: 'rejected', decidedAt: now(), decidedBy: a.name, why: clean(body.reason, 200) });
          await audit(a.name, 'rejected ' + what);
          await later(sendMail('access_rejected', { email: em, name: r.name, role: r.role }, { q: r }));
          return ok({ done: true, msg: r.name + ' rejected. They can ask again after 7 days.' });
        }
        return err(400, 'Unknown action');
      }
      return err(404, 'Not found');
    }
  return null;
}
