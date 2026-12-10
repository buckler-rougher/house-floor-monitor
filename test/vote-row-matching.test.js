// Vote Series: each row gets the totals of its own roll call only. On 10 Dec 2026 a rule's plain row (HRes 1691, its adoption) showed the previous question's
// "PASSED 212-210", and HRes 1693's row showed another vote's live 317-16 tally.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const a = src.indexOf('const ACTION_QUESTION_PATTERNS');
const b = src.indexOf('// Actions that are a motion ON a bill');
const q = new Function(src.slice(a, b) + '; return questionMatchesAction;')();

const PQ = 'On Ordering the Previous Question';
const ADOPT = 'On Agreeing to the Resolution';
// a rule's plain row (no action) is its adoption, never the previous question on it
assert.strictEqual(q(PQ, null), false);
assert.strictEqual(q(ADOPT, null), true);
assert.strictEqual(q('On Motion to Recommit', null), false);
// the previous question row takes the previous question, not the adoption
assert.strictEqual(q(PQ, 'previous question'), true);
assert.strictEqual(q(ADOPT, 'previous question'), false);
assert.strictEqual(q('On Passage', 'passage'), true);
assert.strictEqual(q('On Motion to Recommit', 'motion to recommit'), true);

// the live-vote rule: a plain H.Res row is active only for the resolution's own adoption question
assert.ok(/plainRuleDuringPQ = !action && hresNum && \(\/previous\\s\+question\/i\.test\(activeQ\) \|\| !\/agree\|resolution\|adopt\|rule\/i\.test\(activeQ\)\)/.test(src), 'plain rule rows are active only on their own adoption question');
assert.ok(/const billMatches = qNorm \? qNorm === billNorm : lNorm === billNorm;/.test(src), 'the question\'s own measure wins over the bill field');
assert.ok(/!billMatches && !qNorm && !lNorm && action === 'previous question'/.test(src), 'a previous question that names a measure only lands on that measure\'s row');
console.log('ok  rows take only their own roll call: previous question vs adoption, and a live tally lands on one row');
