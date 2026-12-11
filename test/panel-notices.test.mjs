// lib/panel-notices-store.mjs and lib/panel-notices.js: what the admin page may save as a panel notice, and which ones a site shows.
import assert from 'assert';
import { createRequire } from 'module';
import { cleanPanelNotice } from '../lib/panel-notices-store.mjs';
const P = createRequire(import.meta.url)('../lib/panel-notices.js');
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
ok('a notice is kept with its text trimmed and the day', () => assert.deepStrictEqual(cleanPanelNotice({ action: 'set', key: 'house:bills', text: '  Votes   at 6:30 <b> ' }, '2026-12-08'), { key: 'house:bills', text: 'Votes at 6:30 b', from: null, to: null, at: '2026-12-08' }));
ok('the key must be a site and a panel id, and the text is not empty', () => {
  for (const key of ['bills', 'mars:bills', 'house:', 'house:Bad Id']) assert(cleanPanelNotice({ action: 'set', key, text: 'x' }, 'd').error, key);
  assert(cleanPanelNotice({ action: 'set', key: 'senate:nominations', text: '' }, 'd').error);
  assert(!cleanPanelNotice({ action: 'set', key: 'senate:nominations', text: 'x'.repeat(2000) }, 'd').error, 'long text is fine');
});
ok('clear drops it, and an unknown action is refused', () => {
  assert.deepStrictEqual(cleanPanelNotice({ action: 'clear', key: 'senate:pipeline' }, 'd'), { key: 'senate:pipeline', clear: true });
  assert(cleanPanelNotice({ action: 'nope', key: 'house:bills' }, 'd').error);
});
ok('a site shows only its own notices, by panel id', () => {
  const all = { 'house:bills': { text: 'A' }, 'senate:bills': { text: 'B' }, 'house:pipeline': { text: '' } };
  assert.deepStrictEqual(P.forBoard(all, 'house'), { bills: 'A' });
  assert.deepStrictEqual(P.forBoard(all, 'senate'), { bills: 'B' });
});
ok('optional start and end days: checked, in order, and a notice shows only between them', () => {
  const set = (o) => cleanPanelNotice({ action: 'set', key: 'house:bills', text: 'x', ...o }, 'd');
  assert.deepStrictEqual([set({ from: '2026-12-14', to: '2026-12-18' }).from, set({ from: '2026-12-14', to: '2026-12-18' }).to], ['2026-12-14', '2026-12-18']);
  assert(set({ from: '12/14' }).error && set({ from: '2026-12-18', to: '2026-12-14' }).error);
  const n1 = { 'house:bills': { text: 'A', from: '2026-12-14', to: '2026-12-18' }, 'house:pipeline': { text: 'B', to: '2026-12-10' }, 'house:twitter': { text: 'C', from: '2026-12-20' }, 'house:absentee': { text: 'D' } };
  assert.deepStrictEqual(Object.keys(P.forBoard(n1, 'house', '2026-12-15')).sort(), ['absentee', 'bills']);
  assert.deepStrictEqual(Object.keys(P.forBoard(n1, 'house', '2026-12-18')).sort(), ['absentee', 'bills']);
  assert.deepStrictEqual(Object.keys(P.forBoard(n1, 'house', '2026-12-09')).sort(), ['absentee', 'pipeline']);
  assert.deepStrictEqual(Object.keys(P.forBoard(n1, 'house', '2026-12-21')).sort(), ['absentee', 'twitter']);
});
console.log(`\n${n} passed`);
