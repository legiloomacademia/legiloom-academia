// Upload checks and chunked file storage (chunks keep each file inside database row limits).
import { MAX_FILE_MB } from '../../public/config.mjs';
import { oneLine, rnd } from './util.mjs';

export function createFiles(ctx) {
  const { store, now, env } = ctx;
  const MAX_FILE = Math.round((Number(env.MAX_FILE_MB) || MAX_FILE_MB) * 1024 * 1024);
  const CHUNK = 400000;
  const UNPAID_MAX = 125 * 1048576;   // the files of all unpaid records together, so visitors who never pay cannot fill the database
  function fileRows(f) {
    const rows = []; const n = Math.max(1, Math.ceil(f.data.length / CHUNK));
    for (let k = 0; k < n; k++) rows.push(['chunk', f.id + ':' + k, { d: f.data.slice(k * CHUNK, (k + 1) * CHUNK) }]);
    rows.push(['file', f.id, { id: f.id, name: f.name, mime: f.mime, size: Math.floor(f.data.length * 3 / 4), chunks: n, owner: f.owner, at: now() }]);
    return rows;
  }
  function checkFile(f, label) {
    if (!f || !f.name || !f.data) return { error: 'Attach your ' + label + ' (PDF or Word file).' };
    const name = oneLine(f.name, 120).replace(/[\\/]/g, '_'); const ext = (name.split('.').pop() || '').toLowerCase();
    const mimes = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
    if (!mimes[ext]) return { error: 'Only PDF, DOC or DOCX files are accepted.' };
    const data = String(f.data).replace(/^data:[^,]*,/, '');
    if (!/^[A-Za-z0-9+/]+=*$/.test(data)) return { error: 'The file could not be read. Please try again.' };
    const size = data.length * 3 / 4 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);   // exact: padding is not part of the file
    if (size > MAX_FILE) return { error: 'File is too large. The limit is ' + Math.round(MAX_FILE / 1048576 * 10) / 10 + ' MB.' };
    if (size < 50) return { error: 'The file looks empty.' };
    return { file: { name, mime: mimes[ext], data } };
  }
  // unpaid: nobody has paid for this record yet. Its file counts toward UNPAID_MAX through an 'unpaidfile' row until the payment; null when there is no room.
  // The row is written before the rows are added up, so requests at the same moment cannot pass the limit together.
  async function saveFile(f, owner, unpaid) {
    const id = 'F' + rnd(10), rows = fileRows({ id, name: f.name, mime: f.mime, data: f.data, owner }), size = Math.floor(f.data.length * 3 / 4);
    if (unpaid) {
      await store.put('unpaidfile', id, { id, size, chunks: rows.length - 1, owner, at: now() });
      if ((await store.all('unpaidfile')).reduce((sum, x) => sum + x.size, 0) > UNPAID_MAX) { await store.del('unpaidfile', id); return null; }
    }
    await store.putMany(rows).catch(async e => { await dropFile(id); throw e; });   // several statements, so clear what a failed save left
    return { id, name: f.name, size };
  }
  // Room for one more free paper: the files of free papers nobody has reviewed yet get their own 125 MB, apart from the unpaid files, so they never stop a paid upload.
  // shortcut: read before the file is saved, so papers sent at the same moment can pass together. The 20 free papers a day (research.mjs) bound that; reserve the size in a row if that limit is raised.
  async function freeRoom(f) {
    const waiting = (await store.all('research')).filter(r => r.pay === 'free' && r.file && ['received', 'review'].includes(r.status));
    return waiting.reduce((sum, r) => sum + r.file.size, Math.floor(f.data.length * 3 / 4)) <= UNPAID_MAX;
  }
  // The 'unpaidfile' row goes last: if this stops half way, the sweep in payments.mjs finds it and finishes.
  async function dropFile(id) {
    await store.delPrefix('chunk', id + ':');   // one query whatever the size, so a sweep stays far below D1's 1000 queries a request
    await store.del('file', id); await store.del('unpaidfile', id);
  }
  async function loadFile(id) {
    const meta = await store.get('file', id); if (!meta) return null;
    let data = ''; for (let k = 0; k < meta.chunks; k++) { const c = await store.get('chunk', id + ':' + k); data += c ? c.d : ''; }
    return { name: meta.name, mime: meta.mime, size: meta.size, owner: meta.owner, data };
  }
  return { maxMB: MAX_FILE / 1048576, fileRows, checkFile, saveFile, freeRoom, dropFile, loadFile };
}
