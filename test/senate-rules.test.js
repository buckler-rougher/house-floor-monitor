#!/usr/bin/env node
// senate-rules.html: all 44 Standing Rules of the Senate are on the page, in order, each with its id; the page is exactly what dev/senate-rules-page.mjs writes from dev/senate-rules.json; the committee's
// markup is cut down to what carries meaning; every link inside the page lands; the Senate board's footer links to it. The text itself is the Senate Committee on Rules and Administration's.
const assert = require('assert');
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const DOC = JSON.parse(fs.readFileSync(path.join(root, 'dev/senate-rules.json'), 'utf8'));
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

ok('the data hold rules I to XLIV in order, each with a title and text', () => {
  assert.strictEqual(DOC.rules.length, 44);
  assert.deepStrictEqual(DOC.rules.map((r) => r.n), Array.from({ length: 44 }, (_, k) => k + 1));
  assert.strictEqual(DOC.rules[0].roman, 'I'); assert.strictEqual(DOC.rules[21].roman, 'XXII'); assert.strictEqual(DOC.rules[43].roman, 'XLIV');
  for (const r of DOC.rules) { assert.ok(r.title, 'title ' + r.roman); assert.ok(r.html.length > 100, 'text ' + r.roman); }
  assert.ok(/Cloture|CLOTURE/i.test(DOC.rules[21].title + DOC.rules[21].html), 'rule XXII is the cloture rule');
  assert.ok(DOC.rules[21].html.includes('three-fifths of the Senators duly chosen and sworn'));
});

ok('senate-rules.html is current, has every rule, and the committee\'s own words survive', () => {
  const page = read('senate-rules.html');
  for (const r of DOC.rules) assert.ok(page.includes(`id="rule-${r.roman.toLowerCase()}"`), 'rule ' + r.roman);
  assert.ok(page.includes('three-fifths of the Senators duly chosen and sworn'));
  const before = page;
  execFileSync(process.execPath, [path.join(root, 'dev/senate-rules-page.mjs')]);
  assert.strictEqual(read('senate-rules.html'), before, 'run node dev/senate-rules-page.mjs');
});

ok('the page carries no markup beyond what means something: no script, no style but a list\'s numbering, no inline handler', () => {
  const body = read('senate-rules.html').split('<main')[1];
  assert.ok(!/<script|onclick=|onerror=|javascript:/i.test(body.replace(/<script defer[^>]*><\/script>/g, '')));
  for (const m of body.matchAll(/style="([^"]*)"/g)) assert.ok(/^list-style-type: (decimal|upper-latin|lower-latin|lower-alpha|upper-alpha|lower-roman|upper-roman)$/.test(m[1]), m[1]);
});

ok('every link in the page lands: a mention of a rule goes to that rule, an outside link opens in a new tab', () => {
  const page = read('senate-rules.html');
  let links = 0;
  for (const m of page.matchAll(/href="#([^"]+)"/g)) { assert.ok(page.includes(`id="${m[1]}"`), 'dead link #' + m[1]); links++; }
  assert.ok(links > 20, 'rules mention each other');
  for (const m of page.matchAll(/<a [^>]*href="(https?:[^"]+)"[^>]*>/g)) assert.ok(/target="_blank" rel="noopener[ "]/.test(m[0]), m[1]);
});

ok('every footnote mark in a rule\'s text links to its note, and every note links back', () => {
  const page = read('senate-rules.html');
  const marks = [...page.matchAll(/<sup id="fnref-([A-Z]+-\d+)"><a href="#fn-\1">/g)].map((m) => m[1]);
  assert.ok(marks.length > 90, 'the rules carry about ninety-five linked footnotes: ' + marks.length);
  assert.strictEqual((page.match(/class="rules-page-notes"/g) || []).length, 23, 'every rule that has footnotes shows them');
  for (const k of marks) assert.ok(page.includes(`<sup id="fn-${k}"><a href="#fnref-${k}">`), 'note ' + k);
  for (const m of page.matchAll(/<sup id="fn-([A-Z]+-\d+)">/g)) assert.ok(marks.includes(m[1]), 'a note nothing points to: ' + m[1]);
  assert.ok(page.includes('id="fnref-II-1"') && page.includes('id="fn-II-1"'));
});

ok('the footnotes are kept, and the Senate board\'s footer links to the page and to the Constitution', () => {
  assert.ok(/class="rules-page-notes"/.test(read('senate-rules.html')));
  const senate = read('senate.html');
  assert.ok(/href="\/senate-rules"/.test(senate)); assert.ok(/href="\/constitution"/.test(senate));
  assert.ok(/rules\.senate\.gov\/rules-of-the-senate/.test(senate.split('class="footer-sources"')[1]), 'cited in the sources list');
});

console.log(`${n} passed`);
