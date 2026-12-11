// A D1 binding on an in-memory SQLite database, so a spec runs the real SQL of functions/lib/store.mjs.
// lag: random 1-5 ms before each statement, like D1 over the network. A batch is one transaction.
import { DatabaseSync } from 'node:sqlite';

export function sqliteD1({ lag = false } = {}) {
  const db = new DatabaseSync(':memory:');
  // the statements of init() in store.mjs, which runs only once per process
  db.exec("CREATE TABLE docs (tbl TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (tbl, id)); CREATE TABLE slots (mentor_id TEXT NOT NULL, slot TEXT NOT NULL, booking_id TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('held','booked','offered')), expires_at INTEGER, PRIMARY KEY (mentor_id, slot))");
  const wait = () => (lag ? new Promise(r => setTimeout(r, 1 + Math.random() * 4)) : undefined);
  const stmt = (sql, args = []) => {
    const now = () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } });
    return { now, bind: (...a) => stmt(sql, a), async run() { await wait(); return now(); },
      async first() { await wait(); return db.prepare(sql).get(...args) || null; },
      async all() { await wait(); return { results: db.prepare(sql).all(...args) }; } };
  };
  return {
    prepare: sql => stmt(sql),
    async batch(list) { await wait(); db.exec('BEGIN'); try { const out = list.map(s => s.now()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } },
    rows: sql => db.prepare(sql).all(),
  };
}
