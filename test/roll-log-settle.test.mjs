// Replay of the vote that closed 211-211 on the site and 212-211 in the end (H Res 1692, previous question, 10 Dec 2026): the roll-log entry must be DomeWatch's
// last tally for the roll once it stops moving after the vote closes, not the last tally seen while the vote was open.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'worker.js'), 'utf8');
const a = src.indexOf('function buildRollLogEntry');
const b = src.indexOf('// Write a single roll-log entry');
const buildSrc = src.slice(a, b);
const m = src.indexOf('  async trackRollLogTransition(data) {');
const e = src.indexOf('  // Polls low-frequency data sources once per interval');
const methodSrc = src.slice(m, e).replace('async trackRollLogTransition', 'async function trackRollLogTransition');

const written = [];
const factory = new Function('writeRollLogEntry', buildSrc + '\n' + methodSrc + '\nreturn { trackRollLogTransition, buildRollLogEntry };');
const { trackRollLogTransition } = factory(async (entry) => { written.push(entry); });
const self = { env: {}, _lastActiveRollSnapshot: null };
const track = (d) => trackRollLogTransition.call(self, d);

const tick = (status, yeas, nays, roll = 77) => ({
  now: { value: status }, roll_call: { number: roll, question: 'On Ordering the Previous Question', bill: { legisNum: 'H RES 1692' } },
  votes: { counts: { totals: { yeas, nays, present: 0, not_voting: 10 }, blue: { yeas: 0, nays: 200, not_voting: 4 }, red: { yeas: yeas, nays: 11, not_voting: 6 } } },
});

// the vote is open and reaches 211-211 as the clock hits 0:00 (polls every 10 seconds)
await track(tick('vote', 205, 207));
await track(tick('vote', 211, 211));
assert.strictEqual(written.length, 0, 'nothing is saved while the vote is open');
// the vote closes; DomeWatch's feed then shows 212-211 (the last vote came in after the clock)
await track(tick('house_in_session', 212, 211));
assert.strictEqual(written.length, 0, 'a tally that just moved is not settled yet');
await track(tick('house_in_session', 212, 211));
assert.strictEqual(written.length, 0, 'one quiet poll is not enough');
await track(tick('house_in_session', 212, 211));
assert.strictEqual(written.length, 1, 'two quiet polls settle it');
assert.strictEqual(written[0].totals.yeas, 212);
assert.strictEqual(written[0].totals.nays, 211);
assert.strictEqual(written[0].provisional, false);
assert.strictEqual(self._lastActiveRollSnapshot, null);

// a normal vote that does not move after it closes also settles, with its own totals
await track(tick('vote', 300, 100, 78));
await track(tick('house_in_session', 300, 100, 78));
await track(tick('house_in_session', 300, 100, 78));
await track(tick('house_in_session', 300, 100, 78));
assert.strictEqual(written.length, 2);
assert.strictEqual(written[1].roll, 78);
assert.strictEqual(written[1].totals.yeas, 300);

// the next roll opening right away saves the previous one with the last tally seen
await track(tick('vote', 220, 200, 79));
await track(tick('vote', 10, 0, 80));
assert.strictEqual(written.length, 3);
assert.strictEqual(written[2].roll, 79);
// when the Clerk's proceedings already gave the roll's tally, the settled entry takes it (the House's own count decides Yeas and Nays)
self._clerkTallies = { 81: { roll: '81', yeas: 212, nays: 211, result: 'Agreed to' } };
await track(tick('vote', 211, 211, 81));
await track(tick('house_in_session', 211, 211, 81));
await track(tick('house_in_session', 211, 211, 81));
await track(tick('house_in_session', 211, 211, 81));
const last = written[written.length - 1];
assert.strictEqual(last.roll, 81);
assert.deepStrictEqual([last.totals.yeas, last.totals.nays, last.tallySource], [212, 211, 'clerk-proceedings']);
console.log('ok  roll log: a vote that moves after the clock hits 0:00 is saved with its settled tally (212-211, not 211-211)');
