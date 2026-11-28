// Cloudflare Pages Function: every /api/* request lands here.
// Needs a D1 binding named DB. Optional secrets: GEMINI_API_KEY, GEMINI_MODEL,
// ADMIN_EMAIL, ADMIN_PASSWORD, DEMO_SHOW_OTP ("false" hides demo codes), SITE_URL, MAIL_DAILY_CAP.
import { createCore, geminiClient, DOWN, isHealth } from '../../public/core.mjs';

let ready = false;
function d1Store(db) {
  return {
    async ping() { await db.prepare('SELECT 1').first(); },
    async init() {
      if (ready) return;
      await db.prepare('CREATE TABLE IF NOT EXISTS docs (tbl TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (tbl, id))').run();
      ready = true;
    },
    async all(tbl) { const r = await db.prepare('SELECT data FROM docs WHERE tbl = ?').bind(tbl).all(); return (r.results || []).map(x => JSON.parse(x.data)); },
    async prefix(tbl, pfx) { const r = await db.prepare('SELECT data FROM docs WHERE tbl = ? AND id >= ? AND id < ?').bind(tbl, pfx, pfx + '\uffff').all(); return (r.results || []).map(x => JSON.parse(x.data)); },
    async get(tbl, id) { const r = await db.prepare('SELECT data FROM docs WHERE tbl = ? AND id = ?').bind(tbl, id).first(); return r ? JSON.parse(r.data) : null; },
    async put(tbl, id, obj) { await db.prepare('INSERT INTO docs (tbl, id, data) VALUES (?, ?, ?) ON CONFLICT(tbl, id) DO UPDATE SET data = excluded.data').bind(tbl, id, JSON.stringify(obj)).run(); },
    async putMany(rows) {
      for (let i = 0; i < rows.length; i += 30) {
        const chunk = rows.slice(i, i + 30);
        const sql = 'INSERT INTO docs (tbl, id, data) VALUES ' + chunk.map(() => '(?, ?, ?)').join(', ') + ' ON CONFLICT(tbl, id) DO UPDATE SET data = excluded.data';
        await db.prepare(sql).bind(...chunk.flatMap(r => [r[0], r[1], JSON.stringify(r[2])])).run();
      }
    },
    async add(tbl, id, obj) { const r = await db.prepare('INSERT INTO docs (tbl, id, data) VALUES (?, ?, ?) ON CONFLICT(tbl, id) DO NOTHING').bind(tbl, id, JSON.stringify(obj)).run(); return !!(r.meta && r.meta.changes); },
    async del(tbl, id) { await db.prepare('DELETE FROM docs WHERE tbl = ? AND id = ?').bind(tbl, id).run(); },
    async clear() { await db.prepare('DELETE FROM docs').run(); },
    // Replaces everything in one D1 batch. A batch runs as a single transaction: other requests never see it half done.
    async replaceAll(rows) {
      const stmts = [db.prepare('DELETE FROM docs')];
      for (let i = 0; i < rows.length; i += 30) {
        const chunk = rows.slice(i, i + 30);
        const sql = 'INSERT INTO docs (tbl, id, data) VALUES ' + chunk.map(() => '(?, ?, ?)').join(', ');
        stmts.push(db.prepare(sql).bind(...chunk.flatMap(r => [r[0], r[1], JSON.stringify(r[2])])));
      }
      await db.batch(stmts);
    }
  };
}

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

export async function onRequest({ request, env }) {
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
  const core = createCore({ store, env: { ...env, SITE_URL: env.SITE_URL || url.origin }, ai: geminiClient(env.GEMINI_API_KEY, env.GEMINI_MODEL) });
  let body = {};
  if (request.method === 'GET') url.searchParams.forEach((v, k) => { body[k] = v; });
  else { try { body = await request.json(); } catch (e) { body = {}; } }
  const auth = request.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const ip = request.headers.get('cf-connecting-ip') || '';
  const r = await core.handle(request.method, url.pathname, body, token, ip);
  return new Response(JSON.stringify(r.data), { status: r.status, headers: HEADERS });
}
