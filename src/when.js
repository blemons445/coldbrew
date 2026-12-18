// How recent is a fact? Only from a date the page itself shows, never a guess.
// LinkedIn shows "2w", "3mo", "1yr" on posts and "Mar 2024 - Present" on jobs.
const DAY = 86400000;
const UNIT = { s: 1 / 86400, sec: 1 / 86400, second: 1 / 86400, m: 1 / 1440, min: 1 / 1440, minute: 1 / 1440, h: 1 / 24, hr: 1 / 24, hour: 1 / 24,
  d: 1, day: 1, w: 7, wk: 7, week: 7, mo: 30.4, month: 30.4, y: 365, yr: 365, year: 365 };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function parseDate(s) {
  s = s.trim().toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ');
  let m = s.match(/^([a-z]{3})[a-z]* (\d{1,2}) (\d{4})$/);
  if (m && MONTHS.includes(m[1])) return new Date(+m[3], MONTHS.indexOf(m[1]), +m[2]);
  m = s.match(/^(\d{1,2}) ([a-z]{3})[a-z]* (\d{4})$/);
  if (m && MONTHS.includes(m[2])) return new Date(+m[3], MONTHS.indexOf(m[2]), +m[1]);
  m = s.match(/^([a-z]{3})[a-z]* (\d{4})$/);
  if (m && MONTHS.includes(m[1])) return new Date(+m[2], MONTHS.indexOf(m[1]), 15);
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return new Date(+m[3], +m[1] - 1, +m[2]);
  m = s.match(/^(\d{4})$/);
  if (m) return new Date(+m[1], 6, 1);
  return null;
}

// The date the fact happened, from what the page showed and when the page was read.
export function factDate(when, readAt) {
  const w = String(when || '').trim();
  if (!w) return null;
  const base = readAt ? new Date(readAt).getTime() : Date.now();
  const rel = w.toLowerCase().match(/^(\d+)\s*(mo|months?|min|minutes?|m|hrs?|hours?|h|d|days?|wks?|weeks?|w|yrs?|years?|y|s|sec|seconds?)\b/);
  if (rel) {
    const u = rel[2].replace(/s$/, '').replace(/^(hr|wk|yr)$/, '$1');
    const k = UNIT[u] != null ? u : UNIT[rel[2]] != null ? rel[2] : null;
    if (k == null) return null;
    return { at: new Date(base - +rel[1] * UNIT[k] * DAY), ongoing: false, rel: true, unit: UNIT[k] };
  }
  // A range: "Mar 2024 - Present" is ongoing since its start, "Jan 2022 - Jun 2023" ended at its end.
  const parts = w.split(/\s*(?:-|–|—|\bto\b)\s*/i).filter(Boolean);
  if (parts.length === 2) {
    const start = parseDate(parts[0]);
    if (/present|now|current/i.test(parts[1])) return start ? { at: start, ongoing: true, month: true } : null;
    const end = parseDate(parts[1].replace(/·.*$/, ''));
    return end ? { at: end, ongoing: false, ended: true, month: !/\d{1,2},? \d{4}|\d{4}-\d{2}-\d{2}/.test(parts[1]) } : null;
  }
  const one = parseDate(w.replace(/·.*$/, ''));
  return one ? { at: one, ongoing: false, month: !/\d{1,2},? \d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\//.test(w) } : null;
}

function span(days) {
  if (days < 1) return 'today';
  if (days < 14) return `${Math.round(days)} day${Math.round(days) === 1 ? '' : 's'}`;
  if (days < 60) return `${Math.round(days / 7)} weeks`;
  if (days < 365) return `${Math.round(days / 30.4)} months`;
  const y = Math.round(days / 365 * 2) / 2;
  return `${y} year${y === 1 ? '' : 's'}`;
}

// A short label and how fresh it is: fresh (a month or less), recent (six months or less), old.
export function factAge(when, readAt, now = Date.now()) {
  const d = factDate(when, readAt);
  if (!d || isNaN(d.at)) return null;
  const days = Math.max(0, (now - d.at.getTime()) / DAY);
  const s = span(days);
  const label = d.ongoing ? `since ${d.at.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })} (${s === 'today' ? 'just started' : s})`
    : d.ended ? `ended ${s === 'today' ? 'recently' : s + ' ago'}` : s === 'today' ? 'today' : `${s} ago`;
  const age = d.ongoing ? 0 : days;
  // The date itself. Relative times ("2w", "3mo") are LinkedIn's rounding, so those get "about".
  const approx = d.rel && d.unit >= 7;
  const fmt = d.month || (d.rel && d.unit >= 30) ? { month: 'short', year: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' };
  const date = /^\s*\d{4}\s*$/.test(when) ? String(when).trim() : (approx ? 'about ' : '') + d.at.toLocaleDateString('en-US', fmt);
  return { label, date, days, freshness: d.ongoing ? 'ongoing' : age <= 31 ? 'fresh' : age <= 183 ? 'recent' : 'old' };
}
