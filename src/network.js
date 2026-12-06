// Keep warm: the people who answered you, and when to check in with them.
// Pure functions, so they run in Node tests too.
import { isReply, STAGE_RANK } from './stats.js';

export const CADENCES = [[21, 'Every 3 weeks'], [42, 'Every 6 weeks'], [56, 'Every 8 weeks'], [84, 'Every 3 months']];
export const DEFAULT_CADENCE = 42;
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const QUIET_DAYS = 90;

export const CHECKIN_IDEAS = [
  'Tell them how their advice played out, even if it went sideways.',
  'Share a small win and give them credit for their part in it.',
  'Send something they would enjoy, tied to something you two talked about.',
  'Congratulate a real milestone: a new role, a work anniversary, a launch. Not a post.',
  'Ask about the thing they care about outside work (their team, their dog, their race).',
  'End-of-semester update: one line on what you are working on, one question about them.',
];

export const personKey = (name, company) => `${(name || '').trim().toLowerCase()}|${(company || '').trim().toLowerCase()}`;
const latest = (...isos) => isos.filter(Boolean).sort().pop() || '';
const DAY = 864e5;

// Everyone who replied (or got further), merged with what you've saved about them.
export function buildNetwork(log, people = {}, now = Date.now()) {
  const map = new Map();
  for (const e of log) {
    if (e.demo || !e.name || !isReply(e)) continue;
    const key = personKey(e.name, e.company);
    const cur = map.get(key) || { key, name: e.name, company: e.company || '', role: e.role || '', channel: e.channel, status: e.status, entryIds: [], lastTouchAt: '' };
    cur.entryIds.push(e.id);
    if ((STAGE_RANK[e.status] ?? 0) > (STAGE_RANK[cur.status] ?? 0)) cur.status = e.status;
    cur.lastTouchAt = latest(cur.lastTouchAt, e.repliedAt, e.lastTouchAt, e.sentAt);
    if (!cur.role && e.role) cur.role = e.role;
    map.set(key, cur);
  }
  for (const [key, p] of Object.entries(people)) {
    if (p.removed) { map.delete(key); continue; }
    const cur = map.get(key) || { key, name: p.name, company: p.company || '', role: p.role || '', channel: p.channel || 'email', status: p.status || 'replied', entryIds: [], lastTouchAt: '' };
    const touches = p.touches || [];
    map.set(key, {
      ...cur, notes: p.notes || '', remember: p.remember || '', cadence: p.cadence || DEFAULT_CADENCE, recruitMonth: p.recruitMonth || 0,
      touches, manual: !!p.manual, role: p.role || cur.role,
      lastTouchAt: latest(cur.lastTouchAt, p.addedAt, ...touches.map((t) => t.at)),
    });
  }
  return [...map.values()].map((p) => withTiming({ cadence: DEFAULT_CADENCE, recruitMonth: 0, notes: '', remember: '', touches: [], ...p }, now))
    .sort((a, b) => (b.recruitDue - a.recruitDue) || (b.due - a.due) || a.nextIn - b.nextIn);
}

function withTiming(p, now) {
  const last = Date.parse(p.lastTouchAt || '');
  const since = Number.isFinite(last) ? Math.floor((now - last) / DAY) : 999;
  const nextIn = p.cadence - since;
  return { ...p, since, nextIn, due: nextIn <= 0, quiet: since >= QUIET_DAYS, recruitDue: recruitDue(p, now) };
}

// Full-time applications open in `recruitMonth`. Nudge during the month before and the month itself,
// unless you already sent the recruiting message in the last 60 days.
export function recruitDue(p, now = Date.now()) {
  if (!p.recruitMonth) return false;
  const month = new Date(now).getMonth() + 1;
  const until = (p.recruitMonth - month + 12) % 12;
  if (until > 1) return false;
  return !(p.touches || []).some((t) => t.kind === 'recruit' && now - Date.parse(t.at) < 60 * DAY);
}

export function networkHealth(net) {
  return { warm: net.filter((p) => !p.quiet).length, total: net.length, due: net.filter((p) => p.due).length, quiet: net.filter((p) => p.quiet).length, recruit: net.filter((p) => p.recruitDue).length };
}
