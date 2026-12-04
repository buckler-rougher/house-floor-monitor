#!/usr/bin/env node
// THE SENATE'S STANDING RULES: reads the Senate Committee on Rules and Administration's own page of the Rules into dev/senate-rules.json, which dev/senate-rules-page.mjs turns into senate-rules.html.
//
//   node dev/senate-rules-parse.mjs              (fetches https://www.rules.senate.gov/rules-of-the-senate)
//   node dev/senate-rules-parse.mjs <file.html>  (reads a saved copy of that page)
//
// The committee's page carries each rule as one entry of a "faqs" list in the page's own data: the rule's title (capitalized, as the committee prints it), the rule's text as HTML (numbered
// paragraphs, lettered subparagraphs, the footnotes after a rule), and when the committee last edited it. Nothing is retyped: the answer is stored exactly as published, and the page generator is
// what cleans its markup. The committee's page is the live text; govinfo's printed Senate Document 117-9 is what it cites for page numbers.
//
// Shape: { source: { title, url, print, updated }, rules: [{ n, roman, title, modified, html }] }
import fs from 'node:fs';
import path from 'node:path';
const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const URL_ = 'https://www.rules.senate.gov/rules-of-the-senate';
const ROMAN = (n) => { let s = ''; for (const [v, r] of [[40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) while (n >= v) { s += r; n -= v; } return s; };

const file = process.argv[2];
let html;
if (file) html = fs.readFileSync(file, 'utf8');
else {
  const res = await fetch(URL_, { headers: { 'user-agent': 'Mozilla/5.0 (senate-rules-parse)' } });
  if (!res.ok || !/text\/html/.test(res.headers.get('content-type') || '')) throw new Error(`${URL_}: ${res.status} ${res.headers.get('content-type')}`);
  html = await res.text();
}

// the list: from `"faqs":[` to its matching bracket (a scan that knows about strings)
const at = html.indexOf('"faqs":[');
if (at < 0) throw new Error('the page no longer carries its "faqs" list');
let i = at + '"faqs":'.length; const start = i; let depth = 0; let inStr = false; let esc = false;
for (; i < html.length; i++) {
  const c = html[i];
  if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
  if (c === '"') inStr = true; else if (c === '[' || c === '{') depth++; else if (c === ']' || c === '}') { depth--; if (depth === 0) { i++; break; } }
}
const faqs = JSON.parse(html.slice(start, i));
if (faqs.length !== 44) throw new Error(`expected 44 rules (I to XLIV), the page has ${faqs.length}`);
faqs.sort((a, b) => a.sort_order - b.sort_order);

const rules = faqs.map((f, k) => {
  const title = String(f.question || '').replace(/\s+/g, ' ').trim();
  if (!title || !f.answer) throw new Error('rule ' + ROMAN(k + 1) + ' is empty');
  // the committee's own link names the rule ("RULE XXII"); where it does, it has to agree with the order
  const named = /^rule ([IVXL]+)$/i.exec((f.link && f.link.url_name) || '');
  if (named && named[1].toUpperCase() !== ROMAN(k + 1)) throw new Error(`entry ${k + 1} is named ${named[1]}, not ${ROMAN(k + 1)}`);
  return { n: k + 1, roman: ROMAN(k + 1), title, modified: String(f.modified || '').slice(0, 10), html: f.answer };
});
const updated = rules.map((r) => r.modified).filter(Boolean).sort().pop() || null;
const out = {
  source: { title: 'Standing Rules of the Senate (Senate Committee on Rules and Administration)', url: URL_, print: 'https://www.govinfo.gov/content/pkg/CDOC-117sdoc9/pdf/CDOC-117sdoc9.pdf', updated },
  rules,
};
fs.writeFileSync(path.join(root, 'dev/senate-rules.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`${rules.length} rules, updated ${updated} -> dev/senate-rules.json`);
