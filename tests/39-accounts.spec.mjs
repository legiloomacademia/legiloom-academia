// Accounts: students must be signed in to book or send a paper; their records belong to their account.
// Signs in with the demo identity (Bearer demo:<email>), which only demo mode accepts. No test calls Clerk.
import { test, expect } from '@playwright/test';
import { onlyDesktop, api, resetData, firstOpenSlot, student, paperBody, challenge, STUDENT } from './helpers.mjs';

onlyDesktop(test);
const PRIYA = 'priya.test@gmail.com', ROHAN = 'rohan.test@gmail.com';
const pdf = { name: 'paper.pdf', data: Buffer.from('%PDF-1.4\n% test paper content ' + 'x'.repeat(500)).toString('base64') };

test('signed out, every student write answers 401', async () => {
  await resetData();
  const slot = await firstOpenSlot('m1');
  for (const [path, body] of [['/api/bookings', student({ mentorId: 'm1', slot })], ['/api/research', paperBody({ file: pdf })], ['/api/research/retry', { id: 'RS-1001', token: 'x' }], ['/api/bookings/BK-1043/retry', { token: 'x' }]]) {
    const r = await api('POST', path, body, '', false);
    expect(r.status, path).toBe(401); expect(r.data.error, path).toBe('Please log in to continue.');
    const g = await api('POST', path, body, '', 'not-an-email');
    expect(g.status, path + ' with a broken token').toBe(401);
  }
});

test('a booking belongs to the signed-in account and uses its verified email', async () => {
  let owner = await resetData();
  const slot = await firstOpenSlot('m1');
  const r = await api('POST', '/api/bookings', student({ mentorId: 'm1', slot, email: 'typed.other@gmail.com', phone: '9811122233' }), '', PRIYA);
  expect(r.status).toBe(200);
  const id = r.data.booking.id;
  expect(r.data.booking.email).toBe('p•••@gmail.com');
  const me = await api('GET', '/api/me', null, '', PRIYA);
  expect(me.data.account).toMatchObject({ email: PRIYA, phone: '9811122233', blocked: false });
  expect(me.data.bookings.map(b => b.id)).toEqual([id]);
  expect((await api('GET', '/api/me', null, '', ROHAN)).data.bookings).toEqual([]);
  const data = (await api('GET', '/api/admin/data', null, owner)).data;
  expect(data.bookings.find(b => b.id === id).email).toBe(PRIYA);
  // the owner opens it without the token; another student cannot
  expect((await api('POST', '/api/bookings/lookup', { id }, '', PRIYA)).status).toBe(200);
  expect((await api('POST', '/api/bookings/lookup', { id }, '', ROHAN)).status).toBe(404);
  expect((await api('POST', '/api/bookings/lookup', { id, token: r.data.accessToken }, '', ROHAN)).status, 'the link still works for anyone who has it').toBe(200);
  expect((await api('POST', `/api/bookings/${id}/msgs`, {}, '', PRIYA)).status).toBe(200);
});

test('payment retries need the account that made the record', async () => {
  await resetData();
  const slot = await firstOpenSlot('m2');
  const b = await api('POST', '/api/bookings', student({ mentorId: 'm2', slot, simulateFail: true }), '', PRIYA);
  expect(b.data.booking.pay).toBe('failed');
  const other = await api('POST', `/api/bookings/${b.data.booking.id}/retry`, { token: b.data.accessToken }, '', ROHAN);
  expect(other.status).toBe(404); expect(other.data.error).toBe('That link did not work. It may be wrong or replaced by a newer one.');
  const p = await api('POST', '/api/research', paperBody({ file: pdf, simulateFail: true, ...(await challenge()) }), '', PRIYA);
  expect(p.data.submission.pay).toBe('failed');
  const pr = await api('POST', '/api/research/retry', { id: p.data.submission.id, token: p.data.accessToken }, '', ROHAN);
  expect(pr.status).toBe(404);
  const mine = await api('POST', '/api/research/retry', { id: p.data.submission.id, token: p.data.accessToken }, '', PRIYA);
  expect(mine.status).toBe(200); expect(mine.data.submission.pay).toBe('paid');
  expect((await api('GET', '/api/me', null, '', PRIYA)).data.papers.map(x => x.id)).toEqual([p.data.submission.id]);
});

test('the default test student is a signed-in account too', async () => {
  await resetData();
  const r = await api('POST', '/api/bookings', student({ mentorId: 'm1', slot: await firstOpenSlot('m1') }));
  expect(r.status).toBe(200);
  expect((await api('GET', '/api/me', null, '', STUDENT)).data.bookings.length).toBe(1);
});
