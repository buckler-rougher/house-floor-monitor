// A notice announcing two series: the prose series' estimated start is its own sentence's time (8:15), not the first series' (3:45).
const fs = require('fs');
const assert = require('assert');
global.document = { createElement: () => { const t = { set innerHTML(h) { this.content = { textContent: String(h).replace(/<[^>]+>/g, '') }; } }; return t; } };
const src = fs.readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8');
const pick = (start, end) => src.slice(src.indexOf(start), src.indexOf(end));
const code = [
  pick('const VOTE_SERIES_RE', '// A floor update that announces'),
  pick('const PROSE_SERIES_RE', 'function parseProseVoteItems'),
  pick('function inertHtml', 'function parseVoteItemsFromHtml'),
  pick('const PREDICTED_RE', '// A floor notice counts'),
  pick('function etHMtoDate', '// Which notice is the series'),
].join('\n') + '; return parseVoteSeriesMeta;';
const meta = new Function(code)();
const body = '<p>At approximately <strong>3:45 p.m.</strong>, the House will take votes.</p><p>At approximately <strong>8:15 p.m.</strong>, the House will take a second series of votes on the motion to recommit and passage of H.R. 11244. These will be the last votes of the day.</p>';
const m = meta({ title: 'Floor schedule update', body, publishedAt: '2026-12-15T19:09:00Z' }, []);
const hm = m.approxStart.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
assert.strictEqual(hm, '8:15 PM');
console.log('ok  a prose series starts at the time of the sentence that announces it');

// The forecast line names rules, not bills: those rules are the series, ahead of the later prose series
const src2 = src;
const code2 = [
  pick('const VOTE_SERIES_RE', '// A floor update that announces'),
  pick('const PROSE_SERIES_RE', 'function resolveRuleVoteItems'),
].join('\n') + '; return { parseSeriesItems, isVoteSeriesNotice, hintMatchesTitle };';
const { parseSeriesItems, isVoteSeriesNotice, hintMatchesTitle } = new Function(code2)();
const body2 = '<p>At approximately <strong>8:15 p.m.</strong>, the House will take a second series of votes on the motion to recommit and passage of H.R. 11244. These will be the last votes of the day.</p><p><strong>Next votes predicted</strong>: at approximately 3:45 p.m., on Rule #3 (NDAA) and and Rule #1 (College Sports).</p><p>**Members are advised that debate on Rule #2 has been postponed.</p>';
const item2 = { title: 'Floor schedule update', noticeType: 'floor', body: body2 };
assert.ok(isVoteSeriesNotice(item2));
assert.deepStrictEqual(parseSeriesItems(item2).map(v => `${v.ruleRef.ruleNo}|${v.ruleRef.hint}`), ['3|NDAA', '1|College Sports']);
assert.ok(hintMatchesTitle('NDAA', 'Michael D. Rogers National Defense Authorization Act for Fiscal Year 2027'));
assert.ok(hintMatchesTitle('College Sports', 'Protect College Sports Act of 2026'));
assert.ok(!hintMatchesTitle('NDAA', 'Protect College Sports Act of 2026'));
const m2 = meta(item2, []);
assert.strictEqual(m2.approxStart.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }), '3:45 PM');
console.log('ok  a forecast of rule votes is the series, at its own time, with each rule found by its name');
