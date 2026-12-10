#!/usr/bin/env node
//
// Turn one archived House day into a replay fixture for test/vote-series-replay.test.mjs.
//   git clone --branch feed-archive https://github.com/buckler-rougher/house-floor-monitor.git /tmp/feed-archive
//   node dev/promote-day.mjs /tmp/feed-archive 2026-12-10
// writes test/replay-days/2026-12-10.json: that day's floor notices (verbatim) and the day's roll calls (the Clerk's own question, measure, result and totals).
// Commit it: from then on every change to the panel is replayed against that real day.
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [dir, day] = process.argv.slice(2);
if (!dir || !/^\d{4}-\d{2}-\d{2}$/.test(day || '')) { console.error('usage: node dev/promote-day.mjs <feed-archive checkout> YYYY-MM-DD'); process.exit(2); }
const nf = join(dir, 'notices', `${day}.json`);
if (!existsSync(nf)) { console.error(`no notices archived for ${day}`); process.exit(1); }
const notices = JSON.parse(readFileSync(nf, 'utf8')).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));   // newest first, as the panel gets them
const rd = join(dir, 'rolls', day.slice(0, 4));
const mmddyyyy = `${day.slice(5, 7)}/${day.slice(8, 10)}/${day.slice(0, 4)}`;
const rolls = (existsSync(rd) ? readdirSync(rd) : []).map((f) => JSON.parse(readFileSync(join(rd, f), 'utf8'))).filter((r) => r.date === mmddyyyy)
  .sort((a, b) => Number(a.roll) - Number(b.roll)).map(({ archivedAt, ...r }) => r);
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'replay-days', `${day}.json`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ _comment: `Real inputs of ${day}, archived by .github/workflows/archive-feeds.yml and promoted by dev/promote-day.mjs. Notices verbatim, newest first; rolls as the Clerk published them.`, day, notices, rolls }, null, 1) + '\n');
console.log(`${out}: ${notices.length} notices, ${rolls.length} rolls`);
