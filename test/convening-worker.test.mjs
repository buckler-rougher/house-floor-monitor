#!/usr/bin/env node
// A law that moves the day a Congress convenes (as PL 113-201 moved the 114th to 6 January 2015) is found by the Worker, kept, served at /api/congress-clock, and moves the Congress number with it.
// The resolution here is SYNTHETIC: the real ones (title and wording read off govinfo for PL 104-296, 110-430, 111-289 and 113-201) with the 120th's number and a made-up date, 5 January 2027.
// No network: fetch is the mock, and the clock is pinned and moved by hand.
import assert from 'node:assert';
const RealDate = Date;
let FIXED = RealDate.parse('2026-12-20T15:00:00Z');
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [FIXED])); } static now() { return FIXED; } };
const { default: worker } = await import('../worker.js');

let law = false, asked = [];
const store = new Map();
const env = { CONGRESS_API_KEY: 'k', HLS_CACHE: { async get(k, t) { const v = store.get(k); return v == null ? null : (t === 'json' ? JSON.parse(v) : v); }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); }, async list() { return { keys: [] }; } } };
globalThis.fetch = async (u) => {
  u = String(u); asked.push(u);
  const json = (o) => new Response(JSON.stringify(o), { status: 200 });
  if (/api\.congress\.gov\/v3\/bill\/119\/hjres\?/.test(u)) return json({ bills: law ? [{ number: '77', title: 'Appointing the day for the convening of the first session of the One Hundred Twentieth Congress.', latestAction: { text: 'Became Public Law No: 119-300.' } }, { number: '5', title: 'Proposing an amendment', latestAction: { text: 'Introduced' } }] : [{ number: '5', title: 'Proposing an amendment', latestAction: { text: 'Introduced' } }] });
  if (/api\.congress\.gov\/v3\/bill\/119\/sjres\?/.test(u)) return json({ bills: [] });
  if (/api\.congress\.gov\/v3\/bill\/119\/hjres\/77\/text/.test(u)) return json({ textVersions: [{ type: 'Enrolled Bill', formats: [{ type: 'Formatted Text', url: 'https://www.congress.gov/119/bills/hjres77/BILLS-119hjres77enr.htm' }] }] });
  if (/govinfo\.gov\/content\/pkg\/BILLS-119hjres77enr\/html/.test(u)) return new Response('<html><body><pre>JOINT RESOLUTION Appointing the day for the convening of the first session of the One Hundred Twentieth Congress. SECTION 1. The first regular session of the One Hundred Twentieth Congress shall begin at noon on Tuesday, January 5, 2027.</pre></body></html>', { status: 200 });
  return new Response('not found', { status: 404 });
};
const clock = async () => (await worker.fetch(new Request('https://api.evanhollander.org/house-floor/api/congress-clock', { headers: { Origin: 'https://house-floor.evanhollander.org' } }), env)).json();
let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

await ok('no such law: nothing moves', async () => {
  let b = await clock();
  assert.deepStrictEqual(b.starts, {});
  assert.strictEqual(b.source, null);
});

await ok('a resolution not yet enacted appoints nothing', async () => {
  FIXED = RealDate.parse('2026-12-20T20:00:00Z'); store.clear(); law = true;
  const real = globalThis.fetch;
  globalThis.fetch = async (u, o) => { const r = await real(u, o); if (/hjres\?/.test(String(u))) { const j = await r.json(); j.bills.forEach((x) => { x.latestAction = { text: 'Passed House' }; }); return new Response(JSON.stringify(j), { status: 200 }); } return r; };
  const b = await clock();
  assert.deepStrictEqual(b.starts, {});
  globalThis.fetch = real;
});
await ok('a law appointing 05 January 2027 is found, kept and served, and the 119th sits until then', async () => {
  FIXED = RealDate.parse('2026-12-21T04:00:00Z'); store.clear(); law = true;   // the Worker's memory of "none" has lapsed by then
  let b = await clock();
  assert.deepStrictEqual(b.starts, { 120: RealDate.parse('2027-01-05T17:00:00Z') });
  assert.strictEqual(b.source.iso, '2027-01-05');
  assert.strictEqual(b.source.bill, 'HJRES 77');
  assert.strictEqual(b.congress, 119);
  assert.ok(store.has('convening-law-v1'), 'kept in KV');
  FIXED = RealDate.parse('2027-01-03T18:00:00Z'); b = await clock();
  assert.strictEqual(b.congress, 119, 'noon on 03 January has passed, and the law says the 120th has not yet convened');
  FIXED = RealDate.parse('2027-01-05T17:00:01Z'); b = await clock();
  assert.strictEqual(b.congress, 120);
  FIXED = RealDate.parse('2027-01-06T12:00:00Z'); b = await clock();   // the Congress it was found for is now the current one: its moved day is still what says when it began
  assert.deepStrictEqual(b.starts, { 120: RealDate.parse('2027-01-05T17:00:00Z') });
  assert.strictEqual(b.congress, 120);
});

console.log(`convening-worker: ${n} ok`);
