#!/usr/bin/env node
//
// The Worker's /api/member-rolls when the Clerk fails. 31 December 2026: ?after=2026-383 answered 502 on every try because the Clerk's file for roll 384 returned HTTP 500.
// What is pinned: rolls read before a failure are handed back (done, flagged upstreamError), a failure on the first file is a 200 with no rolls (not a 502), the Clerk's error text is not
// passed on to the visitor, a roll already kept is served while the Clerk is down, and a good run is unchanged. No network.

import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import worker from '../worker.js';

const here = dirname(fileURLToPath(import.meta.url));
const base = readFileSync(join(here, 'clerk-roll-314.xml'), 'utf8');
const rollXml = (n) => base.replace(/<rollcall-num>\d+</, `<rollcall-num>${n}<`).replace(/<action-date>[^<]*</, '<action-date>16-Dec-2026<');

let down = new Set(), hits = [];
globalThis.fetch = async (u) => {
  const m = String(u).match(/evs\/2026\/roll(\d+)\.xml(?:\?|$)/);
  if (!m) return new Response('', { status: 404 });
  const n = Number(m[1]); hits.push(n);
  if (down.has(n)) return new Response('Internal Server Error secret-detail', { status: 500 });
  return new Response(rollXml(n), { status: 200 });
};
const store = new Map();
const env = { HLS_CACHE: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); }, delete: async () => {} } };
const get = async (q) => {
  hits = [];
  const r = await worker.fetch(new Request('https://api.evanhollander.org/house-floor/api/member-rolls?' + q), env);
  return { status: r.status, text: await r.clone().text(), body: await r.json() };
};
let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

await ok('the next roll call is down: 200, nothing new, done, flagged, and no Clerk error text', async () => {
  down = new Set([384]);
  const r = await get('congress=119&after=2026-383');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body.rolls, []);
  assert.strictEqual(r.body.done, true);
  assert.strictEqual(r.body.upstreamError, true);
  assert.ok(!/secret-detail|HTTP 500/.test(r.text), 'the Clerk\'s words stay out of the response');
});

await ok('asking again within a minute does not hit the Clerk again', async () => {
  const r = await get('congress=119&after=2026-383');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(hits, []);
});

await ok('rolls read before the failure are handed back, and the page can ask again after them', async () => {
  down = new Set([392]);
  const r = await get('congress=119&after=2026-389');   // 390, 391 fine, 392 down
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body.rolls.map((x) => x.n), [390, 391]);
  assert.strictEqual(r.body.upstreamError, true);
  assert.strictEqual(r.body.done, true);
});

await ok('rolls already kept are served while the Clerk is down', async () => {
  down = new Set([390, 391, 400]);
  const r = await get('congress=119&after=2026-389&limit=2');
  assert.deepStrictEqual(r.body.rolls.map((x) => x.n), [390, 391]);
  assert.ok(!r.body.upstreamError);
  assert.deepStrictEqual(hits, [], 'nothing fetched');
});

await ok('a good run is unchanged: three rolls, not done', async () => {
  down = new Set();
  const r = await get('congress=119&after=2026-409');
  assert.deepStrictEqual(r.body.rolls.map((x) => x.n), [410, 411, 412]);
  assert.ok(!r.body.upstreamError);
});

console.log(n + ' passed');
