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
  pick('function etHMtoDate', '// Which notice is the series'),
].join('\n') + '; return parseVoteSeriesMeta;';
const meta = new Function(code)();
const body = '<p>At approximately <strong>3:45 p.m.</strong>, the House will take votes.</p><p>At approximately <strong>8:15 p.m.</strong>, the House will take a second series of votes on the motion to recommit and passage of H.R. 11244. These will be the last votes of the day.</p>';
const m = meta({ title: 'Floor schedule update', body, publishedAt: '2026-12-15T19:09:00Z' }, []);
const hm = m.approxStart.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
assert.strictEqual(hm, '8:15 PM');
console.log('ok  a prose series starts at the time of the sentence that announces it');
