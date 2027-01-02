#!/usr/bin/env node
// THE REDLINE DATA: the 119th Congress's Rules of the House (dev/hres5/house-rule-clauses-119.js, a frozen copy of lib/house-rule-clauses.js as it was for the 119th) with the changes the 120th Congress draft resolution makes to them (section 2 of dev/hres5/hres5-raw.txt, read off the
// House Democrats' PDF), as lib/house-rules-redline.js. Each clause that changes comes out as a list of pieces (same / deleted / inserted), so the page can show the 119th rule, the redline, or the result.
//
//   node dev/rules-redline.mjs
//
// The changes themselves are dev/rules-redline-changes.mjs: one operation per instruction in the resolution, written with the resolution's own words. Nothing is built if
//   - a passage to strike or replace is not found exactly once in the 119th clause it names,
//   - two operations touch the same words, or
//   - a passage the resolution quotes in section 2 is not present in the operations (so a change that was skipped or mistyped stops the build).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { CHANGES, SOURCE } from './rules-redline-changes.mjs';
const require = createRequire(import.meta.url);
const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
require(path.join(root, 'dev/hres5/house-rule-clauses-119.js'));
const DOC = globalThis.HouseRuleClauses;
const fail = (m) => { console.error('redline: ' + m); process.exit(1); };
if (DOC.source.congress !== 119) fail('dev/hres5/house-rule-clauses-119.js is not the 119th Congress rules');

// ---- the resolution's own text: page furniture dropped, line-end hyphens repaired the way dev/house-rule-clauses.mjs does it
const rawLines = fs.readFileSync(path.join(root, 'dev/hres5/hres5-raw.txt'), 'utf8').split('\n')
  .filter((l) => !/VerDate|^January 1, 2027|^G:\\|^g:\\V|^\.{10,}/.test(l))
  .map((l) => l.replace(/ \d{1,2}$/, '').replace(/\s+$/, '')).filter(Boolean);
const start = rawLines.findIndex((l) => /^SEC\. 2\. CHANGES TO THE STANDING RULES/.test(l));
const end = rawLines.findIndex((l) => /^SEC\. 3\. SEPARATE ORDERS/.test(l));
if (start < 0 || end < 0) fail('section 2 of the resolution was not found');
const sec2 = rawLines.slice(start, end);
const hyph = new Set(); for (const l of rawLines) for (const w of l.match(/[A-Za-z]+(?:-[A-Za-z]+)+/g) || []) hyph.add(w.toLowerCase());
function unwrap(ls) {
  let out = '';
  ls.forEach((l, i) => {
    if (i === 0) { out = l; return; }
    const m = /([A-Za-z]+)-$/.exec(out);
    if (m && /^[A-Za-z]/.test(l)) {
      const nxt = /^[A-Za-z]+/.exec(l)[0];
      out = hyph.has((m[1] + '-' + nxt).toLowerCase()) ? out + l : out.slice(0, -1) + l;
    } else out += ' ' + l;
  });
  return out.replace(/\s+/g, ' ').trim();
}
const sec2Text = unwrap(sec2);

// ---- 1. every passage the resolution quotes must be in the operations
const squash = (s) => s.toLowerCase().replace(/[^a-z0-9$]/g, '');
const ops = CHANGES.flatMap((c) => c.ops.map((o) => ({ ...o, change: c.id })));
const haystack = squash(ops.map((o) => [o.find, o.with, o.text, o.anchor, o.heading].filter(Boolean).join(' ')).join(' '));
const quoted = []; { const re = /‘‘(.+?)’’(?=[.,;\s]|$)/g; let m; while ((m = re.exec(sec2Text))) quoted.push(m[1]); }
// a quoted block holds one piece per paragraph (each opens with ‘‘); a clause's number ("10.") is not part of the rule's words
const missing = quoted.flatMap((q) => q.split('‘‘').map((piece) => ({ q: piece, s: squash(piece.replace(/^\s*\d{1,2}\.\s?/, '')) }))).filter(({ s }) => s.length >= 4 && !haystack.includes(s));
// the workplace-rights rule is read straight from the resolution below
const wpIdx = sec2Text.indexOf('‘‘RULE XXVIII');
const missingReal = missing.filter(({ q }) => sec2Text.indexOf(q) < wpIdx);
if (missingReal.length) fail(`${missingReal.length} quoted passage(s) in section 2 are not in rules-redline-changes.mjs:\n` + missingReal.map((m) => '  - ' + m.q.slice(0, 160)).join('\n'));
console.log(`cross-check: ${quoted.length} quoted passages in section 2, all present`);

// ---- 2. rule XXVIII, read from the resolution
function workplaceRule() {
  const blk = sec2Text.slice(wpIdx);
  const pieces = blk.split('‘‘').map((p) => p.replace(/’’\.?$/, '').replace(/’’$/, '').trim()).filter(Boolean);
  const title = pieces[1] ? pieces[1].replace(/^./, (c) => c) : '';
  const clauses = {}; let heading = null; let cur = null;
  for (const p of pieces.slice(2)) {
    const m = /^(\d+)\.\s?(.*)$/.exec(p);
    if (m) { cur = { heading, text: m[2] }; clauses[m[1]] = cur; heading = null; }
    else if (/^\(/.test(p) && cur) cur.text += ' ' + p;
    else heading = p;
  }
  return { title: 'Workplace Rights', clauses };
}

// ---- 3. apply
const uniq = (text, s, where) => { const i = text.indexOf(s); if (i < 0) fail(`${where}: not found: "${s.slice(0, 90)}"`); if (text.indexOf(s, i + 1) >= 0) fail(`${where}: found more than once: "${s.slice(0, 90)}"`); return i; };
const tokens = (s) => s.match(/\s+|[^\s]+/g) || [];
// a word-level diff of old -> new (longest common subsequence), as [kind, text] pieces
function diff(a, b) {
  const A = tokens(a), B = tokens(b); const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0;
  const push = (k, s) => { if (out.length && out[out.length - 1][0] === k) out[out.length - 1][1] += s; else out.push([k, s]); };
  while (i < n && j < m) { if (A[i] === B[j]) { push('s', A[i]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) push('d', A[i++]); else push('i', B[j++]); }
  while (i < n) push('d', A[i++]); while (j < m) push('i', B[j++]);
  // a redline that flips between struck and inserted words every other word is unreadable: a stretch of 2 words or fewer that stays the same between two changes is shown as part of the change
  const small = (k) => k[0] === 's' && k[1].split(/\s+/).filter(Boolean).length <= 2;
  const merged = []; let run = null;
  const flush = () => { if (run) { if (run.d) merged.push(['d', run.d]); if (run.i) merged.push(['i', run.i]); run = null; } };
  out.forEach((p, idx) => {
    const between = idx > 0 && idx < out.length - 1 && out[idx - 1][0] !== 's' && out[idx + 1][0] !== 's';
    if (p[0] === 's' && !(small(p) && between)) { flush(); merged.push(p); return; }
    run = run || { d: '', i: '' };
    if (p[0] !== 'i') run.d += p[1];
    if (p[0] !== 'd') run.i += p[1];
  });
  flush();
  // a change that only adds or drops whitespace at its edges keeps that whitespace outside it
  return merged;
}

const result = { rules: {}, newRules: {} };
const byClause = new Map();
for (const o of ops) { const k = o.rule + '|' + o.clause; (byClause.get(k) || byClause.set(k, []).get(k)).push(o); }
const refs = {};   // change id -> [{rule, clause}]
for (const o of ops) (refs[o.change] = refs[o.change] || []).push({ rule: o.rule, clause: o.clause });
const put = (rule, clause, v) => { (result.rules[rule] = result.rules[rule] || {})[clause] = v; };

for (const [key, list] of byClause) {
  const [rule, clause] = key.split('|');
  const where = `rule ${rule}, clause ${clause}`;
  const baseClause = (DOC.rules[rule] || {})[clause];
  const news = list.filter((o) => o.type === 'newClause');
  if (news.length) { const o = news[0]; put(rule, clause, { status: 'new', heading: o.heading || null, change: o.change, segs: [['i', o.text]] }); if (list.some((x) => x.type === 'renumber') && baseClause) { /* a new clause takes the number of a renumbered one: handled below */ } }
  const renum = list.find((o) => o.type === 'renumber');
  if (renum) {
    if (!baseClause) fail(`${where}: no such clause to renumber`);
    put(rule, renum.to, { status: 'renumbered', was: clause, heading: baseClause.heading || null, change: renum.change, segs: [['s', baseClause.text]] });
    continue;
  }
  if (news.length) continue;
  if (!baseClause) fail(`${where}: the 119th rules have no such clause`);
  if (list.some((o) => o.type === 'removeClause')) { put(rule, clause, { status: 'removed', heading: baseClause.heading || null, change: list[0].change, segs: [['d', baseClause.text]] }); continue; }
  const text = baseClause.text; const edits = [];
  list.forEach((o, n) => {
    const w = `${where} (${o.change})`;
    const scope = (s) => { if (!o.in) return [0, s]; const i0 = uniq(text, o.in, w + ' "in"'); return [i0, text.slice(i0, i0 + o.in.length)]; };
    if (o.type === 'replace' || o.type === 'strike') { const i = uniq(text, o.find, w); edits.push({ s: i, e: i + o.find.length, to: o.type === 'strike' ? '' : o.with, seq: o.seq || n, id: o.change }); }
    else if (o.type === 'insertAfter') { const i = uniq(text, o.anchor, w) + o.anchor.length; edits.push({ s: i, e: i, to: o.text, seq: o.seq || n, id: o.change }); }
    else if (o.type === 'insertBefore') { const i = uniq(text, o.anchor, w); edits.push({ s: i, e: i, to: o.text, seq: o.seq || n, id: o.change }); }
    else if (o.type === 'append') edits.push({ s: text.length, e: text.length, to: ' ' + o.text, seq: o.seq || n, id: o.change });
    else if (o.type === 'replaceRange') { const i = uniq(text, o.start, w); const j = o.end ? uniq(text, o.end, w) : text.length; if (j <= i) fail(`${w}: the range ends before it starts`); edits.push({ s: i, e: j, to: o.text, seq: o.seq || n, id: o.change }); }
    else fail(`${w}: unknown operation ${o.type}`);
  });
  edits.sort((a, b) => a.s - b.s || a.seq - b.seq);
  for (let k = 1; k < edits.length; k++) if (edits[k].s < edits[k - 1].e) fail(`${where}: two changes touch the same words ("${text.slice(edits[k].s, edits[k].s + 50)}")`);
  const segs = []; let at = 0;
  const add = (k, s) => { if (!s) return; if (segs.length && segs[segs.length - 1][0] === k) segs[segs.length - 1][1] += s; else segs.push([k, s]); };
  for (const e of edits) {
    add('s', text.slice(at, e.s));
    const old = text.slice(e.s, e.e);
    if (old && e.to) for (const [k, s] of diff(old, e.to)) add(k, s); else if (old) add('d', old); else add('i', e.to);
    at = e.e;
  }
  add('s', text.slice(at));
  put(rule, clause, { status: 'changed', heading: baseClause.heading || null, change: [...new Set(edits.map((e) => e.id))].join(','), segs });
}

const wp = workplaceRule();
result.newRules.XXVIII = { title: wp.title, change: 'jj', clauses: wp.clauses };
refs.jj = [{ rule: 'XXVIII', clause: '1' }];

// a clause that is the same in both versions but sits under a new number (renumbered) needs the new one shown; the old number's slot is taken by a new clause
// where each change starts in the PDF, for a link that opens it there: the page it begins on, and the first words of its heading as they sit on one line of that page (a PDF viewer finds a phrase only within a line)
const pdfPages = fs.readFileSync(path.join(root, 'dev/hres5/hres5-raw.txt'), 'utf8').split('\f');
const where = {};
const clean = (pg) => pg.split('\n').map((l) => l.replace(/ \d{1,2}$/, '').trim()).filter(Boolean);
for (const c of CHANGES) {
  // the section's heading in the PDF is in capitals: "(f) QUESTIONS OF PRIVILEGE.—"
  const re = new RegExp(`(?:^|\\s)\\(${c.id}\\) ([A-Z][A-Z0-9 ,'’&-]+?)[.\\u2014]`);
  let page = 0, heading = '';
  for (let k = 0; k < pdfPages.length && !page; k++) { const m = re.exec(unwrap(clean(pdfPages[k]))); if (m && squash(m[1]).slice(0, 8) === squash(c.title).slice(0, 8) || m && squash(c.title).includes(squash(m[1]).slice(0, 10)) || m && squash(m[1]).includes(squash(c.title).slice(0, 10))) { page = k + 1; heading = m[1]; } }
  if (!page) fail(`${c.cite} (${c.title}): its heading was not found in the resolution's PDF text`);
  const lines = clean(pdfPages[page - 1]);
  const words = heading.split(/\s+/); let find = '';
  for (let n = Math.min(4, words.length); n >= 1 && !find; n--) { const w = words.slice(0, n).join(' '); if (lines.some((l) => l.includes(w))) find = w; }
  if (!find) fail(`${c.cite}: no phrase of its heading sits on one line of page ${page}`);
  where[c.id] = { page, find: find.toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase()) };
}
// what the Worker compares an adopted resolution against (lib/rules-redline-status.js): the draft's quoted passages (squashed to letters and digits), and the length of the whole draft squashed the same way
const passages = [...new Set(quoted.flatMap((q) => q.split('‘‘')).map((piece) => squash(piece.replace(/^\s*\d{1,2}\.\s?/, ''))).filter((x) => x.length >= 30))];
const draftLen = squash(unwrap(rawLines)).length;
fs.writeFileSync(path.join(root, 'lib/rules-redline-passages.js'), '// GENERATED by dev/rules-redline.mjs. Do not edit.\n(function (root) {\n  root.RulesRedlinePassages = ' + JSON.stringify({ draftLen, passages }) + ';\n})(typeof globalThis !== \'undefined\' ? globalThis : this);\n');
const out = {
  source: { ...SOURCE, baseCongress: DOC.source.congress, baseUrl: DOC.source.url },
  changes: CHANGES.map((c) => ({ id: c.id, cite: c.cite, title: c.title, page: where[c.id].page, find: where[c.id].find, at: [...new Set((refs[c.id] || []).map((r) => r.rule === 'XXVIII' ? 'XXVIII' : `${r.rule}.${r.clause}`))] })),
  rules: result.rules, newRules: result.newRules,
};
fs.writeFileSync(path.join(root, 'lib/house-rules-redline.js'), '// GENERATED by dev/rules-redline.mjs. Do not edit.\n(function (root) {\n  root.HouseRulesRedline = ' + JSON.stringify(out) + ';\n})(typeof globalThis !== \'undefined\' ? globalThis : this);\n');
const n = Object.values(result.rules).reduce((a, r) => a + Object.keys(r).length, 0);
console.log(`redline: ${CHANGES.length} changes, ${n} clauses touched, 1 new rule -> lib/house-rules-redline.js`);
