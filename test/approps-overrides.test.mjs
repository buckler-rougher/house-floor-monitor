#!/usr/bin/env node
//
// Stages set by hand on the admin page for the appropriations panel (lib/appropriations.js cleanOverride, applyOverrides; the Worker's /api/admin/approps-overrides and
// /api/appropriations). A hand-set stage replaces the one read from Congress.gov, keeps what Congress.gov showed as `auto`, and a stranger gets the 404. No network.

import assert from 'node:assert';
import worker from '../worker.js';
import '../lib/appropriations.js';

const AP = globalThis.Appropriations;
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

ok('an id and a stage are checked', () => {
  assert.deepStrictEqual(AP.cleanOverride({ action: 'set', id: 'H.R. 8646', stage: 3 }), { id: 'H.R. 8646', stage: 3 });
  assert.deepStrictEqual(AP.cleanOverride({ action: 'set', id: 'hr8646', stage: '4' }), { id: 'H.R. 8646', stage: 4 });
  assert.deepStrictEqual(AP.cleanOverride({ action: 'clear', id: 'H.R. 8646' }), { id: 'H.R. 8646', clear: true });
  assert.ok(AP.cleanOverride({ action: 'set', id: 'S. 4668', stage: 3 }).error);
  assert.ok(AP.cleanOverride({ action: 'set', id: 'H.R. 8646', stage: 0 }).error);
  assert.ok(AP.cleanOverride({ action: 'set', id: 'H.R. 8646', stage: 6 }).error);
  assert.ok(AP.cleanOverride({ action: 'nope', id: 'H.R. 8646' }).error);
});
ok('applying keeps the automatic stage and replaces the shown one; others are untouched', () => {
  const out = AP.applyOverrides([{ id: 'H.R. 1', stage: 2 }, { id: 'H.R. 2', stage: 0 }], { 'H.R. 1': { stage: 5, at: '2026-12-08' }, 'H.R. 9': { stage: 1 }, 'H.R. 2': { stage: 99 } });
  assert.deepStrictEqual(out[0], { id: 'H.R. 1', stage: 5, auto: 2, override: { stage: 5, at: '2026-12-08' } });
  assert.deepStrictEqual(out[1], { id: 'H.R. 2', stage: 0, override: null });
});

ok('a bill attached to a subcommittee is checked, and takes that subcommittee\'s place', () => {
  assert.deepStrictEqual(AP.cleanAttach({ action: 'attach', short: 'Defense', id: 'H.R. 9495' }), { short: 'Defense', number: 9495 });
  assert.deepStrictEqual(AP.cleanAttach({ action: 'attach', short: 'Defense', id: 'hr9495' }), { short: 'Defense', number: 9495 });
  assert.deepStrictEqual(AP.cleanAttach({ action: 'attach', short: 'Defense', id: '9495' }), { short: 'Defense', number: 9495 });
  assert.deepStrictEqual(AP.cleanAttach({ action: 'unattach', short: 'Defense' }), { short: 'Defense', clear: true });
  assert.ok(AP.cleanAttach({ action: 'attach', short: 'Nope', id: '1' }).error);
  assert.ok(AP.cleanAttach({ action: 'attach', short: 'Defense', id: 'S. 12' }).error);
  const out = AP.applyAttached([{ short: 'Agriculture', name: 'A', number: 1 }, { short: 'Defense', name: 'D', number: 2 }], { Defense: { number: 9 }, 'Energy and Water': { number: 7 } }, 119);
  assert.deepStrictEqual(out.map((b) => [b.short, b.number, !!b.attached]), [['Agriculture', 1, false], ['Defense', 9, true], ['Energy and Water', 7, true]]);
});

const store = new Map();
const env = { SCHEDULE_TOKEN: 'st', ADMIN_TOKEN: 'tok', HLS_CACHE: { async get(k) { return store.has(k) ? store.get(k) : null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } } };
const URL_ = 'https://api.evanhollander.org/house-floor/api/admin/approps-overrides';
const hit = (method, body, token = 'st') => worker.fetch(new Request(URL_, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} });
await (async () => {
  assert.strictEqual((await hit('GET', null, null)).status, 404);
  assert.strictEqual((await hit('GET', null, 'wrong')).status, 404);
  n++; console.log('ok  without the token the route is a 404');
  let r = await hit('POST', { action: 'set', id: 'H.R. 8646', stage: 3 }); assert.strictEqual(r.status, 200);
  assert.strictEqual((await r.json()).overrides['H.R. 8646'].stage, 3);
  r = await hit('GET'); assert.deepStrictEqual(Object.keys((await r.json()).overrides), ['H.R. 8646']);
  n++; console.log('ok  a stage is kept and listed');
  assert.strictEqual((await hit('POST', { action: 'set', id: 'H.R. 8646', stage: 9 })).status, 400);
  n++; console.log('ok  a bad stage is a 400');
  r = await hit('POST', { action: 'clear', id: 'H.R. 8646' }); assert.deepStrictEqual((await r.json()).overrides, {});
  n++; console.log('ok  clearing it returns the bill to Auto');
  r = await hit('POST', { action: 'attach', short: 'Defense', id: 'H.R. 9495' }); assert.strictEqual(r.status, 200);
  assert.strictEqual((await r.json()).attached.Defense.number, 9495);
  assert.strictEqual((await hit('POST', { action: 'attach', short: 'Nope', id: '1' })).status, 400);
  r = await hit('POST', { action: 'unattach', short: 'Defense' }); assert.deepStrictEqual((await r.json()).attached, {});
  n++; console.log('ok  a subcommittee\'s bill is attached, refused when wrong, and cleared');
  const broken = { ...env, HLS_CACHE: { async get() { throw new Error('KV down'); }, async put() { throw new Error('KV down'); } } };
  r = await worker.fetch(new Request(URL_, { method: 'GET', headers: { Authorization: 'Bearer st' } }), broken, { waitUntil() {} });
  assert.strictEqual(r.status, 503);
  n++; console.log('ok  with KV down the owner is told (503), never given an empty map to save over');
})();
console.log(n + ' passed');
