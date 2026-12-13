// Payments: opening a Razorpay order, deciding that a record is paid, the webhook, expiry and refunds.
// Every change of payment_status goes through store.swap, so two requests about one payment can never both act on it.
import { REPLY_HOURS, demoHost, demoMode } from '../../public/config.mjs';
import { DAY, slotMs } from '../../public/time.mjs';
import { rnd } from './util.mjs';

export const PAY_HOLD_MS = 600000;   // a time is held this long for an unpaid student
const TICK = { at: 0 };   // shared by every request handled in the same server instance
const enc = new TextEncoder();

// 'live' (production, live keys), 'test' (staging or local, test keys), 'demo' (demo mode without any key: the payment is pretended) or 'off'.
// SITE_GUESSED: no SITE_URL was set and the request's own address stands in for it, which is not enough to take real money.
export function paymentsMode(env) {
  const keys = [env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET, env.RAZORPAY_WEBHOOK_SECRET], all = keys.every(Boolean), id = String(env.RAZORPAY_KEY_ID || '');
  if (demoHost(env)) return all && id.startsWith('rzp_test_') ? 'test' : !keys.some(Boolean) && demoMode(env) ? 'demo' : 'off';
  return all && id.startsWith('rzp_live_') && /^https:\/\/[^/]+\.[^/]+/.test(env.SITE_URL || '') && !env.SITE_GUESSED ? 'live' : 'off';
}
// The payment status of any record, also one saved before payment_status existed.
export const paymentStatus = d => d.payment_status || { paid: 'paid', manual: 'paid', free: 'paid', failed: 'failed', refunded: 'refunded' }[d.pay] || 'pending';
// Where a record keeps the student's file. When an unpaid record ends, the file is deleted and fileRemoved keeps its name, so the student can be asked for it again after paying.
export const FILE_IN = { booking: 'paper', research: 'file' };
export const FULL = 'We cannot take more files right now, so nothing was saved and nothing was charged. Please try again in about 15 minutes.';
const paise = (tbl, d) => Math.round((tbl === 'booking' ? d.amount : d.fee) * 100);
// The fields of a paid record. Mentor payouts (Task 30) read them; see "Payment fields" in the README.
export const paidFields = (tbl, d, at) => ({ payment_status: 'paid', payment_received_at: at, amount_received_paise: paise(tbl, d), payment_problem: '' });

// crypto.subtle.verify compares the whole HMAC in constant time.
async function signed(secret, bytes, sig) {
  if (typeof sig !== 'string' || !/^[0-9a-f]{64}$/.test(sig)) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, Uint8Array.from(sig.match(/../g), h => parseInt(h, 16)), bytes);
}

export function createPayments({ store, now, env, rz, waitUntil, audit, mailAccess, settings, sendMail, bookingMails, claimSlot, offerSlots, altChoicesFor, checkFile, saveFile, dropFile }) {
  const mode = paymentsMode(env), real = mode === 'live' || mode === 'test';
  const ok = data => ({ status: 200, data }), err = (status, error) => ({ status, data: { error } });

  const MAILS = { booked: 'research_paid', refund_started: 'research_refund_started', refund: 'research_refund' };
  async function notify(tbl, d, event, token) {
    if (tbl === 'booking') return bookingMails(event, d.id, token);
    return sendMail(MAILS[event], { email: d.email, name: d.name, role: 'student' }, { r: d, wa: (await settings()).waGroup }, token && { secret: { token } });
  }
  // Razorpay wants its answer within 5 seconds, so emails and the sweep run after the reply where the platform allows it.
  function later(job) {
    const p = job.catch(() => console.error('A payment email or check failed.'));   // never the error: it can quote the record
    if (!waitUntil) return p;
    waitUntil(p);
  }
  // Writes a note for the owner's Transactions list.
  async function note(tbl, id, payment_problem) {
    const d = await store.get(tbl, id); if (d && d.payment_problem !== payment_problem) await store.swap(tbl, id, d, { ...d, payment_problem });
  }

  // Starts a payment, or a new try of the same one: a paid order takes no second payment, so reusing it rules out paying twice.
  // Sets the fields on d (the caller saves it) and returns what Checkout needs, or null when Razorpay gave no order.
  async function open(tbl, d) {
    if (!(d.order && (await store.get('payorder', d.order)))) {
      let o;
      try { o = await rz.order({ amount: paise(tbl, d), currency: 'INR', receipt: d.id + '-' + now().toString(36) }); }
      catch (e) { console.error('No Razorpay order for ' + d.id + ': ' + e.message); return null; }
      await store.put('payorder', o.id, { tbl, id: d.id });   // how a webhook finds the record
      d.order = o.id;
    }
    const t = now(), until = t + PAY_HOLD_MS;
    Object.assign(d, { pay: 'pending', payment_status: 'pending', payment_started_at: t, payment_hold_until: until });
    await store.put('payhold', d.id + ':' + until, { tbl, id: d.id, until });
    return { id: d.order, keyId: env.RAZORPAY_KEY_ID, amount: paise(tbl, d) };
  }

  // A payment ended without money. Only a pending record can end this way, so a late event never undoes a payment.
  // No email: nobody has proved that the address is theirs, and abandoned records would use up the day's emails. The tracking page shows it.
  async function close(tbl, id, to, applies) {
    const prev = await store.get(tbl, id);
    if (!prev || paymentStatus(prev) !== 'pending' || !applies(prev)) return;
    const key = FILE_IN[tbl], file = prev[key];
    if (!(await store.swap(tbl, id, prev, { ...prev, pay: 'failed', payment_status: to, ...(file && { [key]: null, fileRemoved: file.name }) }))) return;
    if (file) await dropFile(file.id);   // after the swap: a payment that won keeps its file
    if (tbl === 'booking') await store.slotRelease(id, [], 'held');   // not a row that a payment arriving now has just booked
    await audit('system', id + (to === 'failed' ? ' payment failed' : ' was not paid in time'));
  }

  // The only place that marks a record paid by Razorpay. p: a captured payment, from a signed webhook or fetched from Razorpay.
  // token: the student's access token when this request holds it; otherwise the email carries a second one.
  async function settle(tbl, id, p, token) {
    let claimed = false;
    for (let i = 0; i < 8; i++) {
      const prev = await store.get(tbl, id); if (!prev || prev.reserved) return 'unknown';
      const ps = paymentStatus(prev), t = now();
      if (prev.pid || ps.startsWith('refund')) {
        if (claimed) await store.slotRelease(id, prev.status === 'repick' ? prev.alts : prev.slot);   // times this losing request claimed
        return 'paid';
      }
      if (p.currency !== 'INR' || p.amount !== paise(tbl, prev)) { await note(tbl, id, 'Razorpay took a different amount or currency than this record asks for. Check it in the Razorpay dashboard.'); return 'mismatch'; }
      if (ps === 'paid' || ps === 'paid_needs_new_time') {   // staff marked it paid by hand before the payment arrived
        if (await store.swap(tbl, id, prev, { ...prev, pid: p.id, payment_problem: 'Marked paid by hand, then Razorpay received a payment too. Check that the student did not pay twice.' })) return 'paid';
        continue;
      }
      const next = { ...prev, ...paidFields(tbl, prev, t), pay: 'paid', pid: p.id, createdAt: t };
      if (tbl === 'booking') {
        const m = await store.get('mentor', prev.mentorId), works = m && m.active !== false && !m.hidden; claimed = true;
        // the mentor still needs time to answer
        if (works && slotMs(prev.slot) > t + REPLY_HOURS * 3600000 && (await claimSlot(prev.mentorId, prev.slot, id))) next.status = 'await';
        else Object.assign(next, { status: 'repick', payment_status: 'paid_needs_new_time', alts: works ? await offerSlots(prev.mentorId, (await altChoicesFor(prev.mentorId)).map(x => x.key), id, 4) : [] });
      } else Object.assign(next, { status: 'received', dueAt: t + 2 * DAY });
      const link = token || (await mailAccess(next));
      if (!(await store.swap(tbl, id, prev, next))) continue;
      if (next.status === 'repick') await store.slotRelease(id, next.alts);
      await audit('system', id + ' payment of ₹' + p.amount / 100 + ' received' + (next.status === 'repick' ? ', but its time is gone: new time needed' : ''));
      await later(notify(tbl, next, next.status === 'repick' ? 'newtimes' : 'booked', link));
      if (next[FILE_IN[tbl]]) await store.del('unpaidfile', next[FILE_IN[tbl]].id);   // paid: the file stays and no longer counts as unpaid
      return 'paid';
    }
    throw new Error('The record kept changing.');   // a webhook answers 500 and Razorpay sends it again
  }

  // What Checkout gave the page. Returns null (look at the record for the result) or an error reply.
  async function confirm(tbl, d, body) {
    const pid = body.razorpay_payment_id;
    if (!real) return err(404, 'Not found');
    if (!d.order || body.razorpay_order_id !== d.order || typeof pid !== 'string' || !/^pay_\w{1,40}$/.test(pid) || !(await signed(env.RAZORPAY_KEY_SECRET, enc.encode(d.order + '|' + pid), body.razorpay_signature))) return err(400, 'We could not confirm this payment. If money left your account, do not pay again: we check every payment with Razorpay and email you.');
    let p; try { p = await rz.payment(pid); } catch (e) { return null; }   // still pending: the webhook or the sweep confirms it
    if (!p || p.order_id !== d.order || p.status !== 'captured') return null;
    return (await settle(tbl, d.id, p, body.token)) === 'mismatch' ? err(409, 'The amount paid does not match this request, so it is not confirmed. We will check it and write to you.') : null;
  }

  // The file again, for a paid record whose first file was deleted with an unfinished payment. Returns null, or an error reply.
  // A paper's 48 hours start when its file is here.
  async function attach(tbl, d, f) {
    if (!d.fileRemoved || !paymentStatus(d).startsWith('paid') || ['done', 'cancelled'].includes(d.status)) return err(400, 'This request does not need a file now.');
    const c = checkFile(f, 'file'); if (c.error) return err(400, c.error);
    const file = await saveFile(c.file, { type: tbl, id: d.id });
    if (!(await store.swap(tbl, d.id, d, { ...d, [FILE_IN[tbl]]: file, fileRemoved: '', ...(tbl === 'research' && { dueAt: now() + 2 * DAY }) }))) { await dropFile(file.id); return err(409, 'This request just changed. Open your link again and check whether the file is there.'); }
    await audit('system', d.id + ' file attached again after the payment');
    return null;
  }

  // Ends unpaid records whose 10 minutes are over. Asks Razorpay first, because a webhook can be late or lost.
  // shortcut: 10 records a run (the cron Worker runs it, and visitors' requests every 20 seconds), raise it if more are ever due at once.
  async function sweep(force) {
    const t = now(); if (!real || (!force && t - TICK.at < 20000)) return; TICK.at = t;
    for (const x of (await store.all('payhold')).filter(h => h.until <= t).slice(0, 10)) {
      const d = await store.get(x.tbl, x.id);
      if (d && paymentStatus(d) === 'pending' && d.payment_hold_until === x.until) {
        let list;
        try { list = await rz.orderPayments(d.order); }
        catch (e) { if (e.status !== 400 && e.status !== 404) { console.error('Payment check for ' + d.id + ' will be tried again: ' + e.message); continue; } list = []; }   // 400 or 404: these keys do not know the order
        const paid = list.find(p => p.status === 'captured');
        if (paid) await settle(x.tbl, x.id, paid);
        await close(x.tbl, x.id, 'expired', r => r.payment_hold_until === x.until);   // does nothing once it is paid
      }
      await store.del('payhold', x.id + ':' + x.until);
    }
    // What the normal path left behind: a request that stopped half way, or a record that staff marked paid.
    for (const f of (await store.all('unpaidfile')).filter(x => x.at <= t - PAY_HOLD_MS).slice(0, 10)) {
      const { type, id } = f.owner, d = await store.get(type, id), ps = d && d[FILE_IN[type]]?.id === f.id ? paymentStatus(d) : '';
      if (ps === 'pending') continue;   // tried again, or Razorpay did not answer: its hold ends above
      if (ps.startsWith('paid') || ps.startsWith('refund')) await store.del('unpaidfile', f.id); else await dropFile(f.id);
    }
  }

  // Runs with every request.
  const tick = () => (real ? later(sweep()) : undefined);

  // Razorpay confirmed the refund.
  async function refunded(tbl, id, refundId) {
    for (let i = 0; i < 8; i++) {
      const prev = await store.get(tbl, id), t = now(); if (!prev || paymentStatus(prev) === 'refunded') return;
      const next = { ...prev, pay: 'refunded', payment_status: 'refunded', status: 'cancelled', refund: { started_by: 'Razorpay dashboard', started_at: t, key: '', ...prev.refund, id: refundId, problem: '', done_at: t } };
      if (!(await store.swap(tbl, id, prev, next))) continue;
      if (tbl === 'booking') await store.slotRelease(id);
      await audit('system', id + ' refund completed');
      await later(notify(tbl, next, 'refund'));
      return;
    }
    throw new Error('The record kept changing.');
  }

  const stuck = d => paymentStatus(d) === 'refund_started' && (!d.refund?.id || !!d.refund.problem);   // the last try got no answer or failed
  const canRefund = d => (stuck(d) || paymentStatus(d).startsWith('paid')) && d.pay !== 'free' && (mode === 'demo' || (real && !!d.pid));
  // The owner sends the full amount back. The route checks that it is the owner.
  async function refund(tbl, id, who) {
    const prev = await store.get(tbl, id), old = prev.refund || {}, again = stuck(prev);
    if (prev.pay === 'free' || (!again && !paymentStatus(prev).startsWith('paid'))) return err(400, 'Only a paid record can be refunded.');
    const sum = prev.amount_received_paise || paise(tbl, prev), rupees = '₹' + sum / 100;
    if (mode === 'demo') { await audit(who, id + ' refund of ' + rupees + ' started'); await refunded(tbl, id, ''); return ok({ done: true, msg: 'refunded ' + rupees + ' (demo)' }); }
    if (!real) return err(503, 'Razorpay is not set up on this site, so no refund can be sent.');
    if (!prev.pid) return err(400, 'This was marked paid by hand, so Razorpay has no payment to send back. Return the money yourself.');
    const rf = again && old.key ? { ...old, problem: '' } : { id: '', key: 'refund_' + id + '_' + rnd(10), started_by: who, started_at: now(), problem: '' };
    const started = { ...prev, payment_status: 'refund_started', status: 'cancelled', refund: rf };
    if (!(await store.swap(tbl, id, prev, started))) return err(409, 'This record just changed. Look at it again before you refund it.');
    await audit(who, id + ' refund of ' + rupees + ' started');
    let r;
    try { r = await rz.refund(prev.pid, sum, rf.key); if (r.status === 'failed') throw Object.assign(new Error('refund failed'), { status: 400, description: '' }); }
    catch (e) {
      const refused = e.status >= 400 && e.status < 500 && ![408, 409, 429].includes(e.status);   // a clear no; anything else may have worked
      const problem = refused ? 'Razorpay refused the refund' + (e.description ? ': ' + e.description : '.') : 'Razorpay did not answer, so the refund may have started. Press Refund again: the money cannot go back twice.';
      await store.swap(tbl, id, started, refused && !again ? prev : { ...started, refund: { ...rf, key: refused ? '' : rf.key, problem } });
      await audit('system', id + (refused ? ' refund refused by Razorpay' : ' refund not confirmed yet'));
      return err(502, problem);
    }
    if (r.status === 'processed') await refunded(tbl, id, r.id);
    else if (await store.swap(tbl, id, started, { ...started, refund: { ...rf, id: r.id } })) {   // false: the webhook was faster
      if (tbl === 'booking') await store.slotRelease(id);
      await later(notify(tbl, started, 'refund_started'));
    }
    return ok({ done: true, msg: 'refund of ' + rupees + ' started' });
  }

  // raw: the body's bytes exactly as sent. The signature covers those bytes, so nothing is parsed before it is checked.
  // The event id is stored after the work is done: if the work fails, Razorpay's next delivery does it.
  async function webhook(raw, sig, eventId) {
    if (!real) return err(404, 'Not found');
    if (!(await signed(env.RAZORPAY_WEBHOOK_SECRET, raw, sig))) return err(400, 'Bad signature');
    let e; try { e = JSON.parse(new TextDecoder().decode(raw)); } catch (x) { return err(400, 'Not JSON'); }
    const key = String(eventId || '').slice(0, 80);
    if (key && (await store.get('payevent', key))) return ok({ ok: true, duplicate: true });
    const p = e?.payload?.payment?.entity, rf = e?.payload?.refund?.entity;
    const at = p && p.order_id && (await store.get('payorder', String(p.order_id)));   // null: not an order of this site
    if (at) {
      const { tbl, id } = at;
      if (e.event === 'payment.captured') await settle(tbl, id, p);
      // created_at has whole seconds. A failure from before the current try says nothing about it.
      else if (e.event === 'payment.failed') await close(tbl, id, 'failed', d => !(p.created_at * 1000 + 1000 < d.payment_started_at));
      else if (rf && (e.event === 'refund.processed' || e.event === 'refund.failed')) {
        const d = await store.get(tbl, id), mine = d && d.refund && d.refund.id === rf.id;
        if (d && d.pid && d.pid === rf.payment_id) {
          if (e.event === 'refund.processed') {
            if (mine || Math.max(rf.amount, p.amount_refunded || 0) >= d.amount_received_paise) await refunded(tbl, id, rf.id);
            else await note(tbl, id, 'Part of this payment (₹' + rf.amount / 100 + ') was refunded in the Razorpay dashboard.');
          } else if (mine && paymentStatus(d) === 'refund_started') await store.swap(tbl, id, d, { ...d, refund: { ...d.refund, key: '', problem: 'Razorpay could not complete the refund. Press Refund again, or check it in the Razorpay dashboard.' } });
        }
      }
    }
    if (key) await store.add('payevent', key, { event: String(e?.event || '').slice(0, 40), at: now() });
    return ok({ ok: true });
  }

  return { mode, real, open, confirm, attach, sweep, tick, canRefund, refund, webhook };
}
