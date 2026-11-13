// Backend rules, checked through the HTTP API (no browser).
import { test } from '@playwright/test';
import { maskContact } from '../public/core.mjs';
import { api as h, check as T, resetData, adminToken, mentorToken, challenge as chal, firstOpenSlot, onlyDesktop } from './helpers.mjs';

onlyDesktop(test);

const pdf = Buffer.from('%PDF-1.4\n% test paper content ' + 'x'.repeat(500)).toString('base64');

test('backend rules: paths, research desk, team access, mentors, declines, chat, Zoom, payouts, settings', async () => {
  let r, d, me;
  await resetData();
  const own = await adminToken();

  let rsId, rsFail;
  await test.step('paths and AI guide fallback', async () => {
    r = await h('GET', '/api/mentors');
    T('paths: research first, LLM abroad removed, new paths present', r.data.paths[0].id === 'research' && !r.data.paths.some(p => p.id === 'abroad') && ['clat', 'moot', 'adr', 'internship', 'other'].every(id => r.data.paths.some(p => p.id === id)), r.data.paths.map(p => p.id));
    T('12 mentors listed', r.data.mentors.length === 12, r.data.mentors.length);
    T('fees exposed', r.data.fees.check === 149 && r.data.fees.remove === 499, r.data.fees);
    r = await h('POST', '/api/guide', { q: 'I want to publish my research paper in a UGC CARE journal' });
    T('guide: research answer is descriptive', r.data.category === 'research' && r.data.steps.length >= 4 && r.data.summary.length > 150, r.data);
    r = await h('POST', '/api/guide', { q: 'How do I prepare for CLAT in 4 months?' });
    T('guide: CLAT', r.data.category === 'clat', r.data.category);
    r = await h('POST', '/api/guide', { q: 'I want to do an LLM in the UK after graduation' });
    T('guide: abroad goes to "something else"', r.data.category === 'other' && r.data.other, r.data);
  });

  await test.step('research submissions and payment', async () => {
    r = await h('POST', '/api/research', Object.assign({ name: 'QA Student', phone: '9811100001', title: 'Test paper on arbitration', ptype: 'Journal article', service: 'check', agree: true, file: { name: 'paper.pdf', data: pdf } }, await chal()));
    T('research submit ok', r.status === 200 && r.data.submission.id.startsWith('RS-') && r.data.submission.hoursLeft === 48, r);
    rsId = r.data.submission.id;
    r = await h('POST', '/api/research', Object.assign({ name: 'QA', phone: '9811100001', title: 'Another paper', service: 'check', agree: true, file: { name: 'paper.exe', data: pdf } }, await chal()));
    T('research rejects .exe', r.status === 400, r.data);
    r = await h('POST', '/api/research', { name: 'QA', phone: '9811100001', title: 'Another paper', service: 'check', agree: true, file: { name: 'paper.pdf', data: pdf }, chalId: 'x', chalAns: '1' });
    T('research rejects bad verification', r.status === 400 && /verification/.test(r.data.error), r.data);
    r = await h('POST', '/api/research', Object.assign({ name: 'QA', phone: '9811100001', title: 'Another paper', service: 'check', agree: false, file: { name: 'paper.pdf', data: pdf } }, await chal()));
    T('research needs consent', r.status === 400, r.data);
    r = await h('POST', '/api/research', Object.assign({ name: 'QA', phone: '9811100001', title: 'Spam', service: 'check', agree: true, website: 'http://spam', file: { name: 'paper.pdf', data: pdf } }, await chal()));
    T('honeypot blocks bots', r.status === 400, r.data);
    r = await h('POST', '/api/research', Object.assign({ name: 'QA', phone: '9811100001', title: 'Big paper', service: 'check', agree: true, file: { name: 'big.pdf', data: 'A'.repeat(6 * 1024 * 1024) } }, await chal()));
    T('research rejects files over 4 MB', r.status === 400 && /too large/.test(r.data.error), r.data);
    r = await h('POST', '/api/research', Object.assign({ name: 'QA Fail', phone: '9811100002', title: 'Paper with failed payment', service: 'remove', agree: true, simulateFail: true, file: { name: 'p.docx', data: pdf } }, await chal()));
    T('failed payment leaves submission unpaid', r.data.submission.pay === 'failed' && r.data.submission.status === 'unpaid' && r.data.submission.fee === 499, r.data);
    rsFail = r.data.submission.id;
    r = await h('POST', '/api/research/retry', { id: rsFail, phone: '9811100002' });
    T('payment retry moves it to the queue', r.data.submission.pay === 'paid' && r.data.submission.status === 'received', r.data);
  });

  await test.step('owner view and research desk', async () => {
    d = (await h('GET', '/api/admin/data', null, own)).data;
    T('owner sees every section', ['bookings', 'research', 'feedback', 'payouts', 'alerts', 'demand', 'other', 'mentorsFull', 'staff'].every(k => d[k]), Object.keys(d));
    T('sample data includes an overdue paper', d.research.some(x => x.hoursLeft < 0 && x.status !== 'done'));
    T('alerts show Vikram at warning 2', d.alerts.some(x => x.mentorId === 'm4' && x.count === 2), d.alerts);
    T('last week has paid payout rows', d.payouts[1].rows.some(x => x.paid));
    const rs = d.research.find(x => x.id === rsId);
    r = await h('GET', '/api/admin/files/' + rs.file.id, null, own);
    T('admin downloads the paper', r.status === 200 && r.data.file.data === pdf, r.status);
    r = await h('POST', '/api/admin/research/' + rsId + '/action', { action: 'assign', to: 'staff:s2' }, own);
    T('assign reviewer', r.status === 200 && /Sneha/.test(r.data.msg), r.data);
    r = await h('POST', '/api/admin/research/' + rsId + '/action', { action: 'result', plag: 12, ai: 150, summary: 'ok' }, own);
    T('result validation rejects AI % over 100', r.status === 400, r.data);
    r = await h('POST', '/api/admin/research/' + rsId + '/action', { action: 'result', plag: 12, ai: 5, summary: 'Low similarity, cite section 2 sources properly.', report: { name: 'report.pdf', data: pdf } }, own);
    T('result uploaded', r.status === 200, r.data);
    r = await h('POST', '/api/research/lookup', { id: rsId, phone: '9811100001' });
    T('student sees result', r.data.submission.status === 'done' && r.data.submission.result.plag === 12 && r.data.submission.result.hasReport, r.data);
    r = await h('POST', '/api/research/report', { id: rsId, phone: '9811100001' });
    T('student downloads report', r.status === 200 && r.data.file.data === pdf, r.status);
    r = await h('POST', '/api/research/lookup', { id: rsId, phone: '9999999999' });
    T('lookup with wrong phone denied', r.status === 404, r.status);
  });

  await test.step('team members and permissions', async () => {
    r = await h('POST', '/api/admin/team', { name: 'QA Team', phone: '9000000199', title: 'Publications', perms: ['research'] }, own);
    T('owner adds team member', r.status === 200, r.data);
    const sid = r.data.id;
    r = await h('POST', '/api/team/otp', { phone: '9000000199' });
    const tt = (await h('POST', '/api/team/login', { phone: '9000000199', code: r.data.demoCode })).data.token;
    d = (await h('GET', '/api/admin/data', null, tt)).data;
    T('team member sees only research', d.research && !d.bookings && !d.payouts && !d.mentorsFull && !d.staff && d.me.perms.join() === 'research', Object.keys(d));
    T('team member sees only research fees, not payout rate or decline rules', d.settings.checkFee > 0 && d.settings.removeFee > 0 && !('basePrice' in d.settings) && !('sessionFee' in d.settings) && !('declineLimit' in d.settings), d.settings);
    T('team member activity log shows only their own actions', (d.log || []).length > 0 && d.log.every(l => l.includes(' · QA Team · ')), d.log);
    T('owner still sees the whole activity log', ((await h('GET', '/api/admin/data', null, own)).data.log || []).some(l => / · admin · /.test(l)));
    r = await h('POST', '/api/admin/bookings/BK-1001/action', { action: 'refund' }, tt);
    T('team member blocked from bookings', r.status === 403, r.data);
    r = await h('POST', '/api/admin/mentors', { name: 'Hacker Mentor', cat: 'judiciary', phone: '9811122233' }, tt);
    T('team member cannot register mentors', r.status === 403, r.data);
    await h('POST', '/api/admin/team/' + sid + '/action', { action: 'perms', perms: ['research', 'bookings'] }, own);
    d = (await h('GET', '/api/admin/data', null, tt)).data;
    T('granted bookings section appears', !!d.bookings, Object.keys(d));
    await h('POST', '/api/admin/team/' + sid + '/action', { action: 'revoke' }, own);
    r = await h('GET', '/api/admin/data', null, tt);
    T('revoked team member logged out', r.status === 401, r.status);
    r = await h('POST', '/api/team/otp', { phone: '9000000199' });
    T('revoked member cannot get a code', r.status === 403, r.data);
  });

  await test.step('mentor registry', async () => {
    r = await h('POST', '/api/admin/mentors', { name: 'Adv. Test Mentor', role: 'Corporate lawyer', cat: 'corporate', phone: '9811122233', email: 'test@example.com', payout: { method: 'bank', acc: '1234', ifsc: 'X' } }, own);
    T('bad bank details rejected', r.status === 400, r.data);
    r = await h('POST', '/api/admin/mentors', { name: 'Adv. Test Mentor', role: 'Corporate lawyer', cat: 'corporate', phone: '9876543210' }, own);
    T('duplicate phone rejected', r.status === 409, r.data);
    r = await h('POST', '/api/admin/mentors', { name: 'Adv. Test Mentor', role: 'Corporate lawyer', cat: 'corporate', phone: '9811122233', email: 'test@example.com', payout: { method: 'upi', upi: 'testmentor@okaxis' } }, own);
    T('owner registers mentor', r.status === 200, r.data);
    const newM = r.data.id;
    r = await h('GET', '/api/mentors');
    T('new mentor listed and corporate path opens', r.data.mentors.some(m => m.id === newM) && r.data.paths.find(p => p.id === 'corporate').avail);
    const nm = await mentorToken('9811122233');
    T('new mentor can log in', !!nm);
    await h('POST', '/api/admin/mentors/' + newM + '/action', { action: 'pause', reason: 'Testing' }, own);
    r = await h('GET', '/api/mentor/me', null, nm);
    T('paused mentor is logged out', r.status === 401, r.status);
    r = await h('GET', '/api/mentors');
    T('paused mentor hidden from site', !r.data.mentors.some(m => m.id === newM));
    r = await h('POST', '/api/mentor/otp', { phone: '9811122233' });
    T('paused mentor cannot log in', r.status === 403, r.data);
    r = await h('POST', '/api/admin/mentors/' + newM + '/action', { action: 'restore' }, own);
    T('restore mentor', r.status === 200, r.data);
    await h('POST', '/api/admin/mentors/m7/action', { action: 'perms', perms: ['research'] }, own);
    const m7 = await mentorToken('9876543216');
    d = (await h('GET', '/api/admin/data', null, m7)).data;
    T('mentor with granted access sees research desk only', d.research && !d.bookings && d.me.kind === 'mentor', Object.keys(d));
    r = await h('GET', '/api/admin/data', null, await mentorToken('9876543210'));
    T('mentor without access blocked from admin', r.status === 403, r.status);
  });

  await test.step('declines, warnings and auto-pause', async () => {
    const vk = await mentorToken('9876543213');
    me = (await h('GET', '/api/mentor/me', null, vk)).data;
    T('Vikram sees warning level 2', me.declines.count === 2 && me.declines.level === 'warning', me.declines);
    const slotsV = (await h('GET', '/api/slots', { mentor: 'm4' })).data.days.flatMap(x => x.slots).filter(s => s.state === 'open').map(s => s.key);
    for (let k = 0; k < 2; k++) await h('POST', '/api/bookings', { mentorId: 'm4', slot: slotsV[k], agree: true, name: 'Decline Test ' + k, phone: '981150000' + k });
    me = (await h('GET', '/api/mentor/me', null, vk)).data;
    const aw = me.bookings.filter(b => b.status === 'await');
    let dr = (await h('POST', '/api/mentor/bookings/' + aw[0].id + '/action', { action: 'decline', alts: me.altChoices.slice(0, 2).map(a => a.key) }, vk)).data;
    T('3rd decline gives final warning', dr.declines.level === 'final' && !dr.declines.paused, dr);
    me = (await h('GET', '/api/mentor/me', null, vk)).data;
    const aw2 = me.bookings.filter(b => b.status === 'await');
    dr = (await h('POST', '/api/mentor/bookings/' + aw2[0].id + '/action', { action: 'decline', alts: me.altChoices.slice(0, 2).map(a => a.key) }, vk)).data;
    T('4th decline pauses access', dr.declines.paused === true, dr);
    r = await h('GET', '/api/mentor/me', null, vk);
    T('paused after the limit', r.status === 401, r.status);
    d = (await h('GET', '/api/admin/data', null, own)).data;
    T('admin alert shows paused and over the limit', d.alerts.some(x => x.mentorId === 'm4' && !x.active && x.level === 'over'));
    await h('POST', '/api/admin/mentors/m4/action', { action: 'restore' }, own);
    d = (await h('GET', '/api/admin/data', null, own)).data;
    T('restore resets warnings', !d.alerts.some(x => x.mentorId === 'm4' && x.count > 0));
  });

  let bk, mk;
  await test.step('chat masking, privacy and Zoom link', async () => {
    bk = (await h('POST', '/api/bookings', { mentorId: 'm1', slot: await firstOpenSlot('m1'), agree: true, name: 'Chat Test', phone: '9811160000' })).data.booking;
    r = await h('POST', '/api/bookings/' + bk.id + '/msg', { phone: '9811160000', text: 'call me on 98111 60000 or mail chat@test.com' });
    T('chat masks numbers and emails', r.status === 200 && r.data.masked && !/98111|chat@/.test(JSON.stringify(r.data.booking.messages)));
    r = await h('POST', '/api/bookings/' + bk.id + '/room', { phone: '9811160000' });
    T('Zoom link blocked before mentor confirms', r.status === 400, r.data);
    mk = await mentorToken('9876543210');
    me = (await h('GET', '/api/mentor/me', null, mk)).data;
    const mb = me.bookings.find(b => b.id === bk.id);
    T('mentor never sees student phone or email', mb && !('phone' in mb) && !('email' in mb) && !JSON.stringify(mb).includes('9811160000'), mb);
    await h('POST', '/api/mentor/bookings/' + bk.id + '/action', { action: 'accept' }, mk);
    r = await h('POST', '/api/mentor/bookings/' + bk.id + '/msg', { text: 'Sure, see you then' }, mk);
    T('mentor can chat', r.status === 200, r.data);
    r = await h('POST', '/api/bookings/' + bk.id + '/room', { phone: '9811160000' });
    T('student told the Zoom link is not added yet', r.status === 400 && /Zoom link/.test(r.data.error), r.data);
    r = await h('POST', '/api/mentor/bookings/' + bk.id + '/room', {}, mk);
    T('mentor join needs a link first', r.status === 400, r.data);
    r = await h('POST', '/api/mentor/bookings/' + bk.id + '/link', { url: 'https://meet.google.com/abc-defg-hij' }, mk);
    T('non-Zoom link rejected', r.status === 400, r.data);
    r = await h('POST', '/api/mentor/bookings/' + bk.id + '/link', { url: 'https://zoom.us.evil.com/j/1' }, mk);
    T('lookalike Zoom host rejected', r.status === 400, r.data);
    r = await h('POST', '/api/mentor/bookings/' + bk.id + '/link', { url: 'https://us05web.zoom.us/j/12345678901?pwd=abc' }, mk);
    T('Zoom link saved', r.status === 200 && /zoom\.us/.test(r.data.link), r.data);
    r = await h('POST', '/api/bookings/' + bk.id + '/room', { phone: '9811160000' });
    T('student gets the Zoom link', r.status === 200 && r.data.mode === 'link' && /zoom\.us/.test(r.data.url), r.data);
    r = await h('POST', '/api/bookings/' + bk.id + '/room', { phone: '9811169999' });
    T('wrong phone cannot get the Zoom link', r.status !== 200, r.data);
    r = await h('GET', '/api/health');
    T('health reports Zoom calls, no Daily flag', r.data.ok && r.data.calls === 'zoom' && !('video' in r.data), r.data);
    r = await h('POST', '/api/bookings/lookup', { id: bk.id, phone: '9811160000' });
    T('student never sees mentor contact details', !/987654/.test(JSON.stringify(r.data)) && !/@example/.test(JSON.stringify(r.data)));
  });

  await test.step('feedback, verification and payouts', async () => {
    r = await h('POST', '/api/bookings/' + bk.id + '/feedback', { phone: '9811160000', rating: 5 });
    T('feedback blocked before the session is done', r.status === 400, r.data);
    await h('POST', '/api/mentor/bookings/' + bk.id + '/action', { action: 'done' }, mk);
    r = await h('POST', '/api/bookings/' + bk.id + '/room', { phone: '9811160000' });
    T('Zoom link closed for the student once the session is held', r.status === 400 && /over/.test(r.data.error), r.data);
    r = await h('POST', '/api/mentor/bookings/' + bk.id + '/room', {}, mk);
    T('Zoom link closed for the mentor once the session is held', r.status === 400, r.data);
    r = await h('POST', '/api/bookings/' + bk.id + '/feedback', { phone: '9811160000', rating: 5, text: 'Great', held: 'yes' });
    T('feedback after the session', r.status === 200 && r.data.booking.feedback.rating === 5, r.data);
    r = await h('POST', '/api/admin/bookings/' + bk.id + '/action', { action: 'held', mentorOk: true, studentOk: false }, own);
    T('partial verification does not count', /not confirmed/.test(r.data.msg), r.data);
    r = await h('POST', '/api/admin/bookings/' + bk.id + '/action', { action: 'held', mentorOk: true, studentOk: true }, own);
    T('full verification counts for payout', /counts for payout/.test(r.data.msg), r.data);
    d = (await h('GET', '/api/admin/data', null, own)).data;
    const lastW = d.payouts[1]; const unpaid = lastW.rows.find(x => !x.paid && x.verified > 0);
    r = await h('POST', '/api/admin/payouts', { mentorId: unpaid.mentorId, week: lastW.week, ref: 'UTR12345678' }, own);
    T('mark payout paid (base price x verified sessions)', r.status === 200 && new RegExp('₹' + unpaid.verified * 300).test(r.data.msg), r.data);
    r = await h('POST', '/api/admin/payouts', { mentorId: unpaid.mentorId, week: lastW.week, ref: 'UTR12345678' }, own);
    T('no double payout', r.status === 400, r.data);
    r = await h('POST', '/api/admin/payouts', { mentorId: 'm1', week: d.payouts[0].week, ref: 'UTR1' }, own);
    T('current week cannot be paid yet', r.status === 400, r.data);
  });

  await test.step('settings, "something else" form, free research booking', async () => {
    r = await h('PUT', '/api/admin/settings', { basePrice: 400, sessionFee: 30, checkFee: 199, removeFee: 599, declineLimit: 3, autoPause: true }, own);
    T('settings saved', r.status === 200, r.data);
    r = await h('GET', '/api/mentors');
    T('new fees are public', r.data.fees.check === 199, r.data.fees);
    r = await h('PUT', '/api/admin/settings', { basePrice: -5, sessionFee: 30, checkFee: 199, removeFee: 599, declineLimit: 3 }, own);
    T('bad settings rejected', r.status === 400, r.data);
    r = await h('POST', '/api/interest', Object.assign({ path: 'other', name: 'QA Other', phone: '9811170000', note: 'I need help preparing for the Chevening scholarship', price: '₹500' }, await chal()));
    T('"something else" request saved', r.data.saved, r.data);
    r = await h('POST', '/api/interest', { path: 'other', name: 'QA Other', phone: '9811170001', note: 'I need help preparing for something', price: '₹500', chalId: 'nope', chalAns: '3' });
    T('"something else" needs the spam check', r.status === 400, r.data);
    const m7 = await mentorToken('9876543216');
    r = await h('POST', '/api/bookings', { mentorId: 'm7', slot: await firstOpenSlot('m7'), agree: true, name: 'Paper Student', phone: '9811180000', simulateFail: true, paper: { name: 'draft.pdf', data: pdf } });
    T('research guidance is free and keeps the paper', r.data.booking.pay === 'free' && r.data.booking.status === 'await' && r.data.booking.paper.name === 'draft.pdf', r.data);
    const rb = r.data.booking.id;
    me = (await h('GET', '/api/mentor/me', null, m7)).data;
    const rbk = me.bookings.find(b => b.id === rb);
    r = await h('GET', '/api/mentor/files/' + rbk.paper.id, null, m7);
    T('research mentor downloads the paper', r.status === 200 && r.data.file.data === pdf, r.status);
    r = await h('GET', '/api/mentor/files/' + rbk.paper.id, null, mk);
    T('another mentor cannot download it', r.status === 404, r.status);
    await h('POST', '/api/mentor/bookings/' + rb + '/review', { text: 'Good structure. Narrow the research question in section 1.' }, m7);
    r = await h('POST', '/api/bookings/lookup', { id: rb, phone: '9811180000' });
    T('student sees the mentor review', /Narrow the research/.test(r.data.booking.review), r.data.booking.review);
    T('masking keeps short numbers like section 21 and 2023', maskContact('see section 21 and 2023 act') === 'see section 21 and 2023 act');
  });
});
