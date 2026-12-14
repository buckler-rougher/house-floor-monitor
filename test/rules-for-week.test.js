// Which special rules may govern a bill this week (BillId.rulesForWeek). A bill that is up again (S 4668) must not pick up last week's rule, failed or adopted,
// while a bill reattached to a newer rule across weeks still resolves to the newer one (the number sort in applyBillsData).
const test = require('node:test'); const assert = require('node:assert');
require('../lib/bill-id.js');
const { rulesForWeek } = globalThis.BillId;
const r = (n, s, bills) => ({ hresNum: String(n), hres: `H.Res. ${n}`, ruleStatus: s, bills });
const all = [r(1691, 'passed', ['S4668', 'HR1']), r(1692, 'failed', ['S4668']), r(1700, 'filed', ['S4668'])];

test('only the rules the schedule names this week attach', () => {
  assert.deepEqual(rulesForWeek(all, ['H. Res. 1700', 'S. 4668']).map((x) => x.hresNum), ['1700']);
});
test('a failed rule the schedule names this week keeps its status', () => {
  assert.deepEqual(rulesForWeek(all, ['H. Res. 1692']).map((x) => x.ruleStatus), ['failed']);
});
test('schedule names no rule: only pending rules, never an adopted or failed earlier one', () => {
  assert.deepEqual(rulesForWeek(all, ['H.R. 5', 'S. 4668']).map((x) => x.hresNum), ['1700']);
  assert.deepEqual(rulesForWeek(all, []).map((x) => x.hresNum), ['1700']);
});
test('both spellings of the id match', () => {
  assert.equal(rulesForWeek(all, ['H.Res. 1691']).length, 1);
  assert.equal(rulesForWeek(all, ['H RES 1691']).length, 1);
});
