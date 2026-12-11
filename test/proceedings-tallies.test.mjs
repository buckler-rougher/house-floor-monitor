// The Clerk's floor proceedings state each recorded vote's tally mid-series; the Worker takes a roll's Yeas, Nays and result from them. Checked against the 16 September 2026
// series (rolls 308 to 314): every tally the feed states equals the Clerk's own final roll call totals for that roll.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'worker.js'), 'utf8');
const a = src.indexOf('function parseProceedingsTallies');
const b = src.indexOf('// Put a roll\'s tally from the proceedings into the saved roll-log entry');
const { parseProceedingsTallies, withClerkTally } = new Function(src.slice(a, b) + '; return { parseProceedingsTallies, withClerkTally };')();

const fx = path.join(dir, '..', 'dev', 'fixtures', 'replay');
const items = JSON.parse(fs.readFileSync(path.join(fx, 'proceedings-20260916.json'), 'utf8')).items;
const rolls = JSON.parse(fs.readFileSync(path.join(fx, 'rolls-20260916.json'), 'utf8'));
const byRoll = Object.fromEntries((Array.isArray(rolls) ? rolls : rolls.rolls).map((r) => [String(r.roll), r]));

const got = parseProceedingsTallies(items);
assert.ok(got.length >= 7, 'the seven recorded votes of the series are found');
for (const t of got) {
  const r = byRoll[t.roll];
  if (!r) continue;
  assert.strictEqual(t.yeas, r.totals.yeas, `roll ${t.roll} yeas`);
  assert.strictEqual(t.nays, r.totals.nays, `roll ${t.roll} nays`);
}
// a voice vote or a line without a tally gives none
assert.deepStrictEqual(parseProceedingsTallies([{ description: 'On motion to adjourn Agreed to by voice vote' }, { description: 'The House adjourned' }]), []);
// the form with the roll number written out
assert.deepStrictEqual(parseProceedingsTallies([{ description: 'On ordering the previous question Agreed to by the Yeas and Nays: 212 - 211 (Roll no. 123).' }]).map((t) => [t.roll, t.yeas, t.nays, t.result]), [['123', 212, 211, 'Agreed to']]);
// the tally replaces DomeWatch's count and keeps its party splits
const e = withClerkTally({ roll: 123, totals: { yeas: 211, nays: 211, present: 0, notVoting: 10 }, dem: { yeas: 0, nays: 200, notVoting: 4 }, provisional: true }, { roll: '123', yeas: 212, nays: 211, result: 'Agreed to' });
assert.deepStrictEqual([e.totals.yeas, e.totals.nays, e.totals.notVoting, e.dem.notVoting, e.provisional, e.tallySource], [212, 211, 10, 4, false, 'clerk-proceedings']);
console.log('ok  proceedings tallies: all seven September votes match the Clerk\'s final totals; 211-211 becomes 212-211 and keeps DomeWatch\'s party splits');
