// Access requests: a verified email the owner has not registered may ask for mentor or team access.
// The owner approves or rejects it. An approved mentor stays off the public page until the owner activates them.
// Runs on a demo core, where "Bearer demo:<email>" stands in for a verified Clerk session. No test calls Clerk.
import { test, expect } from '@playwright/test';
import { createCore } from '../functions/lib/core.mjs';
import { memoryStore } from './memory-store.mjs';
import { onlyDesktop, DEMO_ENV, cookieToken, student, studentAuth } from './helpers.mjs';

onlyDesktop(test);
const NEW = 'new.mentor@gmail.com', DAY = 86400000;
const MENTOR_ASK = { role: 'mentor', name: 'Kavya Iyer', phone: '9811144455', area: 'corporate', bio: 'Five years at a corporate law firm, working on mergers and contracts.', years: 5 };
const TEAM_ASK = { role: 'team', name: 'Arjun Mehta', phone: '9811144466' };

async function site() {
  const store = memoryStore(); const core = createCore({ store, env: DEMO_ENV });
  const clock = { t: Date.now() }, realNow = Date.now; Date.now = () => clock.t;
  const call = (m, p, b, cookie = '', bearer = studentAuth(m, p), ip = '1.1.1.1') => core.handle(m, p, b || {}, ip, { admin: cookie, mentor: cookie }, undefined, bearer);
  const as = email => 'Bearer demo:' + email;
  const ask = (email, body, ip) => call('POST', '/api/access-request', body, '', as(email), ip);
  const login = (kind, email) => call('POST', `/api/${kind}/clerk-login`, {}, '', as(email));
  await call('GET', '/api/mentors');   // seeds the demo data
  const owner = cookieToken(await call('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' }));
  const act = (email, action, extra) => call('POST', `/api/admin/access-requests/${encodeURIComponent(email)}/action`, { action, ...extra }, owner);
  const data = async (cookie = owner) => (await call('GET', '/api/admin/data', {}, cookie)).data;
  const mails = async to => (await store.all('mail')).filter(m => !to || m.to === to).map(m => m.kind);
  return { store, clock, call, as, ask, login, owner, act, data, mails, done: () => { Date.now = realNow; } };
}
let s;
test.beforeEach(async () => { s = await site(); });
test.afterEach(() => s && s.done());   // phone skips the tests before beforeEach runs

test('an unregistered verified email asks for mentor access; the owner sees every field; both get an email', async () => {
  const r = await s.ask(NEW, { ...MENTOR_ASK, email: 'someone.else@gmail.com' });
  expect(r).toEqual({ status: 200, data: { status: 'pending', message: 'Request sent. Waiting for admin approval.' } });
  expect(await s.store.get('accessreq', 'someone.else@gmail.com'), 'the email comes from Clerk, never the form').toBeNull();
  expect(await s.mails(NEW)).toEqual(['access_received']);
  const toOwner = (await s.store.all('mail')).find(m => m.kind === 'access_owner');
  expect(toOwner.to).toBe('admin@demo.in'); expect(toOwner.body).toContain('http://localhost/#/admin');
  const login = await s.login('mentor', NEW);
  expect(login.status).toBe(403); expect(login.data.request.status).toBe('pending'); expect(login.cookies).toBeUndefined();
  expect(await s.ask(NEW, MENTOR_ASK)).toEqual({ status: 409, data: { error: 'Your request is waiting for approval.' } });
  const [row] = (await s.data()).accessRequests;
  expect(row).toMatchObject({ email: NEW, role: 'mentor', name: 'Kavya Iyer', phone: '9811144455', phoneShown: '+91 98111 44455', area: 'corporate', areaName: 'Corporate Law', bio: MENTOR_ASK.bio, years: 5, status: 'pending' });
  expect(row.at).toBeTruthy();
});

test('only the owner sees requests and decides them', async () => {
  await s.ask(NEW, MENTOR_ASK);
  const staff = cookieToken(await s.login('team', 'rahul.verma@example.com'));
  expect(staff).toBeTruthy();
  expect((await s.data(staff)).accessRequests).toBeUndefined();
  expect((await s.call('POST', `/api/admin/access-requests/${NEW}/action`, { action: 'approve' }, staff)).status).toBe(403);
  expect((await s.call('POST', `/api/admin/access-requests/${NEW}/action`, { action: 'approve' }, '')).status).toBe(401);
});

test('an approved mentor logs in, but stays off the public page and unbookable until activated with fees and payout', async () => {
  await s.ask(NEW, MENTOR_ASK);
  const ok = await s.act(NEW, 'approve');
  expect(ok.status).toBe(200);
  const m = (await s.store.all('mentor')).find(x => x.email === NEW);
  expect(m).toMatchObject({ name: 'Kavya Iyer', phone: '9811144455', cat: 'corporate', about: MENTOR_ASK.bio, exp: '5 yrs experience', active: true, hidden: true, fees: { p10: 0, p20: 0 } });
  expect(await s.store.get('accessreq', NEW), 'the request becomes the mentor').toBeNull();
  const approved = (await s.store.all('mail')).find(x => x.kind === 'access_approved');
  expect(approved.to).toBe(NEW); expect(approved.body).toContain('http://localhost/#/mentor');
  expect((await s.data()).log.join('\n')).toMatch(/Admin · approved mentor access for n•••@gmail\.com/);

  const tok = cookieToken(await s.login('mentor', NEW));
  expect((await s.call('GET', '/api/mentor/me', {}, tok)).status).toBe(200);
  const pub = (await s.call('GET', '/api/mentors')).data;
  expect(pub.mentors.some(x => x.id === m.id)).toBe(false);
  expect(pub.paths.find(p => p.id === 'corporate').avail, 'a hidden mentor does not open a path').toBe(false);
  expect((await s.call('GET', '/api/slots', { mentor: m.id })).status).toBe(404);
  expect((await s.call('POST', '/api/bookings', student({ mentorId: m.id, slot: '2030-12-14@17' }))).data.error).toBe('Pick a mentor');

  const no = await s.call('POST', `/api/admin/mentors/${m.id}/action`, { action: 'activate' }, s.owner);
  expect(no).toEqual({ status: 400, data: { error: 'Add the fees and payout details first.' } });
  const saved = await s.call('POST', '/api/admin/mentors', { id: m.id, name: m.name, cat: 'corporate', phone: m.phone, email: NEW, fees: { p10: 299, p20: 499 }, payout: { method: 'upi', upi: 'kavya@okaxis' } }, s.owner);
  expect(saved.status).toBe(200);
  expect((await s.call('GET', '/api/mentors')).data.mentors.some(x => x.id === m.id), 'editing does not activate').toBe(false);
  expect((await s.call('POST', `/api/admin/mentors/${m.id}/action`, { action: 'activate' }, s.owner)).status).toBe(200);
  const after = (await s.call('GET', '/api/mentors')).data;
  expect(after.mentors.some(x => x.id === m.id)).toBe(true);
  expect(after.paths.find(p => p.id === 'corporate').avail).toBe(true);
});

test('an approved team member gets a staff row with no sections', async () => {
  await s.ask('arjun@gmail.com', { ...TEAM_ASK, area: 'nonsense', bio: '', years: 'x' });   // mentor fields are ignored for team
  expect((await s.act('arjun@gmail.com', 'approve')).status).toBe(200);
  const st = (await s.store.all('staff')).find(x => x.email === 'arjun@gmail.com');
  expect(st).toMatchObject({ name: 'Arjun Mehta', phone: '9811144466', perms: [], active: true });
  const tok = cookieToken(await s.login('team', 'arjun@gmail.com'));
  expect((await s.call('GET', '/api/admin/data', {}, tok)).data.error).toBe('You do not have access to the admin console.');
});

test('a rejected email waits 7 days before asking again', async () => {
  await s.ask(NEW, MENTOR_ASK);
  expect((await s.act(NEW, 'reject', { reason: 'Not now' })).status).toBe(200);
  expect(await s.mails(NEW)).toEqual(['access_received', 'access_rejected']);
  expect((await s.data()).log.join('\n')).toMatch(/Admin · rejected mentor access for n•••@gmail\.com/);
  const login = await s.login('mentor', NEW);
  expect(login.status).toBe(403); expect(login.data.request.status).toBe('rejected'); expect(login.data.request.retryAt).toBe(s.clock.t + 7 * DAY);
  s.clock.t += 6 * DAY;
  const again = await s.ask(NEW, MENTOR_ASK);
  expect(again.status).toBe(429); expect(again.data.error).toMatch(/^You can ask again on \d{1,2} \w{3} 20\d\d\.$/);
  s.clock.t += DAY;
  expect((await s.ask(NEW, MENTOR_ASK)).status).toBe(200);
  expect((await s.login('mentor', NEW)).data.request.status).toBe('pending');
});

test('every field is checked on the server', async () => {
  const bad = await s.ask(NEW, { role: 'judge', name: '12', phone: '123', area: 'other', bio: 'short', years: 61 });
  expect(bad.status).toBe(400);
  expect(Object.keys(bad.data.fields).sort()).toEqual(['role']);
  const m = await s.ask(NEW, { role: 'mentor', name: '12', phone: '123', area: 'other', bio: 'x'.repeat(601), years: 2.5 });
  expect(Object.keys(m.data.fields).sort()).toEqual(['area', 'bio', 'name', 'phone', 'years']);
  expect((await s.ask(NEW, { ...MENTOR_ASK, bio: 'aaaa aaaa aaaa aaaa aaaa' })).data.fields.bio, 'real words').toBeTruthy();
  expect((await s.ask(NEW, { ...MENTOR_ASK, name: 'K'.repeat(81) })).data.fields.name).toBeTruthy();
  expect(await s.store.count('accessreq')).toBe(0);
});

test('registered, signed-out, too many, and the pending cap', async () => {
  expect(await s.ask('meera.kulkarni@example.com', MENTOR_ASK)).toEqual({ status: 409, data: { error: 'You already have access. Log in.' } });
  expect((await s.call('POST', '/api/access-request', MENTOR_ASK, '', '')).status).toBe(401);
  for (let i = 0; i < 5; i++) expect((await s.ask(`p${i}@gmail.com`, MENTOR_ASK, '7.7.7.7')).status).toBe(200);
  expect(await s.ask('p5@gmail.com', MENTOR_ASK, '7.7.7.7')).toEqual({ status: 429, data: { error: 'Too many requests from your network today. Please try again tomorrow.' } });
  for (let i = 0; i < 95; i++) await s.store.put('accessreq', `q${i}@gmail.com`, { email: `q${i}@gmail.com`, role: 'team', name: 'Q', status: 'pending', at: 1 });
  expect(await s.ask('late@gmail.com', MENTOR_ASK, '8.8.8.8')).toEqual({ status: 503, data: { error: 'We are not taking new requests right now.' } });
});

test('approving an email the owner registered meanwhile is refused, and the request stays', async () => {
  await s.ask(NEW, TEAM_ASK);
  await s.call('POST', '/api/admin/team', { name: 'Kavya Iyer', phone: '9811144477', email: NEW, perms: [] }, s.owner);
  expect(await s.act(NEW, 'approve')).toEqual({ status: 409, data: { error: 'This email is already registered.' } });
  expect(await s.store.get('accessreq', NEW)).toBeTruthy();
  expect((await s.act('nobody@gmail.com', 'approve')).status).toBe(404);
});

test('the owner removes a mentor with no bookings, or a team member, and their session ends at once', async () => {
  await s.ask(NEW, MENTOR_ASK); await s.act(NEW, 'approve');
  const m = (await s.store.all('mentor')).find(x => x.email === NEW);
  const tok = cookieToken(await s.login('mentor', NEW));
  expect((await s.call('POST', '/api/admin/mentors/m1/action', { action: 'remove' }, s.owner))).toEqual({ status: 409, data: { error: 'This mentor has bookings. Pause them instead.' } });
  expect((await s.call('POST', `/api/admin/mentors/${m.id}/action`, { action: 'remove' }, s.owner)).status).toBe(200);
  expect(await s.store.get('mentor', m.id)).toBeNull();
  expect((await s.call('GET', '/api/mentor/me', {}, tok)).status).toBe(401);
  const t = cookieToken(await s.login('team', 'rahul.verma@example.com'));
  const sid = (await s.store.all('staff')).find(x => x.email === 'rahul.verma@example.com').id;
  expect((await s.call('POST', `/api/admin/team/${sid}/action`, { action: 'remove' }, s.owner)).status).toBe(200);
  expect((await s.call('GET', '/api/admin/data', {}, t)).status).toBe(401);
  expect((await s.data()).log.join('\n')).toMatch(/Admin · Kavya Iyer removed/);
});

// cso finding: the network limit and the form checks come before the Clerk Backend API call, so one session cannot drain Clerk's quota.
test('with real sign-in, a bad form or a request over the limit costs no Clerk user lookup', async () => {
  const { fakeClerk, CLERK_ENV } = await import('./fake-clerk.mjs');
  const k = await fakeClerk(); const core = createCore({ store: memoryStore(), env: { ...CLERK_ENV, SESSION_PEPPER: 'test-only' }, clerkFetch: k.fetch });
  k.addUser('user_n', [[NEW, true]]);
  const bearer = 'Bearer ' + await k.sign({ sub: 'user_n', sid: 'sess_n' });
  const ask = (b, ip = '2.2.2.2') => core.handle('POST', '/api/access-request', b, ip, {}, undefined, bearer);
  expect((await ask({ role: 'mentor' })).status).toBe(400);
  expect(k.calls.user, 'a form error asks Clerk nothing').toBe(0);
  for (let i = 0; i < 5; i++) await ask({ ...TEAM_ASK, phone: '98111444' + (10 + i) }, '3.3.3.3');
  const before = k.calls.user;
  expect((await ask(TEAM_ASK, '3.3.3.3')).status).toBe(429);
  expect(k.calls.user, 'over the limit asks Clerk nothing').toBe(before);
});
