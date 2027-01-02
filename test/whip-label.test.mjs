// lib/whip-label.js and lib/whip-label-store.mjs: which name the whip goes by, when it changes, and what /admin may save.
import assert from 'assert';
import { createRequire } from 'module';
import { readSetting, cleanWhipLabel } from '../lib/whip-label-store.mjs';
const W = createRequire(import.meta.url)('../lib/whip-label.js');
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const noon = Date.parse('2027-01-03T17:00:00Z');   // 12 noon EST
ok('Automatic: Democratic Whip until 12 noon EST on 03 January 2027, Majority Leader from that moment', () => {
  assert.strictEqual(W.resolve({ mode: 'auto' }, noon - 1), 'democratic');
  assert.strictEqual(W.resolve({ mode: 'auto' }, noon), 'majority');
  assert.strictEqual(W.resolve(null, noon - 1000), 'democratic');
  assert.strictEqual(W.resolve(undefined, noon + 86400e3), 'majority');
});
ok('the kill switch forces the old wording after the date, and Majority Leader can be forced early', () => {
  assert.strictEqual(W.resolve({ mode: 'democratic' }, noon + 1e9), 'democratic');
  assert.strictEqual(W.resolve({ mode: 'majority' }, noon - 1e9), 'majority');
});
ok('a switch time replaces the date (for trying it on staging); a bad one falls back to the date', () => {
  const t = Date.parse('2026-12-31T15:00:00Z');
  assert.strictEqual(W.resolve({ mode: 'auto', switchAt: '2026-12-31T14:00:00Z' }, t), 'majority');
  assert.strictEqual(W.resolve({ mode: 'auto', switchAt: '2026-12-31T16:00:00Z' }, t), 'democratic');
  assert.strictEqual(W.resolve({ mode: 'auto', switchAt: 'nonsense' }, noon - 1), 'democratic');
});
ok('the page follows the server clock: a fast or slow page clock does not move the switch', () => {
  const real = Date.now; const st = W._state;
  try {
    Date.now = () => noon - 5000 + 90000;   // this page's clock is 90 seconds fast
    W.set({ mode: 'auto', switchAt: null }, noon - 5000, Date.now(), Date.now());   // the server says it is five seconds before noon
    assert.strictEqual(W.current(), 'democratic');
    Date.now = () => noon + 1000 + 90000;
    W.set(null, noon + 1000, Date.now(), Date.now());
    assert.strictEqual(W.current(), 'majority');
  } finally { Date.now = real; st.offset = 0; st.which = null; clearTimeout(st.timer); st.setting = { mode: 'auto', switchAt: null }; }
});
ok('a change calls the listeners once, and the kill switch changes it back', () => {
  const real = Date.now; const st = W._state; const seen = [];
  W.onChange((w) => seen.push(w));
  try {
    Date.now = () => noon + 5;
    W.set({ mode: 'auto' }, noon + 5, noon + 5, noon + 5);
    W.set({ mode: 'auto' }, noon + 5, noon + 5, noon + 5);
    W.set({ mode: 'democratic' }, noon + 5, noon + 5, noon + 5);
    assert.deepStrictEqual(seen, ['majority', 'democratic']);
  } finally { Date.now = real; st.offset = 0; st.which = null; clearTimeout(st.timer); st.setting = { mode: 'auto', switchAt: null }; st.subs.length = 0; }
});
ok('the wording: both names, in each size', () => {
  assert.deepStrictEqual(W.LABELS.leader, { name: 'Majority Leader', short: 'Majority Leader', upper: 'MAJORITY LEADER', upperShort: 'MAJORITY LEADER' });
  assert.deepStrictEqual(W.LABELS.whip, { name: 'Majority Whip', short: 'Majority Whip', upper: 'MAJORITY WHIP', upperShort: 'MAJORITY WHIP' });
  assert.strictEqual(W.keyOf('majority', { title: 'whip' }), 'whip');
  assert.strictEqual(W.keyOf('majority', {}), 'leader');
  assert.strictEqual(W.keyOf('democratic', { title: 'whip' }), 'democratic');
  assert.deepStrictEqual(W.LABELS.democratic, { name: 'Democratic Whip', short: 'Dem Whip', upper: 'DEMOCRATIC WHIP', upperShort: 'DEM WHIP' });
  assert.strictEqual(W.fill('We republish {name} notices', 'majority', {}), 'We republish Majority Leader notices');
});
ok('a saved setting is read safely: anything unreadable is Automatic', () => {
  for (const bad of [null, '', 'x', '{"mode":"nope"}', 5]) assert.deepStrictEqual(readSetting(bad), { mode: 'auto', switchAt: null, title: 'leader' });
  assert.deepStrictEqual(readSetting('{"mode":"democratic","switchAt":"2027-01-03T17:00:00.000Z","title":"whip"}'), { mode: 'democratic', switchAt: '2027-01-03T17:00:00.000Z', title: 'whip' });
  assert.deepStrictEqual(readSetting({ mode: 'majority', switchAt: 'junk' }), { mode: 'majority', switchAt: null, title: 'leader' });
});
ok('/admin saves a mode and an optional switch time with a zone', () => {
  assert.deepStrictEqual(cleanWhipLabel({ mode: 'auto', switchAt: '2027-01-03T12:00:00-05:00' }, 'T'), { mode: 'auto', switchAt: '2027-01-03T17:00:00.000Z', title: 'leader', at: 'T' });
  assert.deepStrictEqual(cleanWhipLabel({ mode: 'democratic' }, 'T'), { mode: 'democratic', switchAt: null, title: 'leader', at: 'T' });
  assert(cleanWhipLabel({ mode: 'both' }, 'T').error);
  assert.strictEqual(cleanWhipLabel({ mode: 'auto', title: 'whip' }, 'T').title, 'whip');
  assert(cleanWhipLabel({ mode: 'auto', title: 'king' }, 'T').error);
  assert(cleanWhipLabel({ mode: 'auto', switchAt: '2027-01-03T12:00' }, 'T').error, 'a time with no zone is refused');
});
console.log(`\nwhip-label: ${n} passed`);
