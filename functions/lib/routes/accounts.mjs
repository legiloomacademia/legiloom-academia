// Account routes: the signed-in student's own records, and access requests from verified emails nobody registered.
import { network } from '../util.mjs';
import { MON, istParts } from '../../../public/time.mjs';
import { checkRequest, requestState, anonymize } from '../accounts.mjs';
import { paymentStatus } from '../payments.mjs';

const DAY = 86400000, PENDING_CAP = 100;
// Still running: a payment waiting or being refunded, or a paid session or paper that is not finished.
const running = d => { const ps = paymentStatus(d); return ps === 'pending' || ps.startsWith('refund_') || (ps.startsWith('paid') && d.status !== 'done' && d.status !== 'cancelled'); };
const onDay = t => { const p = istParts(t); return p.d + ' ' + MON[p.m] + ' ' + p.y; };

export async function handle(ctx, req) {
  const { store, ok, err, badFields, take, now, audit, clerk, dropFile, mentors, sendMail, ADMIN_EMAIL, identityOf, studentOf, studentView, researchStudentView } = ctx;
  const { method, seg, body, ip } = req;
  const p0 = seg[0], p1 = seg[1];
  if (p0 === 'me' && !p1 && method === 'GET') {
    const s = await studentOf(req); if (!s.account) return err(s.status, s.error);
    const a = s.account, mine = d => d.account === a.id && !d.reserved, newest = (x, y) => y.createdAt - x.createdAt;
    const bookings = []; for (const b of (await store.all('booking')).filter(mine).sort(newest)) bookings.push(await studentView(b));
    // shortcut: reads every booking and paper, like every list here; add an index row per account if records reach the thousands.
    return ok({ account: { name: a.name, email: a.email, phone: a.phone || '', blocked: !!a.blocked }, bookings, papers: (await store.all('research')).filter(mine).sort(newest).map(researchStudentView) });
  }
  // Deletes the account: D1 first (records anonymized, files, messages and our account rows removed), then the Clerk user.
  // A retry after a Clerk failure signs in to a fresh empty account and tries the Clerk delete again. Blocked students may delete too.
  if (p0 === 'me' && p1 === 'delete' && method === 'POST') {
    const s = await studentOf(req); if (!s.account) return err(s.status, s.error);
    const a = s.account;
    const recs = [...(await store.all('booking')).map(d => ['booking', d]), ...(await store.all('research')).map(d => ['research', d])].filter(([, d]) => d.account === a.id && !d.reserved);
    if (recs.some(([, d]) => running(d))) return err(409, 'You have a session or paper in progress. Delete your account after it is finished, or contact support.');
    if (!(await take('me-del:' + a.clerk, 5, DAY))) return err(429, 'Too many tries today. Please try again tomorrow or contact support.');   // counts only tries that go on to delete
    for (const [tbl, d] of recs) {
      for (const f of [d.paper, d.file, d.result && d.result.report]) if (f && f.id) await dropFile(f.id);
      await store.put(tbl, d.id, anonymize(tbl, d, now()));
      await store.del('access', tbl + ':' + d.id);
      if (tbl === 'booking') {
        await store.delPrefix('msg', d.id + ':');   // chat rows are keyed <booking>:<time>:<random>
        const fb = await store.get('feedback', d.id); if (fb) await store.put('feedback', d.id, { ...fb, text: '' });
      }
    }
    await store.del('account', a.id); await store.del('acctclerk', a.clerk); await store.del('acctmail', a.email);
    await audit('student', 'account ' + a.id + ' deleted by the student');
    if (!a.clerk.startsWith('demo|') && (await clerk.remove(a.clerk)) !== true) return err(502, 'Your details here are removed, but we could not close your sign-in. Please try again.');
    return ok({ deleted: true });
  }
  // The email is the one Clerk verified; the form gives only name, phone, role and, for mentors, area, bio and years.
  if (p0 === 'access-request' && !p1 && method === 'POST') {
    // The form and the network limit come first: the identity check calls Clerk's Backend API.
    if (!req.bearer) return err(401, 'Please log in again.');
    const f = checkRequest(body); if (f.fields) return badFields(f.fields);
    if (!(await take('accreq-net:' + network(ip), 5, DAY))) return err(429, 'Too many requests from your network today. Please try again tomorrow.');
    const id = await identityOf(req); if (id.status) return err(id.status, id.error);
    const known = [...(await mentors()), ...(await store.all('staff'))].some(x => id.emails.includes(String(x.email || '').toLowerCase()));
    if (known) return err(409, 'You already have access. Log in.');
    const email = id.primary, old = await store.get('accessreq', email), st = requestState(old, now());
    if (st.status === 'pending') return err(409, 'Your request is waiting for approval.');
    if (st.status === 'rejected') return err(429, 'You can ask again on ' + onDay(st.retryAt) + '.');
    if ((await store.all('accessreq')).filter(r => r.status === 'pending').length >= PENDING_CAP) return err(503, 'We are not taking new requests right now.');
    const row = { email, clerk: id.clerk, ...f, status: 'pending', at: now() };
    // add() keeps two requests sent at once from both landing; an expired rejection is replaced.
    if (old) await store.put('accessreq', email, row);
    else if (!(await store.add('accessreq', email, row))) return err(409, 'Your request is waiting for approval.');
    await sendMail('access_received', { email, name: f.name, role: f.role }, { q: row });
    if (ADMIN_EMAIL) await sendMail('access_owner', { email: ADMIN_EMAIL, name: 'Admin', role: 'owner' }, { q: row });
    return ok({ status: 'pending', message: 'Request sent. Waiting for admin approval.' });
  }
  return null;
}
