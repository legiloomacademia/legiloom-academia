// D1 access: one docs table of JSON rows, and the slots table that decides who holds a time.
let ready = false;
const SLOT_COLS = '(mentor_id, slot, booking_id, state, expires_at)';
export function d1Store(db) {
  return {
    async ping() { await db.prepare('SELECT 1').first(); },
    async init() {
      if (ready) return;
      await db.batch([   // one round trip on a fresh server instance
        db.prepare('CREATE TABLE IF NOT EXISTS docs (tbl TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (tbl, id))'),
        db.prepare("CREATE TABLE IF NOT EXISTS slots (mentor_id TEXT NOT NULL, slot TEXT NOT NULL, booking_id TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('held','booked','offered')), expires_at INTEGER, PRIMARY KEY (mentor_id, slot))"),
        db.prepare('CREATE INDEX IF NOT EXISTS slots_booking ON slots (booking_id)')
      ]);
      ready = true;
    },
    async all(tbl) { const r = await db.prepare('SELECT data FROM docs WHERE tbl = ?').bind(tbl).all(); return (r.results || []).map(x => JSON.parse(x.data)); },
    async prefix(tbl, pfx) { const r = await db.prepare('SELECT data FROM docs WHERE tbl = ? AND id >= ? AND id < ?').bind(tbl, pfx, pfx + '￿').all(); return (r.results || []).map(x => JSON.parse(x.data)); },
    async get(tbl, id) { const r = await db.prepare('SELECT data FROM docs WHERE tbl = ? AND id = ?').bind(tbl, id).first(); return r ? JSON.parse(r.data) : null; },
    async put(tbl, id, obj) { await db.prepare('INSERT INTO docs (tbl, id, data) VALUES (?, ?, ?) ON CONFLICT(tbl, id) DO UPDATE SET data = excluded.data').bind(tbl, id, JSON.stringify(obj)).run(); },
    async putMany(rows) {
      for (let i = 0; i < rows.length; i += 10) {   // 10 file chunks are 4 MB in one statement; a 10 MB file in one statement would be 12 MB
        const chunk = rows.slice(i, i + 10);
        const sql = 'INSERT INTO docs (tbl, id, data) VALUES ' + chunk.map(() => '(?, ?, ?)').join(', ') + ' ON CONFLICT(tbl, id) DO UPDATE SET data = excluded.data';
        await db.prepare(sql).bind(...chunk.flatMap(r => [r[0], r[1], JSON.stringify(r[2])])).run();
      }
    },
    async add(tbl, id, obj) { const r = await db.prepare('INSERT INTO docs (tbl, id, data) VALUES (?, ?, ?) ON CONFLICT(tbl, id) DO NOTHING').bind(tbl, id, JSON.stringify(obj)).run(); return !!(r.meta && r.meta.changes); },
    // Counts one more use of a { n } row unless it already reached max (1 or more). One statement, so parallel calls never share a count.
    async bump(tbl, id, max) {
      const r = await db.prepare("INSERT INTO docs (tbl, id, data) VALUES (?, ?, '{\"n\":1}') ON CONFLICT(tbl, id) DO UPDATE SET data = json_set(data, '$.n', json_extract(data, '$.n') + 1) WHERE json_extract(data, '$.n') < ?").bind(tbl, id, max).run();
      return !!(r.meta && r.meta.changes);
    },
    // Replaces a document only while it still equals prev, as get() returned it. False: someone changed it first and nothing was written.
    async swap(tbl, id, prev, next) { const r = await db.prepare('UPDATE docs SET data = ? WHERE tbl = ? AND id = ? AND data = ?').bind(JSON.stringify(next), tbl, id, JSON.stringify(prev)).run(); return !!(r.meta && r.meta.changes); },
    async del(tbl, id) { await db.prepare('DELETE FROM docs WHERE tbl = ? AND id = ?').bind(tbl, id).run(); },
    async delPrefix(tbl, pfx) { await db.prepare('DELETE FROM docs WHERE tbl = ? AND id >= ? AND id < ?').bind(tbl, pfx, pfx + '￿').run(); },
    async clear() { await db.prepare('DELETE FROM docs').run(); },
    // Replaces documents and slot rows in one D1 batch. A batch runs as a single transaction: other requests never see it half done.
    async replaceAll(rows, slotRows = []) {
      const stmts = [db.prepare('DELETE FROM docs'), db.prepare('DELETE FROM slots')];
      for (let i = 0; i < rows.length; i += 30) {
        const chunk = rows.slice(i, i + 30);
        const sql = 'INSERT INTO docs (tbl, id, data) VALUES ' + chunk.map(() => '(?, ?, ?)').join(', ');
        stmts.push(db.prepare(sql).bind(...chunk.flatMap(r => [r[0], r[1], JSON.stringify(r[2])])));
      }
      for (let i = 0; i < slotRows.length; i += 20) {
        const chunk = slotRows.slice(i, i + 20);
        stmts.push(db.prepare('INSERT INTO slots ' + SLOT_COLS + ' VALUES ' + chunk.map(() => '(?, ?, ?, ?, ?)').join(', ')).bind(...chunk.flatMap(r => [r.mentorId, r.slot, r.bookingId, r.state, r.expiresAt ?? null])));
      }
      await db.batch(stmts);
    },
    // The one statement that picks a winner: a free time, a row this booking already holds, or a hold that has run out.
    async slotClaim({ mentorId, slot, bookingId, state, expiresAt, now }) {
      const r = await db.prepare('INSERT INTO slots ' + SLOT_COLS + ' VALUES (?, ?, ?, ?, ?) ON CONFLICT(mentor_id, slot) DO UPDATE SET booking_id = excluded.booking_id, state = excluded.state, expires_at = excluded.expires_at ' +
        "WHERE slots.booking_id = excluded.booking_id OR (slots.state = 'held' AND slots.expires_at <= ?)").bind(mentorId, slot, bookingId, state, expiresAt ?? null, now).run();
      return !!(r.meta && r.meta.changes === 1);
    },
    // Turns this booking's hold into 'booked', writes the booking and frees its other rows (offered times, a former mentor's time), in one transaction.
    // prev: the booking as get() returned it, for one that was saved before; a payment or refund that changed it meanwhile wins.
    // False: the hold was lost or the booking changed, and nothing was written.
    async saveBooked(b, prev) {
      const won = "EXISTS (SELECT 1 FROM slots WHERE mentor_id = ? AND slot = ? AND booking_id = ? AND state = 'booked')" + (prev ? " AND EXISTS (SELECT 1 FROM docs WHERE tbl = 'booking' AND id = ? AND data = ?)" : '');
      const same = prev ? [b.id, JSON.stringify(prev)] : [];
      const [, , ins] = await db.batch([
        db.prepare("UPDATE slots SET state = 'booked', expires_at = NULL WHERE mentor_id = ? AND slot = ? AND booking_id = ?").bind(b.mentorId, b.slot, b.id),
        db.prepare('DELETE FROM slots WHERE booking_id = ? AND NOT (mentor_id = ? AND slot = ?) AND ' + won).bind(b.id, b.mentorId, b.slot, b.mentorId, b.slot, b.id, ...same),
        db.prepare("INSERT INTO docs (tbl, id, data) SELECT 'booking', ?, ? WHERE " + won + " ON CONFLICT(tbl, id) DO UPDATE SET data = excluded.data")
          .bind(b.id, JSON.stringify(b), b.mentorId, b.slot, b.id, ...same),
      ]);
      return !!(ins.meta && ins.meta.changes === 1);
    },
    // Frees this booking's rows, except the times in keep (one time or a list). state: only rows in this state.
    async slotRelease(bookingId, keep = [], state = '') {
      const k = [].concat(keep);
      await db.prepare('DELETE FROM slots WHERE booking_id = ?' + (k.length ? ' AND slot NOT IN (' + k.map(() => '?').join(', ') + ')' : '') + (state ? ' AND state = ?' : '')).bind(bookingId, ...k, ...(state ? [state] : [])).run();
    },
    async slotsTaken(mentorId, now, exceptBookingId = '') {
      const r = await db.prepare("SELECT slot FROM slots WHERE mentor_id = ? AND booking_id <> ? AND (state <> 'held' OR expires_at > ?)").bind(mentorId, exceptBookingId, now).all();
      return (r.results || []).map(x => x.slot);
    }
  };
}
