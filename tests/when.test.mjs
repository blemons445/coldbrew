import test from 'node:test';
import assert from 'node:assert/strict';
import { factAge } from '../src/when.js';
import { ageNote } from '../src/ai.js';

const read = '2026-12-16T00:00:00Z', now = Date.parse(read);

test('fact dates come only from what the page showed', () => {
  assert.equal(factAge('2w', read, now).label, '2 weeks ago');
  assert.equal(factAge('2w', read, now).freshness, 'fresh');
  assert.equal(factAge('3mo', read, now).freshness, 'recent');
  assert.equal(factAge('1yr', read, now).freshness, 'old');
  assert.equal(factAge('2m', read, now).label, 'today'); // LinkedIn's m is minutes, mo is months
  assert.equal(factAge('Mar 2024 - Present', read, now).freshness, 'ongoing');
  assert.match(factAge('Jan 2022 - Jun 2023', read, now).label, /^ended/);
  assert.equal(factAge('', read, now), null);
  assert.equal(factAge('yesterday-ish', read, now), null);
});

test('a relative date counts from when the page was read, not from now', () => {
  const later = now + 30 * 86400000;
  assert.equal(factAge('2w', read, later).label, '6 weeks ago');
});

test('the writer is told how old a fact is, and old ones are flagged', () => {
  assert.equal(ageNote({ when: '', readAt: read }), '');
  assert.match(ageNote({ when: '2yr', readAt: read }), /^ \[old, /);
});

test('each fact also shows the actual date', () => {
  const r = '2026-12-16T12:00:00Z', n = Date.parse(r);
  assert.equal(factAge('5d', r, n).date, 'Dec 11, 2026');
  assert.equal(factAge('2w', r, n).date, 'about Dec 2, 2026');
  assert.equal(factAge('3mo', r, n).date, 'about Sep 2026');
  assert.equal(factAge('Jan 5, 2025', r, n).date, 'Jan 5, 2025');
  assert.equal(factAge('2019', r, n).date, '2019');
});
