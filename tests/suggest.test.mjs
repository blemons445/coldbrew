import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestions, signals, kindFactor } from '../src/suggest.js';
import { buildNetwork } from '../src/network.js';

const now = Date.parse('2026-12-14T12:00:00Z');
const ago = (d) => new Date(now - d * 864e5).toISOString();
const thread = (key, o) => ({ key, name: key.split('|')[0].replace(/\b\w/g, (c) => c.toUpperCase()), company: '', url: 'linkedin.com/in/x', conv: 'c-' + key, turns: 1, theirCount: 1, mineCount: 1, ...o });

test('signals spot questions and offers', () => {
  assert.equal(signals('When are you free next week?').question, true);
  assert.equal(signals('Happy to chat, here is my calendly').offer, true);
  assert.equal(signals('Thanks, good luck!').question, false);
  assert.equal(signals('Thanks, good luck!').offer, false);
});

test('they wrote last recently: waiting on you, ranked by strength', () => {
  const threads = {
    'ana|': thread('ana|', { lastFromYou: false, lastTheirsAt: ago(2), lastTheirsBody: 'Happy to chat. Send me your resume?' }),
    'bo|': thread('bo|', { lastFromYou: false, lastTheirsAt: ago(10), lastTheirsBody: 'Sure, what times work for you next week' }),
    'cy|': thread('cy|', { lastFromYou: true, lastTheirsAt: ago(1), lastTheirsBody: 'Sure?' }), // you already answered
  };
  const s = suggestions({ threads, now });
  assert.deepEqual(s.map((x) => x.key), ['ana|', 'bo|']);
  assert.ok(s.every((x) => x.strong && x.kind === 'reply'));
  assert.match(s[0].reason, /asked you something/);
});

test('old threads only come back with a question or an offer, and never past 60 days', () => {
  const threads = {
    'old|': thread('old|', { lastFromYou: false, lastTheirsAt: ago(30), lastTheirsBody: 'Good luck with everything.' }),
    'ask|': thread('ask|', { lastFromYou: false, lastTheirsAt: ago(30), lastTheirsBody: 'Would you want an intro to our recruiter?' }),
    'ancient|': thread('ancient|', { lastFromYou: false, lastTheirsAt: ago(400), lastTheirsBody: 'Want to grab coffee?' }),
  };
  const s = suggestions({ threads, now });
  assert.deepEqual(s.map((x) => x.key), ['ask|']);
  assert.equal(s[0].kind, 'late_reply');
});

test('imported and old sends never become follow-ups', () => {
  const e = (o) => ({ id: Math.random().toString(36), name: 'Dee', company: '', channel: 'linkedin_msg', status: 'sent', sentAt: ago(5), ...o });
  const log = [e({}), e({ name: 'Imp', imported: true }), e({ name: 'Old', sentAt: ago(200), status: 'no_reply' })];
  const s = suggestions({ log, now });
  assert.deepEqual(s.map((x) => x.name), ['Dee']);
});

test('reconnect only with real relationships, never just because time passed', () => {
  const people = {
    'deep|': { name: 'Deep', touches: [{ at: ago(200), kind: 'message' }], addedAt: ago(300) },
    'thin|': { name: 'Thin', touches: [{ at: ago(200), kind: 'message' }], addedAt: ago(300) },
  };
  const threads = { 'deep|': thread('deep|', { lastFromYou: true, lastAt: ago(200), turns: 5, theirCount: 4, mineCount: 4 }), 'thin|': thread('thin|', { lastFromYou: true, lastAt: ago(200), turns: 1 }) };
  const net = buildNetwork([], people, now);
  const s = suggestions({ threads, people, net, now });
  assert.deepEqual(s.map((x) => x.key), ['deep|']);
  assert.equal(s[0].kind, 'reconnect');
});

test('Not worth it holds until something new happens, and skipped kinds fade', () => {
  const threads = { 'ana|': thread('ana|', { lastFromYou: false, lastTheirsAt: ago(3), lastTheirsBody: 'Can you send your resume?' }) };
  assert.equal(suggestions({ threads, now, dismissed: { 'ana|': { kind: 'reply', at: ago(1) } } }).length, 0);
  assert.equal(suggestions({ threads, now, dismissed: { 'ana|': { kind: 'reply', at: ago(5) } } }).length, 1);
  assert.equal(kindFactor({ skips: { reconnect: 6 } }, 'reconnect'), 1); // skipping teaches nothing
  assert.equal(kindFactor({}, 'reply'), 1);
});

// Bruce's real examples (Dec 14): almost the whole Waiting on you list was sign-offs and booked chats.
test('sign-offs, booked chats and "happy to connect" are not reply to-dos', async () => {
  const { readTheirs } = await import('../src/suggest.js');
  const cases = [
    ["Congratulations Bruce that's awesome news! Enjoyed chatting and best of luck with everything.", 'open'],
    ['Sounds great, just accepted. Have a good weekend!', 'booked'],
    ['Perfect, thank you so much! I just updated the invite. Looking forward to seeing you then.', 'booked'],
    ["Don't hesitate to reach out with any other questions", 'open'],
    ['Let me know if you have any other questions!', 'open'],
    ['Hi Bruce, happy to connect!', 'connect'],
    ['Thanks for connecting!', 'connect'],
    ['Happy to chat! What times work for you next week?', 'reply'],
    ['Send me your resume and I can pass it along.', 'reply'],
    ['How did the interview go?', 'reply'],
    ['Looking forward to it! Should I send a Zoom link?', 'reply'],
    ['ok', 'unsure'],
  ];
  for (const [text, want] of cases) assert.equal(readTheirs(text), want, text);
});

test('Today lists only messages that need a reply, and asks when unsure', () => {
  const threads = {
    'will|': thread('will|', { lastFromYou: false, lastTheirsAt: ago(2), lastTheirsBody: "Congratulations Bruce that's awesome news! Enjoyed chatting and best of luck." }),
    'dana|': thread('dana|', { lastFromYou: false, lastTheirsAt: ago(2), lastTheirsBody: 'Sounds great, just accepted. Have a good weekend!' }),
    'sam|': thread('sam|', { lastFromYou: false, lastTheirsAt: ago(2), lastTheirsBody: 'Hi Bruce, happy to connect!' }),
    'kai|': thread('kai|', { lastFromYou: false, lastTheirsAt: ago(2), lastTheirsBody: 'ok' }),
    'ana|': thread('ana|', { lastFromYou: false, lastTheirsAt: ago(2), lastTheirsBody: 'Are you free Thursday?' }),
  };
  const s = suggestions({ threads, now });
  const by = Object.fromEntries(s.map((x) => [x.key, x]));
  assert.deepEqual(s.filter((x) => x.strong).map((x) => x.key), ['ana|']);
  assert.ok(!by['will|'] && !by['dana|']);
  assert.equal(by['sam|'].kind, 'connect');
  assert.equal(by['kai|'].kind, 'ask');
  // Your answer holds for that message.
  const s2 = suggestions({ threads, now, verdicts: { 'kai|': { at: ago(2), needs: true } } });
  assert.ok(s2.find((x) => x.key === 'kai|').strong);
  // And Coldbrew learns the line.
  const s3 = suggestions({ threads, now, prefs: { learned: { open: ['ok'], reply: [] } } });
  assert.ok(!s3.find((x) => x.key === 'kai|'));
});
