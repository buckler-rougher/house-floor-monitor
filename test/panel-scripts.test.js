// Every panel script that was moved out of app.js (lib/*-panel.js) must be loaded by index.html, and before app.js. A merge onto staging twice dropped these tags (1 January 2027):
// the page then threw "wireCalendarCards is not defined", and the contents list and several panels went dead. Nothing failed, because nothing checked.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const order = [...html.matchAll(/<script\b[^>]*\bsrc="([^"?]+)/g)].map((m) => m[1]);
const appAt = order.indexOf('app.js');
assert(appAt > 0, 'index.html must load app.js');
function assert(c, m) { if (!c) { console.error('FAIL: ' + m); process.exit(1); } }
let n = 0;
for (const f of fs.readdirSync(path.join(root, 'lib')).filter((x) => /-panel\.js$/.test(x))) {
  const at = order.indexOf('lib/' + f);
  assert(at !== -1, `index.html does not load lib/${f}`);
  assert(at < appAt, `lib/${f} must load before app.js`);
  n++;
}
console.log(`panel-scripts: ${n} passed`);
