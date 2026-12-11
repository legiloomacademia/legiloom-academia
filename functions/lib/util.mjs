// Small helpers shared by the server modules.
export function rnd(n, chars) { chars = chars || 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'; const a = new Uint8Array(n); crypto.getRandomValues(a); let s = ''; for (let i = 0; i < n; i++) s += chars[a[i] % chars.length]; return s; }
export function digits(n) { return rnd(n, '0123456789'); }
export function clean(s, max) { return String(s == null ? '' : s).replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, max || 300); }
// For one-line fields: clean() keeps line breaks, this turns them, control characters and text-direction overrides into single spaces.
export function oneLine(s, max) { return String(s == null ? '' : s).replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069\s]+/gu, ' ').trim().slice(0, max); }
export function num(v, lo, hi) { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; }
// Hide phone numbers and emails typed into chat, so contact details never leak.
export function maskContact(t) {
  return String(t).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email hidden]').replace(/\+?\d[\d\s().-]{6,}\d/g, m => (m.replace(/\D/g, '').length >= 8 ? '[number hidden]' : m));
}
export function maskAcc(a) { a = String(a || ''); return a.length > 4 ? '•••• ' + a.slice(-4) : a; }
// Who to count an anonymous request against: an IPv4 address, or the /64 of an IPv6 one, because one person can use every address in it.
export function network(ip) {
  if (!ip || !ip.includes(':')) return ip || 'x';
  const [a, b] = ip.split('::').map(s => (s ? s.split(':') : []));
  return (b ? [...a, ...Array(8 - a.length - b.length).fill('0'), ...b] : a).slice(0, 4).join(':');
}
