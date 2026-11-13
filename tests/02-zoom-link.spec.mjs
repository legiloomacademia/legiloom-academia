// Zoom link rules on the mentor side.
import { test } from '@playwright/test';
import { api, check, resetData, mentorToken, onlyDesktop } from './helpers.mjs';

onlyDesktop(test);

test('Zoom link: only https zoom.us links, normalised, removable', async () => {
  await resetData();
  const tok = await mentorToken('9876543210');
  const me = (await api('GET', '/api/mentor/me', null, tok)).data;
  const bk = me.bookings.find(b => b.status === 'confirmed');
  check('mentor has a confirmed booking to test with', !!bk);
  const L = '/api/mentor/bookings/' + bk.id + '/link';
  check('plain http rejected', (await api('POST', L, { url: 'http://zoom.us/j/123' }, tok)).status === 400);
  check('other host rejected', (await api('POST', L, { url: 'https://evil.example.com/x' }, tok)).status === 400);
  check('lookalike host rejected', (await api('POST', L, { url: 'https://zoom.us.evil.com/j/1' }, tok)).status === 400);
  check('link with a username/password rejected', (await api('POST', L, { url: 'https://a:b@zoom.us/j/1' }, tok)).status === 400);
  check('Google Meet rejected (Zoom only)', (await api('POST', L, { url: 'https://meet.google.com/abc-defg-hij' }, tok)).status === 400);
  const noScheme = await api('POST', L, { url: 'zoom.us/j/123456789' }, tok);
  check('link without https:// is accepted and normalised', noScheme.status === 200 && noScheme.data.link === 'https://zoom.us/j/123456789', noScheme.data);
  check('Zoom subdomain link saved', (await api('POST', L, { url: 'https://us02web.zoom.us/j/123456789?pwd=abc' }, tok)).status === 200);
  const mv = (await api('GET', '/api/mentor/me', null, tok)).data.bookings.find(b => b.id === bk.id);
  check('mentor view shows the saved link', /us02web\.zoom\.us/.test(mv.link));
  check('mentor view has no student phone', !JSON.stringify(mv).includes('"phone"'));
  const room = await api('POST', '/api/mentor/bookings/' + bk.id + '/room', {}, tok);
  check('join returns the Zoom link', room.status === 200 && room.data.mode === 'link');
  const rem = await api('POST', L, { url: '' }, tok);
  check('link can be removed', rem.status === 200 && rem.data.link === '');
  check('without a link, join is blocked', (await api('POST', '/api/mentor/bookings/' + bk.id + '/room', {}, tok)).status === 400);
});
