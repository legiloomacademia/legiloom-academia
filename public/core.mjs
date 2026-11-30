// Shared demo core: the Cloudflare Pages Function runs it with D1.
// The page imports only its constants and form checks.

// ---------- career paths ----------
// avail = has mentors / bookable. Corporate opens when the admin launches it or registers a mentor in it.
// "other" is the "Something else" request form.
export const PATHS = [
  { id: 'research', name: 'Research & Publication', blurb: 'Free paper guidance, plagiarism & AI check', avail: true, free: true },
  { id: 'judiciary', name: 'Judiciary', blurb: 'Civil judge, APO & state exams', avail: true },
  { id: 'litigation', name: 'Litigation', blurb: 'Court practice & chambers', avail: true },
  { id: 'cs', name: 'Company Secretary', blurb: 'CS exams & corporate roles', avail: true },
  { id: 'clat', name: 'CLAT Doubts', blurb: 'CLAT UG / PG prep & NLU choices', avail: true },
  { id: 'moot', name: 'Moot Court', blurb: 'Memorials, research & oral rounds', avail: true },
  { id: 'adr', name: 'ADR Guidance', blurb: 'Arbitration, mediation & negotiation', avail: true },
  { id: 'internship', name: 'Internships', blurb: 'Finding, applying & making the most', avail: true },
  { id: 'counsel', name: 'Career Counselling', blurb: 'Not sure yet? Start here', avail: true },
  { id: 'corporate', name: 'Corporate Law', blurb: 'Law firms & in-house', avail: false },
  { id: 'other', name: 'Something else', blurb: "Need help that isn't listed? Tell us", avail: false, other: true }
];
// Features the owner can grant to team members (and to mentors if needed).
// Mentor registration, team & access, and settings are owner-only and can never be granted.
export const PERMS = [
  ['bookings', 'Bookings & sessions'], ['transactions', 'Transactions & payments'], ['research', 'Research desk (publications)'],
  ['feedback', 'Feedback forms'], ['requests', 'Requests & demand'], ['payouts', 'Mentor payouts'], ['alerts', 'Mentor alerts']
];
const PERM_IDS = PERMS.map(p => p[0]);
// Session fees are set per mentor (10-min and 20-min); the student pays only the mentor's fee, no platform fee.
// waGroup: the public WhatsApp help group invite link shown on the site (admin sets it in Settings).
const DEFAULT_SETTINGS = { checkFee: 149, removeFee: 499, declineLimit: 3, autoPause: true, waGroup: 'https://chat.whatsapp.com/DemoLinkLegiloom2026' };
export const DURATIONS = [10, 20];
export const REPLY_HOURS = 12;   // mentors confirm a request within this many hours

// ---------- form validation (shared by the site and the server, so both apply the same rules) ----------
export const DEGREES = ['BA LLB', 'BBA LLB', 'B.Com LLB', 'LLB (3-year)', 'LLM', 'Class 12 / CLAT aspirant', 'Other'];
export const SEMS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Graduated', 'Not applicable'];
export const LANGS = ['English', 'Hindi', 'Marathi', 'Other'];
export const PTYPES = ['Journal article', 'Seminar paper', 'Dissertation / thesis chapter', 'Conference paper', 'Other'];
const EMAIL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._%+-]{0,62}[A-Za-z0-9_%+-])?@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;
const NAME_RE = /^\p{L}[\p{L}\p{M} .'-]{1,59}$/u;
const txt = v => String(v == null ? '' : v).trim();
const wordCount = s => (txt(s).match(/\p{L}{2,}/gu) || []).length;
// "Real" text: long enough, enough real words, not one key held down (stops entries like "jsjksjsyj .")
function sensible(s, minChars, minWords) { const t = txt(s); return t.length >= minChars && wordCount(t) >= minWords && !/(.)\1{4,}/.test(t) && /[aeiouy]/i.test(t); }
export function validEmail(s) { const t = txt(s); return t.length <= 120 && EMAIL_RE.test(t) && !/\.\./.test(t); }
export function validName(s) { const t = txt(s).replace(/\s+/g, ' '); return NAME_RE.test(t) && (t.match(/\p{L}/gu) || []).length >= 2; }
function validPhone(s) { const d = String(s || '').replace(/\D/g, ''); return /^[6-9]\d{9}$/.test(d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d); }
const MSG = {
  name: 'Enter your full name using letters only (at least 2 letters).',
  phone: 'Enter a valid 10-digit Indian mobile number starting with 6, 7, 8 or 9.',
  email: 'Enter a valid email address, for example name@gmail.com. We send your confirmation and meeting link here.',
  college: 'Enter the name of your college or school (at least 3 letters).',
  degree: 'Choose your degree.', sem: 'Choose your current semester.', lang: 'Choose a language for the call.',
  doubt: 'Describe your doubt in at least one clear sentence (20+ characters, 4+ words).',
  challenge: 'Keep this under 600 characters.',
  duration: 'Choose a 10-minute or 20-minute session.',
  title: 'Enter the full title of your paper (at least 10 characters, 3 words).',
  ptype: 'Choose the type of paper.', note: 'Describe what you need in at least one clear sentence (15+ characters, 4+ words).',
  price: 'Choose what you are ready to pay for a session.'
};
// Returns { field: message } for every field that fails. Empty object = all good.
export function validateForm(kind, f) {
  f = f || {}; const e = {};
  const need = (k, ok) => { if (!ok) e[k] = MSG[k]; };
  need('name', validName(f.name));
  need('phone', validPhone(f.phone));
  need('email', validEmail(f.email));
  if (kind === 'booking') {
    need('college', sensible(f.college, 3, 1));
    need('degree', DEGREES.includes(f.degree));
    need('sem', SEMS.includes(String(f.sem)));
    need('lang', LANGS.includes(f.lang));
    need('doubt', sensible(f.doubt, 20, 4) && txt(f.doubt).length <= 600);
    if (txt(f.challenge).length > 600) e.challenge = MSG.challenge;
    need('duration', DURATIONS.includes(Number(f.duration)));
  } else if (kind === 'research') {
    need('college', sensible(f.college, 3, 1));
    need('title', sensible(f.title, 10, 3) && txt(f.title).length <= 200);
    need('ptype', PTYPES.includes(f.ptype));
  } else if (kind === 'other') {
    need('note', sensible(f.note, 15, 4) && txt(f.note).length <= 800);
    need('price', !!txt(f.price));
  } else if (kind === 'interest') {
    delete e.name; // the coming-soon form asks only for contact details
    need('price', !!txt(f.price));
  }
  return e;
}

// Descriptive fallback answers (used if Gemini is unavailable)
const SUGG = {
  research: { summary: 'Writing a strong research paper is less about length and more about a sharp research question, a clear structure and honest, well-cited sources. Most students struggle with narrowing the topic, organising the literature review and making sure the final draft is original and properly referenced.', steps: ['Narrow your topic into one specific research question you can answer in the word limit.', 'Build a literature review from SCC Online, Manupatra, JSTOR and recent law-review articles; note gaps others have missed.', 'Follow one citation style (OSCOLA or Bluebook) consistently from the first draft.', 'Run a plagiarism and AI-content check before submitting to a journal or your college.'], mentor: 'A research mentor can help you shape the question, review your structure and suggest suitable journals (UGC-CARE, Scopus-indexed or student law reviews). This guidance session is free.' },
  judiciary: { summary: 'Judiciary exams (Civil Judge / JMFC, APO) test substantive and procedural law, local laws and language papers, and each state runs its own exam with a different pattern. Success usually comes from choosing a target state early, mastering bare acts and practising answer and judgment writing regularly.', steps: ['Pick one or two target states and study their previous papers and syllabus.', 'Read the bare acts first (BNS, BNSS, BSA, CPC and the Contract Act) before moving to commentaries; the BNS, BNSS and BSA replaced the IPC, CrPC and Evidence Act from 1 July 2024.', 'Write at least two mains answers a week and get them reviewed.', 'Keep a revision timetable that fits around your semester exams.'], mentor: 'A judiciary mentor can help you choose the right state, build a prelims-to-mains plan and review your answer writing.' },
  litigation: { summary: 'Starting in litigation means choosing the right court and senior, building drafting skills early and using internships to learn how practice really works. The first two years are about learning procedure, client handling and court craft, and income usually grows steadily after that.', steps: ['Decide between district courts, High Court or tribunals based on the practice area you enjoy.', 'Practise drafting plaints, written statements, bail applications and notices.', 'Intern with two or three chambers to compare working styles before you join.', 'Plan your enrolment with the Bar Council and the AIBE timeline.'], mentor: 'A litigation mentor can tell you what the first year really looks like and help you approach chambers with confidence.' },
  cs: { summary: 'The Company Secretary route runs through ICSI exam levels (CSEET, Executive and Professional) and can be done alongside a law degree, which strengthens your profile for corporate and compliance roles. Planning attempts around semester exams is the key challenge.', steps: ['Register for CSEET or claim exemption if you are eligible as a graduate.', 'Map overlapping subjects such as company law and securities law with your LLB syllabus.', 'Plan Executive and Professional attempts so they do not clash with final-year exams.', 'Complete practical training to make your CS profile job-ready.'], mentor: 'A CS mentor can help you plan your attempts and explain the corporate secretarial and compliance roles it opens up.' },
  clat: { summary: 'CLAT rewards consistent reading, logical reasoning and smart mock-test analysis more than memorisation. Most top scorers focus on comprehension-based legal and current-affairs passages, steady accuracy, and a clear plan for choosing between NLUs.', steps: ['Read a quality newspaper daily and summarise two editorials.', 'Take one full mock a week and spend more time analysing it than taking it.', 'Build speed in the legal reasoning and logical reasoning sections with passage practice.', 'Shortlist NLUs based on fees, location and placement record before counselling.'], mentor: 'A CLAT mentor can review your mock-test strategy and help you choose the right NLUs and backup options.' },
  moot: { summary: 'Moot courts build research, drafting and advocacy skills that recruiters value highly. A winning moot comes from deep research on the problem, a tightly structured memorial, and oral rounds where you stay calm and answer the bench directly.', steps: ['Break the moot problem into issues and research each one from primary sources first.', 'Draft the memorial with clear headings, a summary of arguments and consistent citations.', 'Rehearse oral rounds with teammates acting as judges and asking tough questions.', 'Prepare a short list of authorities you can cite confidently from memory.'], mentor: 'A moot court coach can review your memorial and run mock oral rounds to build your confidence.' },
  adr: { summary: 'Alternative Dispute Resolution covers arbitration, mediation, conciliation and negotiation, and it is one of the fastest-growing areas in Indian legal practice. A career in ADR usually starts with strong contract and commercial-law basics, ADR competitions and recognised certification courses.', steps: ['Learn the Arbitration and Conciliation Act, 1996 and the Mediation Act, 2023.', 'Take part in negotiation, mediation or arbitration competitions to build practical skills.', 'Consider certification courses from recognised institutions after graduation.', 'Intern with arbitration chambers, law firms or ADR centres.'], mentor: 'An ADR mentor can explain career paths in arbitration and mediation and help you prepare for competitions and internships.' },
  internship: { summary: 'Good internships come from clear goals, a sharp CV and well-timed applications, not just from contacts. Each internship should teach you a specific skill, and how you perform there often decides your next opportunity or even a job offer.', steps: ['Decide what you want to learn this year: litigation, corporate, policy or research.', 'Write a one-page CV and a short, personalised cover email for each application.', 'Apply two to three months in advance, especially for law firms and senior chambers.', 'Keep a record of the work you did so you can talk about it in future interviews.'], mentor: 'An internship mentor can review your CV and emails and suggest where to apply for your goals.' },
  counsel: { summary: 'It is completely normal to feel unsure about which direction to take. The best decisions come from understanding your interests, your strengths and what each path actually involves day to day: judiciary, litigation, corporate law, research, CS or policy work.', steps: ['Write down which subjects and internship tasks you enjoyed most and least.', 'Talk to at least one person working in each path you are considering.', 'Try short internships in two different areas before deciding.', 'Set a decision point, for example by the end of this semester.'], mentor: 'A career counsellor can map your interests and strengths against these paths so you leave with a clear direction.' },
  corporate: { summary: 'Corporate law roles at law firms or in-house teams lean on contracts, transactions, compliance and strong drafting skills. Firm internships, a good academic record and commercial awareness matter most for getting in.', steps: ['Strengthen your contract, company and securities law basics.', 'Follow deal news and learn how M&A and funding transactions are structured.', 'Apply for law-firm internships early and prepare for interviews.', 'Build drafting skills with agreements and due-diligence reports.'], mentor: 'Corporate law mentors are coming soon. Leave your details and we will message you when they join.' },
  other: { summary: 'Your question covers an area we do not have dedicated mentors for yet, but we may still be able to help. Tell us exactly what you need and what you would be comfortable paying for a session, and our team will try to arrange the right expert.', steps: ['Describe your goal and what help you need in a few lines.', 'Mention any deadlines, such as an application or exam date.', 'Tell us the session fee you are comfortable with.', 'We will contact you once we find a suitable mentor.'], mentor: 'Fill in the short "Something else" request form and our team will get back to you.' }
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
export function slotLabel(key) { if (!key) return 'Not set'; const p = istParts(slotMs(key)); return DOW[p.dow] + ' ' + p.d + ' ' + MON[p.m] + ', ' + hourLabel(p.h); }
function nextDays(now, n, from) { const out = []; for (let i = from; i < from + n; i++) { const p = istParts(now + i * DAY); out.push({ key: dateKey(p), dow: p.dow, label: p.d + ' ' + MON[p.m], dowLabel: DOW[p.dow] }); } return out; }
function stamp(ms) { const p = istParts(ms); return p.d + ' ' + MON[p.m] + ', ' + pad(p.h) + ':' + pad(new Date(ms + IST).getUTCMinutes()); }
function monthStart(ms) { const p = istParts(ms); return Date.UTC(p.y, p.m, 1) - IST; }
function weekStart(ms) { const p = istParts(ms); const back = (p.dow + 6) % 7; return Date.UTC(p.y, p.m, p.d - back) - IST; }
function weekKey(ms) { return dateKey(istParts(weekStart(ms))); }
function weekLabel(wk) { const [y, m, d] = wk.split('-').map(Number); const s = Date.UTC(y, m - 1, d) - IST; const e = s + 6 * DAY; const a = istParts(s), b = istParts(e); return a.d + ' ' + MON[a.m] + ' – ' + b.d + ' ' + MON[b.m]; }

// ---------- misc helpers ----------
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function normPhone(s) { const d = String(s || '').replace(/\D/g, ''); const t = d.slice(-10); return /^[6-9]\d{9}$/.test(t) ? t : null; }
export function showPhone(t) { return t ? '+91 ' + t.slice(0, 5) + ' ' + t.slice(5) : 'Not given'; }
function rnd(n, chars) { chars = chars || 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'; const a = new Uint8Array(n); crypto.getRandomValues(a); let s = ''; for (let i = 0; i < n; i++) s += chars[a[i] % chars.length]; return s; }
function digits(n) { return rnd(n, '0123456789'); }
function clean(s, max) { return String(s == null ? '' : s).replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, max || 300); }
function num(v, lo, hi) { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; }
// Hide phone numbers and emails typed into chat, so contact details never leak.
export function maskContact(t) {
  return String(t).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email hidden]').replace(/\+?\d[\d\s().-]{6,}\d/g, m => (m.replace(/\D/g, '').length >= 8 ? '[number hidden]' : m));
}
// A mentor's 10-min and 20-min fees (₹). 0 = free. Research mentors are free unless the admin sets a fee.
export function mentorFees(m) {
  const f = (m && m.fees) || {}; const d = m && m.cat === 'research' ? [0, 0] : [199, 349];
  return { p10: Number.isFinite(f.p10) ? f.p10 : d[0], p20: Number.isFinite(f.p20) ? f.p20 : d[1] };
}
function maskAcc(a) { a = String(a || ''); return a.length > 4 ? '•••• ' + a.slice(-4) : a; }
function classify(q) {
  const s = q.toLowerCase();
  if (/research|paper|publication|publish|journal|plagiar|thesis|dissertation|article|scopus|ugc.?care|citation/.test(s)) return 'research';
  if (/\bclat\b|\bnlu|ailet|entrance exam|law entrance/.test(s)) return 'clat';
  if (/\bmoot|memorial|oral round/.test(s)) return 'moot';
  if (/\badr\b|arbitrat|mediat|negotiat|conciliat/.test(s)) return 'adr';
  if (/internship|\bintern\b|interning/.test(s)) return 'internship';
  if (/\bcs\b|company secretary|icsi/.test(s)) return 'cs';
  if (/judiciary|judge|jmfc|\bapo\b|pcs.?j/.test(s)) return 'judiciary';
  if (/corporate|law firm|m&a|in-house|transaction/.test(s)) return 'corporate';
  if (/abroad|llm in|masters|\buk\b|\busa\b|canada|foreign|aibe|civil services|upsc/.test(s)) return 'other';
  if (/litigat|court|practice|chamber|advocate|bail/.test(s)) return 'litigation';
  return 'counsel';
}
// Tiny one-page PDF (ASCII text) so the demo has real files to download.
function makePdf(title, lines) {
  const esc = s => String(s).replace(/[\\()]/g, m => '\\' + m);
  let y = 780; let c = 'BT /F1 18 Tf 60 ' + y + ' Td (' + esc(title) + ') Tj ET\n'; y -= 34;
  for (const l of lines) { c += 'BT /F1 11 Tf 60 ' + y + ' Td (' + esc(l) + ') Tj ET\n'; y -= 18; }
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>', '<< /Length ' + c.length + ' >>\nstream\n' + c + 'endstream', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const x = pdf.length;
  pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF';
  return btoa(pdf);
}

// ---------- seed data ----------
const MENTORS = [
  { id: 'm1', fees: { p10: 199, p20: 349 }, cat: 'judiciary', name: 'Adv. Meera Kulkarni', role: 'Judiciary exam mentor', about: 'Helps students pick a state and build a prelims-to-mains plan they can keep up with.', exp: '6 yrs experience', langs: 'English · Marathi', phone: '9876543210', email: 'meera.kulkarni@example.com', payout: { method: 'upi', upi: 'meera.kulkarni@okaxis' } },
  { id: 'm2', fees: { p10: 149, p20: 279 }, cat: 'judiciary', name: 'Rohan Deshpande', role: 'Judiciary aspirant coach', about: 'Focuses on answer writing, judgment writing practice and revision schedules.', exp: '4 yrs experience', langs: 'English · Hindi', phone: '9876543211', email: 'rohan.deshpande@example.com', payout: { method: 'bank', holder: 'Rohan Deshpande', acc: '50100234567812', ifsc: 'HDFC0001234', bank: 'HDFC Bank' } },
  { id: 'm3', fees: { p10: 249, p20: 449 }, cat: 'litigation', name: 'Adv. Sana Qureshi', role: 'Practising advocate, civil courts', about: 'Talks you through choosing a court and senior, and what the first year of practice is really like.', exp: '8 yrs experience', langs: 'English · Hindi', phone: '9876543212', email: 'sana.qureshi@example.com', payout: { method: 'upi', upi: 'sanaq@okicici' } },
  { id: 'm4', fees: { p10: 199, p20: 349 }, cat: 'litigation', name: 'Adv. Vikram Patil', role: 'Practising advocate, criminal side', about: 'Internship strategy, drafting basics and how to get noticed in chambers.', exp: '5 yrs experience', langs: 'English · Marathi', phone: '9876543213', email: 'vikram.patil@example.com', payout: { method: 'bank', holder: 'Vikram Patil', acc: '30987654321', ifsc: 'SBIN0004567', bank: 'State Bank of India' } },
  { id: 'm5', fees: { p10: 199, p20: 349 }, cat: 'cs', name: 'CS Ananya Joshi', role: 'Company Secretary', about: 'Planning CS levels with a law degree and what corporate secretarial roles involve.', exp: '7 yrs experience', langs: 'English · Hindi', phone: '9876543214', email: 'ananya.joshi@example.com', payout: { method: 'upi', upi: 'ananya.cs@oksbi' } },
  { id: 'm6', fees: { p10: 149, p20: 249 }, cat: 'counsel', name: 'Priya Nair', role: 'Career counsellor for law students', about: 'For when you can’t decide: maps your interests to paths and next steps.', exp: '9 yrs experience', langs: 'English · Hindi · Marathi', phone: '9876543215', email: 'priya.nair@example.com', payout: { method: 'upi', upi: 'priyanair@okhdfcbank' } },
  { id: 'm7', fees: { p10: 0, p20: 0 }, cat: 'research', name: 'Dr. Kavita Rao', role: 'Research & publication mentor', about: 'Assistant professor of law with 20+ papers in UGC-CARE and Scopus journals. Helps you shape a topic, structure the paper and choose where to publish.', exp: '11 yrs experience', langs: 'English · Hindi', phone: '9876543216', email: 'kavita.rao@example.com', payout: { method: 'upi', upi: 'drkavita@okaxis' } },
  { id: 'm8', fees: { p10: 0, p20: 0 }, cat: 'research', name: 'Dr. Arvind Menon', role: 'Legal research methods mentor', about: 'Guides dissertations and seminar papers: research questions, citations (OSCOLA / Bluebook) and avoiding plagiarism.', exp: '8 yrs experience', langs: 'English · Hindi', phone: '9876543217', email: 'arvind.menon@example.com', payout: { method: 'bank', holder: 'Arvind Menon', acc: '11223344556', ifsc: 'ICIC0002211', bank: 'ICICI Bank' } },
  { id: 'm9', fees: { p10: 249, p20: 449 }, cat: 'clat', name: 'Ritika Sharma', role: 'CLAT mentor, NLSIU alumna', about: 'Breaks down CLAT sections, mock-test strategy and how to choose between NLUs.', exp: '5 yrs experience', langs: 'English · Hindi', phone: '9876543218', email: 'ritika.sharma@example.com', payout: { method: 'upi', upi: 'ritika.clat@okicici' } },
  { id: 'm10', fees: { p10: 199, p20: 349 }, cat: 'moot', name: 'Adv. Karan Mehta', role: 'Moot court coach', about: 'National moot winner who helps with memorial drafting, research and oral-round confidence.', exp: '6 yrs experience', langs: 'English · Hindi', phone: '9876543219', email: 'karan.mehta@example.com', payout: { method: 'upi', upi: 'karanmehta@oksbi' } },
  { id: 'm11', fees: { p10: 299, p20: 499 }, cat: 'adr', name: 'Adv. Nandini Iyer', role: 'Arbitrator & accredited mediator', about: 'Explains careers in arbitration and mediation, ADR competitions and certification courses.', exp: '10 yrs experience', langs: 'English · Hindi', phone: '9876543220', email: 'nandini.iyer@example.com', payout: { method: 'bank', holder: 'Nandini Iyer', acc: '60543219876', ifsc: 'UTIB0003344', bank: 'Axis Bank' } },
  { id: 'm12', fees: { p10: 149, p20: 249 }, cat: 'internship', name: 'Aditi Bose', role: 'Internship & placements mentor', about: 'Helps you find the right internships, write cold emails and CVs, and turn internships into offers.', exp: '7 yrs experience', langs: 'English · Hindi · Marathi', phone: '9876543221', email: 'aditi.bose@example.com', payout: { method: 'upi', upi: 'aditibose@okhdfcbank' } }
];
const STAFF = [
  { id: 's1', name: 'Rahul Verma', title: 'Operations', phone: '9000000101', email: 'rahul.verma@example.com', perms: ['bookings', 'transactions', 'feedback', 'requests'] },
  { id: 's2', name: 'Sneha Pillai', title: 'Publications desk', phone: '9000000102', email: 'sneha.pillai@example.com', perms: ['research', 'feedback'] }
];
function defaultAvail() { const a = []; [1, 2, 3, 4, 5].forEach(d => [10, 12, 17, 19].forEach(h => a.push(d + '-' + h))); [10, 12, 15].forEach(h => a.push('6-' + h)); [12, 17].forEach(h => a.push('0-' + h)); return a; }

// status: await = waiting for mentor reply, confirmed, repick = student choosing a new time, done = completed
// done rows: v = 'both' (admin verified with mentor and student) | 'mentor' (only mentor marked held) ; fb = feedback rating
const SEED = {
  m1: [['Aarav Mehta', '9822014821', 'ILS Law College, Pune', 'BA LLB', '7', 'Marathi', 'Which state judiciary exam should I target first, and can I prepare in final year?', 'Planning a timetable around internships.', 'await'],
    ['Sneha Kulkarni', '9890211457', 'Symbiosis Law School, Pune', 'BBA LLB', '9', 'English', 'My mains answers run too long. How do I structure them within the word limit?', 'Time management in the exam hall.', 'await'],
    ['Kabir Shah', '9923077731', 'DES Law College, Pune', 'LLB (3-year)', '5', 'Hindi', 'How many months do I need for prelims if I start now?', 'I work part-time in the evenings.', 'confirmed'],
    ['Pooja Deshmukh', '9767341208', 'Government Law College, Mumbai', 'BA LLB', '10', 'Marathi', 'Is coaching necessary for the Maharashtra judiciary, or can I self-study?', 'Limited budget for coaching.', 'done', 'both', 5, 2],
    ['Rahul Jadhav', '9579023316', 'Dr. Ambedkar College of Law, Nagpur', 'LLB (3-year)', 'Graduated', 'Hindi', 'I cleared prelims once but failed mains. What should I change?', 'Low confidence after the last attempt.', 'done', 'both', 4, 9]],
  m2: [['Ishita Patel', '9011033317', 'Symbiosis Law School, Pune', 'BBA LLB', '8', 'English', 'How do I practise judgment writing on my own?', 'No one to check my answers.', 'repick'],
    ['Aditya Rane', '9860745521', 'ILS Law College, Pune', 'BA LLB', '6', 'Marathi', 'Which bare acts should I start with for judiciary preparation?', 'Feeling overwhelmed by the syllabus.', 'await'],
    ['Nikita Joshi', '9822576190', 'MNLU Mumbai', 'BA LLB', '8', 'English', 'Can you review my revision timetable for the next six months?', 'Balancing moot court and preparation.', 'confirmed'],
    ['Omkar Pawar', '8806132479', 'Bharati Vidyapeeth New Law College, Pune', 'LLB (3-year)', '6', 'Marathi', 'How important is the language paper and how do I prepare for it?', 'Weak in English translation.', 'done', 'mentor', 0, 3]],
  m3: [['Zoya Khan', '9819460238', 'Government Law College, Mumbai', 'BA LLB', '9', 'Hindi', 'Should I join a senior in the district court or the High Court first?', 'Unsure how to approach chambers.', 'await'],
    ['Arjun Nair', '9004581736', 'ILS Law College, Pune', 'BA LLB', '10', 'English', 'What does a junior advocate earn in the first two years, realistically?', 'Family expects me to be independent soon.', 'await'],
    ['Fatima Shaikh', '9930127645', 'Siddharth College of Law, Mumbai', 'LLB (3-year)', 'Graduated', 'Hindi', 'How do I build drafting skills before I start practice?', 'Never drafted a plaint on my own.', 'confirmed'],
    ['Varun Bhosale', '9763820415', 'DES Law College, Pune', 'BA LLB', '10', 'Marathi', 'How do I get enrolled with the Bar Council and what comes next?', 'Confused about AIBE timing.', 'done', 'both', 5, 4]],
  m4: [['Siddharth Gaikwad', '9890645123', 'ILS Law College, Pune', 'BA LLB', '8', 'Marathi', 'How do I get my first internship on the criminal side?', 'No contacts in chambers.', 'await'],
    ['Tanvi Kadam', '9545012876', 'MNLU Nagpur', 'BA LLB', '7', 'Marathi', 'What should I observe during trial-court internships to learn the most?', 'Interns are often given only filing work.', 'repick'],
    ['Yash Chavan', '9823390214', 'Symbiosis Law School, Pune', 'BBA LLB', '10', 'English', 'Is criminal practice viable without a family background in law?', 'First lawyer in my family.', 'confirmed'],
    ['Sneha Rao', '8805062245', 'ILS Law College, Pune', 'BA LLB', '10', 'Marathi', 'How do I prepare for bail matters as a junior?', 'Nervous about speaking in court.', 'done', 'mentor', 4, 2]],
  m5: [['Priya Agarwal', '9821738450', 'Symbiosis Law School, Pune', 'BBA LLB', '6', 'English', 'Can I clear CS Executive alongside my law degree, and in which semester should I start?', 'Worried about exam clashes.', 'await'],
    ['Karan Malhotra', '9930561287', 'NMIMS School of Law, Mumbai', 'BA LLB', '4', 'Hindi', 'What roles do Company Secretaries with a law degree get in companies?', 'Choosing between CS and an LLM.', 'await'],
    ['Shruti Wagh', '9765203398', 'ILS Law College, Pune', 'B.Com LLB', '8', 'Marathi', 'How should I plan CS Professional with final-year exams?', 'Two big exams in the same year.', 'confirmed'],
    ['Meghna Shetty', '9820674519', 'Government Law College, Mumbai', 'BA LLB', '10', 'English', 'Which CS papers overlap most with company law in my degree?', 'Want to save preparation time.', 'done', 'both', 5, 10]],
  m6: [['Ananya Kulkarni', '9881245063', 'ILS Law College, Pune', 'BA LLB', '2', 'Marathi', 'I like law but I am not sure which direction suits me.', 'Everyone around me is preparing for judiciary.', 'await'],
    ['Dev Mishra', '9420318765', 'Dr. Ambedkar College of Law, Nagpur', 'LLB (3-year)', '2', 'Hindi', 'I switched from engineering to law. Is it too late to build a good career?', 'Older than my batchmates.', 'await'],
    ['Sakshi Patil', '9673054281', 'Bharati Vidyapeeth New Law College, Pune', 'BBA LLB', '4', 'Marathi', 'Corporate law or litigation: how do I decide?', 'Internships so far were in both.', 'confirmed'],
    ['Manav Thakur', '9850217346', 'DES Law College, Pune', 'BA LLB', '6', 'Hindi', 'How do I choose internships that help me decide my career?', 'Too many options, no guidance.', 'done', 'both', 4, 3]],
  m7: [['Ayesha Siddiqui', '9819234756', 'Government Law College, Mumbai', 'LLM', '2', 'English', 'Can you review my draft paper on the DPDP Act and suggest UGC-CARE journals?', 'Not sure my research question is narrow enough.', 'await', null, 0, 0, 'Draft - Data protection and privacy after the DPDP Act 2023'],
    ['Rohit Kale', '9763124580', 'ILS Law College, Pune', 'BA LLB', '9', 'Marathi', 'How do I structure a seminar paper on arbitration in consumer disputes?', 'First research paper.', 'confirmed', null, 0, 0, 'Outline - Arbitrability of consumer disputes'],
    ['Neha Bhatt', '9930456712', 'NMIMS School of Law, Mumbai', 'BA LLB', '8', 'Hindi', 'Which citation style should I use for a law journal submission?', 'Mixed OSCOLA and Bluebook in my draft.', 'done', 'both', 5, 3]],
  m8: [['Shreyas Pande', '9881023467', 'Symbiosis Law School, Pune', 'BBA LLB', '10', 'English', 'Help me frame research questions for my dissertation on climate litigation.', 'Too broad a topic.', 'await'],
    ['Farhan Ali', '9004237816', 'Siddharth College of Law, Mumbai', 'LLB (3-year)', '6', 'Hindi', 'How do I avoid plagiarism while paraphrasing judgments?', 'Worried about similarity scores.', 'done', 'mentor', 0, 2]],
  m9: [['Isha Gupta', '9820345671', 'Class 12, Pune', 'Other', 'Graduated', 'English', 'I am scoring 70 in CLAT mocks. How do I reach 95+ in four months?', 'Weak in logical reasoning.', 'await'],
    ['Aryan Singh', '9823456102', 'Class 12, Nagpur', 'Other', 'Graduated', 'Hindi', 'NLU Jodhpur or NLU Bhopal: which should I choose?', 'Confused about fees and placements.', 'confirmed'],
    ['Mehak Arora', '9765012394', 'Class 12, Mumbai', 'Other', 'Graduated', 'English', 'How should I read newspapers for the current affairs section?', 'Too much content to cover.', 'done', 'both', 5, 5]],
  m10: [['Kunal Desai', '9890123457', 'ILS Law College, Pune', 'BA LLB', '5', 'Marathi', 'Our team qualified for a national moot. How do we structure the memorial?', 'First national moot.', 'await'],
    ['Riya Menon', '9930785412', 'Government Law College, Mumbai', 'BA LLB', '7', 'English', 'I freeze during oral rounds when judges interrupt. How do I prepare?', 'Stage fear.', 'confirmed'],
    ['Tejas Kulkarni', '9822456013', 'DES Law College, Pune', 'BA LLB', '6', 'Marathi', 'How do I research international law moot problems efficiently?', 'Limited database access.', 'done', 'both', 4, 8]],
  m11: [['Anjali Rao', '9819567023', 'Symbiosis Law School, Pune', 'BBA LLB', '9', 'English', 'Is arbitration a good career for freshers in India?', 'Unsure where to start.', 'await'],
    ['Vivek Shinde', '9763456120', 'MNLU Mumbai', 'BA LLB', '8', 'Marathi', 'Which mediation certification is worth doing as a student?', 'Many paid courses online.', 'confirmed']],
  m12: [['Pallavi Joshi', '9881567234', 'Bharati Vidyapeeth New Law College, Pune', 'BA LLB', '4', 'Marathi', 'How do I get a law-firm internship without contacts?', 'Applied to 20 places, no reply.', 'await'],
    ['Nitin Yadav', '9930234561', 'Dr. Ambedkar College of Law, Nagpur', 'LLB (3-year)', '4', 'Hindi', 'Can you review my CV and cold email for internships?', 'CV feels empty.', 'confirmed'],
    ['Simran Kaur', '9820567812', 'NMIMS School of Law, Mumbai', 'BA LLB', '6', 'English', 'How do I turn my current internship into a job offer?', 'Final year next year.', 'done', 'both', 5, 2]]
};
const SEED_ADMIN = [
  ['m3', 'Neha Iyer', '9765411190', 'Government Law College, Mumbai', 'BA LLB', '9', 'English', 'Should I specialise early in civil or criminal practice?', 'Unsure which side suits me.', 'failed', 'none'],
  ['m6', 'Riya Das', '9850055604', 'Bharati Vidyapeeth New Law College, Pune', 'BBA LLB', '4', 'Hindi', 'Family wants judiciary, but I enjoy research. What should I do?', 'Pressure at home.', 'pending', 'none'],
  ['m5', 'Harsh Vora', '9819023476', 'NMIMS School of Law, Mumbai', 'BA LLB', '6', 'Hindi', 'Is CS worth it if I want to work in a law firm?', 'Not sure about the time commitment.', 'failed', 'none'],
  ['m4', 'Rohit More', '9604127358', 'ILS Law College, Pune', 'BA LLB', '9', 'Marathi', 'How do I approach a criminal lawyer for a junior position?', 'No references.', 'refunded', 'cancelled']
];
const FB_TEXT = { 5: ['Very practical advice. I finally have a clear plan.', 'Exactly what I needed. The mentor was patient and specific.', 'Worth every minute. Got a list of next steps.'], 4: ['Helpful session, would have liked a little more time.', 'Good guidance, clear answers to my doubts.'] };
const SEED_INTEREST = [
  ['corporate', '9930217465', 'nikhil.a@example.com', '₹299', 'Getting into a tier-1 law firm', 'Nikhil Agarwal'],
  ['corporate', '9821456037', 'sana.m@example.com', '₹499 or more', 'In-house counsel roles', 'Sana Mirza'],
  ['other', '9822130457', 'aditi.s@example.com', '₹500', 'Guidance for an LLM in the UK and the Chevening scholarship', 'Aditi Sharma'],
  ['other', '9890374512', 'rohan.k@example.com', '₹299', 'AIBE preparation strategy and important bare acts', 'Rohan Khanna'],
  ['other', '9767203148', 'meera.p@example.com', '₹199', 'Legal content writing as a part-time career', 'Meera Pillai']
];
const SEED_RESEARCH = [
  ['Ayesha Siddiqui', '9819234756', 'Government Law College, Mumbai', 'Data protection and the right to privacy after the DPDP Act, 2023', 'Journal article', 'check', 'done', 60, { plag: 8, ai: 4, summary: 'Similarity is low (8%) and mostly from properly quoted statutory text. AI-generated content indicator is 4%, within acceptable limits. Two paragraphs in section 3 need clearer citation of the Puttaswamy judgment. Ready for journal submission after these fixes.' }, 's2'],
  ['Nikhil Joshi', '9822345670', 'ILS Law College, Pune', 'Arbitrability of consumer disputes in India', 'Seminar paper', 'remove', 'review', 18, null, 's2'],
  ['Shreya Kulkarni', '9890567342', 'Symbiosis Law School, Pune', 'Climate litigation and Article 21: a comparative study', 'Dissertation chapter', 'check', 'received', 8, null, null],
  ['Imran Shaikh', '9763890124', 'Siddharth College of Law, Mumbai', 'Bail jurisprudence after Satender Kumar Antil', 'Journal article', 'check', 'received', 51, null, null]
];
const SEED_VERSION = 8;   // bump when the sample data changes: the site reloads it once on next start
const DEMAND_BASE = { corporate: { count: 15, price: '₹299' } };

function seedAll(now) {
  const avail = new Set(defaultAvail());
  const used = {};
  const take = (mid, fromDay) => {
    used[mid] = used[mid] || new Set();
    for (let d = fromDay; d < 12; d++) {
      const p = istParts(now + d * DAY); const dk = dateKey(p);
      for (const h of HOURS) { const k = slotKey(dk, h); if (avail.has(p.dow + '-' + h) && slotMs(k) >= now + DAY + 3600000 && !used[mid].has(k)) { used[mid].add(k); return k; } }
    }
    return slotKey(dateKey(istParts(now + 9 * DAY)), 12);
  };
  const past = (daysAgo, h) => slotKey(dateKey(istParts(now - daysAgo * DAY)), h);
  const ms = monthStart(now);
  const rows = [], files = [], feedback = [], msgs = [], declog = [];
  let i = 0;
  const cat = id => MENTORS.find(m => m.id === id).cat;
  const fee = (id, dur) => MENTORS.find(m => m.id === id).fees['p' + dur];
  for (const mid of Object.keys(SEED)) {
    SEED[mid].forEach((r, j) => {
      const st = r[8];
      let slot, created, alts = [];
      if (st === 'await') { slot = take(mid, 2 + j); created = now - (2 + i * 37 % 19) * 3600000; }
      else if (st === 'confirmed') { slot = take(mid, 2); created = now - (22 + i % 7) * 3600000; }
      else if (st === 'repick') { slot = take(mid, 2); alts = [take(mid, 3), take(mid, 4)]; created = now - 30 * 3600000; }
      else { const ago = r[11] || 2; slot = past(ago, [10, 12, 17, 19][i % 4]); created = now - (ago + 2) * DAY; }
      const isFree = cat(mid) === 'research'; const dur = i % 2 ? 20 : 10;
      const b = { mentorId: mid, duration: dur, amount: isFree ? 0 : fee(mid, dur), student: r[0], phone: r[1], email: r[0].split(' ')[0].toLowerCase() + '@example.com', college: r[2], degree: r[3], sem: r[4], lang: r[5], doubt: r[6], challenge: r[7], slot, pay: isFree ? 'free' : 'paid', status: st, createdAt: created, alts, pin: digits(4), calls: [] };
      if (st === 'done') { b.mentorMarked = true; b.verify = { mentor: r[9] === 'both', student: r[9] === 'both', at: r[9] === 'both' ? slotMs(slot) + DAY : 0, by: r[9] === 'both' ? 'admin' : '' }; b.verified = r[9] === 'both'; b._fb = r[10]; }
      if (r[12]) b._paper = r[12];
      if (st === 'repick') b._decline = true;
      rows.push(b); i++;
    });
  }
  SEED_ADMIN.forEach((r, j) => {
    const slot = take(r[0], 3);
    rows.push({ mentorId: r[0], duration: 20, amount: fee(r[0], 20), student: r[1], phone: r[2], email: r[1].split(' ')[0].toLowerCase() + '@example.com', college: r[3], degree: r[4], sem: r[5], lang: r[6], doubt: r[7], challenge: r[8], slot, pay: r[9], status: r[10], createdAt: now - (3 + j * 5) * 3600000, alts: [], pin: digits(4), calls: [] });
    used[r[0]].delete(slot);
  });
  rows.sort((a, b) => a.createdAt - b.createdAt);
  rows.forEach((b, n) => {
    b.id = 'BK-' + (1001 + n); b.order = 'order_' + rnd(14); b.pid = (b.pay === 'paid' || b.pay === 'refunded') ? 'pay_' + rnd(14) : ''; b.utr = b.pay === 'free' ? '' : digits(12);
    if (b._paper) { const fid = 'F' + rnd(10); files.push({ id: fid, name: b._paper.replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 60) + '.pdf', mime: 'application/pdf', data: makePdf(b._paper, ['Student: ' + b.student, 'College: ' + b.college, '', 'Abstract (sample draft for the demo).', 'This file shows how a student can attach a paper for mentor review.']), owner: { type: 'booking', id: b.id } }); b.paper = { id: fid, name: files[files.length - 1].name }; }
    if (b._fb) { const t = FB_TEXT[b._fb]; feedback.push({ bookingId: b.id, mentorId: b.mentorId, rating: b._fb, text: t[n % t.length], held: 'yes', at: slotMs(b.slot) + 5 * 3600000 }); }
    if (b._decline) declog.push({ mentorId: b.mentorId, bookingId: b.id, at: Math.max(ms + 3600000, now - 20 * 3600000) });
    delete b._paper; delete b._fb; delete b._decline;
  });
  // one extra decline this month for Vikram (second warning), so alerts have data
  declog.push({ mentorId: 'm4', bookingId: '', at: Math.max(ms + 2 * 3600000, now - 4 * DAY) });
  // sample chat messages on confirmed bookings (contacts are masked)
  const conf = rows.filter(b => b.status === 'confirmed').slice(0, 3);
  conf.forEach((b, k) => {
    msgs.push({ b: b.id, from: 'student', text: ['Hi! Could we also cover how to plan revision around my semester exams?', 'Thank you for accepting. Should I prepare anything before the call?', 'Hello, I have shared my draft outline on the booking. Looking forward to the session.'][k], at: now - (10 - k) * 3600000 });
    msgs.push({ b: b.id, from: 'mentor', text: ['Sure, note down your exam dates and we will build the plan together.', 'Just bring your questions and any notes. See you at the booked time.', 'Got it, I will read it before our call.'][k], at: now - (9 - k) * 3600000 });
  });
  // Showcase rows with fixed IDs for the demo guide (one student, mobile 98000 00001, plus one request for Meera)
  const SC = { student: 'Ananya Verma', phone: '9800000001', email: 'ananya.verma@example.com', college: 'ILS Law College, Pune', degree: 'BA LLB', sem: '8', lang: 'English' };
  const sc = (id, mid, x) => Object.assign({ id, mentorId: mid, duration: x.duration || 20, amount: fee(mid, x.duration || 20) }, SC, { pay: 'paid', alts: [], pin: digits(4), calls: [], order: 'order_' + rnd(14), pid: 'pay_' + rnd(14), utr: digits(12) }, x);
  const b1 = sc('BK-2001', 'm1', { slot: take('m1', 1), status: 'confirmed', createdAt: now - 28 * 3600000, doubt: 'I want to target the Maharashtra judiciary next year. How should I plan my final year?', challenge: 'Balancing internships and preparation.', link: { url: 'https://us05web.zoom.us/j/81234567890?pwd=DemoOnly', at: now - 5 * 3600000 } });
  const b2 = sc('BK-2002', 'm7', { slot: past(1, 17), status: 'done', pay: 'free', pid: '', utr: '', createdAt: now - 4 * DAY, doubt: 'Can you check my research question and suggest journals for my paper on the DPDP Act?', challenge: 'First paper for a journal.', mentorMarked: true, verify: { mentor: true, student: false, at: 0, by: '' }, verified: false,
    review: 'Good topic. Narrow the question to consent notices under section 5 of the DPDP Act, add two recent High Court cases, and use OSCOLA consistently. Try the journals on the UGC-CARE list that publish technology law.' });
  const fid = 'F' + rnd(10);
  files.push({ id: fid, name: 'Draft - Consent notices under the DPDP Act.pdf', mime: 'application/pdf', data: makePdf('Draft - Consent notices under the DPDP Act', ['Student: ' + SC.student, 'College: ' + SC.college, '', 'Abstract (sample draft for the demo).']), owner: { type: 'booking', id: 'BK-2002' } });
  b2.paper = { id: fid, name: files[files.length - 1].name };
  const b3 = sc('BK-2003', 'm3', { duration: 10, slot: take('m3', 2), status: 'repick', createdAt: now - 30 * 3600000, doubt: 'How do I find a senior advocate to join after graduation?', challenge: 'No contacts in court.' });
  b3.alts = [take('m3', 3), take('m3', 4)];
  const b4 = sc('BK-2004', 'm1', { student: 'Rohan Gupta', phone: '9800000002', email: 'rohan.gupta@example.com', college: 'Symbiosis Law School, Pune', degree: 'BBA LLB', sem: '6', lang: 'Hindi', slot: take('m1', 3), status: 'await', createdAt: now - 2 * 3600000, doubt: 'How do I practise judgment writing for the judiciary mains?', challenge: 'No one to check my answers.' });
  rows.push(b1, b2, b3, b4);
  declog.push({ mentorId: 'm3', bookingId: 'BK-2003', at: Math.max(ms + 3600000, now - 26 * 3600000) });
  [['BK-2001', 'student', 'Thank you for accepting, ma\'am. I have my semester timetable ready.', 27], ['BK-2001', 'mentor', 'Good. We will plan your judiciary preparation around it.', 26],
   ['BK-2001', 'student', maskContact('Can I share my number for WhatsApp? It is 98000 00001'), 7], ['BK-2001', 'mentor', 'Let us keep to this chat and the Zoom call. I have added the Zoom link to your booking.', 5],
   ['BK-2002', 'mentor', 'I have read your draft and added my notes to the booking.', 20], ['BK-2002', 'student', 'Thank you, I will revise it this week.', 19],
   ['BK-2003', 'mentor', 'Sorry, I am in court that morning. I have offered two other times.', 25]]
    .forEach(m => msgs.push({ b: m[0], from: m[1], text: m[2], at: now - m[3] * 3600000 }));
  return { bookings: rows, files, feedback, msgs, declog };
}

// ---------- the core ----------
// Sample data and reset exist only when DEMO_MODE is exactly 'true'; missing or unknown means off.
export const demoMode = env => !!env && env.DEMO_MODE === 'true';
// The one reply for a missing or silent database; the cause is only logged.
export const DOWN = { ok: false, db: false, error: 'The service is not available right now.' };
export const isHealth = path => path === '/api/health' || path === '/api/health/';
const MAIL_TICK = { at: 0 };   // shared by every request handled in the same server instance
export function createCore(opts) {
  const store = opts.store;            // { ping, all, get, put, putMany, add, del, clear } async; add = insert only if absent, returns true/false
  const env = opts.env || {};
  const ai = opts.ai || null;          // async (q) => { category, summary, steps, mentor } | null
  const now = () => Date.now();
  const DEMO = demoMode(env);
  // Outside demo mode there is no default owner login and no visible code.
  const ADMIN_EMAIL = (env.ADMIN_EMAIL || (DEMO ? 'admin@demo.in' : '')).toLowerCase();
  const ADMIN_PASSWORD = env.ADMIN_PASSWORD || (DEMO ? 'Demo@2026' : '');
  const SHOW_OTP = DEMO && String(env.DEMO_SHOW_OTP || 'true') !== 'false';
  // There is no payment gateway yet, so only demo mode may pretend a payment happened.
  const NO_PAY = 'Payments are not open yet. Please check back soon.';
  const MAX_FILE = Math.round((Number(env.MAX_FILE_MB) || 4) * 1024 * 1024);
  const CHUNK = 400000;

  // ----- files (stored in chunks so they fit database row limits) -----
  function fileRows(f) {
    const rows = []; const n = Math.max(1, Math.ceil(f.data.length / CHUNK));
    for (let k = 0; k < n; k++) rows.push(['chunk', f.id + ':' + k, { d: f.data.slice(k * CHUNK, (k + 1) * CHUNK) }]);
    rows.push(['file', f.id, { id: f.id, name: f.name, mime: f.mime, size: Math.floor(f.data.length * 3 / 4), chunks: n, owner: f.owner, at: now() }]);
    return rows;
  }
  function checkFile(f, label) {
    if (!f || !f.name || !f.data) return { error: 'Attach your ' + label + ' (PDF or Word file).' };
    const name = clean(f.name, 120).replace(/[\\/]/g, '_'); const ext = (name.split('.').pop() || '').toLowerCase();
    const mimes = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
    if (!mimes[ext]) return { error: 'Only PDF, DOC or DOCX files are accepted.' };
    const data = String(f.data).replace(/^data:[^,]*,/, '');
    if (!/^[A-Za-z0-9+/]+=*$/.test(data)) return { error: 'The file could not be read. Please try again.' };
    const size = Math.floor(data.length * 3 / 4);
    if (size > MAX_FILE) return { error: 'File is too large. The limit is ' + Math.round(MAX_FILE / 1048576 * 10) / 10 + ' MB.' };
    if (size < 50) return { error: 'The file looks empty.' };
    return { file: { name, mime: mimes[ext], data } };
  }
  async function saveFile(f, owner) { const id = 'F' + rnd(10); const rec = { id, name: f.name, mime: f.mime, data: f.data, owner }; await store.putMany(fileRows(rec)); return { id, name: f.name, size: Math.floor(f.data.length * 3 / 4) }; }
  async function loadFile(id) {
    const meta = await store.get('file', id); if (!meta) return null;
    let data = ''; for (let k = 0; k < meta.chunks; k++) { const c = await store.get('chunk', id + ':' + k); data += c ? c.d : ''; }
    return { name: meta.name, mime: meta.mime, size: meta.size, owner: meta.owner, data };
  }

  // Sessions run on Zoom: the mentor pastes a Zoom meeting link on the confirmed booking; only the booked student sees it.
  const LINK_HOSTS = /^([a-z0-9-]+\.)?zoom\.us$/i;
  function cleanLink(raw) {
    let t = String(raw || '').trim(); if (!/^[a-z]+:\/\//i.test(t)) t = 'https://' + t;
    let u; try { u = new URL(t); } catch (e) { return ''; }
    if (u.protocol !== 'https:' || u.username || u.password || !LINK_HOSTS.test(u.hostname)) return '';
    return u.toString().slice(0, 300);
  }
  async function settings() { return Object.assign({}, DEFAULT_SETTINGS, (await store.get('meta', 'settings')) || {}); }

  // ----- email: every notification, confirmation and login code goes by email -----
  // The demo records each email in an outbox the admin can read (nothing leaves the site). At launch a mail
  // provider sends the same messages. Reminders are scheduled and checked when they fall due; if the booking
  // changed in the meantime (accepted, moved, cancelled) the reminder is dropped, so no stale mail goes out.
  const SITE = String(env.SITE_URL || '').replace(/\/+$/, '');
  const MAIL_CAP = Number(env.MAIL_DAILY_CAP) || 280;   // stay under a free provider's daily limit (e.g. 300/day)
  const SIGN = '\n\nLegiloom Academia\nEvery aspiration deserves a direction';
  const first = n => String(n || '').trim().replace(/^(Adv\.?|CS|Dr\.?|Prof\.?)\s+/i, '').split(/\s+/)[0] || 'there';
  const timeOnly = key => hourLabel(+String(key).split('@')[1]);
  async function mailCtx(bookingId) {
    const b = await store.get('booking', bookingId); if (!b || b.reserved) return null;
    const m = (await store.get('mentor', b.mentorId)) || {}; const sets = await settings();
    return { b, m, wa: sets.waGroup, when: slotLabel(b.slot) + ' IST', dur: (b.duration || 20) + '-minute', fee: b.amount ? '₹' + b.amount : 'Free' };
  }
  // Builds the subject and text of one email. `c` comes from mailCtx (bookings) or is passed directly.
  function compose(kind, c) {
    const b = c.b || {}, m = c.m || {}; const help = c.wa ? '\n\nQuestions or a payment problem? Join our WhatsApp help group: ' + c.wa : '';
    const track = '\n\nTrack your booking any time: ' + SITE + '/#track (booking ID ' + b.id + ' + your mobile number).';
    const T = {
      student_paid: [b.pay === 'free' ? 'Request received: ' + b.id + ' with ' + m.name : 'Payment received: ' + b.id + ' with ' + m.name,
        'Hi ' + first(b.student) + ',\n\n' + (b.pay === 'free' ? 'Your free ' + c.dur + ' session request' : 'We have received your payment of ' + c.fee + ' for a ' + c.dur + ' session') + ' with ' + m.name + ' on ' + c.when + '.\n\nYour mentor will reply within ' + REPLY_HOURS + ' hours. As soon as they confirm and add the meeting link, we will email it to you.' + track + help],
      student_link: ['Your session is confirmed: meeting link for ' + c.when,
        'Hi ' + first(b.student) + ',\n\n' + m.name + ' has confirmed your ' + c.dur + ' session on ' + c.when + '.\n\nJoin the meeting: ' + (b.link ? b.link.url : '(link coming soon)') + '\n\nBefore you join:\n- Join with your first name only. Your phone number is never shared.\n- Keep your questions ready so you make the most of the time.\n- You can also open the link from your booking page.' + track + help],
      student_reminder: ['Reminder: your session with ' + m.name + ' is at ' + timeOnly(b.slot) + ' today',
        'Hi ' + first(b.student) + ',\n\nYour ' + c.dur + ' session with ' + m.name + ' starts in about 2 hours, at ' + c.when + '.\n\nJoin the meeting: ' + (b.link ? b.link.url : 'your mentor will add the link on your booking page before the session') + track + help],
      student_newtimes: [m.name + ' offered new times for ' + b.id,
        'Hi ' + first(b.student) + ',\n\n' + m.name + ' cannot make your original time and has offered these instead:\n' + (b.alts || []).map(k => '- ' + slotLabel(k) + ' IST').join('\n') + '\n\nPick one on your booking page to confirm. There is no extra cost.' + track + help],
      student_refund: ['Refund processed for ' + b.id, 'Hi ' + first(b.student) + ',\n\nWe have refunded ' + c.fee + ' for booking ' + b.id + ' with ' + m.name + '. It usually reaches your account in 5 to 7 working days.' + help],
      mentor_request: ['New session request from ' + b.student,
        'Hi ' + first(m.name) + ',\n\n' + b.student + ' has booked a ' + c.dur + ' session with you for ' + c.when + '.\n\nPlease open your mentor portal and accept it, or offer other times, within ' + REPLY_HOURS + ' hours:\n' + SITE + '/#/mentor\n\nYou will see their college, degree and question there.'],
      mentor_pending: ['Reminder: ' + b.student + ' is waiting for your reply',
        'Hi ' + first(m.name) + ',\n\nThe session request from ' + b.student + ' for ' + c.when + ' is still waiting for your reply. Please accept it or offer other times on your portal:\n' + SITE + '/#/mentor'],
      mentor_confirmed: ['Booking confirmed: ' + b.student + ', ' + c.when,
        'Hi ' + first(m.name) + ',\n\nYou have confirmed a ' + c.dur + ' session with ' + b.student + ' on ' + c.when + ' (booking ' + b.id + ').\n\n' + (b.link ? 'Your meeting link is saved and the student has it.' : 'Next step: create a new Zoom meeting for this session and paste the link on the booking in your portal. The student gets it by email straight away.') + '\n\n' + SITE + '/#/mentor'],
      mentor_today: ['Today: session with ' + b.student + ' at ' + timeOnly(b.slot),
        'Hi ' + first(m.name) + ',\n\nYou have a ' + c.dur + ' session today with ' + b.student + ' at ' + c.when + '.\n\n' + (b.link ? 'Meeting link: ' + b.link.url : 'You have not added the meeting link yet. Please add it on your portal now so the student can join.') + '\n\n' + SITE + '/#/mentor'],
      login_code: ['Your Legiloom Academia login code', 'Hi ' + first(c.name) + ',\n\nYour one-time login code is: ' + (c.code || '••••••') + '\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this email.'],
      research_paid: ['We have received your paper: ' + c.r?.id, 'Hi ' + first(c.r?.name) + ',\n\nWe have received your payment of ₹' + c.r?.fee + ' and your paper "' + c.r?.title + '".\n\nYour plagiarism and AI-content report will be ready within 48 hours. Track it any time: ' + SITE + '/#research (submission ID ' + c.r?.id + ' + your mobile number).' + help],
      research_result: ['Your report is ready: ' + c.r?.id, 'Hi ' + first(c.r?.name) + ',\n\nYour plagiarism and AI-content report for "' + c.r?.title + '" is ready.\n\nSimilarity: ' + (c.r?.result || {}).plag + '%\nAI-content indicator: ' + (c.r?.result || {}).ai + '%\n\nRead the reviewer\'s notes and download the full report: ' + SITE + '/#research (submission ID ' + c.r?.id + ' + your mobile number).' + help]
    };
    const t = T[kind] || [kind, ''];
    return { subject: t[0], body: t[1] + SIGN };
  }
  const MAIL_LABEL = { student_paid: 'Payment received', student_link: 'Meeting link', student_reminder: '2-hour reminder', student_newtimes: 'New times offered', student_refund: 'Refund', mentor_request: 'New request', mentor_pending: 'Reply reminder', mentor_confirmed: 'Booking confirmed', mentor_today: 'Session today', login_code: 'Login code', research_paid: 'Paper received', research_result: 'Report ready' };
  // Sends (records) an email now, or schedules it for `opts.at`. `opts.cond` = what the booking must still look like when it falls due.
  async function sendMail(kind, to, ctx, opts) {
    opts = opts || {}; if (!to || !validEmail(to.email)) return;
    const t = now(); const due = opts.at && opts.at > t;
    const rec = { id: 'ML' + t + rnd(4), kind, to: to.email, toName: to.name, role: to.role, bookingId: (ctx && ctx.b && ctx.b.id) || (ctx && ctx.r && ctx.r.id) || '', created: t, at: due ? opts.at : t, status: due ? 'scheduled' : 'sent', cond: opts.cond || null };
    if (!due) { if (!(await mailQuota(kind))) { rec.status = 'skipped'; rec.why = 'daily email limit reached'; } const c = compose(kind, ctx); rec.subject = c.subject; rec.body = c.body; }
    else rec.subject = compose(kind, ctx).subject;
    await store.put('mail', rec.id, rec);
  }
  // Counts today's emails; reminders give way first when close to the provider's daily limit.
  async function mailQuota(kind) {
    const id = dateKey(istParts(now())); const r = (await store.get('mailcount', id)) || { n: 0 };
    const reminder = /pending|reminder|today/.test(kind);
    if (r.n >= MAIL_CAP || (reminder && r.n >= MAIL_CAP * 0.9)) return false;
    r.n++; await store.put('mailcount', id, r); return true;
  }
  // Booking emails in one place: who gets what at each step.
  async function bookingMails(event, bookingId) {
    const c = await mailCtx(bookingId); if (!c) return; const { b, m } = c;
    // drop scheduled reminders that no longer fit this booking (accepted, moved, cancelled...)
    for (const x of await store.all('mail')) {
      if (x.bookingId !== b.id || x.status !== 'scheduled' || !x.cond) continue;
      const k = x.cond; if ((k.status && k.status !== b.status) || (k.slot && k.slot !== b.slot) || (k.mentorId && k.mentorId !== b.mentorId)) { x.status = 'cancelled'; x.why = 'no longer needed: the booking changed'; await store.put('mail', x.id, x); }
    }
    const student = { email: b.email, name: b.student, role: 'student' }, mentor = { email: m.email, name: m.name, role: 'mentor' };
    if (event === 'booked') {
      await sendMail('student_paid', student, c); await sendMail('mentor_request', mentor, c);
      // up to 2 reply reminders, only if the request is still waiting by then
      for (const h of [4, 9]) await sendMail('mentor_pending', mentor, c, { at: b.createdAt + h * 3600000, cond: { status: 'await', mentorId: b.mentorId, slot: b.slot } });
    }
    if (event === 'confirmed') {
      await sendMail('mentor_confirmed', mentor, c);
      if (b.link && b.link.url) await sendMail('student_link', student, c);
      const cond = { status: 'confirmed', mentorId: b.mentorId, slot: b.slot };
      const start = slotMs(b.slot); const p = istParts(start);
      await sendMail('student_reminder', student, c, { at: start - 2 * 3600000, cond });
      await sendMail('mentor_today', mentor, c, { at: Math.min(Date.UTC(p.y, p.m, p.d, 8) - IST, start - 2 * 3600000), cond });
    }
    if (event === 'link') await sendMail('student_link', student, c);
    if (event === 'newtimes') await sendMail('student_newtimes', student, c);
    if (event === 'refund') await sendMail('student_refund', student, c);
  }
  // Sends scheduled emails that have fallen due (checked at most every 20 seconds per server instance).
  async function processMail() {
    const t = now(); if (t - MAIL_TICK.at < 20000) return; MAIL_TICK.at = t;
    const due = (await store.all('mail')).filter(x => x.status === 'scheduled' && x.at <= t);
    for (const x of due) {
      const c = x.bookingId ? await mailCtx(x.bookingId) : null;
      const k = x.cond || {}; const b = c && c.b;
      const still = b && (!k.status || b.status === k.status) && (!k.slot || b.slot === k.slot) && (!k.mentorId || b.mentorId === k.mentorId);
      if (!still) { x.status = 'cancelled'; x.why = 'booking changed before it was due'; }
      else if (!(await mailQuota(x.kind))) { x.status = 'skipped'; x.why = 'daily email limit reached'; }
      else { const m = compose(x.kind, c); x.subject = m.subject; x.body = m.body; x.status = 'sent'; x.at = t; }
      await store.put('mail', x.id, x);
    }
  }

  // Sample outbox for the showcase bookings, so the admin's Emails tab shows each kind of message.
  function seedMails(t, S, rows) {
    const out = []; const ms = {}; MENTORS.forEach(m => { ms[m.id] = m; });
    const sets = Object.assign({}, DEFAULT_SETTINGS);
    const ctx = b => ({ b, m: ms[b.mentorId], wa: sets.waGroup, when: slotLabel(b.slot) + ' IST', dur: (b.duration || 20) + '-minute', fee: b.amount ? '₹' + b.amount : 'Free' });
    const add = (kind, b, toStudent, at, status, cond) => {
      const c = ctx(b); const m = compose(kind, c);
      const to = toStudent ? { email: b.email, name: b.student, role: 'student' } : { email: ms[b.mentorId].email, name: ms[b.mentorId].name, role: 'mentor' };
      out.push(['mail', 'ML' + at + rnd(4), { kind, to: to.email, toName: to.name, role: to.role, bookingId: b.id, created: Math.min(at, t), at, status, cond: cond || null, subject: m.subject, body: status === 'sent' ? m.body : undefined }]);
    };
    const by = id => S.bookings.find(b => b.id === id);
    const b1 = by('BK-2001'), b3 = by('BK-2003'), b4 = by('BK-2004');
    add('student_paid', b1, true, b1.createdAt + 60000, 'sent'); add('mentor_request', b1, false, b1.createdAt + 60000, 'sent');
    add('mentor_confirmed', b1, false, t - 26 * 3600000, 'sent'); add('student_link', b1, true, b1.link.at, 'sent');
    const c1 = { status: 'confirmed', mentorId: b1.mentorId, slot: b1.slot }; const p1 = istParts(slotMs(b1.slot));
    add('student_reminder', b1, true, slotMs(b1.slot) - 2 * 3600000, 'scheduled', c1);
    add('mentor_today', b1, false, Math.min(Date.UTC(p1.y, p1.m, p1.d, 8) - IST, slotMs(b1.slot) - 2 * 3600000), 'scheduled', c1);
    add('student_paid', b3, true, b3.createdAt + 60000, 'sent'); add('student_newtimes', b3, true, t - 25 * 3600000, 'sent');
    add('student_paid', b4, true, b4.createdAt + 60000, 'sent'); add('mentor_request', b4, false, b4.createdAt + 60000, 'sent');
    const c4 = { status: 'await', mentorId: b4.mentorId, slot: b4.slot };
    add('mentor_pending', b4, false, b4.createdAt + 4 * 3600000, 'scheduled', c4); add('mentor_pending', b4, false, b4.createdAt + 9 * 3600000, 'scheduled', c4);
    return out;
  }
  // Builds the sample data, then swaps it in as one step (a single D1 transaction), so a request that
  // arrives during a reset sees either the old data or the new data, never an empty database it would reseed.
  async function seed() {
    const t = now();
    const S = seedAll(t);
    const rows = [];
    for (const m of MENTORS) rows.push(['mentor', m.id, Object.assign({}, m, { avail: defaultAvail(), active: true, perms: [], joined: t - 120 * DAY })]);
    for (const s of STAFF) rows.push(['staff', s.id, Object.assign({}, s, { active: true, joined: t - 60 * DAY })]);
    for (const b of S.bookings) { rows.push(['booking', b.id, b]); if (['await', 'confirmed', 'done'].includes(b.status)) rows.push(['lock', b.mentorId + '|' + b.slot, { b: b.id }]); }
    for (const f of S.files) rows.push(...fileRows(f));
    S.feedback.forEach(f => rows.push(['feedback', f.bookingId, f]));
    S.msgs.forEach((m, k) => rows.push(['msg', m.b + ':' + m.at + ':' + k, m]));
    S.declog.forEach((d, k) => rows.push(['declog', d.mentorId + ':' + d.at + ':' + k, d]));
    SEED_INTEREST.forEach((r, k) => rows.push(['interest', r[0] + ':' + r[1], { path: r[0], phone: r[1], email: r[2], price: r[3], note: r[4], name: r[5], at: t - (k * 7 + 2) * 3600000 }]));
    SEED_RESEARCH.forEach((r, k) => {
      const id = 'RS-' + (1001 + k); const created = t - r[7] * 3600000;
      const paper = { id: 'F' + rnd(10), name: r[3].replace(/[^A-Za-z0-9 ,._-]/g, '').slice(0, 60) + '.pdf', mime: 'application/pdf', data: makePdf(r[3], ['Author: ' + r[0], r[2], '', 'Submitted for plagiarism and AI-content check (demo file).']), owner: { type: 'research', id } };
      rows.push(...fileRows(paper));
      const rec = { id, name: r[0], phone: r[1], email: r[0].split(' ')[0].toLowerCase() + '@example.com', college: r[2], title: r[3], ptype: r[4], service: r[5], fee: r[5] === 'remove' ? DEFAULT_SETTINGS.removeFee : DEFAULT_SETTINGS.checkFee, pay: 'paid', utr: digits(12), status: r[6], createdAt: created, dueAt: created + 2 * DAY, file: { id: paper.id, name: paper.name }, assignee: r[9] ? { kind: 'staff', id: r[9] } : null, result: null };
      if (r[8]) {
        const rep = { id: 'F' + rnd(10), name: 'Report ' + id + '.pdf', mime: 'application/pdf', data: makePdf('Plagiarism & AI report - ' + id, ['Paper: ' + r[3], 'Similarity: ' + r[8].plag + '%', 'AI-content indicator: ' + r[8].ai + '%', '', 'Reviewed by the Legiloom Academia publications desk (demo report).']), owner: { type: 'research', id } };
        rows.push(...fileRows(rep));
        rec.result = Object.assign({}, r[8], { report: { id: rep.id, name: rep.name }, at: created + 30 * 3600000, by: 'Sneha Pillai' });
      }
      rows.push(['research', id, rec]);
    });
    // showcase submissions for the demo guide: one finished with a report, one where the payment failed
    [['RS-2001', 'Consent notices under the DPDP Act, 2023', 'done', 30, { plag: 12, ai: 6, summary: 'Similarity is 12%, mostly from quoted sections of the Act. The AI-content indicator is 6%, within acceptable limits. Add citations for two quoted paragraphs in section 2.' }],
     ['RS-2002', 'Mediation in family disputes: a field study', 'unpaid', 3, null]].forEach(r => {
      const id = r[0]; const created = t - r[3] * 3600000;
      const paper = { id: 'F' + rnd(10), name: r[1].replace(/[^A-Za-z0-9 ,._-]/g, '') + '.pdf', mime: 'application/pdf', data: makePdf(r[1], ['Author: Ananya Verma', 'ILS Law College, Pune', '', 'Submitted for plagiarism and AI-content check (demo file).']), owner: { type: 'research', id } };
      rows.push(...fileRows(paper));
      const rec = { id, name: 'Ananya Verma', phone: '9800000001', email: 'ananya.verma@example.com', college: 'ILS Law College, Pune', title: r[1], ptype: 'Journal article', service: 'check', fee: DEFAULT_SETTINGS.checkFee, pay: r[2] === 'unpaid' ? 'failed' : 'paid', utr: digits(12), status: r[2], createdAt: created, dueAt: created + 2 * DAY, file: { id: paper.id, name: paper.name }, assignee: null, result: null };
      if (r[4]) {
        const rep = { id: 'F' + rnd(10), name: 'Report ' + id + '.pdf', mime: 'application/pdf', data: makePdf('Plagiarism & AI report - ' + id, ['Paper: ' + r[1], 'Similarity: ' + r[4].plag + '%', 'AI-content indicator: ' + r[4].ai + '%', '', 'Reviewed by the Legiloom Academia publications desk (demo report).']), owner: { type: 'research', id } };
        rows.push(...fileRows(rep));
        rec.result = Object.assign({}, r[4], { report: { id: rep.id, name: rep.name }, at: created + 20 * 3600000, by: 'Sneha Pillai' });
      }
      rows.push(['research', id, rec]);
    });
    // last week's payout already settled for two mentors, so the payouts screen shows both states
    const lastWk = weekKey(t - 7 * DAY);
    rows.push(['payout', 'm1|' + lastWk, { mentorId: 'm1', week: lastWk, sessions: 1, amount: 349, ref: 'UTR' + digits(10), paidAt: t - 2 * DAY, by: 'admin' }]);
    rows.push(['payout', 'm5|' + lastWk, { mentorId: 'm5', week: lastWk, sessions: 1, amount: 199, ref: 'UTR' + digits(10), paidAt: t - 2 * DAY, by: 'admin' }]);
    [[30, 'system', 'daily payment settlement synced'], [26, 'Sneha Pillai', 'RS-1001 result uploaded'], [20, 'Adv. Vikram Patil', 'declined a session (warning 2 of 3)'], [18, 'admin', 'BK refund processed'], [6, 'admin', 'logged in'], [2, 'system', 'daily payment settlement synced']]
      .forEach((a, k) => rows.push(['audit', 'a' + k, { at: t - a[0] * 3600000, who: a[1], text: a[2] }]));
    rows.push(['meta', 'seq', { n: 1000 + S.bookings.filter(b => !b.id.startsWith('BK-2')).length }]); // showcase IDs (BK-2xxx) stay out of the sequence
    rows.push(['meta', 'rseq', { n: 1000 + SEED_RESEARCH.length }]);
    rows.push(['meta', 'settings', Object.assign({}, DEFAULT_SETTINGS)]);
    rows.push(['meta', 'seed', { at: t, v: SEED_VERSION }]);
    // owner logins survive a reset, so a second admin device (client and co-founder) stays signed in
    try { for (const x of await store.all('sess')) if (x && x.tok && x.role === 'owner' && x.exp > t) rows.push(['sess', x.tok, x]); } catch (e) {}
    rows.push(...seedMails(t, S, rows));
    if (store.replaceAll) await store.replaceAll(rows);
    else { await store.clear(); await store.putMany(rows); }
  }
  let seeding = null; // one seed at a time per server instance
  // Settings shown in the admin console, limited to what each person's sections use.
  function settingsFor(a, sets) {
    if (a.owner) return { checkFee: sets.checkFee, removeFee: sets.removeFee, declineLimit: sets.declineLimit, autoPause: sets.autoPause, waGroup: sets.waGroup };
    const o = {};
    if (can(a, 'research')) { o.checkFee = sets.checkFee; o.removeFee = sets.removeFee; }
    if (can(a, 'alerts')) { o.declineLimit = sets.declineLimit; o.autoPause = sets.autoPause; }
    return o;
  }
  async function ensureSeed() {
    if (!demoMode(env)) return;
    const m = await store.get('meta', 'seed');
    if (m && (m.v || 1) >= SEED_VERSION) return;
    if (!seeding) seeding = seed().finally(() => { seeding = null; });
    await seeding;
  }
  async function audit(who, text) { const t = now(); await store.put('audit', 'a' + t + rnd(3), { at: t, who, text }); }
  async function limit(key, max, windowMs) {
    const t = now(); const id = key + ':' + Math.floor(t / windowMs);
    const r = (await store.get('rate', id)) || { n: 0 }; r.n++; await store.put('rate', id, r); return r.n <= max;
  }
  async function newSession(role, sub, hours) { const tok = rnd(32); await store.put('sess', tok, { role, sub, tok, exp: now() + hours * 3600000 }); return tok; }
  // Who is calling? owner (full access), staff (granted features), or mentor (+ any granted features)
  async function actor(token) {
    if (!token) return null; const s = await store.get('sess', token);
    if (!s || s.exp < now()) return null;
    if (s.role === 'admin' || s.role === 'owner') return { kind: 'owner', id: 'owner', name: 'Admin', owner: true, perms: PERM_IDS.slice() };
    if (s.role === 'staff') { const st = await store.get('staff', s.sub); if (!st || !st.active) return null; return { kind: 'staff', id: st.id, name: st.name, perms: (st.perms || []).filter(p => PERM_IDS.includes(p)) }; }
    if (s.role === 'mentor') { const m = await store.get('mentor', s.sub); if (!m || m.active === false) return null; return { kind: 'mentor', id: m.id, name: m.name, perms: (m.perms || []).filter(p => PERM_IDS.includes(p)), mentor: m }; }
    return null;
  }
  const can = (a, p) => !!a && (a.owner || a.perms.includes(p));

  async function mentors() { return (await store.all('mentor')).sort((a, b) => (parseInt(a.id.slice(1)) || 0) - (parseInt(b.id.slice(1)) || 0)); }
  async function bookings() { return (await store.all('booking')).filter(b => !b.reserved).sort((a, b) => b.createdAt - a.createdAt); }
  const BLOCKING = ['await', 'confirmed', 'done'];
  async function pathsLive(ms) {
    ms = ms || await mentors(); const live = (await store.get('meta', 'live')) || {};
    return PATHS.map(p => Object.assign({}, p, { avail: !p.other && (p.avail || !!live[p.id] || ms.some(m => m.cat === p.id && m.active !== false)) }));
  }

  async function slotsFor(mentorId) {
    const m = await store.get('mentor', mentorId); if (!m || m.active === false) return null;
    const taken = await takenSet(mentorId);
    const earliest = now() + DAY; const av = new Set(m.avail || []);
    return nextDays(now(), 6, 1).map(d => ({
      key: d.key, dow: d.dowLabel, label: d.label,
      slots: HOURS.map(h => { const k = slotKey(d.key, h); const state = slotMs(k) < earliest ? 'soon' : !av.has(d.dow + '-' + h) ? 'closed' : taken.has(k) ? 'taken' : 'open'; return { key: k, label: hourLabel(h), state }; })
    }));
  }
  async function claimSlot(mentorId, slot, bookingId) {
    const id = mentorId + '|' + slot;
    if ((await takenSet(mentorId, bookingId)).has(slot)) return false;
    if (await store.add('lock', id, { b: bookingId })) return true;
    const l = await store.get('lock', id); const holder = l && (await store.get('booking', l.b));
    if (!holder || holder.id === bookingId || holder.mentorId !== mentorId || holder.slot !== slot || !BLOCKING.includes(holder.status)) { await store.put('lock', id, { b: bookingId }); return true; }
    return false;
  }
  async function newId(tbl, metaKey, prefix, start) {
    const seq = (await store.get('meta', metaKey)) || { n: start };
    for (let n = seq.n + 1; n < seq.n + 500; n++) {
      if (await store.add(tbl, prefix + n, { reserved: true, createdAt: now() })) { await store.put('meta', metaKey, { n }); return prefix + n; }
    }
    return prefix + Date.now();
  }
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
  async function declinesThisMonth(mentorId, m) { m = m || await store.get('mentor', mentorId); const from = Math.max(monthStart(now()), (m && m.declineReset) || 0); return (await store.all('declog')).filter(d => d.mentorId === mentorId && d.at >= from); }
  // Messages of one booking (keys start with "<bookingId>:"), optionally only those newer than `since` (ms).
  async function msgsFor(bookingId, since) {
    const rows = store.prefix ? await store.prefix('msg', bookingId + ':') : (await store.all('msg')).filter(m => m.b === bookingId);
    return rows.filter(m => m.b === bookingId && (!since || m.at > since)).sort((a, b) => a.at - b.at).map(m => ({ from: m.from, text: m.text, at: stamp(m.at), ts: m.at }));
  }

  function adminView(b, mmap, fbmap, full) {
    const v = Object.assign({}, b, { mentor: (mmap[b.mentorId] || {}).name || 'Unassigned', slotLabel: slotLabel(b.slot), created: stamp(b.createdAt), alts: (b.alts || []).map(k => ({ key: k, label: slotLabel(k) })), feedback: fbmap[b.id] || null, verify: b.verify || { mentor: false, student: false } });
    if (full) v.phoneShown = showPhone(b.phone); else { v.phone = ''; v.phoneShown = 'hidden'; v.email = ''; }
    return v;
  }
  function mentorView(b, fbmap, mm, sets) {
    return { id: b.id, duration: b.duration || 20, amount: b.amount || 0, student: b.student, college: b.college, degree: b.degree + ' · Semester ' + b.sem, lang: b.lang, doubt: b.doubt, challenge: b.challenge,
      slot: b.slot, slotLabel: slotLabel(b.slot), status: b.status, alts: (b.alts || []).map(k => ({ key: k, label: slotLabel(k) })),
      free: b.pay === 'free', paper: b.paper || null, review: b.review || '', verified: !!b.verified, mentorMarked: !!b.mentorMarked,
      feedback: fbmap[b.id] ? { rating: fbmap[b.id].rating, text: fbmap[b.id].text } : null, messages: mm[b.id] || [], link: b.link ? b.link.url : '' };
  }
  async function studentView(b) {
    const m = await store.get('mentor', b.mentorId); const fb = await store.get('feedback', b.id); const sets = await settings();
    return { id: b.id, student: b.student, mentor: (m || {}).name || '', mentorRole: (m || {}).role || '', slotLabel: slotLabel(b.slot), pay: b.pay, status: b.status, duration: b.duration || 20, amount: b.amount || 0, email: b.email ? b.email.replace(/^(.)[^@]*(@.*)$/, '$1•••$2') : '',
      alts: (b.alts || []).filter(k => slotMs(k) > now()).map(k => ({ key: k, label: slotLabel(k) })),
      messages: await msgsFor(b.id), review: b.review || '', paper: b.paper ? { name: b.paper.name } : null,
      feedback: fb ? { rating: fb.rating, text: fb.text, held: fb.held } : null, canFeedback: b.status === 'done', free: b.pay === 'free', link: b.link ? b.link.url : '' };
  }
  function researchStudentView(r) {
    const left = r.dueAt - now();
    return { id: r.id, title: r.title, ptype: r.ptype, service: r.service, fee: r.fee, pay: r.pay, status: r.status, created: stamp(r.createdAt), due: stamp(r.dueAt), hoursLeft: Math.max(0, Math.ceil(left / 3600000)),
      result: r.result ? { plag: r.result.plag, ai: r.result.ai, summary: r.result.summary, hasReport: !!r.result.report, at: stamp(r.result.at) } : null, file: r.file ? r.file.name : '' };
  }
  const ok = data => ({ status: 200, data });
  const err = (status, error) => ({ status, data: { error } });
  const badFields = fe => ({ status: 400, data: { error: Object.values(fe)[0], fields: fe } });
  async function checkChallenge(body) {
    if (clean(body.website, 50)) return 'Request blocked.';
    const c = body.chalId && (await store.get('chal', String(body.chalId)));
    if (!c || c.exp < now()) return 'The verification question expired. Please answer the new one.';
    await store.del('chal', String(body.chalId));
    if (String(body.chalAns || '').trim() !== String(c.a)) return 'The verification answer is wrong. Please try the new question.';
    return null;
  }

  async function route(method, path, body, token, ip) {
    body = body || {};
    const seg = path.replace(/^\/api\/?/, '').split('/').filter(Boolean);
    const p0 = seg[0], p1 = seg[1], p2 = seg[2], p3 = seg[3];

    // ================= public =================
    if (p0 === 'mentors' && method === 'GET') {
      const ms = await mentors(); const sets = await settings();
      return ok({ paths: await pathsLive(ms), fees: { check: sets.checkFee, remove: sets.removeFee }, waGroup: sets.waGroup || '',
        mentors: ms.filter(m => m.active !== false).map(m => ({ id: m.id, cat: m.cat, name: m.name, role: m.role, about: m.about, exp: m.exp, langs: m.langs, fees: mentorFees(m) })) });
    }
    // Public reviews: every rating students left after a session (first name and initial only).
    if (p0 === 'reviews' && method === 'GET') {
      const ms = await mentors(); const mmap = {}; ms.forEach(m => { mmap[m.id] = m; });
      const fbs = (await store.all('feedback')).filter(f => f.held !== 'no').sort((x, y) => y.at - x.at);
      const list = [];
      for (const f of fbs) {
        const b = await store.get('booking', f.bookingId); if (!b) continue; const mm = mmap[f.mentorId] || {};
        const parts = String(b.student || 'Student').trim().split(/\s+/);
        list.push({ rating: f.rating, text: maskContact(f.text || ''), who: parts[0] + (parts[1] ? ' ' + parts[1][0] + '.' : ''), college: b.college || '', mentor: mm.name || '', path: (PATHS.find(x => x.id === mm.cat) || {}).name || '', at: stamp(f.at).split(',')[0] });
      }
      const avg = list.length ? Math.round(list.reduce((a, x) => a + x.rating, 0) / list.length * 10) / 10 : 0;
      return ok({ count: list.length, avg, reviews: list });
    }
    if (p0 === 'slots' && method === 'GET') { const d = await slotsFor(body.mentor); return d ? ok({ days: d }) : err(404, 'Mentor not found'); }
    if (p0 === 'challenge' && method === 'GET') {
      if (!(await limit('chal:' + (ip || 'x'), 60, 3600000))) return err(429, 'Too many requests. Try again later.');
      const a = 2 + Math.floor(Math.random() * 8), b = 1 + Math.floor(Math.random() * 9); const id = rnd(16);
      await store.put('chal', id, { a: a + b, exp: now() + 15 * 60000 });
      return ok({ id, q: 'What is ' + a + ' + ' + b + '?' });
    }

    if (p0 === 'guide' && method === 'POST') {
      const q = clean(body.q, 800);
      if (q.length < 12) return err(400, 'Write a little more (at least a sentence) so the guide can help.');
      if (!(await limit('guide:' + (ip || 'x'), 40, DAY))) return err(429, 'Too many questions today. Please try again tomorrow.');
      let cat = null, res = null, source = 'demo';
      if (ai) { try { const r = await ai(q); if (r && PATHS.some(x => x.id === r.category) && r.summary) { cat = r.category; res = { summary: clean(r.summary, 1500), steps: (Array.isArray(r.steps) ? r.steps : []).map(s => clean(s, 300)).filter(Boolean).slice(0, 6), mentor: clean(r.mentor, 500) }; source = 'gemini'; } } catch (e) { /* fall back */ } }
      if (!cat) { cat = classify(q); res = SUGG[cat]; }
      const p = (await pathsLive()).find(x => x.id === cat);
      // aiStatus: which Gemini models were tried and their HTTP status (429 = free-tier limit, 503 = busy), only when the built-in answer was used
      return ok({ category: cat, name: p.name, avail: p.avail, other: !!p.other, free: !!p.free, summary: res.summary, steps: res.steps, mentor: res.mentor, answer: res.summary, source, aiStatus: source === 'demo' && ai && ai.last ? ai.last.tries : undefined });
    }

    if (p0 === 'interest' && method === 'POST') {
      const phone = normPhone(body.phone); const path2 = (await pathsLive()).find(x => x.id === body.path);
      if (!path2) return err(400, 'Unknown career path');
      if (path2.avail) return err(400, 'We already have ' + path2.name + ' mentors. Book one in the Book my mentor section.');
      const fe = validateForm(path2.other ? 'other' : 'interest', body);
      if (Object.keys(fe).length) return badFields(fe);
      if (!(await limit('int:' + phone, 5, DAY))) return err(429, 'Too many requests from this number today.');
      const bad = await checkChallenge(body); if (bad) return err(400, bad);
      const id = path2.id + ':' + phone;
      if (await store.get('interest', id)) return ok({ duplicate: true });
      await store.put('interest', id, { path: path2.id, phone, name: clean(body.name, 80), email: clean(body.email, 120), price: clean(body.price, 30), note: clean(body.note, 800), at: now() });
      return ok({ saved: true });
    }

    if (p0 === 'bookings' && !p1 && method === 'POST') {
      const m = await store.get('mentor', body.mentorId); if (!m || m.active === false) return err(400, 'Pick a mentor');
      const fe = validateForm('booking', body); if (Object.keys(fe).length) return badFields(fe);
      const phone = normPhone(body.phone); const name = clean(body.name, 80).replace(/\s+/g, ' ');
      if (!body.agree) return err(400, 'Please accept the privacy note and terms.');
      const duration = Number(body.duration); const amount = mentorFees(m)['p' + duration];
      const free = amount === 0;
      if (!free && !DEMO) return err(503, NO_PAY);
      let paper = null;
      if (free && body.paper && body.paper.data) { const c = checkFile(body.paper, 'paper'); if (c.error) return err(400, c.error); paper = c.file; }
      if (!(await isOpen(m.id, body.slot))) return err(409, 'That slot was just taken or is less than 24 hours away. Please pick another.');
      if (!(await limit('book:' + phone, 25, DAY))) return err(429, 'Too many booking attempts from this number today.');
      const fail = !free && !!body.simulateFail;
      const bid = await newId('booking', 'seq', 'BK-', 1042);
      if (!fail && !(await claimSlot(m.id, body.slot, bid))) { await store.del('booking', bid); return err(409, 'That slot was just taken or is less than 24 hours away. Please pick another.'); }
      const b = { id: bid, mentorId: m.id, duration, amount, student: name, phone, email: clean(body.email, 120).toLowerCase(), college: clean(body.college, 120), degree: clean(body.degree, 40), sem: clean(body.sem, 20), lang: clean(body.lang, 20), doubt: clean(body.doubt, 600), challenge: clean(body.challenge, 600),
        slot: body.slot, pay: free ? 'free' : fail ? 'failed' : 'paid', status: fail ? 'none' : 'await', createdAt: now(), order: free ? '' : 'order_' + rnd(14), pid: free || fail ? '' : 'pay_' + rnd(14), utr: free ? '' : digits(12), alts: [], pin: digits(4), calls: [] };
      if (paper) b.paper = await saveFile(paper, { type: 'booking', id: bid });
      await store.put('booking', b.id, b);
      if (!fail) await bookingMails('booked', b.id);
      return ok({ booking: await studentView(b) });
    }
    if (p0 === 'bookings' && p1 === 'lookup' && method === 'POST') {
      const b = await store.get('booking', clean(body.id, 20).toUpperCase()); const phone = normPhone(body.phone);
      if (!b || b.reserved || !phone || b.phone !== phone) return err(404, 'No booking found for that ID and mobile number.');
      return ok({ booking: await studentView(b) });
    }
    if (p0 === 'bookings' && p1 && p2) {
      const b = await store.get('booking', String(p1).toUpperCase()); const phone = normPhone(body.phone);
      if (!b || b.reserved || b.phone !== phone) return err(404, 'Booking not found');
      if (p2 === 'pick' && method === 'POST') {
        if (b.status !== 'repick' || !(b.alts || []).includes(body.slot)) return err(400, 'That slot is no longer offered.');
        if ((await takenSet(b.mentorId, b.id)).has(body.slot) || !(await claimSlot(b.mentorId, body.slot, b.id))) { b.alts = b.alts.filter(k => k !== body.slot); await store.put('booking', b.id, b); return err(409, 'Sorry, that time was just taken. Please pick another of the offered slots.'); }
        b.slot = body.slot; b.status = 'confirmed'; b.alts = []; await store.put('booking', b.id, b);
        await audit(b.student, b.id + ' picked a new slot');
        await bookingMails('confirmed', b.id);
        return ok({ booking: await studentView(b) });
      }
      if (p2 === 'msgs' && method === 'POST') return ok({ messages: await msgsFor(b.id, Number(body.since) || 0), status: b.status });
      if (p2 === 'msg' && method === 'POST') {
        const text = maskContact(clean(body.text, 600)); if (text.length < 1) return err(400, 'Type a message first.');
        if (['none', 'cancelled'].includes(b.status)) return err(400, 'Chat opens once the booking is confirmed.');
        if (!(await limit('msg:' + b.id, 60, DAY))) return err(429, 'Too many messages today.');
        await store.put('msg', b.id + ':' + now() + ':' + rnd(3), { b: b.id, from: 'student', text, at: now() });
        return ok({ booking: await studentView(b), masked: text !== clean(body.text, 600) });
      }
      if (p2 === 'room' && method === 'POST') {
        if (b.status === 'done') return err(400, 'This session is over, so the Zoom link is closed.');
        if (b.status !== 'confirmed') return err(400, 'The session link opens once your mentor confirms the session.');
        if (!(b.link && b.link.url)) return err(400, 'Your mentor has not added the Zoom link yet. It will appear here before the session.');
        b.calls = (b.calls || []).concat([{ by: 'student', at: now(), via: 'zoom' }]).slice(-20); await store.put('booking', b.id, b);
        await audit(b.student, b.id + ' opened the Zoom link');
        return ok({ mode: 'link', url: b.link.url });
      }
      if (p2 === 'feedback' && method === 'POST') {
        if (b.status !== 'done') return err(400, 'Feedback opens after the session is completed.');
        const rating = num(body.rating, 1, 5); if (!rating || rating !== Math.round(rating)) return err(400, 'Choose a rating from 1 to 5 stars.');
        if (txt(body.text).length > 800) return err(400, 'Keep your comment under 800 characters.');
        const held = body.held === 'no' ? 'no' : 'yes';
        await store.put('feedback', b.id, { bookingId: b.id, mentorId: b.mentorId, rating, text: clean(body.text, 800), held, at: now() });
        await audit(b.student, b.id + ' left ' + rating + '-star feedback');
        return ok({ booking: await studentView(b) });
      }
      return err(404, 'Not found');
    }

    // ----- research: plagiarism & AI check submissions -----
    if (p0 === 'research' && !p1 && method === 'POST') {
      const fe = validateForm('research', body); if (Object.keys(fe).length) return badFields(fe);
      const phone = normPhone(body.phone); const name = clean(body.name, 80).replace(/\s+/g, ' '); const title = clean(body.title, 200);
      if (!['check', 'remove'].includes(body.service)) return err(400, 'Choose a service.');
      if (!body.agree) return err(400, 'Please read and accept the disclaimer and agreement.');
      const c = checkFile(body.file, 'research paper'); if (c.error) return err(400, c.error);
      if (!DEMO) return err(503, NO_PAY);
      if (!(await limit('rs:' + phone, 10, DAY))) return err(429, 'Too many submissions from this number today.');
      const bad = await checkChallenge(body); if (bad) return err(400, bad);
      const sets = await settings(); const fee = body.service === 'remove' ? sets.removeFee : sets.checkFee;
      const fail = !!body.simulateFail;
      const id = await newId('research', 'rseq', 'RS-', 1000);
      const file = await saveFile(c.file, { type: 'research', id });
      const t = now();
      const rec = { id, name, phone, email: clean(body.email, 120).toLowerCase(), college: clean(body.college, 120), title, ptype: clean(body.ptype, 40) || 'Research paper', service: body.service, fee, pay: fail ? 'failed' : 'paid', utr: digits(12), status: fail ? 'unpaid' : 'received', createdAt: t, dueAt: t + 2 * DAY, file, assignee: null, result: null, notes: clean(body.notes, 600) };
      await store.put('research', id, rec);
      if (!fail) await sendMail('research_paid', { email: rec.email, name, role: 'student' }, { r: rec, wa: sets.waGroup });
      await audit(name, id + (fail ? ' submitted (payment failed)' : ' submitted for ' + (body.service === 'remove' ? 'check + removal help' : 'plagiarism & AI check')));
      return ok({ submission: researchStudentView(rec) });
    }
    if (p0 === 'research' && (p1 === 'lookup' || p1 === 'report' || p1 === 'retry') && method === 'POST') {
      const r = await store.get('research', clean(body.id, 20).toUpperCase()); const phone = normPhone(body.phone);
      if (!r || r.reserved || !phone || r.phone !== phone) return err(404, 'No submission found for that ID and mobile number.');
      if (p1 === 'lookup') return ok({ submission: researchStudentView(r) });
      if (p1 === 'retry') { if (r.pay !== 'failed') return err(400, 'This submission is already paid.'); if (!DEMO) return err(503, NO_PAY); if (body.simulateFail) return err(402, 'Payment failed again. Please try another UPI app or card.'); r.pay = 'paid'; r.status = 'received'; r.createdAt = now(); r.dueAt = now() + 2 * DAY; await store.put('research', r.id, r); await audit(r.name, r.id + ' payment completed'); await sendMail('research_paid', { email: r.email, name: r.name, role: 'student' }, { r, wa: (await settings()).waGroup }); return ok({ submission: researchStudentView(r) }); }
      if (!r.result || !r.result.report) return err(404, 'The report is not ready yet.');
      const f = await loadFile(r.result.report.id); if (!f) return err(404, 'Report file missing.');
      return ok({ file: { name: f.name, mime: f.mime, data: f.data } });
    }

    // ================= team & mentor logins =================
    const loginKinds = { mentor: 'mentor', team: 'staff' };
    if (loginKinds[p0] && ['demo-accounts', 'otp', 'login'].includes(p1)) {
      const kind = loginKinds[p0];
      const list = kind === 'mentor' ? await mentors() : (await store.all('staff')).sort((a, b) => a.id.localeCompare(b.id));
      if (p1 === 'demo-accounts' && method === 'GET') return ok({ show: SHOW_OTP, accounts: SHOW_OTP ? list.filter(x => x.active !== false).map(x => ({ name: x.name + (x.title ? ' · ' + x.title : ''), email: x.email || '', phone: showPhone(x.phone) })) : [] });
      // Log in with the registered email (the code is emailed). The mobile number still works as a fallback.
      const email = txt(body.email).toLowerCase(); const phone = normPhone(body.phone);
      if (body.email !== undefined && !validEmail(email)) return err(400, 'Enter a valid email address.');
      const who = email ? list.find(x => String(x.email || '').toLowerCase() === email) : phone && list.find(x => x.phone === phone);
      const okey = who ? kind + ':' + who.id : '';
      if (p1 === 'otp' && method === 'POST') {
        if (!(await limit('otp:' + (email || phone || ip), 5, 900000))) return err(429, 'Too many codes requested. Wait 15 minutes.');
        if (!who) return err(404, kind === 'mentor' ? 'This email is not registered as a mentor. Ask the admin to add you.' : 'This email is not registered as a team member. Ask the admin to add you.');
        if (who.active === false) return err(403, 'Your access has been paused by the admin. Please contact the Legiloom Academia team.');
        const code = digits(6); await store.put('otp', okey, { code, exp: now() + 600000, tries: 0 });
        // the outbox keeps the email without the code itself
        await sendMail('login_code', { email: who.email, name: who.name, role: kind }, { name: who.name });
        return ok({ sent: true, to: String(who.email || '').replace(/^(.)[^@]*(@.*)$/, '$1•••$2'), demoCode: SHOW_OTP ? code : undefined });
      }
      if (p1 === 'login' && method === 'POST') {
        const o = okey && (await store.get('otp', okey));
        if (!o || o.exp < now()) return err(400, 'Code expired. Request a new one.');
        if (o.tries >= 5) return err(429, 'Too many wrong codes. Request a new one.');
        if (String(body.code || '').trim() !== o.code) { o.tries++; await store.put('otp', okey, o); return err(400, 'Wrong code. Check and try again.'); }
        await store.del('otp', okey);
        if (!who || who.active === false) return err(403, 'Your access has been paused by the admin.');
        await audit(who.name, 'logged in');
        return ok({ token: await newSession(kind, who.id, kind === 'mentor' ? 24 * 7 : 12), name: who.name });
      }
    }

    // ================= mentor portal =================
    if (p0 === 'mentor') {
      const a = await actor(token); if (!a || a.kind !== 'mentor') return err(401, 'Please log in again.');
      const m = a.mentor; const sets = await settings();
      const declines = async () => { const n = (await declinesThisMonth(m.id, m)).length; return { count: n, limit: sets.declineLimit, autoPause: sets.autoPause !== false, level: n === 0 ? 'none' : n < sets.declineLimit ? 'warning' : n === sets.declineLimit ? 'final' : 'over' }; };
      if (p1 === 'me' && method === 'GET') {
        const fb = {}; (await store.all('feedback')).forEach(f => { fb[f.bookingId] = f; });
        const mine = (await bookings()).filter(b => b.mentorId === m.id && (b.pay === 'paid' || b.pay === 'manual' || b.pay === 'free') && b.status !== 'cancelled');
        const ids = new Set(mine.map(b => b.id)); const mm = {};
        (await store.all('msg')).filter(x => ids.has(x.b)).sort((x, y) => x.at - y.at).forEach(x => { (mm[x.b] = mm[x.b] || []).push({ from: x.from, text: x.text, at: stamp(x.at), ts: x.at }); });
        return ok({ name: m.name, cat: m.cat, fees: mentorFees(m), avail: m.avail || [], perms: a.perms, bookings: mine.map(b => mentorView(b, fb, mm, sets)), altChoices: await altChoicesFor(m.id), declines: await declines() });
      }
      if (p1 === 'availability' && method === 'PUT') { m.avail = (body.avail || []).filter(k => /^[0-6]-\d{1,2}$/.test(k)).slice(0, 60); await store.put('mentor', m.id, m); return ok({ saved: true }); }
      if (p1 === 'files' && p2 && method === 'GET') {
        const f = await loadFile(p2); if (!f || !f.owner || f.owner.type !== 'booking') return err(404, 'File not found');
        const b = await store.get('booking', f.owner.id); if (!b || b.mentorId !== m.id) return err(404, 'File not found');
        return ok({ file: { name: f.name, mime: f.mime, data: f.data } });
      }
      if (p1 === 'bookings' && p2) {
        const b = await store.get('booking', p2); if (!b || b.mentorId !== m.id) return err(404, 'Booking not found');
        if (p3 === 'msgs' && method === 'GET') return ok({ messages: await msgsFor(b.id, Number(body.since) || 0), status: b.status });
        if (p3 === 'msg' && method === 'POST') {
          const text = maskContact(clean(body.text, 600)); if (!text) return err(400, 'Type a message first.');
          await store.put('msg', b.id + ':' + now() + ':' + rnd(3), { b: b.id, from: 'mentor', text, at: now() });
          return ok({ sent: true, masked: text !== clean(body.text, 600) });
        }
        if (p3 === 'review' && method === 'POST') { b.review = clean(body.text, 2000); await store.put('booking', b.id, b); await audit(m.name, b.id + ' paper review saved'); return ok({ saved: true }); }
        if (p3 === 'link' && method === 'POST') {
          if (!['confirmed', 'done'].includes(b.status)) return err(400, 'Accept the session first.');
          const raw = String(body.url || '').trim();
          if (!raw) { delete b.link; await store.put('booking', b.id, b); await audit(m.name, b.id + ' removed the session link'); return ok({ link: '' }); }
          const url = cleanLink(raw); if (!url) return err(400, 'Paste a Zoom meeting link. It must start with https:// and be on zoom.us.');
          const changed = !b.link || b.link.url !== url;
          b.link = { url, at: now() }; await store.put('booking', b.id, b); await audit(m.name, b.id + ' added a session link');
          if (changed && b.status === 'confirmed') await bookingMails('link', b.id);
          return ok({ link: url, emailed: changed && b.status === 'confirmed' });
        }
        if (p3 === 'room' && method === 'POST') {
          if (b.status === 'done') return err(400, 'This session is marked held, so the Zoom link is closed.');
          if (b.status !== 'confirmed') return err(400, 'Accept the session first.');
          if (!(b.link && b.link.url)) return err(400, 'Add your Zoom meeting link first.');
          b.calls = (b.calls || []).concat([{ by: 'mentor', at: now(), via: 'zoom' }]).slice(-20); await store.put('booking', b.id, b);
          await audit(m.name, b.id + ' opened the Zoom link');
          return ok({ mode: 'link', url: b.link.url });
        }
        if (p3 === 'action' && method === 'POST') {
          const act = body.action; let warn = null;
          if (act === 'accept' && b.status === 'await') b.status = 'confirmed';
          else if (act === 'decline' && b.status === 'await') {
            const taken = await takenSet(m.id, b.id); const alts = [...new Set((body.alts || []).filter(k => /^\d{4}-\d\d-\d\d@\d\d$/.test(k) && slotMs(k) >= now() + DAY - 3600000 && k !== b.slot && !taken.has(k)))];
            if (alts.length < 2) return err(400, 'Pick at least 2 free slots that are at least 24 hours away.');
            b.alts = alts.slice(0, 8); b.status = 'repick';
            await store.put('declog', m.id + ':' + now() + ':' + rnd(3), { mentorId: m.id, bookingId: b.id, at: now() });
          }
          else if (act === 'done' && b.status === 'confirmed') { b.status = 'done'; b.mentorMarked = true; b.verify = b.verify || { mentor: false, student: false }; }
          else if (act === 'undo' && b.status === 'confirmed') b.status = 'await';
          else return err(400, 'That action is not possible right now.');
          await store.put('booking', b.id, b);
          await bookingMails(act === 'accept' ? 'confirmed' : act === 'decline' ? 'newtimes' : 'changed', b.id);
          if (act === 'decline') {
            const d = await declines();
            warn = d;
            await audit(m.name, b.id + ' declined, new slots offered (decline ' + d.count + ' of ' + d.limit + ' this month)');
            if (d.count > d.limit && sets.autoPause) { m.active = false; m.pausedAt = now(); m.pausedWhy = 'Declined ' + d.count + ' sessions this month (limit ' + d.limit + ')'; await store.put('mentor', m.id, m); await audit('system', m.name + ' access paused automatically after ' + d.count + ' declines this month'); warn.paused = true; }
          } else await audit(m.name, b.id + ' ' + ({ accept: 'accepted', done: 'marked held (awaiting admin verification)', undo: 'acceptance undone' })[act]);
          return ok({ done: true, declines: warn });
        }
      }
      return err(404, 'Not found');
    }

    // ================= admin console (owner, team, or mentors with granted access) =================
    if (p0 === 'admin' && p1 === 'login' && method === 'POST') {
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return err(503, 'Admin login is not set up yet.');
      if (!(await limit('alogin:' + (ip || 'x'), 8, 900000))) return err(429, 'Too many attempts. Wait 15 minutes.');
      if (String(body.email || '').trim().toLowerCase() !== ADMIN_EMAIL || String(body.password || '') !== ADMIN_PASSWORD) return err(401, 'Wrong email or password.');
      await audit('admin', 'logged in');
      return ok({ token: await newSession('owner', ADMIN_EMAIL, 12) });
    }
    if (p0 === 'admin' && p1 === 'hint' && method === 'GET') return SHOW_OTP && !env.ADMIN_PASSWORD ? ok({ show: true, email: ADMIN_EMAIL, password: ADMIN_PASSWORD }) : ok({ show: false });
    if (p0 === 'admin') {
      const a = await actor(token); if (!a) return err(401, 'Please log in again.');
      if (!a.owner && a.perms.length === 0) return err(403, 'You do not have access to the admin console.');
      const deny = () => err(403, 'You do not have access to this. Ask the admin to grant it.');
      const sets = await settings();

      if (p1 === 'data' && method === 'GET') {
        const ms = await mentors(); const mmap = {}; ms.forEach(m => { mmap[m.id] = m; });
        const fbs = await store.all('feedback'); const fbmap = {}; fbs.forEach(f => { fbmap[f.bookingId] = f; });
        const all = await bookings();
        const out = { me: { kind: a.kind, name: a.name, owner: !!a.owner, perms: a.perms }, settings: settingsFor(a, sets), permList: PERMS, paths: (await pathsLive(ms)).filter(p => !p.other).map(p => ({ id: p.id, name: p.name })),
          mentors: ms.map(m => ({ id: m.id, name: m.name, cat: m.cat, active: m.active !== false })) };
        const fullContact = can(a, 'bookings') || can(a, 'transactions');
        if (can(a, 'bookings') || can(a, 'transactions') || can(a, 'payouts')) out.bookings = all.map(b => adminView(b, mmap, fbmap, fullContact));
        if (can(a, 'research')) {
          const staff = await store.all('staff');
          out.research = (await store.all('research')).filter(r => !r.reserved).sort((x, y) => y.createdAt - x.createdAt).map(r => Object.assign({}, r, { created: stamp(r.createdAt), due: stamp(r.dueAt), hoursLeft: Math.ceil((r.dueAt - now()) / 3600000), phoneShown: showPhone(r.phone),
            assigneeName: r.assignee ? (r.assignee.kind === 'staff' ? (staff.find(s => s.id === r.assignee.id) || {}).name : (mmap[r.assignee.id] || {}).name) || '' : '', resultAt: r.result ? stamp(r.result.at) : '' }));
          out.reviewers = staff.filter(s => s.active && (s.perms || []).includes('research')).map(s => ({ key: 'staff:' + s.id, name: s.name + ' (team)' })).concat(ms.filter(m => m.active !== false && (m.cat === 'research' || (m.perms || []).includes('research'))).map(m => ({ key: 'mentor:' + m.id, name: m.name + ' (mentor)' })));
        }
        if (can(a, 'feedback')) out.feedback = fbs.sort((x, y) => y.at - x.at).map(f => { const b = all.find(x => x.id === f.bookingId) || {}; return Object.assign({}, f, { at: stamp(f.at), student: b.student || '', mentor: (mmap[f.mentorId] || {}).name || '', slotLabel: slotLabel(b.slot) }); });
        if (can(a, 'requests')) {
          const ints = await store.all('interest'); const live = (await store.get('meta', 'live')) || {};
          out.demand = PATHS.filter(x => x.id === 'corporate').map(x => { const base = DEMAND_BASE[x.id] || { count: 0, price: 'not given' }; const mine = ints.filter(i => i.path === x.id); return { id: x.id, name: x.name, count: base.count + mine.length, real: mine.length, price: base.price, latest: mine.length ? stamp(Math.max(...mine.map(i => i.at))) : 'none yet', live: !!live[x.id] || ms.some(m => m.cat === x.id && m.active !== false), contacts: mine.map(i => ({ name: i.name || '', phone: showPhone(i.phone), email: i.email, price: i.price, note: i.note })) }; });
          out.other = ints.filter(i => i.path === 'other').sort((x, y) => y.at - x.at).map(i => ({ name: i.name || '', phone: showPhone(i.phone), email: i.email, price: i.price, note: i.note, at: stamp(i.at) }));
        }
        if (can(a, 'payouts')) {
          const pays = await store.all('payout'); const weeks = [0, 1, 2, 3].map(k => weekKey(now() - k * 7 * DAY));
          out.payouts = weeks.map(wk => ({ week: wk, label: weekLabel(wk), current: wk === weeks[0], rows: ms.map(m => {
            const done = all.filter(b => b.mentorId === m.id && b.status === 'done' && weekKey(slotMs(b.slot)) === wk);
            const ver = done.filter(b => b.verified); const paid = pays.find(p => p.mentorId === m.id && p.week === wk);
            const po = m.payout || {};
            const details = a.owner ? (po.method === 'bank' ? po.holder + ' · ' + po.bank + ' · A/c ' + po.acc + ' · ' + po.ifsc : po.method === 'upi' ? 'UPI ' + po.upi : 'Not added') : (po.method === 'bank' ? po.bank + ' · A/c ' + maskAcc(po.acc) : po.method === 'upi' ? 'UPI ' + String(po.upi || '').replace(/^(.{2}).*(@.*)$/, '$1•••$2') : 'Not added');
            return { mentorId: m.id, mentor: m.name, sessions: done.length, verified: ver.length, pending: done.length - ver.length, feedback: done.filter(b => fbmap[b.id]).length, amount: ver.reduce((x, b) => x + (b.amount || 0), 0), fees: mentorFees(m), details, hasDetails: !!po.method, paid: paid ? { ref: paid.ref, amount: paid.amount, at: stamp(paid.paidAt) } : null, list: done.map(b => ({ id: b.id, student: b.student, slotLabel: slotLabel(b.slot), amount: b.amount || 0, verified: !!b.verified, feedback: !!fbmap[b.id] })) };
          }).filter(r => r.sessions > 0 || r.paid) }));
        }
        if (can(a, 'alerts')) {
          const ms0 = monthStart(now()); const dl = (await store.all('declog')).filter(d => d.at >= ms0);
          out.alerts = ms.map(m => { const n = dl.filter(d => d.mentorId === m.id && d.at >= ((m.declineReset) || 0)).length; return { mentorId: m.id, mentor: m.name, count: n, limit: sets.declineLimit, level: n === 0 ? 'none' : n < sets.declineLimit ? 'warning' : n === sets.declineLimit ? 'final' : 'over', active: m.active !== false, pausedWhy: m.pausedWhy || '' }; }).filter(x => x.count > 0 || !x.active).sort((x, y) => y.count - x.count);
        }
        if (a.owner) {
          out.mentorsFull = ms.map(m => ({ id: m.id, fees: mentorFees(m), name: m.name, role: m.role, cat: m.cat, about: m.about, exp: m.exp, langs: m.langs, phone: m.phone, phoneShown: showPhone(m.phone), email: m.email || '', payout: m.payout || { method: '' }, active: m.active !== false, perms: m.perms || [], pausedWhy: m.pausedWhy || '', sessions: all.filter(b => b.mentorId === m.id && b.status === 'done').length }));
          out.staff = (await store.all('staff')).sort((x, y) => x.id.localeCompare(y.id)).map(s => Object.assign({}, s, { phoneShown: showPhone(s.phone) }));
        }
        // Email outbox: what each student and mentor was sent (and what is scheduled). Login codes are never shown.
        if (a.owner || can(a, 'bookings')) {
          const mails = (await store.all('mail')).sort((x, y) => y.at - x.at).slice(0, 300);
          out.mail = []; const cache = {};
          for (const x of mails) {
            let body = x.body;
            if (!body && x.bookingId) { cache[x.bookingId] = cache[x.bookingId] || await mailCtx(x.bookingId); if (cache[x.bookingId]) body = compose(x.kind, cache[x.bookingId]).body; }
            out.mail.push({ id: x.id, kind: x.kind, label: MAIL_LABEL[x.kind] || x.kind, to: x.to, toName: x.toName, role: x.role, subject: x.subject, body: body || '', status: x.status, why: x.why || '', bookingId: x.bookingId, at: stamp(x.at), ts: x.at });
          }
          out.mailCap = MAIL_CAP; out.mailToday = ((await store.get('mailcount', dateKey(istParts(now())))) || { n: 0 }).n;
        }
        // The owner sees everyone's activity; a team member or mentor sees only their own.
        out.log = (await store.all('audit')).filter(l => a.owner || l.who === a.name).sort((x, y) => y.at - x.at).slice(0, 50).map(l => stamp(l.at) + ' · ' + l.who + ' · ' + l.text);
        return ok(out);
      }

      if (p1 === 'files' && p2 && method === 'GET') {
        const f = await loadFile(p2); if (!f) return err(404, 'File not found');
        if (f.owner && f.owner.type === 'research' && !can(a, 'research')) return deny();
        if (f.owner && f.owner.type === 'booking' && !can(a, 'bookings')) return deny();
        return ok({ file: { name: f.name, mime: f.mime, data: f.data } });
      }

      // ----- bookings & payments -----
      if (p1 === 'bookings' && p3 === 'action' && method === 'POST') {
        const b = await store.get('booking', p2); if (!b || b.reserved) return err(404, 'Booking not found');
        const act = body.action; let msg = '';
        const needs = { verify: 'transactions', refund: 'transactions' }[act] || 'bookings';
        if (!can(a, needs) && !(needs === 'transactions' && can(a, 'bookings'))) return deny();
        if (act === 'reassign') { const m = await store.get('mentor', body.mentorId); if (!m || m.active === false) return err(400, 'Pick an active mentor'); if (m.id === b.mentorId) return err(400, 'Already with ' + m.name + '.'); if (BLOCKING.includes(b.status) && b.status !== 'done' && slotMs(b.slot) > now() && !(await claimSlot(m.id, b.slot, b.id))) return err(409, m.name + ' already has a session at ' + slotLabel(b.slot) + '. Pick another mentor.'); b.mentorId = m.id; if (b.status !== 'none' && b.status !== 'done') b.status = 'await'; msg = 'reassigned to ' + m.name; b._mail = b.status === 'await' ? 'booked' : ''; }
        else if (act === 'done') { b.status = 'done'; b.verify = b.verify || { mentor: false, student: false }; msg = 'marked completed'; }
        else if (act === 'held') {
          if (b.status !== 'done' && b.status !== 'confirmed') return err(400, 'Only confirmed or completed sessions can be verified.');
          b.status = 'done'; b.verify = { mentor: !!body.mentorOk, student: !!body.studentOk, at: now(), by: a.name };
          b.verified = b.verify.mentor && b.verify.student;
          msg = b.verified ? 'verified as held (mentor and student confirmed on call): counts for payout' : 'verification saved (' + (b.verify.mentor ? 'mentor confirmed' : 'mentor not confirmed') + ', ' + (b.verify.student ? 'student confirmed' : 'student not confirmed') + ')';
        }
        else if (act === 'refund') { if (b.pay !== 'paid' && b.pay !== 'manual') return err(400, 'Only paid bookings can be refunded.'); b.pay = 'refunded'; b.status = 'cancelled'; msg = 'refunded ₹' + (b.amount || 0); b._mail = 'refund'; }
        else if (act === 'resend') { msg = 'confirmation emails resent'; b._mail = b.status === 'confirmed' ? 'resend' : b.status === 'await' ? 'resendreq' : ''; }
        else if (act === 'verify') { if (b.pay !== 'failed' && b.pay !== 'pending') return err(400, 'This payment is already settled.'); if (!clean(body.proof, 200)) return err(400, 'Note what proof you checked.'); b.pay = 'manual'; b.proof = clean(body.proof, 200); if (slotMs(b.slot) > now() + 3600000 && await claimSlot(b.mentorId, b.slot, b.id)) { b.status = 'await'; b.createdAt = now(); msg = 'manually booked after matching UPI ' + b.utr + ' (' + b.proof + ')'; b._mail = 'booked'; } else { b.alts = (await altChoicesFor(b.mentorId)).slice(0, 4).map(x => x.key); b.status = 'repick'; msg = 'payment verified (UPI ' + b.utr + '); original slot was taken, so the student was sent ' + b.alts.length + ' new slots to pick from'; b._mail = 'newtimes'; } }
        else return err(400, 'Unknown action');
        const mailEv = b._mail; delete b._mail;
        await store.put('booking', b.id, b); await audit(a.name, b.id + ' ' + msg);
        if (mailEv === 'resend') { const c = await mailCtx(b.id); await sendMail('student_link', { email: b.email, name: b.student, role: 'student' }, c); await sendMail('mentor_confirmed', { email: c.m.email, name: c.m.name, role: 'mentor' }, c); }
        else if (mailEv === 'resendreq') { const c = await mailCtx(b.id); await sendMail('student_paid', { email: b.email, name: b.student, role: 'student' }, c); await sendMail('mentor_request', { email: c.m.email, name: c.m.name, role: 'mentor' }, c); }
        else await bookingMails(mailEv || 'changed', b.id);
        return ok({ done: true, msg });
      }

      // ----- research desk -----
      if (p1 === 'research' && p3 === 'action' && method === 'POST') {
        if (!can(a, 'research')) return deny();
        const r = await store.get('research', p2); if (!r || r.reserved) return err(404, 'Submission not found');
        const act = body.action; let msg = '';
        if (act === 'assign') {
          if (!body.to) { r.assignee = null; msg = 'unassigned'; }
          else { const [kind, id] = String(body.to).split(':'); const who = kind === 'staff' ? await store.get('staff', id) : kind === 'mentor' ? await store.get('mentor', id) : null; if (!who) return err(400, 'Pick a reviewer'); r.assignee = { kind, id }; if (r.status === 'received') r.status = 'review'; msg = 'assigned to ' + who.name; }
        } else if (act === 'start') { if (r.status !== 'received') return err(400, 'Already in review or done.'); r.status = 'review'; if (!r.assignee && a.kind !== 'owner') r.assignee = { kind: a.kind, id: a.id }; msg = 'review started'; }
        else if (act === 'result') {
          if (r.pay !== 'paid' && r.pay !== 'manual') return err(400, 'Payment is not complete for this submission.');
          const plag = num(body.plag, 0, 100), aiP = num(body.ai, 0, 100), summary = clean(body.summary, 2000);
          if (plag === null || aiP === null) return err(400, 'Enter similarity and AI-content percentages between 0 and 100.');
          if (summary.length < 10) return err(400, 'Write a short summary for the student.');
          let report = r.result && r.result.report || null;
          if (body.report && body.report.data) { const c = checkFile(body.report, 'report'); if (c.error) return err(400, c.error); report = await saveFile(c.file, { type: 'research', id: r.id }); }
          r.result = { plag, ai: aiP, summary, report, at: now(), by: a.name }; r.status = 'done'; msg = 'result uploaded (similarity ' + plag + '%, AI ' + aiP + '%)'; r._mail = 'research_result';
        } else if (act === 'markpaid') { if (r.pay !== 'failed') return err(400, 'Payment is already settled.'); if (!clean(body.proof, 200)) return err(400, 'Note what proof you checked.'); r.pay = 'manual'; r.status = 'received'; r.dueAt = now() + 2 * DAY; msg = 'payment verified manually (' + clean(body.proof, 200) + ')'; r._mail = 'research_paid'; }
        else return err(400, 'Unknown action');
        const rm = r._mail; delete r._mail;
        await store.put('research', r.id, r); await audit(a.name, r.id + ' ' + msg);
        if (rm) await sendMail(rm, { email: r.email, name: r.name, role: 'student' }, { r, wa: sets.waGroup });
        return ok({ done: true, msg });
      }

      // ----- payouts -----
      if (p1 === 'payouts' && method === 'POST') {
        if (!can(a, 'payouts')) return deny();
        const m = await store.get('mentor', body.mentorId); if (!m) return err(404, 'Mentor not found');
        const wk = String(body.week || ''); if (!/^\d{4}-\d\d-\d\d$/.test(wk)) return err(400, 'Pick a week');
        if (wk === weekKey(now())) return err(400, 'Payouts are made after the week ends. This week is still running.');
        const ref = clean(body.ref, 60); if (ref.length < 4) return err(400, 'Enter the payment reference (UTR or transaction ID).');
        if (await store.get('payout', m.id + '|' + wk)) return err(400, 'This week is already marked paid for ' + m.name + '.');
        const ver = (await bookings()).filter(b => b.mentorId === m.id && b.status === 'done' && b.verified && weekKey(slotMs(b.slot)) === wk);
        if (!ver.length) return err(400, 'No verified sessions to pay for this week.');
        const amount = ver.reduce((x, b) => x + (b.amount || 0), 0);
        if (!amount) return err(400, 'These were free sessions, so there is nothing to pay.');
        await store.put('payout', m.id + '|' + wk, { mentorId: m.id, week: wk, sessions: ver.length, amount, ref, paidAt: now(), by: a.name });
        await audit(a.name, 'paid ₹' + amount + ' to ' + m.name + ' for ' + ver.length + ' session(s), week ' + weekLabel(wk) + ' (' + ref + ')');
        return ok({ done: true, msg: '₹' + amount + ' marked paid to ' + m.name });
      }

      // ----- requests -----
      if (p1 === 'launch' && method === 'POST') { if (!can(a, 'requests')) return deny(); const live = (await store.get('meta', 'live')) || {}; live[body.id] = true; await store.put('meta', 'live', live); await audit(a.name, 'opened path ' + body.id); return ok({ done: true }); }

      // ----- owner-only: mentors, team, settings, reset -----
      if (['mentors', 'team', 'settings', 'reset'].includes(p1) && !a.owner) return err(403, 'Only the owner admin can do this.');
      if (p1 === 'reset' && method === 'POST') { if (!demoMode(env)) return err(403, 'Reset is only available on the demo site.'); if (!seeding) seeding = seed().finally(() => { seeding = null; }); await seeding; const tok = await newSession('owner', ADMIN_EMAIL, 12); await audit('admin', 'demo data reset'); return ok({ token: tok }); }
      if (p1 === 'settings' && method === 'PUT') {
        const v = { checkFee: num(body.checkFee, 0, 100000), removeFee: num(body.removeFee, 0, 100000), declineLimit: num(body.declineLimit, 1, 20) };
        for (const k in v) if (v[k] === null || v[k] !== Math.round(v[k])) return err(400, 'Check the value for ' + ({ checkFee: 'plagiarism check fee', removeFee: 'removal help fee', declineLimit: 'decline limit' })[k] + ' (whole numbers only).');
        const wa = txt(body.waGroup);
        if (wa && !/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]{10,40}$/.test(wa)) return err(400, 'Paste the WhatsApp group invite link, for example https://chat.whatsapp.com/AbCdEf123456');
        const next = Object.assign({}, sets, v, { autoPause: !!body.autoPause, waGroup: wa });
        delete next.basePrice; delete next.sessionFee;
        await store.put('meta', 'settings', next); await audit('admin', 'settings updated');
        return ok({ saved: true });
      }
      // Session fees for every mentor at once: { fees: { m1: { p10, p20 }, ... } }
      if (p1 === 'fees' && method === 'PUT') {
        const ms = await mentors(); const changes = [];
        for (const m of ms) {
          const f = (body.fees || {})[m.id]; if (!f) continue;
          const p10 = num(f.p10, 0, 100000), p20 = num(f.p20, 0, 100000);
          if (p10 === null || p20 === null || p10 !== Math.round(p10) || p20 !== Math.round(p20)) return err(400, 'Check the fees for ' + m.name + ': whole rupees from 0 to 100000.');
          const old = mentorFees(m); if (old.p10 !== p10 || old.p20 !== p20) { m.fees = { p10, p20 }; changes.push(m); }
        }
        for (const m of changes) { await store.put('mentor', m.id, m); await audit('admin', 'session fees for ' + m.name + ' set to ₹' + m.fees.p10 + ' (10 min) and ₹' + m.fees.p20 + ' (20 min)'); }
        return ok({ saved: changes.length, msg: changes.length ? 'Fees updated for ' + changes.length + ' mentor' + (changes.length > 1 ? 's' : '') + '. Students see the new prices now.' : 'No fee changed.' });
      }
      if (p1 === 'mentors' && !p2 && method === 'POST') {
        const name = clean(body.name, 80), role = clean(body.role, 80), catId = String(body.cat || ''), phone = normPhone(body.phone), email = clean(body.email, 120);
        if (name.length < 3) return err(400, 'Enter the mentor’s full name.');
        if (!PATHS.some(p => p.id === catId && !p.other)) return err(400, 'Choose a category.');
        if (!validName(name)) return err(400, 'Enter the mentor’s full name using letters only.');
        if (!validEmail(email)) return err(400, 'Enter a valid email address. The mentor logs in with it and gets every notification there.');
        if (!phone) return err(400, 'Enter a valid 10-digit mobile number.');
        const f10 = num(body.fees && body.fees.p10, 0, 100000), f20 = num(body.fees && body.fees.p20, 0, 100000);
        if (f10 === null || f20 === null || f10 !== Math.round(f10) || f20 !== Math.round(f20)) return err(400, 'Enter the 10-minute and 20-minute fees in whole rupees (0 for free).');
        const ms = await mentors(); const staff = await store.all('staff'); const em = email.toLowerCase();
        if (ms.some(m => m.phone === phone && m.id !== body.id) || staff.some(s => s.phone === phone)) return err(409, 'This mobile number is already registered.');
        if (ms.some(m => String(m.email || '').toLowerCase() === em && m.id !== body.id) || staff.some(s => String(s.email || '').toLowerCase() === em)) return err(409, 'This email is already registered.');
        const po = body.payout || {}; let payout = { method: '' };
        if (po.method === 'upi') { const upi = clean(po.upi, 60); if (!/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(upi)) return err(400, 'Enter a valid UPI ID, for example name@okaxis.'); payout = { method: 'upi', upi }; }
        else if (po.method === 'bank') { const acc = String(po.acc || '').replace(/\s/g, ''), ifsc = clean(po.ifsc, 11).toUpperCase(); if (!/^\d{9,18}$/.test(acc)) return err(400, 'Enter a valid bank account number (9 to 18 digits).'); if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return err(400, 'Enter a valid IFSC code, for example HDFC0001234.'); payout = { method: 'bank', holder: clean(po.holder, 80) || name, acc, ifsc, bank: clean(po.bank, 60) }; }
        let m;
        if (body.id) { m = await store.get('mentor', body.id); if (!m) return err(404, 'Mentor not found'); Object.assign(m, { name, role: role || m.role, cat: catId, about: clean(body.about, 400) || m.about, exp: clean(body.exp, 40) || m.exp, langs: clean(body.langs, 80) || m.langs, phone, email: em, fees: { p10: f10, p20: f20 }, payout: payout.method ? payout : m.payout }); }
        else {
          const n = ms.reduce((mx, x) => Math.max(mx, parseInt(x.id.slice(1)) || 0), 0) + 1;
          m = { id: 'm' + n, cat: catId, name, role: role || (PATHS.find(p => p.id === catId).name + ' mentor'), about: clean(body.about, 400) || 'New mentor on Legiloom Academia.', exp: clean(body.exp, 40) || 'Experienced mentor', langs: clean(body.langs, 80) || 'English', phone, email: em, fees: { p10: f10, p20: f20 }, payout, avail: defaultAvail(), active: true, perms: [], joined: now() };
        }
        await store.put('mentor', m.id, m); await audit('admin', (body.id ? 'updated mentor ' : 'registered mentor ') + m.name + ' (' + catId + ')');
        return ok({ done: true, id: m.id, msg: (body.id ? 'Saved ' : 'Registered ') + m.name + '. They log in with ' + em + '.' });
      }
      if (p1 === 'mentors' && p2 && p3 === 'action' && method === 'POST') {
        const m = await store.get('mentor', p2); if (!m) return err(404, 'Mentor not found');
        let msg = '';
        if (body.action === 'pause') { m.active = false; m.pausedAt = now(); m.pausedWhy = clean(body.reason, 120) || 'Paused by admin'; msg = 'access revoked'; }
        else if (body.action === 'restore') { m.active = true; m.pausedWhy = ''; m.declineReset = now(); msg = 'access restored (decline warnings reset)'; }
        else if (body.action === 'perms') { m.perms = (body.perms || []).filter(p => PERM_IDS.includes(p)); msg = 'extra access set to: ' + (m.perms.join(', ') || 'none'); }
        else if (body.action === 'cleardeclines') { m.declineReset = now(); msg = 'decline warnings cleared'; }
        else return err(400, 'Unknown action');
        await store.put('mentor', m.id, m); await audit('admin', m.name + ' ' + msg);
        return ok({ done: true, msg: m.name + ': ' + msg });
      }
      if (p1 === 'team' && !p2 && method === 'POST') {
        const name = clean(body.name, 80), phone = normPhone(body.phone), email = clean(body.email, 120);
        if (name.length < 3) return err(400, 'Enter the team member’s full name.');
        if (!validName(name)) return err(400, 'Enter the team member’s full name using letters only.');
        if (!validEmail(email)) return err(400, 'Enter a valid email address. Team members log in with it.');
        if (!phone) return err(400, 'Enter a valid 10-digit mobile number.');
        const staff = await store.all('staff'); const ms = await mentors(); const em = email.toLowerCase();
        if (staff.some(s => s.phone === phone && s.id !== body.id) || ms.some(m => m.phone === phone)) return err(409, 'This mobile number is already registered.');
        if (staff.some(s => String(s.email || '').toLowerCase() === em && s.id !== body.id) || ms.some(m => String(m.email || '').toLowerCase() === em)) return err(409, 'This email is already registered.');
        const perms = (body.perms || []).filter(p => PERM_IDS.includes(p));
        let s;
        if (body.id) { s = await store.get('staff', body.id); if (!s) return err(404, 'Team member not found'); Object.assign(s, { name, phone, email: em, title: clean(body.title, 60), perms }); }
        else { const n = staff.reduce((mx, x) => Math.max(mx, parseInt(x.id.slice(1)) || 0), 0) + 1; s = { id: 's' + n, name, phone, email: em, title: clean(body.title, 60) || 'Team member', perms, active: true, joined: now() }; }
        await store.put('staff', s.id, s); await audit('admin', (body.id ? 'updated team member ' : 'added team member ') + s.name + ' (access: ' + (perms.join(', ') || 'none') + ')');
        return ok({ done: true, id: s.id, msg: (body.id ? 'Saved ' : 'Added ') + s.name + '. They log in from Admin → Team member with ' + em + '.' });
      }
      if (p1 === 'team' && p2 && p3 === 'action' && method === 'POST') {
        const s = await store.get('staff', p2); if (!s) return err(404, 'Team member not found');
        let msg = '';
        if (body.action === 'revoke') { s.active = false; msg = 'access revoked'; }
        else if (body.action === 'restore') { s.active = true; msg = 'access restored'; }
        else if (body.action === 'perms') { s.perms = (body.perms || []).filter(p => PERM_IDS.includes(p)); msg = 'access set to: ' + (s.perms.join(', ') || 'none'); }
        else return err(400, 'Unknown action');
        await store.put('staff', s.id, s); await audit('admin', s.name + ' ' + msg);
        return ok({ done: true, msg: s.name + ': ' + msg });
      }
      return err(404, 'Not found');
    }
    return err(404, 'Not found');
  }

  async function health() {
    let timer;
    try {
      await Promise.race([store.ping(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out after 3000 ms')), 3000); })]);
    } catch (e) {
      console.error('Health check failed:', e);
      return { status: 503, data: DOWN };
    } finally { clearTimeout(timer); }
    return ok({ ok: true, db: true, ai: !!ai, calls: 'zoom', mail: 'outbox', demo: DEMO });
  }

  return {
    async handle(method, path, body, token, ip) {
      // Ahead of seeding and mail: both use the database, so either can throw or hang when it is down.
      if (isHealth(path)) return health();
      await ensureSeed();
      try { await processMail(); } catch (e) { /* never block a request on email */ }
      try { return await route(method, path, body, token, ip); }
      catch (e) { if (env.DEBUG_ERRORS) console.error(e); return { status: 500, data: { error: 'Something went wrong. Please try again.' } }; }
    }
  };
}

// ---------- Gemini (server side only; the key never reaches the browser) ----------
export function geminiClient(apiKey, model) {
  if (!apiKey) return null;
  model = model || 'gemini-3.1-flash-lite';
  const ids = PATHS.map(p => p.id + ' (' + p.name + ')').join(', ');
  const sys = 'You are the expert AI career guide on Legiloom Academia, an Indian mentoring platform for law students and CLAT aspirants. ' +
    'Reply ONLY with JSON: {"category": one of [' + PATHS.map(p => '"' + p.id + '"').join(', ') + '], "summary": string, "steps": [string, ...], "mentor": string}. ' +
    'Categories: ' + ids + '. Use "research" for research papers, publications, plagiarism, theses; "clat" for CLAT/NLU/law entrance; "moot" for moot courts; "adr" for arbitration/mediation/negotiation; "internship" for internships; "other" for anything not covered (for example LLM abroad, AIBE, UPSC). ' +
    '"summary": 3 to 5 sentences (about 80-120 words) that show real knowledge of Indian legal education and law careers: acknowledge the student\'s situation, explain what matters most and why, and mention specific, accurate Indian context where helpful (exams, bodies like BCI/ICSI/NLUs, statutes, databases such as SCC Online or Manupatra). ' +
    '"steps": 4 or 5 concrete, practical next steps, each one sentence. "mentor": one or two sentences on how a Legiloom Academia mentor in that category can help. ' +
    'Indian criminal law: since 1 July 2024 the Bharatiya Nyaya Sanhita (BNS) replaced the IPC, the Bharatiya Nagarik Suraksha Sanhita (BNSS) replaced the CrPC, and the Bharatiya Sakshya Adhiniyam (BSA) replaced the Indian Evidence Act. Always use the new names; you may give the old name in brackets once for clarity. The CPC, the Transfer of Property Act, the Contract Act and the Constitution are unchanged. ' +
    'Be warm, specific and confident but honest. Do not give legal advice on a specific case, do not promise results, no markdown, no emojis. Write plainly, like an experienced mentor talking to a student: short sentences, concrete facts, no filler. Do not praise the question, do not use buzzwords such as journey, navigate, landscape, unlock, leverage, empower, seamless or holistic, and do not use em dashes. If the question is unrelated to law careers or education, use "counsel" and gently steer back.';
  async function ask(m, q) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) + ':generateContent', {
        method: 'POST', signal: ctl.signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: 'user', parts: [{ text: q }] }], generationConfig: { temperature: 0.5, maxOutputTokens: 2048, responseMimeType: 'application/json' } })
      });
      if (!r.ok) { let msg = ''; try { const raw = await r.text(); try { msg = (JSON.parse(raw).error || {}).message || raw; } catch (e) { msg = raw; } } catch (e) {} return { status: r.status, msg: String(msg).replace(/\s+/g, ' ').slice(0, 90) || 'empty body' }; }
      const j = await r.json();
      const txt = (((j.candidates || [])[0] || {}).content || {}).parts?.map(p => p.text || '').join('') || '';
      const mm = txt.match(/\{[\s\S]*\}/); if (!mm) return { status: 502 };
      return { data: JSON.parse(mm[0]) };
    } catch (e) { return { status: 599 }; } finally { clearTimeout(t); }
  }
  // Free-tier limits and busy periods are per model, so on "not found", "bad request", "too many requests"
  // or "overloaded" (500/502/503) try the next free model, within about 20 seconds in total.
  const models = [...new Set([model, 'gemini-flash-lite-latest', 'gemini-flash-latest'])];
  const fn = async function (q) {
    let r = { status: 0 }; const start = Date.now(); const tries = [];
    for (const m of models) {
      if (tries.length && Date.now() - start > 12000) break;
      r = await ask(m, q); tries.push(m + ':' + (r.data ? 200 : r.status + (r.msg ? ' (' + r.msg + ')' : '')));
      if (r.data || ![400, 404, 429, 500, 502, 503].includes(r.status)) break;
    }
    fn.last = { tries: tries.join(' '), status: r.data ? 200 : r.status };
    return r.data || null;
  };
  fn.last = null;
  return fn;
}
