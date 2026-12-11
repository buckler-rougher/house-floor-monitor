#!/usr/bin/env node
// dev/archive-feeds.mjs: what it keeps, and that it never loses what it has. The feeds are mocks (the Clerk roll is test/clerk-roll-314.xml). No network.
import assert from 'node:assert';
import { readFileSync, mkdtempSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeNotices, etDay, run } from '../dev/archive-feeds.mjs';

const here = dirname(fileURLToPath(import.meta.url));
let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

await ok('the day is the Eastern day, not the UTC one (a 9 PM vote on the 10th is already the 11th in UTC)', () => {
  assert.strictEqual(etDay('2026-12-11T02:00:00Z'), '2026-12-10');
  assert.strictEqual(etDay('2026-12-10T17:29:00Z'), '2026-12-10');
});
await ok('notices merge by id, oldest first, and nothing archived is changed or dropped', () => {
  const a = { id: 'a', title: 'A', body: 'old', publishedAt: '2026-12-10T16:00:00Z' };
  const b = { id: 'b', title: 'B', body: 'b', publishedAt: '2026-12-10T17:00:00Z' };
  const m = mergeNotices([b], [{ ...b, body: 'EDITED' }, a]);
  assert.deepStrictEqual(m.notices.map((x) => x.id), ['a', 'b']);
  assert.strictEqual(m.notices[1].body, 'b');
  assert.strictEqual(m.added, 1);
});
await ok('a run writes the day\'s notices and the new rolls, skips rolls already kept and rolls the Clerk has not posted, and a second run adds nothing', async () => {
  const xml = readFileSync(join(here, 'clerk-roll-314.xml'), 'utf8');
  const list = readFileSync(join(here, 'clerk-votes-list.html'), 'utf8');
  const doc = (id, t, body) => ({ document: { name: `x/ActivityFeeds/${id}`, fields: { id: { stringValue: id }, title: { stringValue: t }, body: { stringValue: body }, publishedAt: { timestampValue: '2026-09-16T17:00:00Z' }, type: { stringValue: 'floor' } } } });
  const fetchImpl = async (u, o) => {
    u = String(u);
    if (u.includes('firestore')) return new Response(JSON.stringify([doc('n1', 'Floor Update – 1 Vote', '<p>x</p>'), {}]), { status: 200 });
    if (u.includes('/Votes/MemberVotes')) return new Response(list, { status: 200 });
    if (/roll314\.xml/.test(u)) return new Response(xml, { status: 200 });
    return new Response('<html>Page not found</html>', { status: 200 });   // every other roll: not posted
  };
  const dir = mkdtempSync(join(tmpdir(), 'archive-'));
  const r1 = await run(dir, fetchImpl, new Date('2026-09-16T20:00:00Z'));
  assert.deepStrictEqual(r1, { notices: 1, rolls: 1 });
  assert(existsSync(join(dir, 'notices', '2026-09-16.json')));
  const roll = JSON.parse(readFileSync(join(dir, 'rolls', '2026', 'roll314.json'), 'utf8'));
  assert.strictEqual(roll.legis, 'S 2403');
  assert.strictEqual(roll.totals.yeas, 401);
  assert(!('metadata' in roll), 'the metadata block is left out');
  const r2 = await run(dir, fetchImpl, new Date('2026-09-16T20:05:00Z'));
  assert.deepStrictEqual(r2, { notices: 0, rolls: 0 });
});
console.log(`${n} passed`);
