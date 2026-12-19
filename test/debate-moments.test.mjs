#!/usr/bin/env node
//
// 15 December 2026: three debates began on the floor (H. Res. 1698 at 12:45 PM, H. Res. 1699 at 1:21 PM, H. Res. 1696 at 1:56 PM Eastern), but the page showed "Watch the debate" for only one,
// H. Res. 1696, which the schedule lists under suspension. The Worker had all three. The other two are special rules, which the page draws from its rule map and not from the bill lists,
// and the rule's record had no `debateAt`. Pinned here: the Worker reads all three from the Clerk's real page for that day (test/debate-2026-12-15/floor-actions.html, saved as served), and the
// page gives a rule the debate time its row in the bill lists carries, wherever that row sits.

import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { extractBillStatusesFromProceedings } from '../worker.js';

const require = createRequire(import.meta.url);
const { source, extractFunction, extractConst } = require('./helpers/app-source.js');
const here = dirname(fileURLToPath(import.meta.url));
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

const page = readFileSync(join(here, 'debate-2026-12-15', 'floor-actions.html'), 'utf8');
const { moments } = extractBillStatusesFromProceedings(page, 'https://clerk.house.gov/FloorSummary/ViewFloorActions?date=12%2F15%2F2026');

ok('the Worker reads all three debates from the Clerk\'s page, at the minute each began (Eastern, UTC-5)', () => {
  assert.deepStrictEqual(Object.keys(moments).sort(), ['H.Res. 1696', 'H.Res. 1698', 'H.Res. 1699']);
  assert.strictEqual(moments['H.Res. 1698'].debateAt, '2026-12-15T17:45:50.000Z');
  assert.strictEqual(moments['H.Res. 1699'].debateAt, '2026-12-15T18:21:45.000Z');
  assert.strictEqual(moments['H.Res. 1696'].debateAt, '2026-12-15T18:56:37.000Z');
});

ok('Morning-Hour Debate is not a bill\'s debate', () => {
  assert.ok(!Object.keys(moments).some((k) => /morning/i.test(k)));
});

require('../lib/bill-id.js');
const BillId = globalThis.BillId;
const lib = new Function('BillId', 'billsData', `
  const BILL_GROUPS = ['ruleBills', 'suspensionBills', 'mayBeConsideredBills', 'alsoOnFloorBills'];
  ${extractFunction('normalizeBillIdForRules')}
  ${extractFunction('debateAtFromBills')}
  return debateAtFromBills;`);
const billsData = {
  ruleBills: [{ id: 'H.R. 11244' }],
  suspensionBills: [{ id: 'H. Res. 1696', debateAt: moments['H.Res. 1696'].debateAt }],
  mayBeConsideredBills: [
    { id: 'H. Res. 1698', debateAt: moments['H.Res. 1698'].debateAt },
    { id: 'H. Res. 1699', debateAt: moments['H.Res. 1699'].debateAt },
    { id: 'H. Res. 1700', debateAt: null },
  ],
  alsoOnFloorBills: [],
};
const debateAtFromBills = lib(BillId, billsData);

ok('a rule gets its debate time from the bill lists whichever list holds it, however the id is spaced', () => {
  assert.strictEqual(debateAtFromBills('H.Res. 1698'), '2026-12-15T17:45:50.000Z');
  assert.strictEqual(debateAtFromBills('H. Res. 1699'), '2026-12-15T18:21:45.000Z');
  assert.strictEqual(debateAtFromBills('H.Res. 1696'), '2026-12-15T18:56:37.000Z');
});

ok('a rule whose debate has not begun, or that no list names, gets none', () => {
  assert.strictEqual(debateAtFromBills('H.Res. 1700'), null);
  assert.strictEqual(debateAtFromBills('H.Res. 1701'), null);
});

ok('the rule record the page builds carries it', () => {
  assert.ok(/scheduledRule: !!rule\.fromSchedule,[^\n]*\n\s*debateAt: debateAtFromBills\(rule\.hres\)/.test(source), 'the rule\'s billDataMap entry must set debateAt');
});

console.log(`\n${n} passed`);
