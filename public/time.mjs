// Time helpers. All slots are in IST.
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const IST = 330 * 60000;
export const DAY = 86400000;

export function istParts(ms) { const d = new Date(ms + IST); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), dow: d.getUTCDay() }; }
export function pad(n) { return (n < 10 ? '0' : '') + n; }
export function dateKey(p) { return p.y + '-' + pad(p.m + 1) + '-' + pad(p.d); }
export function slotKey(dk, h) { return dk + '@' + pad(h); }
export function slotMs(key) { const [dk, hh] = key.split('@'); const [y, m, d] = dk.split('-').map(Number); return Date.UTC(y, m - 1, d, +hh) - IST; }
export function hourLabel(h) { const hh = h % 12 === 0 ? 12 : h % 12; return hh + ':00 ' + (h < 12 ? 'AM' : 'PM'); }
export function slotLabel(key) { if (!key) return 'Not set'; const p = istParts(slotMs(key)); return DOW[p.dow] + ' ' + p.d + ' ' + MON[p.m] + ', ' + hourLabel(p.h); }
export function nextDays(now, n, from) { const out = []; for (let i = from; i < from + n; i++) { const p = istParts(now + i * DAY); out.push({ key: dateKey(p), dow: p.dow, label: p.d + ' ' + MON[p.m], dowLabel: DOW[p.dow] }); } return out; }
export function stamp(ms) { const p = istParts(ms); return p.d + ' ' + MON[p.m] + ', ' + pad(p.h) + ':' + pad(new Date(ms + IST).getUTCMinutes()); }
export function monthStart(ms) { const p = istParts(ms); return Date.UTC(p.y, p.m, 1) - IST; }
export function weekStart(ms) { const p = istParts(ms); const back = (p.dow + 6) % 7; return Date.UTC(p.y, p.m, p.d - back) - IST; }
export function weekKey(ms) { return dateKey(istParts(weekStart(ms))); }
export function weekLabel(wk) { const [y, m, d] = wk.split('-').map(Number); const s = Date.UTC(y, m - 1, d) - IST; const e = s + 6 * DAY; const a = istParts(s), b = istParts(e); return a.d + ' ' + MON[a.m] + ' – ' + b.d + ' ' + MON[b.m]; }
