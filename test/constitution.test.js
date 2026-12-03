#!/usr/bin/env node
// constitution.html: the Preamble, all seven Articles, and all 27 Amendments are on the page, in order, each with its id; the page is exactly what dev/constitution-page.mjs writes from
// dev/constitution.json; the footer links to it. The text itself is the National Archives' (dev/constitution-parse.mjs), so these checks are about nothing being dropped.
const assert = require('assert');
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const DOC = JSON.parse(fs.readFileSync(path.join(root, 'dev/constitution.json'), 'utf8'));
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const roman = (k) => { let s = ''; for (const [v, r] of [[20, 'XX'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) while (k >= v) { s += r; k -= v; } return s; };

ok('the data hold the Preamble, Articles I to VII, the signers, and Amendments I to XXVII, in that order', () => {
  const want = ['preamble', ...[1, 2, 3, 4, 5, 6, 7].map((k) => 'article-' + roman(k).toLowerCase()), 'signers', ...Array.from({ length: 27 }, (_, k) => 'amendment-' + roman(k + 1).toLowerCase())];
  assert.deepStrictEqual(DOC.units.map((u) => u.id), want);
});

ok("the sections the Constitution is known to have are all there (Article I has ten, Article II four, Article III three, Article IV four; the 14th Amendment five, the 20th six, the 25th four)", () => {
  const count = (id) => DOC.units.find((u) => u.id === id).sections.filter((s) => s.n != null).length;
  assert.deepStrictEqual(['article-i', 'article-ii', 'article-iii', 'article-iv', 'amendment-xiv', 'amendment-xx', 'amendment-xxv'].map(count), [10, 4, 3, 4, 5, 6, 4]);
  // Article I, Section 8 lists eighteen powers
  assert.strictEqual(DOC.units.find((u) => u.id === 'article-i').sections.find((s) => s.n === 8).paras.length, 18);
});

ok('constitution.html is current, has every unit and section id, and the footer links to it', () => {
  const page = fs.readFileSync(path.join(root, 'constitution.html'), 'utf8');
  for (const u of DOC.units) {
    assert.ok(page.includes(`id="${u.id}"`), u.id);
    for (const s of u.sections) if (s.n != null) assert.ok(page.includes(`id="${u.id}-section-${s.n}"`), `${u.id} section ${s.n}`);
    for (const p of u.sections.flatMap((s) => s.paras)) assert.ok(page.includes(p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')) || page.includes(p.slice(0, 40).replace(/"/g, '&quot;')), u.id + ': ' + p.slice(0, 40));
  }
  execFileSync(process.execPath, [path.join(root, 'dev/constitution-page.mjs')]);
  assert.strictEqual(fs.readFileSync(path.join(root, 'constitution.html'), 'utf8'), page, 'run node dev/constitution-page.mjs');
  assert.ok(/href="\/constitution"/.test(fs.readFileSync(path.join(root, 'index.html'), 'utf8')), 'footer link');
  assert.ok(/'\/constitution'/.test(fs.readFileSync(path.join(root, 'functions/_middleware.js'), 'utf8')), 'sitemap');
});

ok('references in the Archives\' notes link to the place they name', () => {
  const page = fs.readFileSync(path.join(root, 'constitution.html'), 'utf8');
  assert.ok(page.includes('href="#article-i-section-2"'));
  assert.ok(page.includes('href="#amendment-xx"'));
  for (const m of page.matchAll(/href="#([^"]+)"/g)) assert.ok(page.includes(`id="${m[1]}"`), 'dead link #' + m[1]);
});

ok('the title block says when it was last amended: the 27th Amendment, ratified 07 May 1992', () => {
  assert.ok(fs.readFileSync(path.join(root, 'constitution.html'), 'utf8').includes('Last amended <b>07 May 1992</b>'));
});

ok('the title block also says when the Archives last reviewed the text (the earliest of its three pages)', () => {
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(DOC.source.reviewed));
  assert.strictEqual(DOC.source.reviewed, DOC.source.pages.map((p) => p.reviewed).sort()[0]);
  assert.ok(/Archives reviewed <b>\d{1,2} [A-Z][a-z]+ \d{4}<\/b>/.test(fs.readFileSync(path.join(root, 'constitution.html'), 'utf8')));
});

console.log(`${n} passed`);
