#!/usr/bin/env node
//
// The fast-path switch (/admin): off until turned on, and every part of the speed-up follows it. No network.
import assert from 'node:assert';
import fs from 'node:fs';
import worker from '../worker.js';

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

await ok('the fast path is off until /admin turns it on: no edge caching, no flag for the page; flipping it is seen at once and can be undone', async () => {
  const inits = [];
  globalThis.fetch = async (u, init) => { if (String(u).includes('/releases/download/pipeline-data/')) { inits.push(init); return new Response(JSON.stringify({ congress: 119, at: new Date().toISOString(), bills: {} }), { status: 200 }); } return new Response('{}', { status: 200 }); };
  const store = new Map();
  const env = { SCHEDULE_TOKEN: 'tok', CONGRESS_API_KEY: 'k', HLS_CACHE: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); }, delete: async () => {}, list: async () => ({ keys: [] }) } };
  const ask = async (path, init) => (await worker.fetch(new Request('https://api.evanhollander.org/house-floor/api/' + path, init), env));
  const admin = (body) => ask('admin/fast-path', body === undefined ? { headers: { Authorization: 'Bearer tok' } } : { method: 'POST', headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.strictEqual((await ask('admin/fast-path')).status, 404, 'the switch needs the token');
  const first = await (await ask('pipeline?board=house')).json();
  assert.strictEqual(first.fast, false);
  assert.ok(inits.length && inits.every((i) => !i || !i.cf), 'the snapshot was asked for with edge caching while off');
  assert.strictEqual((await (await admin()).json()).on, false);
  assert.strictEqual((await (await admin({ on: true })).json()).on, true);
  assert.strictEqual((await (await ask('pipeline?board=house')).json()).fast, true);
  assert.strictEqual((await (await admin({ on: 'yes' })).status), 400);
  assert.strictEqual((await (await admin({ on: false })).json()).on, false);
  assert.strictEqual((await (await ask('pipeline?board=house')).json()).fast, false);
  assert.strictEqual(store.get('fast-path-v1'), '0');
});

await ok('the page draws a kept answer only when it is whole, flagged fast, and under two days old, and drops one that is not', () => {
  const src = fs.readFileSync(new URL('../lib/pipeline-panel.js', import.meta.url), 'utf8');
  const from = src.indexOf("const kept = JSON.parse");
  const block = src.slice(from, src.indexOf('load();', from));
  for (const need of ['kept.fast === true', 'kept.board === board', 'kept.keptAt < 2 * 86400000', 'Array.isArray(kept.calendar)', 'Array.isArray(kept.from)', 'catch { data = null;']) assert.ok(block.includes(need), need + ' is missing');
  assert.ok(/if \(d\.complete && d\.fast\) localStorage\.setItem[\s\S]*else localStorage\.removeItem/.test(src), 'a kept answer is not cleared when the fast path is off');
});

console.log(`\n${n} passed`);
process.exit(0);
