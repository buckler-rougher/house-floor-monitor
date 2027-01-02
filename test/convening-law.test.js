#!/usr/bin/env node
// Reading the law that appoints a Congress's first day (lib/convening-law.js), on the wording of the real ones (govinfo: PL 104-296, 111-289, 113-201; PL 110-430 as it was summarized), and the clock that uses it.
const assert = require('assert');
const L = require('../lib/convening-law.js');
const CC = require('../lib/congress-clock.js');
const at = (s) => Date.parse(s);

const real = [
  ['Appointing the day for the convening of the first session of the One Hundred Fifth Congress.', 'The first regular session of the One Hundred Fifth Congress shall begin at noon on Tuesday, January 7, 1997.', 105, '1997-01-07'],
  ['Appointing the day for the convening of the first session of the One Hundred Eleventh Congress and for other purposes.', 'the first regular session of the One Hundred Eleventh Congress shall begin at noon on Tuesday, January 6, 2009.', 111, '2009-01-06'],
  ['Appointing the day for the convening of the first session of the One Hundred Twelfth Congress.', 'the first regular session of the One Hundred Twelfth Congress shall begin at noon on Wednesday, January 5, 2011.', 112, '2011-01-05'],
  ['Appointing the day for the convening of the first session of the One Hundred Fourteenth Congress.', 'the first regular session of the One Hundred Fourteenth Congress shall begin at noon on Tuesday, January 6, 2015.', 114, '2015-01-06'],
];
for (const [title, text, n, iso] of real) {
  assert.ok(L.isTitle(title), title);
  assert.strictEqual(L.congressOf(title), n);
  const p = L.parse(text);
  assert.ok(p, text);
  assert.strictEqual(p.congress, n);
  assert.strictEqual(p.iso, iso);
  assert.strictEqual(new Date(p.ms).getUTCHours(), 17, 'noon Eastern in January is 17:00 UTC');
}
// numbers in words, and other ways to say the time
assert.deepStrictEqual(['Tenth', 'Twentieth', 'Twenty-First', 'Twenty-Second', 'Thirtieth'].map((w) => L.congressOf(`One Hundred ${w} Congress`)), [110, 120, 121, 122, 130]);
assert.strictEqual(L.parse("the first regular session of the One Hundred Twentieth Congress shall begin at 12 o'clock meridian on Monday, January 4, 2027.").iso, '2027-01-04');
assert.strictEqual(new Date(L.parse('the first regular session of the One Hundred Twentieth Congress shall begin at 1:30 p.m. on Tuesday, January 5, 2027.').ms).toISOString(), '2027-01-05T18:30:00.000Z');
assert.strictEqual(L.parse('<p>the first regular session of the <i>One Hundred Twentieth</i> Congress shall begin at noon</p>'), null, 'no date is no answer');
assert.strictEqual(L.parse('Providing for the convening of a joint session'), null);
assert.ok(!L.isTitle('Providing for the adjournment of the two Houses'));

// The clock with a moved day: the old Congress sits until it, and a start far from 3 January is refused (a law moves it by days).
CC.setStarts({ 120: at('2027-01-06T17:00:00Z') });
assert.strictEqual(CC.congressAt(at('2027-01-03T17:00:01Z')), 119);
assert.strictEqual(CC.congressAt(at('2027-01-06T16:59:59Z')), 119);
assert.strictEqual(CC.congressAt(at('2027-01-06T17:00:00Z')), 120);
assert.strictEqual(CC.startIso(120), '2027-01-06');
assert.strictEqual(CC.sessionAt(at('2027-01-05T12:00:00Z')), 2, 'the 119th is still in its second session');
assert.strictEqual(CC.sessionAt(at('2027-01-07T12:00:00Z')), 1);
assert.strictEqual(CC.nextChangeMs(at('2027-01-01T00:00:00Z')), at('2027-01-06T17:00:00Z'));
// a start moved earlier than the default (the 120th convenes on 02 January): the Congress changes there, and stays changed
CC.setStarts({ 120: at('2027-01-02T17:00:00Z') });
assert.strictEqual(CC.congressAt(at('2027-01-02T17:00:00Z')), 120);
assert.strictEqual(CC.congressAt(at('2027-01-03T17:00:00Z')), 120);
assert.deepStrictEqual(CC.setStarts({ 120: at('2027-06-01T00:00:00Z'), 121: 'x' }), {}, 'implausible starts are refused');
assert.strictEqual(CC.congressAt(at('2027-01-03T16:59:59Z')), 119);
CC.setStarts({});
console.log('convening-law: ok');
