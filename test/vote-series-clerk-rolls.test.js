// The Vote Series panel on 15 December 2026 (Evan's phone screenshot, 17:11): the Worker's roll log held only rolls 359 and 360 of the evening's five, so the row for
// 358 (previous question, H.Res. 1699) read pending beside a failed rule, and 1696's roll (362) had no result at all. The Clerk's roll calls have every roll; the page now fills the gaps from them.
// Also pins the tally dash (the figure dash, "212‒216", never an en dash) and the label of a suspension on a resolution ("Suspend the Rules and Agree", not "Pass").
const fs = require('fs');
const path = require('path');
const assert = require('assert');
require('../lib/bill-id.js');
const BillId = globalThis.BillId;
const { extractFunction, extractConst } = require('./helpers/app-source.js');

const make = new Function('BillId', `
  let floorData = {}, rollLog = [], workerRollLog = [], clerkRolls = [];
  const specialRulesMap = new Map(), billDataMap = new Map();
  ${extractFunction('normalizeBillIdForRules')}
  ${extractFunction('extractBillNormFromText')}
  ${extractConst('ACTION_QUESTION_PATTERNS')}
  ${extractFunction('questionMatchesAction')}
  ${extractConst('PROCEDURAL_TL_ACTIONS')}
  ${extractFunction('isFloorVoteInProgress')}
  ${extractFunction('getActiveRollNumber')}
  ${extractFunction('rollPassed')}
  ${extractConst('isProvisionalRoll')}
  ${extractFunction('getVoteTlStatusDetail')}
  ${extractFunction('resolveVoteSeriesStatuses')}
  ${extractFunction('provisionalRollFor')}
  ${extractConst('heldLiveTallies')}
  ${extractConst('HELD_TALLY_MS')}
  ${extractFunction('voteTlResultText')}
  ${extractFunction('getVoteTlAbsences')}
  ${extractFunction('buildAbsenceHtml')}
  ${extractFunction('voteTlLabelAndDesc')}
  ${extractFunction('clerkRollEntry')}
  ${extractFunction('mergeClerkRolls')}
  return {
    useWorker(w) { workerRollLog = w; rollLog = mergeClerkRolls(w, clerkRolls); },
    useClerk(c) { clerkRolls = c.map(clerkRollEntry); rollLog = mergeClerkRolls(workerRollLog, clerkRolls); },
    setFloor(f) { floorData = f; }, log: () => rollLog, statuses: resolveVoteSeriesStatuses, result: voteTlResultText, absences: getVoteTlAbsences, absHtml: buildAbsenceHtml, label: voteTlLabelAndDesc, specialRulesMap, billDataMap,
  };`)(BillId);

const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'vote-series-2026-12-15-rolls.json'), 'utf8'));
// the evening's five rows, in the Whip notice's order
const rows = [['H.Res. 1699', 'previous question'], ['H.Res. 1699', null], ['H.Res. 1698', 'previous question'], ['H.Res. 1698', null], ['H.Res. 1696', 'suspension']];
let n = 0;
const ok = (name, fn) => { make.useWorker([]); make.useClerk([]); fn(); n++; console.log('ok  ' + name); };
const statuses = () => make.statuses(rows.map(([billId, action]) => ({ billId, action })));

ok('without the Clerk, the Worker\'s two rolls leave rows 1, 4, and 5 pending (the bug)', () => {
  make.useWorker(data.workerLog.map((e) => ({ ...e, updatedAt: '2026-12-15T22:02:04.463Z' })));
  assert.deepStrictEqual(statuses(), ['pending', 'failed', 'passed', 'pending', 'pending']);
});

ok('with the Clerk\'s rolls the five rows all have their results, in the right place', () => {
  make.useWorker(data.workerLog.map((e) => ({ ...e, updatedAt: '2026-12-15T22:02:04.463Z' })));
  make.useClerk(data.clerk);
  assert.deepStrictEqual(statuses(), ['passed', 'failed', 'passed', 'passed', 'failed']);
  assert.deepStrictEqual(make.log().map((e) => e.roll), ['358', '359', '360', '361', '362']);
});

ok('the tallies use the figure dash, never the en dash', () => {
  make.useWorker(data.workerLog.map((e) => ({ ...e, updatedAt: '2026-12-15T22:02:04.463Z' })));
  make.useClerk(data.clerk);
  const text = rows.map(([b, a], i) => make.result(b, statuses()[i], a));
  assert.deepStrictEqual(text, ['PASSED 213‒210', 'FAILED 212‒216', 'PASSED 212‒211', 'PASSED 213‒211', 'FAILED 220‒202']);
  assert(!text.some((t) => t.includes('–')), 'no en dash in a tally');
});

ok('absences come from the Clerk\'s party splits when the Worker has no entry: roll 362 had D 1 and R 8 not voting', () => {
  make.useClerk(data.clerk);
  const a = make.absences('H.Res. 1696', 'failed', 'suspension');
  assert.deepStrictEqual(a, { d: 1, r: 8, i: 0 });
  assert.strictEqual(make.absHtml(a, 'failed'), '<span class="absent-d">D 1</span> · <span class="absent-r">R 8</span> · 9 absent');
});

ok('the Worker\'s own entry for a roll is kept, and only a provisional one gives way to the Clerk\'s', () => {
  const worker = data.workerLog.map((e) => ({ ...e, updatedAt: '2026-12-15T22:02:04.463Z' }));
  make.useWorker(worker);
  make.useClerk(data.clerk);
  const e359 = make.log().find((e) => e.roll === '359');
  assert.strictEqual(e359.tallySource, undefined, 'the Worker\'s entry for 359 stays');
  make.useWorker(worker.map((e) => (e.roll === '360' ? { ...e, provisional: true, totals: { ...e.totals, yeas: 211 } } : e)));
  const e360 = make.log().find((e) => e.roll === '360');
  assert.strictEqual(e360.tallySource, 'clerk-roll');
  assert.strictEqual(e360.totals.yeas, 212, 'the Clerk\'s final tally replaces the provisional 211');
});

ok('a suspension on a resolution is "Suspend the Rules and Agree"; on a bill it is "and Pass"', () => {
  assert.strictEqual(make.label('H.Res. 1696', 'x', 'suspension').label, 'H.Res. 1696 (Suspend the Rules and Agree)');
  assert.strictEqual(make.label('H.Con.Res. 126', 'x', 'suspension').label, 'H.Con.Res. 126 (Suspend the Rules and Agree)');
  assert.strictEqual(make.label('H.R. 11373', 'x', 'suspension').label, 'H.R. 11373 (Suspend the Rules and Pass)');
  assert.strictEqual(make.label('H.J.Res. 7', 'x', 'suspension').label, 'H.J.Res. 7 (Suspend the Rules and Pass)');
});

ok('only one row is ever active: a live previous question that names no measure lights the first previous question row, not both', () => {
  make.useClerk(data.clerk.filter((r) => r.roll === '358'));
  make.setFloor({ currentStatus: { value: 'vote' }, rollCall: { number: '360', question: 'On Ordering the Previous Question', bill: {} } });
  const st = statuses();
  assert.strictEqual(st.filter((s) => s === 'active').length, 1, st.join());
  assert.strictEqual(st[2], 'active', 'the first previous question row still waiting is the vote on the floor');
  make.setFloor({});
});

console.log(n + ' passed');
