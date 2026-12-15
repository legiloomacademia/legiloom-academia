// Login routes: mentor and team login through Clerk, who is signed in, and logout. The owner's password login is in admin.mjs.
// Only an email Clerk verified opens a console, and only when the owner registered it (or approved a request for it).
import { network } from '../util.mjs';
import { showPhone } from '../../../public/validate.mjs';
import { requestState } from '../accounts.mjs';

export async function handle(ctx, req) {
  const { ACCOUNTS, clerk, store, env, ok, err, badFields, take, PEPPER, audit, newSession, endSession, sessionCookie, actor, mentors, SHOW_OTP, identityOf, now } = ctx;
  const { method, seg, body, ip, cookies } = req;
  const p0 = seg[0], p1 = seg[1];
    if (p0 === 'session' && !p1 && method === 'GET') {
      const [a, m] = await Promise.all([actor(cookies.admin), actor(cookies.mentor)]);
      return ok({ admin: a ? { name: a.name, owner: !!a.owner } : null, mentor: m ? { name: m.name } : null, accounts: ACCOUNTS, clerkKey: clerk.key });
    }
    // Ends the named console's session (a mentor leaving the team console keeps the mentor cookie it runs on), or with 'all' both: the page's Log out.
    if (p0 === 'logout' && !p1 && method === 'POST') {
      const as = body.as === 'all' ? ['admin', 'mentor'] : [body.as];
      if (!as.every(x => x === 'admin' || x === 'mentor')) return badFields({ as: 'Say which console to log out of: admin, mentor or all.' });
      await Promise.all(as.map(x => endSession(cookies[x])));
      return ok({ done: true }, as.map(x => sessionCookie(x, '', 0)));
    }
    const loginKinds = { mentor: 'mentor', team: 'staff' };
    if (!loginKinds[p0]) return null;
    const kind = loginKinds[p0];
    const listOf = async k => (k === 'mentor' ? await mentors() : (await store.all('staff')).sort((a, b) => a.id.localeCompare(b.id)));
    if (p1 === 'demo-accounts' && method === 'GET') {
      const list = await listOf(kind), show = SHOW_OTP && clerk.mode === 'demo';   // with Clerk keys the demo identity is refused, so no list
      return ok({ show, accounts: show ? list.filter(x => x.active !== false).map(x => ({ name: x.name + (x.title ? ' · ' + x.title : ''), email: x.email || '', phone: showPhone(x.phone) })) : [] });
    }
    if (p1 === 'clerk-login' && method === 'POST') {
      if (!PEPPER) return err(503, 'Login is not set up yet.');
      if (!(await take('clerk-login:' + network(ip), Number(env.OTP_IP_LIMIT) || 20, 900000))) return err(429, 'Too many login attempts. Wait 15 minutes.');
      const id = await identityOf(req); if (id.status) return err(id.status, id.error);
      const find = async k => (await listOf(k)).find(x => id.emails.includes(String(x.email || '').toLowerCase()));
      const who = await find(kind);
      if (!who) {
        if (await find(kind === 'mentor' ? 'staff' : 'mentor')) return err(403, kind === 'mentor' ? 'This email is a team login. Use Team login.' : 'This email is a mentor login. Use Mentor login.');
        // Not registered: the page offers the access request form, or shows where an earlier request stands.
        return { status: 403, data: { error: 'This email is not registered yet. You can ask the team for access.', request: requestState(id.primary && (await store.get('accessreq', id.primary)), now()), email: id.primary } };
      }
      if (kind === 'mentor' ? who.active === false : !who.active) return err(403, 'Your access has been paused by the admin.');
      await audit(who.name, 'logged in');
      // Admin -> Mentors shows "Joined" from this. Lost to a change made at the same moment, it is set at the next login.
      const em = String(who.email).toLowerCase();
      if (kind === 'mentor' && who.loginEmail !== em) await store.swap('mentor', who.id, who, { ...who, loginEmail: em });
      const hours = kind === 'mentor' ? 24 * 7 : 12;
      const tok = await newSession(kind, who.id, hours, { clerk: id.clerk, email: em, chk: now() });
      return ok({ name: who.name }, [sessionCookie(kind === 'mentor' ? 'mentor' : 'admin', tok, hours)]);
    }
  return null;
}
