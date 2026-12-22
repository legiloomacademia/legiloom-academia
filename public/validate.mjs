// Form checks and text helpers shared by the page and the Pages Function.
import { DEGREES, SEMS, LANGS, PTYPES, DURATIONS } from './config.mjs';

const EMAIL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._%+-]{0,62}[A-Za-z0-9_%+-])?@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;
const NAME_RE = /^\p{L}[\p{L}\p{M} .'-]{1,59}$/u;
export const txt = v => String(v == null ? '' : v).trim();
const wordCount = s => (txt(s).match(/\p{L}{2,}/gu) || []).length;
// "Real" text: long enough, enough real words, not one key held down (stops entries like "jsjksjsyj .")
export function sensible(s, minChars, minWords) { const t = txt(s); return t.length >= minChars && wordCount(t) >= minWords && !/(.)\1{4,}/.test(t) && /[aeiouy]/i.test(t); }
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
  ptype: 'Choose the type of paper.', words: 'Enter the number of words in your paper: a whole number from 100 to 100000.', note: 'Describe what you need in at least one clear sentence (15+ characters, 4+ words).',
  price: 'Choose what you are ready to pay for a session.',
  adult: 'Tell us whether you are 18 or older.',
  guardianName: "Enter your parent's or guardian's full name.",
  guardianEmail: "Enter your parent's or guardian's email address.",
  guardianSame: "Use your parent's or guardian's own email.",
  guardianAgree: 'Your parent or guardian must agree before you continue.'
};
export function wholeNumber(v, lo, hi) { return /^\d+$/.test(txt(v)) && Number(v) >= lo && Number(v) <= hi; }
// The rupee price of check + removal help. The rate has up to 2 decimals, so it is counted in hundredths: a plain product can land just under a half rupee.
// No minimum, except that Razorpay cannot take less than ₹1.
export function removePrice(words, pct) { return pct > 0 ? Math.max(1, Math.round(words * Math.round(pct * 100) / 10000)) : 0; }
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
    if (f.service === 'remove') need('words', wholeNumber(f.words, 100, 100000));
  } else if (kind === 'other') {
    need('note', sensible(f.note, 15, 4) && txt(f.note).length <= 800);
    need('price', !!txt(f.price));
  } else if (kind === 'interest') {
    delete e.name; // the coming-soon form asks only for contact details
    need('price', !!txt(f.price));
  }
  if (kind === 'booking' || kind === 'research') {
    if (typeof f.adult !== 'boolean') e.adult = MSG.adult;
    else if (!f.adult) {
      const g = f.guardian || {};
      need('guardianName', validName(g.name));
      if (!validEmail(g.email)) e.guardianEmail = MSG.guardianEmail;
      else if (txt(g.email).toLowerCase() === txt(f.email).toLowerCase()) e.guardianEmail = MSG.guardianSame;
      need('guardianAgree', g.agree === true);
    }
  }
  return e;
}

export function normPhone(s) { const d = String(s || '').replace(/\D/g, ''); const t = d.slice(-10); return /^[6-9]\d{9}$/.test(t) ? t : null; }
export function showPhone(t) { return t ? '+91 ' + t.slice(0, 5) + ' ' + t.slice(5) : 'Not given'; }
