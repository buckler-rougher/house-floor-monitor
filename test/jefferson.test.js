#!/usr/bin/env node
// jefferson.html: all 48 sections of Jefferson's Manual that the House prints are on the page, in order, each with its id and a link to its page of the GPO's PDF; the page is exactly what
// dev/jefferson-page.mjs writes from dev/jefferson.json; the text is Jefferson's (no annotation, caption, or footnote layer); the House site's footer and sitemap point to it.
const assert = require('assert');
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const DOC = JSON.parse(fs.readFileSync(path.join(root, 'dev/jefferson.json'), 'utf8'));
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const ROMANS = 'I III VI VII IX X XI XII XIII XIV XV XVI XVII XVIII XIX XX XXI XXIII XXIV XXV XXVI XXVII XXVIII XXIX XXX XXXI XXXII XXXIII XXXIV XXXV XXXVI XXXVII XXXVIII XXXIX XL XLI XLII XLIII XLIV XLV XLVI XLVII XLVIII XLIX L LI LII LIII'.split(' ');

ok('the data hold the 48 sections the House prints, in order, each with a title, a page, and text', () => {
  assert.deepStrictEqual(DOC.sections.map((s) => s.roman), ROMANS);
  for (const s of DOC.sections) { assert.ok(s.title, 'title ' + s.roman); assert.ok(s.paras.length >= 1, 'text ' + s.roman); assert.ok(s.page > 143 && s.page < 362, 'page ' + s.roman); assert.ok(s.printed >= 131, 'printed ' + s.roman); }
  assert.ok(DOC.sections.every((s) => s.page - s.printed === 13), 'the PDF runs 13 pages ahead of the printed numbers throughout');
});

ok('Jefferson\'s own words are there, and the House\'s commentary is not', () => {
  const all = DOC.sections.map((s) => s.paras.join(' ')).join(' ');
  assert.ok(all.includes('It is much more material that there should be a rule to go by than what that rule is'));
  assert.ok(DOC.sections.find((s) => s.roman === 'LIII').paras.join(' ').includes('These are the provisions of the Constitution of the United States on the subject of impeachments'));
  assert.ok(!/\bCannon\b|\bDeschler\b|\bPrecedents\b/.test(all), 'no House precedent citations');
  assert.ok(!/\s-\s|\w- [a-z]/.test(all), 'no stray line-end hyphens');
});

ok('jefferson.html is current, has every section, and gives the source plainly', () => {
  const page = read('jefferson.html');
  for (const r of ROMANS) assert.ok(page.includes(`id="section-${r.toLowerCase()}"`), 'section ' + r);
  assert.ok(page.includes('Source: <a href="https://www.govinfo.gov/content/pkg/HMAN-119/pdf/HMAN-119.pdf"'));
  assert.ok(page.includes('Government Publishing Office'));
  const before = page;
  execFileSync(process.execPath, [path.join(root, 'dev/jefferson-page.mjs')]);
  assert.strictEqual(read('jefferson.html'), before, 'run node dev/jefferson-page.mjs');
});

ok('each section links to its page of the PDF, and the one table the page leaves out is said so', () => {
  const page = read('jefferson.html');
  for (const s of DOC.sections) assert.ok(page.includes(`HMAN-119.pdf#page=${s.page}"`), 'pdf link ' + s.roman);
  assert.strictEqual((page.match(/A table is set here in the printed Manual/g) || []).length, 2);
  for (const m of page.matchAll(/<a [^>]*href="(https?:[^"]+)"[^>]*>/g)) assert.ok(/target="_blank" rel="noopener[ "]/.test(m[0]), m[1]);
});

ok('the page carries no script, inline handler, or style, and only <em> inside the text', () => {
  const body = read('jefferson.html').split('<main')[1];
  assert.ok(!/<script|onclick=|onerror=|javascript:|style=/i.test(body.replace(/<script defer[^>]*><\/script>/g, '')));
  assert.ok(!/@@TABLE/.test(body));
});

ok('every paragraph closes the italics it opens (a hyphenated word across two italic lines once left a broken tag, and the rest of the Manual read in italics)', () => {
  const body = read('jefferson.html').split('<main')[1];
  for (const m of body.matchAll(/<p>([\s\S]*?)<\/p>/g)) {
    assert.strictEqual((m[1].match(/<em>/g) || []).length, (m[1].match(/<\/em>/g) || []).length, m[1].slice(0, 80));
    assert.ok(!/<\/em</.test(m[1]), m[1].slice(0, 80));
  }
  assert.ok(!/<p>\s*<\/em>/.test(body));
});

ok('the House site\'s footer, Data Sources list, and sitemap point to it', () => {
  const index = read('index.html');
  assert.ok(/href="\/jefferson"/.test(index));
  assert.ok(/HMAN-119\.pdf/.test(index.split('class="footer-sources"')[1]), 'cited in the sources list');
  assert.ok(/'\/jefferson'/.test(read('functions/_middleware.js')));
});
console.log(`${n} passed`);
