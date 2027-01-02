// What the redline page calls the 120th Congress's rules resolution (lib/rules-redline-status.js, and the Worker's /api/rules-redline-status that feeds it). Congress.gov is a mock. No network.
import assert from 'node:assert';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { mock } from 'node:test';
const require = createRequire(import.meta.url);
const here = path.dirname(new URL(import.meta.url).pathname);
const R = require('../lib/rules-redline-status.js');
require('../lib/rules-redline-passages.js');
const P = globalThis.RulesRedlinePassages;
// the draft's text as Congress.gov would show a resolution: without the PDF's page furniture and line numbers
function draftText() {
  return fs.readFileSync(path.join(here, '../dev/hres5/hres5-raw.txt'), 'utf8').split('\n').filter((l) => !/VerDate|^January 1, 2027|^G:\\|^g:\\V|^\.{10,}/.test(l)).map((l) => l.replace(/ \d{1,2}$/, '')).join('\n');
}
let n = 0; const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const act = (...t) => t.map((text) => ({ text, actionDate: '2027-01-03' }));

await ok('the rules resolution is found by its title among the 120th Congress\'s resolutions, lowest number first', () => {
  const list = [{ number: '9', title: 'Providing for consideration of H.R. 1' }, { number: '6', title: 'Adopting the Rules of the House of Representatives for the One Hundred Twentieth Congress, and for other purposes.' }, { number: '5', title: 'Adopting the rules of the House of Representatives for the One Hundred Twentieth Congress, and for other purposes.' }];
  assert.strictEqual(R.findResolution(list).number, '5');
  assert.strictEqual(R.findResolution([{ number: '9', title: 'Something else' }]), null);
  assert.strictEqual(R.findResolution([]), null);
});
await ok('agreed, failed or introduced is read from all the actions, since the last one is the motion to reconsider', () => {
  assert.strictEqual(R.classify(act('Introduced in House', 'Referred to the House Committee on Rules.')).state, 'introduced');
  const a = R.classify(act('Motion to reconsider laid on the table Agreed to without objection.', 'On agreeing to the resolution Agreed to by the Yeas and Nays: 219 - 213 (Roll no. 1).', 'Introduced in House'));
  assert.deepStrictEqual(a, { state: 'agreed', date: '2027-01-03' });
  assert.strictEqual(R.classify(act('On agreeing to the resolution Failed by the Yeas and Nays: 200 - 230 (Roll no. 1).', 'Introduced in House')).state, 'failed');
  assert.strictEqual(R.classify(act('Motion to reconsider laid on the table Agreed to without objection.', 'Introduced in House')).state, 'introduced');
  assert.strictEqual(R.classify([]).state, 'introduced');
});
await ok('the draft\'s own text compares as the same; a changed passage or a much shorter text does not; no text is unknown', () => {
  const raw = draftText();
  assert.strictEqual(R.compare(raw, P).same, true);
  assert.strictEqual(R.compare(raw.replace(/Committee/g, 'Panel'), P).same, false);
  assert.strictEqual(R.compare(raw.slice(0, raw.length / 2), P).same, false);
  assert.strictEqual(R.compare('', P), null);
});
await ok('the words: unchanged for a draft; a warning, never a claim of adoption, when the adopted text differs or was not compared', () => {
  assert.strictEqual(R.wording({ state: 'draft' }, '2027-01-01'), null);
  const same = R.wording({ state: 'agreed', number: '5', date: '2027-01-03', same: true, url: 'https://www.congress.gov/x' }, '2027-01-01');
  assert.match(same.lede, /agreed to H\.Res\. 5 on 03 January 2027/); assert.strictEqual(same.pill, '120th rules');
  for (const s of [false, null]) {
    const w = R.wording({ state: 'agreed', number: '5', date: '2027-01-03', same: s }, '2027-01-01');
    assert.match(w.lede, /shows the draft, not the rules the House adopted/); assert.strictEqual(w.pill, '120th draft');
  }
  assert.match(R.wording({ state: 'failed', number: '5', date: '2027-01-03' }, '2027-01-01').lede, /did not agree/);
  assert.match(R.wording({ state: 'introduced', number: '5', same: false }, '2027-01-01').lede, /differs from that draft/);
});

// the Worker's endpoint, with Congress.gov as a mock
process.env.X = '1';
const worker = (await import('../worker.js')).default;
const raw = draftText();
let mode = {};
globalThis.fetch = async (u) => {
  u = String(u);
  if (/\/v3\/bill\/120\/hres\?/.test(u)) return new Response(JSON.stringify({ bills: mode.none ? [] : [{ number: '5', title: 'Adopting the Rules of the House of Representatives for the One Hundred Twentieth Congress, and for other purposes.' }] }));
  if (/\/hres\/5\/actions/.test(u)) return new Response(JSON.stringify({ actions: mode.agreed ? act('Motion to reconsider laid on the table Agreed to without objection.', 'On agreeing to the resolution Agreed to by the Yeas and Nays: 219 - 213 (Roll no. 1).') : act('Introduced in House') }));
  if (/\/hres\/5\/text/.test(u)) return new Response(JSON.stringify({ textVersions: [{ date: '2027-01-03', type: 'Agreed to House', formats: [{ type: 'PDF', url: 'https://www.congress.gov/x.pdf' }, { type: 'Formatted Text', url: 'https://www.congress.gov/x.htm' }] }] }));
  if (u === 'https://www.congress.gov/x.htm') return new Response('<html><body>' + (mode.differs ? raw.replace(/Committee on Ethics/g, 'Panel on Ethics') : raw)+ '</body></html>');
  return new Response('', { status: 404 });
};
// the Worker remembers an answer in memory for a while: each question is asked a day later
mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-03T12:00:00Z') });
const ask = async (env) => { mock.timers.tick(24 * 3600 * 1000); const r = await worker.fetch(new Request('https://api.evanhollander.org/house-floor/api/rules-redline-status'), env); return { status: r.status, body: await r.json() }; };
const fresh = (key = 'k') => { const store = new Map(); return { CONGRESS_API_KEY: key, HLS_CACHE: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); }, delete: async () => {} } }; };

await ok('no key: a draft, and the page keeps its wording', async () => { assert.deepStrictEqual((await ask(fresh(''))).body, { state: 'draft' }); });
await ok('nothing introduced yet: a draft', async () => { mode = { none: true }; const r = await ask(fresh()); assert.strictEqual(r.status, 200); assert.strictEqual(r.body.state, 'draft'); });
await ok('introduced, and its text matches the draft', async () => { mode = {}; const b = (await ask(fresh())).body; assert.strictEqual(b.state, 'introduced'); assert.strictEqual(b.number, '5'); assert.strictEqual(b.same, true); });
await ok('agreed to, with the same text', async () => { mode = { agreed: true }; const b = (await ask(fresh())).body; assert.strictEqual(b.state, 'agreed'); assert.strictEqual(b.date, '2027-01-03'); assert.strictEqual(b.same, true); assert.match(b.url, /house-resolution\/5$/); });
await ok('agreed to, with amended text: the page is told it differs', async () => { mode = { agreed: true, differs: true }; const b = (await ask(fresh())).body; assert.strictEqual(b.state, 'agreed'); assert.strictEqual(b.same, false); });
console.log(`rules-redline-status: ${n} passed`);
