// Booking data and views: settings, mentors and bookings lists, ids, and the shapes sent to each role.
import { PATHS, DEFAULT_SETTINGS } from '../../public/config.mjs';
import { slotMs, slotLabel, stamp, monthStart } from '../../public/time.mjs';
import { showPhone } from '../../public/validate.mjs';
import { withoutHash } from './auth.mjs';
import { paymentStatus } from './payments.mjs';

export const CHANGED = 'This just changed, so nothing was saved. Look at it again and repeat the action.';   // 409: a payment, a refund or another person was faster

// A mentor's 10-min and 20-min fees (₹). 0 = free, in demo mode only; on production the admin cannot save it and no booking opens.
export function mentorFees(m) {
  const f = (m && m.fees) || {}; const d = m && m.cat === 'research' ? [0, 0] : [199, 349];
  return { p10: Number.isFinite(f.p10) ? f.p10 : d[0], p20: Number.isFinite(f.p20) ? f.p20 : d[1] };
}

// A mentor's allowed career paths: cats, set only by the admin. A mentor saved before Task 32b has only cat.
export const catsOf = m => (m && Array.isArray(m.cats) && m.cats.length ? m.cats : m && m.cat ? [m.cat] : []);
// Staff rejected this paper. While its refund is being asked for, or after Razorpay refused it, the paper is not cancelled and so not rejected.
const rejected = r => !!r.rejection && r.status === 'cancelled';
// The admin changed the time and the mentor has not confirmed it. moved: { from: the time before it ('' when the same), told: the student was emailed that it moves }.
export const isMoving = b => b.status === 'await' && !!b.moved;
// Paths sent by a form: real ones (not "Something else"), each once, in the order given.
export const cleanCats = list => [...new Set(Array.isArray(list) ? list : [])].filter(id => PATHS.some(p => p.id === id && !p.other));

export function createBookings({ store, now, can }) {
  // Sessions run on Zoom: the mentor pastes a Zoom meeting link on the confirmed booking; only the booked student sees it.
  const LINK_HOSTS = /^([a-z0-9-]+\.)?zoom\.us$/i;
  function cleanLink(raw) {
    let t = String(raw || '').trim(); if (!/^[a-z]+:\/\//i.test(t)) t = 'https://' + t;
    let u; try { u = new URL(t); } catch (e) { return ''; }
    if (u.protocol !== 'https:' || u.username || u.password || !LINK_HOSTS.test(u.hostname)) return '';
    return u.toString().slice(0, 300);
  }
  async function settings() { return Object.assign({}, DEFAULT_SETTINGS, (await store.get('meta', 'settings')) || {}); }

  // Settings shown in the admin console, limited to what each person's sections use.
  function settingsFor(a, sets) {
    if (a.owner) return { checkFee: sets.checkFee, removePct: sets.removePct, declineLimit: sets.declineLimit, autoPause: sets.autoPause, waGroup: sets.waGroup };
    const o = {};
    if (can(a, 'research')) { o.checkFee = sets.checkFee; o.removePct = sets.removePct; }
    if (can(a, 'alerts')) { o.declineLimit = sets.declineLimit; o.autoPause = sets.autoPause; }
    return o;
  }

  async function mentors() { return (await store.all('mentor')).sort((a, b) => (parseInt(a.id.slice(1)) || 0) - (parseInt(b.id.slice(1)) || 0)); }
  async function bookings() { return (await store.all('booking')).filter(b => !b.reserved).sort((a, b) => b.createdAt - a.createdAt); }
  async function pathsLive(ms) {
    ms = ms || await mentors(); const live = (await store.get('meta', 'live')) || {};
    return PATHS.map(p => Object.assign({}, p, { avail: !p.other && (p.avail || !!live[p.id] || ms.some(m => catsOf(m).includes(p.id) && m.active !== false && !m.hidden)) }));
  }

  async function newId(tbl, metaKey, prefix, start) {
    const seq = (await store.get('meta', metaKey)) || { n: start };
    for (let n = seq.n + 1; n < seq.n + 500; n++) {
      if (await store.add(tbl, prefix + n, { reserved: true, createdAt: now() })) { await store.put('meta', metaKey, { n }); return prefix + n; }
    }
    return prefix + Date.now();
  }
  async function declinesThisMonth(mentorId, m) { m = m || await store.get('mentor', mentorId); const from = Math.max(monthStart(now()), (m && m.declineReset) || 0); return (await store.all('declog')).filter(d => d.mentorId === mentorId && d.at >= from && !d.adminTime); }
  // Messages of one booking (keys start with "<bookingId>:"), optionally only those newer than `since` (ms).
  async function msgsFor(bookingId, since) {
    const rows = store.prefix ? await store.prefix('msg', bookingId + ':') : (await store.all('msg')).filter(m => m.b === bookingId);
    return rows.filter(m => m.b === bookingId && (!since || m.at > since)).sort((a, b) => a.at - b.at).map(m => ({ from: m.from, text: m.text, at: stamp(m.at), ts: m.at }));
  }

  // A record for the admin console. Razorpay's ids leave the server only for the owner.
  function paidView(d, owner) {
    const v = Object.assign(withoutHash(d), { payment_status: paymentStatus(d) });
    if (!owner) { delete v.order; delete v.pid; delete v.payment_problem; if (v.refund) v.refund = { started_by: v.refund.started_by, started_at: v.refund.started_at, done_at: v.refund.done_at }; }
    return v;
  }
  function adminView(b, mmap, fbmap, full, withGuardian, owner) {
    const v = Object.assign(paidView(b, owner), { mentor: (mmap[b.mentorId] || {}).name || 'Unassigned', slotLabel: slotLabel(b.slot), created: stamp(b.createdAt), alts: (b.alts || []).map(k => ({ key: k, label: slotLabel(k) })), feedback: fbmap[b.id] || null, verify: b.verify || { mentor: false, student: false } });
    // not full: payouts only, which needs no contact, question, review or Zoom link
    if (full) v.phoneShown = showPhone(b.phone); else { v.phone = ''; v.phoneShown = 'hidden'; v.email = ''; delete v.link; delete v.doubt; delete v.challenge; delete v.review; for (const k of ['utr', 'proof', 'pin', 'refund']) delete v[k]; }
    if (!withGuardian) delete v.guardian;   // the owner and bookings staff only
    return v;
  }
  function mentorView(b, fbmap, mm, sets) {
    return { id: b.id, duration: b.duration || 20, amount: b.amount || 0, student: b.student, college: b.college, degree: b.degree + ' · Semester ' + b.sem, lang: b.lang, doubt: b.doubt, challenge: b.challenge,
      slot: b.slot, slotLabel: slotLabel(b.slot), status: b.status, alts: (b.alts || []).map(k => ({ key: k, label: slotLabel(k) })),
      free: b.pay === 'free', paper: b.paper || null, review: b.review || '', verified: !!b.verified, mentorMarked: !!b.mentorMarked,
      feedback: fbmap[b.id] ? { rating: fbmap[b.id].rating, text: fbmap[b.id].text } : null, messages: mm[b.id] || [], link: b.link ? b.link.url : '', moved: isMoving(b) ? { from: b.moved.from && slotLabel(b.moved.from) } : null };
  }
  async function studentView(b) {
    const m = await store.get('mentor', b.mentorId); const fb = await store.get('feedback', b.id); const sets = await settings();
    const alts = (b.alts || []).filter(k => slotMs(k) > now()), moving = isMoving(b);   // moving: the new time and the Zoom link stay hidden until the mentor confirms
    return { id: b.id, student: b.student, mentor: (m || {}).name || '', mentorRole: (m || {}).role || '', moving, slotLabel: moving ? 'New time being confirmed' : slotLabel(b.slot), pay: b.pay, payment_status: paymentStatus(b), status: b.status, needsTime: !!b.needsTime, duration: b.duration || 20, amount: b.amount || 0, email: b.email ? b.email.replace(/^(.)[^@]*(@.*)$/, '$1•••$2') : '',
      alts: alts.map(k => ({ key: k, label: slotLabel(k) })), altsPassed: b.status === 'repick' && !!(b.alts || []).length && !alts.length,
      messages: await msgsFor(b.id), review: b.review || '', paper: b.paper ? { name: b.paper.name } : null, fileRemoved: b.fileRemoved || '',
      feedback: fb ? { rating: fb.rating, text: fb.text, held: fb.held } : null, canFeedback: b.status === 'done', free: b.pay === 'free', link: b.link && !moving ? b.link.url : '' };
  }
  function researchStudentView(r) {
    const left = r.dueAt - now();
    return { id: r.id, title: r.title, ptype: r.ptype, service: r.service, fee: r.fee, pay: r.pay, payment_status: paymentStatus(r), status: r.status, created: stamp(r.createdAt), due: stamp(r.dueAt), hoursLeft: Math.max(0, Math.ceil(left / 3600000)),
      result: r.result ? { plag: r.result.plag, ai: r.result.ai, summary: r.result.summary, hasReport: !!r.result.report, at: stamp(r.result.at) } : null, file: r.file ? r.file.name : '', fileRemoved: r.fileRemoved || '',
      words: r.words, removePct: r.removePct, rejection: rejected(r) ? { words: r.rejection.words, found: r.rejection.found } : null };
  }

  return { settings, settingsFor, mentors, bookings, pathsLive, newId, declinesThisMonth, msgsFor, paidView, adminView, mentorView, studentView, researchStudentView, cleanLink };
}
