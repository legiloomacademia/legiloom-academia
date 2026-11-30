// Reset while the site is busy: other requests arriving mid-reset must not seed the data a second time.
// (Found on the live site: an open admin page refreshing during a reset doubled the sample decline history.)
import { test } from '@playwright/test';
import { api, check, adminToken, mentorToken, onlyDesktop } from './helpers.mjs';

onlyDesktop(test);

test('reset under concurrent traffic gives exactly one copy of the sample data', async () => {
  for (let round = 1; round <= 3; round++) {
    const at = await adminToken();
    // Fire the reset together with a burst of ordinary requests, like open pages polling.
    const burst = [];
    for (let i = 0; i < 12; i++) burst.push(api('GET', '/api/mentors'), api('GET', '/api/reviews'));
    await Promise.all([api('POST', '/api/admin/reset', {}, at), ...burst]);
    await new Promise(r => setTimeout(r, 300));

    const vk = await mentorToken('9876543213');
    const me = (await api('GET', '/api/mentor/me', null, vk)).data;
    check(`round ${round}: Vikram has exactly the 2 sample declines`, me.declines && me.declines.count === 2, me.declines);

    const own = await adminToken();
    const d = (await api('GET', '/api/admin/data', null, own)).data;
    check(`round ${round}: 12 mentors, no duplicates`, (d.mentorsFull || []).length === 12, (d.mentorsFull || []).length);
    const msgs = (d.bookings || []).flatMap(b => (b.messages || []).map(m => b.id + '|' + m.from + '|' + m.text));
    check(`round ${round}: no duplicated chat messages`, msgs.length === new Set(msgs).size, msgs.length + ' vs ' + new Set(msgs).size);
    const alerts = (d.alerts || []).filter(a => a.mentorId === 'm4');
    check(`round ${round}: Vikram alert shows 2 declines`, alerts.length === 1 && alerts[0].count === 2, alerts);
  }
});
