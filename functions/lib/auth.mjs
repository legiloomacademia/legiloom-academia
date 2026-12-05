// Sessions, who is calling, what they may do, the audit log, rate limits and the bot challenge.
import { PERM_IDS } from '../../public/config.mjs';
import { rnd, clean } from './util.mjs';

export function createAuth({ store, now }) {
  async function audit(who, text) { const t = now(); await store.put('audit', 'a' + t + rnd(3), { at: t, who, text }); }
  async function limit(key, max, windowMs) {
    const t = now(); const id = key + ':' + Math.floor(t / windowMs);
    const r = (await store.get('rate', id)) || { n: 0 }; r.n++; await store.put('rate', id, r); return r.n <= max;
  }
  async function newSession(role, sub, hours) { const tok = rnd(32); await store.put('sess', tok, { role, sub, tok, exp: now() + hours * 3600000 }); return tok; }
  // Who is calling? owner (full access), staff (granted features), or mentor (+ any granted features)
  async function actor(token) {
    if (!token) return null; const s = await store.get('sess', token);
    if (!s || s.exp < now()) return null;
    if (s.role === 'admin' || s.role === 'owner') return { kind: 'owner', id: 'owner', name: 'Admin', owner: true, perms: PERM_IDS.slice() };
    if (s.role === 'staff') { const st = await store.get('staff', s.sub); if (!st || !st.active) return null; return { kind: 'staff', id: st.id, name: st.name, perms: (st.perms || []).filter(p => PERM_IDS.includes(p)) }; }
    if (s.role === 'mentor') { const m = await store.get('mentor', s.sub); if (!m || m.active === false) return null; return { kind: 'mentor', id: m.id, name: m.name, perms: (m.perms || []).filter(p => PERM_IDS.includes(p)), mentor: m }; }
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
  return { limit, newSession, actor, can, audit, checkChallenge };
}
