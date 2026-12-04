// A link that carries no colour of its own takes the browser's, and a visited one is purple, which on this site means AI.
// styles.css therefore opens with a zero-specificity baseline that makes every link blue, visited or not; any rule with a class still wins.
const fs = require('fs'); const assert = require('assert');
for (const f of ['styles.css']) {
  const css = fs.readFileSync(require('path').join(__dirname, '..', f), 'utf8');
  assert(/a:where\(:link, :visited\)\s*\{\s*color:\s*var\(--accent-blue\);?\s*\}/.test(css), f + ' needs the blue baseline for every link (a:where(:link, :visited))');
}
console.log('ok  every link is blue by default, never the browser’s purple');
