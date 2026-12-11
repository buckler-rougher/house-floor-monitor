#!/usr/bin/env node
//
// Archive the real inputs of the Vote Series panel as they happen: the Democratic Whip's floor notices (DomeWatch's public Firestore feed) and each House roll call as the Clerk
// published it. Run by .github/workflows/archive-feeds.yml every few minutes on a House day; it writes into a checkout of the `feed-archive` branch, never into main.
//
// WHY (10 December 2026): every Vote Series bug that day came from the panel meeting a real notice or roll the tests had never seen, and the sandbox that fixes bugs cannot reach
// these feeds, so each fix was written against a screenshot. With a day's real notices and rolls on disk, `node dev/promote-day.mjs YYYY-MM-DD` turns that day into a replay
// fixture (test/replay-days/), and test/vote-series-replay.test.mjs runs it through the panel.
//
//   node dev/archive-feeds.mjs <archive-dir>      writes <archive-dir>/notices/YYYY-MM-DD.json and <archive-dir>/rolls/YYYY/rollNNN.json (only what is new)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ClerkVotes = require('../lib/clerk-votes.js');
const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/pacific-castle-135023/databases/(default)/documents:runQuery';
const UA = { 'User-Agent': 'house-floor-monitor feed archive (github.com/buckler-rougher/house-floor-monitor)' };

// the calendar day (US Eastern) a time falls on: the House's day, not UTC's
export const etDay = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

// Merge freshly fetched notices into a day's file: by id, oldest first, nothing already archived is ever changed or dropped. Returns { notices, added }.
export function mergeNotices(existing, fetched) {
  const have = new Map((existing || []).map((n) => [n.id, n]));
  let added = 0;
  for (const n of fetched) if (n.id && n.publishedAt && !have.has(n.id)) { have.set(n.id, n); added++; }
  return { notices: [...have.values()].sort((a, b) => String(a.publishedAt).localeCompare(String(b.publishedAt))), added };
}

export function parseFirestoreNotices(rows) {
  return rows.filter((r) => r.document).map((r) => {
    const f = r.document.fields || {};
    return { id: f.id?.stringValue || r.document.name.split('/').pop(), title: f.title?.stringValue || '', body: f.body?.stringValue || '',
      publishedAt: f.publishedAt?.timestampValue || null, noticeType: f.type?.stringValue || 'floor' };
  });
}

async function archiveNotices(dir, fetchImpl) {
  const query = { structuredQuery: { from: [{ collectionId: 'ActivityFeeds' }], limit: 40,
    where: { fieldFilter: { field: { fieldPath: 'Office.id' }, op: 'EQUAL', value: { stringValue: 'C001101' } } },
    orderBy: [{ field: { fieldPath: 'publishedAt' }, direction: 'DESCENDING' }] } };
  const resp = await fetchImpl(FIRESTORE, { method: 'POST', headers: { 'Content-Type': 'application/json', ...UA }, body: JSON.stringify(query) });
  if (!resp.ok) throw new Error(`Firestore returned ${resp.status}`);
  const byDay = {};
  for (const n of parseFirestoreNotices(await resp.json())) if (n.publishedAt) (byDay[etDay(n.publishedAt)] ||= []).push(n);
  let added = 0;
  for (const [day, list] of Object.entries(byDay)) {
    const file = join(dir, 'notices', `${day}.json`);
    const existing = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
    const m = mergeNotices(existing, list);
    if (m.added) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(m.notices, null, 1) + '\n'); added += m.added; }
  }
  return added;
}

// A roll as the panel needs it: the Clerk's question, measure, result and totals, with the 90 KB of member-by-member votes left out.
async function archiveRolls(dir, fetchImpl, year) {
  const list = await fetchImpl(ClerkVotes.listUrl(year), { headers: UA });
  if (!list.ok) throw new Error(`Clerk list returned ${list.status}`);
  let added = 0;
  for (const { rollNumber } of ClerkVotes.parseRolls(await list.text(), year).slice(0, 60)) {
    const file = join(dir, 'rolls', String(year), `roll${String(rollNumber).padStart(3, '0')}.json`);
    if (existsSync(file)) continue;
    const r = await fetchImpl(`https://clerk.house.gov/evs/${year}/roll${String(rollNumber).padStart(3, '0')}.xml`, { headers: UA });
    if (!r.ok) continue;
    const roll = ClerkVotes.parseRoll(await r.text());
    if (!roll || !roll.result) continue;                    // not posted yet, or not a roll call: try again next run
    const { metadata, ...keep } = roll;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ ...keep, archivedAt: new Date().toISOString() }, null, 1) + '\n');
    added++;
  }
  return added;
}

export async function run(dir, fetchImpl = fetch, now = new Date()) {
  const notices = await archiveNotices(dir, fetchImpl);
  const rolls = await archiveRolls(dir, fetchImpl, Number(etDay(now.toISOString()).slice(0, 4)));
  return { notices, rolls };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: node dev/archive-feeds.mjs <archive-dir>'); process.exit(2); }
  const r = await run(dir);
  console.log(`archived ${r.notices} new notice(s), ${r.rolls} new roll call(s)`);
}
