#!/usr/bin/env node
//
// Every Congress.gov request goes through cgFetch (worker.js): it keeps the quota headers for /admin, pauses on a 429 instead of sending the same requests again, and below a reserve keeps
// only the calls a reader is waiting on. No network.
import assert from 'node:assert';
import worker from '../worker.js';

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let sent = [], mode = 'fine', remaining = 4000;
globalThis.fetch = async (u) => {
  u = String(u);
  if (!u.includes('api.congress.gov')) return new Response('', { status: 404 });
  sent.push(u.replace(/api_key=[^&]*/, 'api_key=X'));
  const headers = { 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': String(remaining) };
  if (mode === '429') return new Response('{"error":"over"}', { status: 429, headers });
  return new Response(JSON.stringify({ bills: [], pagination: { count: 0 }, bill: { title: 'T' } }), { status: 200, headers });
};
const store = new Map();
const kv = { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); }, delete: async () => {}, list: async () => ({ keys: [] }) };
const env = { CONGRESS_API_KEY: 'k', HLS_CACHE: kv, STAGING: '1' };
const call = async (path) => worker.fetch(new Request('https://api.evanhollander.org/house-floor' + path), env);
const quota = async () => (await (await call('/api/admin/congress-quota')).json());
const realNow = Date.now; let t = realNow(); Date.now = () => t;
const minutes = (m) => { t += m * 60_000; };

await ok('the limit and what is left are read from the answer\'s headers', async () => {
  await call('/api/pipeline?board=house');
  const q = await quota();
  assert.strictEqual(q.remaining, 4000); assert.strictEqual(q.limit, 5000);
  assert.ok(q.sentLastHour >= 1); assert.strictEqual(q.pausedUntil, null); assert.strictEqual(q.keyPresent, true);
});

await ok('below the reserve the list reads stop and a single bill still goes out', async () => {
  remaining = 100; minutes(6);
  await call('/api/pipeline?board=senate');               // reads a list and learns there are 100 left
  sent = []; minutes(6);
  await call('/api/pipeline?board=house');
  assert.deepStrictEqual(sent, [], 'a bill list is background work: nothing is sent');
  assert.strictEqual((await quota()).remaining, 100);
  await call('/api/senate/bill?id=' + encodeURIComponent('H.R. 7'));
  assert.ok(sent.some((u) => /\/bill\/119\/hr\/7/.test(u)), 'a bill someone opened is not held back');
});

await ok('a 429 pauses every call for two minutes and a success after that carries on', async () => {
  remaining = 4000; mode = '429'; minutes(11);
  await call('/api/senate/bill?id=' + encodeURIComponent('H.R. 8'));
  const q = await quota();
  assert.ok(q.pausedUntil > Date.now() && q.last429, 'paused');
  sent = [];
  await call('/api/senate/bill?id=' + encodeURIComponent('H.R. 9'));
  assert.deepStrictEqual(sent, [], 'while paused nothing reaches Congress.gov');
  mode = 'fine'; minutes(3);
  await call('/api/senate/bill?id=' + encodeURIComponent('H.R. 10'));
  assert.ok(sent.length > 0, 'after the pause it sends again');
});

Date.now = realNow;
console.log(`\n${n} passed`);
