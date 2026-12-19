#!/usr/bin/env node
//
// A measure listed under a rule AND under suspension (the NDAA, 16 December 2026: the suspension vote failed and is being tried again). The Clerk keys outcomes to the bill, so both
// entries read "vote requested"; the request is the suspension's. Pinned: the rule entry goes back to scheduled, the suspension entry keeps the request, and a bill listed once is untouched.

import assert from 'node:assert';
import '../lib/bill-id.js';
import { suspensionOwnsVoteRequest } from '../worker.js';

const card = (id, status) => ({ id, status, latestAction: 'Recorded vote requested; postponed', considered: true, actionSource: 'proceedings', actionSourceUrl: 'u' });
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

ok('listed under both: the suspension keeps the request, the rule entry is scheduled again', () => {
  const rule = [card('H.R. 8070', 'roll-call')], susp = [card('H.R. 8070', 'roll-call')];
  suspensionOwnsVoteRequest(rule, susp);
  assert.strictEqual(rule[0].status, 'scheduled');
  assert.strictEqual(rule[0].considered, false);
  assert.strictEqual(rule[0].actionSource, null);
  assert.strictEqual(susp[0].status, 'roll-call');
});
ok('listed only under a rule: its request stays', () => {
  const rule = [card('H.R. 1', 'roll-call')];
  suspensionOwnsVoteRequest(rule, [card('H.R. 2', 'roll-call')]);
  assert.strictEqual(rule[0].status, 'roll-call');
});
ok('a passed rule entry is left alone', () => {
  const rule = [card('H.R. 8070', 'passed')];
  suspensionOwnsVoteRequest(rule, [card('H.R. 8070', 'roll-call')]);
  assert.strictEqual(rule[0].status, 'passed');
});
console.log(`\n${n} passed`);
