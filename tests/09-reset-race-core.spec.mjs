// The same reset race, reproduced deterministically: the site's core logic runs against an in-memory
// database that adds a small delay to every operation (like D1 over the network), so requests interleave.
import { test } from '@playwright/test';
import { createCore } from '../public/core.mjs';
import { check, onlyDesktop } from './helpers.mjs';

onlyDesktop(test);

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Mirrors the D1 store in functions/api/[[path]].js, including the transactional replaceAll.
function slowStore(withReplaceAll) {
  let data = {};
  const lag = () => sleep(1 + Math.random() * 4);
  const cp = o => JSON.parse(JSON.stringify(o));
  const s = {
    async all(t) { await lag(); return Object.values(data[t] || {}).map(cp); },
    async prefix(t, p) { await lag(); return Object.entries(data[t] || {}).filter(([k]) => k.startsWith(p)).map(([, v]) => cp(v)); },
    async get(t, id) { await lag(); const v = (data[t] || {})[id]; return v ? cp(v) : null; },
    async put(t, id, o) { await lag(); (data[t] = data[t] || {})[id] = cp(o); },
    async putMany(rows) { for (let i = 0; i < rows.length; i += 30) { await lag(); rows.slice(i, i + 30).forEach(r => { (data[r[0]] = data[r[0]] || {})[r[1]] = cp(r[2]); }); } },
    async add(t, id, o) { await lag(); data[t] = data[t] || {}; if (data[t][id]) return false; data[t][id] = cp(o); return true; },
    async del(t, id) { await lag(); if (data[t]) delete data[t][id]; },
    async clear() { await lag(); data = {}; },
    count(t) { return Object.keys(data[t] || {}).length; },
  };
  // One atomic step, like a D1 batch (a single transaction).
  if (withReplaceAll) s.replaceAll = async rows => { await lag(); const next = {}; rows.forEach(r => { (next[r[0]] = next[r[0]] || {})[r[1]] = cp(r[2]); }); data = next; };
  return s;
}

test('reset is atomic: concurrent requests never cause a second seed', async () => {
  for (let round = 1; round <= 5; round++) {
    const store = slowStore(true);
    const core = createCore({ store, env: {} });
    await core.handle('GET', '/api/mentors', {}, '', '1.1.1.1');
    const declogBase = store.count('declog'), msgBase = store.count('msg');
    const at = (await core.handle('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' }, '', '1.1.1.1')).data.token;
    // Requests keep arriving throughout the reset, like pages polling every few seconds.
    const burst = [];
    for (let i = 0; i < 60; i++) burst.push(sleep(i * 3).then(() => core.handle('GET', '/api/mentors', {}, '', '1.1.1.' + (i % 5))));
    await Promise.all([core.handle('POST', '/api/admin/reset', {}, at, '1.1.1.1'), ...burst]);
    check(`round ${round}: decline history not duplicated (${store.count('declog')} vs ${declogBase})`, store.count('declog') === declogBase);
    check(`round ${round}: chat messages not duplicated (${store.count('msg')} vs ${msgBase})`, store.count('msg') === msgBase);
    check(`round ${round}: 12 mentors`, store.count('mentor') === 12);
  }
});
