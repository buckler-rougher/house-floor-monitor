#!/usr/bin/env node
//
// lib/bill-record.js: the bill window's Congressional Record section. A bill is found by its type and number; the debate lists who spoke; statements are marked as not spoken; a bill with
// neither gets no section at all (and so no heading over nothing).

const assert = require('assert');
require('../lib/crec-index.js');
const BR = require('../lib/bill-record.js');
globalThis.CrecIndex = require('../lib/crec-index.js');

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const names = new Map([['S001195', 'Smith (MO)'], ['D000617', 'DelBene (WA)'], ['W000798', 'Walberg (MI)']]);

ok('the key is the type and the number, however the bill is written', () => {
  assert.strictEqual(BR.key('H.R. 3514'), 'HR3514');
  assert.strictEqual(BR.key('H. Res. 1665'), 'HRES1665');
  assert.strictEqual(BR.key('S. 4394'), 'S4394');
});
ok('a debate names who spoke and links the Record, with a way to read it here', () => {
  const h = BR.html({ d: [['2026-12-02', 'CREC-2026-12-02-pt1-PgH6489-2', "IMPROVING SENIORS' TIMELY ACCESS", 'H6489', ['S001195', 'D000617']]], s: [] }, { names });
  assert.ok(h.includes('DEBATE (CONGRESSIONAL RECORD)'));
  assert.ok(h.includes('2 Members spoke') && h.includes('Smith (MO)') && h.includes('DelBene (WA)'));
  assert.ok(h.includes('https://www.govinfo.gov/content/pkg/CREC-2026-12-02/html/CREC-2026-12-02-pt1-PgH6489-2.htm'));
  assert.ok(h.includes('data-rec-read'));
  assert.ok(!h.includes('SUBMITTED FOR THE RECORD'));
});
ok('printed statements are labelled as not spoken, with who submitted them', () => {
  const h = BR.html({ d: [], s: [['2026-12-01', 'CREC-2026-12-01-pt1-PgE1298', 'COST ESTIMATE OF H.R. 6502, COLLEGE FINANCIAL AID CLARITY ACT OF 2025', 'E1298', ['W000798']]] }, { names });
  assert.ok(h.includes('SUBMITTED FOR THE RECORD') && h.includes('Not spoken on the floor'));
  assert.ok(h.includes('Cost Estimate of H.R. 6502, College Financial Aid Clarity Act of 2025'));
  assert.ok(h.includes('Walberg (MI)'));
  assert.ok(!h.includes('DEBATE (CONGRESSIONAL RECORD)'));
});
ok('a bill with neither has no section, and text from the Record is escaped', () => {
  assert.strictEqual(BR.html(undefined, { names }), '');
  assert.strictEqual(BR.html({ d: [], s: [] }, { names }), '');
  const h = BR.html({ d: [], s: [['2026-12-01', 'CREC-2026-12-01-pt1-PgE1', '<IMG SRC=X>', 'E1', []]] }, { names });
  assert.ok(!h.includes('<IMG') && !h.includes('<img'));
});
console.log(`\n${n} passed`);
