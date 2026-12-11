// Every email: compose, send or schedule, quota and the due-reminder sweep.
import { REPLY_HOURS, demoMode } from '../../public/config.mjs';
import { IST, dateKey, istParts, slotMs, slotLabel, hourLabel } from '../../public/time.mjs';
import { validEmail } from '../../public/validate.mjs';
import { oneLine, rnd } from './util.mjs';

export const MASK = '••••••';   // what the outbox shows in place of a login code or an access token
const OVER = 'daily email limit reached', WAITING = 'waiting: the daily email limit for reminders is reached';

export function createMail({ store, now, env, settings, MAIL_TICK }) {
  // ----- email: every notification, confirmation and login code goes by email -----
  // Each email is recorded in an outbox the admin can read. With MAIL_LIVE, Brevo also delivers it. In demo mode
  // nothing leaves the site. With MAIL_OFF (a mail setting is missing) emails are marked held: not sent, and not sent later either. Reminders are scheduled and checked when they fall due; if the booking
  // changed in the meantime (accepted, moved, cancelled) the reminder is dropped, so no stale mail goes out.
  const SITE = String(env.SITE_URL || '').replace(/\/+$/, '');
  const MAIL_CAP = Number(env.MAIL_DAILY_CAP) || 280;   // stay under a free provider's daily limit (e.g. 300/day)
  const CODE_RESERVE = Math.min(60, Math.floor(MAIL_CAP / 4));   // the last part of the limit, which only login codes may use
  const MAIL_LIVE = !demoMode(env) && !!(env.BREVO_API_KEY && env.MAIL_FROM_EMAIL && env.MAIL_REPLY_TO);
  const MAIL_OFF = !MAIL_LIVE && !demoMode(env);
  const SIGN = '\n\nLegiloom Academia\nEvery aspiration deserves a direction';
  // The emails whose slot in the client's email document names a contact number.
  const CONTACT = '\n\nContact: +91 93419 00487', WITH_CONTACT = ['student_paid', 'student_link', 'student_reminder', 'mentor_request'];
  const first = n => String(n || '').trim().replace(/^(Adv\.?|CS|Dr\.?|Prof\.?)\s+/i, '').split(/\s+/)[0] || 'there';
  const timeOnly = key => hourLabel(+String(key).split('@')[1]);
  async function mailCtx(bookingId) {
    const b = await store.get('booking', bookingId); if (!b || b.reserved) return null;
    const m = (await store.get('mentor', b.mentorId)) || {}; const sets = await settings();
    return { b, m, wa: sets.waGroup, when: slotLabel(b.slot) + ' IST', dur: (b.duration || 20) + '-minute', fee: b.amount ? '₹' + b.amount : 'Free' };
  }
  // Builds the subject and text of one email. `c` comes from mailCtx (bookings) or is passed directly.
  function compose(kind, c) {
    const b = c.b || {}, m = c.m || {}; const help = c.wa ? '\n\nQuestions or a payment problem? Join our WhatsApp help group: ' + c.wa : '';
    // Only the token's hash is stored, so an email can carry the link only when the request that sends it holds the token
    // (c.token). Every other email points to the first one.
    const link = id => SITE + '/#track?id=' + id + '&t=' + c.token;
    const firstEmail = what => 'use the link from the first email we sent you about this ' + what + '. If we have sent you a newer link since then, use that one. Cannot find it? Reply to this email and we will send you a new one.';
    const openPage = '\n\nTo open your booking page, ' + firstEmail('booking');
    // The payment came after the 10-minute hold and the time was gone; alts is empty when the mentor has no other time.
    const late = b.payment_status === 'paid_needs_new_time', alts = (b.alts || []).map(k => '- ' + slotLabel(k) + ' IST').join('\n');
    const myBooking = c.token ? '\n\nOpen your booking page: ' + link(b.id) : openPage;
    // No link here: the record is not paid. If the money arrives later, the payment email brings the link.
    const unpaid = what => 'Your payment for ' + what + ' did not go through, or it was not completed within 10 minutes.\n\nTo try again, go back to the page where you paid, or start again at ' + SITE + '.\n\nIf money has left your account, please do not pay again. If your bank completes the payment, we will confirm it and email you. If not, your bank returns the money.';
    const refundTime = 'It usually reaches the account you paid from in 5 to 7 working days.';
    // Only for emails about a paid paper. Cleaned here too: papers saved before titles were cleaned can hold line breaks.
    const full = oneLine(c.r?.title), title = full.length > 80 ? full.slice(0, 79) + '…' : full;
    // The new-link and payment-failed emails can go to an address nobody has proved is theirs (no payment yet), so they repeat nothing the visitor typed, not even the name.
    const T = {
      student_paid: [b.pay === 'free' ? 'Request received: ' + b.id + ' with ' + m.name : 'Payment received: ' + b.id + ' with ' + m.name,
        'Hi ' + first(b.student) + ',\n\n' + (b.pay === 'free' ? 'Your free ' + c.dur + ' session request' : 'We have received your payment of ' + c.fee + ' for a ' + c.dur + ' session') + ' with ' + m.name + ' on ' + c.when + '.\n\nYour mentor will reply within ' + REPLY_HOURS + ' hours. As soon as they confirm and add the meeting link, we will email it to you.' + (c.token ? '\n\nTrack your booking any time: ' + link(b.id) : openPage) + help],
      student_link: ['Your session is confirmed: meeting link for ' + c.when,
        'Hi ' + first(b.student) + ',\n\n' + m.name + ' has confirmed your ' + c.dur + ' session on ' + c.when + '.\n\nJoin the meeting: ' + (b.link ? b.link.url : '(link coming soon)') + '\n\nBefore you join:\n- Join with your first name only. Your phone number is never shared.\n- Keep your questions ready so you make the most of the time.\n- You can also open the link from your booking page.' + openPage + help],
      student_reminder: ['Reminder: your session with ' + m.name + ' is at ' + timeOnly(b.slot) + ' today',
        'Hi ' + first(b.student) + ',\n\nYour ' + c.dur + ' session with ' + m.name + ' starts in about 1 hour, at ' + c.when + '.\n\nJoin the meeting: ' + (b.link ? b.link.url : 'your mentor will add the link on your booking page before the session') + openPage + help],
      student_newtimes: late ? ['Payment received: choose a new time for ' + b.id,
        'Hi ' + first(b.student) + ',\n\nWe have received your payment of ' + c.fee + ' for a ' + c.dur + ' session with ' + m.name + '. It reached us after the 10 minutes we could hold ' + c.when + ', and that time is no longer available.' +
        (alts ? '\n\nPlease pick a new time on your booking page:\n' + alts + '\n\nThere is no extra cost.' : '\n\nWe will write to you with a new time or a full refund.') + myBooking + help]
      : [m.name + ' offered new times for ' + b.id,
        'Hi ' + first(b.student) + ',\n\n' + m.name + ' cannot make your original time and has offered these instead:\n' + alts + '\n\nPick one on your booking page to confirm. There is no extra cost.' + openPage + help],
      student_newlink: ['Your new link for booking ' + b.id,
        'Hi there,\n\nHere is your new link for booking ' + b.id + ' with ' + m.name + ':\n' + link(b.id) + '\n\nThe old link no longer works. Keep this email and do not share the link: anyone who has it can open your booking.' + help],
      student_payfail: ['Payment not completed: ' + b.id, 'Hi there,\n\n' + unpaid('booking ' + b.id) + help],
      student_refund_started: ['Refund started for ' + b.id, 'Hi ' + first(b.student) + ',\n\nWe have started a full refund of ' + c.fee + ' for booking ' + b.id + ' with ' + m.name + '. The session is cancelled.\n\nWe will email you again when the refund is complete. ' + refundTime + help],
      student_refund: ['Refund processed for ' + b.id, 'Hi ' + first(b.student) + ',\n\nWe have refunded ' + c.fee + ' for booking ' + b.id + ' with ' + m.name + '. ' + refundTime + help],
      mentor_request: ['New session request from ' + b.student,
        'Hi ' + first(m.name) + ',\n\n' + b.student + ' has booked a ' + c.dur + ' session with you for ' + c.when + '.\n\nPlease open your mentor portal and accept it, or offer other times, within ' + REPLY_HOURS + ' hours:\n' + SITE + '/#/mentor\n\nYou will see their college, degree and question there.'],
      mentor_pending: ['Reminder: ' + b.student + ' is waiting for your reply',
        'Hi ' + first(m.name) + ',\n\nThe session request from ' + b.student + ' for ' + c.when + ' is still waiting for your reply. Please accept it or offer other times on your portal:\n' + SITE + '/#/mentor'],
      mentor_confirmed: ['Booking confirmed: ' + b.student + ', ' + c.when,
        'Hi ' + first(m.name) + ',\n\nYou have confirmed a ' + c.dur + ' session with ' + b.student + ' on ' + c.when + ' (booking ' + b.id + ').\n\n' + (b.link ? 'Your meeting link is saved and the student has it.' : 'Next step: create a new Zoom meeting for this session and paste the link on the booking in your portal. The student gets it by email straight away.') + '\n\n' + SITE + '/#/mentor'],
      mentor_today: ['Today: session with ' + b.student + ' at ' + timeOnly(b.slot),
        'Hi ' + first(m.name) + ',\n\nYou have a ' + c.dur + ' session today with ' + b.student + ' at ' + c.when + '.\n\n' + (b.link ? 'Meeting link: ' + b.link.url : 'You have not added the meeting link yet. Please add it on your portal now so the student can join.') + '\n\n' + SITE + '/#/mentor'],
      login_code: ['Your Legiloom Academia login code', 'Hi ' + first(c.name) + ',\n\nYour one-time login code is: ' + (c.code || MASK) + '\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this email.'],
      research_paid: ['We have received your paper: ' + c.r?.id, 'Hi ' + first(c.r?.name) + ',\n\nWe have received your payment of ₹' + c.r?.fee + ' and your paper "' + title + '".\n\nYour plagiarism and AI-content report will be ready within 48 hours. ' + (c.token ? 'Track it any time: ' + link(c.r?.id) : 'To track it, ' + firstEmail('paper')) + help],
      research_payfail: ['Payment not completed: ' + c.r?.id, 'Hi there,\n\n' + unpaid('paper ' + c.r?.id) + help],
      research_refund_started: ['Refund started for ' + c.r?.id, 'Hi ' + first(c.r?.name) + ',\n\nWe have started a full refund of ₹' + c.r?.fee + ' for your paper "' + title + '" (' + c.r?.id + '). The submission is cancelled.\n\nWe will email you again when the refund is complete. ' + refundTime + help],
      research_refund: ['Refund processed for ' + c.r?.id, 'Hi ' + first(c.r?.name) + ',\n\nWe have refunded ₹' + c.r?.fee + ' for your paper "' + title + '" (' + c.r?.id + '). ' + refundTime + help],
      research_newlink: ['Your new link for paper ' + c.r?.id, 'Hi there,\n\nHere is your new link for paper ' + c.r?.id + ':\n' + link(c.r?.id) + '\n\nThe old link no longer works. Keep this email and do not share the link: anyone who has it can open your submission.' + help],
      research_result: ['Your report is ready: ' + c.r?.id, 'Hi ' + first(c.r?.name) + ',\n\nYour plagiarism and AI-content report for "' + title + '" is ready.\n\nSimilarity: ' + (c.r?.result || {}).plag + '%\nAI-content indicator: ' + (c.r?.result || {}).ai + '%\n\nTo read the reviewer\'s notes and download the full report, ' + firstEmail('paper') + help]
    };
    const t = T[kind] || [kind, ''];
    return { subject: t[0], body: t[1] + (WITH_CONTACT.includes(kind) ? CONTACT : '') + SIGN };
  }
  const MAIL_LABEL = { student_paid: 'Payment received', student_link: 'Meeting link', student_reminder: '1-hour reminder', student_newtimes: 'New times offered', student_newlink: 'New access link', student_payfail: 'Payment not completed', student_refund_started: 'Refund started', student_refund: 'Refund done', research_payfail: 'Payment not completed', research_refund_started: 'Refund started', research_refund: 'Refund done', mentor_request: 'New request', mentor_pending: 'Reply reminder', mentor_confirmed: 'Booking confirmed', mentor_today: 'Session today', login_code: 'Login code', research_paid: 'Paper received', research_newlink: 'New access link', research_result: 'Report ready' };
  // Hands one email to Brevo. Returns '' when it was accepted, else a short reason for the outbox.
  // The reason never quotes Brevo's reply or the thrown error: either can repeat the key or the text.
  async function deliver(to, { subject, body }) {
    try {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST', signal: AbortSignal.timeout(8000),
        headers: { 'content-type': 'application/json', 'api-key': env.BREVO_API_KEY },
        body: JSON.stringify({ sender: { name: env.MAIL_FROM_NAME, email: env.MAIL_FROM_EMAIL }, replyTo: { email: env.MAIL_REPLY_TO }, to: [{ email: to }], subject, textContent: body })
      });
      return r.ok ? '' : 'email provider answered ' + r.status;
    } catch (e) { return 'email provider could not be reached'; }
  }
  // Writes the text into the outbox record and, when live, delivers it. `secret` goes only into the delivered copy.
  async function sendNow(rec, ctx, secret) {
    const c = compose(rec.kind, ctx); rec.subject = c.subject; rec.body = c.body; rec.status = 'sent';
    if (MAIL_OFF) { rec.status = 'held'; rec.why = 'email is not set up on this site'; return; }
    const why = MAIL_LIVE ? await deliver(rec.to, secret ? compose(rec.kind, { ...ctx, ...secret }) : c) : '';
    if (why) { rec.status = 'failed'; rec.why = why; }
  }
  // Sends (records) an email now, or schedules it for `opts.at`. `opts.cond` = what the booking must still look like when it falls due.
  // `opts.secret` = a login code or access token: the delivered email has it, the outbox shows MASK. A scheduled email cannot carry one.
  // Returns the status it was recorded with.
  async function sendMail(kind, to, ctx, opts) {
    opts = opts || {}; if (!to || !validEmail(to.email)) return;
    if (opts.secret) ctx = { ...ctx, ...Object.fromEntries(Object.keys(opts.secret).map(k => [k, MASK])) };
    const t = now(); const due = opts.at && opts.at > t;
    const rec = { id: 'ML' + t + rnd(4), kind, to: to.email, toName: to.name, role: to.role, bookingId: (ctx && ctx.b && ctx.b.id) || (ctx && ctx.r && ctx.r.id) || '', created: t, at: due ? opts.at : t, status: due ? 'scheduled' : 'sent', cond: opts.cond || null };
    if (!due) {
      if (await mailQuota(kind)) await sendNow(rec, ctx, opts.secret);
      else if (opts.cond) { rec.subject = compose(kind, ctx).subject; rec.status = 'scheduled'; rec.why = WAITING; }   // a reminder: processMail tries again
      else { const c = compose(kind, ctx); rec.subject = c.subject; rec.body = c.body; rec.status = 'skipped'; rec.why = OVER; }
    } else rec.subject = compose(kind, ctx).subject;
    await store.put('mail', rec.id, rec);
    return rec.status;
  }
  // Counts today's emails. Close to the daily limit reminders give way first, then everything except login codes.
  function mailQuota(kind) {
    if (MAIL_OFF) return true;   // nothing is sent, so nothing counts
    const rest = MAIL_CAP - CODE_RESERVE, reminder = /pending|reminder|today/.test(kind);
    return store.bump('mailcount', dateKey(istParts(now())), kind === 'login_code' ? MAIL_CAP : reminder ? rest * 0.9 : rest);
  }
  // Booking emails in one place: who gets what at each step. `token`: the student's access token, when this request holds it.
  async function bookingMails(event, bookingId, token) {
    const c = await mailCtx(bookingId); if (!c) return; const { b, m } = c;
    // drop scheduled reminders that no longer fit this booking (accepted, moved, cancelled...)
    for (const x of await store.all('mail')) {
      if (x.bookingId !== b.id || x.status !== 'scheduled' || !x.cond) continue;
      const k = x.cond; if ((k.status && k.status !== b.status) || (k.slot && k.slot !== b.slot) || (k.mentorId && k.mentorId !== b.mentorId)) { x.status = 'cancelled'; x.why = 'no longer needed: the booking changed'; await store.put('mail', x.id, x); }
    }
    const student = { email: b.email, name: b.student, role: 'student' }, mentor = { email: m.email, name: m.name, role: 'mentor' };
    if (event === 'booked') {
      await sendMail('student_paid', student, c, token && { secret: { token } }); await sendMail('mentor_request', mentor, c);
      // up to 2 reply reminders, only if the request is still waiting by then
      for (const h of [4, 9]) await sendMail('mentor_pending', mentor, c, { at: b.createdAt + h * 3600000, cond: { status: 'await', mentorId: b.mentorId, slot: b.slot } });
    }
    if (event === 'confirmed') {
      await sendMail('mentor_confirmed', mentor, c);
      if (b.link && b.link.url) await sendMail('student_link', student, c);
      const cond = { status: 'confirmed', mentorId: b.mentorId, slot: b.slot };
      const start = slotMs(b.slot); const p = istParts(start);
      if (start <= now()) return;
      await sendMail('student_reminder', student, c, { at: start - 3600000, cond });
      await sendMail('mentor_today', mentor, c, { at: Math.min(Date.UTC(p.y, p.m, p.d, 8) - IST, start - 3600000), cond });
    }
    if (event === 'link') await sendMail('student_link', student, c);
    if (event === 'newtimes') await sendMail('student_newtimes', student, c, token && { secret: { token } });
    const plain = { payfail: 'student_payfail', refund_started: 'student_refund_started', refund: 'student_refund' }[event];
    if (plain) await sendMail(plain, student, c);
  }
  // Sends scheduled emails that have fallen due and returns how many ended in each state. The cron Worker (workers/cron) runs it on time,
  // with force. Visitors' requests still run it, at most every 20 seconds per server instance, so without the Worker reminders are late, not lost.
  // Over the daily limit a reminder waits: every run tries it again until the session starts or the day ends in India.
  // shortcut: one email after another, about 7 database calls each, so one run handles about 6 on Workers Free (50 calls a request) and 140 on Workers Paid; batch the calls if more are ever due at once.
  async function processMail(force) {
    const done = { sent: 0, failed: 0, waiting: 0, skipped: 0, cancelled: 0 };
    const t = now(); if (!force && t - MAIL_TICK.at < 20000) return done; MAIL_TICK.at = t;
    const due = (await store.all('mail')).filter(x => x.status === 'scheduled' && x.at <= t).sort((x, y) => x.at - y.at);
    for (const x of due) {
      if (!(await store.add('mailsend', x.id, { at: now() }))) {
        // Another run has it. If that run died before recording the result, say so after 10 minutes; sending again could send it twice.
        const claim = await store.get('mailsend', x.id);
        if (!claim || claim.at > t - 600000) continue;
        x.status = 'failed'; x.why = 'sending was interrupted, so it may not have arrived';
      } else try {
        const c = x.bookingId ? await mailCtx(x.bookingId) : null;
        const k = x.cond || {}; const b = c && c.b;
        const still = b && (!k.status || b.status === k.status) && (!k.slot || b.slot === k.slot) && (!k.mentorId || b.mentorId === k.mentorId);
        const started = still && slotMs(b.slot) <= now(), waited = x.why === WAITING;
        if (!still) { x.status = 'cancelled'; x.why = 'booking changed before it was due'; }
        else if (waited && (started || dateKey(istParts(x.at)) !== dateKey(istParts(t)))) { x.status = 'skipped'; x.why = OVER; }
        else if (started) { x.status = 'cancelled'; x.why = 'the session had already started'; }
        else if (!(await mailQuota(x.kind))) x.why = WAITING;
        else { x.at = now(); x.why = ''; await sendNow(x, c); }
      } catch (e) {
        console.error('Email not sent: ' + x.id + ' ' + x.kind);   // never the error: it can quote the booking
        x.status = 'failed'; x.why = 'the email could not be prepared';
      }
      await store.put('mail', x.id, x);
      if (x.status === 'scheduled') await store.del('mailsend', x.id);   // waiting: give the claim back, after the record is written
      done[x.status === 'scheduled' ? 'waiting' : x.status]++;
    }
    return done;
  }

  return { mailCtx, compose, sendMail, bookingMails, processMail, MAIL_CAP, MAIL_LABEL, MAIL_LIVE, MAIL_OFF };
}
