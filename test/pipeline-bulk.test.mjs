#!/usr/bin/env node
//
// "Waiting for the floor" from GovInfo's bulk snapshot: the build reads BILLSTATUS xml into the snapshot (dev/build-pipeline-data.mjs), and the Worker serves both boards from it, asking
// Congress.gov only for the House's own bills (hr, hjres) since the snapshot, and not at all for Senate bills. A bill that moved on since the snapshot drops out. No network.
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import worker from '../worker.js';
import { parseBillStatus } from '../dev/build-pipeline-data.mjs';

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

const xml = (type, number, title, date, text, upd) => `<billStatus><bill><number>${number}</number><updateDate>${upd}</updateDate><type>${type}</type><titles><item><title>Official title</title></item></titles><title>${title}</title><latestAction><actionDate>${date}</actionDate><text>${text}</text></latestAction><actions><item><text>earlier</text></item></actions></bill></billStatus>`;

await ok('a BILLSTATUS file gives the bill\'s own title, latest action and newest update (not the nested lists\')', () => {
  const r = parseBillStatus(xml('S', '20', 'Short &amp; sweet Act', '2026-01-20', 'Placed on Senate Legislative Calendar under General Orders. Calendar No. 5.', '2026-03-01T10:00:00Z'));
  assert.deepStrictEqual(r, { t: 'S', n: '20', ti: 'Short & sweet Act', d: '2026-01-20', a: 'Placed on Senate Legislative Calendar under General Orders. Calendar No. 5.', u: '2026-03-01T10:00:00Z' });
  assert.strictEqual(parseBillStatus('<x/>'), null);
});

await ok('the build keeps only bills that belong on a board, from a folder of files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-')), out = fs.mkdtempSync(path.join(os.tmpdir(), 'bsout-'));
  fs.writeFileSync(path.join(dir, 'a.xml'), xml('S', '20', 'On the calendar', '2026-01-20', 'Placed on Senate Legislative Calendar under General Orders. Calendar No. 5.', '2026-03-01T10:00:00Z'));
  fs.writeFileSync(path.join(dir, 'b.xml'), xml('HR', '400', 'In committee', '2026-03-02', 'Referred to the House Committee on Energy and Commerce.', '2026-03-02T10:00:00Z'));
  execFileSync('node', ['dev/build-pipeline-data.mjs', '--congress', '119', '--from-dir', dir, '--out', out], { stdio: 'pipe' });
  const j = JSON.parse(fs.readFileSync(path.join(out, 'pipeline-119.json'), 'utf8'));
  assert.deepStrictEqual(Object.keys(j.bills), ['S:20']);
  assert.strictEqual(j.congress, 119);
});

// ── the Worker over a snapshot and a mock Congress.gov ────────────────────────────────────────────────────────
const snapshot = { congress: 119, at: '2026-06-01T00:00:00Z', bills: {
  'S:20': { t: 'S', n: '20', ti: 'On the Senate calendar', d: '2026-01-20', a: 'Placed on Senate Legislative Calendar under General Orders. Calendar No. 5.', u: '2026-01-20T00:00:00Z' },
  'S:10': { t: 'S', n: '10', ti: 'Held at the House desk', d: '2026-02-15', a: 'Held at the desk.', u: '2026-02-15T00:00:00Z' },
  'HR:200': { t: 'HR', n: '200', ti: 'Passed the House', d: '2026-02-01', a: 'Received in the Senate and Read twice and referred to the Committee on Finance.', u: '2026-02-01T00:00:00Z' },
  'HR:100': { t: 'HR', n: '100', ti: 'Reported', d: '2026-01-01', a: 'Placed on the Union Calendar, Calendar No. 10.', u: '2026-01-01T00:00:00Z' },
} };
let calls = [];
const api = { hr: [], hjres: [] };
globalThis.fetch = async (u) => {
  u = String(u);
  if (u.includes('/releases/download/pipeline-data/')) return new Response(JSON.stringify(snapshot), { status: 200 });
  const m = u.match(/\/bill\/119\/(hr|s|hjres|sjres)\?/);
  if (!m) return new Response('', { status: 404 });
  calls.push(u.replace(/api_key=[^&]*/, 'api_key=X'));
  const list = api[m[1]] || [];
  return new Response(JSON.stringify({ bills: list, pagination: { count: list.length } }), { status: 200 });
};
const store = new Map();
const kv = { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); }, delete: async () => {}, list: async () => ({ keys: [] }) };
const env = { CONGRESS_API_KEY: 'k', HLS_CACHE: kv };
const ask = async (board) => (await (await worker.fetch(new Request('https://api.evanhollander.org/house-floor/api/pipeline?board=' + board), env)).json());
const realNow = Date.now; let t = realNow(); Date.now = () => t;
const later = () => { t += 6 * 60 * 1000; };

await ok('both boards are filled from the snapshot, and Congress.gov is asked only for the House\'s own bills, from the snapshot\'s date', async () => {
  const h = await ask('house');
  assert.deepStrictEqual(h.calendar.map((b) => b.id), ['H.R. 100']);
  assert.deepStrictEqual(h.from.map((b) => b.id), ['S. 10']);
  assert.ok(h.complete && h.bulkAt === snapshot.at);
  later();
  const s = await ask('senate');
  assert.deepStrictEqual(s.calendar.map((b) => b.id), ['S. 20']);
  assert.deepStrictEqual(s.from.map((b) => b.id), ['H.R. 200']);
  const types = [...new Set(calls.map((c) => c.match(/\/bill\/119\/(\w+)\?/)[1]))].sort();
  assert.deepStrictEqual(types, ['hjres', 'hr'], 'no Senate bill list is read');
  assert.ok(calls.every((c) => /fromDateTime=2026-05-30T/.test(c)), 'from two days before the snapshot, not from the start of the Congress: ' + calls[0]);
});

await ok('a House bill that moved on since the snapshot drops out, and one that arrived since shows', async () => {
  api.hr = [
    { type: 'HR', number: '100', title: 'Reported', updateDate: '2026-06-10', latestAction: { actionDate: '2026-06-10', text: 'Passed/agreed to in House: On passage Passed by the Yeas and Nays: 220 - 205.' } },
    { type: 'HR', number: '500', title: 'New', updateDate: '2026-06-11', latestAction: { actionDate: '2026-06-11', text: 'Placed on the Union Calendar, Calendar No. 40.' } },
  ];
  later();
  const h = await ask('house');
  assert.deepStrictEqual(h.calendar.map((b) => b.id), ['H.R. 500']);
});

await ok('the answer does not wait for a slow Congress.gov: the snapshot\'s columns go out after about a second and a half', async () => {
  const fast = globalThis.fetch;
  globalThis.fetch = async (u, o) => { if (/\/bill\/119\/hr\?/.test(String(u))) await new Promise((r) => setTimeout(r, 6000)); return fast(u, o); };
  later();
  const t0 = performance.now();
  const h = await ask('house');
  const took = performance.now() - t0;
  assert.ok(took < 3500, `took ${Math.round(took)} ms`);
  assert.ok(h.calendar.length >= 0 && h.from.length > 0, 'the columns are there');
  globalThis.fetch = fast;
});

await ok('a snapshot under an hour and a half old is the whole answer: Congress.gov is not asked at all', async () => {
  t += 40 * 60 * 1000;   // past the snapshot's kept copy and the pipeline cache
  snapshot.at = new Date(t - 10 * 60 * 1000).toISOString();
  calls = [];
  const h = await ask('house');
  assert.ok(h.complete && h.calendar.length >= 1);
  assert.strictEqual(calls.filter((c) => c.includes('api.congress.gov')).length, 0, calls.join(' '));
});

Date.now = realNow;
console.log(`\n${n} passed`);
process.exit(0);
