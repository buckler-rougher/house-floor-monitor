#!/usr/bin/env node
//
// Replays a House day through the Vote Series panel and checks every row against the Clerk's roll call for ITS OWN question and measure.
//
// WHY (10 December 2026): five panel bugs in one day, the last two being a row that showed another roll call's totals (a rule's adoption row took the previous question's PASSED 212-210; a
// 317-16 tally landed on HRes 1693) and a previous question that passed 212-211 shown FAILED 211-211. Each came from inputs the tests had not seen. Every file in test/replay-days/ is a day's
// notices (as the Whip published them) and rolls (as the Clerk published them); dev/archive-feeds.mjs collects real ones, dev/promote-day.mjs adds one.
//
// For each step the day is replayed as the House lived it: the first k rolls closed, roll k on the floor, the later ones not yet taken. The EXPECTED answer for a row is worked out from the
// Clerk's file alone (the roll whose measure is the row's and whose question is the row's action), never from app.js:
//   its roll closed  -> PASSED/FAILED with that roll's tally   its roll on the floor -> active (and the only active row)   not yet taken -> pending, no tally at all
// plus the late change (`lateChanges`: the tally seen as the vote closed, before the last vote came in): while the saved entry is still marked provisional it shows as that tally, CONFIRMING,
// never PASSED or FAILED; once the entry is settled with the House's own count (212-211) it shows PASSED 212-211. (How the Worker settles an entry is test/roll-log-settle.test.mjs.)
import assert from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
require('../lib/bill-id.js');
const { extractFunction, extractConst, installDomShim } = require('./helpers/app-source.js');
installDomShim();

const panel = new Function('BillId', 'resolveAmendmentVoteEntry', `
  let floorData = {}, rollLog = [], amendmentVotes = [];
  const specialRulesMap = new Map(), billDataMap = new Map();
  const VOTE_SERIES_RE = ${/floor\s+update\s*[–\-]\s*\d+\s*votes?/i};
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
  ${extractConst('PROSE_SERIES_RE')}
  ${extractFunction('parseProseVoteItems')}
  ${extractConst('PREDICTED_RE')}
  ${extractFunction('parsePredictedRuleItems')}
  ${extractConst('isVoteSeriesNotice')}
  ${extractConst('parseSeriesItems')}
  ${extractFunction('amendmentSponsorKey')}
  ${extractFunction('parseVoteItemsFromHtml')}
  ${extractFunction('selectVoteSeries')}
  return { set(s) { if ('floorData' in s) floorData = s.floorData; if ('rollLog' in s) rollLog = s.rollLog; }, selectVoteSeries, resolveVoteSeriesStatuses, voteTlResultText };`)(globalThis.BillId, () => null);

// ---- the oracle: from the Clerk's file only -------------------------------------------------
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const kindOfQuestion = (q) => /previous question/i.test(q) ? 'previous question' : /recommit/i.test(q) ? 'motion to recommit' : /passage/i.test(q) ? 'passage' : /agree|adopt/i.test(q) ? 'adoption' : 'other';
const kindOfRow = (action) => (action === null || action === undefined || action === 'adoption') ? 'adoption' : action;
const wordOf = (res) => (/^(passed|agreed to|adopted|ordered)/i.test(res) ? 'PASSED' : 'FAILED');
const ownRoll = (rolls, row) => rolls.find((r) => norm(r.legis) === norm(row.billId) && kindOfQuestion(r.question) === kindOfRow(row.action)) || null;
const entryOf = (r, extra = {}) => ({ roll: r.roll, question: r.question, bill: r.legis, totals: { ...r.totals }, result: r.result, provisional: false, updatedAt: new Date().toISOString(), ...extra });

let n = 0;
const days = readdirSync(join(here, 'replay-days')).filter((f) => f.endsWith('.json')).sort();
assert(days.length > 0, 'no replay days');
for (const file of days) {
  const day = JSON.parse(readFileSync(join(here, 'replay-days', file), 'utf8'));
  const { rolls, notices } = day;
  const late = day.lateChanges || {};
  const tallies = rolls.map((r) => `${r.totals.yeas}-${r.totals.nays}`);
  assert.strictEqual(new Set(tallies).size, tallies.length, `${file}: two rolls share a tally, so a row showing the wrong roll could not be told apart`);
  const sel = panel.selectVoteSeries(notices);
  assert(sel && sel.votes.length > 0, `${file}: the notices announce no series`);
  const rows = sel.votes.filter((v) => v.billId);
  const want = rows.map((row) => ({ row, own: ownRoll(rolls, row) }));

  // step k: rolls[0..k) closed and final, roll k on the floor (k = rolls.length: the day is over)
  // two ways the live roll arrives: the measure only in the bill field, or the question naming it while the bill field still holds the roll before (as DomeWatch does for a moment between votes)
  const variants = (live, prev) => [
    { number: live.roll, question: live.question, bill: { legisNum: live.legis } },
    { number: live.roll, question: `${live.question} on ${live.legis}`, bill: { legisNum: prev ? prev.legis : '' } },
  ];
  for (const variant of [0, 1])
  for (let k = 0; k <= rolls.length; k++) {
    const closed = rolls.slice(0, k), live = rolls[k];
    panel.set({ rollLog: closed.map((r) => entryOf(r)), floorData: live ? { currentStatus: { value: 'vote' }, rollCall: variants(live, rolls[k - 1])[variant] } : {} });
    const st = panel.resolveVoteSeriesStatuses(sel.votes);
    let active = 0;
    sel.votes.forEach((v, i) => {
      if (!v.billId) return;
      const own = ownRoll(rolls, v), idx = own ? rolls.indexOf(own) : -1;
      const text = panel.voteTlResultText(v.billId, st[i], v.action);
      const where = `${file} step ${k}, row ${v.billId} ${v.action || 'adoption'}`;
      if (own && idx < k) {
        assert.strictEqual(st[i], wordOf(own.result) === 'PASSED' ? 'passed' : 'failed', `${where}: status`);
        assert.strictEqual(text, `${wordOf(own.result)} ${own.totals.yeas}‒${own.totals.nays}`, `${where}: shows its own roll ${own.roll}'s result`);
      } else if (own && idx === k) {
        assert.strictEqual(st[i], 'active', `${where}: roll ${own.roll} is on the floor`);
        active++;
      } else {
        assert.strictEqual(st[i], 'pending', `${where}: not yet taken`);
        assert.strictEqual(text, '', `${where}: no tally before its own roll`);
      }
    });
    assert(active <= 1, `${file} step ${k}: ${active} rows are live at once`);
    if (live && want.some((w) => w.own === live)) assert.strictEqual(active, 1, `${file} step ${k}: the roll on the floor has no live row`);
    n++;
  }

  // the late change: the roll just closed was last seen as lateChanges[roll], and only the Clerk's file settles it
  for (const [num, seen] of Object.entries(late)) {
    const k = rolls.findIndex((r) => r.roll === num);
    const target = rolls[k];
    const log = (final) => [...rolls.slice(0, k).map((r) => entryOf(r)), final ? entryOf(target) : entryOf(target, { totals: { ...target.totals, ...seen }, provisional: true })];
    panel.set({ rollLog: log(false), floorData: {} });
    let st = panel.resolveVoteSeriesStatuses(sel.votes);
    sel.votes.forEach((v, i) => {
      if (!v.billId || ownRoll(rolls, v) !== target) return;
      assert.strictEqual(st[i], 'pending', `${file} late change: not decided from the tally seen`);
      assert.strictEqual(panel.voteTlResultText(v.billId, st[i], v.action), `${seen.yeas}‒${seen.nays} · CONFIRMING`);
    });
    panel.set({ rollLog: log(true), floorData: {} });
    st = panel.resolveVoteSeriesStatuses(sel.votes);
    sel.votes.forEach((v, i) => {
      if (!v.billId || ownRoll(rolls, v) !== target) return;
      assert.strictEqual(panel.voteTlResultText(v.billId, st[i], v.action), `${wordOf(target.result)} ${target.totals.yeas}‒${target.totals.nays}`, `${file} late change: the Clerk's roll settles it`);
    });
    n++;
  }
  console.log(`ok  ${file}: ${rolls.length} rolls replayed through ${sel.votes.length} rows${Object.keys(late).length ? ', with the late change' : ''}`);
}
console.log(`${n} steps passed`);
