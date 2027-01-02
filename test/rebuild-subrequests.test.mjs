#!/usr/bin/env node
//
// A Worker run may make 50 subrequests. On 02 January 2027 a change made the bills rebuild read one bulk file per cached bill: the run went over, the build failed, and no panel loaded. Two guards:
// the cached-bill branch of the rebuild (the one that runs for every bill on every rebuild) must make no bulk reads at all, and a cold /api/pipeline must make only a handful of requests however many
// bills the snapshot holds. No network.
import assert from 'node:assert';
import fs from 'node:fs';
import worker from '../worker.js';

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

await ok('the rebuild\'s cached-bill branch reads no bulk file (a download for each bill goes over the 50-request limit)', () => {
  const src = fs.readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
  const a = src.indexOf('async function _fetchBills');
  const from = src.indexOf('if (enrichCached) {', a);
  const to = src.indexOf('} else {', from);
  assert.ok(a > 0 && from > a && to > from, 'the branch was not found: update this test with the code');
  const branch = src.slice(from, to);
  assert.ok(!/readBulkBasics\(|basicsEnrichment\(|releases\/download/.test(branch), 'the cached-bill branch reads a bulk file');
});

await ok('a cold /api/pipeline makes a handful of requests, however many bills the snapshot holds', async () => {
  const bills = {};
  for (let i = 1; i <= 3000; i++) bills[`hr:${i}`] = { t: 'HR', n: String(i), ti: `Bill ${i}`, d: '2026-11-01', a: 'Placed on the Union Calendar, Calendar No. ' + i + '.', u: '2026-11-01' };
  let fetched = 0;
  globalThis.fetch = async (u) => { fetched++; if (String(u).includes('/releases/download/pipeline-data/')) return new Response(JSON.stringify({ congress: 119, at: new Date().toISOString(), bills }), { status: 200 }); return new Response('{}', { status: 200 }); };
  const store = new Map();
  const env = { CONGRESS_API_KEY: 'k', HLS_CACHE: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); }, delete: async () => {}, list: async () => ({ keys: [] }) } };
  const r = await worker.fetch(new Request('https://api.evanhollander.org/house-floor/api/pipeline?board=house'), env);
  assert.strictEqual(r.status, 200);
  assert.ok(fetched <= 4, `${fetched} requests`);
});

console.log(`\n${n} passed`);
process.exit(0);
