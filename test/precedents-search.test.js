#!/usr/bin/env node
// lib/precedents-search.js: the ranking is pure and runs here on small rows, then on the real index (precedents-data/deschler.json) for the questions a person on the floor would type.
const assert = require('assert');
const fs = require('fs'); const path = require('path');
const P = require('../lib/precedents-search.js');
const root = path.join(__dirname, '..');
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const DATA = path.join(root, 'precedents-data/deschler.json');

ok('tokens drop stop words, fold plurals and -ed/-ing, and keep short real words', () => {
  assert.deepStrictEqual(P.tokens('The Chair sustained the points of order'), ['chair', 'sustain', 'point', 'order']);
  assert.deepStrictEqual(P.tokens(''), []);
});

ok('search ranks the row that says it, and a word nowhere in the data finds nothing', () => {
  const rows = [['1', '1', '1.1', 'GPO-HPREC-DESCHLERS-V1-1-1', 'The Speaker pro tempore announced the recess.', ''], ['1', '1', '1.2', 'GPO-HPREC-DESCHLERS-V1-1-2', 'A motion to recommit is not debatable.', 'On a day, the Speaker held it so.']];
  const e = P.build(rows);
  assert.strictEqual(e.search('motion to recommit')[0].row[2], '1.2');
  assert.strictEqual(e.search('zzzz').length, 0);
  assert.strictEqual(e.search('').length, 0);
});

ok('one ruling filed under two chapters is one result, with the other section as an also-in', () => {
  const rows = [['5', '19', '2.6', 'GPO-HPREC-DESCHLERS-V5-1-2', 'The motion for the previous question is not in order in the Committee of the Whole.', 'One day.'], ['7', '23', '14.8', 'GPO-HPREC-DESCHLERS-V7-1-3', 'The motion for the previous question is not in order in the Committee of the Whole.', 'Another day.'], ['7', '23', '1.1', 'GPO-HPREC-DESCHLERS-V7-1-1', 'The previous question may be moved on a bill.', '']];
  const g = P.group(P.build(rows).search('previous question committee of the whole', 10));
  assert.strictEqual(g.length, 2);
  assert.strictEqual(g[0].also.length, 1);
  assert.notStrictEqual(g[0].row[2], g[0].also[0][2]);
});

ok('a filter searches one set alone', () => {
  const rows = [['1', '1', '1', 'G1', 'A motion to recommit is not debatable.', ''], ['1', '1', '2', 'G2', 'A motion to recommit may be made after the previous question.', '']];
  rows[0].s = 'h'; rows[1].s = 'c';
  const e = P.build(rows);
  assert.strictEqual(e.search('motion to recommit', 10).length, 2);
  assert.deepStrictEqual(e.search('motion to recommit', 10, 'c').map((h) => h.row[3]), ['G2']);
  assert.strictEqual(e.search('motion to recommit', 10, 'p').length, 0);
});

ok('the real index: 12,500 precedents, in 40 chapters, each with a holding and a granule', () => {
  const d = JSON.parse(fs.readFileSync(DATA, 'utf8'));
  assert.ok(d.rows.length > 12500);
  const keys = d.rows.map((r) => [r[0], r[1], r[2], r[4].slice(0, 80)].join('|'));
  assert.strictEqual(new Set(keys).size, keys.length, 'a section printed in two granules is indexed once');
  assert.ok(Object.keys(d.chapters).length >= 40);
  for (const r of d.rows) {
    assert.strictEqual(r.length, 6);
    assert.ok(r[4].length > 3, r[3]);
    assert.ok(/^GPO-HPREC-DESCHLERS-V/.test(r[3]), r[3]);
    assert.ok(Number(r[0]) >= 1 && Number(r[0]) <= 18, 'volume ' + r[0]);
  }
  assert.ok(fs.statSync(DATA).size < 12 * 1024 * 1024, 'stays well under the host\'s 25 MB file limit');
});

ok('Hinds\', Cannon\'s, and the 2017 series are indexed too: each row has a holding, a granule of its own set, and (2017) a PDF page', () => {
  const sets = { hinds: [/^GPO-HPREC-HINDS-V[1-5]-/, 6000], cannon: [/^GPO-HPREC-CANNONS-V(?:6|7|8|9|10|11)-/, 3000], p2017: [/^GPO-HPREC-PRECEDENTS-V[1-3]-/, 900] };
  for (const [name, [re, min]] of Object.entries(sets)) {
    const f = path.join(root, `precedents-data/${name}.json`);
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.ok(d.rows.length > min, `${name}: ${d.rows.length} rows`);
    for (const r of d.rows) {
      assert.ok(r.length === (name === 'p2017' ? 7 : 6), `${name} row shape ${r[3]}`);
      assert.ok(re.test(r[3]), r[3]);
      assert.ok(r[4].length > 20 && !/\\\d+\\/.test(r[4] + r[5]), `${name} ${r[2]}: no footnote marks`);
      assert.ok(!/ Sec\. \d{1,4} [a-z]/.test(r[4] + ' ' + r[5]), `${name} ${r[2]}: no page running head ("Sec. 5492") in the text`);
      assert.ok(d.chapters[r[1]], `${name} chapter ${r[1]} has a title`);
      if (name === 'p2017') assert.ok(Number(r[6]) >= 1, 'page');
    }
    assert.ok(fs.statSync(f).size < 12 * 1024 * 1024);
  }
});

ok('the real index answers what a person on the floor would type', () => {
  const d = JSON.parse(fs.readFileSync(DATA, 'utf8'));
  const e = P.build(d.rows);
  const top = (q, k = 5) => e.search(q, k).map((h) => h.row);
  assert.ok(top('Mr. Jones demanded that the words of the gentleman be taken down').every((r) => /taken down/i.test(r[4])), 'words taken down');
  assert.ok(top('motion to recommit with instructions').every((r) => /recommit/i.test(r[4])), 'recommit');
  assert.ok(top('point of order against language in the appropriation bill as legislation').some((r) => r[1] === '26'), 'chapter 26, unauthorized appropriations');
  assert.ok(top('amendment was not germane').some((r) => r[1] === '28'), 'chapter 28, germaneness');
});
console.log(`${n} passed`);
