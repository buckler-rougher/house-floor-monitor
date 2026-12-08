// The committee filter of Bills This Week (lib/committee-filter.js): the committees in play and their counts, one committee under several spellings, a bill listed twice counted once,
// bills with no committee yet. No network.
const assert = require('assert');
globalThis.BoardUtil = require('../lib/util.js');
require('../lib/committees.js');
const CF = require('../lib/committee-filter.js');

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const bill = (id, ...committees) => ({ id, committees });
const bills = [
  bill('H.R. 1', { name: 'Judiciary', chamber: 'House' }, { name: 'Energy and Commerce', chamber: 'House' }),
  bill('H.R. 2', { name: 'Committee on the Judiciary' }),
  bill('H.R. 3', 'Ways and Means'),
  bill('H.R. 4'),
  { id: 'H.R. 5' },
  bill('H.R. 1', { name: 'Judiciary' }),   // the same bill listed in a second group
];

ok('committees are counted once per bill, the most bills first, ties by name, and spellings are one committee', () => {
  const o = CF.options(bills);
  assert.deepStrictEqual(o.map((x) => [x.key, x.count]), [['judiciary', 2], ['energy and commerce', 1], ['ways and means', 1]]);
});
ok('a bill matches a committee it is in, under any spelling, and no other', () => {
  assert.ok(CF.matches(bills[0], 'judiciary') && CF.matches(bills[0], 'energy and commerce'));
  assert.ok(CF.matches(bills[1], 'judiciary'));
  assert.ok(CF.matches(bills[2], 'ways and means'));
  assert.ok(!CF.matches(bills[2], 'judiciary') && !CF.matches(bills[3], 'judiciary') && !CF.matches(bills[4], 'judiciary'));
});
ok('bills with no committee yet are counted, once each', () => {
  assert.strictEqual(CF.without(bills), 2);
  assert.strictEqual(CF.without([]), 0);
});
ok('nothing at all is no options', () => { assert.deepStrictEqual(CF.options([]), []); assert.deepStrictEqual(CF.options(undefined), []); });
console.log(`\n${n} passed`);
