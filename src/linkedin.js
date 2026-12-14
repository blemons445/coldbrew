// Import a LinkedIn data export ("Get a copy of your data"): the .zip itself, or its CSVs.
// Turns conversations you started into log entries (with real outcomes) and ongoing
// conversations into Network contacts. Pure functions except readZip, which needs DecompressionStream.
import { parseCSV } from './csv.js';
import { personKey } from './network.js';

const DAY = 864e5;

/* ---------- zip (stored or deflate) ---------- */
export async function readZip(buf, want = /\.csv$/i) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("That file isn't a zip.");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = {};
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (!want.test(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = u8.subarray(start, start + csize);
    let bytes;
    if (method === 0) bytes = data;
    else if (method === 8) bytes = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else continue;
    out[name.split('/').pop()] = dec.decode(bytes);
  }
  return out;
}

/* ---------- CSV helpers ---------- */
// LinkedIn puts notes above the header in some files (Connections.csv). Find the real header row.
function objects(text, mustHave) {
  if (!text) return [];
  const rows = parseCSV(text);
  const h = rows.findIndex((r) => r.some((c) => c.trim().toLowerCase() === mustHave));
  if (h < 0) return [];
  const head = rows[h].map((c) => c.trim().toLowerCase());
  return rows.slice(h + 1).map((r) => Object.fromEntries(head.map((k, i) => [k, (r[i] ?? '').trim()])));
}
const normUrl = (u) => (u || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
const stripHtml = (s) => (s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*<p>/gi, '\n\n').replace(/<[^>]+>/g, '')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/[ \t\u00a0]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
// "Kim Ray, Bo Fox" -> two names, but "Jane Doe, MBA" stays one (credentials have no space).
const splitNames = (to) => (to || '').split(/\s*,\s*/).reduce((a, part) => {
  if (!part) return a;
  if (a.length && !/\s/.test(part)) a[a.length - 1] += `, ${part}`; else a.push(part);
  return a;
}, []);
const isPerson = (url) => !url || /\/in\//.test(url);
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
export function parseDate(s) {
  if (!s) return NaN;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) return Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  m = s.match(/^(\d{1,2}) (\w{3}) (\d{4})/); // 05 Mar 2024
  if (m && MONTHS[m[2].toLowerCase()] != null) return Date.UTC(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d{2})\s*(AM|PM)?/i); // 3/5/24, 5:22 PM
  if (m) {
    let y = +m[3]; if (y < 100) y += 2000;
    let hr = +m[4] % 12; if (/pm/i.test(m[6] || '')) hr += 12;
    return Date.UTC(y, m[1] - 1, +m[2], hr, +m[5]);
  }
  const t = Date.parse(s);
  return t;
}
const iso = (t) => new Date(t).toISOString();

/* ---------- main ---------- */
// files: { 'messages.csv': text, 'Connections.csv': text, 'Invitations.csv': text } (any subset; names are matched loosely)
export function parseLinkedInExport(files, { me = '', now = Date.now(), waitDays = 5 } = {}) {
  const find = (re) => Object.entries(files).find(([k]) => re.test(k))?.[1] || '';
  let junk = 0;
  const msgs = objects(find(/^messages\.csv$/i) || find(/(^|[^a-z_])messages\.csv$/i), 'conversation id')
    .filter((m) => !/draft/i.test(m['folder'] || '') && !/^(true|yes)$/i.test(m['is message draft'] || ''))
    .map((m) => ({ conv: m['conversation id'], title: m['conversation title'] || '', from: m['from'], fromUrl: normUrl(m['sender profile url']),
      to: m['to'], toUrls: (m['recipient profile urls'] || '').split(/[,;\s]+/).map(normUrl).filter(Boolean),
      t: parseDate(m['date']), subject: m['subject'], body: stripHtml(m['content']), folder: m['folder'] || '', attach: !!m['attachments'] }))
    .filter((m) => Number.isFinite(m.t) && (m.body || m.attach))
    .filter((m) => { const bad = /spam/i.test(m.folder) || /sponsored/i.test(m.title) || !isPerson(m.fromUrl); if (bad) junk++; return !bad; });
  const conns = objects(find(/connections\.csv$/i), 'first name');
  const invites = objects(find(/invitations\.csv$/i), 'direction');

  // Who you are: Profile.csv if it's there, else the sender who shows up in the most conversations.
  const prof = objects(find(/^profile\.csv$/i), 'first name')[0];
  const profName = prof ? `${prof['first name'] || ''} ${prof['last name'] || ''}`.trim() : '';
  const senderConvs = {};
  for (const m of msgs) (senderConvs[m.from] ||= new Set()).add(m.conv);
  let candidates = Object.entries(senderConvs).sort((a, b) => b[1].size - a[1].size).map(([n]) => n).filter(Boolean);
  if (profName && senderConvs[profName]) candidates = [profName, ...candidates.filter((n) => n !== profName)];
  const meName = me || candidates[0] || '';
  const meUrls = new Set(msgs.filter((m) => m.from === meName).map((m) => m.fromUrl).filter(Boolean));
  const isMe = (name, url) => (url && meUrls.has(url)) || (!!name && name === meName);

  const byUrl = new Map(), byName = new Map();
  for (const c of conns) {
    const name = `${c['first name'] || ''} ${c['last name'] || ''}`.trim();
    const rec = { name, url: normUrl(c['url']), company: c['company'] || '', role: c['position'] || '', connectedAt: parseDate(c['connected on']) };
    if (rec.url) byUrl.set(rec.url, rec);
    if (name) byName.set(name.toLowerCase(), rec);
  }
  const lookup = (name, url) => byUrl.get(url) || byName.get((name || '').toLowerCase()) || null;

  // Group messages by conversation, 1:1 only.
  const convs = new Map();
  for (const m of msgs) (convs.get(m.conv) || convs.set(m.conv, []).get(m.conv)).push(m);
  const entries = [], contacts = [], threads = [];
  const seenPeople = new Set();
  let groupSkipped = 0, inboundSkipped = 0;
  for (const list of convs.values()) {
    list.sort((a, b) => a.t - b.t);
    // Everyone else in the thread, matched by profile URL first, then by name.
    const others = [];
    const add = (name, url) => {
      if ((url && meUrls.has(url)) || (!url && name === meName)) return;
      const hit = others.find((o) => (url && o.url === url) || (name && o.name.toLowerCase() === name.toLowerCase()));
      if (hit) { hit.url ||= url; hit.name ||= name; } else others.push({ name: name || '', url: url || '' });
    };
    for (const m of list) {
      if (!isMe(m.from, m.fromUrl)) { add(m.from, m.fromUrl); continue; }
      const urls = m.toUrls.filter((u) => !meUrls.has(u));
      const names = splitNames(m.to).filter((n) => n !== meName);
      if (urls.length === 1 && names.length <= 1) add(names[0] || m.to, urls[0]);
      else if (urls.length) urls.forEach((u, i) => add(names[i] || '', u));
      else names.forEach((n) => add(n, ''));
    }
    if (others.length !== 1) { groupSkipped++; continue; }
    const other = others[0];
    const conn = lookup(other.name, other.url);
    const name = conn?.name || other.name || '';
    if (!name || /linkedin/i.test(name)) continue;
    const mine = list.filter((m) => isMe(m.from, m.fromUrl));
    const theirs = list.filter((m) => !isMe(m.from, m.fromUrl));
    const first = list[0];
    // Every 1:1 thread, whoever started it, so Today can tell whose turn it is.
    {
      const last = list[list.length - 1], lastTheirs = theirs[theirs.length - 1], lastMine = mine[mine.length - 1];
      let turns = 0; for (let i = 1; i < list.length; i++) if (isMe(list[i].from, list[i].fromUrl) !== isMe(list[i - 1].from, list[i - 1].fromUrl)) turns++;
      threads.push({ key: personKey(name, conn?.company || ''), name, company: conn?.company || '', role: conn?.role || '', url: other.url || conn?.url || '', conv: first.conv,
        lastAt: iso(last.t), lastFromYou: isMe(last.from, last.fromUrl), startedByYou: isMe(first.from, first.fromUrl), theirCount: theirs.length, mineCount: mine.length, turns,
        lastTheirsAt: lastTheirs ? iso(lastTheirs.t) : '', lastTheirsBody: lastTheirs ? (lastTheirs.body || '(attachment)').slice(0, 400) : '', lastMineAt: lastMine ? iso(lastMine.t) : '' });
    }
    if (isMe(first.from, first.fromUrl) && !first.body) continue; // opened with only an attachment: nothing to grade
    const base = { name, company: conn?.company || '', role: conn?.role || '', profileUrl: other.url || conn?.url || '' };
    if (isMe(first.from, first.fromUrl)) {
      // You started it: that's an outreach send with a known outcome.
      const firstReply = theirs[0];
      const before = firstReply ? mine.filter((m) => m.t < firstReply.t) : mine;
      const followUps = before.slice(1);
      const lastMine = before[before.length - 1];
      const status = firstReply ? 'replied' : now - (lastMine?.t ?? first.t) > waitDays * DAY ? 'no_reply' : 'sent';
      entries.push({
        ...base, channel: 'linkedin_msg', subject: first.subject || '', body: first.body, sentAt: iso(first.t), status,
        repliedAt: firstReply ? iso(firstReply.t) : null, followUps: followUps.length,
        touches: followUps.map((m) => ({ at: iso(m.t), kind: 'follow_up', body: m.body })),
        lastTouchAt: lastMine ? iso(lastMine.t) : iso(first.t), source: 'linkedin-export', conv: first.conv,
      });
    } else if (!mine.length) { inboundSkipped++; continue; }
    if (theirs.length && mine.length) {
      const key = personKey(name, base.company);
      if (!seenPeople.has(key)) {
        seenPeople.add(key);
        const last = list[list.length - 1];
        contacts.push({ key, ...base, messages: list.length, firstAt: iso(first.t), lastAt: iso(last.t),
          startedByYou: isMe(first.from, first.fromUrl), lastBody: (last.body || '(attachment)').slice(0, 160) });
      }
    }
  }

  // Connection requests you sent with a note. Index their messages to you by URL and name.
  const inbound = new Map();
  for (const m of msgs) if (!isMe(m.from, m.fromUrl)) for (const k of [m.fromUrl, (m.from || '').toLowerCase()]) if (k) (inbound.get(k) || inbound.set(k, []).get(k)).push(m.t);
  const firstAfter = (url, name, t) => { const ts = [...(inbound.get(url) || []), ...(inbound.get(name.toLowerCase()) || [])].filter((x) => x > t); return ts.length ? Math.min(...ts) : null; };
  const notes = [];
  // Every request you sent, note or not, for the weekly count.
  const sentInvites = invites.filter((v) => /out/i.test(v['direction'] || '')).map((v) => {
    const url = normUrl(v['inviteeprofileurl'] || v['invitee profile url'] || '');
    const t = parseDate(v['sent at']);
    const conn = lookup(v['to'] || '', url);
    return { name: conn?.name || v['to'] || '', url: url || conn?.url || '', sentAt: Number.isFinite(t) ? iso(t) : '', note: !!(v['message'] || '').trim(), accepted: !!conn };
  }).filter((v) => v.name && v.sentAt);
  for (const v of invites) {
    if (!/out/i.test(v['direction'] || '') || !(v['message'] || '').trim()) continue;
    const url = normUrl(v['inviteeprofileurl'] || v['invitee profile url'] || '');
    const name = v['to'] || '';
    const t = parseDate(v['sent at']);
    if (!name || !Number.isFinite(t)) continue;
    const conn = lookup(name, url);
    const replyAt = firstAfter(url, name, t);
    notes.push({
      name: conn?.name || name, company: conn?.company || '', role: conn?.role || '', profileUrl: url || conn?.url || '', channel: 'linkedin_note', subject: '',
      body: stripHtml(v['message']), sentAt: iso(t), accepted: !!conn,
      status: replyAt ? 'replied' : now - t > waitDays * DAY ? 'no_reply' : 'sent', repliedAt: replyAt ? iso(replyAt) : null, source: 'linkedin-export',
    });
  }

  // An accepted note often shows up again as the first message of the chat. Keep the note, drop the copy.
  const same = (a, b) => a.replace(/\s+/g, ' ').trim().slice(0, 120) === b.replace(/\s+/g, ' ').trim().slice(0, 120);
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (notes.some((n) => (n.profileUrl ? n.profileUrl === e.profileUrl : n.name === e.name) && same(n.body, e.body))) entries.splice(i, 1);
  }

  return {
    me: meName, meCandidates: candidates.slice(0, 5),
    entries: [...entries, ...notes].sort((a, b) => b.sentAt.localeCompare(a.sentAt)), contacts, threads, invites: sentInvites,
    stats: { messages: msgs.length, conversations: convs.size, started: entries.length, replied: entries.filter((e) => e.status === 'replied').length,
      notes: notes.length, notesReplied: notes.filter((n) => n.status === 'replied').length, contacts: contacts.length, connections: conns.length, groupSkipped, inboundSkipped, junk },
  };
}

// Same send = same person, same channel, same day, or the same text.
const sendKey = (e) => `${(e.name || '').toLowerCase()}|${e.channel}|${(e.sentAt || '').slice(0, 10)}`;
const textKey = (e) => (e.body || '').replace(/\s+/g, ' ').trim().slice(0, 120);
function matcher(log) {
  const byKey = new Map(), byText = new Map();
  for (const e of log) { byKey.set(sendKey(e), e); if (textKey(e)) byText.set(textKey(e), e); }
  return (e) => byKey.get(sendKey(e)) || (textKey(e) && byText.get(textKey(e))) || null;
}

// Skip anything already in the log, including repeats inside the same file.
export function dedupeAgainst(log, entries) {
  const find = matcher(log), seen = new Set();
  return entries.filter((e) => {
    if (find(e)) return false;
    const k = sendKey(e), t = textKey(e);
    if (seen.has(k) || (t && seen.has('t:' + t))) return false;
    seen.add(k); if (t) seen.add('t:' + t);
    return true;
  });
}

// For sends already in the log: what a newer export knows that the log doesn't yet
// (they replied since, or it's now past the wait and still no reply). Never downgrades,
// and leaves alone anything you've moved past "replied" yourself.
const RANK = { sent: 0, no_reply: 1, replied: 2 };
export function updatesFor(log, entries) {
  const find = matcher(log), out = [], done = new Set();
  for (const e of entries) {
    const cur = find(e);
    if (!cur || done.has(cur) || !(cur.status in RANK) || !(e.status in RANK)) continue;
    const patch = {};
    if (RANK[e.status] > RANK[cur.status]) { patch.status = e.status; if (e.repliedAt) patch.repliedAt = e.repliedAt; }
    if ((e.followUps || 0) > (cur.followUps || 0) && cur.status !== 'replied') {
      patch.followUps = e.followUps; patch.touches = e.touches; patch.lastTouchAt = e.lastTouchAt;
    }
    if (Object.keys(patch).length) { done.add(cur); out.push({ entry: cur, patch }); }
  }
  return out;
}
