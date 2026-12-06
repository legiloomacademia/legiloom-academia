// Login routes: mentor and team email codes.
import { digits } from '../util.mjs';
import { validEmail, normPhone, showPhone, txt } from '../../../public/validate.mjs';

export async function handle(ctx, req) {
  const { store, now, ok, err, limit, audit, sendMail, newSession, mentors, SHOW_OTP } = ctx;
  const { method, seg, body, token, ip } = req;
  const p0 = seg[0], p1 = seg[1], p2 = seg[2], p3 = seg[3];
    const loginKinds = { mentor: 'mentor', team: 'staff' };
    if (loginKinds[p0] && ['demo-accounts', 'otp', 'login'].includes(p1)) {
      const kind = loginKinds[p0];
      const list = kind === 'mentor' ? await mentors() : (await store.all('staff')).sort((a, b) => a.id.localeCompare(b.id));
      if (p1 === 'demo-accounts' && method === 'GET') return ok({ show: SHOW_OTP, accounts: SHOW_OTP ? list.filter(x => x.active !== false).map(x => ({ name: x.name + (x.title ? ' · ' + x.title : ''), email: x.email || '', phone: showPhone(x.phone) })) : [] });
      // Log in with the registered email (the code is emailed). The mobile number still works as a fallback.
      const email = txt(body.email).toLowerCase(); const phone = normPhone(body.phone);
      if (body.email !== undefined && !validEmail(email)) return err(400, 'Enter a valid email address.');
      const who = email ? list.find(x => String(x.email || '').toLowerCase() === email) : phone && list.find(x => x.phone === phone);
      const okey = who ? kind + ':' + who.id : '';
      if (p1 === 'otp' && method === 'POST') {
        if (!(await limit('otp:' + (email || phone || ip), 5, 900000))) return err(429, 'Too many codes requested. Wait 15 minutes.');
        if (!who) return err(404, kind === 'mentor' ? 'This email is not registered as a mentor. Ask the admin to add you.' : 'This email is not registered as a team member. Ask the admin to add you.');
        if (who.active === false) return err(403, 'Your access has been paused by the admin. Please contact the Legiloom Academia team.');
        const code = digits(6); await store.put('otp', okey, { code, exp: now() + 600000, tries: 0 });
        // the outbox keeps the email without the code itself
        await sendMail('login_code', { email: who.email, name: who.name, role: kind }, { name: who.name });
        return ok({ sent: true, to: String(who.email || '').replace(/^(.)[^@]*(@.*)$/, '$1•••$2'), demoCode: SHOW_OTP ? code : undefined });
      }
      if (p1 === 'login' && method === 'POST') {
        const o = okey && (await store.get('otp', okey));
        if (!o || o.exp < now()) return err(400, 'Code expired. Request a new one.');
        if (o.tries >= 5) return err(429, 'Too many wrong codes. Request a new one.');
        if (String(body.code || '').trim() !== o.code) { o.tries++; await store.put('otp', okey, o); return err(400, 'Wrong code. Check and try again.'); }
        await store.del('otp', okey);
        if (!who || who.active === false) return err(403, 'Your access has been paused by the admin.');
        await audit(who.name, 'logged in');
        return ok({ token: await newSession(kind, who.id, kind === 'mentor' ? 24 * 7 : 12), name: who.name });
      }
    }
  return null;
}
