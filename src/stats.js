// Learns from your own send log: which message traits actually got replies.
import { analyze, FEATURE_LABELS } from './grader.js';

export const STATUSES = [
  ['sent', 'Sent, waiting'],
  ['accepted', 'Accepted connection'],
  ['replied', 'Replied'],
  ['positive', 'Positive reply'],
  ['meeting', 'Call booked'],
  ['coffee', 'Coffee chat done'],
  ['referral', 'Referred me'],
  ['interview', 'Interview'],
  ['offer', 'Offer'],
  ['no_reply', 'No reply'],
  ['bounced', 'Bounced'],
];
const REPLY = new Set(['replied', 'positive', 'meeting', 'coffee', 'referral', 'interview', 'offer']);
// How far each status got in the job-hunt pipeline.
export const STAGE_RANK = { sent: 0, no_reply: 0, bounced: -1, accepted: 0.5, replied: 1, positive: 1, meeting: 2, coffee: 2, referral: 3, interview: 4, offer: 5 };
export const FUNNEL = [[0, 'Contacted'], [1, 'Replied'], [2, 'Call or coffee chat'], [3, 'Referral'], [4, 'Interview'], [5, 'Offer']];

// Follow-up schedule: first nudge after 3 days, second after 7 more. Then let it go.
export const FOLLOW_DAYS = [3, 7];
// Follow-ups only make sense for recent sends. Past this, a no-reply is closed, not a to-do.
export const FOLLOW_WINDOW_DAYS = 30;
export function followUpDue(e, now = Date.now()) {
  if (e.demo || e.imported || !(e.status === 'sent' || e.status === 'no_reply')) return false;
  // A connection request nobody has accepted yet can't be followed up on LinkedIn. Wait for the accept.
  if (e.channel === 'linkedin_note') return false;
  const sent = Date.parse(e.sentAt || '');
  if (Number.isFinite(sent) && now - sent > FOLLOW_WINDOW_DAYS * 864e5) return false;
  const n = e.followUps || 0;
  if (n >= FOLLOW_DAYS.length) return false;
  const t = Date.parse(e.lastTouchAt || e.sentAt || '');
  return Number.isFinite(t) && now - t >= FOLLOW_DAYS[n] * 864e5;
}
export const isReply = (e) => REPLY.has(e.status);

// A send counts once it has an outcome, or once it has gone `waitDays` with no answer.
export function outcomeKnown(e, waitDays = 5, now = Date.now()) {
  if (e.status === 'bounced') return false;
  if (e.status !== 'sent') return true;
  const t = Date.parse(e.lastTouchAt || e.sentAt || e.createdAt || '');
  return Number.isFinite(t) && now - t > waitDays * 864e5;
}

const rate = (r, n) => (n ? r / n : 0);
const smooth = (r, n) => (r + 1) / (n + 2);

function zScore(r1, n1, r0, n0) {
  if (!n1 || !n0) return 0;
  const p = (r1 + r0) / (n1 + n0);
  const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n0));
  return se ? (r1 / n1 - r0 / n0) / se : 0;
}

function evidence(z, n1, n0) {
  if (n1 < 5 || n0 < 5) return 'not enough data';
  const a = Math.abs(z);
  return a >= 2 ? 'strong' : a >= 1.3 ? 'some' : 'weak';
}

export function featuresFor(e, opts = {}) {
  if (e.features && e.featuresVersion === 1) return e.features;
  if (!e.body) return null;
  return analyze(e.body, { subject: e.subject, channel: e.channel, ctx: { name: e.name, company: e.company }, noteLimit: opts.noteLimit }).features;
}

export function computeInsights(log, opts = {}) {
  const waitDays = opts.waitDays ?? 5;
  const channel = opts.channel || 'all';
  const rows = log.filter((e) => channel === 'all' || e.channel === channel);
  const known = rows.filter((e) => outcomeKnown(e, waitDays));
  const pending = rows.filter((e) => e.status === 'sent' && !outcomeKnown(e, waitDays)).length;
  const bounced = rows.filter((e) => e.status === 'bounced').length;
  const n = known.length;
  const replies = known.filter(isReply).length;
  const positives = known.filter((e) => e.status === 'positive' || e.status === 'meeting').length;

  const buckets = [[0, 59, 'Under 60'], [60, 74, '60 to 74'], [75, 89, '75 to 89'], [90, 100, '90+']].map(([lo, hi, label]) => {
    const b = known.filter((e) => typeof e.score === 'number' && e.score >= lo && e.score <= hi);
    const r = b.filter(isReply).length;
    return { label, n: b.length, r, rate: rate(r, b.length) };
  });

  const withF = known.map((e) => { const f = featuresFor(e, opts); return { e, f: f && { ...f, followedUp: (e.followUps || 0) > 0 } }; }).filter((x) => x.f);
  const features = Object.keys(FEATURE_LABELS).map((key) => {
    const yes = withF.filter((x) => x.f[key]);
    const no = withF.filter((x) => !x.f[key]);
    const r1 = yes.filter((x) => isReply(x.e)).length;
    const r0 = no.filter((x) => isReply(x.e)).length;
    const z = zScore(r1, yes.length, r0, no.length);
    return {
      key, label: FEATURE_LABELS[key], n1: yes.length, r1, n0: no.length, r0,
      rate1: rate(r1, yes.length), rate0: rate(r0, no.length),
      lift: smooth(r1, yes.length) / smooth(r0, no.length), z, evidence: evidence(z, yes.length, no.length),
    };
  }).filter((f) => f.n1 > 0 && f.n0 > 0).sort((a, b) => Math.abs(b.z) - Math.abs(a.z));

  const replied = known.filter(isReply).map((e) => e.score).filter((s) => typeof s === 'number');
  const ignored = known.filter((e) => !isReply(e)).map((e) => e.score).filter((s) => typeof s === 'number');
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

  const byVariant = {};
  for (const e of known) {
    const v = (e.variant || '').trim();
    if (!v) continue;
    byVariant[v] = byVariant[v] || { variant: v, n: 0, r: 0 };
    byVariant[v].n++; if (isReply(e)) byVariant[v].r++;
  }

  const contacted = rows.filter((e) => e.status !== 'bounced');
  const funnel = FUNNEL.map(([rank, label]) => ({ label, n: contacted.filter((e) => (STAGE_RANK[e.status] ?? 0) >= rank).length }));
  const byGoal = {};
  for (const e of known) {
    const g = e.goal || 'cold';
    byGoal[g] = byGoal[g] || { goal: g, n: 0, r: 0, adv: 0 };
    byGoal[g].n++; if (isReply(e)) byGoal[g].r++; if ((STAGE_RANK[e.status] ?? 0) >= 2) byGoal[g].adv++;
  }

  return {
    funnel, byGoal: Object.values(byGoal).sort((a, b) => b.n - a.n),
    total: rows.length, n, replies, positives, pending, bounced, rate: rate(replies, n),
    buckets, features, avgReplied: avg(replied), avgIgnored: avg(ignored),
    variants: Object.values(byVariant).sort((a, b) => b.n - a.n),
    ready: n >= 30 && replies >= 3,
  };
}

// Naive odds-ratio model with shrinkage: a rough "chance of reply" for a draft,
// based only on traits with enough data on both sides.
export function predictReply(features, insights) {
  if (!insights || !insights.ready || !features) return null;
  const base = smooth(insights.replies, insights.n);
  let odds = base / (1 - base);
  const used = [];
  for (const f of insights.features) {
    const minSide = Math.min(f.n1, f.n0);
    if (minSide < 10) continue;
    const p1 = smooth(f.r1, f.n1), p0 = smooth(f.r0, f.n0);
    const orYes = (p1 / (1 - p1)) / (base / (1 - base));
    const orNo = (p0 / (1 - p0)) / (base / (1 - base));
    const w = Math.min(1, minSide / 60) * 0.6; // shrink toward baseline; traits overlap
    const or = features[f.key] ? orYes : orNo;
    odds *= Math.pow(or, w);
    if (Math.abs(Math.log(or)) * w > 0.08) used.push({ label: f.label, has: !!features[f.key], up: or > 1 });
  }
  const p = Math.min(0.95, Math.max(0.005, odds / (1 + odds)));
  return { p, base, used: used.slice(0, 4) };
}

export function topFindings(insights, k = 4) {
  if (!insights) return [];
  return insights.features.filter((f) => f.evidence === 'strong' || f.evidence === 'some').slice(0, k).map((f) =>
    `${f.label}: ${Math.round(f.rate1 * 100)}% reply rate with it vs ${Math.round(f.rate0 * 100)}% without (${f.n1} vs ${f.n0} sends, ${f.evidence} evidence)`);
}
