// How a Vote Series row gets its status (getVoteTlStatusDetail in app.js). Pins the 10 December 2026 incidents:
//  - PR 111: every Previous Question row showed the live VOTING tally, not only the rule on the floor.
//  - PR 112: a previous question that passed 212-211 showed FAILED 211-211, because the tally last seen while the vote was open was saved as the result.
// A saved roll the Worker has not yet replaced with the Clerk's final roll call is PROVISIONAL and decides nothing (for ten minutes).
const assert = require('assert');
require('../lib/bill-id.js');
const BillId = globalThis.BillId;
const { extractFunction, extractConst } = require('./helpers/app-source.js');

const make = new Function('BillId', `
  let floorData = {}, rollLog = [];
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
  ${extractFunction('provisionalRollFor')}
  ${extractConst('heldLiveTallies')}
  ${extractConst('HELD_TALLY_MS')}
  ${extractFunction('voteTlResultText')}
  return { held: heldLiveTallies, resultText: voteTlResultText, status: getVoteTlStatusDetail, set(s) { if ('floorData' in s) floorData = s.floorData; if ('rollLog' in s) rollLog = s.rollLog; }, specialRulesMap, billDataMap };`)(BillId);

const st = (billId, action) => make.status(billId, action).status;
const now = () => new Date().toISOString();
const minutesAgo = (m) => new Date(Date.now() - m * 60000).toISOString();
const entry = (roll, question, bill, yeas, nays, extra = {}) => ({ roll, question, bill, totals: { yeas, nays, present: 0, notVoting: 10 }, updatedAt: now(), ...extra });
const live = (question, legisNum) => ({ currentStatus: { value: 'vote' }, rollCall: { number: '501', question, bill: legisNum ? { legisNum } : {} } });
const PQ = 'On Ordering the Previous Question on H. Res. 1692';   // DomeWatch often names the rule here; when it does not, the roll is found by adjacency (below)
let n = 0;
const ok = (name, fn) => { make.held.clear(); make.set({ floorData: {}, rollLog: [] }); make.specialRulesMap.clear(); make.billDataMap.clear(); fn(); n++; console.log('ok  ' + name); };

ok('PR 111: with the previous question on H Res 1692 live, only the 1692 PQ row is active, not the 1691 and 1693 PQ rows, not 1692\'s own adoption row', () => {
  make.set({ floorData: live('On Ordering the Previous Question', 'H RES 1692') });
  assert.strictEqual(st('H.Res. 1692', 'previous question'), 'active');
  assert.strictEqual(st('H.Res. 1691', 'previous question'), 'pending');
  assert.strictEqual(st('H.Res. 1693', 'previous question'), 'pending');
  assert.strictEqual(st('H.Res. 1692', null), 'pending', 'the rule\'s adoption is not the vote on the floor during its previous question');
});

ok('the live roll names the measure in its question text: same result', () => {
  make.set({ floorData: live('On Ordering the Previous Question on H. Res. 1692', '') });
  assert.strictEqual(st('H.Res. 1692', 'previous question'), 'active');
  assert.strictEqual(st('H.Res. 1693', 'previous question'), 'pending');
});

ok('a live previous question that names no measure at all still marks a previous question row active (there is only one on the floor at a time)', () => {
  make.set({ floorData: live('On Ordering the Previous Question', '') });
  assert.strictEqual(st('H.Res. 1692', 'previous question'), 'active');
});

ok('when the rule\'s own adoption is live, its row is active and the PQ row of the same rule is not', () => {
  make.set({ floorData: live('On Agreeing to the Resolution', 'H RES 1692') });
  assert.strictEqual(st('H.Res. 1692', null), 'active');
  assert.strictEqual(st('H.Res. 1692', 'previous question'), 'pending');
});

ok('PR 112: a saved tally the Worker has not yet replaced (provisional, 211-211) leaves the row PENDING, never FAILED', () => {
  make.set({ rollLog: [entry('500', PQ, null, 211, 211, { provisional: true })] });
  assert.strictEqual(st('H.Res. 1692', 'previous question'), 'pending');
});

ok('PR 112 / the 212-211 case: the Clerk\'s final roll replaces the provisional 211-211 and the previous question PASSED', () => {
  const provisional = entry('500', PQ, null, 211, 211, { provisional: true });
  make.set({ rollLog: [provisional] });
  assert.strictEqual(st('H.Res. 1692', 'previous question'), 'pending');
  make.set({ rollLog: [{ ...provisional, totals: { yeas: 212, nays: 211, present: 0, notVoting: 9 }, result: 'Passed', provisional: false }] });
  assert.strictEqual(st('H.Res. 1692', 'previous question'), 'passed');
});

ok('a final 211-212 is FAILED (the rule applies both ways)', () => {
  make.set({ rollLog: [entry('500', PQ, null, 211, 212, { provisional: false })] });
  assert.strictEqual(st('H.Res. 1692', 'previous question'), 'failed');
});

ok('the PQ roll found by adjacency (the rule vote is the next roll) is also held back while provisional', () => {
  const rule = entry('501', 'On Agreeing to the Resolution', 'H RES 1692', 214, 209, { provisional: false });
  make.set({ rollLog: [entry('500', 'On Ordering the Previous Question', null, 211, 211, { provisional: true }), rule] });
  assert.strictEqual(st('H.Res. 1692', 'previous question'), 'pending');
  make.set({ rollLog: [entry('500', 'On Ordering the Previous Question', null, 212, 211, { provisional: false }), rule] });
  assert.strictEqual(st('H.Res. 1692', 'previous question'), 'passed');
});

ok('REMAINING RISK, pinned: a provisional tally older than ten minutes (the Clerk file never appeared) is read as it is', () => {
  make.set({ rollLog: [entry('500', PQ, null, 211, 211, { provisional: true, updatedAt: minutesAgo(11) })] });
  assert.strictEqual(st('H.Res. 1692', 'previous question'), 'failed', 'after ten minutes the saved tally decides; the page cannot tell a tie from a missed late change');
  make.set({ rollLog: [entry('500', PQ, null, 211, 211, { provisional: true, updatedAt: minutesAgo(9) })] });
  assert.strictEqual(st('H.Res. 1692', 'previous question'), 'pending');
});

ok('an entry with no provisional flag (a roll saved before this change) is final as it was', () => {
  make.set({ rollLog: [entry('500', PQ, null, 220, 200)] });
  assert.strictEqual(st('H.Res. 1692', 'previous question'), 'passed');
});

ok('a just-closed vote shows its last tally at once, marked CONFIRMING, never PASSED or FAILED, until the Clerk\'s roll replaces it', () => {
  make.set({ rollLog: [entry('500', PQ, null, 211, 211, { provisional: true })] });
  assert.strictEqual(make.resultText('H.Res. 1692', 'pending', 'previous question'), '211‒211 · CONFIRMING');
  assert.strictEqual(make.resultText('H.Res. 1693', 'pending', 'previous question'), '', 'another rule\'s row shows nothing');
  make.set({ rollLog: [entry('500', PQ, null, 212, 211, { provisional: false })] });
  assert.strictEqual(make.resultText('H.Res. 1692', 'pending', 'previous question'), '');
});

ok('the gap after the vote closes: the last live tally stays on the row, CONFIRMING, until the roll is saved, and is never PASSED or FAILED', () => {
  make.set({ floorData: { ...live('On Ordering the Previous Question', 'H RES 1692'), voteCounts: { totals: { yeas: 211, nays: 211 } } } });
  assert.strictEqual(make.resultText('H.Res. 1692', make.status('H.Res. 1692', 'previous question') && 'active', 'previous question'), 'VOTING 211‒211');
  // the vote closes: the floor no longer says "vote", the roll is not saved yet
  make.set({ floorData: {}, rollLog: [] });
  assert.strictEqual(st('H.Res. 1692', 'previous question'), 'pending');
  assert.strictEqual(make.resultText('H.Res. 1692', 'pending', 'previous question'), '211‒211 · CONFIRMING');
  assert.strictEqual(make.resultText('H.Res. 1693', 'pending', 'previous question'), '', 'another row has none');
  // the Worker saves it with its settled tally: the row is decided from that
  make.set({ rollLog: [{ ...entry('501', PQ, null, 212, 211, { provisional: false }) }] });
  assert.strictEqual(make.resultText('H.Res. 1692', 'pending', 'previous question'), '', 'held tally dropped once the roll is saved');
});

ok('a held tally expires after three minutes', () => {
  make.held.set('H.Res. 1692::previous question', { yeas: 211, nays: 211, roll: '501', at: Date.now() - 4 * 60000 });
  assert.strictEqual(make.resultText('H.Res. 1692', 'pending', 'previous question'), '');
});

console.log(`${n} passed`);
