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
// GovInfo states no update schedule; the files change in batches at least daily, so the job runs every hour.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { parseFull, indexRow } from './billstatus-full.mjs';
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

// What a bill's card needs that the bulk data has (sponsor, cosponsors, committees, policy area, text versions, the newest CRS summary, and the floor and committee actions the status is read from), in the
// shape the Worker's fallback reads (basicsEnrichment in worker.js). People are arrays [bioguideId, firstName, lastName, party, state, district] to keep the files small.
const top = (x) => String(x).replace(/<(titles|actions|summaries|textVersions|cosponsors|committees|amendments|relatedBills|subjects|policyArea|laws|committeeReports|cboCostEstimates|notes|recordedVotes|sponsors)\b[\s\S]*?<\/\1>/g, '');
export function parseBasics(xml) {
  const x = String(xml || '');
  const b = parseBillStatus(x);
  if (!b) return null;
  // the <item>s at the top level of a block, whatever is nested inside them (a committee holds subcommittees and activities as <item>s of their own)
  const items = (block) => {
    const src = String(block || ''), out = [];
    let depth = 0, from = 0;
    for (const m of src.matchAll(/<(\/?)item>/g)) {
      if (!m[1]) { if (depth++ === 0) from = m.index + m[0].length; } else if (--depth === 0) out.push(src.slice(from, m.index));
    }
    return out;
  };
  const field = (src, tag) => { const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(src || ''); return m ? unxml(m[1].replace(/<!\[CDATA\[|\]\]>/g, '')) : ''; };
  const section = (tag, src) => { const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(src); return m ? m[1] : ''; };
  const person = (it) => [field(it, 'bioguideId'), field(it, 'firstName'), field(it, 'lastName'), field(it, 'party'), field(it, 'state'), field(it, 'district') || null];
  const noActions = x.replace(/<actions>[\s\S]*?<\/actions>/, '');
  const sp = items(section('sponsors', x))[0];
  // a committee holds its subcommittees and its activities (Referred to, Reported by, ...) as <item>s of their own: the committee is the top-level item, its activities are read off first
  const committees = items(section('committees', noActions)).map((it) => ({
    n: field(it.replace(/<(subcommittees|activities)>[\s\S]*?<\/\1>/g, ''), 'name'), c: field(it.replace(/<(subcommittees|activities)>[\s\S]*?<\/\1>/g, ''), 'chamber') || null,
    s: field(it.replace(/<(subcommittees|activities)>[\s\S]*?<\/\1>/g, ''), 'systemCode') || null, a: items(section('activities', it)).map((a) => field(a, 'name')).filter(Boolean),
  })).filter((c) => c.n);
  const sums = [...x.matchAll(/<summary>([\s\S]*?)<\/summary>/g)].map((m) => ({ u: field(m[1], 'updateDate'), t: field(m[1], 'text').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() })).filter((m) => m.t).sort((a, c) => c.u.localeCompare(a.u));
  const acts = items(section('actions', x).replace(/<committees>[\s\S]*?<\/committees>|<recordedVotes>[\s\S]*?<\/recordedVotes>|<sourceSystem>[\s\S]*?<\/sourceSystem>/g, ''))
    .map((it) => ({ d: field(it, 'actionDate'), tm: field(it, 'actionTime'), x: field(it, 'text'), ty: field(it, 'type'), c: field(it, 'actionCode') || null }));
  acts.sort((a, c) => (c.d + c.tm).localeCompare(a.d + a.tm));   // newest first, as the API lists them
  const floor = acts.filter((a) => a.ty === 'Floor').slice(0, 12);
  const committee = acts.filter((a) => a.ty === 'Committee' && /reported/i.test(a.x)).slice(0, 6);
  return {
    t: b.t, n: b.n, ti: b.ti,
    in: field(top(x), 'introducedDate') || null,
    la: { d: b.d, x: b.a },
    sp: sp ? person(sp) : null,
    co: items(section('cosponsors', x)).map(person),
    cm: committees,
    pa: field(section('policyArea', x.replace(/<subjects>[\s\S]*?<\/subjects>/, '')), 'name') || null,
    // the link a reader follows, in the forms Congress.gov gives (Formatted Text, PDF), made from the package name in the bulk data's own url (BILLS-119hr5004ih)
    tv: items(section('textVersions', x)).map((it) => {
      const pkg = (/BILLS-\d+[a-z]+\d+[a-z]+\d*/i.exec(it) || [])[0], m = pkg && /^BILLS-(\d+)([a-z]+)(\d+)/i.exec(pkg);
      const base = m ? `https://www.congress.gov/${m[1]}/bills/${m[2].toLowerCase()}${m[3]}/${pkg}` : null;
      return { d: field(it, 'date') || null, t: field(it, 'type'), f: base ? [{ t: 'Formatted Text', u: base + '.htm' }, { t: 'PDF', u: base + '.pdf' }] : [] };
    }),
    cr: field(section('committeeReports', x), 'citation') || null,
    cb: items(section('cboCostEstimates', x)).map((it) => ({ d: field(it, 'pubDate'), t: field(it, 'title'), x: field(it, 'description'), u: field(it, 'url') })).filter((e) => /^https:\/\/www\.cbo\.gov\//.test(e.u)).sort((a, c) => c.d.localeCompare(a.d)).slice(0, 1),
    su: sums[0] ? sums[0].t : null,
    ac: [...floor, ...committee],
  };
}

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : d; };
const BASE = 'https://www.govinfo.gov/bulkdata';
const UA = { 'User-Agent': 'house-floor-monitor pipeline snapshot (github.com/buckler-rougher/house-floor-monitor)' };

const BASICS_CHUNK = 50;   // bills a file of basics holds (by number), so the Worker reads about 100 KB to find one
let BASICS = null;          // type -> chunk index -> { number: basics }, filled while reading when a run asks for it
let FULL = null;            // the same shape, whole records for the bill pages (dev/billstatus-full.mjs), when a run has --bills-out
function keepFull(xml) {
  if (!FULL) return;
  const r = parseFull(xml);
  if (!r) return;
  const k = Math.floor((Number(r.number) - 1) / BASICS_CHUNK), t = String(r.type).toLowerCase();
  ((FULL[t] ||= {})[k] ||= {})[r.number] = r;
  (INDEX[r.congress] ||= []).push(indexRow(r));
}
const INDEX = {};   // congress -> one row per bill, for the bill index (/bills)
// the four types the boards and a card's fallback read; the resolutions (hres, sres, hconres, sconres) are read for the bill pages alone
const BOARD_TYPES = new Set(['hr', 'hjres', 's', 'sjres']);
function keepBasics(xml) {
  keepFull(xml);
  if (!BASICS) return;
  const b = parseBasics(xml);
  if (!b || !BOARD_TYPES.has(b.t.toLowerCase())) return;
  const k = Math.floor((Number(b.n) - 1) / BASICS_CHUNK), t = b.t.toLowerCase();
  ((BASICS[t] ||= {})[k] ||= {})[b.n] = b;
}
function keepMatching(rec, into) {
  if (!rec) return;
  const k = `${rec.t}:${rec.n}`;
  if (BOARD_TYPES.has(rec.t.toLowerCase()) && Pipeline.classify({ type: rec.t, a: rec.a })) into[k] = rec; else delete into[k];   // a bill that has moved on drops out
}
function readDir(dir, into) {
  let files = 0;
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.xml$/i.test(f.name)) { files++; const xml = fs.readFileSync(p, 'utf8'); keepMatching(parseBillStatus(xml), into); keepBasics(xml); } } };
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
      keepMatching(parseBillStatus(xml), into); keepBasics(xml);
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
  BASICS = {};
  const billsOut = arg('bills-out', '');
  if (billsOut) FULL = {};
  const bills = {}, counts = {}, files = {};
  var prevBills = {};
  let source;
  if (fromDir) { counts.files = readDir(fromDir, bills); source = 'folder'; }
  else {
    const prevFiles = (await readPrev(prevWhere, `pipeline-files-${congress}.json`)) || {};
    prevBills = (await readPrev(prevWhere, `pipeline-${congress}.json`))?.bills || {};
    const used = [];
    for (const type of [...BOARD_TYPES, ...(FULL ? ['hres', 'sres', 'hconres', 'sconres'] : [])]) {
      const z = await readZip(congress, type, bills);
      if (z !== null) { counts[type] = z; used.push('zip'); continue; }
      // the listing path only re-reads changed files, so what the last snapshot kept for this type carries over first
      for (const [k, rec] of Object.entries(prevBills)) if (rec.t.toLowerCase() === type) bills[k] = rec;
      counts[type] = await readListing(congress, type, bills, prevFiles, files);
      used.push('listing');
    }
    // resolutions never wait in the pipeline, but a discharge petition's resolution, a vote's resolution and the rest open in a bill window: their basics are kept too (from the whole zip only; none until GovInfo has the folder)
    if (!FULL) for (const type of ['hres', 'hconres', 'sres', 'sconres']) { const z = await readZip(congress, type, {}); counts[type] = z === null ? 'no zip' : z; }
    source = used.every((u) => u === 'zip') ? 'zip' : 'listing';
    if (source !== 'zip') fs.writeFileSync(path.join(out, `pipeline-files-${congress}.json`), JSON.stringify(files));
  }
  // a bill changed by the listing path may no longer match: its kept copy was replaced above only when it still does, so drop the ones the new file says have moved on
  const body = { congress, at: new Date().toISOString(), source, counts, bills };
  const file = path.join(out, `pipeline-${congress}.json`);
  fs.writeFileSync(file, JSON.stringify(body));
  // the basics files: one per type and run of 50 bill numbers, keys in number order so an unchanged chunk is byte for byte the same (the workflow uploads only the ones that differ)
  let chunks = 0;
  // (only from whole zips or folders: the listing path skips unchanged files, and a chunk half filled would replace a whole one)
  if (source !== 'listing') for (const [t, byChunk] of Object.entries(BASICS)) for (const [k, nums] of Object.entries(byChunk)) {
    const sorted = Object.fromEntries(Object.keys(nums).sort((a, c) => a - c).map((n) => { const { t: _t, n: _n, ...rest } = nums[n]; return [n, rest]; }));
    fs.writeFileSync(path.join(out, `basics-${congress}-${t}-${k}.json`), JSON.stringify(sorted)); chunks++;
  }
  counts.basicsFiles = chunks;
  // the bill pages' files: bill-<congress>-<type>-<k>.json.gz, the same fifty-number chunks, every field the bulk file holds. Gzip writes no timestamp here, so an unchanged chunk is the same bytes (the workflow uploads only the ones that differ).
  if (FULL && source !== 'listing') {
    fs.mkdirSync(billsOut, { recursive: true });
    let n = 0;
    for (const [t, byChunk] of Object.entries(FULL)) for (const [k, nums] of Object.entries(byChunk)) {
      const sorted = Object.fromEntries(Object.keys(nums).sort((a, c) => a - c).map((x) => [x, nums[x]]));
      fs.writeFileSync(path.join(billsOut, `bill-${congress}-${t}-${k}.json.gz`), zlib.gzipSync(JSON.stringify(sorted), { level: 9 })); n++;
    }
    // the index the /bills page searches: one row per bill, in number order so an unchanged index is the same bytes
    for (const [c, rows] of Object.entries(INDEX)) {
      rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
      fs.writeFileSync(path.join(billsOut, `bill-index-${c}.json.gz`), zlib.gzipSync(JSON.stringify(rows), { level: 9 })); n++;
    }
    counts.billFiles = n;
  }
  const same = JSON.stringify(Object.entries(bills).sort()) === JSON.stringify(Object.entries(prevBills).sort());
  console.log(`${same && !fromDir ? 'unchanged' : 'changed'} ${Object.keys(bills).length} bills kept (${source}); ${JSON.stringify(counts)}`);
}
if (process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href) main().catch((e) => { console.error(e.message); process.exit(1); });
