// Cloudflare Pages Function: every /api/* request lands here.
// Needs a D1 binding named DB. Optional secrets: GEMINI_API_KEY, GEMINI_MODEL,
// ADMIN_EMAIL, ADMIN_PASSWORD, SITE_URL, MAIL_DAILY_CAP,
// OTP_IP_LIMIT (login-code requests per network per 15 minutes, default 20).
// Demo only: DEMO_MODE and DEMO_SHOW_OTP ("false" hides demo codes). Set on any address that is not local or staging, they close the site.
// Real email (ignored in demo mode): BREVO_API_KEY (a secret), MAIL_FROM_EMAIL and MAIL_REPLY_TO, plus MAIL_FROM_NAME for the sender's name.
// Without those three, emails are only recorded; outside demo mode they are marked held and login codes answer 503.
// CRON_SECRET (a secret): lets the cron Worker (workers/cron) start the due reminders at /api/cron/mail. Without it that address answers 404.
// Razorpay: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET. Live keys work only with a production SITE_URL, test keys only on staging or
// localhost; anything else keeps payments closed (paymentsMode in lib/payments.mjs).
// Clerk sign-in: CLERK_PUBLISHABLE_KEY (text) and CLERK_SECRET_KEY (a secret). Test keys work only on staging or localhost, live keys only with a
// production SITE_URL; any other mix turns sign-in off (clerkMode in lib/clerk.mjs).
// Required outside demo mode: SESSION_PEPPER (a secret; login codes are hashed with it). Without it, mentor and team logins answer 503.
import { d1Store } from '../lib/store.mjs';
import { createCore, DOWN, isHealth } from '../lib/core.mjs';
import { geminiClient } from '../lib/ai.mjs';

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

export async function onRequest({ request, env, waitUntil }) {
  const url = new URL(request.url);
  if (!env.DB) {
    console.error('Database not connected: add a D1 binding named DB in Cloudflare Pages settings.');
    return new Response(JSON.stringify(DOWN), { status: 503, headers: HEADERS });
  }
  if (request.method !== 'GET' && request.method !== 'POST' && request.method !== 'PUT') return new Response('Method not allowed', { status: 405 });
  if (request.method !== 'GET') {
    const origin = request.headers.get('origin');
    if (origin && new URL(origin).host !== url.host) return new Response(JSON.stringify({ error: 'Cross-site request blocked' }), { status: 403, headers: HEADERS });
  }
  const store = d1Store(env.DB);
  if (!isHealth(url.pathname)) await store.init();
  const core = createCore({ store, env: env.SITE_URL ? env : { ...env, SITE_URL: url.origin, SITE_GUESSED: true }, waitUntil, ai: geminiClient(env.GEMINI_API_KEY, env.GEMINI_MODEL) });
  if (url.pathname === '/api/payments/webhook' && request.method === 'POST') {
    const r = await core.webhook(await request.arrayBuffer(), request.headers.get('x-razorpay-signature'), request.headers.get('x-razorpay-event-id'));
    return new Response(JSON.stringify(r.data), { status: r.status, headers: HEADERS });
  }
  let body = {};
  if (request.method === 'GET') url.searchParams.forEach((v, k) => { body[k] = v; });
  else { try { body = await request.json(); } catch (e) { body = {}; } }
  const ip = request.headers.get('cf-connecting-ip') || '';
  const jar = Object.fromEntries((request.headers.get('cookie') || '').split(';').map(c => c.trim().split('=')));
  const cookies = { admin: jar['__Host-lg_admin'] || '', mentor: jar['__Host-lg_mentor'] || '' };
  // Owner, mentor and team sessions travel only in these HttpOnly cookies. The Authorization header is read only as a student's Clerk token.
  const r = await core.handle(request.method, url.pathname, body, ip, cookies, request.headers.get('x-cron-secret'), request.headers.get('authorization') || '');
  const headers = new Headers(HEADERS);
  for (const c of r.cookies || []) headers.append('set-cookie', c);   // one header per cookie
  return new Response(JSON.stringify(r.data), { status: r.status, headers });
}
