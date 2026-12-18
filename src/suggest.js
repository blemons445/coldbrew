// Today's suggestions: who is worth reaching out to, and why.
// No quota. Someone appears only when there's a real reason, and every suggestion says what it is.
// Pure functions, so they run in Node tests too. The cutoffs and the research behind them are in EVIDENCE.md, "Today".
import { followUpDue, isReply } from './stats.js';
import { personKey } from './network.js';

const DAY = 864e5;
export const WINDOWS = {
  reply: 14,     // they wrote last within two weeks: the conversation still has momentum
  lateReply: 60, // older, but they asked something or offered help, so it's still worth answering
  follow: 30,    // your own unanswered sends; past this, a no-reply is closed
};

const QUESTION = /\?\s*($|\n|[A-Z])/;
const OFFER = /happy to (chat|help|connect|talk|meet|share|introduce)|let me know|feel free to|send (me )?(over )?your (resume|cv)|grab (a )?(coffee|call)|hop on a (call|quick)|calendly|my calendar|find a time|set up a (call|time)|introduce you|refer you|referral/i;
export const signals = (text = '') => ({ question: QUESTION.test(text) || /\?$/.test(text.trim()), offer: OFFER.test(text) });

// Does their last message need an answer? Bruce's rule: if it takes human judgment, ask instead of guessing.
//   reply:   a direct question, or a concrete next step ("send me your resume", "what times work", "happy to chat")
//   booked:  the chat is already set ("just accepted", "looking forward to it"); the chat card covers it
//   connect: "happy to connect" after a networking note; not a to-do, but a chance to ask for a chat
//   open:    a door left open ("reach out anytime", "best of luck", "have a great weekend"); no reply needed
//   unsure:  none of the above; Today asks you
const OPEN_ASK = /\b(let me know|feel free to (reach out|ask|message)|reach out|don'?t hesitate to (reach out|ask|contact))\b[^.!?\n]*\b(questions?|anything( else)?|need anything|help)\b[^.!?\n]*[.!?]?/gi;
const NEXT_STEP = /\b(send (me |over )?(over )?your (resume|cv)|calendly|my calendar|find a time|what times?|which (day|time)|when (are you|works|would|is good)|are you (free|available)|your availability|set up a (call|time|chat)|grab (a )?(coffee|call)|hop on a (call|quick)|introduce you to|connect you with|refer you|put in a (good )?word|happy to (chat|talk|meet|hop|grab|share more|set up)|could you|can you|would you (be able|mind|like|want)|please (send|share|fill)|let me know (when|what|which|a time|if (that|this|tuesday|monday|wednesday|thursday|friday) works))\b/i;
const BOOKED = /\b(just accepted|accepted (the|your) (invite|invitation|meeting)|looking forward to (it|chatting|talking|speaking|meeting|our|seeing|catching up|the call|the chat)|see you (then|soon|on|tomorrow|next|monday|tuesday|wednesday|thursday|friday)|talk (to you )?(then|tomorrow|on (monday|tuesday|wednesday|thursday|friday))|updated the invite|sent (you )?(an|the) invite|calendar invite|(is|are|got us) booked)\b/i;
const CONNECT = /\b((so |really )?(happy|glad|great|nice|excited) to (be )?connect(ed)?|thanks? (you )?for (connecting|the connection|reaching out|the add)|great connecting)\b/i;
const SIGNOFF = /\b(congrat\w*|best of luck|good luck|best wishes|have a (great|good|nice|wonderful|fun|happy)|enjoyed (chatting|talking|our|the|meeting)|thanks|thank you|appreciate|you'?re welcome|no problem|happy to help|glad (i could|to help)|feel free|reach out (any ?time|whenever|if)|don'?t hesitate|let me know if|keep in touch|stay in touch|cheers|sounds (good|great)|will do|awesome|perfect|take care|all the best|merry|happy holidays)\b/i;
const lastLine = (t) => t.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/).filter(Boolean).pop() || '';
const learnKey = (t = '') => lastLine(t).toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
export function readTheirs(text = '', learned = {}) {
  const t = String(text || '').trim();
  if (!t || t === '(attachment)') return 'unsure';
  const k = learnKey(t);
  if (k && (learned.reply || []).includes(k)) return 'reply';
  if (k && (learned.open || []).includes(k)) return 'open';
  const rest = t.replace(OPEN_ASK, ' ');
  if (/\?/.test(rest) || NEXT_STEP.test(rest)) return 'reply';
  if (BOOKED.test(t)) return 'booked';
  if (CONNECT.test(t) && t.length < 220) return 'connect';
  if (SIGNOFF.test(t) || OPEN_ASK.test(t)) return 'open';
  return 'unsure';
}
export { learnKey };

const days = (iso, now) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? Math.floor((now - t) / DAY) : Infinity; };
const ago = (d) => d === 0 ? 'today' : d === 1 ? 'yesterday' : d < 14 ? `${d} days ago` : d < 60 ? `${Math.round(d / 7)} weeks ago` : `${Math.round(d / 30)} months ago`;
const span = (d) => d < 60 ? `${Math.round(d / 7)} weeks` : d < 365 ? `${Math.round(d / 30)} months` : 'over a year';
const firstName = (n = '') => n.trim().split(/\s+/)[0] || 'They';
const snippet = (t = '', n = 80) => { const s = t.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };

// How much a relationship has actually happened: real back-and-forth, a call, help.
export function engagement({ thread, person, status } = {}) {
  let e = 0;
  if (thread) { e += Math.min(thread.turns || 0, 6); if ((thread.theirCount || 0) >= 2) e += 2; }
  if (person?.chat?.happenedAt || ['meeting', 'coffee'].includes(status)) e += 4;
  if (['referral', 'interview', 'offer'].includes(status)) e += 6;
  if (person?.starred) e += 5;
  return e;
}

// Learn from "Not worth it": a kind you keep skipping counts for less, and eventually stops showing
// unless the reason is strong (they're waiting on you).
export function kindFactor(prefs = {}, kind) {
  const skip = prefs.skips?.[kind] || 0, act = prefs.acts?.[kind] || 0;
  return (act + 2) / (act + skip + 2);
}

// threads: { key: thread } from the LinkedIn import. people: saved people. net: buildNetwork(). log: entries.
export function suggestions({ threads = {}, people = {}, net = [], log = [], prefs = {}, dismissed = {}, verdicts = {}, now = Date.now(), chatStage }) {
  const out = new Map(); // one suggestion per person, the strongest reason wins
  const put = (s) => {
    const dis = dismissed[s.key];
    // A dismissal holds until something new happens with them.
    if (dis && dis.kind === s.kind && (!s.activityAt || Date.parse(s.activityAt) <= Date.parse(dis.at))) return;
    s.weight *= kindFactor(prefs, s.kind);
    if (s.weight < 8 && !s.strong) return;
    const cur = out.get(s.key);
    if (!cur || s.weight > cur.weight) out.set(s.key, s);
  };
  const netByKey = new Map(net.map((p) => [p.key, p]));

  // 1. Coffee chats: prep, debrief, thank-you. Time-sensitive, so they lead.
  if (chatStage) for (const p of net) {
    const st = chatStage(p); if (!st) continue;
    const reason = st === 'prep' ? (p.chat?.at ? `Coffee chat ${new Date(p.chat.at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}. Get your questions ready.` : 'Coffee chat booked. Add the time and your questions.')
      : st === 'debrief' ? 'How did your chat go? Write it down while it\'s fresh.' : 'Send your thank-you today, while they remember the chat.';
    put({ key: p.key, kind: 'chat', stage: st, name: p.name, company: p.company, reason, weight: 200, strong: true, action: 'open' });
  }

  // 2. They wrote last. Only a message that needs an answer is a to-do; a sign-off or a booked chat isn't.
  for (const t of Object.values(threads)) {
    if (t.lastFromYou || !t.lastTheirsAt) continue;
    const d = days(t.lastTheirsAt, now);
    const v = verdicts[t.key];
    const said = v && v.at === t.lastTheirsAt ? (v.needs ? 'reply' : 'open') : null;
    const kind = said || readTheirs(t.lastTheirsBody, prefs.learned);
    const sig = signals(t.lastTheirsBody);
    const quote = snippet(t.lastTheirsBody);
    const base = { key: t.key, name: t.name, company: t.company, url: t.url, conv: t.conv, activityAt: t.lastTheirsAt, quote };
    if (kind === 'reply') {
      const what = sig.question ? 'asked you something' : 'offered a next step';
      if (d <= WINDOWS.reply) put({ ...base, kind: 'reply', reason: `${firstName(t.name)} ${said ? 'wrote' : what} ${ago(d)} and hasn't heard back.`,
        weight: 120 - d * 3 + (sig.offer ? 30 : 0) + (sig.question ? 20 : 0) + Math.min(t.turns || 0, 6) * 2, strong: true, action: 'reply' });
      else if (d <= WINDOWS.lateReply) put({ ...base, kind: 'late_reply', reason: `${firstName(t.name)} ${what} ${ago(d)}. Still worth answering, with a short apology for the wait.`,
        weight: 45 - (d - WINDOWS.reply) * 0.5 + (sig.offer ? 15 : 0), action: 'reply' });
    } else if (kind === 'connect' && d <= WINDOWS.reply) {
      put({ ...base, kind: 'connect', reason: `${firstName(t.name)} said they're glad to connect. No reply needed, but if you want more than a connection, ask for a 15-minute chat.`,
        weight: 30 - d, action: 'reply' });
    } else if (kind === 'unsure' && d <= WINDOWS.reply) {
      put({ ...base, kind: 'ask', reason: `Does ${firstName(t.name)} need a reply? Coldbrew isn't sure, so it's asking instead of guessing.`,
        weight: 60 - d * 2, action: 'ask', askAt: t.lastTheirsAt, body: t.lastTheirsBody });
    }
    // booked and open: nothing to do today. They come back later as a good check-in.
  }

  // 3. Your own recent sends with no answer yet: one or two nudges, then it closes.
  for (const e of log) {
    if (!followUpDue(e, now)) continue;
    const d = days(e.lastTouchAt || e.sentAt, now);
    put({ key: keyOf(e), id: e.id, kind: 'follow', name: e.name || 'Unknown', company: e.company, activityAt: e.lastTouchAt || e.sentAt,
      reason: `No reply to your ${e.followUps ? 'follow-up' : e.channel === 'linkedin_note' ? 'connection note' : 'message'} from ${ago(d)}. ${e.followUps ? 'One last short nudge, then let it go.' : 'A short follow-up often gets the answer.'}`,
      weight: 70 - (e.followUps || 0) * 15, action: 'follow' });
  }

  // 4. Replies you logged yourself (not imported) that you haven't answered.
  for (const e of log) {
    if (e.imported || e.demo || !isReply(e) || !e.repliedAt) continue;
    const d = days(e.repliedAt, now);
    if (d > WINDOWS.reply || Date.parse(e.lastTouchAt || e.sentAt) > Date.parse(e.repliedAt)) continue;
    put({ key: keyOf(e), kind: 'reply', name: e.name || 'Unknown', company: e.company, url: e.profileUrl, activityAt: e.repliedAt,
      reason: `${firstName(e.name)} replied ${ago(d)}. Keep it going.`, weight: 110 - d * 3, strong: true, action: 'reply' });
  }

  // 5. Recruiting season at a company you're tracking.
  for (const p of net) if (p.recruitDue) put({ key: p.key, kind: 'recruit', name: p.name, company: p.company,
    reason: `Full-time hiring at ${p.company || 'their company'} usually opens about now. Good time to ask how it looks this year.`, weight: 75, action: 'checkin' });

  // 6. Reconnect, but only with people you've had a real exchange with. Time alone is never the reason.
  for (const p of net) {
    if (!p.due) continue;
    const t = threads[p.key];
    const eng = engagement({ thread: t, person: people[p.key], status: p.status });
    if (eng < 4) continue;
    const how = people[p.key]?.chat?.happenedAt || ['meeting', 'coffee'].includes(p.status) ? 'You had a chat' : ['referral', 'interview', 'offer'].includes(p.status) ? 'They helped you get in the door' : t ? `You traded ${t.theirCount + t.mineCount} messages` : 'You talked';
    put({ key: p.key, kind: 'reconnect', name: p.name, company: p.company, activityAt: p.lastTouchAt,
      reason: `${how}, and it's been ${span(p.since)}. A short update keeps the door open.`, weight: 20 + eng * 3, action: 'checkin' });
  }

  return [...out.values()].sort((a, b) => b.weight - a.weight);
}
const keyOf = (e) => personKey(e.name, e.company);
