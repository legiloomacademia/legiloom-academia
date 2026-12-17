// Clerk: which instance this site trusts, session-token checks, and the few Backend API calls we make.
// Logs carry Clerk user IDs only: never a token, a key, an email or Clerk's own error text.
import { demoHost, demoMode } from '../../public/config.mjs';

const enc = new TextEncoder();
const API = 'https://api.clerk.com/v1/users/', INVITES = 'https://api.clerk.com/v1/invitations';
export const INVITE_DAYS = 30;   // how long an invitation link works
const KEYS = new Map();   // frontend host -> { keys: Map(kid -> CryptoKey), at, tried }: shared by requests in one worker instance
const SKEW = 5;           // seconds of clock difference allowed on exp and nbf

// The Frontend API host a publishable key names: pk_test_/pk_live_ + base64("host$"). '' when the key is not one.
export function frontendOf(pk) {
  const m = /^pk_(test|live)_([A-Za-z0-9+/=]+)$/.exec(String(pk || ''));
  if (!m) return '';
  let s; try { s = atob(m[2]); } catch (e) { return ''; }
  return /^[a-z0-9.-]+\.[a-z]{2,}\$$/.test(s) ? s.slice(0, -1) : '';
}
// 'clerk': real sign-in. 'demo': no keys on a demo site, so only the demo identity works. 'off': refuse sign-in.
// Test keys only on a local or staging host, live keys only with a real https SITE_URL, both keys of the same kind.
export function clerkMode(env) {
  const pk = String(env.CLERK_PUBLISHABLE_KEY || ''), sk = String(env.CLERK_SECRET_KEY || '');
  const kind = (pk.match(/^pk_(test|live)_/) || [])[1];
  const paired = !!kind && sk.startsWith('sk_' + kind + '_') && !!frontendOf(pk);
  if (demoHost(env)) return paired && kind === 'test' ? 'clerk' : !pk && !sk && demoMode(env) && String(env.DEMO_SHOW_OTP || 'true') !== 'false' ? 'demo' : 'off';
  return paired && kind === 'live' && /^https:\/\/[^/]+\.[^/]+/.test(env.SITE_URL || '') && !env.SITE_GUESSED ? 'clerk' : 'off';
}

const json64 = s => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));
const bytes64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

export function createClerk({ env, fetch: f, now = () => Date.now(), cache = KEYS }) {
  const call = f || ((...a) => fetch(...a));
  const mode = clerkMode(env), key = mode === 'clerk' ? env.CLERK_PUBLISHABLE_KEY : '';
  const host = frontendOf(env.CLERK_PUBLISHABLE_KEY), iss = 'https://' + host;
  let site = ''; try { site = new URL(env.SITE_URL).origin; } catch (e) {}
  const NO = { status: 401, error: 'Please log in again.' }, DOWN = { status: 503, error: 'Sign-in is not available right now. Please try again in a few minutes.' };

  async function loadKeys() {
    const c = cache.get(host) || { keys: new Map(), at: 0, tried: 0 }; c.tried = now(); cache.set(host, c);
    const r = await call(iss + '/.well-known/jwks.json', { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error('jwks ' + r.status);
    const keys = new Map();
    for (const k of (await r.json()).keys || []) if (k.kty === 'RSA' && k.kid) keys.set(k.kid, await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
    c.keys = keys; c.at = now();
    return c;
  }
  // The key for kid: from the cache (an hour), else one fetch, and at most one refetch a minute for a kid we have not seen.
  async function keyFor(kid) {
    let c = cache.get(host);
    if (!c || now() - c.at > 3600000 || (!c.keys.has(kid) && now() - c.tried > 60000)) c = await loadKeys();
    return c.keys.get(kid) || null;
  }

  // 'Bearer <jwt>' -> { sub, sid }, or { status: 401 } for any token that fails a check, { status: 503 } when Clerk's keys cannot be fetched.
  async function verify(bearer) {
    if (mode !== 'clerk' || !site) return NO;
    const m = /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(String(bearer || ''));
    if (!m) return NO;
    let h, p; try { h = json64(m[1]); p = json64(m[2]); } catch (e) { return NO; }
    if (h.alg !== 'RS256' || typeof h.kid !== 'string') return NO;
    let k; try { k = await keyFor(h.kid); } catch (e) { console.error('Clerk keys could not be fetched'); return DOWN; }
    if (!k) return NO;
    let good = false; try { good = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', k, bytes64(m[3]), enc.encode(m[1] + '.' + m[2])); } catch (e) {}
    const t = now() / 1000;
    if (!good || p.iss !== iss || !(p.exp > t - SKEW) || (p.nbf !== undefined && !(p.nbf <= t + SKEW))) return NO;
    if (p.azp !== site || typeof p.sub !== 'string' || !/^user_[A-Za-z0-9]+$/.test(p.sub) || typeof p.sid !== 'string' || !p.sid || p.sts === 'pending') return NO;
    return { sub: p.sub, sid: p.sid };
  }

  const api = (id, method = 'GET') => call(API + id, { method, headers: { authorization: 'Bearer ' + env.CLERK_SECRET_KEY }, signal: AbortSignal.timeout(5000) });
  const isId = id => /^user_[A-Za-z0-9]+$/.test(String(id || ''));
  // A Clerk user: { id, primary, emails, name }. Only addresses Clerk verified count (a Google one too); primary is '' unless verified.
  // null: no such user. { status: 503 }: Clerk did not answer.
  async function user(id) {
    if (!isId(id)) return null;
    let r; try { r = await api(id); } catch (e) { console.error('Clerk user lookup failed for ' + id); return DOWN; }
    if (r.status === 404) return null;
    if (!r.ok) { console.error('Clerk user lookup for ' + id + ' answered ' + r.status); return DOWN; }
    const u = await r.json();
    const ok = (u.email_addresses || []).filter(e => e && e.verification && e.verification.status === 'verified' && typeof e.email_address === 'string');
    const prim = ok.find(e => e.id === u.primary_email_address_id);
    return { id: u.id, primary: prim ? prim.email_address.toLowerCase() : '', emails: ok.map(e => e.email_address.toLowerCase()), name: [u.first_name, u.last_name].filter(Boolean).join(' ').trim() };
  }
  // Deletes a Clerk user. true when it is gone (also when it already was), else { status: 503 }.
  async function remove(id) {
    if (!isId(id)) return true;
    try { const r = await api(id, 'DELETE'); if (r.ok || r.status === 404) return true; console.error('Clerk delete for ' + id + ' answered ' + r.status); }
    catch (e) { console.error('Clerk delete failed for ' + id); }
    return DOWN;
  }
  const post = (url, body, ms = 8000) => call(url, { method: 'POST', headers: { authorization: 'Bearer ' + env.CLERK_SECRET_KEY, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  // The IDs of an address's open invitations, newest first, as Clerk has them; or { error }: a reason the admin can read.
  async function openInvites(email) {
    if (mode !== 'clerk') return { error: 'sign-in is not set up on this site' };
    try {
      const r = await call(INVITES + '?status=pending&order_by=-created_at&limit=100&email_address=' + encodeURIComponent(email), { headers: { authorization: 'Bearer ' + env.CLERK_SECRET_KEY }, signal: AbortSignal.timeout(8000) });
      if (r.ok) { const l = await r.json(); return (Array.isArray(l) ? l : l.data || []).filter(i => i.status === 'pending' && String(i.email_address).toLowerCase() === email).map(i => i.id); }
      console.error('Clerk invitation list answered ' + r.status); return { error: 'the sign-in service answered ' + r.status };
    } catch (e) { console.error('Clerk invitation list got no answer'); return { error: 'the sign-in service did not answer' }; }
  }
  // Closes every open link for this address, and the one we have on record. true, or { error } with at least one perhaps still open.
  async function closeInvites(email, id) {
    const open = await openInvites(email); if (open.error) return open;
    for (const i of new Set([...open, id])) if ((await revoke(i)) !== true) return { error: 'the earlier link could not be closed' };
    return true;
  }
  // Clerk emails this address an invitation whose link opens our mentor login. { id }, or { error }: a reason the admin can read.
  // No answer is not a refusal: Clerk may have sent the email, so its own list decides. unsure: the list does not show one (yet).
  // Call closeInvites first: then an open invitation found in the list is the one just sent.
  // ignore_existing: an earlier invitation or an existing Clerk account is not an error; that person's link signs them in instead.
  async function invite(email) {
    if (mode !== 'clerk' || !site) return { error: 'sign-in is not set up on this site' };
    try {
      const r = await post(INVITES, { email_address: email, redirect_url: site + '/#/mentor', notify: true, ignore_existing: true, expires_in_days: INVITE_DAYS }, 20000);
      if (r.ok) return { id: String((await r.json()).id) };
      console.error('Clerk invitation answered ' + r.status);
      const mins = Math.ceil(Number(r.headers.get('retry-after')) / 60);
      if (r.status === 429) return { error: 'too many invitations were sent this hour, try again ' + (mins > 0 ? 'in ' + mins + ' minute' + (mins > 1 ? 's' : '') : 'later') };
      if (r.status === 400 || r.status === 422) return { error: 'the sign-in service refused it (' + r.status + '), check the email address' };
      if (r.status < 500) return { error: 'the sign-in service answered ' + r.status };
    } catch (e) { console.error('Clerk invitation got no answer (' + e.name + ')'); }
    const [id] = [].concat(await openInvites(email));
    return typeof id === 'string' ? { id } : { unsure: true };
  }
  // Closes an invitation's link. true when it is closed (also when it was already used, revoked or expired), else { status: 503 }.
  async function revoke(id) {
    if (!/^inv_[A-Za-z0-9]+$/.test(String(id || ''))) return true;
    try { const r = await post(INVITES + '/' + id + '/revoke', {}); if (r.ok || [400, 404, 422].includes(r.status)) return true; console.error('Clerk invitation revoke answered ' + r.status); }
    catch (e) { console.error('Clerk invitation revoke got no answer'); }
    return DOWN;
  }
  return { mode, key, verify, user, remove, invite, closeInvites, DOWN };
}
