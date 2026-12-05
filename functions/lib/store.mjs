// D1 access: one docs table of JSON rows.
let ready = false;
export function d1Store(db) {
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
