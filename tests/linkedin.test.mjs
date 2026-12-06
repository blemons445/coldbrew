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
