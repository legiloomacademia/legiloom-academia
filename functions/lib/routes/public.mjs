// Public routes: mentors, reviews, slots, challenge, guide, interest.
import { PATHS } from '../../../public/config.mjs';
import { DAY, stamp } from '../../../public/time.mjs';
import { rnd, clean, oneLine, maskContact } from '../util.mjs';
import { mentorFees, catsOf } from '../bookings.mjs';
import { SUGG, classify, redactForAi } from '../ai.mjs';
import { validateForm, normPhone } from '../../../public/validate.mjs';

export async function handle(ctx, req) {
  const { store, ai, now, ok, err, badFields, limit, checkChallenge, settings, mentors, pathsLive, slotsFor } = ctx;
  const { method, seg, body, ip } = req;
  const p0 = seg[0], p1 = seg[1], p2 = seg[2], p3 = seg[3];
    if (p0 === 'mentors' && method === 'GET') {
      const ms = await mentors(); const sets = await settings();
      return ok({ paths: await pathsLive(ms), fees: { check: sets.checkFee, removePct: sets.removePct }, waGroup: sets.waGroup || '',
        mentors: ms.filter(m => m.active !== false && !m.hidden).map(m => ({ id: m.id, cat: m.cat, cats: catsOf(m), name: m.name, role: m.role, about: m.about, exp: m.exp, langs: m.langs, fees: mentorFees(m) })) });
    }
    // Public reviews: every rating students left after a session (first name and initial only).
    if (p0 === 'reviews' && method === 'GET') {
      const ms = await mentors(); const mmap = {}; ms.forEach(m => { mmap[m.id] = m; });
      const fbs = (await store.all('feedback')).filter(f => f.held !== 'no').sort((x, y) => y.at - x.at);
      const list = [];
      for (const f of fbs) {
        const b = await store.get('booking', f.bookingId); if (!b) continue; const mm = mmap[f.mentorId] || {};
        const parts = String(b.student || 'Student').trim().split(/\s+/);
        list.push({ rating: f.rating, text: maskContact(f.text || ''), who: parts[0] + (parts[1] ? ' ' + parts[1][0] + '.' : ''), college: b.college || '', mentor: mm.name || '', path: catsOf(mm).map(c => (PATHS.find(x => x.id === c) || {}).name).filter(Boolean).join(' · '), at: stamp(f.at).split(',')[0] });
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
      if (ai) { try { const r = await ai(redactForAi(q)); if (r && PATHS.some(x => x.id === r.category) && r.summary) { cat = r.category; res = { summary: clean(r.summary, 1500), steps: (Array.isArray(r.steps) ? r.steps : []).map(s => clean(s, 300)).filter(Boolean).slice(0, 6), mentor: clean(r.mentor, 500) }; source = 'gemini'; } } catch (e) { /* fall back */ } }
      if (!cat) { cat = classify(q); res = SUGG[cat]; }
      const p = (await pathsLive()).find(x => x.id === cat);
      // aiStatus: which Gemini models were tried and their HTTP status (429 = free-tier limit, 503 = busy), only when the built-in answer was used
      return ok({ category: cat, name: p.name, avail: p.avail, other: !!p.other, free: false, summary: res.summary, steps: res.steps, mentor: res.mentor, answer: res.summary, source, aiStatus: source === 'demo' && ai && ai.last ? ai.last.tries : undefined });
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
      await store.put('interest', id, { path: path2.id, phone, name: oneLine(body.name, 80), email: clean(body.email, 120), price: oneLine(body.price, 30), note: clean(body.note, 800), at: now() });
      return ok({ saved: true });
    }
  return null;
}
