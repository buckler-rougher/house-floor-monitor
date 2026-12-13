#!/usr/bin/env node
//
// /api/special-rule finds the rules itself: Congress.gov's H.Res. list is scanned for "Providing for consideration of…", a resolution never reported by the Rules Committee is left out, and what
// became of each (agreed with its date, failed, laid on the table) is read from its actions. A rule that failed is not a step in anyone's chain. No network.

import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(readFileSync(join(here, 'special-rules-corpus.json'), 'utf8'));
const RealDate = Date;
let FIXED = RealDate.parse('2026-11-12T16:00:00Z');
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [FIXED])); } static now() { return FIXED; } };
const { default: worker } = await import('../worker.js');

const T = 'Providing for consideration of the bill (H.R. 1) and for other purposes.';
const LIST = [
  { number: '1042', title: T, latestAction: { text: 'Motion to reconsider laid on the table Agreed to without objection.' } },
  { number: '1131', title: T, latestAction: { text: 'Motion to reconsider laid on the table Agreed to without objection.' } },
  { number: '999', title: T, latestAction: { text: 'Referred to the House Committee on Rules.' } },
  { number: '976', title: 'Providing for the hour of meeting of the House.', latestAction: { text: 'Agreed to' } },
];
const ACTIONS = {
  1042: [{ actionDate: '2026-02-10', text: 'Motion to reconsider laid on the table Agreed to without objection.' }, { actionDate: '2026-02-10', text: 'On agreeing to the resolution Failed by recorded vote: 214 - 217 (Roll no. 60).' }],
  1131: [{ actionDate: '2026-03-25', text: 'Motion to reconsider laid on the table Agreed to without objection.' }, { actionDate: '2026-03-25', text: 'On agreeing to the resolution Agreed to by recorded vote: 214 - 210 (Roll no. 99).' }],
};
let asked = [];
globalThis.fetch = async (u) => {
  u = String(u); asked.push(u);
  let m = u.match(/BILLS-119hres(\d+)(rh|eh|ih)\/html\//);
  if (m) {
    const r = corpus.rules[m[1]];
    if (!r || m[2] !== 'rh') return new Response('', { status: 404 });
    return new Response(`<html><body><pre>${r.body}</pre></body></html>`, { status: 200, headers: { 'Content-Type': 'text/html; charset=UTF-8' } });
  }
  m = u.match(/api\.congress\.gov\/v3\/bill\/119\/hres\/(\d+)\/actions/);
  if (m) return new Response(JSON.stringify({ actions: ACTIONS[m[1]] || [] }), { status: 200 });
  if (/api\.congress\.gov\/v3\/bill\/119\/hres\?/.test(u)) return new Response(JSON.stringify({ bills: LIST, pagination: { count: LIST.length } }), { status: 200 });
  return new Response('', { status: 404 });
};
const kv = new Map();
const env = { CONGRESS_API_KEY: 'k', HLS_CACHE: { get: async (k, t) => (kv.has(k) ? (t === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)) : null), put: async (k, v) => { kv.set(k, v); } } };
const get = async (n) => {
  const r = await worker.fetch(new Request(`https://api.evanhollander.org/house-floor/api/special-rule?n=${n}`, { headers: { Origin: 'https://house-floor.evanhollander.org' } }), env);
  return { status: r.status, body: await r.json().catch(() => null) };
};
let count = 0;
const ok = async (name, fn) => { await fn(); count++; console.log('ok  ' + name); };

await ok('rules are found from the list, and the unreported one is never read', async () => {
  let r; for (let i = 0; i < 4; i++) { FIXED += 60_000; r = await get(1131); }
  assert.equal(r.body.complete, true);
  const st = JSON.parse(kv.get('special-rules-corpus-v1'));
  assert.deepEqual(Object.keys(st.found).sort(), ['1042', '1131', '999']);
  assert.ok(!asked.some((u) => /hres999(rh|eh|ih)/.test(u)));
  assert.ok(!asked.some((u) => /hres976(rh|eh|ih)/.test(u)));
});
await ok('the date a rule was agreed to is read from its actions', async () => {
  const st = JSON.parse(kv.get('special-rules-corpus-v1'));
  assert.equal(st.agreed['1131'], '2026-03-25');
});
await ok('a rule whose vote failed is recorded as not adopted and is no step in a chain', async () => {
  const st = JSON.parse(kv.get('special-rules-corpus-v1'));
  assert.equal(st.notAdopted['1042'], 'failed'); assert.equal(st.agreed['1042'], undefined);
  const r = await get(1042);
  assert.equal(r.body.adopted, false); assert.equal(r.body.model.notAdopted, 'failed');
  assert.deepEqual(r.body.model.provisions.flatMap((x) => x.chains), []);
});
await ok('Congress.gov down: the seed stands in', async () => {
  kv.clear(); FIXED += 3600e3;
  const f = globalThis.fetch; globalThis.fetch = async (u) => (/api\.congress\.gov/.test(String(u)) ? new Response('', { status: 503 }) : f(u));
  const r = await get(1656); assert.ok(r.body.model); assert.equal(r.body.complete, false);
  globalThis.fetch = f;
});
console.log(`${count} passed`);
