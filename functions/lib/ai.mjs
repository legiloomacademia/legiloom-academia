import { PATHS } from '../../public/config.mjs';

export const SUGG = {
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
export function classify(q) {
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

// Everything Gemini may see of a student's text. Order matters: links first (they hold digits and @), then emails, ids, numbers.
// shortcut: names and colleges in free text are not removed; upgrade if the client wants a stricter filter or a paid tier without training use (Q20)
export function redactForAi(q) {
  return String(q == null ? '' : q)
    .replace(/(?:https?:\/\/|www\.)\S+/gi, '[link]')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .replace(/\b(?:BK|RS)-\d+\b/gi, '[id]')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, m => (m.replace(/\D/g, '').length >= 8 ? '[number]' : m))
    .replace(/\d{8,}/g, '[number]');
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
      if (!r.ok) return { status: r.status };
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
      r = await ask(m, q); tries.push(m + ':' + (r.data ? 200 : r.status));
      if (r.data || ![400, 404, 429, 500, 502, 503].includes(r.status)) break;
    }
    fn.last = { tries: tries.join(' '), status: r.data ? 200 : r.status };
    return r.data || null;
  };
  fn.last = null;
  return fn;
}
