#!/usr/bin/env node
// The nightly refresh of the Congressional Record index (.github/workflows/crec.yml).
//
//   node dev/refresh-crec.mjs [--days 45] [--from DIR_OR_URL] [--out DIR]
//
// Takes the last published index, reads the Record's own file (GPO's mods.xml) for each of the last N days that the index does not yet have (and the last two again, since the Record can be
// corrected after it is first posted), adds them (lib/crec-index.js), drops days older than the window, and writes crec-recent.json to --out. Says "changed" or "unchanged". A day with no
// Record (the House did not meet, or GPO has not posted it) answers 404 and is skipped; it is tried again the next night while it is within two days.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const CI = require('../lib/crec-index.js');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : d; };
const DAYS = Number(arg('days', 45));
const FROM = arg('from', 'https://github.com/buckler-rougher/house-floor-monitor/releases/download/crec-data');
const OUT = arg('out', 'crec-out');
const NAME = 'crec-recent.json';

async function readJson(where, name) {
  try {
    if (/^https?:/.test(where)) { const r = await fetch(`${where}/${name}`, { redirect: 'follow' }); return r.ok ? await r.json() : null; }
    const f = path.join(where, name); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  } catch (e) { return null; }
}

const iso = (d) => d.toISOString().slice(0, 10);
const today = new Date();
const wanted = [];
for (let i = 0; i < DAYS; i++) wanted.push(iso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i))));

let index = (await readJson(FROM, NAME)) || { days: {}, members: {} };
const before = JSON.stringify(index);
const tried = [];
for (const date of wanted.slice().reverse()) {   // oldest first, so a re-added day lands in order
  const recent = wanted.indexOf(date) < 3;
  if (index.days[date] && !recent) continue;
  const url = `https://www.govinfo.gov/metadata/pkg/CREC-${date}/mods.xml`;
  let r = null;
  for (let attempt = 0; attempt < 3 && !r; attempt++) {
    try {
      // a day with no Record (the House did not meet) is a 302 to an error page or a 404: no retry. A request that does not answer in 60 s is given up on, and tried again.
      const x = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(60000), headers: { 'User-Agent': 'house-floor-monitor crec index (github.com/buckler-rougher/house-floor-monitor)' } });
      if (x.status === 404 || (x.status >= 300 && x.status < 400)) { r = { none: true }; break; }
      if (x.ok && /xml/.test(x.headers.get('content-type') || '')) r = { text: await x.text() };   // (the body is inside the same 60 s)
      else await new Promise((res) => setTimeout(res, 2000 * (attempt + 1)));
    } catch (e) { await new Promise((res) => setTimeout(res, 2000 * (attempt + 1))); }
  }
  if (!r || r.none) { tried.push(`${date} none`); continue; }
  const day = CI.parseDay(r.text);
  if (!day.date || day.date !== date || !day.floor.length) { tried.push(`${date} empty`); continue; }
  CI.addDay(index, day);
  tried.push(`${date} ${day.floor.length} granules`);
  await new Promise((res) => setTimeout(res, 800));   // GPO is asked slowly
}
// the window: days older than it go, and so do their entries
const keep = new Set(wanted);
for (const d of Object.keys(index.days)) if (!keep.has(d)) delete index.days[d];
for (const id of Object.keys(index.members)) { index.members[id] = index.members[id].filter((x) => keep.has(x[0])); if (!index.members[id].length) delete index.members[id]; }
console.error(tried.join('\n'));

if (JSON.stringify(index) === before) { console.log('unchanged'); process.exit(0); }
index.at = new Date().toISOString();
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, NAME), JSON.stringify(index));
console.log(`changed: ${Object.keys(index.days).length} days, ${Object.keys(index.members).length} Members, ${(JSON.stringify(index).length / 1024).toFixed(0)} KB`);
