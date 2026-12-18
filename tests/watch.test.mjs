// The send watcher's bookkeeping: events from LinkedIn -> log entries and weekly counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { absorb, invitesFromExport, weekCount, weekSummary, parseAgo, emptyWatch } from '../src/watch.js';

const NOW = Date.parse('2026-12-07T12:00:00Z');
const at = (h) => new Date(NOW - h * 36e5).toISOString();
let n = 0; const uid = () => 'id' + ++n;

test('25 requests sent with Coldbrew closed are all counted when it opens', () => {
  const events = Array.from({ length: 25 }, (_, i) => ({ id: 'e' + i, type: 'invite', name: `Person ${i}`, url: `https://www.linkedin.com/in/p${i}/`, note: '', at: at(i) }));
  const r = absorb(emptyWatch(), [], events, { now: NOW, uid });
  assert.equal(weekCount(r.watch, NOW), 25);
  assert.equal(r.log.length, 25, 'every request shows up in the log');
  assert.ok(r.log.every((e) => e.noNote && !e.body && !e.needsGrade));
});

test('a note read later from the Sent page fills in a request seen without one, and adds one that was missed', () => {
  const ev = [{ id: 'a', type: 'invite', name: 'Kim Ray', url: 'https://www.linkedin.com/in/kim/', note: '', at: at(1) }];
  const one = absorb(emptyWatch(), [], ev, { now: NOW, uid });
  assert.equal(one.log.length, 1);
  const page = [{ id: 'p', type: 'sent-page', at: new Date(NOW).toISOString(), items: [
    { name: 'Kim Ray', url: 'https://www.linkedin.com/in/kim/', ago: 'Sent 1 hour ago', note: 'Hi Kim, fellow Aggie here and curious about your team.' },
    { name: 'Lee Park', url: 'https://www.linkedin.com/in/lee/', ago: 'Sent 2 days ago', note: 'Hi Lee, saw your talk at the career fair last week.' },
    { name: 'No Note', url: 'https://www.linkedin.com/in/nn/', ago: 'Sent 3 days ago' },
  ] }];
  const two = absorb(one.watch, one.log, page, { now: NOW, uid });
  const kim = two.log.filter((e) => e.name === 'Kim Ray');
  assert.equal(kim.length, 1);
  assert.match(kim[0].body, /fellow Aggie/);
  assert.ok(kim[0].needsGrade && !kim[0].noNote);
  assert.equal(two.log.filter((e) => e.name === 'Lee Park').length, 1);
  assert.equal(two.log.filter((e) => e.name === 'No Note').length, 0, "the Sent page alone doesn't add requests without a note");
  const three = absorb(two.watch, two.log, [{ ...page[0], id: 'p2' }], { now: NOW, uid });
  assert.equal(three.log.length, two.log.length, 'seeing the page again adds nothing');
});

test('the same events twice are only counted once', () => {
  const ev = [{ id: 'a', type: 'invite', name: 'Kim Ray', url: '/in/kim', note: 'Hi Kim, fellow Aggie here.', at: at(1) }];
  const one = absorb(emptyWatch(), [], ev, { now: NOW, uid });
  const two = absorb(one.watch, one.log, ev, { now: NOW, uid });
  assert.equal(weekCount(two.watch, NOW), 1);
  assert.equal(two.log.length, 1);
  assert.equal(two.log[0].channel, 'linkedin_note');
  assert.equal(two.log[0].source, 'browser');
});

test('a note is logged once even if you also logged it by hand', () => {
  const log = [{ id: 'x', channel: 'linkedin_note', name: 'Kim Ray', body: 'Hi Kim', sentAt: at(2), status: 'sent' }];
  const r = absorb(emptyWatch(), log, [{ id: 'a', type: 'invite', name: 'Kim Ray', note: 'Hi Kim', at: at(1) }], { now: NOW, uid });
  assert.equal(r.log.length, 1);
});

test('only the last 7 days count toward the week', () => {
  const ev = [
    { id: '1', type: 'invite', name: 'A', at: at(24 * 2) },
    { id: '2', type: 'invite', name: 'B', at: at(24 * 8) },
  ];
  assert.equal(weekCount(absorb(emptyWatch(), [], ev, { now: NOW, uid }).watch, NOW), 1);
});

test('the Sent invitations page catches up phone sends without double counting browser ones', () => {
  const w1 = absorb(emptyWatch(), [], [{ id: '1', type: 'invite', name: 'Kim Ray', url: 'https://www.linkedin.com/in/kim/', at: at(5) }], { now: NOW, uid }).watch;
  const page = { id: '2', type: 'sent-page', at: at(0), items: [
    { name: 'Kim Ray', url: 'https://www.linkedin.com/in/kim/', ago: 'Sent today' },
    { name: 'Bo Fox', url: 'https://www.linkedin.com/in/bo/', ago: 'Sent 3 days ago' },
    { name: 'Old One', url: 'https://www.linkedin.com/in/old/', ago: 'Sent 2 weeks ago' },
  ] };
  const r = absorb(w1, [], [page], { now: NOW, uid });
  assert.equal(Object.keys(r.watch.invites).length, 3);
  assert.equal(weekCount(r.watch, NOW), 2);
  assert.equal(r.watch.invites['linkedin.com/in/kim'].src, 'browser', 'exact browser time wins');
  assert.ok(r.watch.meta.lastSentPageAt);
});

test('a message to a new person starts a log entry; a second message is a follow-up', () => {
  const a = absorb(emptyWatch(), [], [{ id: '1', type: 'message', name: 'Jane Doe', text: 'Hi Jane, quick question about audit.', first: true, at: at(48) }], { now: NOW, uid });
  assert.equal(a.log.length, 1);
  const b = absorb(a.watch, a.log, [{ id: '2', type: 'message', name: 'Jane Doe', text: 'Following up with one more thought.', first: false, at: at(1) }], { now: NOW, uid });
  assert.equal(b.log.length, 1);
  assert.equal(b.log[0].followUps, 1);
});

test('messaging someone after a note marks the request accepted', () => {
  const a = absorb(emptyWatch(), [], [{ id: '1', type: 'invite', name: 'Lee Wong', url: '/in/lee', note: 'Hi Lee', at: at(30) }], { now: NOW, uid });
  const b = absorb(a.watch, a.log, [{ id: '2', type: 'message', name: 'Lee Wong', text: 'Thanks for connecting!', at: at(1) }], { now: NOW, uid });
  assert.ok(Object.values(b.watch.invites)[0].acceptedAt);
});

test('the Messaging list marks a reply when their message is newest', () => {
  const log = [{ id: 'x', channel: 'linkedin_msg', name: 'Jane Doe', body: 'Hi', sentAt: at(30), status: 'sent' },
    { id: 'y', channel: 'linkedin_msg', name: 'Sam Ortiz', body: 'Hi', sentAt: at(30), status: 'sent' }];
  const r = absorb(emptyWatch(), log, [{ id: '1', type: 'messaging-list', at: at(0), items: [{ name: 'Jane Doe', fromYou: false }, { name: 'Sam Ortiz', fromYou: true }] }], { now: NOW, uid });
  assert.equal(r.log.find((e) => e.name === 'Jane Doe').status, 'replied');
  assert.equal(r.log.find((e) => e.name === 'Sam Ortiz').status, 'sent');
  assert.equal(log[0].status, 'sent', 'inputs are not changed');
});

test('export requests fill the count and merge with what the browser saw', () => {
  const w1 = absorb(emptyWatch(), [], [{ id: '1', type: 'invite', name: 'Kim Ray', url: 'https://www.linkedin.com/in/kim', at: at(5) }], { now: NOW, uid }).watch;
  const { watch, added } = invitesFromExport(w1, [
    { name: 'Kim Ray', url: 'linkedin.com/in/kim', sentAt: at(5), note: false, accepted: true },
    { name: 'New Person', url: 'linkedin.com/in/new', sentAt: at(30), note: true, accepted: false },
  ], at(0));
  assert.equal(added, 1);
  assert.equal(weekCount(watch, NOW), 2);
  assert.ok(watch.invites['linkedin.com/in/kim'].acceptedAt);
  assert.equal(w1.invites['linkedin.com/in/kim'].acceptedAt, undefined, 'inputs are not changed');
});

test('labels say where numbers come from and when to catch up', () => {
  const r = absorb(emptyWatch(), [], [{ id: '1', type: 'invite', name: 'A', at: at(0.05) }], { now: NOW, uid });
  const s = weekSummary(r.watch, { limit: 100, now: NOW });
  assert.equal(s.line, '1 connection request sent this week');
  assert.match(s.sources, /Seen in your browser · last send 3 min ago/);
  assert.equal(s.needsCatchup, true);
  assert.equal(weekSummary(emptyWatch(), { enabled: false, now: NOW }).sources, 'Watching sends is off.');
});

test('reads LinkedIn time labels', () => {
  assert.equal(parseAgo('Sent today', NOW), NOW);
  assert.equal(parseAgo('Sent yesterday', NOW), NOW - 864e5);
  assert.equal(parseAgo('Sent 3 days ago', NOW), NOW - 3 * 864e5);
  assert.equal(parseAgo('2 weeks ago', NOW), NOW - 14 * 864e5);
  assert.equal(parseAgo('5 hours ago', NOW), NOW);
  assert.ok(Number.isNaN(parseAgo('', NOW)));
});

test('an unreadable page is flagged, then cleared once it reads again', () => {
  const a = absorb(emptyWatch(), [], [{ id: '1', type: 'unreadable', page: 'sent-page', at: at(1) }], { now: NOW, uid });
  assert.equal(weekSummary(a.watch, { now: NOW }).unreadable.page, 'sent-page');
  const b = absorb(a.watch, [], [{ id: '2', type: 'sent-page', at: at(0), items: [{ name: 'A', url: '/in/a', ago: 'Sent today' }] }], { now: NOW, uid });
  assert.equal(weekSummary(b.watch, { now: NOW }).unreadable, null);
});

test('A message in a conversation that already had history is logged once, as a reply', () => {
  const a = absorb(emptyWatch(), [], [
    { id: '1', type: 'message', name: 'Dylan Rock', url: 'https://www.linkedin.com/in/dylan/', text: 'Thanks Dylan, Tuesday works.', first: false, at: at(2) },
    { id: '2', type: 'message', name: 'Dylan Rock', url: 'https://www.linkedin.com/in/dylan/', text: 'Thanks Dylan, Tuesday works.', first: false, at: at(2) },
  ], { now: NOW, uid });
  const mine = a.log.filter((e) => e.name === 'Dylan Rock');
  assert.equal(mine.length, 1);
  assert.equal(mine[0].goal, 'reply');
});

test('one invite seen as "Simon" and logged as "Simon Akrouche" is one entry (Bruce, Dec 17)', async () => {
  const { absorb, emptyWatch, sameSendPerson } = await import('../src/watch.js');
  const at = '2026-12-17T20:00:00.000Z';
  const log = [{ id: 'a', channel: 'linkedin_note', name: 'Simon Akrouche', body: 'Simon, your 3 paths for 2027 stuck with me.', sentAt: '2026-12-17T19:58:00.000Z', status: 'sent', score: 81 }];
  const r = absorb(emptyWatch(), log, [{ id: 'e1', type: 'invite', name: 'Simon', url: '', note: '', at }], { now: Date.parse(at) });
  assert.equal(r.log.filter((e) => e.channel === 'linkedin_note').length, 1);
  assert.equal(r.log[0].name, 'Simon Akrouche');
  assert.equal(r.log[0].score, 81);
  // A different Simon, or the same first name hours later, stays separate.
  assert.equal(sameSendPerson('Simon', 'Simon Akrouche', at, '2026-12-17T23:00:00.000Z'), false);
  assert.equal(sameSendPerson('Simon Lee', 'Simon Akrouche', at, at), false);
  assert.equal(sameSendPerson('Simon', 'Simone Ray', at, at), false);
});
