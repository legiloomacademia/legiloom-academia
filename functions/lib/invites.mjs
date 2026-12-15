// Clerk's invitation email for a registered mentor, and where it stands. Kept on the mentor's own row, no table or column of its own:
// invite { email, at, id } (no id: revoked or not sent), and loginEmail, the registered email the mentor last logged in with (routes/login.mjs).
import { stamp } from '../../public/time.mjs';
import { INVITE_DAYS } from './clerk.mjs';

export const INVITE_COOLDOWN = 5 * 60000;
const mailOf = m => String(m.email || '').toLowerCase();

// For the Admin list: joined (has logged in with the registered email), invited, or none. A changed email starts over.
export function inviteState(m, t) {
  const i = m.invite;
  if (m.loginEmail && m.loginEmail === mailOf(m)) return { state: 'joined' };
  if (!i || !i.id || i.email !== mailOf(m)) return { state: 'none' };
  return { state: 'invited', at: stamp(i.at), expired: t - i.at >= INVITE_DAYS * 86400000 };
}

export function createInvites({ store, now, clerk, audit }) {
  // Changes one mentor's row with f(row); a change made meanwhile is kept, then f runs again. null: f said no, or the row is gone.
  async function patch(id, f) {
    for (let i = 0; i < 3; i++) {
      const m = await store.get('mentor', id), next = m && f(m);
      if (!next) return null;
      if (await store.swap('mentor', id, m, next)) return m;
    }
    return null;
  }
  // { invite: 'sent' | 'demo' | 'wait' (with minutes) | 'failed' (with why) }. The row is claimed before Clerk is called, so a double press or a
  // second tab sends one email; a failed send gives the claim back, so it can be tried again at once.
  async function send(id) {
    let wait = 0;
    const m = await patch(id, x => {
      wait = x.invite && x.invite.email === mailOf(x) ? x.invite.at + INVITE_COOLDOWN - now() : 0;
      return wait > 0 ? null : { ...x, invite: { email: mailOf(x), at: now() } };
    });
    if (!m) return wait > 0 ? { invite: 'wait', minutes: Math.ceil(wait / 60000) } : { invite: 'failed', why: 'this mentor was just changed' };
    const email = mailOf(m), at = now(), r = clerk.mode === 'demo' ? { id: 'demo' } : await clerk.invite(email);
    await patch(id, x => ({ ...x, invite: r.id ? { email, at, id: r.id } : m.invite }));
    if (!r.id) return { invite: 'failed', why: r.error };
    if (m.invite && m.invite.id) await clerk.revoke(m.invite.id);   // one working link per mentor
    await audit('admin', 'invitation sent to ' + m.name);
    return { invite: clerk.mode === 'demo' ? 'demo' : 'sent' };
  }
  // true when the invitation is closed, else { status, error }. The time stays, so revoking does not skip the cooldown.
  async function revoke(m) {
    if (inviteState(m, now()).state !== 'invited') return { status: 400, error: 'There is no open invitation to revoke.' };
    const r = await clerk.revoke(m.invite.id); if (r !== true) return r;
    await patch(m.id, x => ({ ...x, invite: { email: m.invite.email, at: m.invite.at } }));
    return true;
  }
  return { send, revoke };
}
