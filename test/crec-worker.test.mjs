#!/usr/bin/env node
//
// The Worker's two Congressional Record routes: /api/crec passes the nightly index through, and /api/crec-granule hands back one granule of the printed Record as text.
// GPO answers a missing package with a 200 and an HTML error page, so a page without the Record's <pre> must be refused, not shown. No network: fetch is the mock.

import assert from 'node:assert';
const { default: worker } = await import('../worker.js');

let page = '';
let status = 200;
let type = 'text/html';
let asked = [];
globalThis.fetch = async (u) => {
  u = String(u); asked.push(u);
  if (/releases\/download\/crec-data/.test(u)) return new Response(JSON.stringify({ days: { '2026-12-02': {} }, members: {}, bills: {} }), { status: 200 });
  return new Response(page, { status, headers: { 'content-type': type } });
};
const store = new Map();
const env = { HLS_CACHE: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); }, delete: async (k) => { store.delete(k); } } };
const call = (path) => worker.fetch(new Request(`https://api.evanhollander.org/house-floor/api/${path}`), env, { waitUntil() {} });
let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

const ID = 'CREC-2026-12-02-pt1-PgH6489-2';
const record = `<html><head><title>Congressional Record, Volume 172</title></head><body><pre>
[Congressional Record Volume 172, Number 182 (Wednesday, December 2, 2026)]
[House]
[Pages H6489-H6493]
From the Congressional Record Online through the Government Publishing Office [<a href="https://www.gpo.gov">www.gpo.gov</a>]


          IMPROVING SENIORS' TIMELY ACCESS TO CARE ACT OF 2026

  Mr. SMITH of Missouri. Mr. Speaker, I move to suspend the rules &amp; pass the bill.
</pre></body></html>`;

await ok('the index is passed through', async () => {
  const r = await call('crec');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(Object.keys((await r.json()).days), ['2026-12-02']);
});
await ok('a granule comes back as plain text, without the header lines or markup, entities undone', async () => {
  page = record;
  const r = await call(`crec-granule?date=2026-12-02&id=${ID}`);
  assert.strictEqual(r.status, 200);
  const j = await r.json();
  assert.ok(j.text.startsWith("IMPROVING SENIORS' TIMELY ACCESS"), j.text.slice(0, 60));
  assert.ok(j.text.includes('suspend the rules & pass the bill'));
  assert.ok(!/<a |www\.gpo\.gov|\[Congressional Record/.test(j.text));
  assert.strictEqual(j.truncated, false);
  assert.strictEqual(j.url, `https://www.govinfo.gov/content/pkg/CREC-2026-12-02/html/${ID}.htm`);
});
await ok('a 200 that is an error page is refused', async () => {
  store.clear(); page = '<html><body>Package not found</body></html>';
  const r = await call('crec-granule?date=2026-12-02&id=CREC-2026-12-02-pt1-PgH6490');
  assert.strictEqual(r.status, 502);
});
await ok('a long granule is cut and says so', async () => {
  store.clear(); page = record.replace('pass the bill.', 'pass the bill.\n' + 'x line of the bill\n'.repeat(12000));
  const j = await (await call('crec-granule?date=2026-12-02&id=CREC-2026-12-02-pt1-PgH6491')).json();
  assert.strictEqual(j.truncated, true);
  assert.ok(j.text.length <= 120000);
});
await ok('only a real granule id of that date is fetched', async () => {
  asked = [];
  for (const q of ['date=2026-12-02&id=../../etc', 'date=2026-12-03&id=' + ID, 'date=x&id=' + ID, 'id=' + ID]) assert.strictEqual((await call('crec-granule?' + q)).status, 400, q);
  assert.strictEqual(asked.length, 0, 'nothing was fetched for a bad id');
});
console.log(`\n${n} passed`);
