#!/usr/bin/env node
//
// The bill window for a bill on a list (Waiting for the floor): it opens with the list's title and latest action in place, keeps the same shape as the unseeded waiting window (the same
// sections, shimmer for the parts still to come), and a bill with no seed still draws the old waiting window. No network.
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = { globalThis: null };
ctx.globalThis = ctx;
ctx.BoardUtil = { escapeHtml: (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') };
ctx.BillSections = { action: ({ textHtml, dateHtml }) => `<div class="act">${textHtml}${dateHtml}</div>` };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../lib/remote-bill.js', import.meta.url), 'utf8'), ctx);
const RB = ctx.RemoteBill;
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

const plain = RB.skeleton('H.R. 5', undefined, 'img');
ok('without a seed the waiting window is as before (shimmer title, no action line)', () => {
  assert.ok(/class="bsk" style="width:90%/.test(plain));
  assert.ok(!plain.includes('class="act"'));
});
ok('with a seed the title and action are real and the other sections are the same shimmer', () => {
  RB.seed('H.R. 5', { title: 'A <b>bill</b>', action: 'Placed on the Union Calendar' });
  const s = RB.skeleton('H.R. 5', undefined, 'img');
  assert.ok(s.includes('A &lt;b&gt;bill&lt;/b&gt;') && s.includes('Placed on the Union Calendar'));
  assert.ok(!/class="bsk" style="width:90%/.test(s));
  for (const part of ['bill-modal-pending', 'SUPPORT', 'COMMITTEE', 'SUMMARY (AUTHORED BY CRS)']) assert.ok(s.includes(part), part);
});
ok('a failure message still shows the message, seeded or not', () => {
  assert.ok(RB.skeleton('H.R. 5', 'Unavailable').includes('Unavailable'));
});
ok('a bad seed is ignored', () => {
  RB.seed('H.R. 6', { title: '' }); RB.seed('H.R. 7', null); RB.seed(null, { title: 'x' });
  assert.ok(!RB.skeleton('H.R. 6', undefined, 'img').includes('class="act"'));
});
console.log(`\n${n} passed`);
