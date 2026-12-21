// Sessions, who is calling, what they may do, the audit log, rate limits, student access tokens and the bot challenge.
import { PERM_IDS } from '../../public/config.mjs';
import { IST } from '../../public/time.mjs';
import { rnd, clean } from './util.mjs';

const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha = async t => hex(await crypto.subtle.digest('SHA-256', enc.encode(t)));
// Compares hashes of equal length all the way through, so the time taken says nothing about the secret. No secret set: never true.
export async function sameSecret(given, secret) {
  if (!secret || typeof given !== 'string') return false;
  const a = await sha(given), b = await sha(secret); let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
// A view of a booking or submission without its access-token hashes, for anything sent to a browser.
export const withoutHash = ({ tokHash, tokHashMail, tokHashMailAt, tokHashes, ...doc }) => doc;
// name: 'admin' (owner and team) or 'mentor'. An empty token with hours 0 clears the cookie.
export const sessionCookie = (name, tok, hours) => `__Host-lg_${name}=${tok}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${hours * 3600}`;

// clerkUser(id): the Clerk user ({ emails }), null when it is gone, { status } when Clerk did not answer. Mentor and team sessions re-check it.
export function createAuth({ store, now, pepper, clerkUser }) {
  async function audit(who, text) { const t = now(); await store.put('audit', 'a' + t + rnd(3), { at: t, who, text }); }
  async function limit(key, max, windowMs) {
    const t = now(); const id = key + ':' + Math.floor(t / windowMs);
    const r = (await store.get('rate', id)) || { n: 0 }; r.n++; await store.put('rate', id, r); return r.n <= max;
  }
  // Reads the count limit() keeps, without adding to it: true once max calls were counted in this window.
  async function overLimit(key, max, windowMs) { const r = await store.get('rate', key + ':' + Math.floor(now() / windowMs)); return !!r && r.n >= max; }
  // Like limit(), but parallel calls cannot share a count. A day ends at midnight in India, as the daily email quota does.
  // shortcut: rate rows are never deleted; clean them up with the rate table (Task 17 audit #6).
  const take = (key, max, windowMs) => store.bump('rate', key + ':' + Math.floor((now() + IST) / windowMs), max);
  const hmacKey = () => crypto.subtle.importKey('raw', enc.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  // Student access: 128 random bits, sent once. The record keeps only HMAC(pepper, 'access:' + token).
  const accessMsg = token => enc.encode('access:' + token);
  async function newAccessToken() {
    const b = crypto.getRandomValues(new Uint8Array(16));
    const token = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return { token, hash: hex(await crypto.subtle.sign('HMAC', await hmacKey(), accessMsg(token))) };
  }
  // crypto.subtle.verify compares the whole HMAC in constant time; a malformed hash or a non-string token never matches.
  async function checkAccessToken(doc, token) {
    if (!pepper || !doc || typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(doc.tokHash || '')) return false;
    const sig = Uint8Array.from(doc.tokHash.match(/../g), h => parseInt(h, 16));
    return crypto.subtle.verify('HMAC', await hmacKey(), sig, accessMsg(token));
  }
  // A student opening a booking or submission: { doc }, or { status: 404 } for an unknown ID, a missing or wrong token,
  // or any token once this IP has 10 misses on this ID within the hour. Never a 429 there: only real IDs are limited, so it would show which IDs exist. Right tokens are never counted, and neither are misses on unknown IDs:
  // IDs are sequential so there is nothing to guess there, and it keeps rate rows bounded by real records now there is no per-IP total.
  // The hash comes from the record's `access` row when the link was re-issued, else from the document (never re-issued, sample data).
  // shortcut: limit() is read-then-write, so parallel misses can count as one, and each IPv6 address counts alone; there is no total per IP, so a shared address cannot lock out others. Fine while a token is 128 random bits. Key on the /64 if abuse appears.
  // acct: the signed-in student, who opens their own records without the token.
  async function openWithToken(tbl, id, token, ip, acct) {
    const key = 'lookfail:' + (ip || 'x') + ':' + id;
    if (acct) { const own = await store.get(tbl, id); if (own && !own.reserved && own.account && own.account === acct.id) return { doc: own }; }
    if (await overLimit(key, 10, 3600000)) return { status: 404 };
    const doc = await store.get(tbl, id);
    const row = doc && (await store.get('access', tbl + ':' + id));
    const extra = async () => { for (const e of doc.tokHashes || []) if ((!row || (row.at || 0) < e.at) && (await checkAccessToken({ tokHash: e.h }, token))) return true; return false; };
    if (doc && !doc.reserved && ((await checkAccessToken(row || doc, token)) || ((!row || (row.at || 0) < doc.tokHashMailAt) && (await checkAccessToken({ tokHash: doc.tokHashMail }, token))) || (await extra()))) return { doc };
    if (doc) await limit(key, 10, 3600000);   // unknown IDs are not counted
    return { status: 404 };
  }
  // A new token for a record, replacing the old one. Writes only the access row, so a stale copy of the document cannot bring the old token back.
  async function reissueAccess(tbl, id) {
    const t = await newAccessToken(); await store.put('access', tbl + ':' + id, { tokHash: t.hash, at: now() }); return t.token;
  }
  // A second token for a record paid while no page was open: the webhook holds no token, and the one in the student's browser must keep working.
  // reissueAccess ends both.
  async function mailAccess(doc) { const t = await newAccessToken(); doc.tokHashMail = t.hash; doc.tokHashMailAt = now(); return t.token; }
  // One more token beside the others, for an email sent from a request that holds none (the mentor's new times). Only the 3 newest are kept; reissueAccess ends them all.
  async function addAccess(doc) { const t = await newAccessToken(); doc.tokHashes = [{ h: t.hash, at: now() }, ...(doc.tokHashes || [])].slice(0, 3); return t.token; }
  // Gives a record a new access token (or the given one, for sample data), replacing any old one. Returns the token.
  async function grantAccess(doc, token) {
    const t = token ? { token, hash: hex(await crypto.subtle.sign('HMAC', await hmacKey(), accessMsg(token))) } : await newAccessToken();
    doc.tokHash = t.hash; return t.token;
  }
  // The row is keyed by the token's SHA-256 and never holds the token, so a database copy opens no session.
  // An owner login keeps two devices: the oldest unexpired owner rows beyond that are closed. Team and mentor sessions are not capped.
  // shortcut: two owner logins at the same moment can both skip the trim and leave three rows; the next login trims them (owner logins are 8 per 15 minutes).
  // extra: { clerk, email, chk } for a mentor or team login through Clerk: the user and the registered email it matched.
  async function newSession(role, sub, hours, extra) {
    const tok = rnd(32), id = await sha(tok), t = now();
    await store.put('sess', id, { id, role, sub, at: t, exp: t + hours * 3600000, ...extra });
    if (role === 'owner') {
      // the new row always stays; rows from before "at" count as oldest
      const others = (await store.all('sess')).filter(s => s.id && s.id !== id && s.role === 'owner' && s.exp > t).sort((a, b) => (a.at || 0) - (b.at || 0));
      for (const s of others.slice(0, -1)) { await store.del('sess', s.id); await audit('admin', 'oldest admin session closed (2-device limit)'); }
    }
    return tok;
  }
  async function endSession(token) { if (token) await store.del('sess', await sha(token)); }
  // Ends every session of one mentor or team member at once (a pause, a revoke or a removal).
  async function endSessionsOf(role, sub) { for (const s of await store.all('sess')) if (s.id && s.role === role && s.sub === sub) await store.del('sess', s.id); }
  // A Clerk login's session stays only while the registered email is unchanged and, checked every 5 minutes, still verified in Clerk.
  // Clerk not answering keeps the session (the next request checks again); our own pause or revoke still ends it at once.
  async function stillValid(s, row) {
    if (!s.email) return true;   // owner sessions, and those from before Clerk login
    if (String(row.email || '').toLowerCase() !== s.email) return false;
    if (!clerkUser || !s.clerk || s.clerk.startsWith('demo|') || now() - (s.chk || 0) < 300000) return true;
    const u = await clerkUser(s.clerk);
    if (u && u.status) return true;
    if (!u || !u.emails.includes(s.email)) return false;
    await store.put('sess', s.id, { ...s, chk: now() });
    return true;
  }
  // Who is calling? owner (full access), staff (granted features), or mentor (+ any granted features)
  async function actor(token) {
    if (!token) return null; const s = await store.get('sess', await sha(token));
    if (!s || s.exp < now()) return null;
    if (s.role === 'admin' || s.role === 'owner') return { kind: 'owner', id: 'owner', name: 'Admin', owner: true, perms: PERM_IDS.slice() };
    const drop = async () => { await store.del('sess', s.id); return null; };
    if (s.role === 'staff') { const st = await store.get('staff', s.sub); if (!st || !st.active) return null; if (!(await stillValid(s, st))) return drop(); return { kind: 'staff', id: st.id, name: st.name, perms: (st.perms || []).filter(p => PERM_IDS.includes(p)) }; }
    if (s.role === 'mentor') { const m = await store.get('mentor', s.sub); if (!m || m.active === false) return null; if (!(await stillValid(s, m))) return drop(); return { kind: 'mentor', id: m.id, name: m.name, perms: (m.perms || []).filter(p => PERM_IDS.includes(p)), mentor: m }; }
    return null;
  }
  const can = (a, p) => !!a && (a.owner || a.perms.includes(p));
  async function checkChallenge(body) {
    if (clean(body.website, 50)) return 'Request blocked.';
    const c = body.chalId && (await store.get('chal', String(body.chalId)));
    if (!c || c.exp < now()) return 'The verification question expired. Please answer the new one.';
    await store.del('chal', String(body.chalId));
    if (String(body.chalAns || '').trim() !== String(c.a)) return 'The verification answer is wrong. Please try the new question.';
    return null;
  }
  return { limit, overLimit, take, newAccessToken, checkAccessToken, openWithToken, reissueAccess, mailAccess, addAccess, grantAccess, newSession, endSession, endSessionsOf, actor, can, audit, checkChallenge };
}
