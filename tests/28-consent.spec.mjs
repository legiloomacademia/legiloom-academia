// Task 26A: terms, under-18 guardian and call-recording consent at booking and on a research submission.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createCore } from '../functions/lib/core.mjs';
import { TERMS_VERSION, PRIVACY_VERSION } from '../public/config.mjs';
import { DAY, dateKey, istParts, slotMs } from '../public/time.mjs';
import { memoryStore } from './memory-store.mjs';
import { cookieToken, student, paperBody, api, check, resetData, firstOpenSlot, mentorLoginUI, watchErrors } from './helpers.mjs';

const pdf = Buffer.from('%PDF-1.4\n% test paper content ' + 'x'.repeat(500)).toString('base64');
const ADULT_MSG = 'Tell us whether you are 18 or older.';
const SAME_MSG = "Use your parent's or guardian's own email.";
const GUARDIAN = { name: 'Sunita Verma', email: 'sunita.verma@gmail.com', agree: true };

// A demo core on a memory store, with helpers that make valid bookings and research submissions.
async function mk() {
  const store = memoryStore(); const core = createCore({ store, env: { DEMO_MODE: 'true', OTP_IP_LIMIT: '1000' } });
  const call = (m, p, b, t = '', ip = '1.1.1.1') => core.handle(m, p, b || {}, ip, { admin: t, mentor: t });
  await call('GET', '/api/mentors');   // seeds
  const login = async (kind, email) => { const o = await call('POST', `/api/${kind}/otp`, { email }); return cookieToken(await call('POST', `/api/${kind}/login`, { email, code: o.data.demoCode })); };
  const owner = () => call('POST', '/api/admin/login', { email: 'admin@demo.in', password: 'Demo@2026' }).then(cookieToken);
  let n = 100;
  const staff = async perms => { const id = 's' + n++, email = id + '@example.com'; await store.put('staff', id, { id, name: 'Staff ' + id, title: 'Test', phone: '', email, perms, active: true }); return login('team', email); };
  const mentor = async mid => login('mentor', (await store.get('mentor', mid)).email);
  let k = 0;
  // each booking takes the next open slot of mentor m1 and a fresh phone
  const book = async x => {
    const open = (await call('GET', '/api/slots', { mentor: 'm1' })).data.days.flatMap(d => d.slots).filter(s => s.state === 'open');
    return call('POST', '/api/bookings', student({ mentorId: 'm1', slot: open[0].key, phone: '98111' + String(10000 + k++), ...x }));
  };
  const paper = async x => {
    const ch = (await call('GET', '/api/challenge')).data; const [a, b] = ch.q.match(/\d+/g).map(Number);
    return call('POST', '/api/research', paperBody({ file: { name: 'paper.pdf', data: pdf }, chalId: ch.id, chalAns: String(a + b), phone: '98222' + String(10000 + k++), ...x }));
  };
  return { store, call, owner, staff, mentor, book, paper };
}

// The seeded sample data already holds bookings, so "nothing stored" compares counts before and after.
const counts = store => [store.count('booking'), store.count('research')];

test.describe('core', () => {
  test.skip(({ isMobile }) => isMobile, 'core-level: runs once, in the desktop project');

  test('no adult answer → 400 with the message, and nothing is stored', async () => {
    const { store, book, paper } = await mk();
    const n0 = counts(store);
    for (const [name, r] of [['booking', await book({ adult: undefined })], ['research', await paper({ adult: undefined })]]) {
      expect(r.status, name).toBe(400);
      expect(r.data.fields.adult, name).toBe(ADULT_MSG);
    }
    expect((await book({ adult: 'yes' })).data.fields.adult, 'a string is not an answer').toBe(ADULT_MSG);
    expect(counts(store), 'nothing was stored').toEqual(n0);
  });

  test('under 18 with no guardian → 400 naming the name, email and agreement', async () => {
    const { store, book, paper } = await mk();
    const n0 = counts(store);
    for (const r of [await book({ adult: false }), await paper({ adult: false })]) {
      expect(r.status).toBe(400);
      for (const f of ['guardianName', 'guardianEmail', 'guardianAgree']) expect(r.data.fields, f).toHaveProperty(f);
      expect(r.data.fields).not.toHaveProperty('adult');
    }
    for (const g of [{ ...GUARDIAN, agree: false }, { ...GUARDIAN, agree: undefined }]) expect((await book({ adult: false, guardian: g })).data.fields, 'guardian has not agreed').toHaveProperty('guardianAgree');
    expect((await book({ adult: false, guardian: { ...GUARDIAN, email: 'not-an-email' } })).data.fields, 'a bad guardian email').toHaveProperty('guardianEmail');
    expect((await book({ adult: false, guardian: { ...GUARDIAN, name: '12' } })).data.fields, 'a bad guardian name').toHaveProperty('guardianName');
    expect(counts(store), 'nothing was stored').toEqual(n0);
  });

  test("a guardian email equal to the student's → 400", async () => {
    const { store, book, paper } = await mk();
    const n0 = counts(store);
    for (const [make, mail] of [[book, 'test.student@gmail.com'], [paper, 'qa.student@gmail.com']]) {
      for (const g of [mail, mail.toUpperCase(), ' ' + mail + ' ']) {
        const r = await make({ adult: false, guardian: { ...GUARDIAN, email: g } });
        expect(r.status, g).toBe(400);
        expect(r.data.fields.guardianEmail, g).toBe(SAME_MSG);
      }
    }
    expect(counts(store), 'nothing was stored').toEqual(n0);
  });

  test('under 18 with a full guardian → 200; only the owner and bookings staff see the guardian', async () => {
    const { store, call, owner, staff, mentor, book } = await mk();
    const r = await book({ adult: false, guardian: GUARDIAN, name: 'Minor Student' });
    expect(r.status).toBe(200);
    const id = r.data.booking.id;
    const stored = await store.get('booking', id);
    expect(stored.adult).toBe(false);
    expect(stored.guardian).toMatchObject({ name: GUARDIAN.name, email: GUARDIAN.email, agree: true });
    expect(JSON.stringify(r.data), 'the reply to the student').not.toContain('sunita');

    const seen = async tok => ((await call('GET', '/api/admin/data', {}, tok)).data.bookings || []).find(b => b.id === id);
    expect((await seen(await owner())).guardian, 'owner').toMatchObject({ email: GUARDIAN.email, agree: true });
    expect((await seen(await staff(['bookings']))).guardian, 'bookings staff').toMatchObject({ email: GUARDIAN.email });
    for (const p of ['payouts', 'transactions']) {
      const v = await seen(await staff([p]));
      expect(v, p + ' staff see the booking').toBeTruthy();
      expect(v, p + ' staff').not.toHaveProperty('guardian');
      expect(JSON.stringify(v), p + ' staff').not.toContain('sunita');
    }
    const mv = (await call('GET', '/api/mentor/me', {}, await mentor('m1'))).data.bookings.find(b => b.id === id);
    expect(mv, 'the mentor sees the booking').toBeTruthy();
    expect(mv).not.toHaveProperty('guardian');
    expect(JSON.stringify(mv)).not.toContain('sunita');
  });

  test('an adult booking stores no guardian, even if one is sent', async () => {
    const { store, book } = await mk();
    const r = await book({ adult: true, guardian: GUARDIAN });
    expect(r.status).toBe(200);
    const s = await store.get('booking', r.data.booking.id);
    expect(s.adult).toBe(true); expect(s).not.toHaveProperty('guardian');
  });

  test('recording: omitted → false and no delete-by date; true → the call date plus 90 days', async () => {
    const { store, call, mentor, book } = await mk();
    const off = await book({ adult: true }), on = await book({ adult: true, recording: true });
    expect(off.status).toBe(200); expect(on.status).toBe(200);
    const so = await store.get('booking', off.data.booking.id), sn = await store.get('booking', on.data.booking.id);
    expect(so.recording.consent).toBe(false); expect(typeof so.recording.at).toBe('number');
    expect(sn.recording.consent).toBe(true); expect(typeof sn.recording.at).toBe('number');
    const list = (await call('GET', '/api/mentor/me', {}, await mentor('m1'))).data.bookings;
    const vo = list.find(b => b.id === so.id), vn = list.find(b => b.id === sn.id);
    expect(vo.recording).toBe(false); expect(vo).not.toHaveProperty('recordingDeleteBy');
    expect(vn.recording).toBe(true);
    expect(vn.recordingDeleteBy).toBe(dateKey(istParts(slotMs(sn.slot) + 90 * DAY)));
  });

  test('every stored booking and research submission has the consent versions and a time', async () => {
    const { store, book, paper } = await mk();
    const b = await book({ adult: true }), r = await paper({ adult: true });
    expect(b.status).toBe(200); expect(r.status).toBe(200);
    for (const [t, id] of [['booking', b.data.booking.id], ['research', r.data.submission.id]]) {
      const c = (await store.get(t, id)).consent;
      expect(c.terms, t).toBe(TERMS_VERSION); expect(c.privacy, t).toBe(PRIVACY_VERSION); expect(typeof c.at, t).toBe('number');
    }
    expect(await store.get('research', r.data.submission.id)).not.toHaveProperty('recording');
  });

  test('sample data: bookings show both recording states and the sample confirmation mail agrees with its booking', async () => {
    const { store } = await mk();
    const bookings = (await store.all('booking')).filter(b => !b.reserved);
    expect(bookings.some(b => b.recording.consent), 'some sample booking allows recording').toBe(true);
    expect(bookings.some(b => !b.recording.consent), 'some sample booking does not').toBe(true);
    const mails = (await store.all('mail')).filter(m => m.kind === 'mentor_confirmed' && m.body);
    expect(mails.length, 'a sent mentor_confirmed sample mail exists').toBeGreaterThan(0);
    for (const m of mails) {
      const b = bookings.find(x => x.id === m.bookingId);
      expect(m.body.includes('the student allowed this call to be recorded'), m.bookingId).toBe(b.recording.consent);
      expect(m.body.includes('do not record this call'), m.bookingId).toBe(!b.recording.consent);
    }
  });

  test('the student lookup never carries the guardian', async () => {
    const { call, book } = await mk();
    const r = await book({ adult: false, guardian: GUARDIAN });
    const l = await call('POST', '/api/bookings/lookup', { id: r.data.booking.id, token: r.data.accessToken });
    expect(l.status).toBe(200);
    expect(l.data.booking).not.toHaveProperty('guardian');
    expect(JSON.stringify(l.data)).not.toContain('sunita');
  });

  test('recording sent as the string "true" is not consent', async () => {
    const { store, book } = await mk();
    const r = await book({ adult: true, recording: 'true' });
    expect(r.status).toBe(200);
    expect((await store.get('booking', r.data.booking.id)).recording.consent).toBe(false);
  });

  test('agree missing is still refused', async () => {
    const { store, book, paper } = await mk();
    const n0 = counts(store);
    expect((await book({ adult: true, agree: false })).status).toBe(400);
    expect((await paper({ adult: true, agree: false })).status).toBe(400);
    expect(counts(store), 'nothing was stored').toEqual(n0);
  });

  test('research: an adult submission stores no guardian; an under-18 one stores it and only the owner and bookings staff see it', async () => {
    const { store, call, owner, staff, paper } = await mk();
    const adult = await paper({ adult: true });
    expect(adult.status).toBe(200);
    expect(await store.get('research', adult.data.submission.id)).not.toHaveProperty('guardian');
    const minor = await paper({ adult: false, guardian: GUARDIAN, name: 'Minor Writer' });
    expect(minor.status).toBe(200);
    const id = minor.data.submission.id;
    expect(await store.get('research', id)).toMatchObject({ adult: false, guardian: { email: GUARDIAN.email, agree: true } });
    expect(JSON.stringify(minor.data), 'the reply to the student').not.toContain('sunita');
    const seen = async tok => ((await call('GET', '/api/admin/data', {}, tok)).data.research || []).find(r => r.id === id);
    expect((await seen(await owner())).guardian, 'owner').toMatchObject({ email: GUARDIAN.email });
    const rs = await seen(await staff(['research']));
    expect(rs, 'research-only staff see the submission').toBeTruthy();
    expect(rs, 'research-only staff').not.toHaveProperty('guardian');
    expect(JSON.stringify(rs), 'research-only staff').not.toContain('sunita');
    expect((await seen(await staff(['research', 'bookings']))).guardian, 'research + bookings staff').toMatchObject({ email: GUARDIAN.email });
  });
});

// Page: the booking form and the mentor portal, in both projects.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const RECORDING = 'Optional: I agree that this call may be recorded for quality assurance, record-keeping and dispute resolution. The recording is kept for 90 days and then deleted.';
const GUARDIAN_TICK = 'My parent or guardian has read the Terms of Service and Privacy Policy and agrees to this booking.';

test('booking form: 18+ question, guardian, terms and recording ticks; the mentor portal shows the choice', async ({ page }) => {
  test.setTimeout(120000);
  const errs = watchErrors(page);
  await resetData();
  // a recorded booking made through the API first, so the form below takes another slot
  const rec = await api('POST', '/api/bookings', student({ mentorId: 'm1', slot: await firstOpenSlot('m1'), name: 'Recorded Rita', phone: '98' + String(Date.now()).slice(-8), recording: true }));
  check('API booking with recording goes through', rec.status === 200, rec.data);

  await page.goto('/'); await page.waitForTimeout(900);
  await page.click('.mentor-btn'); await page.click('[data-path="judiciary"]'); await page.waitForTimeout(700);
  const meera = page.locator('#book article', { hasText: 'Meera Kulkarni' });
  await meera.locator('button:text-is("Book")').click(); await page.waitForSelector('[data-t="dur-10"]');
  await page.click('[data-t="dur-20"]');
  await page.locator('#book button.chip[aria-label]:not([disabled])').first().click();
  const form = page.locator('#book');
  const q = form.getByRole('group', { name: 'Are you 18 or older?' });
  check('the 18+ question is a Yes / No pair', await q.getByRole('radio').count() === 2 && await q.getByRole('radio', { name: 'Yes' }).count() === 1 && await q.getByRole('radio', { name: 'No' }).count() === 1);
  check('nothing is preselected', await q.getByRole('radio', { checked: true }).count() === 0);
  const gTick = form.getByRole('checkbox', { name: GUARDIAN_TICK });
  check('guardian fields are hidden until No', await gTick.count() === 0 && await form.getByLabel(/guardian.*name|parent.*name/i).count() === 0);

  // errors: with every other field valid, a missing age answer or guardian tick is highlighted, focused and announced
  await page.fill('[data-t="name"]', 'Plain Priya'); await page.fill('[data-t="phone"]', '98' + String(Date.now() + 7).slice(-8)); await page.fill('[data-t="email"]', 'plain.priya@gmail.com');
  await page.fill('[data-t="college"]', 'ILS Law College, Pune'); await page.selectOption('[data-t="degree"]', 'BA LLB'); await page.selectOption('[data-t="sem"]', '7');
  await page.fill('[data-t="doubt"]', 'How should I plan judiciary preparation with my final year exams?');
  await page.check('[data-t="agree"]'); await page.click('[data-t="pay"]'); await page.waitForTimeout(600);
  check('no age answer: the age question is highlighted and focus lands on it', await page.evaluate(() => { const a = document.activeElement; return a && a.name === 'f-adult' && !!a.closest('.chk.bad'); }));
  check('no age answer: the error is tied to the radios', await page.evaluate(() => { const a = document.activeElement; const e = a && document.getElementById(a.getAttribute('aria-describedby') || ''); return a && a.getAttribute('aria-invalid') === 'true' && !!e && /18 or older/.test(e.textContent); }));
  await q.getByRole('radio', { name: 'No' }).check();
  await form.getByLabel(/guardian.*name|parent.*name/i).fill('Sunita Verma'); await form.getByLabel(/guardian.*email|parent.*email/i).fill('sunita.verma@gmail.com');
  await page.click('[data-t="pay"]'); await page.waitForTimeout(600);
  check('guardian tick left empty: focus lands on it, flagged and described', await page.evaluate(() => { const a = document.activeElement; const e = a && document.getElementById(a.getAttribute('aria-describedby') || ''); return a && a.dataset.t === 'f-g-agree' && a.getAttribute('aria-invalid') === 'true' && !!e && /parent or guardian must agree/.test(e.textContent) && !!a.closest('.chk.bad'); }));
  await form.getByLabel(/guardian.*email|parent.*email/i).fill('plain.priya@gmail.com');
  await page.click('[data-t="pay"]'); await page.waitForTimeout(600);
  check('guardian email equal to the student: focus lands on that field, flagged and described', await page.evaluate(() => { const a = document.activeElement; const e = a && document.getElementById(a.getAttribute('aria-describedby') || ''); return a && a.dataset.t === 'f-g-email' && a.getAttribute('aria-invalid') === 'true' && !!e; }));
  await q.getByRole('radio', { name: 'Yes' }).check();

  const terms = form.getByRole('checkbox', { name: 'I agree to the Terms of Service and Privacy Policy', exact: true });
  check('the terms tick reads exactly as the brief says', await terms.count() === 1);
  const tl = terms.locator('xpath=ancestor::label');
  check('both documents are linked in the terms tick', await tl.getByRole('link', { name: 'Terms of Service' }).count() === 1 && await tl.getByRole('link', { name: 'Privacy Policy' }).count() === 1);
  const recBox = form.getByRole('checkbox', { name: RECORDING });
  check('the recording tick is unticked and optional', await recBox.count() === 1 && !(await recBox.isChecked()) && !(await recBox.evaluate(e => e.required)) && (await recBox.getAttribute('aria-required')) !== 'true');

  await q.getByRole('radio', { name: 'No' }).check();
  check('No reveals the guardian name, email and tick', await gTick.count() === 1 && await form.getByLabel(/guardian.*name|parent.*name/i).count() === 1 && await form.getByLabel(/guardian.*email|parent.*email/i).count() === 1, await form.locator('.fld').allInnerTexts());
  await page.waitForTimeout(500);
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  check('booking form (guardian shown): axe clean', r.violations.length === 0, r.violations.map(v => v.id + ' ' + v.nodes.length));
  await q.getByRole('radio', { name: 'Yes' }).check();
  check('Yes hides the guardian again', await gTick.count() === 0);

  await page.fill('[data-t="name"]', 'Plain Priya'); await page.fill('[data-t="phone"]', '98' + String(Date.now() + 7).slice(-8)); await page.fill('[data-t="email"]', 'plain.priya@gmail.com');
  await page.fill('[data-t="college"]', 'ILS Law College, Pune'); await page.selectOption('[data-t="degree"]', 'BA LLB'); await page.selectOption('[data-t="sem"]', '7');
  await page.fill('[data-t="doubt"]', 'How should I plan judiciary preparation with my final year exams?');
  await terms.check();
  check('the recording tick is still unticked', !(await recBox.isChecked()));
  await page.click('[data-t="pay"]');
  await page.waitForSelector('#book :text("Paid!")', { timeout: 8000 });   // a booking goes through without the recording tick

  const mp = await page.context().newPage();
  await mentorLoginUI(mp, 'Meera');
  await mp.locator('.row', { hasText: 'Plain Priya' }).click();
  check('mentor portal: "Do not record" without consent', /Do not record/.test(await mp.textContent('#m-detail')), (await mp.textContent('#m-detail')).slice(0, 300));
  await mp.locator('.row', { hasText: 'Recorded Rita' }).click();
  check('mentor portal: "Recording allowed, delete by <date>" with consent', /Recording allowed, delete by \S+/.test(await mp.textContent('#m-detail')), (await mp.textContent('#m-detail')).slice(0, 300));
  const r2 = await new AxeBuilder({ page: mp }).withTags(TAGS).analyze();
  check('mentor portal: axe clean', r2.violations.length === 0, r2.violations.map(v => v.id + ' ' + v.nodes.length));
  check('no page errors', errs.length === 0, errs);
});
