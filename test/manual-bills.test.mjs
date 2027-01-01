#!/usr/bin/env node
//
// Measures added to the schedule by hand (lib/manual-bills.mjs): an entry becomes a schedule row only for its own week and section, a measure the schedule already lists is not
// added twice, and an entry with no id or title is ignored. No network.

import assert from 'node:assert';
import worker from '../worker.js';
import { manualRows, cleanAddition, withAddition } from '../lib/manual-bills.mjs';
import '../lib/bill-id.js';
import { mock } from 'node:test';
// The mock sources are the 119th Congress's: pin the clock to 20 December 2026 so the test does not fail when the 120th convenes (noon EST on 03 January 2027).
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-20T17:00:00Z') });

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const list = [
  { week: '2026-12-07', section: 'rule', id: 'S. 4668', title: 'Protect College Sports Act of 2026' },
  { week: '2026-12-14', section: 'rule', id: 'H.R. 1', title: 'Next week' },
  { week: '2026-12-07', section: 'suspension', id: 'H.R. 2', title: 'Under suspension' },
  { week: '2026-12-07', section: 'rule', id: '', title: 'No id' },
  { week: '2026-12-07', section: 'rule', id: 'H.R. 3', title: '' },
];
const none = () => false;

ok('an entry becomes a row the schedule reader understands, for its week and section only', () => {
  const rows = manualRows(list, '2026-12-07', 'rule', none);
  assert.strictEqual(rows, '<tr class="floorItem"><td class="legisNum">S. 4668</td><td class="floorText">Protect College Sports Act of 2026</td></tr>');
});
ok('another week, or another section, gets nothing from it', () => {
  assert.strictEqual(manualRows(list, '2026-12-21', 'rule', none), '');
  assert.strictEqual(manualRows(list, '2026-12-07', 'may', none), '');
  assert.ok(manualRows(list, '2026-12-07', 'suspension', none).includes('H.R. 2'));
});
ok('a measure the schedule already lists is not added again', () => {
  assert.strictEqual(manualRows(list, '2026-12-07', 'rule', (id) => id === 'S. 4668'), '');
});
ok('markup in an entry cannot become markup in the row', () => {
  const rows = manualRows([{ week: 'w', section: 'rule', id: 'S. 1', title: 'A <b>bold</b> act' }], 'w', 'rule', none);
  assert.ok(!rows.includes('<b>'));
});

const parse = (x) => globalThis.BillId.parseBillId(x);
ok('an entry is checked: the bill is normalised, the week must be a Monday, a title is required', () => {
  assert.deepStrictEqual(cleanAddition({ week: '2026-12-07', section: 'rule', id: 's4668', title: ' Protect  College Sports Act ' }, parse).entry, { week: '2026-12-07', section: 'rule', id: 'S. 4668', title: 'Protect College Sports Act' });
  assert.ok(cleanAddition({ week: '2026-12-08', section: 'rule', id: 'S. 1', title: 't' }, parse).error);
  assert.ok(cleanAddition({ week: '2026-12-07', section: 'rule', id: 'S. 1 and more', title: 't' }, parse).error);
  assert.strictEqual(cleanAddition({ week: '2026-12-07', section: 'rule', id: 'S. 1', title: '' }, parse).entry.title, '', 'a blank title is allowed: it is looked up');
  assert.ok(cleanAddition({ week: '2026-12-07', section: 'other', id: 'S. 1', title: 't' }, parse).error);
});
ok('adding the same bill again replaces it, and weeks long past are dropped', () => {
  const e = { week: '2026-12-07', section: 'rule', id: 'S. 1', title: 'new' };
  const out = withAddition([{ week: '2026-12-07', section: 'rule', id: 'S. 1', title: 'old' }, { week: '2026-10-05', section: 'rule', id: 'H.R. 9', title: 'stale' }], e, '2026-12-08');
  assert.deepStrictEqual(out, [e]);
});

// the route
const store = new Map(); const deleted = [];
const env = { ADMIN_TOKEN: 'tok', HLS_CACHE: { async get(k) { return store.has(k) ? store.get(k) : null; }, async put(k, v) { store.set(k, v); }, async delete(k) { deleted.push(k); store.delete(k); } } };
const URL_ = 'https://api.evanhollander.org/house-floor/api/admin/schedule-additions';
const hit = (method, body, token = 'tok') => worker.fetch(new Request(URL_, { method, headers: { Origin: 'https://house-floor.evanhollander.org', ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} });
const entry = { action: 'add', week: '2026-12-07', section: 'rule', id: 'S. 4668', title: 'Protect College Sports Act of 2026' };
await (async () => {
  let r = await hit('GET', null, null); assert.strictEqual(r.status, 404);
  r = await hit('GET', null, 'wrong'); assert.strictEqual(r.status, 404);
  n++; console.log('ok  without the token the route is a 404');
  r = await hit('POST', entry); assert.strictEqual(r.status, 200);
  assert.strictEqual((await r.json()).entries.length, 1);
  assert.ok(deleted.includes('bills-weekly-v14'), 'the bills answer is dropped');
  r = await hit('GET'); assert.deepStrictEqual((await r.json()).entries.map((e) => e.id), ['S. 4668']);
  n++; console.log('ok  an added measure is kept and listed, and the bills answer is dropped so it shows at once');
  r = await hit('POST', { ...entry, id: 'nonsense' }); assert.strictEqual(r.status, 400);
  n++; console.log('ok  a bad bill number is a 400, with the reason');
  r = await hit('POST', { action: 'remove', week: entry.week, section: entry.section, id: entry.id }); assert.deepStrictEqual((await r.json()).entries, []);
  n++; console.log('ok  removing it empties the list');
  r = await worker.fetch(new Request(URL_, { method: 'OPTIONS', headers: { Origin: 'https://house-floor.evanhollander.org' } }), env, { waitUntil() {} });
  assert.ok(/Authorization/.test(r.headers.get('Access-Control-Allow-Headers')));
  n++; console.log('ok  the preflight allows the Authorization header');
})();

// a blank title is looked up from the bill number
await (async () => {
  const realFetch = globalThis.fetch; let asked;
  const put = (code, body) => { globalThis.fetch = async (u) => { asked = String(u); return new Response(JSON.stringify(body), { status: code }); }; };
  const add = (e, id) => worker.fetch(new Request(URL_, { method: 'POST', headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'add', week: '2026-12-07', section: 'rule', id }) }), e, { waitUntil() {} });
  const e2 = { ADMIN_TOKEN: 'tok', CONGRESS_API_KEY: 'key', HLS_CACHE: { async get() { return null; }, async put() {}, async delete() {} } };
  put(200, { bill: { title: 'Protect College Sports Act of 2026' } });
  let r = await add(e2, 's4668'); assert.strictEqual(r.status, 200);
  assert.strictEqual((await r.json()).entries[0].title, 'Protect College Sports Act of 2026');
  assert.ok(/\/bill\/119\/s\/4668\?/.test(asked), asked);
  n++; console.log('ok  a blank title is looked up from Congress.gov by the bill number');
  put(404, {}); r = await add(e2, 'H.R. 9999'); assert.strictEqual(r.status, 422); assert.ok(/no H\.R\. 9999/.test((await r.json()).error));
  n++; console.log('ok  a bill Congress.gov does not have is refused with a reason, and nothing is saved');
  globalThis.fetch = realFetch;
})();

// KV failing must never open the route, and must never wipe the list
await (async () => {
  const broken = { ADMIN_TOKEN: 'tok', SCHEDULE_TOKEN: 'st', HLS_CACHE: { async get() { throw new Error('KV down'); }, async put() { throw new Error('KV down'); }, async delete() { throw new Error('KV down'); } } };
  const as = (e, token, method = 'GET', body) => worker.fetch(new Request(URL_, { method, headers: { Authorization: token ? 'Bearer ' + token : '', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), e, { waitUntil() {} });
  assert.strictEqual((await as(broken, null)).status, 404);
  assert.strictEqual((await as(broken, 'wrong')).status, 404);
  assert.strictEqual((await as({ ...broken, HLS_CACHE: undefined }, 'wrong')).status, 404);
  n++; console.log('ok  with KV down, a stranger still gets the 404 (the token is checked before KV is touched)');
  assert.strictEqual((await as({}, 'tok')).status, 404, 'with neither token set the route is closed');
  assert.strictEqual((await as({ SCHEDULE_TOKEN: 'st', HLS_CACHE: broken.HLS_CACHE }, 'tok')).status, 404, 'ADMIN_TOKEN is not accepted when only the schedule token is set');
  n++; console.log('ok  with no token set the route is closed, and each token opens only what it is set for');
  assert.strictEqual((await as(broken, 'st')).status, 503);
  n++; console.log('ok  the owner with KV down is told so (503), not given an empty list');
  const keep = new Map([['schedule-additions-v1', JSON.stringify([{ week: '2026-12-07', section: 'rule', id: 'S. 1', title: 'kept' }])]]);
  let puts = 0;
  const flaky = { ADMIN_TOKEN: 'tok', HLS_CACHE: { async get(k) { if (puts === 0 && flaky.failRead) throw new Error('read failed'); return keep.get(k) ?? null; }, async put(k, v) { puts++; keep.set(k, v); }, async delete() {} }, failRead: true };
  const r = await as(flaky, 'tok', 'POST', { action: 'add', week: '2026-12-14', section: 'rule', id: 'S. 2', title: 'new' });
  assert.strictEqual(r.status, 503);
  assert.strictEqual(puts, 0);
  assert.ok(keep.get('schedule-additions-v1').includes('kept'));
  n++; console.log('ok  an add while KV cannot be read changes nothing, so the entries already kept are not wiped');
})();
console.log(`\n${n} passed`);
