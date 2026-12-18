// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/grader.js';
import { computeInsights, predictReply } from '../src/stats.js';
import { parseCSVObjects, toCSV } from '../src/csv.js';
import { makeDemoLog } from '../src/demo.js';

const BAD = `Dear Sir or Madam,\n\nMy name is Bruce and I hope this email finds you well. I am a hardworking student who is passionate about sales and I wanted to reach out because I came across your profile. I would love to set up a 30 minute call this week. I have attached my resume. Looking forward to hearing from you!!`;
const GOOD = `Hi Sarah,\n\nYou wrote that Tanium's new Austin SDR pod ramps reps in 30 days. I'm curious how.\n\nI'm a junior at Texas A&M and just finished final rounds for a sales internship, so I've been studying how teams ramp new reps. How did you structure the first month for your pod?\n\nWould you be open to a 15-minute call next week?\n\nBruce`;

test('strong email beats weak email by a wide margin', () => {
  const bad = analyze(BAD, { subject: 'Opportunity!!', channel: 'email' });
  const good = analyze(GOOD, { subject: 'sdr ramp question', channel: 'email', ctx: { name: 'Sarah Lee', company: 'Tanium' } });
  assert.ok(good.total >= 90, `good scored ${good.total}`);
  assert.ok(bad.total <= 45, `bad scored ${bad.total}`);
  assert.equal(good.grade, 'A');
});

test('catches clichés, big asks, and placeholders', () => {
  const r = analyze(BAD, { channel: 'email' });
  const text = r.categories.flatMap((c) => c.notes.map((n) => n.text)).join(' ');
  assert.match(text, /finds you well/);
  assert.match(text, /ask is big/);
  const p = analyze('Hi {{first_name}}, saw your post at [Company]. Open to a chat?', { channel: 'email' });
  assert.equal(p.categories.find((c) => c.key === 'personalization').score, 0);
});

test('reads the name from the greeting', () => {
  assert.equal(analyze('Hi Sarah,\n\nOpen to a quick chat?', { channel: 'email' }).features.usesName, true);
  assert.equal(analyze('Hi there,\n\nOpen to a quick chat?', { channel: 'email' }).features.usesName, false);
});

test('LinkedIn notes respect the character limit', () => {
  const long = 'Hi Mark, '.padEnd(320, 'x');
  const r = analyze(long, { channel: 'linkedin_note', noteLimit: 300 });
  assert.equal(r.categories.find((c) => c.key === 'length').score, 0);
  const r200 = analyze('Hi Mark, fellow Aggie here. Loved your post on outbound at Tanium. I\'m a junior chasing SDR roles and would value your take. Open to connecting?', { channel: 'linkedin_note', noteLimit: 200 });
  assert.equal(r200.categories.find((c) => c.key === 'length').score, 15);
  assert.equal(r200.categories.find((c) => c.key === 'subject'), undefined);
});

test('empty input is handled', () => {
  assert.equal(analyze('   ', {}).empty, true);
});

test('insights find the traits that drive replies in demo data', () => {
  const ins = computeInsights(makeDemoLog());
  assert.ok(ins.ready);
  const hook = ins.features.find((f) => f.key === 'hook');
  assert.ok(hook.rate1 > hook.rate0 * 2, 'hooks should win clearly');
  const strong = analyze(GOOD, { channel: 'email', subject: 'sdr question', ctx: { name: 'Sarah', company: 'Tanium' } });
  const weak = analyze(BAD, { channel: 'email' });
  assert.ok(predictReply(strong.features, ins).p > predictReply(weak.features, ins).p);
});

test('pending sends inside the wait window are not counted', () => {
  const now = new Date().toISOString();
  const ins = computeInsights([{ status: 'sent', sentAt: now, body: 'Hi' }, { status: 'replied', sentAt: now, body: 'Hi' }]);
  assert.equal(ins.pending, 1);
  assert.equal(ins.n, 1);
});

test('CSV round-trips quotes, commas, and newlines', () => {
  const rows = [{ body: 'Hi "Sam",\nline two, with comma', replied: 'yes' }];
  const back = parseCSVObjects(toCSV(rows, ['body', 'replied']));
  assert.deepEqual(back, rows);
});

import { factCheck } from '../src/grader.js';
import { verifyFacts } from '../src/ai.js';

test('fact check flags invented names and numbers, passes grounded claims', () => {
  const ctx = { name: 'Dana Ortiz', company: 'Northwind Security', notes: 'Posted last week about hiring 6 SDRs for a new Austin team' };
  assert.equal(factCheck('Hi Dana,\n\nSaw your post about the 6 new SDR seats in Austin. Open to a call?', ctx).unsupported.length, 0);
  const bad = factCheck('Hi Dana,\n\nLoved your keynote at SaaStr. Saw you are hiring 12 SDRs in Denver.', ctx);
  assert.equal(bad.unsupported.length, 2);
  assert.equal(factCheck('Hi Dana, open to a call?', {}).active, false);
});

test('unverified claims cap the score', () => {
  const ctx = { name: 'Dana', company: 'Northwind', notes: 'hiring SDRs in Austin' };
  const r = analyze('Hi Dana,\n\nCongrats on Northwind raising a Series B from Sequoia. I\'m a junior at Texas A&M. Open to a 15-minute call next week?', { channel: 'email', subject: 'sdr team', ctx });
  assert.ok(r.total <= 69);
  assert.match(r.verdict, /verified/);
});

test('quotes the AI invents are dropped', () => {
  const sources = [{ text: "We're hiring 6 SDRs for our new Austin office. DM me." }];
  const out = verifyFacts([
    { fact: 'hiring', quote: "We're hiring 6 SDRs for our new Austin office", source: 1 },
    { fact: 'spoke at SaaStr', quote: 'Excited to speak at SaaStr Annual next month', source: 1 },
  ], sources);
  assert.deepEqual(out.map((f) => f.verified), [true, false]);
});

import { followUpDue } from '../src/stats.js';

test('follow-up due after 3 days, then 7, then stops', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const sent = (days, extra = {}) => ({ status: 'sent', sentAt: new Date(now - days * 864e5).toISOString(), ...extra });
  assert.equal(followUpDue(sent(2), now), false);
  assert.equal(followUpDue(sent(4), now), true);
  assert.equal(followUpDue(sent(10, { followUps: 1, lastTouchAt: new Date(now - 5 * 864e5).toISOString() }), now), false);
  assert.equal(followUpDue(sent(20, { followUps: 1, lastTouchAt: new Date(now - 8 * 864e5).toISOString() }), now), true);
  assert.equal(followUpDue(sent(30, { followUps: 2 }), now), false);
  assert.equal(followUpDue(sent(10, { status: 'replied' }), now), false);
  assert.equal(followUpDue(sent(45), now), false); // too old to chase
  assert.equal(followUpDue(sent(5, { imported: true }), now), false); // history, not a to-do
});

test('thank-you notes are not punished for having no ask', () => {
  const body = `Hi Sarah,\n\nThanks for the time on Tuesday. Your tip about shadowing calls in week one stuck with me, and I already asked my manager about it.\n\nBruce`;
  const cold = analyze(body, { channel: 'email', subject: 'thanks', ctx: { name: 'Sarah' } });
  const thanks = analyze(body, { channel: 'email', subject: 'thanks', goal: 'thanks', ctx: { name: 'Sarah' } });
  assert.ok(thanks.total > cold.total, `thanks ${thanks.total} vs cold ${cold.total}`);
  assert.equal(thanks.goal, 'thanks');
});

test('pipeline funnel counts each stage and everything past it', () => {
  const log = ['sent', 'no_reply', 'replied', 'coffee', 'referral', 'interview', 'offer'].map((status, i) => ({ id: String(i), status, channel: 'email', goal: 'coffee', score: 80, sentAt: '2026-11-01T00:00:00Z' }));
  const ins = computeInsights(log, { waitDays: 5, now: Date.parse('2026-12-01') });
  const f = Object.fromEntries(ins.funnel.map((x) => [x.label, x.n]));
  assert.equal(f.Replied, 5);
  assert.equal(f.Interview, 2);
  assert.equal(f.Offer, 1);
  assert.equal(ins.byGoal[0].goal, 'coffee');
});

test('swap sheet: each "swap this" scores worse than its "for this"', () => {
  const base = (open, ask, subject) => analyze(`Hi Sarah,\n\n${open} I'm a junior at Texas A&M heading into sales and I'm curious how your team at Tanium ramps new SDRs.\n\n${ask}\n\nBruce`, { channel: 'email', subject, ctx: { name: 'Sarah Lee', company: 'Tanium' } });
  const good = base('You said the new Austin SDR pod ramps reps in 30 days.', 'Mind if I send 2 quick questions?', 'sdr ramp question');
  const cases = [
    base('You said the new Austin SDR pod ramps reps in 30 days.', 'Mind if I send 2 quick questions?', 'Internship Opportunity Inquiry'),
    base('My name is Bruce. You said the new Austin SDR pod ramps reps in 30 days.', 'Mind if I send 2 quick questions?', 'sdr ramp question'),
    base('I hope all is well. You said the new Austin SDR pod ramps reps in 30 days.', 'Mind if I send 2 quick questions?', 'sdr ramp question'),
    base('You said the new Austin SDR pod ramps reps in 30 days.', 'Can we hop on a quick call?', 'sdr ramp question'),
    base('You said the new Austin SDR pod ramps reps in 30 days. I love your industry.', 'Mind if I send 2 quick questions?', 'sdr ramp question'),
  ];
  for (const c of cases) assert.ok(c.total < good.total, `${c.total} should be < ${good.total}`);
  cases.splice(4, 0, base('You said the new Austin SDR pod ramps reps in 30 days. I would be a great fit for your team.', 'Mind if I send 2 quick questions?', 'sdr ramp question'));
  const longGood = base("You said the new Austin SDR pod ramps reps in 30 days. I've been doing 40 practice dials a week.", 'Mind if I send 2 quick questions?', 'sdr ramp question');
  assert.ok(cases[4].total < longGood.total, `great-fit ${cases[4].total} vs ${longGood.total}`);
  const swapNote = cases[2].categories.flatMap((c) => c.notes).find((n) => /Swap "Hope all is well"/.test(n.text));
  assert.ok(swapNote, 'shows the replacement phrase');
});

test('coffee chat goal is not punished for asking for a chat', () => {
  const body = `Hi Sarah,\n\nSaw your post about the new Austin SDR pod at Tanium. I'm a junior at Texas A&M heading into sales.\n\nWould you be open to a 15-minute call sometime this month? Happy to work around your schedule.\n\nBruce`;
  const coffee = analyze(body, { channel: 'email', subject: 'aggie sdr question', goal: 'coffee', ctx: { name: 'Sarah', company: 'Tanium' } });
  assert.ok(!coffee.categories.flatMap((c) => c.notes).some((n) => /big first step/.test(n.text)));
});

test('complimenting their post is flagged; engaging with a point is not', () => {
  const ctx = { name: 'Sarah Lee', company: 'Tanium' };
  const end = " I'm a junior at Texas A&M heading into sales and curious how your team at Tanium ramps new SDRs.\n\nMind if I send 2 quick questions?\n\nBruce";
  const praise = analyze('Hi Sarah,\n\nLoved your last LinkedIn post!' + end, { channel: 'email', subject: 'sdr ramp question', ctx });
  const bare = analyze('Hi Sarah,\n\nSaw your post about ramping SDRs.' + end, { channel: 'email', subject: 'sdr ramp question', ctx });
  const engage = analyze('Hi Sarah,\n\nYou said new SDRs should shadow calls for a week before dialing.' + end, { channel: 'email', subject: 'sdr ramp question', ctx });
  const notes = (r) => r.categories.flatMap((c) => c.notes).map((n) => n.text).join(' | ');
  assert.match(notes(praise), /Loved your post/);
  assert.match(notes(bare), /opener every automation tool writes/);
  assert.ok(engage.total > bare.total && engage.total > praise.total, `${engage.total} vs ${bare.total} / ${praise.total}`);
});

import { buildNetwork, recruitDue, networkHealth, personKey } from '../src/network.js';

test('network: repliers show up, check-ins come due on their cadence', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  const ago = (d) => new Date(now - d * 864e5).toISOString();
  const log = [
    { id: '1', name: 'Sarah Lee', company: 'Tanium', status: 'coffee', sentAt: ago(120), repliedAt: ago(95), channel: 'email' },
    { id: '4', name: 'Lee Park', company: 'Globex', status: 'accepted', sentAt: ago(40), channel: 'linkedin_note' },
    { id: '2', name: 'Mark Chen', company: 'Fabrikam', status: 'no_reply', sentAt: ago(20), channel: 'email' },
    { id: '3', name: 'Dana Ruiz', company: 'Contoso', status: 'replied', sentAt: ago(12), repliedAt: ago(10), channel: 'linkedin_msg' },
  ];
  const people = { [personKey('Dana Ruiz', 'Contoso')]: { cadence: 21, touches: [{ at: ago(2), kind: 'checkin' }] } };
  const net = buildNetwork(log, people, now);
  assert.deepEqual(net.map((p) => p.name).sort(), ['Dana Ruiz', 'Lee Park', 'Sarah Lee']);
  assert.equal(net.find((p) => p.name === 'Lee Park').cadence, 180); // light tier
  assert.equal(net.find((p) => p.name === 'Sarah Lee').cadence, 90); // had a chat
  const sarah = net.find((p) => p.name === 'Sarah Lee');
  assert.equal(sarah.due, true);
  assert.equal(sarah.since, 95);
  const dana = net.find((p) => p.name === 'Dana Ruiz');
  assert.equal(dana.due, false);
  assert.equal(dana.nextIn, 19);
  assert.equal(networkHealth(net).due, 1);
});

test('network: recruiting nudge the month before apps open, once', () => {
  const nov = Date.parse('2026-11-15T12:00:00Z');
  assert.equal(recruitDue({ recruitMonth: 12, touches: [] }, nov), true);
  assert.equal(recruitDue({ recruitMonth: 3, touches: [] }, nov), false);
  assert.equal(recruitDue({ recruitMonth: 12, touches: [{ kind: 'recruit', at: '2026-11-10T00:00:00Z' }] }, nov), false);
});

test('check-in goal rewards giving, flags job asks', () => {
  const ctx = { name: 'Sarah Lee', company: 'Tanium', notes: 'told me to shadow 20 calls before my first dial' };
  const give = analyze("Hey Sarah,\n\nTook your advice and shadowed 20 calls before my first dial at my campus job. Turns out you were right, I booked 2 meetings my first week.\n\nHow did the Austin pod's first quarter go?\n\nBruce", { channel: 'email', subject: 'you were right', goal: 'checkin', ctx });
  const ask = analyze("Hey Sarah,\n\nJust checking in! Is Tanium hiring any new grad SDRs? Would love a referral if so.\n\nBruce", { channel: 'email', subject: 'checking in', goal: 'checkin', ctx });
  assert.ok(give.total >= 85, `give ${give.total}`);
  assert.ok(ask.total < give.total - 20, `ask ${ask.total} vs give ${give.total}`);
});

import { readFileSync } from 'node:fs';
import { readZip, parseLinkedInExport, dedupeAgainst, parseDate } from '../src/linkedin.js';

test('LinkedIn export: reads the zip and turns conversations into sends with real outcomes', async () => {
  const zip = readFileSync(new URL('./fixtures/linkedin-export.zip', import.meta.url));
  const files = await readZip(zip, /(messages|connections|invitations)\.csv$/i);
  assert.deepEqual(Object.keys(files).sort(), ['Connections.csv', 'Invitations.csv', 'messages.csv']);
  const r = parseLinkedInExport(files, { now: Date.parse('2026-11-03T12:00:00Z') });
  assert.equal(r.me, 'Alex Student');
  const by = Object.fromEntries(r.entries.map((e) => [e.name + '|' + e.channel, e]));
  const sarah = by['Sarah Lee|linkedin_msg'];
  assert.equal(sarah.status, 'replied');
  assert.equal(sarah.company, 'Tanium');
  assert.equal(sarah.followUps, 1);
  assert.equal(sarah.repliedAt, '2026-10-06T09:30:00.000Z');
  assert.match(sarah.body, /A&M/);
  assert.equal(by['Mark Chen|linkedin_msg'].status, 'no_reply');
  assert.equal(by['Jordan Park|linkedin_msg'].status, 'no_reply');
  const lee = by['Lee Wong|linkedin_note'];
  assert.ok(lee && lee.accepted && lee.status === 'sent', JSON.stringify(lee));
  assert.ok(!by['Recruiter Bot|linkedin_msg'] && !by['Dana Ruiz|linkedin_msg'], 'inbound conversations are not sends');
  assert.deepEqual(r.contacts.map((c) => c.name).sort(), ['Dana Ruiz', 'Sarah Lee']);
  assert.equal(r.stats.groupSkipped, 1);
  assert.equal(r.stats.inboundSkipped, 1);
  assert.equal(dedupeAgainst([{ name: 'Sarah Lee', channel: 'linkedin_msg', sentAt: '2026-10-01T20:00:00Z', body: 'x' }], r.entries).length, r.entries.length - 1);
});

test('LinkedIn dates in all three export formats', () => {
  assert.equal(new Date(parseDate('2026-10-01 15:02:11 UTC')).toISOString(), '2026-10-01T15:02:11.000Z');
  assert.equal(new Date(parseDate('15 Sep 2026')).toISOString(), '2026-09-15T00:00:00.000Z');
  assert.equal(new Date(parseDate('11/1/26, 4:05 PM')).toISOString(), '2026-11-01T16:05:00.000Z');
});

test('"Something else" carries the sender\'s own words into the prompt', async () => {
  const { setCustomGoal, GOALS } = await import('../src/grader.js');
  const { systemPrompt } = await import('../src/ai.js');
  setCustomGoal('ask if their team takes summer interns');
  assert.match(systemPrompt({ channel: 'linkedin_note', goal: 'custom' }), /this message is for: ask if their team takes summer interns/);
  setCustomGoal('');
  assert.doesNotMatch(GOALS.custom.guide, /own words/);
});

test('"would love to connect" as a note closer costs points, but not "connect you with"', async () => {
  const { analyze, CONNECT_CLOSER, lastSentence } = await import('../src/grader.js');
  const base = 'Hey Nicholas, I liked your post on hand-written content and have been relying less on AI with my posts.';
  const a = analyze(base + ' Would love to connect and follow your page.', { channel: 'linkedin_note' });
  const b = analyze(base + ' Do you still draft posts by hand?', { channel: 'linkedin_note' });
  const ask = (r) => r.categories.find((c) => c.key === 'ask');
  assert.ok(ask(a).notes.some((n) => /would love to connect/.test(n.text)));
  assert.ok(!ask(b).notes.some((n) => /would love to connect/.test(n.text)));
  assert.ok(CONNECT_CLOSER.test(lastSentence("Thanks! Let's connect.")));
  assert.ok(!CONNECT_CLOSER.test(lastSentence('Happy to connect you with my manager.')));
  // Only connection notes; a LinkedIn message can say it.
  const m = analyze(base + ' Would love to connect.', { channel: 'linkedin_msg' });
  assert.ok(!ask(m).notes.some((n) => /would love to connect/.test(n.text)));
});
