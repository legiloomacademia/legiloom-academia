// Login routes: mentor and team email codes, who is signed in, and logout.
// Replies never tell whether an account exists: unknown and paused accounts get the same reply and a code row nobody receives.
import { validEmail, normPhone, showPhone, txt } from '../../../public/validate.mjs';

export async function handle(ctx, req) {
  const { store, env, ok, err, badFields, limit, take, issueCode, checkCode, PEPPER, audit, sendMail, newSession, endSession, sessionCookie, actor, mentors, SHOW_OTP, DEMO, MAIL_LIVE, waitUntil } = ctx;
  const { method, seg, body, ip, cookies } = req;
  const p0 = seg[0], p1 = seg[1], p2 = seg[2], p3 = seg[3];
    if (p0 === 'session' && !p1 && method === 'GET') {
      const a = await actor(cookies.admin), m = await actor(cookies.mentor);
      return ok({ admin: a ? { name: a.name, owner: !!a.owner } : null, mentor: m ? { name: m.name } : null });
    }
    // Ends only the named console's session: a mentor whose team console runs on the mentor cookie keeps it when leaving the team console.
    if (p0 === 'logout' && !p1 && method === 'POST') {
      if (body.as !== 'admin' && body.as !== 'mentor') return badFields({ as: 'Say which console to log out of: admin or mentor.' });
      await endSession(cookies[body.as]);
      return ok({ done: true }, [sessionCookie(body.as, '', 0)]);
    }
    const loginKinds = { mentor: 'mentor', team: 'staff' };
    if (loginKinds[p0] && ['demo-accounts', 'otp', 'login'].includes(p1)) {
      const kind = loginKinds[p0];
      const list = kind === 'mentor' ? await mentors() : (await store.all('staff')).sort((a, b) => a.id.localeCompare(b.id));
      if (p1 === 'demo-accounts' && method === 'GET') return ok({ show: SHOW_OTP, accounts: SHOW_OTP ? list.filter(x => x.active !== false).map(x => ({ name: x.name + (x.title ? ' · ' + x.title : ''), email: x.email || '', phone: showPhone(x.phone) })) : [] });
      // Log in with the registered email (the code is emailed). The mobile number still works as a fallback.
      if (!PEPPER) return err(503, 'Login is not set up yet.');
      const email = txt(body.email).toLowerCase(); const phone = normPhone(body.phone);
      if ((body.email !== undefined || !phone) && !validEmail(email)) return err(400, 'Enter a valid email address.');
      const who = email ? list.find(x => String(x.email || '').toLowerCase() === email) : list.find(x => x.phone === phone);
      const okey = who ? kind + ':' + who.id : kind + ':?' + (email || phone);
      if (p1 === 'otp' && method === 'POST') {
        if (!DEMO && !MAIL_LIVE) return err(503, 'Login codes cannot be emailed yet, so no code was sent.');
        // shortcut: the per-IP limit still uses the racy limit() (Task 17 audit #2); the per-account quota is exact.
        if (!(await limit('otp-ip:' + ip, Number(env.OTP_IP_LIMIT) || 20, 900000)) || !(await take('otp:' + okey, 5, 900000))) return err(429, 'Too many codes requested. Wait 15 minutes.');
        const code = await issueCode(okey);
        const live = who && who.active !== false;
        // Only the delivered email carries the code; the outbox keeps it masked. A live send runs after the reply, so its delay or failure does not show that the account exists.
        if (live) {
          const sent = sendMail('login_code', { email: who.email, name: who.name, role: kind }, { name: who.name }, { secret: { code } });
          if (MAIL_LIVE && waitUntil) waitUntil(sent); else await sent;
        }
        return ok({ sent: true, message: email ? "If this email is registered, we've sent a code." : "If this phone number is registered, we've sent a code.", demoCode: SHOW_OTP && live ? code : undefined });
      }
      if (p1 === 'login' && method === 'POST') {
        const r = await checkCode(okey, String(body.code || '').trim());
        if (r === 'expired') return err(400, 'Code expired. Request a new one.');
        if (r === 'locked') return err(429, 'Too many wrong codes. Request a new one.');
        if (r !== 'ok' || !who) return err(400, 'Wrong code. Check and try again.');
        if (who.active === false) return err(403, 'Your access has been paused by the admin.');
        await audit(who.name, 'logged in');
        const hours = kind === 'mentor' ? 24 * 7 : 12, tok = await newSession(kind, who.id, hours);
        return ok({ name: who.name }, [sessionCookie(kind === 'mentor' ? 'mentor' : 'admin', tok, hours)]);
      }
    }
  return null;
}
