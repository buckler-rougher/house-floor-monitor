#!/usr/bin/env node
//
// The bill window (/api/senate/bill, which serves House bills too) never waits on Congress.gov alone: when Congress.gov is down, slow, or paused, the window is filled at once from the bulk record
// (GovInfo BILLSTATUS, via the `pipeline-data` release), marked partial so the page asks again for the Congress.gov answer. No network.
import assert from 'node:assert';
import { mock } from 'node:test';
import worker from '../worker.js';
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-20T17:00:00Z') });   // the bill is the 119th Congress's

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const chunk = { 4080: { ti: 'Example Act', in: '2025-11-03', la: { d: '2026-12-01', x: 'Placed on Senate Legislative Calendar under General Orders. Calendar No. 99.' },
  sp: ['S000001', 'Sam', 'Senator', 'R', 'TX', null], co: [['S000002', 'Sue', 'Other', 'D', 'CA', null], ['S000003', 'Al', 'Third', 'R', 'OH', null]],
  cm: [{ n: 'Judiciary Committee', c: 'Senate', s: 'ssju00', a: ['Referred to'] }], pa: 'Law', tv: [{ d: '2025-11-03T05:00:00Z', t: 'Introduced in Senate', f: [{ t: 'PDF', u: 'https://www.congress.gov/119/bills/s4080/BILLS-119s4080is.pdf' }] }], su: 'This bill changes a law about a thing in many ways.', ac: [] } };
let congressDown = true;
globalThis.fetch = async (u) => {
  u = String(u);
  if (u.includes('/releases/download/pipeline-data/basics-119-s-81.json')) return new Response(JSON.stringify(chunk), { status: 200 });
  if (u.includes('releases/download')) return new Response('', { status: 404 });
  if (u.includes('api.congress.gov')) {
    if (congressDown) return new Response('{}', { status: 429 });
    const part = u.match(/\/bill\/119\/s\/4080(\/\w+)?/);
    if (part && !part[1]) return new Response(JSON.stringify({ bill: { title: 'Example Act (Congress.gov)', sponsors: [{ firstName: 'Sam', lastName: 'Senator', party: 'R', state: 'TX', bioguideId: 'S000001' }], latestAction: { actionDate: '2026-12-02', text: 'newer' } } }), { status: 200 });
    return new Response('{}', { status: 200 });
  }
  return new Response('', { status: 404 });
};
const store = new Map();
const kv = { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); }, delete: async () => {}, list: async () => ({ keys: [] }) };
const env = { CONGRESS_API_KEY: 'k', HLS_CACHE: kv, PART_RETRY_MS: 0 };
let congressCalls = 0;
const fetchBefore = globalThis.fetch;
globalThis.fetch = async (u, o) => { if (String(u).includes('api.congress.gov')) congressCalls++; return fetchBefore(u, o); };
const ask = async () => (await worker.fetch(new Request('https://api.evanhollander.org/house-floor/api/senate/bill?id=' + encodeURIComponent('S. 4080')), env, { waitUntil() {} })).json();

await ok('a bill that is not on the floor is served from the bulk record alone: no Congress.gov request, and the answer is whole (not partial)', async () => {
  store.set('live-bills-v1', JSON.stringify({ house: ['hr-1'], senate: [], at: 1 }));
  congressDown = false;
  const b = await ask();
  assert.strictEqual(congressCalls, 0, 'not one request');
  assert.strictEqual(b.partial, false);
  assert.strictEqual(b.title, 'Example Act');
  assert.strictEqual(b.sponsor.name, 'Sam Senator');
  assert.deepStrictEqual(b.support, { D: 1, R: 2, I: 0, total: 3 });
  store.delete('live-bills-v1'); congressDown = true; mock.timers.tick(11 * 60_000);   // past the short caches
});

await ok('a live bill: with Congress.gov refusing, the window still has its sponsor, support, committee, summary and latest action, marked partial', async () => {
  const b = await ask();
  assert.strictEqual(b.partial, true);
  assert.strictEqual(b.title, 'Example Act');
  assert.strictEqual(b.sponsor.name, 'Sam Senator');
  assert.deepStrictEqual(b.support, { D: 1, R: 2, I: 0, total: 3 });
  assert.strictEqual(b.committees[0].name, 'Judiciary Committee');
  assert.ok(/changes a law/.test(b.summary));
  assert.ok(/Calendar No\. 99/.test(b.latestAction));
  assert.ok(/s4080is\.pdf$/.test(b.textVersionUrl));
});

await ok('when Congress.gov answers, its record replaces the bulk one and the answer is whole', async () => {
  congressDown = false; mock.timers.tick(11 * 60_000);
  const b = await ask();
  assert.strictEqual(b.title, 'Example Act (Congress.gov)');
  assert.strictEqual(b.latestAction, 'newer');
});

await ok('an earlier Congress is asked for by number: its own record, never the current Congress\'s bulk file, and never live', async () => {
  const asked = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (u, o) => { asked.push(String(u)); if (String(u).includes('/bill/117/s/4080') && !/\/bill\/117\/s\/4080\//.test(String(u))) return new Response(JSON.stringify({ bill: { title: 'Old Act', sponsors: [] } }), { status: 200 }); return before(u, o); };
  const r = await worker.fetch(new Request('https://api.evanhollander.org/house-floor/api/senate/bill?id=s4080&congress=117'), env, { waitUntil() {} });
  const b = await r.json();
  globalThis.fetch = before;
  assert.strictEqual(b.congress, 117);
  assert.strictEqual(b.title, 'Old Act');
  assert.strictEqual(b.live, false);
  assert.ok(b.congressUrl.includes('117th-congress'));
  assert.ok(!asked.some((u) => u.includes('basics-119')), 'no bulk file of another Congress');
});

console.log(`\n${n} passed`);
process.exit(0);
