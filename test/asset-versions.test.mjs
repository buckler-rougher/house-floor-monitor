#!/usr/bin/env node
//
// Every script and stylesheet a page loads from this site carries ?v=<hash of the file's content>, and the hash must be current.
//
// WHY THIS EXISTS (10 December 2026): the ?v= used to be a hand-typed date. Three Vote Series fixes (PRs 107 to 109) were merged and deployed but never reached
// the reader, because index.html still said app.js?v=20261209b and browsers kept the old app.js. Forgetting the bump failed nothing. Now it does.
// To fix a failure: `node dev/stamp-versions.mjs` (dev/ship.sh runs it for you), then commit the pages it changed.
import assert from 'node:assert';
import { audit, hashOf } from '../dev/stamp-versions.mjs';

const refs = audit();
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

ok('the pages reference versioned local assets at all (a rename of the pattern must not make this test vacuous)', () => {
  assert(refs.length > 50, `only ${refs.length} versioned references found`);
  assert(refs.some((r) => r.file === 'index.html' && r.ref === 'app.js'), 'index.html must load app.js?v=...');
});

ok('every referenced file exists', () => {
  const missing = refs.filter((r) => r.want === null).map((r) => `${r.file} -> ${r.ref}`);
  assert.deepStrictEqual(missing, []);
});

ok('every ?v= is the hash of the file as it is now (a changed file whose stamp was not updated is served stale from browser caches)', () => {
  const stale = refs.filter((r) => r.want !== null && r.want !== r.found).map((r) => `${r.file}: ${r.ref}?v=${r.found} should be ?v=${r.want}`);
  assert.deepStrictEqual(stale, [], `\n  stale version stamps, run: node dev/stamp-versions.mjs\n  ${stale.join('\n  ')}\n`);
});

ok('the hash changes when one byte of a file changes', () => {
  assert.strictEqual(hashOf('app.js').length, 10);
  assert.notStrictEqual(hashOf('app.js'), hashOf('worker.js'));
});

console.log(`${n} passed`);
