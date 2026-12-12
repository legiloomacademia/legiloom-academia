// Login routes: mentor and team email codes, who is signed in, and logout.
// Replies never tell whether an account exists: unknown and paused accounts get the same reply and a code row nobody receives.
import { DAY } from '../../../public/time.mjs';
import { network } from '../util.mjs';
import { validEmail, normPhone, showPhone, txt } from '../../../public/validate.mjs';

export async function handle(ctx, req) {
  const { ACCOUNTS, clerk, store, env, ok, err, badFields, take, issueCode, mayEmailCode, checkCode, PEPPER, audit, sendMail, newSession, endSession, sessionCookie, actor, mentors, SHOW_OTP, DEMO, MAIL_LIVE, waitUntil } = ctx;
  const { method, seg, body, ip, cookies } = req;
  const p0 = seg[0], p1 = seg[1], p2 = seg[2], p3 = seg[3];
    if (p0 === 'session' && !p1 && method === 'GET') {
      const a = await actor(cookies.admin), m = await actor(cookies.mentor);
      return ok({ admin: a ? { name: a.name, owner: !!a.owner } : null, mentor: m ? { name: m.name } : null, accounts: ACCOUNTS, clerkKey: clerk.key });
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
        const net = network(ip), reply = { sent: true, message: email ? "If this email is registered, we've sent a code." : "If this phone number is registered, we've sent a code." };
        // Demo mode emails nothing, so there the 5 codes per 15 minutes only limit guessing.
        if (!(await take('otp-ip:' + net, Number(env.OTP_IP_LIMIT) || 20, 900000)) || (!MAIL_LIVE && !(await take('otp:' + okey, 5, 900000)))) return err(429, 'Too many codes requested. Wait 15 minutes.');
        if (MAIL_LIVE) {
          if (!(await take('otp-net:' + net, 30, DAY))) return err(429, 'Too many codes requested from your network today. Please try again tomorrow.');   // half the reserve for login codes (mail.mjs)
          if (!(await mayEmailCode(okey, net))) return ok({ ...reply, demoCode: undefined });
        }
        const code = await issueCode(okey);
        const live = who && who.active !== false;
        // Only the delivered email carries the code; the outbox keeps it masked. A live send runs after the reply, so its delay or failure does not show that the account exists.
        if (live) {
          const sent = sendMail('login_code', { email: who.email, name: who.name, role: kind }, { name: who.name }, { secret: { code } });
          if (MAIL_LIVE && waitUntil) waitUntil(sent); else await sent;
        }
        return ok({ ...reply, demoCode: SHOW_OTP && live ? code : undefined });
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
