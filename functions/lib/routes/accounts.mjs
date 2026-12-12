// Account routes: the signed-in student's own records, and access requests from verified emails nobody registered.
import { network } from '../util.mjs';
import { MON, istParts } from '../../../public/time.mjs';
import { checkRequest, requestState } from '../accounts.mjs';

const DAY = 86400000, PENDING_CAP = 100;
const onDay = t => { const p = istParts(t); return p.d + ' ' + MON[p.m] + ' ' + p.y; };

export async function handle(ctx, req) {
  const { store, ok, err, badFields, take, now, mentors, sendMail, ADMIN_EMAIL, identityOf, studentOf, studentView, researchStudentView } = ctx;
  const { method, seg, body, ip } = req;
  const p0 = seg[0], p1 = seg[1];
  if (p0 === 'me' && !p1 && method === 'GET') {
    const s = await studentOf(req); if (!s.account) return err(s.status, s.error);
    const a = s.account, mine = d => d.account === a.id && !d.reserved, newest = (x, y) => y.createdAt - x.createdAt;
    const bookings = []; for (const b of (await store.all('booking')).filter(mine).sort(newest)) bookings.push(await studentView(b));
    // shortcut: reads every booking and paper, like every list here; add an index row per account if records reach the thousands.
    return ok({ account: { name: a.name, email: a.email, phone: a.phone || '', blocked: !!a.blocked }, bookings, papers: (await store.all('research')).filter(mine).sort(newest).map(researchStudentView) });
  }
  // The email is the one Clerk verified; the form gives only name, phone, role and, for mentors, area, bio and years.
  if (p0 === 'access-request' && !p1 && method === 'POST') {
    const id = await identityOf(req); if (id.status) return err(id.status, id.error);
    const f = checkRequest(body); if (f.fields) return badFields(f.fields);
    if (!(await take('accreq-net:' + network(ip), 5, DAY))) return err(429, 'Too many requests from your network today. Please try again tomorrow.');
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
