#!/usr/bin/env node
//
// kvCache does not rewrite an answer whose only change is its leading "at" timestamp: that stamp differed on every fetch, so each refresh cost a KV write
// (1,000 a day on the free tier). It is rewritten when the stored copy is hours old, and at once when the data itself changes. No network.

import assert from 'node:assert';
import worker from '../worker.js';

const puts = [];
const store = new Map();
const env = {
  CONGRESS_API_KEY: 'k',
  HLS_CACHE: {
    async get(k) { return store.has(k) ? store.get(k) : null; },
    async put(k, v) { if (k !== 'congress-quota-v1') puts.push(k); store.set(k, v); },   // the quota reading (a write every ten minutes at most) is not what this counts,
    async delete(k) { store.delete(k); },
    async list() { return { keys: [], list_complete: true }; },
  },
};
let treaties = [];
globalThis.fetch = async (url) => new Response(JSON.stringify({ treaties }), { status: 200, headers: { 'content-type': 'application/json' } });

const realNow = Date.now.bind(Date);
let shift = 0;
Date.now = () => realNow() + shift;
const call = () => worker.fetch(new Request('https://api.evanhollander.org/house-floor/api/senate/treaties'), env, { waitUntil() {} });
let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

await ok('the first answer is written', async () => {
  assert.strictEqual((await call()).status, 200);
  assert.strictEqual(puts.length, 1);
});
await ok('two hours later the same data, with a new stamp, is not written again', async () => {
  shift = 2 * 3600_000;
  const r = await call();
  assert.strictEqual(r.status, 200);
  assert.strictEqual(puts.length, 1);
});
await ok('five hours later the stored copy is old, so it is rewritten (the stamp stays honest)', async () => {
  shift = 5 * 3600_000;
  await call();
  assert.strictEqual(puts.length, 2);
});
await ok('changed data is written at once', async () => {
  shift = 8 * 3600_000;
  store.set([...store.keys()][0], JSON.stringify({ body: '{"at":1,"treaties":[{"x":1}]}', cachedAt: realNow() + shift - 7200_000 }));
  await call();
  assert.strictEqual(puts.length, 3);
});
await ok('a tweet feed whose only change is its relative times ("12m" to "2h") is not rewritten, a new tweet is', async () => {
  // the reporters feed: every tweet carries a relativeTime that differs on every fetch, and the page works the time out from pubDate itself
  const posted = new Date(realNow() + 20 * 3600_000 - 600_000).toUTCString();   // ten minutes before the first fetch below
  const feed = (...ids) => '<rss><channel>' + ids.map((id) => `<item><title>hello ${id}</title><dc:creator>@a</dc:creator><description>hello ${id}</description><pubDate>${posted}</pubDate><link>https://nitter.example/a/status/${id}#m</link></item>`).join('') + '</channel></rss>';
  let xml = feed(1);
  const was = globalThis.fetch;
  globalThis.fetch = async () => new Response(xml, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
  const tweets = () => worker.fetch(new Request('https://api.evanhollander.org/house-floor/api/tweets'), env, { waitUntil() {} });
  const before = puts.length;
  shift = 20 * 3600_000;
  assert.strictEqual((await tweets()).status, 200);
  assert.strictEqual(puts.length, before + 1, 'first fetch is written');
  shift = 22 * 3600_000 - 3000_000;   // 2h less 50 min on, past the 5 minute fresh window, inside the 3 hour rewrite rule: only "10m" has become "1h"
  await tweets();
  assert.strictEqual(puts.length, before + 1, 'only the relative time differs: no KV write');
  xml = feed(1, 2);
  shift = 22 * 3600_000;
  await tweets();
  assert.strictEqual(puts.length, before + 2, 'a new tweet is still written');
  globalThis.fetch = was;
});
console.log(`\n${n} passed`);
