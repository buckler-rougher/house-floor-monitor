#!/usr/bin/env node
// A Congress begins at noon Eastern on 03 January of each odd year. A bill number must never resolve to the previous Congress's bill:
// until then "H.R. 1" is the 119th's; from 17:00 UTC on 03 January 2027 it is the 120th's.
import assert from 'assert';
import { congressAt } from '../worker.js';
const at = (s) => congressAt(Date.parse(s));
assert.strictEqual(at('2027-01-01T23:00:00Z'), 119);
assert.strictEqual(at('2027-01-03T05:00:00Z'), 119, 'midnight is not the start');
assert.strictEqual(at('2027-01-03T16:59:59Z'), 119);
assert.strictEqual(at('2027-01-03T17:00:00Z'), 120);
assert.strictEqual(at('2028-12-31T12:00:00Z'), 120);
assert.strictEqual(at('2029-01-03T17:00:00Z'), 121);
console.log('congress-number: ok');
