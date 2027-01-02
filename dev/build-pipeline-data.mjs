#!/usr/bin/env node
// The snapshot behind "Waiting for the floor" (.github/workflows/pipeline-data.yml).
//
//   node dev/build-pipeline-data.mjs [--congress N] [--out DIR] [--from-dir DIR] [--prev URL_OR_FILE]
//
// Reads GovInfo's BILLSTATUS bulk data (https://www.govinfo.gov/bulkdata/BILLSTATUS/<congress>/<type>) for hr, hjres, s and sjres, keeps the bills whose LATEST action puts them on a board
// (lib/pipeline.js classify: on a calendar, or in the other chamber), and writes pipeline-<congress>.json:
//   { congress, at, source, counts, bills: { "HR:123": { t, n, ti, d, a, u } } }      t type, n number, ti title, d latest action date, a latest action text, u update stamp
// The Worker serves the boards from that file (readPipelineBulk in worker.js) instead of paging through Congress.gov: these lists are days old by nature, and the bulk data costs no API requests.
//
// HOW THE FILES ARE READ: the per-type zip (BILLSTATUS-<congress>-<type>.zip) when GovInfo offers it, else the directory listing and one file per bill, only the ones whose modified time moved since the last
// run (the times are kept in pipeline-files-<congress>.json beside the snapshot). --from-dir reads a folder of BILLSTATUS xml files instead (the test, and a way to try it by hand).
// GovInfo states no update schedule; the files change in batches at least daily, so the job runs every six hours.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Pipeline = require('../lib/pipeline.js');
const Clock = require('../lib/congress-clock.js');

const unxml = (t) => String(t || '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// One BILLSTATUS file -> { t, n, ti, d, a, u }, or null when it is not a bill record.
export function parseBillStatus(xml) {
  const x = String(xml || '');
  if (!/<bill>/.test(x)) return null;
  // the bill's own fields: the nested lists (titles, actions, summaries, ...) also carry <title>, <text> and <updateDate>, so they are cut out first
  const top = x.replace(/<(titles|actions|summaries|textVersions|cosponsors|committees|amendments|relatedBills|subjects|policyArea|laws|committeeReports|cboCostEstimates|notes|recordedVotes|sponsors)\b[\s\S]*?<\/\1>/g, '');
  const get = (tag, src = top) => { const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(src); return m ? unxml(m[1]) : ''; };
  const type = get('type').toUpperCase(), n = get('number');
  const la = /<latestAction>([\s\S]*?)<\/latestAction>/.exec(x);
  const a = la ? get('text', la[1]) : '';
  if (!type || !/^\d+$/.test(n) || !a) return null;
  const stamps = [...x.matchAll(/<updateDate(?:IncludingText)?>([^<]+)</g)].map((m) => m[1].trim()).sort();
  return { t: type, n, ti: get('title'), d: la ? get('actionDate', la[1]) || null : null, a, u: stamps[stamps.length - 1] || null };
}

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : d; };
const BASE = 'https://www.govinfo.gov/bulkdata';
const UA = { 'User-Agent': 'house-floor-monitor pipeline snapshot (github.com/buckler-rougher/house-floor-monitor)' };

function keepMatching(rec, into) {
  if (!rec) return;
  const k = `${rec.t}:${rec.n}`;
  if (Pipeline.classify({ type: rec.t, a: rec.a })) into[k] = rec; else delete into[k];   // a bill that has moved on drops out
}
function readDir(dir, into) {
  let files = 0;
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.xml$/i.test(f.name)) { files++; keepMatching(parseBillStatus(fs.readFileSync(p, 'utf8')), into); } } };
  walk(dir);
  return files;
}
async function get(url, asBuffer) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(120_000) });
      if (r.status === 404) return null;
      if (r.ok) return asBuffer ? Buffer.from(await r.arrayBuffer()) : await r.text();
    } catch { /* tried again */ }
    await new Promise((res) => setTimeout(res, 2000 * (i + 1)));
  }
  throw new Error(`could not read ${url}`);
}

// the zip for one type, when GovInfo has one
async function readZip(congress, type, into) {
  const buf = await get(`${BASE}/BILLSTATUS/${congress}/${type}/BILLSTATUS-${congress}-${type}.zip`, true);
  if (!buf) return null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `billstatus-${type}-`));
  fs.writeFileSync(path.join(tmp, 'b.zip'), buf);
  const dir = path.join(tmp, 'x'); fs.mkdirSync(dir);
  execFileSync('unzip', ['-q', '-o', path.join(tmp, 'b.zip'), '-d', dir], { stdio: 'inherit' });
  const files = readDir(dir, into);
  fs.rmSync(tmp, { recursive: true, force: true });
  return files;
}

// the listing and one file per bill, only those modified since the last run
async function readListing(congress, type, into, prevFiles, files) {
  const text = await get(`${BASE}/json/BILLSTATUS/${congress}/${type}`);
  if (!text) { console.warn(`no zip and no listing for ${type} (a new Congress has none until GovInfo makes the folder)`); return 0; }
  const list = (JSON.parse(text).files || []).filter((f) => /\.xml$/i.test(f.justFileName || f.link || ''));
  if (!list.length) throw new Error(`the listing for ${type} held no files (has its shape changed?)`);
  let read = 0, next = 0;
  const work = async () => {
    for (;;) {
      const f = list[next++]; if (!f) return;
      const name = f.justFileName || String(f.link).split('/').pop();
      const mod = f.formattedLastModifiedTime || f.lastModified || f.modified || '';
      files[`${type}/${name}`] = mod;
      if (prevFiles[`${type}/${name}`] && prevFiles[`${type}/${name}`] === mod) continue;   // unchanged since the last run: the snapshot already has (or rightly lacks) it
      const xml = await get(f.link || `${BASE}/BILLSTATUS/${congress}/${type}/${name}`);
      read++;
      keepMatching(parseBillStatus(xml), into);
    }
  };
  await Promise.all(Array.from({ length: 10 }, work));
  return read;
}

async function readPrev(where, name) {
  try {
    if (!where) return null;
    if (/^https?:/.test(where)) { const r = await fetch(`${where}/${name}`, { redirect: 'follow' }); return r.ok ? await r.json() : null; }
    const f = path.join(where, name); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  } catch { return null; }
}

async function main() {
  const congress = Number(arg('congress', Clock.congressAt(Date.now())));
  const out = arg('out', 'pipeline-out');
  const fromDir = arg('from-dir', '');
  const prevWhere = arg('prev', 'https://github.com/buckler-rougher/house-floor-monitor/releases/download/pipeline-data');
  fs.mkdirSync(out, { recursive: true });
  const bills = {}, counts = {}, files = {};
  var prevBills = {};
  let source;
  if (fromDir) { counts.files = readDir(fromDir, bills); source = 'folder'; }
  else {
    const prevFiles = (await readPrev(prevWhere, `pipeline-files-${congress}.json`)) || {};
    prevBills = (await readPrev(prevWhere, `pipeline-${congress}.json`))?.bills || {};
    const used = [];
    for (const type of ['hr', 'hjres', 's', 'sjres']) {
      const z = await readZip(congress, type, bills);
      if (z !== null) { counts[type] = z; used.push('zip'); continue; }
      // the listing path only re-reads changed files, so what the last snapshot kept for this type carries over first
      for (const [k, rec] of Object.entries(prevBills)) if (rec.t.toLowerCase() === type) bills[k] = rec;
      counts[type] = await readListing(congress, type, bills, prevFiles, files);
      used.push('listing');
    }
    source = used.every((u) => u === 'zip') ? 'zip' : 'listing';
    if (source !== 'zip') fs.writeFileSync(path.join(out, `pipeline-files-${congress}.json`), JSON.stringify(files));
  }
  // a bill changed by the listing path may no longer match: its kept copy was replaced above only when it still does, so drop the ones the new file says have moved on
  const body = { congress, at: new Date().toISOString(), source, counts, bills };
  const file = path.join(out, `pipeline-${congress}.json`);
  fs.writeFileSync(file, JSON.stringify(body));
  const same = JSON.stringify(Object.entries(bills).sort()) === JSON.stringify(Object.entries(prevBills).sort());
  console.log(`${same && !fromDir ? 'unchanged' : 'changed'} ${Object.keys(bills).length} bills kept (${source}); ${JSON.stringify(counts)}`);
}
if (process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href) main().catch((e) => { console.error(e.message); process.exit(1); });
