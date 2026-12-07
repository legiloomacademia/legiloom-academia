// The same reset race, reproduced deterministically: the site's core logic runs against an in-memory
// database that adds a small delay to every operation (like D1 over the network), so requests interleave.
import { test } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { check, onlyDesktop, cookieToken } from './helpers.mjs';
import { memoryStore } from './memory-store.mjs';

onlyDesktop(test);

const sleep = ms => new Promise(r => setTimeout(r, ms));

test('reset is atomic: concurrent requests never cause a second seed', async () => {
  for (let round = 1; round <= 5; round++) {
    const store = memoryStore({ lag: true });
    const core = createCore({ store, env: { DEMO_MODE: 'true' } });
    await core.handle('GET', '/api/mentors', {}, '1.1.1.1');
    const declogBase = store.count('declog'), msgBase = store.count('msg');
    const at = cookieToken(await core.handle('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' }, '1.1.1.1'));
    // Requests keep arriving throughout the reset, like pages polling every few seconds.
    const burst = [];
    for (let i = 0; i < 60; i++) burst.push(sleep(i * 3).then(() => core.handle('GET', '/api/mentors', {}, '1.1.1.' + (i % 5))));
    await Promise.all([core.handle('POST', '/api/admin/reset', {}, '1.1.1.1', { admin: at }), ...burst]);
    check(`round ${round}: decline history not duplicated (${store.count('declog')} vs ${declogBase})`, store.count('declog') === declogBase);
    check(`round ${round}: chat messages not duplicated (${store.count('msg')} vs ${msgBase})`, store.count('msg') === msgBase);
    check(`round ${round}: 12 mentors`, store.count('mentor') === 12);
  }
});
