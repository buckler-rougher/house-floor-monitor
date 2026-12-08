// lib/panel-notices-store.mjs and lib/panel-notices.js: what the admin page may save as a panel notice, and which ones a site shows.
import assert from 'assert';
import { createRequire } from 'module';
import { cleanPanelNotice } from '../lib/panel-notices-store.mjs';
const P = createRequire(import.meta.url)('../lib/panel-notices.js');
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
ok('a notice is kept with its text trimmed and the day', () => assert.deepStrictEqual(cleanPanelNotice({ action: 'set', key: 'house:bills', text: '  Votes   at 6:30 <b> ' }, '2026-12-08'), { key: 'house:bills', text: 'Votes at 6:30 b', at: '2026-12-08' }));
ok('the key must be a site and a panel id, and the text is 1 to 240 characters', () => {
  for (const key of ['bills', 'mars:bills', 'house:', 'house:Bad Id']) assert(cleanPanelNotice({ action: 'set', key, text: 'x' }, 'd').error, key);
  assert(cleanPanelNotice({ action: 'set', key: 'senate:nominations', text: '' }, 'd').error);
  assert(cleanPanelNotice({ action: 'set', key: 'senate:nominations', text: 'x'.repeat(241) }, 'd').error);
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
console.log(`\n${n} passed`);
