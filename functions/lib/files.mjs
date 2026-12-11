// Upload checks and chunked file storage (chunks keep each file inside database row limits).
import { oneLine, rnd } from './util.mjs';

export function createFiles(ctx) {
  const { store, now, env } = ctx;
  const MAX_FILE = Math.round((Number(env.MAX_FILE_MB) || 4) * 1024 * 1024);
  const CHUNK = 400000;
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
    const size = Math.floor(data.length * 3 / 4);
    if (size > MAX_FILE) return { error: 'File is too large. The limit is ' + Math.round(MAX_FILE / 1048576 * 10) / 10 + ' MB.' };
    if (size < 50) return { error: 'The file looks empty.' };
    return { file: { name, mime: mimes[ext], data } };
  }
  async function saveFile(f, owner) { const id = 'F' + rnd(10); const rec = { id, name: f.name, mime: f.mime, data: f.data, owner }; await store.putMany(fileRows(rec)); return { id, name: f.name, size: Math.floor(f.data.length * 3 / 4) }; }
  async function loadFile(id) {
    const meta = await store.get('file', id); if (!meta) return null;
    let data = ''; for (let k = 0; k < meta.chunks; k++) { const c = await store.get('chunk', id + ':' + k); data += c ? c.d : ''; }
    return { name: meta.name, mime: meta.mime, size: meta.size, owner: meta.owner, data };
  }
  return { fileRows, checkFile, saveFile, loadFile };
}
