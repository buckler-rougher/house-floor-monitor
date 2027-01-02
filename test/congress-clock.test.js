#!/usr/bin/env node
// The Congress and session by the clock, with the clock pinned: a Congress begins at noon Eastern (17:00 UTC) on 3 January of each odd year, not at midnight, and not when a Clerk or Congress.gov file says so.
// Also the things that hang off it: hand-set bills and bill attachments belong to the Congress they were made in, and no runtime file falls back to a typed Congress number.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const CC = require('../lib/congress-clock.js');
globalThis.CongressClock = CC;
const at = (s) => Date.parse(s);

assert.strictEqual(CC.congressAt(at('2025-01-03T16:59:59Z')), 118);
assert.strictEqual(CC.congressAt(at('2025-01-03T17:00:00Z')), 119);
assert.strictEqual(CC.congressAt(at('2027-01-01T23:00:00Z')), 119, 'the new year is not the new Congress');
assert.strictEqual(CC.congressAt(at('2027-01-03T05:00:00Z')), 119, 'midnight on 03 January is not the start');
assert.strictEqual(CC.congressAt(at('2027-01-03T16:59:59Z')), 119);
assert.strictEqual(CC.congressAt(at('2027-01-03T17:00:00Z')), 120);
assert.strictEqual(CC.congressAt(at('2028-06-01T12:00:00Z')), 120);
assert.strictEqual(CC.congressAt(at('2029-01-03T17:00:00Z')), 121);

assert.strictEqual(CC.sessionAt(at('2025-06-01T12:00:00Z')), 1);
assert.strictEqual(CC.sessionAt(at('2026-01-03T16:59:59Z')), 1);
assert.strictEqual(CC.sessionAt(at('2026-01-03T17:00:00Z')), 2);
assert.strictEqual(CC.sessionAt(at('2027-01-01T23:00:00Z')), 2, 'the 119th is in its second session until 03 January 2027');
assert.strictEqual(CC.sessionAt(at('2027-01-03T17:00:00Z')), 1, 'the 120th begins in session 1');
assert.strictEqual(CC.sessionAt(at('2028-01-03T17:00:00Z')), 2);

assert.strictEqual(CC.startIso(119), '2025-01-03');
assert.strictEqual(CC.startIso(120), '2027-01-03');
assert.strictEqual(CC.startMs(120), at('2027-01-03T17:00:00Z'));
assert.deepStrictEqual([119, 120, 121, 122, 111, 112, 113].map(CC.ordinal), ['119th', '120th', '121st', '122nd', '111th', '112th', '113th']);
assert.strictEqual(CC.now(at('2027-01-03T16:00:00Z')).banner, '119th Congress • Session 2');
assert.strictEqual(CC.now(at('2027-01-03T17:00:00Z')).banner, '120th Congress • Session 1');

// An appropriations bill attached by hand keeps the Congress it was attached in; one attached before that was kept is read by its date.
const AP = require('../lib/appropriations.js');
const made = AP.applyAttached([], { Defense: { number: 4000, at: '2026-11-20' }, Agriculture: { number: 77, at: '2027-02-01' }, 'Energy and Water': { number: 9, at: '2027-02-01', congress: 120 } }, 120);
const by = Object.fromEntries(made.map((b) => [b.short, b.congress]));
assert.strictEqual(by.Defense, 119, 'attached in the 119th: still the 119th after the 120th convenes');
assert.strictEqual(by.Agriculture, 120);
assert.strictEqual(by['Energy and Water'], 120);

// Hand-set bills from before the Congress began are not applied to it (H.R. 1 of the 119th is not H.R. 1 of the 120th).
import('../lib/bill-overrides.mjs').then(({ currentOnly }) => {
  const map = { HR1: { hidden: true, at: '2026-12-01' }, HR2: { hidden: true, at: '2027-01-03' }, HR3: { title: 'x' } };
  assert.deepStrictEqual(Object.keys(currentOnly(map, CC.startIso(120))).sort(), ['HR2', 'HR3']);
  assert.deepStrictEqual(Object.keys(currentOnly(map, CC.startIso(119))).sort(), ['HR1', 'HR2', 'HR3']);

  // No runtime file names a Congress or a session by a typed number. Each of these once did, and each would have kept asking for the 119th. What remains is a historical reference (a document of the 119th).
  const root = path.join(__dirname, '..');
  const files = ['app.js', 'senate.js', 'worker.js', ...fs.readdirSync(path.join(root, 'lib')).filter((f) => /\.(js|mjs)$/.test(f) && !/^(house-rule-clauses|house-rules-redline|whats-new|congress-clock|rule-modal)\.js$/.test(f)).map((f) => 'lib/' + f)];
  const hits = [];
  for (const f of files) {
    fs.readFileSync(path.join(root, f), 'utf8').split('\n').forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '');
      if (/(\|\||\?\?)\s*119\b|CongressNum=119|\/bill\/119\b|committee-meeting\/119\b|'119'|congress[^=\n]{0,12}===?\s*119\b/.test(code)) hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
  assert.deepStrictEqual(hits, [], 'a typed Congress number:\n' + hits.join('\n'));
  console.log('congress-clock: ok');
});
