// Shared demo core: the Cloudflare Pages Function runs it with D1.
// The page imports only its constants and form checks.
import { PATHS, PERMS, PERM_IDS, DEFAULT_SETTINGS, DURATIONS, REPLY_HOURS, DEGREES, SEMS, LANGS, PTYPES, HOURS, BLOCKING, demoMode, demoBlocked } from '../../public/config.mjs';
import { DAY, DOW, MON, istParts, pad, dateKey, slotKey, slotMs, hourLabel, slotLabel, stamp, monthStart, weekStart, weekKey, weekLabel } from '../../public/time.mjs';
import { rnd, digits, clean, num, maskContact, maskAcc } from './util.mjs';
import { createFiles } from './files.mjs';
import { createSeed, defaultAvail } from './seed.mjs';
import { createAuth, sessionCookie, sameSecret } from './auth.mjs';
import { createMail } from './mail.mjs';
import { createSlots } from './slots.mjs';
import { createBookings, mentorFees } from './bookings.mjs';
import { createPayments } from './payments.mjs';
import { razorpayClient } from './razorpay.mjs';
import { createClerk } from './clerk.mjs';
import { createAccounts } from './accounts.mjs';
import * as publicRoutes from './routes/public.mjs';
import * as studentRoutes from './routes/student.mjs';
import * as researchRoutes from './routes/research.mjs';
import * as loginRoutes from './routes/login.mjs';
import * as mentorRoutes from './routes/mentor.mjs';
import * as adminRoutes from './routes/admin.mjs';
import * as accountRoutes from './routes/accounts.mjs';
import { validateForm, validEmail, validName, normPhone, showPhone, txt } from '../../public/validate.mjs';
export { validateForm, validEmail, validName, normPhone, showPhone, txt, PATHS, PERMS, DURATIONS, REPLY_HOURS, DEGREES, SEMS, LANGS, PTYPES, HOURS, demoMode, slotKey, slotMs, hourLabel, slotLabel, maskContact, mentorFees };

// ---------- the core ----------
// Sample data and reset exist only when DEMO_MODE is exactly 'true' on a local or staging address; missing or unknown means off.
// The one reply for a missing or silent database; the cause is only logged.
export const DOWN = { ok: false, db: false, error: 'The service is not available right now.' };
export const isHealth = path => path === '/api/health' || path === '/api/health/';
const MAIL_TICK = { at: 0 };   // shared by every request handled in the same server instance
export function createCore(opts) {
  const store = opts.store;            // { ping, all, get, put, putMany, add, del, clear } async; add = insert only if absent, returns true/false
  const env = opts.env || {};
  const ai = opts.ai || null;          // async (q) => { category, summary, steps, mentor } | null
  const waitUntil = opts.waitUntil || null;   // keeps work running after the reply is sent
  const now = () => Date.now();
  const DEMO = demoMode(env), BLOCKED = demoBlocked(env);
  // Outside demo mode there is no default owner login, and no demo sign-in.
  const ADMIN_EMAIL = (env.ADMIN_EMAIL || (DEMO ? 'admin@demo.in' : '')).toLowerCase();
  const ADMIN_PASSWORD = env.ADMIN_PASSWORD || (DEMO ? 'Demo@2026' : '');
  const SHOW_OTP = DEMO && String(env.DEMO_SHOW_OTP || 'true') !== 'false';
  // Student access tokens are hashed with this secret. Without it, outside demo mode, bookings and mentor and team logins answer 503.
  const PEPPER = env.SESSION_PEPPER || (DEMO ? 'demo-pepper' : '');
  const NO_PAY = 'Payments are not open yet. Please check back soon.';

  const { maxMB, fileRows, checkFile, saveFile, freeRoom, dropFile, loadFile } = createFiles({ store, now, env });
  const clerk = opts.clerk || createClerk({ env, fetch: opts.clerkFetch });   // Clerk sign-in; specs pass a stand-in or answers for Clerk's servers
  const { limit, take, openWithToken, reissueAccess, mailAccess, addAccess, grantAccess, newSession, endSession, endSessionsOf, actor, can, audit, checkChallenge } = createAuth({ store, now, pepper: PEPPER, clerkUser: id => clerk.user(id) });
  const { settings, settingsFor, mentors, bookings, pathsLive, newId, declinesThisMonth, msgsFor, paidView, adminView, mentorView, studentView, researchStudentView, cleanLink } = createBookings({ store, now, can });
  const { mailCtx, compose, sendMail, rejected, bookingMails, processMail, later, MAIL_CAP, MAIL_LABEL, MAIL_LIVE, MAIL_OFF, offersPassed } = createMail({ store, now, env, settings, MAIL_TICK, waitUntil, audit, ADMIN_EMAIL });
  const { ensureSeed, seedOnce } = createSeed({ store, now, env, fileRows, compose, grantAccess });
  const { slotsFor, claimSlot, holdSlot, offerSlots, takenSet, altChoicesFor, isOpen } = createSlots({ store, now, bookings });
  const { ACCOUNTS, studentOf, writerOf, identityOf, signedIn } = createAccounts({ store, now, clerk, take, SHOW_OTP });
  const payments = createPayments({ store, now, env, rz: opts.razorpay || razorpayClient(env), waitUntil, audit, mailAccess, settings, sendMail, bookingMails, claimSlot, offerSlots, altChoicesFor, checkFile, saveFile, dropFile });

  const ok = (data, cookies) => (cookies ? { status: 200, data, cookies } : { status: 200, data });   // cookies: Set-Cookie values
  const err = (status, error) => ({ status, data: { error } });
  const badFields = fe => ({ status: 400, data: { error: Object.values(fe)[0], fields: fe } });

  const ctx = { store, ai, now, DEMO, NO_PAY, payments, ok, err, badFields, limit, take, openWithToken, reissueAccess, addAccess, offersPassed, grantAccess, PEPPER, audit, checkChallenge, checkFile, saveFile, freeRoom, dropFile, loadFile, sendMail, rejected, bookingMails, later,
    settings, mentors, pathsLive, newId, msgsFor, studentView, researchStudentView, slotsFor, claimSlot, holdSlot, offerSlots, takenSet, isOpen,
    env, newSession, endSession, endSessionsOf, sessionCookie, actor, can, bookings, settingsFor, declinesThisMonth, mentorView, paidView, adminView, altChoicesFor, cleanLink, mailCtx, compose, MAIL_LABEL, MAIL_CAP, MAIL_LIVE, MAIL_OFF, waitUntil, seedOnce, SHOW_OTP, ADMIN_EMAIL, ADMIN_PASSWORD, clerk, ACCOUNTS, studentOf, writerOf, identityOf, signedIn };

  async function route(method, path, body, ip, cookies, bearer) {
    body = body || {};
    const seg = path.replace(/^\/api\/?/, '').split('/').filter(Boolean);
    const p0 = seg[0], p1 = seg[1], p2 = seg[2], p3 = seg[3];

    const req = { method, seg, body, ip, cookies: cookies || {}, bearer: bearer || '' };   // cookies: { admin, mentor } session tokens; bearer: a student's Clerk token
    for (const r of [publicRoutes, studentRoutes, researchRoutes, loginRoutes, mentorRoutes, adminRoutes, accountRoutes]) { const out = await r.handle(ctx, req); if (out) return out; }   // each returns null for paths not its own

    return err(404, 'Not found');
  }

  async function health() {
    let timer;
    try {
      await Promise.race([store.ping(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out after 3000 ms')), 3000); })]);
    } catch (e) {
      console.error('Health check failed:', e);
      return { status: 503, data: DOWN };
    } finally { clearTimeout(timer); }
    const data = { ok: true, db: true, ai: !!ai, calls: 'zoom', mail: MAIL_LIVE ? 'brevo' : MAIL_OFF ? 'not configured' : 'outbox', payments: payments.mode === 'off' ? 'not configured' : payments.mode, maxMB, accounts: ACCOUNTS, demo: DEMO };
    if (BLOCKED) return { status: 503, data: { ...data, ok: false, error: 'DEMO_MODE or DEMO_SHOW_OTP is set, but SITE_URL is not a local or staging address. The site is closed until both are deleted and it is deployed again.' } };
    return ok(data);
  }

  // The cron Worker's call. Without the secret it answers like any unknown address, before reading or writing anything.
  async function cronMail(method, key) {
    if (method !== 'POST' || !(await sameSecret(key, env.CRON_SECRET))) return err(404, 'Not found');
    try { await payments.sweep(true); } catch (e) { console.error('Payment check failed:', e); }
    if (!MAIL_LIVE) return ok({ ran: false, why: DEMO ? 'demo mode is on' : 'real email is not set up' });
    try { return ok({ ran: true, ...(await processMail(true)) }); }
    catch (e) { console.error('Reminder run failed:', e); return err(500, 'The reminder run failed.'); }
  }

  return {
    // Razorpay's calls: raw is the body as bytes, before any parsing.
    async webhook(raw, sig, eventId) {
      if (BLOCKED) return err(503, DOWN.error);
      try { return await payments.webhook(raw, sig, eventId); }
      catch (e) { console.error('Webhook failed, Razorpay will send it again:', e.message); return err(500, 'Please send it again.'); }
    },
    // cronKey: the x-cron-secret header, used only by the cron Worker's call. bearer: the Authorization header, read only as a student's Clerk token.
    async handle(method, path, body, ip, cookies, cronKey, bearer) {
      // Ahead of seeding and mail: both use the database, so either can throw or hang when it is down.
      if (isHealth(path)) return health();
      if (BLOCKED) return err(503, DOWN.error);   // before anything reads, seeds, resets or emails
      if (path === '/api/cron/mail') return cronMail(method, cronKey);
      await ensureSeed();
      await later(processMail());   // never blocks a request on email
      await payments.tick();
      try { return await route(method, path, body, ip, cookies, bearer); }
      catch (e) { if (env.DEBUG_ERRORS) console.error(e); return { status: 500, data: { error: 'Something went wrong. Please try again.' } }; }
    }
  };
}
