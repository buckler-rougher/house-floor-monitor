// The Vote Series panel must show ONE series, the newest the Whip announced, in order, once each.
// Pins the 10 December 2026 incidents (PRs 107 to 110): a series announced only in a sentence was ignored (3 rows), then merged with the earlier
// series (8 rows, HR 11244 three times, then 12 rows). The notices are test/vote-series-2026-12-10.json (reconstructed, see its _comment).
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { extractFunction, extractConst, installDomShim, source: appSrc } = require('./helpers/app-source.js');
installDomShim();

const selectVoteSeries = new Function('resolveAmendmentVoteEntry', `
  const VOTE_SERIES_RE = ${/floor\s+update\s*[–\-]\s*\d+\s*votes?/i};
  ${extractConst('PROSE_SERIES_RE')}
  ${extractFunction('parseProseVoteItems')}
  ${extractConst('PREDICTED_RE')}
  ${extractFunction('parsePredictedRuleItems')}
  ${extractConst('isVoteSeriesNotice')}
  ${extractConst('parseSeriesItems')}
  ${extractFunction('amendmentSponsorKey')}
  ${extractFunction('parseVoteItemsFromHtml')}
  ${extractFunction('selectVoteSeries')}
  return selectVoteSeries;`)(() => null);

const { items } = JSON.parse(fs.readFileSync(path.join(__dirname, 'vote-series-2026-12-10.json'), 'utf8'));
const byId = Object.fromEntries(items.map((i) => [i.id, i]));
const rows = (list) => (selectVoteSeries(list)?.votes || []).map((v) => `${v.billId || '(no bill)'}|${v.action ?? ''}`);
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

// the vote source file must really contain the series regex we copied (a changed regex must change this test too)
assert(appSrc.includes('const VOTE_SERIES_RE = /floor\\s+update\\s*[–\\-]\\s*\\d+\\s*votes?/i;'), 'VOTE_SERIES_RE in app.js changed: update the copy in this test');

ok('11:10 AM: the titled notice lists its three votes, the Motion to Adjourn first', () => {
  assert.deepStrictEqual(rows([byId['titled-1110']]), ['(no bill)|', 'H.R. 11270|', 'H.R. 11244|']);
});

ok('12:29 PM: a series announced only in a sentence is a series (this was the "only three votes" incident)', () => {
  assert.deepStrictEqual(rows([byId['prose-1229']]), ['H.R. 11245|motion to recommit', 'H.R. 11245|passage', 'S. 4668|passage', 'H.Con.Res. 126|adoption']);
});

ok('12:29 PM newest, earlier notices behind it: ONLY the new series shows, nothing from 11:10 or 9:30 (the 8-row and 12-row incidents)', () => {
  const got = rows([byId['prose-1229'], byId['titled-1110'], byId['titled-0930']]);
  assert.deepStrictEqual(got, ['H.R. 11245|motion to recommit', 'H.R. 11245|passage', 'S. 4668|passage', 'H.Con.Res. 126|adoption']);
  assert.strictEqual(new Set(got).size, got.length, 'no row twice');
  assert(!got.some((r) => r.startsWith('(no bill)')), 'the Motion to Adjourn belongs to the 11:10 series');
});

ok('a bill never appears twice in one series (HR 11244 showed three times)', () => {
  const got = rows([byId['prose-1229'], byId['titled-1110']]);
  assert.strictEqual(new Set(got).size, got.length);
});

ok('a notice whose title counts more votes than it lists takes the missing ones from earlier titled notices of the series, never more than the shortfall', () => {
  const later = { id: 'x', title: 'Floor Update – 5 Votes', noticeType: 'floor', publishedAt: '2026-12-10T14:50:00.000Z',
    body: '<p>The House is now taking the following votes:</p><ol><li><strong>H.R. 11204</strong> – Earlier Act Four – <u>5 minutes</u></li><li><strong>H.R. 11205</strong> – Earlier Act Five – <u>5 minutes</u></li></ol>' };
  const got = rows([later, byId['titled-0930']]);
  assert.strictEqual(got.length, 5, 'declared 5, listed 2, so exactly 3 are taken from the earlier notice');
  assert.deepStrictEqual(got, ['H.R. 11201|', 'H.R. 11202|', 'H.R. 11203|', 'H.R. 11204|', 'H.R. 11205|']);
});

ok('earlier notices more than 90 minutes old are not used to fill a shortfall', () => {
  const later = { id: 'y', title: 'Floor Update – 5 Votes', noticeType: 'floor', publishedAt: '2026-12-10T17:00:00.000Z',
    body: '<ol><li><strong>H.R. 11204</strong> – Earlier Act Four – <u>5 minutes</u></li><li><strong>H.R. 11205</strong> – Earlier Act Five – <u>5 minutes</u></li></ol>' };
  assert.deepStrictEqual(rows([later, byId['titled-0930']]), ['H.R. 11204|', 'H.R. 11205|']);
});

ok('a vote with no bill is never carried into a later series', () => {
  const later = { id: 'z', title: 'Floor Update – 4 Votes', noticeType: 'floor', publishedAt: '2026-12-10T16:40:00.000Z',
    body: '<ol><li><strong>H.R. 11300</strong> – New Act – <u>5 minutes</u></li></ol>' };
  assert(!rows([later, byId['titled-1110']]).includes('(no bill)|'));
});

ok('no notice announcing votes: no series', () => {
  assert.strictEqual(selectVoteSeries([{ id: 'q', title: 'Floor Update', noticeType: 'floor', body: '<p>The House will meet at 10 a.m. to consider H.R. 5.</p>' }]), null);
});

console.log(`${n} passed`);
