// Shared demo core: runs inside the Cloudflare Pages Function (with D1) and,
// as a fallback, inside the browser (with localStorage). Same rules in both.

export const PATHS = [
  { id: 'judiciary', name: 'Judiciary', blurb: 'Civil judge, APO & state exams', avail: true },
  { id: 'litigation', name: 'Litigation', blurb: 'Court practice & chambers', avail: true },
  { id: 'cs', name: 'Company Secretary', blurb: 'CS exams & corporate roles', avail: true },
  { id: 'counsel', name: 'Career Counselling', blurb: 'Not sure yet? Start here', avail: true },
  { id: 'corporate', name: 'Corporate Law', blurb: 'Law firms & in-house', avail: false },
  { id: 'academia', name: 'Research & Teaching', blurb: 'UGC-NET, PhD, academia', avail: false },
  { id: 'abroad', name: 'LLM Abroad', blurb: 'Masters outside India', avail: false }
];

const SUGG = {
  judiciary: 'Judiciary exams (Civil Judge / JMFC, APO) test substantive and procedural law plus language papers, and each state runs its own exam. A judiciary mentor can help you choose a state, plan prelims to mains, and fit preparation around your semesters.',
  litigation: 'Starting in litigation usually means choosing a court and a senior to work under early, building drafting skills, and using internships well. A litigation mentor can help you decide where to start and what your first year in practice looks like.',
  cs: 'The Company Secretary route runs through ICSI exam levels and can be done alongside a law degree. A CS mentor can help you plan your attempts and explain the corporate roles it opens up.',
  counsel: 'It sounds like you are still deciding, which is completely normal. A career-counselling session maps your interests and strengths against options like judiciary, litigation, corporate law and CS so you leave with a direction.',
  corporate: 'Corporate law roles at law firms or in-house teams lean on contracts, transactions and firm internships. This sits under Corporate Law.',
  academia: 'Research and teaching usually run through an LLM, UGC-NET and published work. This sits under Research & Teaching.',
  abroad: 'An LLM abroad means choosing a country and specialisation, planning application timelines, and working out funding. This sits under LLM Abroad.'
};

export const HOURS = [10, 12, 15, 17, 19, 21];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const IST = 330 * 60000;
const DAY = 86400000;

// ---------- time helpers (all slots are in IST) ----------
function istParts(ms) { const d = new Date(ms + IST); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), dow: d.getUTCDay() }; }
function pad(n) { return (n < 10 ? '0' : '') + n; }
function dateKey(p) { return p.y + '-' + pad(p.m + 1) + '-' + pad(p.d); }
export function slotKey(dk, h) { return dk + '@' + pad(h); }
export function slotMs(key) { const [dk, hh] = key.split('@'); const [y, m, d] = dk.split('-').map(Number); return Date.UTC(y, m - 1, d, +hh) - IST; }
export function hourLabel(h) { const hh = h % 12 === 0 ? 12 : h % 12; return hh + ':00 ' + (h < 12 ? 'AM' : 'PM'); }
export function slotLabel(key) { if (!key) return '—'; const p = istParts(slotMs(key)); return DOW[p.dow] + ' ' + p.d + ' ' + MON[p.m] + ', ' + hourLabel(p.h); }
function nextDays(now, n, from) { const out = []; for (let i = from; i < from + n; i++) { const p = istParts(now + i * DAY); out.push({ key: dateKey(p), dow: p.dow, label: p.d + ' ' + MON[p.m], dowLabel: DOW[p.dow] }); } return out; }
function stamp(ms) { const p = istParts(ms); return p.d + ' ' + MON[p.m] + ', ' + pad(p.h) + ':' + pad(new Date(ms + IST).getUTCMinutes()); }

// ---------- misc helpers ----------
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function normPhone(s) { const d = String(s || '').replace(/\D/g, ''); const t = d.slice(-10); return /^[6-9]\d{9}$/.test(t) ? t : null; }
export function showPhone(t) { return t ? '+91 ' + t.slice(0, 5) + ' ' + t.slice(5) : '—'; }
function rnd(n, chars) { chars = chars || 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'; const a = new Uint8Array(n); crypto.getRandomValues(a); let s = ''; for (let i = 0; i < n; i++) s += chars[a[i] % chars.length]; return s; }
function digits(n) { return rnd(n, '0123456789'); }
function clean(s, max) { return String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max || 300); }
function classify(q) {
  const s = q.toLowerCase();
  if (/abroad|llm in|masters|\buk\b|\busa\b|foreign/.test(s)) return 'abroad';
  if (/research|phd|teach|ugc|net exam|professor|academ/.test(s)) return 'academia';
  if (/\bcs\b|company secretary|icsi/.test(s)) return 'cs';
  if (/judiciary|judge|jmfc|\bapo\b|pcs/.test(s)) return 'judiciary';
  if (/corporate|law firm|m&a|in-house|transaction/.test(s)) return 'corporate';
  if (/litigat|court|practice|chamber|advocate/.test(s)) return 'litigation';
  return 'counsel';
}

// ---------- seed data ----------
const MENTORS = [
  { id: 'm1', cat: 'judiciary', name: 'Adv. Meera Kulkarni', role: 'Judiciary exam mentor', about: 'Helps students pick a state and build a prelims-to-mains plan they can keep up with.', exp: '6 yrs experience', langs: 'English · Marathi', phone: '9876543210' },
  { id: 'm2', cat: 'judiciary', name: 'Rohan Deshpande', role: 'Judiciary aspirant coach', about: 'Focuses on answer writing, judgment writing practice and revision schedules.', exp: '4 yrs experience', langs: 'English · Hindi', phone: '9876543211' },
  { id: 'm3', cat: 'litigation', name: 'Adv. Sana Qureshi', role: 'Practising advocate, civil courts', about: 'Talks you through choosing a court and senior, and what the first year of practice is really like.', exp: '8 yrs experience', langs: 'English · Hindi', phone: '9876543212' },
  { id: 'm4', cat: 'litigation', name: 'Adv. Vikram Patil', role: 'Practising advocate, criminal side', about: 'Internship strategy, drafting basics and how to get noticed in chambers.', exp: '5 yrs experience', langs: 'English · Marathi', phone: '9876543213' },
  { id: 'm5', cat: 'cs', name: 'CS Ananya Joshi', role: 'Company Secretary', about: 'Planning CS levels with a law degree and what corporate secretarial roles involve.', exp: '7 yrs experience', langs: 'English · Hindi', phone: '9876543214' },
  { id: 'm6', cat: 'counsel', name: 'Priya Nair', role: 'Career counsellor for law students', about: 'For when you can’t decide: maps your interests to paths and next steps.', exp: '9 yrs experience', langs: 'English · Hindi · Marathi', phone: '9876543215' }
];
function defaultAvail() { const a = []; [1, 2, 3, 4, 5].forEach(d => [10, 12, 17, 19].forEach(h => a.push(d + '-' + h))); [10, 12, 15].forEach(h => a.push('6-' + h)); [12, 17].forEach(h => a.push('0-' + h)); return a; }

// Realistic sample data: every mentor gets a mix of requests to act on.
// status: await = waiting for mentor reply, confirmed, repick = student choosing a new time, done = completed
const SEED = {
  m1: [
    ['Aarav Mehta', '9822014821', 'ILS Law College, Pune', 'BA LLB', '7', 'Marathi', 'Which state judiciary exam should I target first, and can I prepare in final year?', 'Planning a timetable around internships.', 'await'],
    ['Sneha Kulkarni', '9890211457', 'Symbiosis Law School, Pune', 'BBA LLB', '9', 'English', 'My mains answers run too long. How do I structure them within the word limit?', 'Time management in the exam hall.', 'await'],
    ['Kabir Shah', '9923077731', 'DES Law College, Pune', 'LLB (3-year)', '5', 'Hindi', 'How many months do I need for prelims if I start now?', 'I work part-time in the evenings.', 'confirmed'],
    ['Pooja Deshmukh', '9767341208', 'Government Law College, Mumbai', 'BA LLB', '10', 'Marathi', 'Is coaching necessary for the Maharashtra judiciary, or can I self-study?', 'Limited budget for coaching.', 'done'],
    ['Rahul Jadhav', '9579023316', 'Dr. Ambedkar College of Law, Nagpur', 'LLB (3-year)', 'Graduated', 'Hindi', 'I cleared prelims once but failed mains. What should I change?', 'Low confidence after the last attempt.', 'done']
  ],
  m2: [
    ['Ishita Patel', '9011033317', 'Symbiosis Law School, Pune', 'BBA LLB', '8', 'English', 'How do I practise judgment writing on my own?', 'No one to check my answers.', 'repick'],
    ['Aditya Rane', '9860745521', 'ILS Law College, Pune', 'BA LLB', '6', 'Marathi', 'Which bare acts should I start with for judiciary preparation?', 'Feeling overwhelmed by the syllabus.', 'await'],
    ['Nikita Joshi', '9822576190', 'MNLU Mumbai', 'BA LLB', '8', 'English', 'Can you review my revision timetable for the next six months?', 'Balancing moot court and preparation.', 'confirmed'],
    ['Omkar Pawar', '8806132479', 'Bharati Vidyapeeth New Law College, Pune', 'LLB (3-year)', '6', 'Marathi', 'How important is the language paper and how do I prepare for it?', 'Weak in English translation.', 'done']
  ],
  m3: [
    ['Zoya Khan', '9819460238', 'Government Law College, Mumbai', 'BA LLB', '9', 'Hindi', 'Should I join a senior in the district court or the High Court first?', 'Unsure how to approach chambers.', 'await'],
    ['Arjun Nair', '9004581736', 'ILS Law College, Pune', 'BA LLB', '10', 'English', 'What does a junior advocate earn in the first two years, realistically?', 'Family expects me to be independent soon.', 'await'],
    ['Fatima Shaikh', '9930127645', 'Siddharth College of Law, Mumbai', 'LLB (3-year)', 'Graduated', 'Hindi', 'How do I build drafting skills before I start practice?', 'Never drafted a plaint on my own.', 'confirmed'],
    ['Varun Bhosale', '9763820415', 'DES Law College, Pune', 'BA LLB', '10', 'Marathi', 'How do I get enrolled with the Bar Council and what comes next?', 'Confused about AIBE timing.', 'done']
  ],
  m4: [
    ['Siddharth Gaikwad', '9890645123', 'ILS Law College, Pune', 'BA LLB', '8', 'Marathi', 'How do I get my first internship on the criminal side?', 'No contacts in chambers.', 'await'],
    ['Tanvi Kadam', '9545012876', 'MNLU Nagpur', 'BA LLB', '7', 'Marathi', 'What should I observe during trial-court internships to learn the most?', 'Interns are often given only filing work.', 'repick'],
    ['Yash Chavan', '9823390214', 'Symbiosis Law School, Pune', 'BBA LLB', '10', 'English', 'Is criminal practice viable without a family background in law?', 'First lawyer in my family.', 'confirmed'],
    ['Sneha Rao', '8805062245', 'ILS Law College, Pune', 'BA LLB', '10', 'Marathi', 'How do I prepare for bail matters as a junior?', 'Nervous about speaking in court.', 'done']
  ],
  m5: [
    ['Priya Agarwal', '9821738450', 'Symbiosis Law School, Pune', 'BBA LLB', '6', 'English', 'Can I clear CS Executive alongside my law degree, and in which semester should I start?', 'Worried about exam clashes.', 'await'],
    ['Karan Malhotra', '9930561287', 'NMIMS School of Law, Mumbai', 'BA LLB', '4', 'Hindi', 'What roles do Company Secretaries with a law degree get in companies?', 'Choosing between CS and an LLM.', 'await'],
    ['Shruti Wagh', '9765203398', 'ILS Law College, Pune', 'B.Com LLB', '8', 'Marathi', 'How should I plan CS Professional with final-year exams?', 'Two big exams in the same year.', 'confirmed'],
    ['Meghna Shetty', '9820674519', 'Government Law College, Mumbai', 'BA LLB', '10', 'English', 'Which CS papers overlap most with company law in my degree?', 'Want to save preparation time.', 'done']
  ],
  m6: [
    ['Ananya Kulkarni', '9881245063', 'ILS Law College, Pune', 'BA LLB', '2', 'Marathi', 'I like law but I am not sure which direction suits me.', 'Everyone around me is preparing for judiciary.', 'await'],
    ['Dev Mishra', '9420318765', 'Dr. Ambedkar College of Law, Nagpur', 'LLB (3-year)', '2', 'Hindi', 'I switched from engineering to law. Is it too late to build a good career?', 'Older than my batchmates.', 'await'],
    ['Sakshi Patil', '9673054281', 'Bharati Vidyapeeth New Law College, Pune', 'BBA LLB', '4', 'Marathi', 'Corporate law or litigation: how do I decide?', 'Internships so far were in both.', 'confirmed'],
    ['Manav Thakur', '9850217346', 'DES Law College, Pune', 'BA LLB', '6', 'Hindi', 'How do I choose internships that help me decide my career?', 'Too many options, no guidance.', 'done']
  ]
};
// Bookings the admin needs to act on (not shown to mentors until paid)
const SEED_ADMIN = [
  ['m3', 'Neha Iyer', '9765411190', 'Government Law College, Mumbai', 'BA LLB', '9', 'English', 'Should I specialise early in civil or criminal practice?', 'Unsure which side suits me.', 'failed', 'none'],
  ['m6', 'Riya Das', '9850055604', 'Bharati Vidyapeeth New Law College, Pune', 'BBA LLB', '4', 'Hindi', 'Family wants judiciary, but I enjoy research. What should I do?', 'Pressure at home.', 'pending', 'none'],
  ['m5', 'Harsh Vora', '9819023476', 'NMIMS School of Law, Mumbai', 'BA LLB', '6', 'Hindi', 'Is CS worth it if I want to work in a law firm?', 'Not sure about the time commitment.', 'failed', 'none'],
  ['m4', 'Rohit More', '9604127358', 'ILS Law College, Pune', 'BA LLB', '9', 'Marathi', 'How do I approach a criminal lawyer for a junior position?', 'No references.', 'refunded', 'cancelled']
];
const SEED_INTEREST = [
  ['abroad', '9822130457', 'aditi.s@example.com', '₹199', 'LLM in the UK, one-year programmes'],
  ['abroad', '9890374512', 'rohan.k@example.com', '₹299', 'Scholarships for an LLM in Germany'],
  ['abroad', '9767203148', 'meera.p@example.com', '₹199', ''],
  ['corporate', '9930217465', 'nikhil.a@example.com', '₹299', 'Getting into a tier-1 law firm'],
  ['corporate', '9821456037', 'sana.m@example.com', '₹499 or more', 'In-house counsel roles'],
  ['academia', '9420576318', 'prakash.d@example.com', '₹99', 'UGC-NET preparation plan']
];
const SEED_VERSION = 2;   // bump when the sample data changes: the site reloads it once on next start
const DEMAND_BASE = { abroad: { count: 20, price: '₹199' }, corporate: { count: 15, price: '₹299' }, academia: { count: 5, price: '₹99' } };

function seedBookings(now) {
  const avail = new Set(defaultAvail());
  const used = {};                      // mentorId -> Set of slot keys already given out
  const take = (mid, fromDay) => {      // next free future slot inside the mentor's hours, at least 24h away
    used[mid] = used[mid] || new Set();
    for (let d = fromDay; d < 12; d++) {
      const p = istParts(now + d * DAY); const dk = dateKey(p);
      for (const h of HOURS) { const k = slotKey(dk, h); if (avail.has(p.dow + '-' + h) && slotMs(k) >= now + DAY + 3600000 && !used[mid].has(k)) { used[mid].add(k); return k; } }
    }
    return slotKey(dateKey(istParts(now + 9 * DAY)), 12);
  };
  const past = (daysAgo, h) => slotKey(dateKey(istParts(now - daysAgo * DAY)), h);
  const rows = [];
  let i = 0;
  for (const mid of Object.keys(SEED)) {
    SEED[mid].forEach((r, j) => {
      const st = r[8];
      let slot, created, alts = [];
      if (st === 'await') { slot = take(mid, 2 + j); created = now - (2 + i * 37 % 19) * 3600000; }
      else if (st === 'confirmed') { slot = take(mid, 2); created = now - (22 + i % 7) * 3600000; }
      else if (st === 'repick') { slot = take(mid, 2); alts = [take(mid, 3), take(mid, 4)]; created = now - 30 * 3600000; }
      else { const ago = 1 + (i % 6); slot = past(ago, [10, 12, 17, 19][i % 4]); created = now - (ago + 2) * DAY; }
      rows.push({ mentorId: mid, student: r[0], phone: r[1], email: r[0].split(' ')[0].toLowerCase() + '@example.com', college: r[2], degree: r[3], sem: r[4], lang: r[5], doubt: r[6], challenge: r[7], slot, pay: 'paid', status: st, createdAt: created, alts });
      i++;
    });
  }
  SEED_ADMIN.forEach((r, j) => {
    const slot = take(r[0], 3);
    rows.push({ mentorId: r[0], student: r[1], phone: r[2], email: r[1].split(' ')[0].toLowerCase() + '@example.com', college: r[3], degree: r[4], sem: r[5], lang: r[6], doubt: r[7], challenge: r[8], slot, pay: r[9], status: r[10], createdAt: now - (3 + j * 5) * 3600000, alts: [] });
    used[r[0]].delete(slot);            // failed/refunded bookings don't hold the slot
  });
  rows.sort((a, b) => a.createdAt - b.createdAt);
  return rows.map((b, n) => Object.assign(b, {
    id: 'BK-' + (1001 + n), order: 'order_' + rnd(14), pid: (b.pay === 'paid' || b.pay === 'refunded') ? 'pay_' + rnd(14) : '—', utr: digits(12)
  }));
}
// ---------- the core ----------
export function createCore(opts) {
  const store = opts.store;            // { all, get, put, putMany, add, del, clear } async; add = insert only if absent, returns true/false
  const env = opts.env || {};
  const ai = opts.ai || null;          // async (q) => { category, answer } | null
  const now = () => Date.now();
  const ADMIN_EMAIL = (env.ADMIN_EMAIL || 'admin@demo.in').toLowerCase();
  const ADMIN_PASSWORD = env.ADMIN_PASSWORD || 'Demo@2026';
  const SHOW_OTP = String(env.DEMO_SHOW_OTP || 'true') !== 'false';

  async function seed() {
    await store.clear();
    const t = now();
    const rows = [];
    for (const m of MENTORS) rows.push(['mentor', m.id, Object.assign({}, m, { avail: defaultAvail() })]);
    const bks = seedBookings(t);
    for (const b of bks) { rows.push(['booking', b.id, b]); if (['await', 'confirmed', 'done'].includes(b.status)) rows.push(['lock', b.mentorId + '|' + b.slot, { b: b.id }]); }
    SEED_INTEREST.forEach((r, k) => rows.push(['interest', r[0] + ':' + r[1], { path: r[0], phone: r[1], email: r[2], price: r[3], note: r[4], at: t - (k * 7 + 2) * 3600000 }]));
    const byStatus = st => bks.find(b => b.status === st);
    [[26, 'system', 'daily payment settlement synced'], [20, byStatus('confirmed') ? MENTORS.find(m => m.id === byStatus('confirmed').mentorId).name : 'mentor', (byStatus('confirmed') || {}).id + ' accepted'],
     [18, 'admin', (bks.find(b => b.pay === 'refunded') || {}).id + ' refunded ₹30'], [6, 'admin', 'logged in'], [2, 'system', 'daily payment settlement synced']]
      .forEach((a, k) => rows.push(['audit', 'a' + k, { at: t - a[0] * 3600000, who: a[1], text: a[2] }]));
    rows.push(['meta', 'seq', { n: 1000 + bks.length }]);
    rows.push(['meta', 'seed', { at: t, v: SEED_VERSION }]);
    await store.putMany(rows);
  }
  async function ensureSeed() { const m = await store.get('meta', 'seed'); if (!m || (m.v || 1) < SEED_VERSION) await seed(); }
  async function audit(who, text) { const t = now(); await store.put('audit', 'a' + t + rnd(3), { at: t, who, text }); }
  async function limit(key, max, windowMs) {
    const t = now(); const id = key + ':' + Math.floor(t / windowMs);
    const r = (await store.get('rate', id)) || { n: 0 }; r.n++; await store.put('rate', id, r); return r.n <= max;
  }
  async function session(token, role) {
    if (!token) return null; const s = await store.get('sess', token);
    if (!s || s.role !== role || s.exp < now()) return null; return s;
  }
  async function newSession(role, sub, hours) { const tok = rnd(32); await store.put('sess', tok, { role, sub, exp: now() + hours * 3600000 }); return tok; }

  async function mentors() { return (await store.all('mentor')).sort((a, b) => a.id.localeCompare(b.id)); }
  async function bookings() { return (await store.all('booking')).filter(b => !b.reserved).sort((a, b) => b.createdAt - a.createdAt); }
  const BLOCKING = ['await', 'confirmed', 'done'];

  async function slotsFor(mentorId) {
    const m = await store.get('mentor', mentorId); if (!m) return null;
    const taken = await takenSet(mentorId);
    const earliest = now() + DAY; const av = new Set(m.avail || []);
    return nextDays(now(), 6, 1).map(d => ({
      key: d.key, dow: d.dowLabel, label: d.label,
      slots: HOURS.map(h => { const k = slotKey(d.key, h); const state = slotMs(k) < earliest ? 'soon' : !av.has(d.dow + '-' + h) ? 'closed' : taken.has(k) ? 'taken' : 'open'; return { key: k, label: hourLabel(h), state }; })
    }));
  }
  // Atomic slot claim: store.add inserts only if absent, so two simultaneous bookings cannot both win.
  async function claimSlot(mentorId, slot, bookingId) {
    const id = mentorId + '|' + slot;
    if ((await takenSet(mentorId, bookingId)).has(slot)) return false;
    if (await store.add('lock', id, { b: bookingId })) return true;
    const l = await store.get('lock', id); const holder = l && (await store.get('booking', l.b));
    if (!holder || holder.id === bookingId || holder.mentorId !== mentorId || holder.slot !== slot || !BLOCKING.includes(holder.status)) { await store.put('lock', id, { b: bookingId }); return true; }
    return false;
  }
  async function newBookingId() {
    const seq = (await store.get('meta', 'seq')) || { n: 1042 };
    for (let n = seq.n + 1; n < seq.n + 500; n++) {
      if (await store.add('booking', 'BK-' + n, { reserved: true, createdAt: now() })) { await store.put('meta', 'seq', { n }); return 'BK-' + n; }
    }
    return 'BK-' + Date.now();
  }
  // Slots that are booked, plus alternative times a mentor has offered (held for that student until they pick).
  async function takenSet(mentorId, exceptId) {
    const set = new Set();
    for (const b of await bookings()) {
      if (b.mentorId !== mentorId || b.id === exceptId) continue;
      if (BLOCKING.includes(b.status)) set.add(b.slot);
      if (b.status === 'repick') (b.alts || []).forEach(k => set.add(k));
    }
    return set;
  }
  async function altChoicesFor(mentorId, exceptSlot) {
    const taken = await takenSet(mentorId); const earliest = now() + DAY; const out = [];
    for (const d of nextDays(now(), 6, 1)) for (const h of HOURS) { const k = slotKey(d.key, h); if (slotMs(k) >= earliest && !taken.has(k) && k !== exceptSlot) out.push({ key: k, label: slotLabel(k) }); }
    return out.slice(0, 12);
  }
  async function isOpen(mentorId, key) { const days = await slotsFor(mentorId); if (!days) return false; for (const d of days) for (const s of d.slots) if (s.key === key) return s.state === 'open'; return false; }

  function adminView(b, mmap) {
    return Object.assign({}, b, { mentor: (mmap[b.mentorId] || {}).name || '—', phoneShown: showPhone(b.phone), slotLabel: slotLabel(b.slot), created: stamp(b.createdAt), alts: (b.alts || []).map(k => ({ key: k, label: slotLabel(k) })) });
  }
  function mentorView(b) {
    const unlocked = b.status === 'confirmed' || b.status === 'done';
    return { id: b.id, student: b.student, college: b.college, degree: b.degree + ' · Semester ' + b.sem, lang: b.lang, doubt: b.doubt, challenge: b.challenge, email: b.email,
      phone: unlocked ? showPhone(b.phone) : '+91 ' + b.phone.slice(0, 2) + '••• •••' + b.phone.slice(8) + ' (unlocks after you accept)',
      path: '', slot: b.slot, slotLabel: slotLabel(b.slot), status: b.status, alts: (b.alts || []).map(k => ({ key: k, label: slotLabel(k) })) };
  }
  function studentView(b, mmap) {
    return { id: b.id, mentor: (mmap[b.mentorId] || {}).name || '', slotLabel: slotLabel(b.slot), pay: b.pay, status: b.status, alts: (b.alts || []).filter(k => slotMs(k) > now()).map(k => ({ key: k, label: slotLabel(k) })) };
  }
  const ok = data => ({ status: 200, data });
  const err = (status, error) => ({ status, data: { error } });

  async function route(method, path, body, token, ip) {
    body = body || {};
    const seg = path.replace(/^\/api\/?/, '').split('/').filter(Boolean);
    const p0 = seg[0], p1 = seg[1], p2 = seg[2], p3 = seg[3];

    if (p0 === 'health') return ok({ ok: true, db: true, ai: !!ai });

    // ---- public ----
    if (p0 === 'mentors' && method === 'GET') return ok({ paths: PATHS, mentors: (await mentors()).map(m => ({ id: m.id, cat: m.cat, name: m.name, role: m.role, about: m.about, exp: m.exp, langs: m.langs })) });
    if (p0 === 'slots' && method === 'GET') { const d = await slotsFor(body.mentor); return d ? ok({ days: d }) : err(404, 'Mentor not found'); }

    if (p0 === 'guide' && method === 'POST') {
      const q = clean(body.q, 800);
      if (q.length < 12) return err(400, 'Write a little more (at least a sentence) so the guide can help.');
      if (!(await limit('guide:' + (ip || 'x'), 40, DAY))) return err(429, 'Too many questions today. Please try again tomorrow.');
      let cat = null, answer = null, source = 'demo';
      if (ai) { try { const r = await ai(q); if (r && PATHS.some(x => x.id === r.category) && r.answer) { cat = r.category; answer = clean(r.answer, 900); source = 'gemini'; } } catch (e) { /* fall back */ } }
      if (!cat) { cat = classify(q); answer = SUGG[cat]; }
      const p = PATHS.find(x => x.id === cat);
      return ok({ category: cat, name: p.name, avail: p.avail, answer, source });
    }

    if (p0 === 'interest' && method === 'POST') {
      const phone = normPhone(body.phone); const path2 = PATHS.find(x => x.id === body.path);
      if (!path2) return err(400, 'Unknown career path');
      if (path2.avail) return err(400, 'We already have ' + path2.name + ' mentors. Book one in the Book my mentor section.');
      if (body.email && !EMAIL.test(String(body.email).trim())) return err(400, 'That email address does not look right.');
      if (!phone) return err(400, 'Enter a valid 10-digit Indian mobile number.');
      const id = path2.id + ':' + phone;
      if (await store.get('interest', id)) return ok({ duplicate: true });
      await store.put('interest', id, { path: path2.id, phone, email: clean(body.email, 120), price: clean(body.price, 30), note: clean(body.note, 500), at: now() });
      return ok({ saved: true });
    }

    if (p0 === 'bookings' && !p1 && method === 'POST') {
      const m = await store.get('mentor', body.mentorId); if (!m) return err(400, 'Pick a mentor');
      const phone = normPhone(body.phone);
      const name = clean(body.name, 80);
      if (name.length < 2) return err(400, 'Enter your full name.');
      if (!phone) return err(400, 'Enter a valid 10-digit Indian mobile number.');
      if (body.email && !EMAIL.test(String(body.email).trim())) return err(400, 'That email address does not look right.');
      if (!body.agree) return err(400, 'Please accept the privacy note.');
      if (!(await isOpen(m.id, body.slot))) return err(409, 'That slot was just taken or is less than 24 hours away. Please pick another.');
      if (!(await limit('book:' + phone, 25, DAY))) return err(429, 'Too many booking attempts from this number today.');
      const fail = !!body.simulateFail;
      const bid = await newBookingId();
      if (!fail && !(await claimSlot(m.id, body.slot, bid))) { await store.del('booking', bid); return err(409, 'That slot was just taken or is less than 24 hours away. Please pick another.'); }
      const b = { id: bid, mentorId: m.id, student: name, phone, email: clean(body.email, 120), college: clean(body.college, 120), degree: clean(body.degree, 40), sem: clean(body.sem, 20), lang: clean(body.lang, 20), doubt: clean(body.doubt, 600), challenge: clean(body.challenge, 600),
        slot: body.slot, pay: fail ? 'failed' : 'paid', status: fail ? 'none' : 'await', createdAt: now(), order: 'order_' + rnd(14), pid: fail ? '—' : 'pay_' + rnd(14), utr: digits(12), alts: [] };
      await store.put('booking', b.id, b);
      return ok({ booking: studentView(b, { [m.id]: m }) });
    }
    if (p0 === 'bookings' && p1 === 'lookup' && method === 'POST') {
      const b = await store.get('booking', clean(body.id, 20).toUpperCase()); const phone = normPhone(body.phone);
      if (!b || !phone || b.phone !== phone) return err(404, 'No booking found for that ID and mobile number.');
      const m = await store.get('mentor', b.mentorId); return ok({ booking: studentView(b, { [b.mentorId]: m }) });
    }
    if (p0 === 'bookings' && p2 === 'pick' && method === 'POST') {
      const b = await store.get('booking', p1); const phone = normPhone(body.phone);
      if (!b || b.phone !== phone) return err(404, 'Booking not found');
      if (b.status !== 'repick' || !(b.alts || []).includes(body.slot)) return err(400, 'That slot is no longer offered.');
      if ((await takenSet(b.mentorId, b.id)).has(body.slot) || !(await claimSlot(b.mentorId, body.slot, b.id))) { b.alts = b.alts.filter(k => k !== body.slot); await store.put('booking', b.id, b); return err(409, 'Sorry, that time was just taken. Please pick another of the offered slots.'); }
      b.slot = body.slot; b.status = 'confirmed'; b.alts = []; await store.put('booking', b.id, b);
      await audit(b.student, b.id + ' picked a new slot');
      const m = await store.get('mentor', b.mentorId); return ok({ booking: studentView(b, { [b.mentorId]: m }) });
    }

    // ---- mentor ----
    if (p0 === 'mentor' && p1 === 'demo-accounts' && method === 'GET') return ok({ show: SHOW_OTP, accounts: SHOW_OTP ? (await mentors()).map(m => ({ name: m.name, phone: showPhone(m.phone) })) : [] });
    if (p0 === 'mentor' && p1 === 'otp' && method === 'POST') {
      const phone = normPhone(body.phone); const m = phone && (await mentors()).find(x => x.phone === phone);
      if (!(await limit('otp:' + (phone || ip), 5, 900000))) return err(429, 'Too many codes requested. Wait 15 minutes.');
      if (!m) return err(404, 'This number is not registered as a mentor. Ask the admin to add you.');
      const code = digits(6); await store.put('otp', phone, { code, exp: now() + 600000, tries: 0 });
      return ok({ sent: true, demoCode: SHOW_OTP ? code : undefined });
    }
    if (p0 === 'mentor' && p1 === 'login' && method === 'POST') {
      const phone = normPhone(body.phone); const o = phone && (await store.get('otp', phone));
      if (!o || o.exp < now()) return err(400, 'Code expired. Request a new one.');
      if (o.tries >= 5) return err(429, 'Too many wrong codes. Request a new one.');
      if (String(body.code || '').trim() !== o.code) { o.tries++; await store.put('otp', phone, o); return err(400, 'Wrong code. Check and try again.'); }
      await store.del('otp', phone);
      const m = (await mentors()).find(x => x.phone === phone);
      return ok({ token: await newSession('mentor', m.id, 24 * 7), name: m.name });
    }
    if (p0 === 'mentor') {
      const s = await session(token, 'mentor'); if (!s) return err(401, 'Please log in again.');
      const m = await store.get('mentor', s.sub);
      if (p1 === 'me' && method === 'GET') {
        const list = (await bookings()).filter(b => b.mentorId === m.id && (b.pay === 'paid' || b.pay === 'manual') && b.status !== 'cancelled').map(mentorView);
        return ok({ name: m.name, avail: m.avail || [], bookings: list, altChoices: await altChoicesFor(m.id) });
      }
      if (p1 === 'availability' && method === 'PUT') { m.avail = (body.avail || []).filter(k => /^[0-6]-\d{1,2}$/.test(k)).slice(0, 60); await store.put('mentor', m.id, m); return ok({ saved: true }); }
      if (p1 === 'bookings' && p3 === 'action' && method === 'POST') {
        const b = await store.get('booking', p2); if (!b || b.mentorId !== m.id) return err(404, 'Booking not found');
        const a = body.action;
        if (a === 'accept' && b.status === 'await') b.status = 'confirmed';
        else if (a === 'decline' && b.status === 'await') { const taken = await takenSet(m.id, b.id); const alts = [...new Set((body.alts || []).filter(k => /^\d{4}-\d\d-\d\d@\d\d$/.test(k) && slotMs(k) >= now() + DAY - 3600000 && k !== b.slot && !taken.has(k)))]; if (alts.length < 2) return err(400, 'Pick at least 2 free slots that are at least 24 hours away.'); b.alts = alts.slice(0, 8); b.status = 'repick'; }
        else if (a === 'done' && b.status === 'confirmed') b.status = 'done';
        else if (a === 'undo' && b.status === 'confirmed') b.status = 'await';
        else return err(400, 'That action is not possible right now.');
        await store.put('booking', b.id, b); await audit(m.name, b.id + ' ' + ({ accept: 'accepted', decline: 'new slots offered', done: 'marked completed', undo: 'acceptance undone' })[a]);
        return ok({ booking: mentorView(b) });
      }
      return err(404, 'Not found');
    }

    // ---- admin ----
    if (p0 === 'admin' && p1 === 'login' && method === 'POST') {
      if (!(await limit('alogin:' + (ip || 'x'), 8, 900000))) return err(429, 'Too many attempts. Wait 15 minutes.');
      if (String(body.email || '').trim().toLowerCase() !== ADMIN_EMAIL || String(body.password || '') !== ADMIN_PASSWORD) return err(401, 'Wrong email or password.');
      await audit('admin', 'logged in');
      return ok({ token: await newSession('admin', ADMIN_EMAIL, 12) });
    }
    if (p0 === 'admin' && p1 === 'hint' && method === 'GET') return ok({ show: SHOW_OTP && !env.ADMIN_PASSWORD, email: ADMIN_EMAIL, password: !env.ADMIN_PASSWORD ? ADMIN_PASSWORD : undefined });
    if (p0 === 'admin') {
      const s = await session(token, 'admin'); if (!s) return err(401, 'Please log in again.');
      if (p1 === 'data' && method === 'GET') {
        const ms = await mentors(); const mmap = {}; ms.forEach(m => { mmap[m.id] = m; });
        const ints = await store.all('interest');
        const demand = PATHS.filter(x => !x.avail).map(x => { const base = DEMAND_BASE[x.id] || { count: 0, price: '—' }; const mine = ints.filter(i => i.path === x.id); const latest = mine.length ? stamp(Math.max(...mine.map(i => i.at))) : '—'; return { id: x.id, name: x.name, count: base.count + mine.length, real: mine.length, price: base.price, latest, contacts: mine.map(i => ({ phone: showPhone(i.phone), email: i.email, price: i.price })) }; });
        const log = (await store.all('audit')).sort((a, b) => b.at - a.at).slice(0, 40).map(l => stamp(l.at) + ' · ' + l.who + ' · ' + l.text);
        const live = (await store.get('meta', 'live')) || {};
        return ok({ bookings: (await bookings()).map(b => adminView(b, mmap)), mentors: ms.map(m => ({ id: m.id, name: m.name })), demand: demand.map(d => Object.assign(d, { live: !!live[d.id] })), log });
      }
      if (p1 === 'reset' && method === 'POST') { await seed(); const tok = await newSession('admin', ADMIN_EMAIL, 12); await audit('admin', 'demo data reset'); return ok({ token: tok }); }
      if (p1 === 'launch' && method === 'POST') { const live = (await store.get('meta', 'live')) || {}; live[body.id] = true; await store.put('meta', 'live', live); await audit('admin', 'opened path ' + body.id); return ok({ done: true }); }
      if (p1 === 'bookings' && p3 === 'action' && method === 'POST') {
        const b = await store.get('booking', p2); if (!b) return err(404, 'Booking not found');
        const a = body.action; let msg = '';
        if (a === 'reassign') { const m = await store.get('mentor', body.mentorId); if (!m) return err(400, 'Pick a mentor'); if (m.id === b.mentorId) return err(400, 'Already with ' + m.name + '.'); if (BLOCKING.includes(b.status) && b.status !== 'done' && slotMs(b.slot) > now() && !(await claimSlot(m.id, b.slot, b.id))) return err(409, m.name + ' already has a session at ' + slotLabel(b.slot) + '. Pick another mentor.'); b.mentorId = m.id; if (b.status !== 'none') b.status = 'await'; msg = 'reassigned to ' + m.name; }
        else if (a === 'done') { b.status = 'done'; msg = 'marked completed'; }
        else if (a === 'refund') { if (b.pay !== 'paid' && b.pay !== 'manual') return err(400, 'Only paid bookings can be refunded.'); b.pay = 'refunded'; b.status = 'cancelled'; msg = 'refunded ₹30'; }
        else if (a === 'resend') { msg = 'confirmations resent'; }
        else if (a === 'verify') { if (b.pay !== 'failed' && b.pay !== 'pending') return err(400, 'This payment is already settled.'); if (!clean(body.proof, 200)) return err(400, 'Note what proof you checked.'); b.pay = 'manual'; b.proof = clean(body.proof, 200); if (slotMs(b.slot) > now() + 3600000 && await claimSlot(b.mentorId, b.slot, b.id)) { b.status = 'await'; msg = 'manually booked after matching UPI ' + b.utr + ' (' + b.proof + ')'; } else { b.alts = (await altChoicesFor(b.mentorId)).slice(0, 4).map(x => x.key); b.status = 'repick'; msg = 'payment verified (UPI ' + b.utr + '); original slot was taken, so the student was sent ' + b.alts.length + ' new slots to pick from'; } }
        else return err(400, 'Unknown action');
        await store.put('booking', b.id, b); await audit('admin', b.id + ' ' + msg);
        return ok({ done: true, msg });
      }
      return err(404, 'Not found');
    }
    return err(404, 'Not found');
  }

  return {
    async handle(method, path, body, token, ip) {
      await ensureSeed();
      try { return await route(method, path, body, token, ip); }
      catch (e) { return { status: 500, data: { error: 'Something went wrong. Please try again.' } }; }
    }
  };
}

// ---------- Gemini (server side only; the key never reaches the browser) ----------
export function geminiClient(apiKey, model) {
  if (!apiKey) return null;
  model = model || 'gemini-3.1-flash-lite';
  const ids = PATHS.map(p => p.id + ' (' + p.name + ')').join(', ');
  const sys = 'You are the friendly AI career guide on an Indian mentoring platform for law students. ' +
    'Read the student\'s question and reply ONLY with JSON: {"category": one of [' + PATHS.map(p => '"' + p.id + '"').join(', ') + '], "answer": string}. ' +
    'Categories: ' + ids + '. "answer" is 2 to 4 short sentences in simple English: acknowledge their situation, give one or two practical pointers, and say what a mentor in that category can help with. ' +
    'Do not give legal advice on a specific case, do not promise results, no markdown. If the question is unrelated to law careers, use "counsel" and gently steer back.';
  async function ask(m, q) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) + ':generateContent', {
        method: 'POST', signal: ctl.signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: 'user', parts: [{ text: q }] }], generationConfig: { temperature: 0.4, maxOutputTokens: 1024, responseMimeType: 'application/json' } })
      });
      if (!r.ok) return { status: r.status };
      const j = await r.json();
      const txt = (((j.candidates || [])[0] || {}).content || {}).parts?.map(p => p.text || '').join('') || '';
      const mm = txt.match(/\{[\s\S]*\}/); if (!mm) return { status: 502 };
      return { data: JSON.parse(mm[0]) };
    } finally { clearTimeout(t); }
  }
  return async function (q) {
    let r = await ask(model, q);
    // If the configured model name is retired or unknown, retry once with Google's rolling alias.
    if (!r.data && (r.status === 404 || r.status === 400) && model !== 'gemini-flash-lite-latest') r = await ask('gemini-flash-lite-latest', q);
    return r.data || null;
  };
}
