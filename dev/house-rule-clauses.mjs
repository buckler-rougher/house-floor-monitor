#!/usr/bin/env node
// The clauses of the Rules of the House, verbatim, as a lookup: so a special rule that says "clause 1(c) of rule XIX shall not apply" can show what that clause says, in the House's own words,
// rather than anything written by hand or by a model.
//
//   swift dev/pdf-text.swift houserules119thupdated.pdf /tmp/houserules119.txt     (macOS PDFKit; any PDF-to-text that keeps the line breaks will do)
//   node dev/house-rule-clauses.mjs /tmp/houserules119.txt lib/house-rule-clauses.js
//
// Source: "Rules of the House of Representatives, One Hundred Nineteenth Congress", https://rules.house.gov/sites/evo-subsites/rules.house.gov/files/documents/houserules119thupdated.pdf
//
// How it reads the page, with no judgement in it: a rule starts at a line "RULE XIX"; a clause starts at a line "N. " that is the next number in order; a paragraph starts at a line "(a) " that is
// the next letter in order. The headings above a clause ("Previous question") are the short lines without a closing full stop just above its number. The page furniture of the PDF (page numbers,
// the running head "Rule XX, clause 8", "RULES OF THE") is dropped. A word broken at the end of a line ("oper-ating") is joined when the joined spelling appears elsewhere in the document, kept
// hyphenated when the hyphenated spelling does ("one-fifth"), and joined otherwise. `test/house-rule-clauses.test.js` pins the clauses special rules cite.

import fs from 'node:fs';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
// --url and --congress say which pamphlet this is (dev/house-rules-refresh.mjs passes them); without them it is the 119th's
const SRC_URL = flag('--url') || 'https://rules.house.gov/sites/evo-subsites/rules.house.gov/files/documents/houserules119thupdated.pdf';
const CONGRESS = Number(flag('--congress')) || 119;
const [inFile, outFile] = args;
if (!inFile || !outFile) { console.error('usage: node dev/house-rule-clauses.mjs <rules.txt> <out.json> [--url PDF_URL] [--congress N]'); process.exit(2); }
const ORD_UNITS = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth', 'Eighteenth', 'Nineteenth'];
const ORD_TENS = { 2: ['Twenty', 'Twentieth'], 3: ['Thirty', 'Thirtieth'], 4: ['Forty', 'Fortieth'] };
// 119 -> "One Hundred Nineteenth", 120 -> "One Hundred Twentieth", 121 -> "One Hundred Twenty-First"
const congressOrdinal = (n) => { const r = n - 100; if (r < 20) return 'One Hundred ' + ORD_UNITS[r]; const [t, tth] = ORD_TENS[Math.floor(r / 10)]; return 'One Hundred ' + (r % 10 ? t + '-' + ORD_UNITS[r % 10] : tth); };
const TITLE = `Rules of the House of Representatives, ${congressOrdinal(CONGRESS)} Congress`;

let lines = fs.readFileSync(inFile, 'utf8').split('\n').map((l) => l.replace(/\s+$/, ''));
const FURNITURE = [/^=====PAGE \d+=====$/, /^\d+$/, /^\d+ \d+$/, /Jkt \d+ PO \d+ Frm/, /^F:\\/, /^RULES OF THE$/, /^HOUSE OF REPRESENTATIVES$/, /^Rule [IVXL]+, clause \d+/, /^\d+ \d+ Rule [IVXL]+, clause \d+/, /^VerDate/];
lines = lines.filter((l) => l && !FURNITURE.some((re) => re.test(l)));

// word forms in the document, for deciding what a line-end hyphen is
const joinedForms = new Set(); const hyphenForms = new Set();
for (const l of lines) for (const w of l.match(/[A-Za-z]+(?:-[A-Za-z]+)+/g) || []) { hyphenForms.add(w.toLowerCase()); }
for (const l of lines) for (const w of l.match(/[A-Za-z]{4,}/g) || []) joinedForms.add(w.toLowerCase());
function joinLines(ls) {
  let out = '';
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    if (/[A-Za-z]-$/.test(l) && i + 1 < ls.length && /^[a-z]/.test(ls[i + 1])) {
      const left = l.match(/([A-Za-z]+)-$/)[1]; const right = ls[i + 1].match(/^([a-z]+)/)[1];
      const hyph = `${left}-${right}`.toLowerCase(); const joined = `${left}${right}`.toLowerCase();
      out += hyphenForms.has(hyph) && !joinedForms.has(joined) ? l : l.slice(0, -1);   // keep "one-fifth"; drop the break of "oper-ating"
    } else out += l + (i + 1 < ls.length ? ' ' : '');
  }
  return out.replace(/\s+/g, ' ').trim();
}

// rules: "RULE XIX" headings; a numeral can appear more than once (a contents list), so the last one before the next numeral wins
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI', 'XXII', 'XXIII', 'XXIV', 'XXV', 'XXVI', 'XXVII', 'XXVIII', 'XXIX'];
const heads = [];
lines.forEach((l, i) => { const m = l.match(/^RULE ([IVXL]+)$/); if (m && ROMAN.includes(m[1])) heads.push({ rule: m[1], i }); });
const rules = {};
heads.forEach((h, k) => {
  const end = k + 1 < heads.length ? heads[k + 1].i : lines.length;
  const seg = lines.slice(h.i + 1, end);
  if (!rules[h.rule] || seg.length > rules[h.rule].length) rules[h.rule] = seg;
});

// A rule's title is the run of all-capitals lines right under "RULE IX" ("QUESTIONS OF PRIVILEGE"), kept in Title Case so "The Speaker" and "Puerto Rico" stay right. XXVIII has none.
const SMALL = new Set(['of', 'and', 'the', 'on', 'for', 'to', 'in', 'by', 'or']);
const titleCase = (t) => t.toLowerCase().split(' ').map((w, i) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
const titles = {};
for (const [rule, seg] of Object.entries(rules)) {
  const t = []; for (const l of seg) { if (/^[A-Z0-9 ,\u2019'&\-\u2014:;.]+$/.test(l) && !/^\d+\. /.test(l) && t.length < 3) t.push(l); else break; }
  if (t.length) titles[rule] = titleCase(joinLines(t));
}

const SHORT_HEADING = (l) => l.length <= 70 && !/[.;:,]$/.test(l) && !/^\(?[a-z0-9]+[).]/.test(l);
const out = {};
for (const [rule, seg] of Object.entries(rules)) {
  // clause starts: "N. " lines in order 1, 2, 3 ...
  const starts = []; let want = 1;
  seg.forEach((l, i) => { const m = l.match(/^(\d{1,2})\.(?: (?=[(A-Za-z])|(?=\())/); if (m && Number(m[1]) === want) { starts.push({ n: want, i }); want++; } });
  let carried = null;
  starts.forEach((s, k) => {
    let to = k + 1 < starts.length ? starts[k + 1].i : seg.length;
    // the heading lines of the next clause sit just above its number
    let headingFrom = to;
    if (k + 1 < starts.length) while (headingFrom - 1 > s.i && SHORT_HEADING(seg[headingFrom - 1]) && to - headingFrom < 3) headingFrom--;
    const own = seg.slice(s.i, headingFrom);
    let heading = carried;
    carried = headingFrom < to ? joinLines(seg.slice(headingFrom, to)) : null;   // the lines above the NEXT clause's number are its heading
    if (k === 0) { const above = []; for (let j = s.i - 1; j >= 0 && SHORT_HEADING(seg[j]) && above.length < 4; j--) above.unshift(seg[j]); heading = above.length ? joinLines(above.slice(-1)) : null; }
    // paragraphs: the clause's joined text, cut where "(b) " follows the end of a sentence and is the next letter in order (a paragraph does not always start a line in the PDF)
    const full = joinLines(own.map((l, j) => (j === 0 ? l.replace(/^\d{1,2}\. ?/, '') : l)));
    const paras = {}; let letter = 'a'; let pos = full.startsWith('(a)') ? 0 : -1;
    while (pos >= 0) {
      const next = String.fromCharCode(letter.charCodeAt(0) + 1);
      const re = new RegExp(`(?<=[.:;\\u2014\\u201d] )\\(${next}\\) `, 'g'); re.lastIndex = pos + 1;
      const m = re.exec(full);
      paras[letter] = full.slice(pos, m ? m.index : undefined).trim();
      if (!m) break; pos = m.index; letter = next;
    }
    (out[rule] = out[rule] || {})[s.n] = { heading: heading || null, text: full, ...(Object.keys(paras).length ? { paragraphs: paras } : {}) };
  });
}
// The date the Clerk put on the pamphlet's cover ("JANUARY 16, 2025", then "(Rev. 1–16–25)"), read off the page, as an ISO date. Shown on the Rules page as "Updated 16 January 2025".
const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const coverDate = (() => {
  const text = fs.readFileSync(inFile, 'utf8').split('=====PAGE 2=====')[0];   // the cover page only
  const m = text.match(/^([A-Z]+) (\d{1,2}), (\d{4})\s*$/m);
  const mo = m ? MONTHS.indexOf(m[1]) : -1;
  return mo < 0 ? null : `${m[3]}-${String(mo + 1).padStart(2, '0')}-${String(Number(m[2])).padStart(2, '0')}`;
})();
const doc = {
  source: { updated: coverDate, title: TITLE, congress: CONGRESS, url: SRC_URL, note: 'Verbatim, from the PDF the House publishes. Line-end hyphens repaired by dev/house-rule-clauses.mjs; page furniture dropped.' },
  titles,
  rules: out,
};
fs.writeFileSync(outFile, `// GENERATED by dev/house-rule-clauses.mjs from the House's published Rules of the House. Do not edit.\n(function (root) { root.HouseRuleClauses = ${JSON.stringify(doc)}; })(typeof globalThis !== 'undefined' ? globalThis : this);\n`);
// One small file per rule for the page's rule modal (lib/rule-modal.js): static, so opening a citation costs the Worker nothing and works when the Worker is down. Whole-rule files, written beside the lib.
import path from 'node:path';
const dir = path.join(path.dirname(path.resolve(outFile)), '..', 'rules');
fs.mkdirSync(dir, { recursive: true });
for (const [rule, clauses] of Object.entries(out)) {
  const slim = {}; for (const [n, c] of Object.entries(clauses)) slim[n] = { heading: c.heading, text: c.text };
  fs.writeFileSync(path.join(dir, `${rule}.json`), JSON.stringify({ rule, title: titles[rule] || null, source: doc.source, clauses: slim }));
}
const nClauses = Object.values(out).reduce((a, r) => a + Object.keys(r).length, 0);
console.log(`${Object.keys(out).length} rules, ${nClauses} clauses, ${Math.round(fs.statSync(outFile).size / 1024)} KB -> ${outFile}`);
