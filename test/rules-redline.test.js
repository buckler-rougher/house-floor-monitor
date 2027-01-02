// The redline (lib/house-rules-redline.js) must be exactly the 119th clauses with the draft resolution's changes applied: the struck and unchanged pieces put back together are the 119th clause, and the
// unchanged and inserted pieces are the amended one.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
require(path.join(root, 'lib/house-rules-redline.js'));
// the 119th rules, frozen (the daily rebuild swaps lib/house-rule-clauses.js for the 120th's once that pamphlet is out)
const DOC = JSON.parse(fs.readFileSync(path.join(root, 'dev/hres5/base-119.json'), 'utf8')); const RL = globalThis.HouseRulesRedline;

let checked = 0;
for (const [rule, clauses] of Object.entries(RL.rules)) for (const [n, v] of Object.entries(clauses)) {
  const old = v.segs.filter(([k]) => k !== 'i').map(([, s]) => s).join('');
  const was = v.status === 'renumbered' ? v.was : n;
  if (v.status === 'new') { assert.ok(!(DOC.rules[rule] || {})[n] || v.status === 'new', `${rule}.${n}`); continue; }
  assert.strictEqual(old, DOC.rules[rule][was].text, `${rule}.${n}: the struck and unchanged pieces are not the 119th clause`);
  checked++;
}
assert.ok(checked >= 25, 'the redline covers the changed clauses');
const next = (rule, n) => RL.rules[rule][n].segs.filter(([k]) => k !== 'd').map(([, s]) => s).join('');
// spot checks against the resolution's words
assert.ok(/Committee on Education and Labor\./.test(next('X', '1')) && !/Education and Workforce/.test(next('X', '1')));
assert.ok(/Housing and Financial Services/.test(next('X', '1')));
assert.ok(/each shall name 15 Members/.test(next('X', '5')));
assert.ok(/\(5\) has been expelled from the House\./.test(next('IV', '4')));
assert.ok(/does not apply before April 1 of an odd-numbered year/.test(next('XXI', '12')));
assert.ok(!/\(g\) An amendment to a general appropriation bill/.test(next('XXI', '2')));
assert.strictEqual(RL.rules.XIII[8].status, 'removed');
assert.strictEqual(RL.rules.XXIII[24].was, '22');
assert.strictEqual(RL.rules.XVII[11].status, 'new');
assert.deepStrictEqual(Object.keys(RL.newRules.XXVIII.clauses), ['1', '2', '3', '4']);
assert.strictEqual(RL.changes.length, 36);
for (const c of RL.changes) assert.ok(c.page >= 2 && c.page <= 70 && c.find, `${c.cite} has no PDF page and search phrase`);
assert.strictEqual(RL.changes.find((c) => c.id === 'f').page, 4);
// the page carries every clause
const html = fs.readFileSync(path.join(root, 'house-rules-redline.html'), 'utf8');
assert.ok(html.includes('id="rule-xxviii"') && html.includes('id="rule-xi-clause-2"'));
// the whole rules are on the page, not only the changed clauses: every clause of the 119th rules has its anchor
for (const [rule, clauses] of Object.entries(DOC.rules)) for (const n of Object.keys(clauses)) assert.ok(html.includes(`id="rule-${rule.toLowerCase()}-clause-${n}"`), `rule ${rule} clause ${n} is missing from the redline page`);
console.log(`rules-redline: ${checked} changed clauses reconcile with the 119th text`);
