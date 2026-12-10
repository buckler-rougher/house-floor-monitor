// Pull named pieces out of app.js for a test. app.js is one browser script with no exports, so a test reads it as text and cuts out the
// function or constant it needs. Nothing in app.js changes for it. A name that is not found throws, so a rename fails the test loudly
// instead of silently testing nothing.
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, '..', '..', 'app.js'), 'utf8');

function extractFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  if (start === -1) throw new Error(`${name}() not found in app.js: was it renamed?`);
  let depth = 0, i = source.indexOf('{', start);
  for (; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) break;
  }
  if (depth !== 0) throw new Error(`could not find the end of ${name}() in app.js`);
  return source.slice(start, i + 1);
}

// `const name = ...;` at the left margin: runs to the first line that ends in ';' and is followed by a line that is not indented.
function extractConst(name) {
  const start = source.indexOf(`\nconst ${name} =`);
  if (start === -1) throw new Error(`const ${name} not found in app.js: was it renamed?`);
  const lines = source.slice(start + 1).split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    if (/;\s*(\/\/.*)?$/.test(lines[i]) && !/^\s/.test(lines[i + 1] || 'x')) break;
  }
  return out.join('\n');
}

module.exports = { source, extractFunction, extractConst };

// The few DOM calls the Whip-notice parser makes (the same shim test/parse-notices.test.js uses): createElement().innerHTML, querySelectorAll('p, li') with textContent.
const decodeEntities = (s) => s
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&ndash;/g, '–').replace(/&mdash;/g, '—')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, '’')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
module.exports.installDomShim = () => {
  global.document = {
    createElement: () => ({
      _html: '',
      set innerHTML(h) { this._html = h; },
      get innerHTML() { return this._html; },
      querySelectorAll(selector) {
        const tags = selector.split(',').map((s) => s.trim());
        const re = new RegExp(`<(${tags.join('|')})\\b[^>]*>([\\s\\S]*?)<\\/\\1>`, 'gi');
        const out = [];
        let m;
        while ((m = re.exec(this._html)) !== null) out.push({ tagName: m[1].toUpperCase(), textContent: decodeEntities(m[2].replace(/<[^>]+>/g, '')) });
        return out;
      },
    }),
  };
};
