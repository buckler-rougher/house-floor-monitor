// The House board's script, as text, for the tests that cut functions out of it. Panels have been moving out of app.js into lib/*-panel.js (plain scripts that share its globals),
// so "the board's code" is app.js followed by those files. A name is found wherever it lives.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const panels = fs.readdirSync(path.join(root, 'lib')).filter((f) => /-panel\.js$/.test(f)).sort();
module.exports = [path.join(root, 'app.js'), ...panels.map((f) => path.join(root, 'lib', f))].map((f) => fs.readFileSync(f, 'utf8')).join('\n');
