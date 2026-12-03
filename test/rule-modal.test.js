#!/usr/bin/env node
// lib/rule-modal.js: finding the citations of the House's Rules in a sentence, turning them into buttons, and cutting a clause into its labelled parts, against the House's real text
// (lib/house-rule-clauses.js) and the Clerk's real sentence of 3 December 2026 (Mr. Al Green's notice).
const assert = require('assert');
const RM = require('../lib/rule-modal.js');
require('../lib/house-rule-clauses.js');
const DOC = globalThis.HouseRuleClauses;
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

const CLERK = 'Mr. Al Green (TX) notified the House of his intent to offer a privileged resolution pursuant to clause 2(a)(1) of rule IX.';

ok('the Clerk\'s sentence has one citation: rule IX, clause 2, paragraph (a)(1)', () => {
  const [c, ...rest] = RM.citations(CLERK);
  assert.strictEqual(rest.length, 0);
  assert.deepStrictEqual([c.rule, c.clause, c.para], ['IX', '2', '(a)(1)']);
  assert.strictEqual(CLERK.slice(c.start, c.end), 'clause 2(a)(1) of rule IX');
});

ok('"Rule XIII, clause 6(a)" is found too, and "rule IX" in lower case', () => {
  const [a] = RM.citations('see Rule XIII, clause 6(a) for the report');
  assert.deepStrictEqual([a.rule, a.clause, a.para], ['XIII', '6', '(a)']);
  assert.strictEqual(RM.citations('under clause 1 of rule ix')[0].rule, 'IX');
});

ok('a citation of a rule that does not exist is left alone', () => {
  assert.strictEqual(RM.citations('clause 2 of rule LLL').length, 0);
  assert.strictEqual(RM.citations('clause 2 of rule XXXX').length, 0);
});

ok('linkify turns only the citation into a button and keeps the rest, already escaped, as it was', () => {
  const html = RM.linkify('Mr. A &amp; B gave notice under clause 2(a)(1) of rule IX.');
  assert.ok(html.startsWith('Mr. A &amp; B gave notice under <button type="button" class="rule-cite" data-rule-open="IX" data-clause="2" data-para="(a)(1)">clause 2(a)(1) of rule IX</button>.'));
  assert.strictEqual(RM.linkify('no citation here'), 'no citation here');
});

ok('two citations in one sentence become two buttons', () => {
  const html = RM.linkify('clause 1 of rule I and clause 4 of rule XX');
  assert.strictEqual((html.match(/class="rule-cite"/g) || []).length, 2);
});

ok('Rule IX clause 2 is cut into (a)(1), (2), (3), (b), and (a)(1) is the one cited', () => {
  const list = RM.parts(DOC.rules.IX['2'].text);
  assert.deepStrictEqual(list.map((p) => p.label), ['(a)(1)', '(2)', '(3)', '(b)']);
  assert.ok(list[0].text.startsWith('A resolution reported as a question of the privileges of the House'));
  assert.deepStrictEqual([...RM.citedLabels(list, '(a)(1)')], ['(a)(1)']);
});

ok('"(a)" names its whole lettered paragraph: (a)(1), (2) and (3), not (b)', () => {
  const list = RM.parts(DOC.rules.IX['2'].text);
  assert.deepStrictEqual([...RM.citedLabels(list, '(a)')], ['(a)(1)', '(2)', '(3)']);
});

ok('a deeper citation falls back to the nearest paragraph that exists; none names nothing', () => {
  const list = RM.parts(DOC.rules.IX['2'].text);
  assert.deepStrictEqual([...RM.citedLabels(list, '(a)(1)(A)')], ['(a)(1)']);
  assert.strictEqual(RM.citedLabels(list, '').size, 0);
  assert.strictEqual(RM.citedLabels(list, '(z)').size, 0);
});

ok('"paragraph (a) of this clause" inside a sentence is not taken for a new part', () => {
  const list = RM.parts('(a) The Speaker may act as provided in paragraph (a) of this clause. (b) Another thing.');
  assert.deepStrictEqual(list.map((p) => p.label), ['(a)', '(b)']);
});

ok('every rule in the data has a title, and a clause with no paragraphs is one part', () => {
  for (const r of Object.keys(DOC.rules)) assert.ok(DOC.titles[r], 'title for rule ' + r);
  assert.deepStrictEqual(RM.parts('No labels here.').map((p) => p.label), ['']);
  assert.strictEqual(DOC.titles.IX, 'Questions of Privilege');
});

ok('rules/*.json are current: one file per rule, the same clauses and title as the data, so the modal shows exactly what the Rules say', () => {
  const fs = require('fs'); const path = require('path');
  for (const [rule, clauses] of Object.entries(DOC.rules)) {
    const f = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules', rule + '.json'), 'utf8'));
    assert.strictEqual(f.rule, rule); assert.strictEqual(f.title, DOC.titles[rule]);
    assert.deepStrictEqual(Object.keys(f.clauses), Object.keys(clauses));
    for (const k of Object.keys(clauses)) assert.strictEqual(f.clauses[k].text, clauses[k].text, `rule ${rule} clause ${k}`);
    assert.ok(/^https:\/\/rules\.house\.gov\//.test(f.source.url));
  }
});

ok('house-rules.html is current: every rule and clause of the data, in order, each with the id a citation links to, and the footer links to it', () => {
  const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
  const root = path.join(__dirname, '..');
  const page = fs.readFileSync(path.join(root, 'house-rules.html'), 'utf8');
  for (const [rule, clauses] of Object.entries(DOC.rules)) {
    assert.ok(page.includes(`id="rule-${rule.toLowerCase()}"`), 'rule ' + rule);
    for (const n of Object.keys(clauses)) assert.ok(page.includes(`id="rule-${rule.toLowerCase()}-clause-${n}"`), `rule ${rule} clause ${n}`);
  }
  // the page is what the generator writes now: nothing edited by hand, nothing stale
  const before = page;
  execFileSync(process.execPath, [path.join(root, 'dev/house-rules-page.mjs')]);
  assert.strictEqual(fs.readFileSync(path.join(root, 'house-rules.html'), 'utf8'), before, 'run node dev/house-rules-page.mjs');
  assert.ok(/href="\/house-rules"/.test(fs.readFileSync(path.join(root, 'index.html'), 'utf8')), 'footer link');
  assert.ok(/href="\/house-rules#rule-/.test(fs.readFileSync(path.join(root, 'lib/rule-modal.js'), 'utf8')), 'modal link');
});

console.log(`${n} passed`);
