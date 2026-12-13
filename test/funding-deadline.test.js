#!/usr/bin/env node
//
// lib/funding-deadline.js: the date a continuing resolution funds the government through. test/funding-cr-excerpt.txt is sections 105 to 107 of the real enrolled
// H.R. 6500 (P.L. 119-103); the whole resolution names December 11, 2026 forty times, so what is pinned is that ONLY section 106's last item is read. No network.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const FD = require('../lib/funding-deadline.js');
const excerpt = fs.readFileSync(path.join(__dirname, 'funding-cr-excerpt.txt'), 'utf8');

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

ok('the real section 106 gives its third item, December 11, 2026', () => {
  assert.strictEqual(FD.parse(excerpt), '2026-12-11');
});

ok('a date elsewhere in the text, even earlier or first, is not the deadline', () => {
  const noise = 'Sec. 157. (a) Notwithstanding section 106, through November 20, 2026, a rule shall not take effect. Sec. 158. Until October 1, 2026, nothing. ';
  assert.strictEqual(FD.parse(noise + excerpt), '2026-12-11');
});

ok('markup is ignored, and the item with only a date is the one taken even when the list is longer', () => {
  const html = '<p>Sec. 106. Unless otherwise provided, funds shall be available until whichever of the following first occurs:</p><p>(1) The enactment of an appropriation.</p><p>(2) The enactment of the Act.</p><p>(3) The enactment of a joint resolution.</p><p>(4) January&nbsp;30, 2027.</p><p>Sec. 107. Expenditures.</p>';
  assert.strictEqual(FD.parse(html), '2027-01-30');
});

ok('no section 106 clause, or no date in it, is null: a deadline is never guessed', () => {
  assert.strictEqual(FD.parse('Sec. 157. Through December 11, 2026, a rule shall not take effect.'), null);
  assert.strictEqual(FD.parse('Sec. 106. Funds shall be available until whichever of the following first occurs: (1) The enactment of an appropriation. Sec. 107. Next.'), null);
  assert.strictEqual(FD.parse(''), null);
  assert.strictEqual(FD.parse(null), null);
});

ok('pick: the newest continuing resolution for the year, enacted only; a regular act or another year\'s is not one', () => {
  const law = (number, title, date, laws = [{ number: '119-1', type: 'Public Law' }]) => ({ type: 'HR', number, title, laws, latestAction: { actionDate: date } });
  const r = FD.pick([
    law('7147', 'Homeland Security and Further Additional Continuing Appropriations Act, 2026.', '2026-04-30'),
    law('6500', 'Continuing Appropriations and Extensions Act, 2027', '2026-09-02'),
    law('7148', 'Consolidated Appropriations Act, 2026', '2026-02-03'),
    law('9000', 'Further Continuing Appropriations Act, 2027', '2026-11-20'),
    law('9001', 'Further Continuing Appropriations Act, 2027', '2026-11-30', []),
  ], 2027);
  assert.strictEqual(r.number, '9000', 'the one without a law number is not enacted');
  assert.strictEqual(FD.pick([law('7147', 'Further Continuing Appropriations Act, 2026', '2026-04-30')], 2027), null);
  assert.strictEqual(FD.pick([], 2027), null);
});

ok('days counts whole days to the date', () => {
  assert.strictEqual(FD.days('2026-12-11', '2026-10-10'), 62);
  assert.strictEqual(FD.days('2026-12-11', '2026-12-11'), 0);
  assert.strictEqual(FD.days('2026-12-11', '2026-12-12'), -1);
});

ok('fiscalYear: the year that is running today; it rolls on 1 October', () => {
  assert.strictEqual(FD.fiscalYear('2026-10-10'), 2027);
  assert.strictEqual(FD.fiscalYear('2026-09-30'), 2026);
  assert.strictEqual(FD.fiscalYear('2026-10-01'), 2027);
  assert.strictEqual(FD.fiscalYear('2027-04-15'), 2027, 'next spring, when the list has moved on to FY2028, the funding is still FY2027\'s');
  assert.strictEqual(FD.fiscalYear('2027-12-31'), 2028);
});

ok('expires: the sections with a capitalized heading that name the end date, in order, once each; not the general provisions, not housekeeping, not another date', () => {
  const text = '<pre>Sec. 157. (a) Notwithstanding section 106, through December 11, 2026, a rule shall not take effect. '
    + 'SEC. 2003. FOOD FOR PEACE ACT. Section 408 of the Food for Peace Act is applied by substituting ``December 11, 2026\'\' for ``December 31, 2025\'\'. '
    + 'SEC. 2011. CYBERSECURITY INFORMATION SHARING ACT OF 2015. Section 111 is amended by striking ``September 30, 2026\'\' and inserting ``December 11, 2026\'\'. '
    + 'SEC. 2012. DEFINITIONS. In this division, until December 11, 2026. '
    + 'SEC. 2013. A SECTION WITH ANOTHER DATE. Amended by inserting ``January 30, 2027\'\'. '
    + 'SEC. 4101. EXTENSION OF AUTHORITY FOR COLLECTION OF COPAYMENTS FOR HOSPITAL CARE. Amended: inserting ``December 11, 2026\'\'. '
    + 'SEC. 2003. FOOD FOR PEACE ACT. Again, December 11, 2026.</pre>';
  assert.deepStrictEqual(FD.expires(text, '2026-12-11'), ['FOOD FOR PEACE ACT', 'CYBERSECURITY INFORMATION SHARING ACT OF 2015', 'EXTENSION OF AUTHORITY FOR COLLECTION OF COPAYMENTS FOR HOSPITAL CARE']);
});

ok('expires: a date that is not a date, or a text with no such sections, is an empty list', () => {
  assert.deepStrictEqual(FD.expires('SEC. 1. SOMETHING. December 11, 2026 here. ', 'soon'), []);
  assert.deepStrictEqual(FD.expires('', '2026-12-11'), []);
  assert.deepStrictEqual(FD.expires(null, '2026-12-11'), []);
  assert.deepStrictEqual(FD.expires(fs.readFileSync(path.join(__dirname, 'funding-cr-excerpt.txt'), 'utf8'), '2026-12-11'), [], 'sections 105 to 107 name the date only in the clause that sets it');
});

const cr = { through: '2026-12-11', fiscalYear: 2027 };
const base = { funding: cr, fundingYear: 2027, listYear: 2027, today: '2026-12-14', unfunded: 9 };

ok('status: a resolution in date is a countdown, to the day itself', () => {
  assert.deepStrictEqual(FD.status({ ...base, today: '2026-10-10' }), { kind: 'cr', left: 62 });
  assert.deepStrictEqual(FD.status({ ...base, today: '2026-12-11' }), { kind: 'cr', left: 0 });
});

ok('status: all twelve enacted (an omnibus got through) is full-year funding, counting down to 30 September, the next deadline; a partial enactment keeps the resolution', () => {
  assert.deepStrictEqual(FD.status({ ...base, today: '2026-12-05', unfunded: 0 }), { kind: 'full', left: 299, through: '2027-09-30', fiscalYear: 2027 });
  assert.deepStrictEqual(FD.status({ ...base, today: '2027-09-30', unfunded: 0 }), { kind: 'full', left: 0, through: '2027-09-30', fiscalYear: 2027 });
  assert.strictEqual(FD.status({ ...base, today: '2027-10-01', unfunded: 0 }), null, 'the year is over');
  assert.deepStrictEqual(FD.status({ ...base, today: '2026-12-05', unfunded: 3 }), { kind: 'cr', left: 6 }, 'nine of twelve enacted: the resolution still covers the other three');
  assert.deepStrictEqual(FD.status({ ...base, today: '2026-12-05', unfunded: undefined }), { kind: 'cr', left: 6 }, 'no count yet (rows not drawn): not guessed');
  assert.deepStrictEqual(FD.status({ ...base, today: '2026-12-05', unfunded: 0, listYear: 2028 }), { kind: 'cr', left: 6 }, 'the count is of another year\'s bills: not used');
});

ok('status: all twelve enacted with no resolution at all (they passed before 1 October) is the same, from the Worker\'s year', () => {
  assert.deepStrictEqual(FD.status({ funding: null, checked: true, fundingYear: 2027, listYear: 2027, today: '2026-10-10', unfunded: 0 }), { kind: 'full', left: 355, through: '2027-09-30', fiscalYear: 2027 });
  assert.strictEqual(FD.status({ funding: null, checked: true, fundingYear: null, listYear: 2027, today: '2026-10-10', unfunded: 0 }), null, 'no year known: nothing claimed');
});

ok('status: the day after the date, with bills not enacted, is a lapse that began that day, counted in days', () => {
  assert.deepStrictEqual(FD.status({ ...base, today: '2026-12-12' }), { kind: 'lapse', since: '2026-12-12', days: 1, why: 'ended' });
  assert.deepStrictEqual(FD.status(base), { kind: 'lapse', since: '2026-12-12', days: 3, why: 'ended' });
});

ok('status: the date passed and every bill is enacted: not a lapse; it is the full-year funding, as above', () => {
  assert.strictEqual(FD.status({ ...base, unfunded: 0 }).kind, 'full');
});

ok('status: a lapse is never asserted about a different year than the list (the count would be another year\'s bills)', () => {
  assert.strictEqual(FD.status({ ...base, listYear: 2028 }), null);
});

ok('status: no resolution found for the year, the year begun, bills not enacted: a lapse since 1 October; before the year begins, or if the lookup could not say, nothing', () => {
  const none = { funding: null, checked: true, fundingYear: 2028, listYear: 2028, today: '2027-10-03', unfunded: 12 };
  assert.deepStrictEqual(FD.status(none), { kind: 'lapse', since: '2027-10-01', days: 3, why: 'none' });
  assert.strictEqual(FD.status({ ...none, checked: false }), null, 'a lookup that failed is not "none"');
  assert.strictEqual(FD.status({ ...none, today: '2027-09-30', fundingYear: 2027, listYear: 2027 }), null, 'a year with no resolution found and 365 days gone is a missed law, not a 365-day shutdown');
  assert.strictEqual(FD.status({ ...none, unfunded: 0 }).kind, 'full', 'every bill enacted: not a lapse, the year is funded to its end');
  assert.strictEqual(FD.status({ ...none, listYear: 2027 }), null);
});

ok('status: a lapse past 120 days is not asserted, from either branch', () => {
  assert.strictEqual(FD.status({ ...base, today: '2027-04-10' }).days, 120, 'day 120 still says so');
  assert.strictEqual(FD.status({ ...base, today: '2027-04-11' }), null, 'day 121 does not');
  assert.strictEqual(FD.status({ ...base, today: '2026-12-12' }).days, 1);
  assert.strictEqual(FD.status({ ...base, today: '2027-04-10', funding: { through: '2027-03-01', fiscalYear: 2027 } }).days, 40);
});

ok('status: nothing to go on is null', () => {
  assert.strictEqual(FD.status({}), null);
  assert.strictEqual(FD.status(null), null);
  assert.strictEqual(FD.status({ funding: null, checked: false }), null);
});


ok('votingDaysLeft counts scheduled days from today through the date, once each, skipping cancelled ones', () => {
  const items = [
    { date: '2026-12-01', type: 'fly-in' }, { date: '2026-12-01', type: 'vote-day' }, { date: '2026-12-02', type: 'vote-day' },
    { date: '2026-12-03', type: 'cancelled' }, { date: '2026-12-03', type: 'vote-day' }, { date: '2026-12-04', type: 'fly-out' },
    { date: '2026-12-08', type: 'added' }, { date: '2026-12-11', type: 'vote-day' }, { date: '2026-12-14', type: 'vote-day' },
  ];
  assert.strictEqual(FD.votingDaysLeft(items, '2026-12-01', '2026-12-11', true), 5, 'today counted (1, 2, 4, 8, 11)');
  assert.strictEqual(FD.votingDaysLeft(items, '2026-12-01', '2026-12-11', false), 4, 'today not counted');
  assert.strictEqual(FD.votingDaysLeft(items, '2026-12-12', '2026-12-14', true), 1);
  assert.strictEqual(FD.votingDaysLeft(items, '2026-12-15', '2026-12-30', true), 0, 'a schedule with none left says zero');
  assert.strictEqual(FD.votingDaysLeft([], '2026-12-01', '2026-12-11', true), null, 'no schedule: unknown, not zero');
});
ok('keep: a failed lookup keeps the last funding read from a law (stored, never written in code); a lookup that read the list and found nothing is trusted', () => {
  const old = { through: '2026-12-11', fiscalYear: 2027, law: '119-103' };
  const next = { through: '2027-03-19', fiscalYear: 2027, bill: 'H.R. 9100' };
  assert.strictEqual(FD.SEED, undefined, 'no date is written in the code');
  assert.strictEqual(FD.keep(old, false, null, 2027).funding.through, '2026-12-11');
  assert.strictEqual(FD.keep(old, false, null, 2027).stale, false);
  assert.strictEqual(FD.keep(old, false, next, 2027).funding.through, '2027-03-19', 'the law list still names the older resolution: the stored newer read wins');
  assert.strictEqual(FD.keep(next, false, old, 2027).funding.through, '2027-03-19', 'a live read newer than the stored one wins');
  assert.strictEqual(FD.keep(null, false, next, 2027).funding.through, '2027-03-19');
  assert.strictEqual(FD.keep(null, false, next, 2027).stale, true);
  assert.strictEqual(FD.keep(null, false, null, 2027).funding, null, 'nothing read, nothing stored: nothing claimed');
  assert.strictEqual(FD.keep(null, true, next, 2027).funding, null, 'the list was read and holds no resolution');
  assert.strictEqual(FD.keep(null, false, next, 2028).funding, null, 'another year is never claimed');
  assert.strictEqual(FD.status({ funding: FD.keep(null, false, next, 2027).funding, checked: false, fundingYear: 2027, listYear: 2027, today: '2026-12-12', unfunded: 9 }).kind, 'cr');
});

ok('pickPending: a resolution signed but not yet in the law list is found, so the next stopgap is picked up with no manual step', () => {
  const b = (number, title, text, date) => ({ type: 'HR', number, title, latestAction: { text, actionDate: date } });
  const bills = [
    b('9100', 'Further Continuing Appropriations Act, 2027', 'Signed by President.', '2026-12-11'),
    b('9101', 'Further Continuing Appropriations Act, 2027', 'Passed Senate with an amendment.', '2026-12-11'),
    b('9102', 'Some Other Act, 2027', 'Became Public Law No: 119-120.', '2026-12-11'),
    b('9103', 'Further Continuing Appropriations Act, 2026', 'Became Public Law No: 119-5.', '2026-12-11'),
  ];
  assert.strictEqual(FD.pickPending(bills, 2027, '2026-12-11').number, '9100');
  assert.strictEqual(FD.pickPending(bills, 2027, '2026-12-12'), null, 'acted on before the date already known');
  assert.strictEqual(FD.pickPending([bills[1]], 2027, null), null, 'passed but not signed is not law');
  assert.strictEqual(FD.pickPending(null, 2027, null), null);
  // and the text of such a resolution is read like any other: its section 106 ends in the new date
  assert.strictEqual(FD.parse('Sec. 106. Unless otherwise provided, funds shall be available until whichever of the following first occurs: (1) The enactment. (2) The enactment of the Act. (3) March 19, 2027. Sec. 107. X.'), '2027-03-19');
});
ok('parse: a resolution that amends section 106(3) instead of restating it (H.R. 1520, Further Continuing Appropriations Act, 2027, text as printed by Congress.gov)', () => {
  const real = 'DIVISION A--FURTHER CONTINUING APPROPRIATIONS ACT, 2027 Sec. 101. Division A of the Continuing Appropriations and Extensions Act, 2027 (Public Law 119-103) is amended-- (1) by striking the date specified in section 106(3) and inserting ``March 19, 2027\'\'; (2) in section 130, by inserting ```22-D-5';
  assert.strictEqual(FD.parse(real), '2027-03-19');
  assert.strictEqual(FD.parse('<p>(1) by striking the date specified in section 106(3) and inserting &ldquo;January 30, 2027&rdquo;;</p>'.replace(/&ldquo;/g, '\u201c')), '2027-01-30');
  assert.strictEqual(FD.parse('(1) by striking the date specified in section 130 and inserting ``March 19, 2027\'\'.'), null, 'only section 106(3) is the funding date');
});
ok('pickPending: a resolution presented to the President counts (Congress.gov prints the enrolled text and lists the law a day or more later)', () => {
  const hr1520 = { type: 'HR', number: '1520', title: 'Further Continuing Appropriations, Legislative Branch, Military Construction and Veterans Affairs, and Extensions Act, 2027', latestAction: { text: 'Presented to President.', actionDate: '2026-12-11' } };
  assert.strictEqual(FD.pickPending([hr1520], 2027, '2026-12-11').number, '1520');
});
ok('expires: a housekeeping heading such as STATEMENT OF APPROPRIATIONS is not a program', () => {
  const text = 'SEC. 101. STATEMENT OF APPROPRIATIONS. Amounts through March 19, 2027. SEC. 104. PORT OF ENTRY DONATION AUTHORITY AUTHORIZATION. Amended by striking ``December 31, 2026\'\' and inserting ``March 19, 2027\'\'. ';
  assert.deepStrictEqual(FD.expires(text, '2027-03-19'), ['PORT OF ENTRY DONATION AUTHORITY AUTHORIZATION']);
});
ok('billUrl: the Congress.gov page of the resolution, from the law list\'s own type and number', () => {
  assert.strictEqual(FD.billUrl('HR', '1520', 119), 'https://www.congress.gov/bill/119th-congress/house-bill/1520');
  assert.strictEqual(FD.billUrl('HJRES', '12', 119), 'https://www.congress.gov/bill/119th-congress/house-joint-resolution/12');
  assert.strictEqual(FD.billUrl('XYZ', '1', 119), null);
  assert.strictEqual(FD.billUrl('HR', 'abc', 119), null);
});
ok('withHand: a date set by hand on /admin stands only while it is the later one; a law that runs past it wins', () => {
  const auto = { through: '2027-03-19', bill: 'H.R. 1520', expires: ['X'] };
  assert.strictEqual(FD.withHand(auto, { through: '2026-12-11' }, {}).through, '2027-03-19', 'a hand date on the ended resolution does not hide the new law');
  assert.deepStrictEqual(FD.withHand(auto, { through: '2026-12-11' }, {}).expires, ['X']);
  const set = FD.withHand(auto, { through: '2027-04-30' }, {});
  assert.strictEqual(set.through, '2027-04-30'); assert.strictEqual(set.hand, true); assert.strictEqual(set.expires, undefined);
  assert.strictEqual(FD.withHand({ ...auto, stale: true }, { through: '2026-12-11' }, {}).through, '2026-12-11', 'a stored read does not overrule the owner');
  assert.strictEqual(FD.withHand(null, { through: '2027-01-30' }, { title: 'by hand' }).through, '2027-01-30');
  assert.strictEqual(FD.withHand(auto, {}, {}), auto);
});
ok('billUrl: the Congress.gov page of the resolution, from the law list\'s own type and number', () => {
  assert.strictEqual(FD.billUrl('HR', '1520', 119), 'https://www.congress.gov/bill/119th-congress/house-bill/1520');
  assert.strictEqual(FD.billUrl('HJRES', '12', 119), 'https://www.congress.gov/bill/119th-congress/house-joint-resolution/12');
  assert.strictEqual(FD.billUrl('XYZ', '1', 119), null);
  assert.strictEqual(FD.billUrl('HR', 'abc', 119), null);
});
console.log(`\n${n} passed`);
