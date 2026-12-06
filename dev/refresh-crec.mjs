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
const parsed = {};   // days read this run, kept for the text pass below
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
  parsed[date] = day;
  CI.addDay(index, day);
  tried.push(`${date} ${day.floor.length} granules`);
  await new Promise((res) => setTimeout(res, 800));   // GPO is asked slowly
}
// the window: days older than it go, and so do their entries
const keep = new Set(wanted);
for (const d of Object.keys(index.days)) if (!keep.has(d)) delete index.days[d];
for (const id of Object.keys(index.members)) { index.members[id] = index.members[id].filter((x) => keep.has(x[0])); if (!index.members[id].length) delete index.members[id]; }
console.error(tried.join('\n'));

// THE TEXT. GPO takes 15 to 30 seconds to answer for one granule, too long to make a reader wait, so the text of what the page offers to read (floor granules with Members or a bill, and
// printed statements about a bill) is fetched here, a file per day (crec-text-DATE.json: { granuleId: text }), for the last TEXT_DAYS (7) days that have none yet. The Worker passes it through (/api/crec-text).
const TEXT_DAYS = Number(arg('text-days', 7)), TEXT_CAP = 60000, UA = { 'User-Agent': 'house-floor-monitor crec text (github.com/buckler-rougher/house-floor-monitor)' };
const haveText = async (date) => {
  if (fs.existsSync(path.join(OUT, `crec-text-${date}.json`))) return true;
  try { const r = await fetch(`${FROM}/crec-text-${date}.json`, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(30000) }); return r.ok; } catch (e) { return false; }
};
async function readGranule(date, id) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const x = await fetch(CI.granuleUrl(date, id), { redirect: 'manual', signal: AbortSignal.timeout(60000), headers: UA });
      if (x.status === 404 || (x.status >= 300 && x.status < 400)) return null;
      if (x.ok && /html/.test(x.headers.get('content-type') || '')) {
        let t = CI.granuleText(await x.text());
        if (t == null) return null;
        if (t.length > TEXT_CAP) t = t.slice(0, t.lastIndexOf('\n', TEXT_CAP) > 0 ? t.lastIndexOf('\n', TEXT_CAP) : TEXT_CAP) + '\n\n[The rest is in the Record: use the link above.]';
        return t;
      }
    } catch (e) { /* tried again */ }
    await new Promise((res) => setTimeout(res, 2000 * (attempt + 1)));
  }
  return null;
}
let wroteText = 0;
for (const date of wanted.slice(0, TEXT_DAYS)) {   // newest first: if the run is cut short, the days people read are the ones done
  if (!index.days[date] || await haveText(date)) continue;
  let day = parsed[date];
  if (!day) {   // the index has the day but its text was never read: ask for the day's file again
    try { const x = await fetch(`https://www.govinfo.gov/metadata/pkg/CREC-${date}/mods.xml`, { redirect: 'manual', signal: AbortSignal.timeout(60000), headers: UA }); if (x.ok) day = CI.parseDay(await x.text()); } catch (e) { /* next night */ }
  }
  if (!day || day.date !== date) continue;
  const want = [...day.floor.filter((g) => g.who.length || g.subject.length), ...(day.ext || []).filter((g) => g.subject.length)].map((g) => g.id);
  const out = {};
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {   // eight at a time: GPO answers each slowly, not refuses many
    while (next < want.length) { const id = want[next++]; const t = await readGranule(date, id); if (t) out[id] = t; }
  }));
  if (!Object.keys(out).length) { console.error(`${date} text: none read`); continue; }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `crec-text-${date}.json`), JSON.stringify(out));
  wroteText++;
  console.error(`${date} text: ${Object.keys(out).length} of ${want.length} granules, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB`);
}


if (JSON.stringify(index) === before) { console.log(wroteText ? `changed: ${wroteText} days of text` : 'unchanged'); process.exit(0); }
index.at = new Date().toISOString();
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, NAME), JSON.stringify(index));
console.log(`changed: ${Object.keys(index.days).length} days, ${Object.keys(index.members).length} Members, ${(JSON.stringify(index).length / 1024).toFixed(0)} KB`);
