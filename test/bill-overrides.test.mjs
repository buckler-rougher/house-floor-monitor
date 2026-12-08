// lib/bill-overrides.mjs: what the admin page may save about a bill (hide it, or set passed, failed, or postponed).
import assert from 'assert';
import { cleanBillOverride } from '../lib/bill-overrides.mjs';
const norm = (x) => String(x == null ? '' : x).toUpperCase().replace(/[.\s]/g, '');
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
ok('hide, with any spelling of the bill number', () => assert.deepStrictEqual(cleanBillOverride({ action: 'set', id: 'H.R. 1234', hidden: true }, norm), { id: 'HR1234', hidden: true }));
ok('a status is passed, failed, or postponed', () => {
  assert.deepStrictEqual(cleanBillOverride({ action: 'set', id: 's 7', status: 'passed' }, norm), { id: 'S7', status: 'passed' });
  assert(cleanBillOverride({ action: 'set', id: 'S. 7', status: 'scheduled' }, norm).error);
  assert(cleanBillOverride({ action: 'set', id: 'S. 7' }, norm).error);
});
ok('clear drops it, and a non-bill or unknown action is refused', () => {
  assert.deepStrictEqual(cleanBillOverride({ action: 'clear', id: 'H.Res. 12' }, norm), { id: 'HRES12', clear: true });
  assert(cleanBillOverride({ action: 'set', id: 'banana', hidden: true }, norm).error);
  assert(cleanBillOverride({ action: 'delete', id: 'HR1' }, norm).error);
});
console.log(`\n${n} passed`);
