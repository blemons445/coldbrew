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
  () => 'My name is Bruce and I wanted to reach out.',
  () => 'I came across your profile and was impressed by your experience.',
];
const MIDDLE_SHORT = ["I'm a junior at Texas A&M chasing SDR internships."];
const MIDDLE_LONG = [
  "I'm a junior at Texas A&M studying business, and I'm passionate about sales. I've been involved in several organizations on campus, led a fundraising campaign that raised money for a local charity, and I recently finished final rounds for a sales internship. I'm a hardworking self-starter and I think I would be a great fit for a team like yours. I'd love to learn about your career path, how you got started, what you look for in new hires, and what a day looks like on your team.",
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
    const body = `Hi ${first},\n\n${opener} ${long ? pickOne(MIDDLE_LONG) : pickOne(MIDDLE_SHORT)}\n\n${big ? pickOne(ASK_BIG) : pickOne(ASK_SMALL)}\n\nBruce`;
    const subject = channel === 'email' ? pickOne(['sdr question', 'quick question', 'Aggie reaching out', 'Exciting Opportunity To Connect!']) : '';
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
