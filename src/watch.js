// Keeps Coldbrew's counts up to date from what you do on LinkedIn yourself.
//
// The LinkedIn helper (content.js) notices two kinds of things and saves them as
// small "seen" events in storage, on this computer only:
//   1. Your own clicks on LinkedIn's Send button (connection requests and messages).
//   2. What's on screen when YOU open the Sent invitations, Connections, or Messaging
//      pages. This catches up on anything sent from your phone or another computer.
// It never clicks, scrolls, or loads pages on its own.
//
// This file turns those events into log entries, a list of connection requests, and
// freshness labels. Pure functions, so they run in Node tests too.

const DAY = 864e5;
export const WEEK = 7 * DAY;
export const DEFAULT_WEEKLY_LIMIT = 100;
export const SENT_PAGE_URL = 'https://www.linkedin.com/mynetwork/invitation-manager/sent/';
export const CATCHUP_AFTER_DAYS = 7;

export const normUrl = (u) => (u || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
const later = (a, b) => (!a || Date.parse(b) > Date.parse(a) ? b : a);
const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
const nameKey = (s) => clean(s).toLowerCase();
// LinkedIn's invite box often shows only a first name ("Add a note to Simon's invitation").
// "Simon" and "Simon Akrouche" are the same person when one side is a bare first name,
// the first names match, and the two sends are within half an hour.
export const SAME_SEND_MS = 30 * 60 * 1000;
export function sameSendPerson(a, b, atA, atB) {
  const x = nameKey(a).split(/\s+/).filter(Boolean), y = nameKey(b).split(/\s+/).filter(Boolean);
  if (!x.length || !y.length || x[0] !== y[0]) return false;
  if (x.length > 1 && y.length > 1 && x.join(' ') !== y.join(' ')) return false;
  return Math.abs(Date.parse(atA) - Date.parse(atB)) < SAME_SEND_MS;
}
// The longer, fuller name wins when two records merge.
export const fuller = (a, b) => (clean(b).split(/\s+/).length > clean(a).split(/\s+/).length ? clean(b) : clean(a));
const inviteKey = (name, url) => (normUrl(url) || 'name:' + nameKey(name));

// "Sent today", "Sent yesterday", "Sent 3 days ago", "1 week ago", "2 months ago" -> a time.
export function parseAgo(text, now = Date.now()) {
  const t = (text || '').toLowerCase();
  if (/\b(today|just now|now|\d+\s*(?:m|min|minute|minutes|h|hr|hour|hours)\b)/.test(t) && !/\bdays?\b|\bweeks?\b|\bmonths?\b|\byears?\b/.test(t)) return now;
  if (/yesterday/.test(t)) return now - DAY;
  const m = t.match(/(\d+)\s*(day|week|month|year|d|w|mo|y)s?\b/);
  if (!m) return NaN;
  const n = +m[1];
  const unit = { day: 1, d: 1, week: 7, w: 7, month: 30, mo: 30, year: 365, y: 365 }[m[2]];
  return now - n * unit * DAY;
}

const copyInvites = (watch) => Object.fromEntries(Object.entries(watch?.invites || {}).map(([k, v]) => [k, { ...v }]));
export const emptyWatch = () => ({ invites: {}, done: [], meta: {} });

// Fold new events into the watch state and the log. Returns what changed, and never
// touches the inputs. `events` may contain ones already handled; they're skipped by id.
export function absorb(watch, log, events, { now = Date.now(), uid = () => Math.random().toString(36).slice(2) } = {}) {
  const w = { invites: copyInvites(watch), done: [...(watch?.done || [])], meta: { ...(watch?.meta || {}) } };
  const done = new Set(w.done);
  const out = log.map((e) => ({ ...e }));
  const changed = { added: 0, updated: 0, invites: 0, accepted: 0, replied: 0 };

  const findEntry = (name, url, channels) => {
    const k = nameKey(name), u = normUrl(url);
    return out.find((e) => (!channels || channels.includes(e.channel)) && ((u && normUrl(e.profileUrl) === u) || (k && nameKey(e.name) === k)));
  };
  const upsertInvite = (name, url, patch) => {
    if (!clean(name) && !normUrl(url)) return null;
    // A name-only record and a URL record are the same person once we learn the URL.
    let key = inviteKey(name, url);
    const byName = 'name:' + nameKey(name);
    if (normUrl(url) && w.invites[byName] && !w.invites[key]) { w.invites[key] = w.invites[byName]; delete w.invites[byName]; }
    if (!normUrl(url) && !w.invites[key]) {
      const hit = Object.entries(w.invites).find(([, v]) => nameKey(v.name) === nameKey(name));
      if (hit) key = hit[0];
    }
    const cur = w.invites[key];
    const next = { name: clean(name) || cur?.name || '', url: normUrl(url) || cur?.url || '', ...(cur || {}), ...patch };
    if (cur && cur.sentAt && patch.sentAt && Date.parse(cur.sentAt) < Date.parse(patch.sentAt)) next.sentAt = cur.sentAt; // keep the earliest
    if (cur && cur.src === 'browser') next.src = 'browser'; // the exact time beats a "3 days ago"
    if (!cur) changed.invites++;
    w.invites[key] = next;
    return next;
  };

  // One log entry per connection request. A later sighting with the note fills in an entry that had none.
  const noteEntry = (name, url, note, at, source, windowMs) => {
    const body = clean(note) ? String(note).trim() : '';
    const u = normUrl(url), k = nameKey(name);
    const dup = out.find((e) => e.channel === 'linkedin_note' && ((u && normUrl(e.profileUrl) === u) || nameKey(e.name) === k)
      && (Math.abs(Date.parse(e.sentAt) - Date.parse(at)) < windowMs || (body && clean(e.body) === clean(body))))
      || out.find((e) => e.channel === 'linkedin_note' && sameSendPerson(e.name, name, e.sentAt, at));
    if (dup) {
      dup.name = fuller(dup.name, name);
      if (body && !clean(dup.body)) { dup.body = body; dup.needsGrade = true; delete dup.noNote; changed.updated++; }
      if (u && !dup.profileUrl) dup.profileUrl = u;
      return;
    }
    out.unshift({ id: uid(), createdAt: at, sentAt: at, channel: 'linkedin_note', subject: '', body, name: clean(name), company: '', role: '',
      profileUrl: u, notes: '', variant: '', status: 'sent', goal: 'cold', source, ...(body ? { needsGrade: true } : { noNote: true }) });
    changed.added++;
  };

  for (const ev of events || []) {
    if (!ev || !ev.id || done.has(ev.id)) continue;
    done.add(ev.id);
    const at = ev.at || new Date(now).toISOString();

    if (ev.type === 'invite') {
      upsertInvite(ev.name, ev.url, { sentAt: at, note: !!clean(ev.note), src: 'browser' });
      w.meta.lastBrowserAt = later(w.meta.lastBrowserAt, at);
      // Every request you send shows up in your log, with or without a note.
      if (clean(ev.name)) noteEntry(ev.name, ev.url, ev.note, at, 'browser', 2 * DAY);
    }

    if (ev.type === 'message' && clean(ev.name)) {
      w.meta.lastBrowserAt = later(w.meta.lastBrowserAt, at);
      const entry = findEntry(ev.name, ev.url, ['linkedin_msg', 'linkedin_note']);
      if (entry) {
        // Messaging someone after a note means they accepted.
        if (entry.channel === 'linkedin_note') {
          const inv = upsertInvite(entry.name, entry.profileUrl || ev.url, {});
          if (inv && !inv.acceptedAt) { inv.acceptedAt = at; changed.accepted++; }
        }
        const sameText = clean(entry.body) === clean(ev.text) || (entry.touches || []).some((t) => clean(t.body) === clean(ev.text));
        if (!sameText && (entry.status === 'sent' || entry.status === 'no_reply') && entry.channel === 'linkedin_msg') {
          const touches = [...(entry.touches || []), { at, kind: 'follow_up', body: ev.text || '' }];
          Object.assign(entry, { touches, followUps: touches.filter((t) => t.kind === 'follow_up').length, lastTouchAt: at, status: 'sent' });
          changed.updated++;
        }
      } else {
        // Anyone you message shows up in your Log once. A first message is outreach; a message in a conversation
        // that already had history is logged as a reply. Later messages to them don't add new entries.
        out.unshift({ id: uid(), createdAt: at, sentAt: at, channel: 'linkedin_msg', subject: '', body: (ev.text || '').trim(), name: clean(ev.name), company: '', role: '',
          profileUrl: normUrl(ev.url), notes: '', variant: '', status: 'sent', goal: ev.first ? 'cold' : 'reply', source: 'browser', needsGrade: true });
        changed.added++;
      }
    }

    if (ev.type === 'sent-page') {
      w.meta.lastSentPageAt = at;
      for (const it of ev.items || []) {
        const t = parseAgo(it.ago, Date.parse(at));
        const when = Number.isFinite(t) ? new Date(t).toISOString() : at;
        upsertInvite(it.name, it.url, { sentAt: when, src: 'sent-page', ...(it.ago ? {} : { approx: true }) });
        // The Sent page shows your note. Fill in a request we saw without one, or add one we missed.
        if (clean(it.note)) noteEntry(it.name, it.url, it.note, when, 'sent-page', 8 * DAY);
      }
    }

    if (ev.type === 'connections-page') {
      w.meta.lastConnectionsAt = at;
      for (const it of ev.items || []) {
        const key = Object.keys(w.invites).find((k) => (normUrl(it.url) && w.invites[k].url === normUrl(it.url)) || nameKey(w.invites[k].name) === nameKey(it.name));
        if (key && !w.invites[key].acceptedAt) { w.invites[key] = { ...w.invites[key], acceptedAt: at }; changed.accepted++; }
      }
    }

    if (ev.type === 'messaging-list') {
      w.meta.lastMessagingAt = at;
      // If the newest message in a conversation is theirs, they answered whatever you last sent.
      for (const it of ev.items || []) {
        if (it.fromYou || !clean(it.name)) continue;
        const entry = findEntry(it.name, it.url, ['linkedin_msg', 'linkedin_note']);
        if (entry && (entry.status === 'sent' || entry.status === 'no_reply')) {
          entry.status = 'replied'; entry.repliedAt = at; changed.replied++;
        }
      }
    }

    if (ev.type === 'unreadable') w.meta.unreadable = { page: ev.page || '', at };
    if ((ev.type === 'sent-page' || ev.type === 'connections-page' || ev.type === 'messaging-list') && w.meta.unreadable && w.meta.unreadable.page === ev.type) delete w.meta.unreadable;
  }

  w.done = [...done].slice(-2000);
  return { watch: w, log: out, changed };
}

// Requests sent from the export, so the count is right even before the helper saw anything.
export function invitesFromExport(watch, list, at = new Date().toISOString()) {
  const events = (list || []).map((v, i) => ({ id: `export:${v.sentAt}:${v.name}:${i}`, type: 'export-invite', ...v }));
  const w = { invites: copyInvites(watch), done: [...(watch?.done || [])], meta: { ...(watch?.meta || {}), lastImportAt: at } };
  let n = 0;
  for (const e of events) {
    const key = inviteKey(e.name, e.url);
    const cur = w.invites[key] || Object.values(w.invites).find((x) => nameKey(x.name) === nameKey(e.name));
    if (cur) { if (e.accepted && !cur.acceptedAt) cur.acceptedAt = e.sentAt; continue; }
    w.invites[key] = { name: clean(e.name), url: normUrl(e.url), sentAt: e.sentAt, note: !!e.note, src: 'export', ...(e.accepted ? { acceptedAt: e.sentAt } : {}) };
    n++;
  }
  return { watch: w, added: n };
}

// LinkedIn's limit is a rolling week.
export function weekCount(watch, now = Date.now()) {
  return Object.values(watch?.invites || {}).filter((v) => { const t = Date.parse(v.sentAt); return Number.isFinite(t) && now - t < WEEK && t <= now + DAY; }).length;
}

export function ago(iso, now = Date.now()) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60); if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24); return `${d} day${d === 1 ? '' : 's'} ago`;
}

// What the weekly strip says. Every number says where it came from and how fresh it is.
export function weekSummary(watch, { limit = DEFAULT_WEEKLY_LIMIT, now = Date.now(), enabled = true } = {}) {
  const meta = watch?.meta || {};
  const n = weekCount(watch, now);
  const lastCatch = meta.lastSentPageAt;
  const needsCatchup = !lastCatch || now - Date.parse(lastCatch) > CATCHUP_AFTER_DAYS * DAY;
  const sources = [];
  if (enabled && meta.lastBrowserAt) sources.push(`Seen in your browser · last send ${ago(meta.lastBrowserAt, now)}`);
  if (lastCatch) sources.push(`Phone catch-up ${ago(lastCatch, now)}`);
  if (meta.lastImportAt) sources.push(`Last import ${ago(meta.lastImportAt, now)}`);
  return {
    // LinkedIn doesn't publish a weekly limit and users report sending past 100, so this is a plain count with no target.
    count: n, limit, near: false, over: false,
    line: `${n} connection request${n === 1 ? '' : 's'} sent this week`,
    sources: sources.length ? sources.join(' · ') : enabled ? 'Nothing seen yet. Send a request on LinkedIn and it shows up here.' : 'Watching sends is off.',
    needsCatchup, unreadable: meta.unreadable || null,
  };
}
