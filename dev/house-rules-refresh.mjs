#!/usr/bin/env node
// Rebuild the Rules of the House pages from the House's own PDF, on GitHub (.github/workflows/house-rules-refresh.yml runs this daily).
//
//   node dev/house-rules-refresh.mjs
//
// 1. Finds the pamphlet: the newest "houserules<congress>...pdf" that rules.house.gov links to (a new Congress's pamphlet has a new address); if the page shows none, the address the pages were last built from.
// 2. Downloads it and turns each page into text with poppler's pdftotext (the Mac-only dev/pdf-text.swift does the same by hand), in the "=====PAGE n=====" form dev/house-rule-clauses.mjs reads.
// 3. Runs dev/house-rule-clauses.mjs (lib/house-rule-clauses.js and rules/*.json) and dev/house-rules-page.mjs (house-rules.html), then dev/csp-hashes.mjs and dev/stamp-versions.mjs.
// Nothing is judged here: if what it built is the same as what is committed, git sees no change and the workflow stops. A pamphlet that no longer parses (far fewer clauses than before, no cover date)
// fails the run instead of replacing good pages with bad ones.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...opts });
const UA = 'Mozilla/5.0 (compatible; HouseMonitor/1.0; +https://house-floor.evanhollander.org)';

function committed() {
  const sandbox = {}; new Function('globalThis', fs.readFileSync(path.join(root, 'lib/house-rule-clauses.js'), 'utf8'))(sandbox);
  const d = sandbox.HouseRuleClauses;
  return { url: d.source.url, congress: d.source.congress || 119, clauses: Object.values(d.rules).reduce((a, r) => a + Object.keys(r).length, 0) };
}
async function discover(fallback) {
  try {
    const html = await (await fetch('https://rules.house.gov/', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) })).text();
    const found = [...html.matchAll(/(?:https:\/\/rules\.house\.gov)?(\/[^"'\s<>]*\/documents\/houserules(\d{3})[a-z]*\.pdf)/gi)]
      .map((m) => ({ url: 'https://rules.house.gov' + m[1], congress: Number(m[2]), updated: /updated/i.test(m[1]) }));
    found.sort((a, b) => b.congress - a.congress || Number(b.updated) - Number(a.updated));
    if (found.length) return found[0];
  } catch (e) { console.warn('rules.house.gov page: ' + e.message); }
  return { url: fallback.url, congress: fallback.congress };
}

const before = committed();
const src = await discover(before);
console.log(`pamphlet: ${src.url} (${src.congress}th Congress)`);
let buf;
if (process.env.HOUSE_RULES_PDF) buf = fs.readFileSync(process.env.HOUSE_RULES_PDF);   // a copy already on disk (for trying the reader without the network)
else {
  const res = await fetch(src.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`the pamphlet answered ${res.status}`);
  buf = Buffer.from(await res.arrayBuffer());
}
if (buf.length < 100_000 || buf.subarray(0, 4).toString() !== '%PDF') throw new Error('that is not the pamphlet (not a PDF, or far too small)');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'house-rules-'));
const pdf = path.join(dir, 'rules.pdf'); fs.writeFileSync(pdf, buf);
const pages = Number(/^Pages:\s+(\d+)/m.exec(run('pdfinfo', [pdf]))[1]);
let text = '';
// -raw keeps the PDF's own lines and its line-end hyphens, which is what the reader expects (the default mode re-flows lines and drops the hyphens of "Sergeant-at-Arms" broken after "at-")
for (let i = 1; i <= pages; i++) {
  text += `=====PAGE ${i}=====\n` + run('pdftotext', ['-raw', '-f', String(i), '-l', String(i), pdf, '-'])
    .replace(/\f/g, '')
    .replace(/(^|\s)Æ(?=\s|$)/gm, '$1')                    // the end-of-text mark the House's typesetting leaves after a clause
    .replace(/([’‘]) (?=[’‘])/g, '$1') + '\n';             // a nested quotation's marks, which pdftotext sets a space apart
}
const txt = path.join(dir, 'rules.txt'); fs.writeFileSync(txt, text);
if (process.env.HOUSE_RULES_KEEP) { fs.mkdirSync(process.env.HOUSE_RULES_KEEP, { recursive: true }); fs.copyFileSync(txt, path.join(process.env.HOUSE_RULES_KEEP, 'rules.txt')); fs.copyFileSync(pdf, path.join(process.env.HOUSE_RULES_KEEP, 'rules.pdf')); }   // for working out why a pamphlet did not parse
console.log(`${pages} pages read`);

console.log(run('node', ['dev/house-rule-clauses.mjs', txt, 'lib/house-rule-clauses.js', '--url', src.url, '--congress', String(src.congress)]).trim());
const after = committed();
if (before.congress === after.congress && after.clauses < before.clauses * 0.9) throw new Error(`only ${after.clauses} clauses were read, against ${before.clauses} before: the PDF's text no longer parses the same way. Nothing was changed.`);
if (!/"updated":"\d{4}-\d{2}-\d{2}"/.test(fs.readFileSync(path.join(root, 'lib/house-rule-clauses.js'), 'utf8'))) console.warn('no cover date could be read from the pamphlet');
console.log(run('node', ['dev/house-rules-page.mjs']).trim());
for (const s of ['dev/csp-hashes.mjs', 'dev/stamp-versions.mjs']) if (fs.existsSync(path.join(root, s))) run('node', [s]);
console.log(`built: ${after.clauses} clauses`);
