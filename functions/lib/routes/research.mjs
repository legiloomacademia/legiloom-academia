// Research routes: plagiarism and AI check submissions.
import { DAY } from '../../../public/time.mjs';
import { consentOf } from '../consent.mjs';
import { digits, clean, network } from '../util.mjs';
import { validateForm, normPhone } from '../../../public/validate.mjs';

export async function handle(ctx, req) {
  const { store, now, DEMO, NO_PAY, ok, err, badFields, limit, take, audit, openWithToken, grantAccess, checkChallenge, checkFile, saveFile, loadFile, settings, newId, sendMail, researchStudentView } = ctx;
  const { method, seg, body, ip } = req;
  const p0 = seg[0], p1 = seg[1], p2 = seg[2], p3 = seg[3];
    if (p0 === 'research' && !p1 && method === 'POST') {
      const fe = validateForm('research', body); if (Object.keys(fe).length) return badFields(fe);
      const phone = normPhone(body.phone); const name = clean(body.name, 80).replace(/\s+/g, ' '); const title = clean(body.title, 200);
      if (!['check', 'remove'].includes(body.service)) return err(400, 'Choose a service.');
      if (!body.agree) return err(400, 'Please read and accept the disclaimer and agreement.');
      const c = checkFile(body.file, 'research paper'); if (c.error) return err(400, c.error);
      if (!DEMO) return err(503, NO_PAY);
      if (!(await limit('rs:' + phone, 10, DAY))) return err(429, 'Too many submissions from this number today.');
      const bad = await checkChallenge(body); if (bad) return err(400, bad);
      if (!(await take('rs-net:' + network(ip), 10, DAY))) return err(429, 'Too many submissions from your network today. Please try again tomorrow.');
      const sets = await settings(); const fee = body.service === 'remove' ? sets.removeFee : sets.checkFee;
      const fail = !!body.simulateFail;
      const id = await newId('research', 'rseq', 'RS-', 1000);
      const file = await saveFile(c.file, { type: 'research', id });
      const t = now();
      const rec = { id, name, phone, email: clean(body.email, 120).toLowerCase(), college: clean(body.college, 120), title, ptype: clean(body.ptype, 40) || 'Research paper', service: body.service, fee, pay: fail ? 'failed' : 'paid', utr: digits(12), status: fail ? 'unpaid' : 'received', createdAt: t, dueAt: t + 2 * DAY, file, assignee: null, result: null, notes: clean(body.notes, 600) };
      Object.assign(rec, consentOf(body, t));
      const accessToken = await grantAccess(rec);
      await store.put('research', id, rec);
      if (!fail) await sendMail('research_paid', { email: rec.email, name, role: 'student' }, { r: rec, wa: sets.waGroup }, { secret: { token: accessToken } });
      await audit(name, id + (fail ? ' submitted (payment failed)' : ' submitted for ' + (body.service === 'remove' ? 'check + removal help' : 'plagiarism & AI check')));
      return ok({ submission: researchStudentView(rec), accessToken });   // the token leaves only here and in the student's first email
    }
    if (p0 === 'research' && (p1 === 'lookup' || p1 === 'report' || p1 === 'retry') && method === 'POST') {
      const { doc: r, status } = await openWithToken('research', clean(body.id, 20).toUpperCase(), body.token, ip);
      // the same reply as the booking routes: an unknown ID, a missing, wrong or another record's token, and too many misses look alike
      if (!r) return err(status, 'That link did not work. It may be wrong or replaced by a newer one.');
      if (p1 === 'lookup') return ok({ submission: researchStudentView(r) });
      if (p1 === 'retry') { if (r.pay !== 'failed') return err(400, 'This submission is already paid.'); if (!DEMO) return err(503, NO_PAY); if (body.simulateFail) return err(402, 'Payment failed again. Please try another UPI app or card.'); r.pay = 'paid'; r.status = 'received'; r.createdAt = now(); r.dueAt = now() + 2 * DAY; await store.put('research', r.id, r); await audit(r.name, r.id + ' payment completed'); await sendMail('research_paid', { email: r.email, name: r.name, role: 'student' }, { r, wa: (await settings()).waGroup }, { secret: { token: body.token } }); return ok({ submission: researchStudentView(r) }); }
      if (!r.result || !r.result.report) return err(404, 'The report is not ready yet.');
      const f = await loadFile(r.result.report.id); if (!f) return err(404, 'Report file missing.');
      return ok({ file: { name: f.name, mime: f.mime, data: f.data } });
    }
  return null;
}
