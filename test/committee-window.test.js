// The committee window (lib/committee-window.js): committees are built from each Member's assignments, with the chair, the ranking Member, the party split, and subcommittees.
// No network.
const assert = require('assert');
globalThis.BoardUtil = require('../lib/util.js');
globalThis.Members = { committeeData: {
  COMMITTEES: { JU00: 'Judiciary', AG00: 'Agriculture', ZZ00: 'Empty' },
  SUBS: { JU03: 'Courts, Intellectual Property, Artificial Intelligence, and the Internet' },
  eventKey: () => '', codeFor: () => '',
} };
const CW = require('../lib/committee-window.js');
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const p = (id, last, party, committees, subcommittees = []) => ({ id, first: 'A', last, party, state: 'XX', district: '', committees, subcommittees });
const people = [
  p('A1', 'Zed', 'R', [{ code: 'JU00', rank: 2, lead: '' }], [{ code: 'JU03', rank: 2, lead: '' }]),
  p('A2', 'Boss', 'R', [{ code: 'JU00', rank: 1, lead: 'Chairman' }], [{ code: 'JU03', rank: 1, lead: 'Chair' }]),
  p('A3', 'Rank', 'D', [{ code: 'JU00', rank: 1, lead: '' }]),
  p('A4', 'Mid', 'D', [{ code: 'JU00', rank: 2, lead: '' }, { code: 'AG00', rank: 1, lead: '' }]),
];
const built = CW.build(people);

ok('only committees with Members are kept', () => { assert.deepStrictEqual([...built.keys()].sort(), ['AG00', 'JU00']); });
ok('the chair and the ranking Member are found by their leadership, and lead the member list', () => {
  const t = built.get('JU00');
  assert.strictEqual(t.chair.last, 'Boss'); assert.strictEqual(t.ranking.last, 'Rank');
  assert.deepStrictEqual(t.members.map((m) => m.last), ['Boss', 'Rank', 'Mid', 'Zed']);
});
ok('the majority is the chair’s party and the split is counted', () => {
  const t = built.get('JU00');
  assert.strictEqual(t.majority, 'R'); assert.deepStrictEqual(t.count, { D: 2, R: 2, other: 0 });
});
ok('subcommittees are grouped under their committee with their own chair', () => {
  const s = built.get('JU00').subList;
  assert.strictEqual(s.length, 1); assert.strictEqual(s[0].chair.last, 'Boss'); assert.strictEqual(s[0].members.length, 2);
});
ok('a committee with no leadership listed has no chair and no majority', () => {
  const t = built.get('AG00'); assert.strictEqual(t.chair, null); assert.strictEqual(t.majority, null);
});
ok('kinds: standing, select, joint', () => { assert.strictEqual(CW._test.KIND('JU00'), 'standing'); assert.strictEqual(CW._test.KIND('IG00'), 'select'); assert.strictEqual(CW._test.KIND('JL00'), 'joint'); });
console.log(`${n} passed`);
