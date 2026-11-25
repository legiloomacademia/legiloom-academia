// Safe defaults: without DEMO_MODE=true the core never writes sample data and never resets.
import { test, expect } from '@playwright/test';
import { createCore } from '../public/core.mjs';
import { onlyDesktop } from './helpers.mjs';
import { memoryStore } from './memory-store.mjs';

onlyDesktop(test);

test('no sample data without demo mode', async () => {
  const store = memoryStore(); const core = createCore({ store, env: {} });
  const r = await core.handle('GET', '/api/mentors', {}, '', '1.1.1.1');
  expect(r.status).toBe(200); expect(r.data.mentors).toEqual([]);
  expect(store.count('mentor') + store.count('booking') + store.count('meta')).toBe(0);
});
test('real data survives a newer sample-data version', async () => {
  const store = memoryStore();
  await store.put('meta', 'seed', { at: 1, v: 1 }); await store.put('booking', 'BK-1', { id: 'BK-1', createdAt: 1 });
  await createCore({ store, env: {} }).handle('GET', '/api/mentors', {}, '', '1.1.1.1');
  expect(store.count('booking')).toBe(1);
});
test('reset is refused without demo mode', async () => {
  const store = memoryStore(); await store.put('sess', 'tok', { role: 'owner', sub: 'x', tok: 'tok', exp: Date.now() + 1e6 });
  await store.put('booking', 'BK-1', { id: 'BK-1', createdAt: 1 });
  const r = await createCore({ store, env: {} }).handle('POST', '/api/admin/reset', {}, 'tok', '1.1.1.1');
  expect(r.status).toBe(403); expect(store.count('booking')).toBe(1);
});
