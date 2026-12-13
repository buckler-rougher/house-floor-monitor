// lib/bill-overrides.mjs: what the admin page may save about a bill (hide it, or set passed, failed, or postponed).
import assert from 'assert';
import { cleanBillOverride, applyBillChange, applyPipelineOverrides } from '../lib/bill-overrides.mjs';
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
ok('a place and a title are checked', () => {
  assert.deepStrictEqual(cleanBillOverride({ action: 'set', id: 'HR 5', place: 'house:from' }, norm), { id: 'HR5', place: 'house:from' });
  assert(cleanBillOverride({ action: 'set', id: 'HR 5', place: 'moon' }, norm).error);
  assert.deepStrictEqual(cleanBillOverride({ action: 'set', id: 'HR 5', title: '  A  title ' }, norm), { id: 'HR5', title: 'A title' });
  assert(cleanBillOverride({ action: 'set', id: 'HR 5', title: '  ' }, norm).error);
  assert.deepStrictEqual(cleanBillOverride({ action: 'clear', id: 'HR 5', field: 'title' }, norm), { id: 'HR5', clear: true, field: 'title' });
});
ok('changes merge: hide and status replace each other, place and title stay', () => {
  let e = applyBillChange(null, { id: 'HR5', title: 'T' }, '2026-12-13');
  e = applyBillChange(e, { id: 'HR5', hidden: true }, '2026-12-13');
  e = applyBillChange(e, { id: 'HR5', status: 'passed' }, '2026-12-13');
  assert.deepStrictEqual(e, { title: 'T', status: 'passed', at: '2026-12-13' });
  assert.strictEqual(applyBillChange(e, { id: 'HR5', clear: true, field: 'title' }, 'x').title, undefined);
  assert.strictEqual(applyBillChange({ title: 'T' }, { id: 'HR5', clear: true, field: 'title' }, 'x'), null);
  assert.strictEqual(applyBillChange(e, { id: 'HR5', clear: true }, 'x'), null);
});
ok('Waiting for the floor: hide, move, retitle, and place a bill the panel does not hold', () => {
  const cols = { calendar: [{ id: 'H.R. 1', ti: 'One', tag: null }, { id: 'H.R. 2', ti: 'Two', tag: null }], from: [{ id: 'S. 3', ti: 'Three', tag: 'senate-bill' }] };
  const map = { HR1: { hidden: true }, HR2: { place: 'house:from', title: 'Two, fixed' }, S3: { place: 'off' }, HR9: { place: 'house:calendar', rec: { t: 'HR', n: '9', ti: 'Nine', d: '2026-12-01', a: 'Placed' } }, S8: { place: 'senate:calendar', rec: { t: 'S', n: '8', ti: 'Eight', a: '' } } };
  const out = applyPipelineOverrides(cols, 'house', map, norm);
  assert.deepStrictEqual(out.calendar.map((b) => b.id), ['H.R. 9']);
  assert.deepStrictEqual(out.from.map((b) => [b.id, b.ti]), [['H.R. 2', 'Two, fixed']]);
  const sen = applyPipelineOverrides({ calendar: [], from: [] }, 'senate', map, norm);
  assert.deepStrictEqual(sen.calendar.map((b) => b.id), ['S. 8']);
  assert.strictEqual(applyPipelineOverrides(cols, 'house', {}, norm), cols);
});
console.log(`\n${n} passed`);
