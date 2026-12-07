#!/usr/bin/env node
//
// Measures added to the schedule by hand (lib/manual-bills.mjs): an entry becomes a schedule row only for its own week and section, a measure the schedule already lists is not
// added twice, and an entry with no id or title is ignored. No network.

import assert from 'node:assert';
import { manualRows } from '../lib/manual-bills.mjs';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const list = [
  { week: '2026-12-07', section: 'rule', id: 'S. 4668', title: 'Protect College Sports Act of 2026' },
  { week: '2026-12-14', section: 'rule', id: 'H.R. 1', title: 'Next week' },
  { week: '2026-12-07', section: 'suspension', id: 'H.R. 2', title: 'Under suspension' },
  { week: '2026-12-07', section: 'rule', id: '', title: 'No id' },
  { week: '2026-12-07', section: 'rule', id: 'H.R. 3', title: '' },
];
const none = () => false;

ok('an entry becomes a row the schedule reader understands, for its week and section only', () => {
  const rows = manualRows(list, '2026-12-07', 'rule', none);
  assert.strictEqual(rows, '<tr class="floorItem"><td class="legisNum">S. 4668</td><td class="floorText">Protect College Sports Act of 2026</td></tr>');
});
ok('another week, or another section, gets nothing from it', () => {
  assert.strictEqual(manualRows(list, '2026-12-21', 'rule', none), '');
  assert.strictEqual(manualRows(list, '2026-12-07', 'may', none), '');
  assert.ok(manualRows(list, '2026-12-07', 'suspension', none).includes('H.R. 2'));
});
ok('a measure the schedule already lists is not added again', () => {
  assert.strictEqual(manualRows(list, '2026-12-07', 'rule', (id) => id === 'S. 4668'), '');
});
ok('markup in an entry cannot become markup in the row', () => {
  const rows = manualRows([{ week: 'w', section: 'rule', id: 'S. 1', title: 'A <b>bold</b> act' }], 'w', 'rule', none);
  assert.ok(!rows.includes('<b>'));
});
console.log(`\n${n} passed`);
