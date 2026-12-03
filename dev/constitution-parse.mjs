#!/usr/bin/env node
// THE CONSTITUTION'S TEXT: reads the National Archives' three transcriptions (the Constitution as inscribed, the Bill of Rights, and Amendments 11 to 27) into dev/constitution.json, which
// dev/constitution-page.mjs turns into constitution.html. Nothing is retyped: every paragraph is the Archives' own text, split only at the headings the pages carry.
//
//   node dev/constitution-parse.mjs            (fetches the three pages)
//   node dev/constitution-parse.mjs <folder>   (reads constitution-transcript.html, bill-of-rights-transcript.html, amendments-11-27.html from a folder)
//
// Shape: { source, units: [{ id, kind: 'preamble'|'article'|'amendment'|'signers', num, meta, notes, footnotes, sections: [{ n, paras }] }] }
import fs from 'node:fs';
import path from 'node:path';
const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const BASE = 'https://www.archives.gov/founding-docs/';
const NAMES = ['constitution-transcript', 'bill-of-rights-transcript', 'amendments-11-27'];

const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&rsquo;/g, '’').replace(/&lsquo;/g, '‘').replace(/&rdquo;/g, '”').replace(/&ldquo;/g, '“').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
function lines(html) {
  const t = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<\/(p|h\d|div|li|tr|section)>/g, '\n').replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '');
  return decode(t).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
async function load(name, dir) {
  if (dir) return fs.readFileSync(path.join(dir, name + '.html'), 'utf8');
  const res = await fetch(BASE + name, { headers: { 'user-agent': 'Mozilla/5.0 (constitution-parse)' } });
  if (!res.ok || !/text\/html/.test(res.headers.get('content-type') || '')) throw new Error(`${name}: ${res.status} ${res.headers.get('content-type')}`);
  return res.text();
}
const ROMAN = (n) => { const m = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]; let s = ''; for (const [v, r] of m) while (n >= v) { s += r; n -= v; } return s; };

const dir = process.argv[2];
const [mainL, bofrL, lateL] = (await Promise.all(NAMES.map((n) => load(n, dir)))).map(lines);
const units = [];

// ---- the Constitution as inscribed: preamble, seven articles, the signers ----
{
  const L = mainL;
  let i = L.findIndex((l) => /^We the People of the United States/.test(l));
  if (i < 0) throw new Error('no preamble');
  units.push({ id: 'preamble', kind: 'preamble', num: 'Preamble', sections: [{ n: null, paras: [L[i]] }] });
  let cur = null; let sec = null;
  for (i += 1; i < L.length; i++) {
    const l = L[i];
    let m;
    if ((m = /^Article\. ([IVX]+)\.$/.exec(l))) { cur = { id: 'article-' + m[1].toLowerCase(), kind: 'article', num: 'Article ' + m[1], sections: [] }; units.push(cur); sec = null; continue; }
    if ((m = /^Section\. (\d+)\.$/.exec(l))) { sec = { n: Number(m[1]), paras: [] }; cur.sections.push(sec); continue; }
    if (/^Attest\b/.test(l)) break;
    if (!sec) { sec = { n: null, paras: [] }; cur.sections.push(sec); }
    sec.paras.push(l);
  }
  // the attestation and the signers, down to the page's own note about the other delegates
  const end = L.findIndex((l, k) => k > i && /^For biographies/.test(l));
  const tail = L.slice(i, end < 0 ? L.length : end);
  const states = ['Delaware', 'Maryland', 'Virginia', 'North Carolina', 'South Carolina', 'Georgia', 'New Hampshire', 'Massachusetts', 'Connecticut', 'New York', 'New Jersey', 'Pennsylvania'];
  const paras = []; const signers = [];
  let at = 0;
  for (; at < tail.length; at++) { if (tail[at] === 'G°. Washington') break; paras.push(tail[at]); }
  const head = [tail[at], tail[at + 1]]; at += 2;
  let group = null;
  for (; at < tail.length; at++) {
    if (states.includes(tail[at])) { group = { state: tail[at], names: [] }; signers.push(group); } else group.names.push(tail[at]);
  }
  if (signers.length !== 12) throw new Error('expected 12 states of signers, got ' + signers.length);
  // the attestation and the closing words, then the signers, in the order the document has them
  units.push({ id: 'signers', kind: 'signers', num: 'Signers', sections: [{ n: null, paras }], signers: [{ state: null, names: [head[0]], note: head[1] }, ...signers] });
}

// ---- the Bill of Rights: Amendments I to X ----
{
  const L = bofrL;
  const start = L.findIndex((l) => l === 'The U.S. Bill of Rights');
  let cur = null;
  for (let i = start + 1; i < L.length; i++) {
    const l = L[i]; let m;
    if (/^Amendments 11-27$/.test(l)) break;
    if ((m = /^Amendment ([IVX]+)$/.exec(l))) { cur = { id: 'amendment-' + m[1].toLowerCase(), kind: 'amendment', num: 'Amendment ' + m[1], sections: [{ n: null, paras: [] }] }; units.push(cur); continue; }
    if (cur) cur.sections[0].paras.push(l);
  }
}

// ---- Amendments XI to XXVII ----
{
  const L = lateL;
  let cur = null; let sec = null;
  for (let i = 0; i < L.length; i++) {
    const l = L[i]; let m;
    if (/^Back to Constitution Main Page$/.test(l)) break;
    if ((m = /^AMENDMENT ([IVX]+)$/.exec(l))) { cur = { id: 'amendment-' + m[1].toLowerCase(), kind: 'amendment', num: 'Amendment ' + m[1], notes: [], footnotes: [], sections: [] }; units.push(cur); sec = null; continue; }
    if (!cur) continue;
    if (/^(Passed by Congress|Originally proposed)/.test(l)) { cur.meta = l; continue; }
    if (/^Note:/.test(l)) { cur.notes.push(l.replace(/^Note:\s*/, '')); continue; }
    if ((m = /^Section (\d+)\.$/.exec(l))) { sec = { n: Number(m[1]), paras: [] }; cur.sections.push(sec); continue; }
    if (/^\*/.test(l)) { cur.footnotes.push(l); continue; }
    if (!sec) { sec = { n: null, paras: [] }; cur.sections.push(sec); }
    sec.paras.push(l);
  }
}

// ---- checks: nothing missing, nothing empty ----
const have = (id) => units.some((u) => u.id === id);
for (let n = 1; n <= 7; n++) if (!have('article-' + ROMAN(n).toLowerCase())) throw new Error('missing article ' + ROMAN(n));
for (let n = 1; n <= 27; n++) {
  const id = 'amendment-' + (n <= 10 ? ROMAN(n) : (() => { let s = ''; let k = n; for (const [v, r] of [[20, 'XX'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) while (k >= v) { s += r; k -= v; } return s; })()).toLowerCase();
  if (!have(id)) throw new Error('missing ' + id);
}
for (const u of units) for (const s of u.sections) if (!s.paras.length) throw new Error('empty section in ' + u.id);
const notes = (u) => { if (!u.notes || !u.notes.length) delete u.notes; if (!u.footnotes || !u.footnotes.length) delete u.footnotes; return u; };
units.forEach(notes);

// each page says "This page was last reviewed on November 20, 2025": the earliest of the three is the date the whole text is good to (the notes on the amendments come from the oldest page)
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const reviewedOf = (L) => { const m = /last reviewed on ([A-Z][a-z]+) (\d{1,2}), (\d{4})/.exec(L.join('\n')); if (!m || MON.indexOf(m[1]) < 0) throw new Error('no review date'); return `${m[3]}-${String(MON.indexOf(m[1]) + 1).padStart(2, '0')}-${String(Number(m[2])).padStart(2, '0')}`; };
const pageDates = [mainL, bofrL, lateL].map(reviewedOf);
const out = {
  source: { title: 'The Constitution of the United States: A Transcription (National Archives)', url: BASE + 'constitution-transcript', pages: NAMES.map((n, k) => ({ url: BASE + n, reviewed: pageDates[k] })), reviewed: [...pageDates].sort()[0] },
  units,
};
fs.writeFileSync(path.join(root, 'dev/constitution.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`${units.length} units, ${units.reduce((n, u) => n + u.sections.reduce((m, s) => m + s.paras.length, 0), 0)} paragraphs -> dev/constitution.json`);
