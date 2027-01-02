#!/usr/bin/env node
//
// The read-ahead of the bulk files behind the bills Waiting for the floor lists: off with the fast path off, and never more than eight files (one outside request each) however many bills
// and files the list covers; a failure in it changes nothing the panel answers. No network.
import assert from 'node:assert';
import worker from '../worker.js';

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

const bills = {};
for (let i = 1; i <= 3000; i++) bills[`hr:${i}`] = { t: 'HR', n: String(i), ti: `Bill ${i}`, d: '2026-11-01', a: 'Placed on the Union Calendar, Calendar No. ' + i + '.', u: '2026-11-01' };
let basics = 0, basicsStatus = 200;
globalThis.fetch = async (u) => {
  u = String(u);
  if (u.includes('/releases/download/pipeline-data/basics-')) { basics++; return new Response(basicsStatus === 200 ? '{}' : 'no', { status: basicsStatus }); }
  if (u.includes('/releases/download/pipeline-data/')) return new Response(JSON.stringify({ congress: 119, at: new Date().toISOString(), bills }), { status: 200 });
  return new Response('{}', { status: 200 });
};
const store = new Map();
const env = { SCHEDULE_TOKEN: 'tok', CONGRESS_API_KEY: 'k', HLS_CACHE: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); }, delete: async () => {}, list: async () => ({ keys: [] }) } };
const ask = (path, init) => worker.fetch(new Request('https://api.evanhollander.org/house-floor/api/' + path, init), env);
const flip = (on) => ask('admin/fast-path', { method: 'POST', headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' }, body: JSON.stringify({ on }) });
const settle = () => new Promise((r) => setTimeout(r, 50));

await ok('with the fast path off nothing is read ahead', async () => {
  const r = await (await ask('pipeline?board=senate')).json();
  await settle();
  assert.ok(Array.isArray(r.calendar));
  assert.strictEqual(basics, 0);
});

await ok('with it on, at most eight files are read however many files the list spans', async () => {
  await flip(true);
  basics = 0;
  const r = await (await ask('pipeline?board=house')).json();
  await settle();
  const listed = r.calendar.length + r.from.length;
  assert.ok(listed > 400, `only ${listed} bills listed`);
  assert.ok(basics > 0 && basics <= 8, `${basics} files read`);
  console.log(`    ${listed} bills listed, ${basics} files read ahead`);
});

await ok('a failing read-ahead changes nothing the panel answers', async () => {
  await flip(false); await flip(true);
  basicsStatus = 500; basics = 0;
  const a = await ask('pipeline?board=house');
  await settle();
  assert.strictEqual(a.status, 200);
  assert.ok((await a.json()).calendar.length > 0);
  assert.ok(basics <= 8);
});

console.log(`\n${n} passed`);
process.exit(0);
