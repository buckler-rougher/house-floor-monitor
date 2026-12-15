// 15 December 2026, 2:09 PM: the Vote Series panel showed the 8:15 PM votes (recommit and passage of HR 11244, passage of S 4668) under "Est. start: 3:45 PM". The notice announces two series: the next
// one (3:45 PM) only by rule ("Next votes predicted: ... Rule #3 (NDAA) and Rule #1 (College Sports)") and a later one (8:15 PM) in a sentence naming the bills. The panel must show the next series only.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { extractFunction, extractConst, installDomShim } = require('./helpers/app-source.js');
installDomShim();

const lib = new Function('resolveAmendmentVoteEntry', 'specialRulesMap', 'billDataMap', 'normalizeBillIdForRules', `
  const VOTE_SERIES_RE = ${/floor\s+update\s*[–\-]\s*\d+\s*votes?/i};
  ${extractConst('PROSE_SERIES_RE')}
  ${extractFunction('parseProseVoteItems')}
  ${extractConst('PREDICTED_RE')}
  ${extractFunction('parsePredictedRuleItems')}
  ${extractConst('isVoteSeriesNotice')}
  ${extractConst('parseSeriesItems')}
  ${extractFunction('hintMatchesTitle')}
  ${extractFunction('resolveRuleVoteItems')}
  ${extractFunction('amendmentSponsorKey')}
  ${extractFunction('parseVoteItemsFromHtml')}
  ${extractFunction('selectVoteSeries')}
  ${extractFunction('etHMtoDate')}
  ${extractFunction('inertHtml')}
  ${extractFunction('parseVoteSeriesMeta')}
  return { selectVoteSeries, resolveRuleVoteItems, parseVoteSeriesMeta };`);

const rules = new Map([
  ['H.R. 11244', { hres: 'H.Res. 1690', hresNum: '1690', title: 'Providing for consideration of the bill (H.R. 11244) to authorize appropriations for fiscal year 2027 for military activities', bills: ['H.R. 11244'] }],
  ['S. 4668', { hres: 'H.Res. 1692', hresNum: '1692', title: 'Providing for consideration of the bill (S. 4668)', bills: ['S. 4668'] }],
]);
const bills = new Map([
  ['H.R. 11244', { title: 'Michael D. Rogers National Defense Authorization Act for Fiscal Year 2027' }],
  ['S. 4668', { title: 'Protect College Sports Act of 2026' }],
]);
const { selectVoteSeries, resolveRuleVoteItems, parseVoteSeriesMeta } = lib(() => null, rules, bills, (s) => String(s));
const { items } = JSON.parse(fs.readFileSync(path.join(__dirname, 'vote-series-2026-12-15.json'), 'utf8'));

const sel = selectVoteSeries(items);
assert.ok(sel, 'the notice announces a series');
assert.deepStrictEqual(sel.votes.map((v) => v.ruleRef && v.ruleRef.ruleNo), [3, 1], 'the next series is Rule #3 then Rule #1, in the Whip\'s order');
assert.ok(!sel.votes.some((v) => v.billId === 'S. 4668' || v.action === 'motion to recommit'), 'the 8:15 PM votes are not in the next series');

const resolved = resolveRuleVoteItems(sel.votes);
assert.deepStrictEqual(resolved.map((v) => v.billId), ['H.Res. 1690', 'H.Res. 1692'], 'each rule is found by its name (NDAA, College Sports)');
assert.ok(resolved.every((v) => !v.action), 'a rule row is its adoption: no "suspension" or other action on it');

// parseVoteSeriesMeta reads the notice's text through a template element: a stand-in that returns the text without its tags
const realDoc = global.document;
global.document = { createElement: () => ({ set innerHTML(h) { this.content = { textContent: String(h).replace(/<[^>]+>/g, '') }; } }) };
const meta = parseVoteSeriesMeta(sel.currentItem, sel.votes);
assert.strictEqual(meta.approxStart.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }), '3:45 PM');

global.document = realDoc;

// A rule the page cannot find keeps the Whip's own words instead of guessing
const unknown = resolveRuleVoteItems([{ text: 'Rule #9 (Zebra)', billId: null, ruleRef: { ruleNo: 9, hint: 'Zebra' } }]);
assert.strictEqual(unknown[0].billId, null);
assert.strictEqual(unknown[0].text, 'Rule #9 (Zebra)');

// With no forecast line, a sentence announcing a series still starts one, at its own time (the 10 December behavior)
const noForecast = { ...items[0], id: 'x', body: items[0].body.replace(/<p><strong>Next votes predicted[\s\S]*?<\/p>/, '') };
const sel2 = selectVoteSeries([noForecast]);
global.document = { createElement: () => ({ set innerHTML(h) { this.content = { textContent: String(h).replace(/<[^>]+>/g, '') }; } }) };
assert.deepStrictEqual(sel2.votes.map((v) => `${v.billId}|${v.action}`), ['H.R. 11244|motion to recommit', 'H.R. 11244|passage', 'S. 4668|passage']);
assert.strictEqual(parseVoteSeriesMeta(noForecast, sel2.votes).approxStart.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }), '8:15 PM');
global.document = realDoc;
console.log('ok  15 December 2026: the next series is the two rules at 3:45 PM, found by name; the 8:15 PM votes wait');

// A special rule is not a suspension, whatever a sentence above it said ("…H.Res. 1696 – … – under suspension of the Rules")
{
  installDomShim();
  const parseItems = new Function('resolveAmendmentVoteEntry', `
    ${extractFunction('amendmentSponsorKey')}
    ${extractFunction('parseVoteItemsFromHtml')}
    return parseVoteItemsFromHtml;`)(() => null);
  const rows = parseItems('<p>The House is now taking the following votes on bills considered under suspension of the Rules:</p><ol><li>H.Res. 1696 – Amending the Rules – 5 minutes</li><li>H.Res. 1697 – Rule providing for consideration of S. 4668 – Protect College Sports Act – 5 minutes</li></ol>');
  assert.deepStrictEqual(rows.map((r) => `${r.billId}|${r.action}`), ['H.Res. 1696|suspension', 'H.Res. 1697|null']);
  console.log('ok  a special rule never carries the suspension label');
}
