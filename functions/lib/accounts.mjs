// Student accounts: who a Bearer token belongs to, and the D1 copy of that Clerk user (updated at each new sign-in, no webhook).
// Rows: account (A + 12 random) { id, clerk, email, name, phone, sid, blocked, createdAt, seenAt },
// acctclerk (Clerk user ID) { id } and acctmail (verified email) { id }: the lock that keeps one account per email.
import { rnd, network } from './util.mjs';
import { withoutHash } from './auth.mjs';
import { validEmail, validName, normPhone, sensible, txt } from '../../public/validate.mjs';
import { PATHS } from '../../public/config.mjs';

// Where an access request stands for the login page. A rejected email may ask again after 7 days.
export const REQUEST_COOLDOWN = 7 * 86400000;
export function requestState(row, t) {
  if (!row || (row.status === 'rejected' && t >= row.decidedAt + REQUEST_COOLDOWN)) return { status: 'none' };
  return { status: row.status, retryAt: row.status === 'rejected' ? row.decidedAt + REQUEST_COOLDOWN : null };
}
// Checks an access request's own fields: { fields } on a problem, else the clean values. The email never comes from here.
export function checkRequest(f) {
  f = f || {}; const e = {}, role = f.role;
  if (role !== 'mentor' && role !== 'team') return { fields: { role: 'Choose mentor or team.' } };
  const name = txt(f.name).replace(/\s+/g, ' '), phone = normPhone(f.phone);
  if (!validName(name) || name.length > 80) e.name = 'Enter your full name using letters only (up to 80 characters).';
  if (!phone) e.phone = 'Enter a valid 10-digit Indian mobile number starting with 6, 7, 8 or 9.';
  const out = { role, name, phone };
  if (role === 'mentor') {
    const bio = txt(f.bio).replace(/\s+/g, ' '), years = Number(f.years), words = new Set(bio.toLowerCase().split(/\W+/).filter(Boolean));
    // areas: the paths the mentor asks to be listed under, only a request; an older page sends one area
    const asked = Array.isArray(f.areas) ? f.areas : [f.area], areas = [...new Set(asked)].filter(id => PATHS.some(p => p.id === id && !p.other));
    if (!areas.length || areas.length !== new Set(asked).size) e.area = 'Choose at least one career path.';
    if (!sensible(bio, 20, 4) || words.size < 4 || bio.length > 600) e.bio = 'Describe your work or qualification in a few real sentences (20 to 600 characters).';
    if (f.years === '' || f.years === null || !Number.isInteger(years) || years < 0 || years > 60) e.years = 'Enter your years of experience as a whole number from 0 to 60.';
    Object.assign(out, { area: areas[0], areas, bio, years });
  }
  return Object.keys(e).length ? { fields: e } : out;
}
// A deleted account's booking or paper: payment, refund and consent fields stay (accounting and disputes need them);
// everything the student gave us goes, and so do the access-link hashes, so old links stop opening. Files are dropped by the caller.
export const GONE = 'Deleted account';
// Whether a booking or paper is this account's: its account, or for a record made before accounts, the same verified email.
export const owns = (acct, rec) => (rec.account ? rec.account === acct.id : !!rec.email && String(rec.email).toLowerCase() === acct.email);
export function anonymize(tbl, d, t) {
  const keep = withoutHash(d);
  const common = { phone: '', email: '', college: '', guardian: null, notes: '', fileRemoved: '', account: null, deletedAt: t };
  if (tbl === 'booking') return { ...keep, ...common, student: GONE, degree: '', sem: '', lang: '', doubt: '', challenge: '', link: null, paper: null };
  return { ...keep, ...common, name: GONE, title: '', file: null, result: d.result ? { ...d.result, summary: '', report: null } : null };
}
export const maskEmail = e => String(e || '').replace(/^(.)[^@]*(@.*)$/, '$1•••$2');
const nameOf = email => String(email).split('@')[0].split(/[._-]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ').slice(0, 80);

export function createAccounts({ store, now, clerk, take, SHOW_OTP }) {
  const NO = { status: 401, error: 'Please log in to continue.' };
  const OFF = { status: 503, error: 'Sign-in is not set up yet.' };

  // A verified identity { clerk, primary, name } becomes its account. At most one account per email: the email lock is taken by one
  // insert-if-absent before the account row exists, and every other write is insert-if-absent too, so a racer that loses reads the winner's row.
  async function ensure(u, sid) {
    const email = u.primary;
    let id = ((await store.get('acctclerk', u.clerk)) || {}).id || ((await store.get('acctmail', email)) || {}).id;
    if (!id) { const fresh = 'A' + rnd(12); id = (await store.add('acctmail', email, { id: fresh })) ? fresh : ((await store.get('acctmail', email)) || {}).id; }
    if (!id) return OFF;
    await store.add('acctclerk', u.clerk, { id });
    const t = now();
    await store.add('account', id, { id, clerk: u.clerk, email, name: u.name || nameOf(email), phone: '', sid: '', blocked: null, createdAt: t, seenAt: t });
    const acct = await store.get('account', id);
    if (acct.email !== email) {
      // Clerk verified the new address for this user, so the lock moves here, even from another account
      await store.put('acctmail', email, { id });
      const old = await store.get('acctmail', acct.email); if (old && old.id === id) await store.del('acctmail', acct.email);
    }
    Object.assign(acct, { clerk: u.clerk, email, name: u.name || acct.name, sid, seenAt: t });
    await store.put('account', id, acct);
    return { account: acct };
  }

  // The signed-in student behind req.bearer: { account }, or { status, error }. Memoized on req.
  // Same Clerk session as last time: two reads. A new session: one Backend API call, limited per network.
  // The demo identity stands in for Clerk only where Clerk is not set up; with keys, real sign-in is the only way in.
  const DEMO_ID = SHOW_OTP && clerk.mode === 'demo';
  async function resolve(req) {
    const b = String(req.bearer || '');
    if (!b) return NO;
    if (b.startsWith('Bearer demo:')) {
      const email = b.slice(12).trim().toLowerCase();
      return DEMO_ID && validEmail(email) ? ensure({ clerk: 'demo|' + email, primary: email, name: '' }, 'demo') : NO;
    }
    if (clerk.mode !== 'clerk') return OFF;
    const v = await clerk.verify(b); if (v.status) return v;
    const link = await store.get('acctclerk', v.sub), acct = link && (await store.get('account', link.id));
    if (acct && acct.sid === v.sid) return { account: acct };
    if (!(await take('acct-sync:' + network(req.ip), 30, 900000))) return { status: 429, error: 'Too many sign-ins from your network. Please wait 15 minutes.' };
    const u = await clerk.user(v.sub);
    if (!u) return NO; if (u.status) return u;
    if (!u.primary) return { status: 403, error: 'Verify your email in Manage account first.' };
    return ensure({ clerk: v.sub, primary: u.primary, name: u.name }, v.sid);
  }
  const studentOf = req => req._student || (req._student = resolve(req));
  // For the routes that write: a blocked account is refused too.
  async function writerOf(req) {
    const s = await studentOf(req);
    if (s.account && s.account.blocked) return { status: 403, error: 'This account is blocked. Please contact support.' };
    return s;
  }
  // The verified emails behind a Bearer token, for mentor and team login: { clerk, emails, name } or { status, error }.
  async function identityOf(req) {
    const b = String(req.bearer || '');
    if (!b) return NO;
    if (b.startsWith('Bearer demo:')) { const email = b.slice(12).trim().toLowerCase(); return DEMO_ID && validEmail(email) ? { clerk: 'demo|' + email, emails: [email], primary: email, name: '' } : NO; }
    if (clerk.mode !== 'clerk') return OFF;
    const v = await clerk.verify(b); if (v.status) return v;
    const u = await clerk.user(v.sub);
    if (!u) return NO; if (u.status) return u;
    return { clerk: v.sub, emails: u.emails, primary: u.primary, name: u.name };
  }
  // The signed-in student, when a valid token came with the request; otherwise null, and the access token decides.
  const signedIn = async req => (req.bearer ? (await studentOf(req)).account || null : null);
  const ACCOUNTS = { clerk: 'clerk', demo: 'demo' }[clerk.mode] || 'not configured';   // health and /api/session report it
  return { studentOf, writerOf, identityOf, signedIn, ensure, ACCOUNTS };
}
