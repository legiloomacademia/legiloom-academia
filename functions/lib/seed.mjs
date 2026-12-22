// The sample data for the demo and staging sites, and the code that loads it.
import { MASK } from './mail.mjs';
import { DEFAULT_SETTINGS, DEFAULT_TIMES, HOURS, BLOCKING, demoMode, TERMS_VERSION, PRIVACY_VERSION } from '../../public/config.mjs';
import { IST, DAY, istParts, dateKey, slotKey, slotMs, slotLabel, monthStart, weekKey } from '../../public/time.mjs';
import { removePrice } from '../../public/validate.mjs';
import { rnd, digits, maskContact } from './util.mjs';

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
export const defaultAvail = () => [0, 1, 2, 3, 4, 5, 6].flatMap(d => DEFAULT_TIMES.map(h => d + '-' + h));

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
// The known access token of a sample booking or submission (demo only), so the demo guide and the tests can open it.
export const demoToken = id => ('demo-' + id + '-xxxxxxxxxxxxxxxxxxxxxx').slice(0, 22);
export const SEED_VERSION = 13;   // bump when the sample data changes: the site reloads it once on next start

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

export function createSeed({ store, now, env, fileRows, compose, grantAccess }) {
  // Sample outbox for the showcase bookings, so the admin's Emails tab shows each kind of message.
  function seedMails(t, S, rows) {
    const out = []; const ms = {}; MENTORS.forEach(m => { ms[m.id] = m; });
    const sets = Object.assign({}, DEFAULT_SETTINGS);
    const ctx = b => ({ b, m: ms[b.mentorId], wa: sets.waGroup, when: slotLabel(b.slot) + ' IST', dur: (b.duration || 20) + '-minute', fee: b.amount ? '₹' + b.amount : 'Free', token: MASK });
    const add = (kind, b, toStudent, at, status, cond) => {
      const c = ctx(b); const m = compose(kind, c);
      const to = toStudent ? { email: b.email, name: b.student, role: 'student' } : { email: ms[b.mentorId].email, name: ms[b.mentorId].name, role: 'mentor' };
      const id = 'ML' + at + rnd(4);   // the row keeps its id, as sendMail's do: cancelling or sending it later writes it back by id
      out.push(['mail', id, { id, kind, to: to.email, toName: to.name, role: to.role, bookingId: b.id, created: Math.min(at, t), at, status, cond: cond || null, subject: m.subject, body: status === 'sent' ? m.body : undefined }]);
    };
    const by = id => S.bookings.find(b => b.id === id);
    const b1 = by('BK-2001'), b3 = by('BK-2003'), b4 = by('BK-2004');
    add('student_paid', b1, true, b1.createdAt + 60000, 'sent'); add('mentor_request', b1, false, b1.createdAt + 60000, 'sent');
    add('mentor_confirmed', b1, false, t - 26 * 3600000, 'sent'); add('student_link', b1, true, b1.link.at, 'sent');
    const c1 = { status: 'confirmed', mentorId: b1.mentorId, slot: b1.slot }; const p1 = istParts(slotMs(b1.slot));
    add('student_reminder', b1, true, slotMs(b1.slot) - 3600000, 'scheduled', c1);
    add('mentor_today', b1, false, Math.min(Date.UTC(p1.y, p1.m, p1.d, 8) - IST, slotMs(b1.slot) - 3600000), 'scheduled', c1);
    add('student_paid', b3, true, b3.createdAt + 60000, 'sent'); add('student_newtimes', b3, true, t - 25 * 3600000, 'sent');
    add('student_paid', b4, true, b4.createdAt + 60000, 'sent'); add('mentor_request', b4, false, b4.createdAt + 60000, 'sent');
    const c4 = { status: 'await', mentorId: b4.mentorId, slot: b4.slot };
    add('mentor_pending', b4, false, b4.createdAt + 4 * 3600000, 'scheduled', c4); add('mentor_pending', b4, false, b4.createdAt + 9 * 3600000, 'scheduled', c4);
    return out;
  }
  // Builds the sample data, then swaps it in as one step (a single D1 transaction), so a request that
  // arrives during a reset sees either the old data or the new data, never an empty database it would reseed.
  async function seed() {
    if (!demoMode(env)) throw new Error('Sample data is only for demo mode.');   // it replaces the whole database
    const t = now();
    const S = seedAll(t);
    const rows = [];
    for (const m of MENTORS) rows.push(['mentor', m.id, Object.assign({}, m, { avail: defaultAvail(), active: true, perms: [], joined: t - 120 * DAY })]);
    for (const s of STAFF) rows.push(['staff', s.id, Object.assign({}, s, { active: true, joined: t - 60 * DAY })]);
    const slotRows = [];
    const slotRow = (b, slot, state) => slotRows.push({ mentorId: b.mentorId, slot, bookingId: b.id, state, expiresAt: null });
    for (const b of S.bookings) {
      rows.push(['booking', b.id, b]);
      if (BLOCKING.includes(b.status)) slotRow(b, b.slot, 'booked');
      if (b.status === 'repick') (b.alts || []).forEach(k => slotRow(b, k, 'offered'));
    }
    for (const f of S.files) rows.push(...fileRows(f));
    S.feedback.forEach(f => rows.push(['feedback', f.bookingId, f]));
    S.msgs.forEach((m, k) => rows.push(['msg', m.b + ':' + m.at + ':' + k, m]));
    S.declog.forEach((d, k) => rows.push(['declog', d.mentorId + ':' + d.at + ':' + k, d]));
    SEED_INTEREST.forEach((r, k) => rows.push(['interest', r[0] + ':' + r[1], { path: r[0], phone: r[1], email: r[2], price: r[3], note: r[4], name: r[5], at: t - (k * 7 + 2) * 3600000 }]));
    SEED_RESEARCH.forEach((r, k) => {
      const id = 'RS-' + (1001 + k); const created = t - r[7] * 3600000;
      const paper = { id: 'F' + rnd(10), name: r[3].replace(/[^A-Za-z0-9 ,._-]/g, '').slice(0, 60) + '.pdf', mime: 'application/pdf', data: makePdf(r[3], ['Author: ' + r[0], r[2], '', 'Submitted for plagiarism and AI-content check (demo file).']), owner: { type: 'research', id } };
      rows.push(...fileRows(paper));
      const rec = { id, name: r[0], phone: r[1], email: r[0].split(' ')[0].toLowerCase() + '@example.com', college: r[2], title: r[3], ptype: r[4], service: r[5], ...(r[5] === 'remove' ? { words: 4000, removePct: DEFAULT_SETTINGS.removePct, fee: removePrice(4000, DEFAULT_SETTINGS.removePct) } : { fee: DEFAULT_SETTINGS.checkFee }), pay: 'paid', utr: digits(12), status: r[6], createdAt: created, dueAt: created + 2 * DAY, file: { id: paper.id, name: paper.name }, assignee: r[9] ? { kind: 'staff', id: r[9] } : null, result: null };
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
    // x.id is the row key (the token's hash); rows from before hashing have no id, hold a token, and are dropped
    try { for (const x of await store.all('sess')) if (x && x.id && x.role === 'owner' && x.exp > t) rows.push(['sess', x.id, x]); } catch (e) {}
    // sample students are adults who accepted the current terms
    for (const r of rows) if (r[0] === 'booking' || r[0] === 'research') {
      Object.assign(r[2], { adult: true, consent: { terms: TERMS_VERSION, privacy: PRIVACY_VERSION, at: r[2].createdAt || t } });
    }
    rows.push(...seedMails(t, S, rows));
    for (const r of rows) if (r[0] === 'booking' || r[0] === 'research') await grantAccess(r[2], demoToken(r[1]));
    await store.replaceAll(rows, slotRows);
  }
  let seeding = null; // one seed at a time per server instance
  async function seedOnce() {
    if (!seeding) seeding = seed().finally(() => { seeding = null; });
    await seeding;
  }
  async function ensureSeed() {
    if (!demoMode(env)) return;
    const m = await store.get('meta', 'seed');
    if (m && (m.v || 1) >= SEED_VERSION) return;
    await seedOnce();
  }
  return { seed, ensureSeed, seedOnce };
}
