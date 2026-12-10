// The Vote Series panel: a Whip floor update that announces votes in a sentence (no "N Votes" title, no list) is a series of its own.
const fs = require('fs');
const assert = require('assert');
global.document = {};
const src = fs.readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8');
const a = src.indexOf('const PROSE_SERIES_RE');
const b = src.indexOf('// A floor notice counts');
const parse = new Function(src.slice(a, b) + '; return parseProseVoteItems;')();
const got = parse('<p>Members should expect another series of votes on the motion to recommit and passage of H.R. 11245, passage of S. 4668, and H.Con.Res. 126. These will be the last votes of the day.</p>')
  .map((v) => `${v.billId}|${v.action}`);
assert.deepStrictEqual(got, ['H.R. 11245|motion to recommit', 'H.R. 11245|passage', 'S. 4668|passage', 'H.Con.Res. 126|null']);
assert.deepStrictEqual(parse('<p>The House will meet at 10 a.m. to consider H.R. 5.</p>'), []);
console.log('ok  a prose-announced series lists its votes in order, and ordinary schedule text lists none');
