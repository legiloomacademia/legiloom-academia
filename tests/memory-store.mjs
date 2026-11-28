// In-memory store for core-level specs. Mirrors the D1 store in functions/api/[[path]].js.
// lag: random 1-5 ms delay per operation, like D1 over the network. replaceAll: one atomic step, like a D1 batch.
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function memoryStore({ lag = false, replaceAll = true } = {}) {
  let data = {};
  const wait = () => (lag ? sleep(1 + Math.random() * 4) : undefined);
  const cp = o => JSON.parse(JSON.stringify(o));
  const s = {
    async ping() { await wait(); },
    async all(t) { await wait(); return Object.values(data[t] || {}).map(cp); },
    async prefix(t, p) { await wait(); return Object.entries(data[t] || {}).filter(([k]) => k.startsWith(p)).map(([, v]) => cp(v)); },
    async get(t, id) { await wait(); const v = (data[t] || {})[id]; return v ? cp(v) : null; },
    async put(t, id, o) { await wait(); (data[t] = data[t] || {})[id] = cp(o); },
    async putMany(rows) { for (let i = 0; i < rows.length; i += 30) { await wait(); rows.slice(i, i + 30).forEach(r => { (data[r[0]] = data[r[0]] || {})[r[1]] = cp(r[2]); }); } },
    async add(t, id, o) { await wait(); data[t] = data[t] || {}; if (data[t][id]) return false; data[t][id] = cp(o); return true; },
    async del(t, id) { await wait(); if (data[t]) delete data[t][id]; },
    async clear() { await wait(); data = {}; },
    count(t) { return Object.keys(data[t] || {}).length; },
  };
  if (replaceAll) s.replaceAll = async rows => { await wait(); const next = {}; rows.forEach(r => { (next[r[0]] = next[r[0]] || {})[r[1]] = cp(r[2]); }); data = next; };
  return s;
}
