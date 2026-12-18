import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findBanned, findOffLimits, phraseRe } from '../src/banned.js';
import { migrateSettings, priceOf, usdOf, setupGap, modelOf } from '../src/providers.js';
import { normalizeResult, systemPrompt, userPrompt, copyPrompt } from '../src/ai.js';
import { dropFalseLength as dfl } from '../src/ai.js';

test('banned phrases: all ten built-ins are caught, with what to do instead', () => {
  const text = "I hope this email finds you well. I'm reaching out because I came across your profile. I know you're busy, but could I pick your brain? I'm passionate about audit and want to leverage your expertise. Don't hesitate to reply, we can circle back. Just following up.";
  const ids = findBanned(text).map((b) => b.id);
  for (const id of ['finds_you_well', 'reaching_out', 'came_across', 'know_youre_busy', 'pick_your_brain', 'passionate', 'leverage', 'dont_hesitate', 'circle_back', 'just_following_up']) assert.ok(ids.includes(id), id);
  assert.ok(findBanned(text).every((b) => b.instead));
});
test('banned phrases: a clean message passes, curly apostrophes still match, your own list works', () => {
  assert.deepEqual(findBanned('Saw you moved from audit into advisory. What made you switch?'), []);
  assert.equal(findBanned('Can I pick your brain?').length, 1);
  assert.deepEqual(findBanned('Hey Sam, so happy to connect!').map((b) => b.id), ['happy_to_connect']);
  assert.equal(findBanned('Glad to be connected. Great connecting with you.').length, 1);
  assert.deepEqual(findBanned('Would you be open to a call? I can connect you with my manager.'), []);
  assert.equal(findBanned('I know you’re busy').length, 1);
  assert.equal(findBanned('Quick   SYNC next week?', ['quick sync'])[0].own, true);
  assert.equal(phraseRe(''), null);
  assert.deepEqual(findOffLimits('I was an Eagle Scout', ['eagle scout', 'GPA']), ['eagle scout']);
});
test('settings migrate from the old mode to a provider', () => {
  assert.equal(migrateSettings({ mode: 'rules' }).provider, 'none');
  assert.equal(migrateSettings({ mode: 'claude' }).provider, 'claude');
  assert.equal(migrateSettings({ mode: 'hybrid' }).provider, 'claude');
  const o = migrateSettings({ mode: 'ollama', ollamaUrl: 'http://localhost:11434/', ollamaModel: 'qwen3:8b' });
  assert.equal(o.provider, 'local'); assert.equal(o.localUrl, 'http://localhost:11434/v1'); assert.equal(o.localModel, 'qwen3:8b');
  assert.equal(migrateSettings({ mode: 'claude', provider: 'openai' }).provider, 'openai');
});
test('prices: Claude built in, others only when you enter them, local is free', () => {
  assert.deepEqual(priceOf({ provider: 'claude', claudeModel: 'claude-sonnet-5-5' }), [2, 10]);
  assert.equal(priceOf({ provider: 'openai', openaiModel: 'x' }), null);
  assert.deepEqual(priceOf({ provider: 'openai', openaiPriceIn: 1, openaiPriceOut: 4 }), [1, 4]);
  assert.deepEqual(priceOf({ provider: 'local' }), [0, 0]);
  assert.equal(usdOf([2, 10], 1e6, 1e5), 3);
  assert.equal(usdOf(null, 1, 1), null);
});
test('setup gaps name what is missing', () => {
  assert.match(setupGap({ provider: 'claude' }), /API key/);
  assert.equal(setupGap({ provider: 'claude', claudeKey: 'k' }), '');
  assert.match(setupGap({ provider: 'gemini', geminiKey: 'k' }), /model/);
  assert.match(setupGap({ provider: 'local' }), /model/);
  assert.equal(modelOf({ provider: 'claude' }), 'claude-sonnet-5-5');
});
test('AI results: a Must failure caps the score, 80+ drops fixes, at most 3 fixes, no em dashes', () => {
  const r = normalizeResult({ score: 88, verdict: 'x', must_fails: [{ rule: 'Nothing invented', quote: 'q', fix: 'f' }], fixes: [1, 2, 3, 4].map((i) => ({ issue: 'i' + i, fix: 'f', better_line: '' })), claims: [], rewrite_body: 'a — b' });
  assert.equal(r.score, 59); assert.equal(r.fixes.length, 3); assert.equal(r.rewrite_body, 'a, b');
  const ok = normalizeResult({ score: 85, must_fails: [], fixes: [{ issue: 'i', fix: 'f' }] });
  assert.equal(ok.fixes.length, 0);
});
test('prompts carry the protocol, your lists, and the safety line', () => {
  const sys = systemPrompt({ channel: 'linkedin_note', noteLimit: 200, goal: 'cold', banned: ['quick sync'], offLimits: ['my GPA'] });
  for (const s of ['pick your brain', 'quick sync', 'my GPA', '200 characters', 'Safety:', 'Nothing invented']) assert.ok(sys.toLowerCase().includes(s.toLowerCase()), s);
  const u = userPrompt({ channel: 'email', subject: 's', body: 'b', learn: 'why advisory', wrong: ['ran a marathon'], ctx: { name: 'A' } });
  assert.match(u, /why advisory/); assert.match(u, /ran a marathon/);
  assert.doesNotMatch(copyPrompt({ channel: 'email', body: 'b', goal: 'cold' }), /JSON object described/);
});

test('writing versions builds its prompt without a missing name (caught a real bug)', async () => {
  const { writeVersions } = await import('../src/ai.js');
  const err = await writeVersions({ provider: 'none' }, { channel: 'linkedin_note', ctx: { name: 'Sam' }, facts: [{ fact: 'x', quote: '' }], work: '', styles: ['funny', 'work'], about: '', noteLimit: 300, findings: [], current: '', goal: 'cold', previous: null, banned: [], offLimits: [] }).then(() => null, (e) => e);
  assert.ok(!(err instanceof ReferenceError), err && err.message);
});

test('Do the job is swapped for a plain version when there is no work sample', async () => {
  const { stylesFor } = await import('../src/ai.js');
  assert.deepEqual(stylesFor(['funny', 'work'], ''), ['funny', 'straight']);
  assert.deepEqual(stylesFor(['funny', 'work'], 'Three prospects: ...'), ['funny', 'work']);
  assert.deepEqual(stylesFor(['work'], ''), ['straight']);
});

test('Tone answers become plain instructions, and no humor drops the Funny version', async () => {
  const { toneLine, stylesFor, systemPrompt } = await import('../src/ai.js');
  assert.equal(toneLine({}), '');
  assert.equal(toneLine({ formality: 'mid', length: 'some' }), '');
  assert.match(toneLine({ humor: 'dry', direct: 'fast' }), /Dry, understated humor.*Get to the point fast/);
  assert.deepEqual(stylesFor(['funny', 'straight'], '', { humor: 'none' }), ['straight']);
  assert.match(systemPrompt({ channel: 'linkedin_msg', tone: { warmth: 'calm' } }), /Calm and matter-of-fact/);
});
test('Reply to them is a goal and grades a short answer fairly', async () => {
  const { GOALS, analyze } = await import('../src/grader.js');
  assert.ok(GOALS.reply);
  assert.equal(Object.keys(GOALS)[0], 'cold');
  const r = analyze('Hi Dana, Tuesday at 2 works great. Want me to send a calendar invite?', { channel: 'linkedin_msg', goal: 'reply', ctx: { name: 'Dana Hanson' } });
  assert.ok(!r.fixes.some((f) => /reason for picking them|cold hook/i.test(f.text)), JSON.stringify(r.fixes));
});

test('a 188-character note is never failed for length (Bruce, Simon note)', () => {
  const body = 'Simon, your 3 paths for 2027 stuck with me, esp. the micro-agency of one. I\u2019m a Texas A&M marketing student building AI tools. Which of the three would you bet on for someone starting out?';
  assert.equal(body.length, 188);
  const ai = { score: 82, must_fails: [{ rule: "200 characters or fewer including spaces (LinkedIn's hard limit)", quote: body, fix: 'Cut to 200 characters' }] };
  const r = normalizeResult(dfl(ai, { channel: 'linkedin_note', body, noteLimit: 200 }));
  assert.equal(r.must_fails.length, 0);
  assert.equal(r.score, 82);
  // A note that really is over keeps the fail.
  const long = body + ' '.repeat(20);
  assert.equal(normalizeResult(dfl(ai, { channel: 'linkedin_note', body: long, noteLimit: 200 })).must_fails.length, 1);
  // Other must fails stay.
  const other = { score: 80, must_fails: [{ rule: 'Never invent facts', quote: 'x', fix: 'remove it' }] };
  assert.equal(normalizeResult(dfl(other, { channel: 'linkedin_note', body, noteLimit: 200 })).must_fails.length, 1);
  assert.match(userPrompt({ channel: 'linkedin_note', body, noteLimit: 200 }), /exactly 188 characters/);
});
