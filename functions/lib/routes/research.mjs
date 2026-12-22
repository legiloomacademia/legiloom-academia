// Research routes: plagiarism and AI check submissions.
import { DAY } from '../../../public/time.mjs';
import { consentOf } from '../consent.mjs';
import { digits, clean, oneLine, network } from '../util.mjs';
import { FULL, paidFields, paymentStatus } from '../payments.mjs';
import { owns } from '../accounts.mjs';
import { validateForm, normPhone, removePrice } from '../../../public/validate.mjs';

export async function handle(ctx, req) {
  const { store, now, NO_PAY, payments, ok, err, badFields, limit, take, audit, openWithToken, grantAccess, checkChallenge, checkFile, saveFile, freeRoom, dropFile, loadFile, settings, newId, sendMail, researchStudentView, writerOf, signedIn } = ctx;
  const { method, seg, ip } = req; let { body } = req;
  const p0 = seg[0], p1 = seg[1], p2 = seg[2], p3 = seg[3];
  const NO_ORDER = 'We could not start the payment. Nothing was charged. Please try again in a minute.';
    if (p0 === 'research' && !p1 && method === 'POST') {
      const s = await writerOf(req); if (!s.account) return err(s.status, s.error);
      body = { ...body, email: s.account.email };   // the address Clerk verified, never the one typed
      const fe = validateForm('research', body); if (Object.keys(fe).length) return badFields(fe);
      const phone = normPhone(body.phone); const name = oneLine(body.name, 80); const title = oneLine(body.title, 200);
      if (!['check', 'remove'].includes(body.service)) return err(400, 'Choose a service.');
      if (!body.agree) return err(400, 'Please read and accept the disclaimer and agreement.');
      const sets = await settings(), remove = body.service === 'remove', words = Number(body.words), fee = remove ? removePrice(words, sets.removePct) : sets.checkFee;
      // body.price is what the page showed. It is only compared, never charged.
      if (remove && body.price !== fee) {
        const error = 'The price has changed. ' + (fee ? 'It is now ₹' + fee + '.' : 'This service is now free.') + ' Nothing was sent or charged. Check the new price and submit again.';
        return { status: 409, data: { error, fields: { price: error }, price: fee, removePct: sets.removePct } };
      }
      const c = checkFile(body.file, 'research paper'); if (c.error) return err(400, c.error);
      if (payments.mode === 'off') return err(503, NO_PAY);
      if (!(await limit('rs:' + phone, 10, DAY))) return err(429, 'Too many submissions from this number today.');
      const bad = await checkChallenge(body); if (bad) return err(400, bad);
      if (!(await take('rs-net:' + network(ip), 10, DAY))) return err(429, 'Too many submissions from your network today. Please try again tomorrow.');
      if (payments.real && !(await take('rs-acct:' + s.account.id, 10, DAY))) return err(429, 'Too many submissions from your account today. Please try again tomorrow.');
      const free = remove && !fee;
      if (payments.real && !free && !(fee >= 1)) return err(503, NO_PAY);   // the owner has not set this price
      if (free && !(await freeRoom(c.file))) return err(503, FULL);
      if (free && !(await take('rs-free', 20, DAY))) return err(429, 'We have reached the limit for free submissions today. Please try again tomorrow.');   // the whole site: no payment slows these down
      const fail = payments.mode === 'demo' && !free && !!body.simulateFail;
      const id = await newId('research', 'rseq', 'RS-', 1000);
      const t = now();
      const rec = { id, name, phone, email: clean(body.email, 120).toLowerCase(), college: oneLine(body.college, 120), title, ptype: clean(body.ptype, 40) || 'Research paper', service: body.service, ...(remove && { words, removePct: sets.removePct }), fee, pay: free ? 'free' : fail ? 'failed' : 'paid', utr: free ? '' : digits(12), status: fail ? 'unpaid' : 'received', createdAt: t, account: s.account.id, dueAt: t + 2 * DAY, assignee: null, result: null, notes: clean(body.notes, 600) };
      Object.assign(rec, consentOf(body, t));
      if (fail) rec.fileRemoved = c.file.name;   // an unpaid record that has ended keeps no file
      else rec.file = await saveFile(c.file, { type: 'research', id }, payments.real && !free);
      if (rec.file === null) { await store.del('research', id); return err(503, FULL); }
      let order;
      if (payments.real && !free) {
        Object.assign(rec, { status: 'unpaid', utr: '' });
        order = await payments.open('research', rec);
        if (!order) { await dropFile(rec.file.id); await store.del('research', id); return err(502, NO_ORDER); }
      } else Object.assign(rec, fail ? { payment_status: 'failed' } : paidFields('research', rec, t));
      const accessToken = await grantAccess(rec);
      await store.put('research', id, rec);
      if (!fail && !order) await sendMail('research_paid', { email: rec.email, name, role: 'student' }, { r: rec, wa: sets.waGroup }, { secret: { token: accessToken } });
      { const a = await store.get('account', s.account.id); if (a && a.phone !== phone) { a.phone = phone; await store.put('account', a.id, a); } }
      await audit(name, id + (order ? ' submitted, waiting for payment' : fail ? ' submitted (payment failed)' : ' submitted for ' + (body.service === 'remove' ? 'check + removal help' : 'plagiarism & AI check')));
      return ok({ submission: researchStudentView(rec), accessToken, order });   // the token leaves only here and in the student's first email
    }
    if (p0 === 'research' && ['lookup', 'report', 'retry', 'confirm', 'file'].includes(p1) && method === 'POST') {
      // A payment retry needs the signed-in account that sent the paper; the token alone is not enough.
      const s = p1 === 'retry' ? await writerOf(req) : null; if (s && !s.account) return err(s.status, s.error);
      const { doc: r, status } = await openWithToken('research', clean(body.id, 20).toUpperCase(), body.token, ip, s ? s.account : await signedIn(req));
      // the same reply as the booking routes: an unknown ID, a missing, wrong or another record's token, and too many misses look alike
      if (!r || (s && !owns(s.account, r))) return err(r ? 404 : status, 'That link did not work. It may be wrong or replaced by a newer one.');
      if (p1 === 'lookup') return ok({ submission: researchStudentView(r) });
      if (p1 === 'confirm') {
        const bad = await payments.confirm('research', r, body); if (bad) return bad;
        return ok({ submission: researchStudentView(await store.get('research', r.id)) });
      }
      if (p1 === 'file') {
        const bad = await payments.attach('research', r, body.file); if (bad) return bad;
        return ok({ submission: researchStudentView(await store.get('research', r.id)) });
      }
      if (p1 === 'retry' && payments.real) {
        if (!['pending', 'failed', 'expired'].includes(paymentStatus(r))) return err(400, 'This submission is already paid.');
        if (!(await take('repay:' + r.id, 10, DAY))) return err(429, 'Too many tries for this paper today. Please try again tomorrow.');
        const next = { ...r }, order = await payments.open('research', next);
        if (!order) return err(502, NO_ORDER);
        if (!(await store.swap('research', r.id, r, next))) return ok({ submission: researchStudentView(await store.get('research', r.id)) });   // the first try was confirmed in the meantime
        return ok({ submission: researchStudentView(next), order });
      }
      if (p1 === 'retry') { if (r.pay !== 'failed') return err(400, 'This submission is already paid.'); if (payments.mode === 'off') return err(503, NO_PAY); if (body.simulateFail) return err(402, 'Payment failed again. Please try another UPI app or card.'); r.pay = 'paid'; r.status = 'received'; r.createdAt = now(); r.dueAt = now() + 2 * DAY; Object.assign(r, paidFields('research', r, r.createdAt)); await store.put('research', r.id, r); await audit(r.name, r.id + ' payment completed'); await sendMail('research_paid', { email: r.email, name: r.name, role: 'student' }, { r, wa: (await settings()).waGroup }, { secret: { token: body.token } }); return ok({ submission: researchStudentView(r) }); }
      if (!r.result || !r.result.report) return err(404, 'The report is not ready yet.');
      const f = await loadFile(r.result.report.id); if (!f) return err(404, 'Report file missing.');
      return ok({ file: { name: f.name, mime: f.mime, data: f.data } });
    }
  return null;
}
