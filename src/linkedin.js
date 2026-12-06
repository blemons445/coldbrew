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
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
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
  const msgs = objects(find(/^messages\.csv$/i) || find(/messages/i), 'conversation id')
    .filter((m) => !/draft/i.test(m['folder'] || '') && !/^(true|yes)$/i.test(m['is message draft'] || ''))
    .map((m) => ({ conv: m['conversation id'], title: m['conversation title'], from: m['from'], fromUrl: normUrl(m['sender profile url']),
      to: m['to'], toUrls: (m['recipient profile urls'] || '').split(/[,;\s]+/).map(normUrl).filter(Boolean),
      t: parseDate(m['date']), subject: m['subject'], body: stripHtml(m['content']), folder: m['folder'] || '' }))
    .filter((m) => Number.isFinite(m.t) && m.body);
  const conns = objects(find(/connections\.csv$/i), 'first name');
  const invites = objects(find(/invitations\.csv$/i), 'direction');

  // Who you are: the sender who shows up in the most conversations.
  const senderConvs = {};
  for (const m of msgs) (senderConvs[m.from] ||= new Set()).add(m.conv);
  const candidates = Object.entries(senderConvs).sort((a, b) => b[1].size - a[1].size).map(([n]) => n).filter(Boolean);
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
  const entries = [], contacts = [];
  const seenPeople = new Set();
  let groupSkipped = 0, inboundSkipped = 0;
  for (const list of convs.values()) {
    list.sort((a, b) => a.t - b.t);
    const others = new Map();
    for (const m of list) {
      if (!isMe(m.from, m.fromUrl)) others.set(m.fromUrl || m.from, { name: m.from, url: m.fromUrl });
      else (m.to || '').split(/\s*,\s*/).forEach((n, i) => { if (n && n !== meName) others.set(m.toUrls[i] || n, { name: n, url: m.toUrls[i] || '' }); });
    }
    if (others.size !== 1) { groupSkipped++; continue; }
    const other = [...others.values()][0];
    const conn = lookup(other.name, other.url);
    const name = other.name || conn?.name || '';
    if (!name || /linkedin/i.test(name)) continue;
    const mine = list.filter((m) => isMe(m.from, m.fromUrl));
    const theirs = list.filter((m) => !isMe(m.from, m.fromUrl));
    const first = list[0];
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
          startedByYou: isMe(first.from, first.fromUrl), lastBody: last.body.slice(0, 160) });
      }
    }
  }

  // Connection requests you sent with a note.
  const notes = [];
  for (const v of invites) {
    if (!/out/i.test(v['direction'] || '') || !(v['message'] || '').trim()) continue;
    const url = normUrl(v['inviteeprofileurl'] || v['invitee profile url'] || '');
    const name = v['to'] || '';
    const t = parseDate(v['sent at']);
    if (!name || !Number.isFinite(t)) continue;
    const conn = lookup(name, url);
    const conv = [...convs.values()].find((l) => l.some((m) => !isMe(m.from, m.fromUrl) && (m.fromUrl === url || m.from === name) && m.t > t));
    const reply = conv && conv.find((m) => !isMe(m.from, m.fromUrl) && m.t > t);
    notes.push({
      name, company: conn?.company || '', role: conn?.role || '', profileUrl: url, channel: 'linkedin_note', subject: '',
      body: stripHtml(v['message']), sentAt: iso(t), accepted: !!conn,
      status: reply ? 'replied' : now - t > waitDays * DAY ? 'no_reply' : 'sent', repliedAt: reply ? iso(reply.t) : null, source: 'linkedin-export',
    });
  }

  return {
    me: meName, meCandidates: candidates.slice(0, 5),
    entries: [...entries, ...notes].sort((a, b) => b.sentAt.localeCompare(a.sentAt)), contacts,
    stats: { messages: msgs.length, conversations: convs.size, started: entries.length, replied: entries.filter((e) => e.status === 'replied').length,
      notes: notes.length, notesReplied: notes.filter((n) => n.status === 'replied').length, contacts: contacts.length, connections: conns.length, groupSkipped, inboundSkipped },
  };
}

// Skip anything already in the log (same person, same channel, same day, or same text).
export function dedupeAgainst(log, entries) {
  const seen = new Set(log.map((e) => `${(e.name || '').toLowerCase()}|${e.channel}|${(e.sentAt || '').slice(0, 10)}`));
  const bodies = new Set(log.map((e) => (e.body || '').trim().slice(0, 120)));
  return entries.filter((e) => !seen.has(`${e.name.toLowerCase()}|${e.channel}|${e.sentAt.slice(0, 10)}`) && !bodies.has(e.body.trim().slice(0, 120)));
}
