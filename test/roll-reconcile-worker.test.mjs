#!/usr/bin/env node
//
// The Worker's roll log must record a vote's RESULT from the Clerk's final roll call file, not from the last tally seen while the vote was open.
// 10 December 2026 (PR 112): the previous question on H. Res. 1692 passed 212-211, but a one-vote change came after the timer hit 0:00, the last
// 10-second poll had seen 211-211, and that was saved and shown as FAILED. A saved entry is now provisional until reconcileRollFromClerk replaces it.
// The Clerk is a mock (the roll file is test/clerk-roll-314.xml with its numbers changed). No network.

import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildRollLogEntry, reconcileRollFromClerk } from '../worker.js';

const here = dirname(fileURLToPath(import.meta.url));
const base = readFileSync(join(here, 'clerk-roll-314.xml'), 'utf8');
const clerkFile = (n, yea, nay, notVoting, result) => base
  .replace(/<rollcall-num>\d+</, `<rollcall-num>${n}<`)
  .replace(/<vote-question>[^<]*</, '<vote-question>On Ordering the Previous Question<')
  .replace(/<vote-result>[^<]*</, `<vote-result>${result}<`)
  .replace(/<totals-by-vote>[\s\S]*?<\/totals-by-vote>/, `<totals-by-vote><total-stub>Totals</total-stub><yea-total>${yea}</yea-total><nay-total>${nay}</nay-total><present-total>0</present-total><not-voting-total>${notVoting}</not-voting-total></totals-by-vote>`);

let served = null;                     // what the Clerk answers for roll 500 (null: not posted yet)
globalThis.fetch = async (u) => {
  if (/evs\/\d{4}\/roll500\.xml/.test(String(u)) && served) return new Response(served, { status: 200 });
  return new Response('<html><body>Page not found</body></html>', { status: 200 });
};
const store = new Map();
const env = { HLS_CACHE: { get: async (k) => (store.has(k) ? JSON.parse(store.get(k)) : null), put: async (k, v) => { store.set(k, v); }, delete: async () => {} } };
const saved = async () => { const v = [...store.values()][0]; return v ? JSON.parse(v).entries : []; };

// what the 10-second poll saw at the end of the vote: 211-211
const seen = buildRollLogEntry({ roll_call: { number: '500', question: 'On Ordering the Previous Question', bill: { legisNum: 'H RES 1692' } },
  votes: { counts: { totals: { yeas: 211, nays: 211, present: 0, not_voting: 10 }, blue: { yeas: 0, nays: 209, not_voting: 4 }, red: { yeas: 211, nays: 2, not_voting: 6 } } } });

let n = 0;
const ok = async (name, fn) => { store.clear(); served = null; await fn(); n++; console.log('ok  ' + name); };

await ok('the tally the poll saw is saved as PROVISIONAL, with the tie it saw', async () => {
  assert.strictEqual(seen.provisional, true);
  assert.deepStrictEqual([seen.totals.yeas, seen.totals.nays], [211, 211]);
});

await ok('the 212-211 case: the Clerk\'s file replaces the provisional 211-211, the result is Passed and the entry is final', async () => {
  served = clerkFile(500, 212, 211, 9, 'Passed');
  await reconcileRollFromClerk(seen, env, 1);
  const [e] = await saved();
  assert.deepStrictEqual([e.totals.yeas, e.totals.nays, e.totals.notVoting], [212, 211, 9]);
  assert.strictEqual(e.result, 'Passed');
  assert.strictEqual(e.provisional, false);
  assert.strictEqual(e.roll, '500');
});

await ok('the Clerk has not posted the file yet: nothing is written, the entry stays as it was (provisional)', async () => {
  served = null;
  await reconcileRollFromClerk(seen, env, 1);
  assert.deepStrictEqual(await saved(), []);
});

await ok('a Clerk file for a different roll number is not taken', async () => {
  served = clerkFile(499, 300, 100, 0, 'Passed');
  await reconcileRollFromClerk(seen, env, 1);
  assert.deepStrictEqual(await saved(), []);
});

await ok('a Clerk file with no result yet is not taken', async () => {
  served = clerkFile(500, 212, 211, 9, '');
  await reconcileRollFromClerk(seen, env, 1);
  assert.deepStrictEqual(await saved(), []);
});

console.log(`${n} passed`);
process.exit(0);   // reconcileRollFromClerk's retry timer must not keep the test alive
