// Site constants shared by the server and the page.
// ---------- career paths ----------
// avail = has mentors / bookable. Corporate opens when the admin launches it or registers a mentor in it.
// "other" is the "Something else" request form.
export const PATHS = [
  { id: 'research', name: 'Research & Publication', blurb: 'Paper guidance, plagiarism & AI check', avail: true },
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
export const PERM_IDS = PERMS.map(p => p[0]);
// Session fees are set per mentor (10-min and 20-min); the student pays only the mentor's fee, no platform fee.
// waGroup: the public WhatsApp help group invite link shown on the site (admin sets it in Settings).
// removePct: the price of check + removal help, as a percentage of the paper's word count; 0 = free. Settings saved before Task 38 hold a fixed removeFee, which nothing reads.
export const DEFAULT_SETTINGS = { checkFee: 149, removePct: 15, declineLimit: 3, autoPause: true, waGroup: 'https://chat.whatsapp.com/DemoLinkLegiloom2026' };
export const DURATIONS = [10, 20];
export const MAX_FILE_MB = 10;   // upload limit; the MAX_FILE_MB variable overrides it, and the page gets the one in force from /api/health
// Date each legal text went live; change it with the text (stored with each booking from Task 26A).
export const TERMS_VERSION = '2026-12-13';
export const PRIVACY_VERSION = '2026-12-13';
export const HELPLINE = '+91 93419 00487';   // the one helpline: website footer, help box, legal pages and emails
export const SUPPORT_EMAIL = 'support.legiloomacademia@gmail.com';   // the one support address: error pages and emails
export const REPLY_HOURS = 12;   // mentors confirm a request within this many hours
// ---------- form validation (shared by the site and the server, so both apply the same rules) ----------
export const DEGREES = ['BA LLB', 'BBA LLB', 'B.Com LLB', 'LLB (3-year)', 'LLM', 'Class 12 / CLAT aspirant', 'Other'];
export const SEMS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Graduated', 'Not applicable'];
export const LANGS = ['English', 'Hindi', 'Marathi', 'Other'];
export const PTYPES = ['Journal article', 'Seminar paper', 'Dissertation / thesis chapter', 'Conference paper', 'Other'];
// The times a mentor can open, IST; 18.5 = 6:30 PM. 12, 3 and 5 PM stay so no time a mentor opened before disappears.
export const HOURS = [9, 10, 12, 15, 17, 18, 18.5, 19, 19.5, 20, 20.5, 21, 21.5];
// Every mentor's starting week: 9 and 10 AM, then every half hour from 6:00 to 9:30 PM, every day.
export const DEFAULT_TIMES = [9, 10, 18, 18.5, 19, 19.5, 20, 20.5, 21, 21.5];
export const BLOCKING = ['await', 'confirmed', 'done'];
// Demo settings count only when the host in SITE_URL is local or staging. Anywhere else demo mode stays off, and while
// either setting is present (whatever its value) core.mjs refuses every request, so real data is never replaced.
export const demoHost = env => { try { const h = new URL(env.SITE_URL).hostname; return h === 'localhost' || h === '127.0.0.1' || h.includes('staging'); } catch (e) { return false; } };
export const demoMode = env => !!env && env.DEMO_MODE === 'true' && demoHost(env);
export const demoBlocked = env => !!(env.DEMO_MODE || env.DEMO_SHOW_OTP) && !demoHost(env);
