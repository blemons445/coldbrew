// Keep warm: the people who answered you, and when to check in with them.
// Pure functions, so they run in Node tests too.
import { isReply, STAGE_RANK } from './stats.js';

// Check-in tiers, by how close you are (see PROTOCOL.md, "Keep warm", and EVIDENCE.md):
// close (mentors, anyone who referred you) every 6 to 8 weeks, after a coffee chat every 3 months,
// people you've only connected with every 6 months. You can change anyone's tier.
export const TIERS = [[49, 'Close: every 6 to 8 weeks'], [90, 'Had a chat: every 3 months'], [180, 'Light: every 6 months']];
export const CADENCES = TIERS;
export const DEFAULT_CADENCE = 90;
// The starting tier, from how far things got with them.
export function defaultCadence(status) {
  if (['referral', 'interview', 'offer'].includes(status)) return 49;
  if (['meeting', 'coffee'].includes(status)) return 90;
  return 180; // replied or accepted, no chat yet
}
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
    if (e.demo || !e.name || !(isReply(e) || e.status === 'accepted')) continue;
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
      ...cur, notes: p.notes || '', remember: p.remember || '', cadence: p.cadence || defaultCadence(cur.status), recruitMonth: p.recruitMonth || 0,
      chat: p.chat || null,
      touches, manual: !!p.manual, role: p.role || cur.role,
      lastTouchAt: latest(cur.lastTouchAt, p.addedAt, ...touches.map((t) => t.at)),
    });
  }
  return [...map.values()].map((p) => withTiming({ recruitMonth: 0, notes: '', remember: '', touches: [], ...p, cadence: p.cadence || defaultCadence(p.status) }, now))
    .sort((a, b) => (b.recruitDue - a.recruitDue) || (b.due - a.due) || a.nextIn - b.nextIn);
}

function withTiming(p, now) {
  const last = Date.parse(p.lastTouchAt || '');
  const since = Number.isFinite(last) ? Math.floor((now - last) / DAY) : 999;
  const nextIn = p.cadence - since;
  return { ...p, since, nextIn, due: nextIn <= 0, quiet: since >= Math.max(QUIET_DAYS, p.cadence + 30), recruitDue: recruitDue(p, now) };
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
