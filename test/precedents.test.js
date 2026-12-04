#!/usr/bin/env node
// precedents.html: every volume the GPO files under the House's precedents is on the page, each chapter and section is listed, and a link goes only to govinfo's own text of it; the page is exactly what
// dev/precedents-page.mjs writes from dev/precedents.json; no key or text of the precedents is in the data; the House site's footer, Data Sources list, and sitemap point to it.
const assert = require('assert');
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const DOC = JSON.parse(fs.readFileSync(path.join(root, 'dev/precedents.json'), 'utf8'));
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const vols = DOC.sets.flatMap((s) => s.volumes);

ok('the data hold the five sets\' 30 volumes: Hinds\' 1 to 5, Cannon\'s 6 to 11, Deschler\'s and Deschler-Brown 1 to 18, the 2017 series 1 to 3', () => {
  assert.deepStrictEqual(DOC.sets.map((s) => [s.id, s.volumes.length]), [['hinds', 5], ['cannon', 6], ['deschler', 16], ['precedents', 3]]);
  assert.strictEqual(vols.length, 30);
  for (const v of vols) { assert.ok(/^GPO-HPREC-/.test(v.id), v.id); assert.ok(v.granules.length >= 3, v.id); assert.ok(v.pdf.endsWith(`/${v.id}.pdf`)); }
  assert.ok(vols.some((v) => v.id === 'GPO-HPREC-DESCHLERS-V10-11'), 'volumes 10 and 11 are one package');
});

ok('every entry has an id under its volume, a title, a depth that matches its id, and a true or false for HTML', () => {
  for (const v of vols) for (const g of v.granules) {
    assert.ok(g.id.startsWith(v.id + '-'), g.id);
    assert.ok(g.title, g.id);
    assert.strictEqual(g.depth, g.id.slice(v.id.length + 1).split('-').length, g.id);
    assert.strictEqual(typeof g.html, 'boolean', g.id);
  }
  assert.ok(vols.reduce((m, v) => m + v.granules.length, 0) > 1500);
});

ok('precedents.html is current, has every volume and entry, and links only to govinfo\'s text of them', () => {
  const page = read('precedents.html');
  const indexOnly = (v) => v.granules.every((g) => /^(?:Index|Front Matter)/.test(g.title));   // an index-only volume is one line of PDF links at the foot, not a section
  for (const v of vols) assert.ok(indexOnly(v) ? page.includes(`href="${v.pdf}"`) && !page.includes(`id="${v.id.toLowerCase()}"`) : page.includes(`id="${v.id.toLowerCase()}"`), v.id);
  const before = page;
  execFileSync(process.execPath, [path.join(root, 'dev/precedents-page.mjs')]);
  assert.strictEqual(read('precedents.html'), before, 'run node dev/precedents-page.mjs');
  const wants = vols.filter((v) => !indexOnly(v)).reduce((m, v) => m + v.granules.filter((g) => g.html).length, 0);
  assert.strictEqual((page.match(/href="https:\/\/www\.govinfo\.gov\/content\/pkg\/[^"]+\/html\/[^"]+\.htm"/g) || []).length, wants);
  for (const m of page.split("<footer")[0].matchAll(/<a [^>]*href="(https?:[^"]+)"[^>]*>/g)) { assert.ok(/^https:\/\/www\.govinfo\.gov\//.test(m[1]), m[1]); assert.ok(/target="_blank" rel="noopener[ "]/.test(m[0]), m[1]); }
});

ok('an entry with no text of its own is not a link, and the data carry no key', () => {
  const none = vols.filter((v) => !v.granules.every((g) => /^(?:Index|Front Matter)/.test(g.title))).flatMap((v) => v.granules.filter((g) => !g.html));
  assert.ok(none.length > 100);
  const page = read('precedents.html');
  for (const g of none.slice(0, 20)) assert.ok(!page.includes(`/html/${g.id}.htm`), g.id);
  assert.ok(!/api[_-]?key|x-api-key/i.test(read('dev/precedents.json') + page));
});

ok('the page carries no script, inline handler, or style; the House site\'s footer, sources, and sitemap point to it', () => {
  assert.ok(!/<script|onclick=|javascript:|style=/i.test(read('precedents.html').split('<main')[1].replace(/<script defer[^>]*><\/script>/g, '')));
  const index = read('index.html');
  assert.ok(/href="\/precedents"/.test(index));
  assert.ok(/Precedents of the House \(Government Publishing Office\)/.test(index.split('class="footer-sources"')[1]));
  assert.ok(/'\/precedents'/.test(read('functions/_middleware.js')));
});
console.log(`${n} passed`);
