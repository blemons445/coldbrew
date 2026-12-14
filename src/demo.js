// Synthetic sends for trying out the Insights tab. Every entry is flagged demo:true
// and is labeled as demo data in the UI. Reply odds are made up to show how the
// learning works, not real benchmarks.
import { analyze } from './grader.js';

function rng(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}

const FIRST = ['Alex', 'Jordan', 'Taylor', 'Morgan', 'Casey', 'Riley', 'Jamie', 'Avery', 'Quinn', 'Drew', 'Reese', 'Parker', 'Rowan', 'Sam', 'Hayden', 'Blake'];
const COMPANIES = ['Northwind', 'Contoso', 'Fabrikam', 'Initech', 'Globex', 'Umbrella Labs', 'Stark Cloud', 'Wayne Data', 'Acme Security', 'Hooli'];
const ROLES = ['SDR Manager', 'Account Executive', 'VP of Sales', 'Sales Director', 'BDR Lead', 'Recruiter'];
const HOOKS = [
  (c) => `Saw your post about how ${c} ramps new SDRs.`,
  (c) => `Congrats on the new role at ${c}.`,
  (c) => `Noticed ${c} just opened an Austin office.`,
];
const GENERIC = [
  () => 'I hope this email finds you well.',
  () => 'My name is Jordan and I wanted to reach out.',
  () => 'I came across your profile and was impressed by your experience.',
];
const MIDDLE_SHORT = ["I'm a junior at State chasing SDR internships."];
const MIDDLE_LONG = [
  "I'm a junior at State studying business, and I'm passionate about sales. I've been involved in several organizations on campus, led a fundraising campaign that raised money for a local charity, and I recently finished final rounds for a sales internship. I'm a hardworking self-starter and I think I would be a great fit for a team like yours. I'd love to learn about your career path, how you got started, what you look for in new hires, and what a day looks like on your team.",
];
const ASK_SMALL = ['Would you be open to a 15-minute call next week?', 'Any advice for someone trying to break into SDR work?'];
const ASK_BIG = ['Could we set up a 30 minute call this week? My resume is attached.', 'Would you be willing to refer me for an open role?'];

export function makeDemoLog(count = 200, seed = 42) {
  const r = rng(seed);
  const pickOne = (a) => a[Math.floor(r() * a.length)];
  const out = [];
  const now = Date.now();
  for (let i = 0; i < count; i++) {
    const first = pickOne(FIRST);
    const company = pickOne(COMPANIES);
    const hook = r() < 0.5;
    const long = r() < 0.4;
    const big = r() < 0.35;
    const channel = r() < 0.7 ? 'email' : 'linkedin_msg';
    const opener = hook ? pickOne(HOOKS)(company) : pickOne(GENERIC)();
    const body = `Hi ${first},\n\n${opener} ${long ? pickOne(MIDDLE_LONG) : pickOne(MIDDLE_SHORT)}\n\n${big ? pickOne(ASK_BIG) : pickOne(ASK_SMALL)}\n\nJordan`;
    const subject = channel === 'email' ? pickOne(['sdr question', 'quick question', 'Student reaching out', 'Exciting Opportunity To Connect!']) : '';
    const rep = analyze(body, { subject, channel, ctx: { name: first, company } });
    // Made-up odds so the demo shows a clear pattern.
    let p = 0.03 + (hook ? 0.14 : 0) + (long ? 0 : 0.05) + (big ? 0 : 0.06);
    p = Math.max(0.01, p);
    const days = 6 + Math.floor(r() * 50);
    const roll = r();
    const status = roll < p * 0.35 ? 'meeting' : roll < p * 0.6 ? 'positive' : roll < p ? 'replied' : r() < 0.03 ? 'bounced' : 'no_reply';
    const sentAt = new Date(now - days * 864e5).toISOString();
    out.push({
      id: 'demo' + i, demo: true, createdAt: sentAt, sentAt, channel, subject, body, name: `${first} (demo)`, company, role: pickOne(ROLES),
      variant: hook ? 'hook-first' : 'generic', score: rep.total, grade: rep.grade, features: rep.features, featuresVersion: 1, status,
      repliedAt: ['replied', 'positive', 'meeting'].includes(status) ? sentAt : null,
    });
  }
  return out;
}

// A handful of made-up people so Today, Log and Network have something to show.
// Every one is marked sample:true (log) or demo:true (people) and is removed with the demo data.
export function makeSamples(now = Date.now()) {
  const D = 864e5, iso = (ms) => new Date(ms).toISOString();
  const e = (id, name, company, role, status, daysAgo, extra = {}) => ({
    id: 'sample' + id, sample: true, createdAt: iso(now - daysAgo * D), sentAt: iso(now - daysAgo * D), channel: extra.channel || 'email',
    subject: extra.subject || '', body: extra.body || `Hi ${name.split(' ')[0]},\n\nSaw your team just opened an Austin office. I'm a junior at State weighing audit against advisory, and you made that exact move.\n\nWhat made you switch?\n\nWould Tue 2pm or Wed 10am work for 15 minutes?\n\nJordan`,
    name: `${name} (sample)`, company, role, status, score: extra.score ?? 84, grade: extra.score && extra.score < 80 ? 'C' : 'B',
    repliedAt: ['replied', 'meeting', 'coffee', 'referral'].includes(status) ? iso(now - (daysAgo - 1) * D) : null, followUps: extra.followUps || 0, ...extra,
  });
  const log = [
    e(1, 'Avery Lin', 'Northwind', 'Advisory Manager', 'meeting', 6),
    e(2, 'Morgan Diaz', 'Contoso', 'Senior Associate', 'coffee', 3),
    e(3, 'Casey Brooks', 'Fabrikam', 'Recruiter', 'referral', 120, { score: 91 }),
    e(4, 'Riley Shah', 'Initech', 'Audit Senior', 'sent', 4, { channel: 'linkedin_msg', score: 77 }),
    e(5, 'Quinn Patel', 'Globex', 'Tax Manager', 'sent', 9, { followUps: 1, score: 72 }),
    e(6, 'Drew Kim', 'Hooli', 'Analyst', 'accepted', 2, { channel: 'linkedin_note', body: 'Hi Drew, fellow State accounting student here. Your post on first-year audit hours was the most honest one I have read. Would love to connect.' }),
  ];
  const key = (n, c) => `${n} (sample)|${c}`.toLowerCase();
  const people = {
    [key('Avery Lin', 'Northwind')]: { name: 'Avery Lin (sample)', company: 'Northwind', demo: true, chat: { at: (() => { const d = new Date(now + D); d.setHours(14, 0, 0, 0); const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T14:00`; })(), questions: 'How did you decide to move from audit to advisory?\nWhat do first-years get wrong?' }, notes: 'Replied to my Austin office note. Booked 20 minutes.' },
    [key('Morgan Diaz', 'Contoso')]: { name: 'Morgan Diaz (sample)', company: 'Contoso', demo: true, chat: { at: (() => { const d = new Date(now - 2 * 3600e3); const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:00`; })() } },
    [key('Casey Brooks', 'Fabrikam')]: { name: 'Casey Brooks (sample)', company: 'Fabrikam', demo: true, cadence: 49, notes: 'Referred me for the spring audit internship. Told me to shadow 20 client calls before my first one.', remember: 'Runs marathons. Training for Austin in February.', touches: [{ at: iso(now - 60 * D), kind: 'checkin' }] },
  };
  // A recruiter who wrote last and asked a question: shows "Waiting on you" with a Reply button.
  const threads = {
    [key('Sam Rivera', 'Umbrella')]: { key: key('Sam Rivera', 'Umbrella'), demo: true, name: 'Sam Rivera (sample)', company: 'Umbrella', url: '', conv: '',
      lastAt: iso(now - 2 * D), lastFromYou: false, startedByYou: false, theirCount: 2, mineCount: 1, turns: 2,
      lastTheirsAt: iso(now - 2 * D), lastTheirsBody: 'Thanks for the note! Happy to chat about the summer analyst role. Are you free Thursday afternoon?', lastMineAt: iso(now - 4 * D) },
  };
  return { log, people, threads };
}
