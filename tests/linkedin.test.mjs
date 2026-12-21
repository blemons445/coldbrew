// LinkedIn export import, run against a raw-style export: BOM, CRLF, a Notes block,
// HTML entities, a credentialed name, attachment-only replies, ads, spam, drafts,
// and a zip written with data descriptors inside a folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readZip, parseLinkedInExport, dedupeAgainst } from '../src/linkedin.js';

const NOW = Date.parse('2026-12-06');
const load = async (zip) => readZip(readFileSync(new URL(`./fixtures/${zip}`, import.meta.url)), /(messages|connections|invitations|profile)\.csv$/i);

test('reads a raw LinkedIn zip with folders and data descriptors', async () => {
  const files = await load('Complete_LinkedInDataExport_12-06-2026.zip');
  assert.ok(files['messages.csv'] && files['Connections.csv'] && files['Invitations.csv'] && files['Profile.csv']);
});

test('turns a raw export into clean log entries and contacts', async () => {
  const r = parseLinkedInExport(await load('Complete_LinkedInDataExport_12-06-2026.zip'), { now: NOW });
  assert.equal(r.me, 'Alex Student');
  const byName = Object.fromEntries(r.entries.map((e) => [e.name, e]));
  // "Jane Doe, MBA" is one person, and her attachment-only reply still counts.
  assert.equal(byName['Jane Doe, MBA'].status, 'replied');
  assert.equal(byName['Jane Doe, MBA'].company, 'Tanium');
  assert.match(byName['Jane Doe, MBA'].body, /ask “why” ramp faster\. I'm a junior at A&M/);
  assert.doesNotMatch(byName['Jane Doe, MBA'].body, /<|&#/);
  assert.equal(byName['Sam Ortiz'].status, 'no_reply');
  // The accepted note isn't counted twice.
  assert.deepEqual(r.entries.filter((e) => e.name === 'Lee Wong').map((e) => e.channel), ['linkedin_note']);
  assert.equal(byName['Lee Wong'].status, 'replied');
  // Ads, company pages, spam, drafts and group chats stay out.
  assert.equal(r.entries.length, 3);
  assert.equal(r.stats.junk, 3);
  assert.equal(r.stats.groupSkipped, 1);
  assert.deepEqual(r.contacts.map((c) => c.name).sort(), ['Jane Doe, MBA', 'Lee Wong']);
});

test('loose CSVs work too, and re-importing adds nothing', async () => {
  const dir = new URL('./fixtures/linkedin-raw/', import.meta.url);
  const files = Object.fromEntries(['messages.csv', 'Connections.csv', 'Invitations.csv'].map((f) => [f, readFileSync(new URL(f, dir), 'utf8')]));
  const r = parseLinkedInExport(files, { now: NOW });
  assert.equal(r.me, 'Alex Student');
  assert.equal(r.entries.length, 3);
  assert.equal(dedupeAgainst(r.entries, r.entries).length, 0);
});

test('older sample export still imports the same way', async () => {
  const r = parseLinkedInExport(await load('linkedin-export.zip'), { now: NOW });
  assert.ok(r.entries.length > 0);
  assert.equal(r.me, 'Alex Student');
});

test('a newer export updates sends you already imported instead of duplicating them', async () => {
  const { updatesFor } = await import('../src/linkedin.js');
  const files = await load('Complete_LinkedInDataExport_12-06-2026.zip');
  const first = parseLinkedInExport(files, { now: NOW });
  // Pretend Sam hadn't replied at the first import, then did by the second.
  const log = first.entries.map((e) => ({ ...e }));
  const later = first.entries.map((e) => (e.name === 'Sam Ortiz' ? { ...e, status: 'replied', repliedAt: '2026-12-01T00:00:00.000Z' } : e));
  assert.equal(dedupeAgainst(log, later).length, 0);
  const upd = updatesFor(log, later);
  assert.equal(upd.length, 1);
  assert.equal(upd[0].entry.name, 'Sam Ortiz');
  assert.equal(upd[0].patch.status, 'replied');
  // Something you moved further yourself is never pulled back.
  log.find((e) => e.name === 'Jane Doe, MBA').status = 'meeting';
  assert.equal(updatesFor(log, first.entries).length, 0);
  // Repeats inside one file only count once.
  assert.equal(dedupeAgainst([], [...first.entries, ...first.entries]).length, first.entries.length);
});

test('lists every connection request you sent, note or not, for the weekly count', async () => {
  const r = parseLinkedInExport(await load('Complete_LinkedInDataExport_12-06-2026.zip'), { now: NOW });
  assert.ok(r.invites.length >= r.stats.notes);
  assert.ok(r.invites.every((v) => v.name && v.sentAt && typeof v.note === 'boolean'));
});

test('keeps every 1:1 thread with whose turn it is, for Today', async () => {
  const r = parseLinkedInExport(await load('Complete_LinkedInDataExport_12-06-2026.zip'), { now: NOW });
  assert.ok(r.threads.length >= r.contacts.length);
  for (const t of r.threads) {
    assert.ok(t.key && t.name && t.conv && t.lastAt);
    assert.equal(typeof t.lastFromYou, 'boolean');
    assert.ok(t.theirCount + t.mineCount >= 1);
  }
  const jane = r.threads.find((t) => t.name === 'Jane Doe, MBA');
  assert.ok(jane.theirCount >= 1 && jane.mineCount >= 1);
});
