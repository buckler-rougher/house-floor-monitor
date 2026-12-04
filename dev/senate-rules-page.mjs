#!/usr/bin/env node
// THE SENATE RULES PAGE: senate-rules.html, the 44 Standing Rules of the Senate in full, as one long static page built like the House's Rules page (the Senate board's footer links to it).
//
//   node dev/senate-rules-page.mjs
//
// The text is dev/senate-rules.json, which dev/senate-rules-parse.mjs read off the Senate Committee on Rules and Administration's own page; nothing here is written by hand or by a model. Rerun this
// after that one. The committee's markup is kept to what carries meaning (paragraphs, numbered and lettered lists, the footnotes), the rest is dropped, and a mention of another rule ("rule XXII")
// becomes a link to it. The page uses the Rules page's markup, styles, and script (lib/rules-page.js hands the rules to the site's Contents list). Ids are "rule-xxii".
import fs from 'node:fs';
import path from 'node:path';
const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const DOC = JSON.parse(fs.readFileSync(path.join(root, 'dev/senate-rules.json'), 'utf8'));
const rules = DOC.rules;
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
const ids = new Set(rules.map((r) => r.roman));
const ruleId = (r) => `rule-${r.toLowerCase()}`;

// the committee prints titles in capitals ("QUORUM - ABSENT SENATORS MAY BE SENT FOR"): capitalized the way the House page's are, with " - " as a colon
const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with', 'nor']);
function titleCase(t) {
  const words = t.replace(/\s+-\s+/g, ': ').toLowerCase().split(' ');
  return words.map((w, k) => {
    const first = k === 0 || /:$/.test(words[k - 1]);
    return SMALL.has(w.replace(/[,;:]$/, '')) && !first ? w : w.replace(/^[a-z]/, (c) => c.toUpperCase());
  }).join(' ');
}

// a mention of another rule in running text ("rule XXII", "Rule XXV") links to it
function linkRules(text) {
  return text.replace(/\b([Rr]ules? )([IVXL]{1,6})\b/g, (m, lead, num) => (ids.has(num) ? `<a href="#${ruleId(num)}">${m}</a>` : m));
}
const LIST_TYPES = new Set(['decimal', 'upper-latin', 'lower-latin', 'lower-alpha', 'upper-alpha', 'lower-roman', 'upper-roman']);
const KEEP = new Set(['p', 'ol', 'ul', 'li', 'strong', 'em', 'sup', 'br', 'hr', 'h3', 'h4', 'h5']);

// the committee's markup, cut down to what carries meaning: its own tags for paragraphs, lists, emphasis, footnote marks and headings; a list's numbering style; an outside link; nothing else
function clean(src) {
  let out = ''; let last = 0;
  const re = /<(\/?)([a-zA-Z0-9]+)([^>]*)>/g; let m;
  const text = (s) => { out += linkRules(esc(s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, (x) => (x === '&rsquo;' ? '’' : "'")).replace(/\s+/g, ' '))); };
  while ((m = re.exec(src))) {
    text(src.slice(last, m.index)); last = re.lastIndex;
    const close = m[1] === '/'; const tag = m[2].toLowerCase(); const attrs = m[3];
    if (tag === 'a') {
      const href = /href="(https:\/\/[^"]+)"/.exec(attrs);
      out += close ? (out.lastIndexOf('<a ') > out.lastIndexOf('</a>') ? '</a>' : '') : (href ? `<a class="ext" href="${esc(href[1])}" target="_blank" rel="noopener">` : '');
      continue;
    }
    if (!KEEP.has(tag)) continue;
    if (close) { if (tag !== 'br' && tag !== 'hr') out += `</${tag}>`; continue; }
    if (tag === 'br') { if (!/<\/(p|li|ol|ul)>\s*$|<(ol|ul|li)>\s*$/.test(out)) out += '<br>'; continue; }
    if (tag === 'ol' || tag === 'ul') {
      const lt = /list-style-type:\s*([a-z-]+)/.exec(attrs);
      out += lt && LIST_TYPES.has(lt[1]) ? `<${tag} style="list-style-type: ${lt[1]}">` : `<${tag}>`;
      continue;
    }
    out += `<${tag}>`;
  }
  text(src.slice(last));
  return out.replace(/<p>\s*<\/p>/g, '').replace(/>\s+</g, '><').trim();
}

// the footnotes follow the rule's last rule line; a rule with none has no such block
function split(html) {
  const lines = [...html.matchAll(/<hr[^>]*>/g)];
  if (!lines.length) return { body: clean(html), notes: '' };
  // the notes are what follows the LAST rule line that has numbered notes after it (a rule with a later amendment has another rule line after them, so they are the stretch between two). The line may sit
  // inside a list item, so the closing tags that follow it belong to the text, and a remark ahead of the numbers ("NOTE.—...") stays with the notes. A stretch that opens a list is the text, not notes.
  for (let k = lines.length - 1; k >= 0; k--) {
    const from = lines[k].index + lines[k][0].length;
    const to = k + 1 < lines.length ? lines[k + 1].index : html.length;
    const m = /^((?:\s*<\/(?:li|ol|ul)>)*)([\s\S]*)$/.exec(html.slice(from, to).replace(/<\/div>\s*$/, ''));
    if (!/<p[^>]*>\s*<sup/.test(m[2]) || /<(?:ol|ul)\b/.test(m[2])) continue;
    return { body: clean(html.slice(0, lines[k].index) + m[1] + html.slice(to).replace(/<hr[^>]*>/g, '')), notes: clean(m[2]) };
  }
  return { body: clean(html.replace(/<hr[^>]*>/g, '')), notes: '' };
}

// FOOTNOTES: a mark in the rule's text ("<sup>12</sup>") links down to its note, and the note's number links back up to the first place the rule makes that mark. Numbers restart in the
// committee's text, so the ids carry the rule: "fn-XXV-12" (the note) and "fnref-XXV-12" (the mark). A number with no note under the rule, or a note nothing points to, is left plain.
function linkNotes(roman, body, notes) {
  if (!notes) return { body, notes };
  const have = new Set([...notes.matchAll(/<sup>\s*(\d+)\s*<\/sup>/g)].map((m) => m[1]));   // a rule's notes run together in one paragraph, a <br> between them: each starts with its number
  const seen = new Set();
  // a mark may name two notes at once ("<sup>90 91</sup>"): each number becomes its own link, a space between
  const b = body.replace(/<sup>\s*(\d+(?:[\s,]+\d+)*)\s*<\/sup>/g, (m, run) => {
    const nums = run.split(/[\s,]+/);
    if (!nums.every((n) => have.has(n))) return m;
    return nums.map((n) => { const first = !seen.has(n); seen.add(n); return `<sup${first ? ` id="fnref-${roman}-${n}"` : ''}><a href="#fn-${roman}-${n}">${n}</a></sup>`; }).join(' ');
  });
  const nn = notes.replace(/<sup>\s*(\d+)\s*<\/sup>/g, (m, n) => (seen.has(n) ? `<sup id="fn-${roman}-${n}"><a href="#fnref-${roman}-${n}">${n}</a></sup>` : m));
  return { body: b, notes: nn };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const upd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(DOC.source.updated || '');
const updatedHtml = upd ? `                <span class="rules-page-date">Updated <b>${upd[3]} ${MONTHS[Number(upd[2]) - 1]} ${upd[1]}</b></span>\n` : '';

const body = rules.map((r) => {
  const parts = split(r.html);
  const { body: b, notes } = linkNotes(r.roman, parts.body, parts.notes);
  const title = titleCase(r.title);
  return `        <section class="rules-page-rule" id="${ruleId(r.roman)}" data-toc="${esc(`${r.roman} · ${title}`)}">
            <h2><span class="rules-page-num">Rule ${r.roman}</span> ${esc(title)}</h2>
            <div class="rules-page-clause">
                <div class="rules-page-text rules-page-flow">${b}</div>${notes ? `\n                <div class="rules-page-notes">${notes}</div>` : ''}
            </div>
        </section>`;
}).join('\n\n');

const title = 'Standing Rules of the Senate | Monitoring the Senate Floor';
const desc = "The Standing Rules of the Senate, all 44 rules in full, from the Senate Committee on Rules and Administration's own text.";
const html = `<!DOCTYPE html>
<!-- GENERATED by dev/senate-rules-page.mjs from dev/senate-rules.json. Do not edit. -->
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="robots" content="noindex">
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(desc)}">
    <link rel="canonical" href="https://senate-floor.evanhollander.org/senate-rules">
    <meta property="og:type" content="website">
    <meta property="og:url" content="https://senate-floor.evanhollander.org/senate-rules">
    <meta property="og:title" content="${esc(title)}">
    <meta property="og:description" content="${esc(desc)}">
    <meta property="og:image" content="https://senate-floor.evanhollander.org/senate-social.webp">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${esc(title)}">
    <meta name="twitter:description" content="${esc(desc)}">
    <meta name="twitter:image" content="https://senate-floor.evanhollander.org/senate-social.webp">
    <!-- The House's generated stylesheet, as legal.html uses (the Senate's drops rules this page needs). Bump the tag when styles.css changes (npm run css). -->
    <link rel="stylesheet" href="styles.house.css?v=20261207a">
    <!-- Bare names on purpose: the middleware resolves these to the asking chamber's icons. -->
    <link rel="icon" type="image/svg+xml" href="favicon.svg">
    <link rel="icon" type="image/png" sizes="64x64" href="favicon.png">
    <link rel="icon" type="image/x-icon" href="favicon.ico">
</head>
<body>
    <header class="rules-page-header">
        <a href="/">&larr; Monitoring the Senate Floor</a>
    </header>

    <main class="rules-page">
        <div class="rules-page-intro">
            <div class="rules-page-top">
                <div class="rules-page-eyebrow" aria-hidden="true">&nbsp;</div>
                <span class="panel-source">Source: <a href="${esc(DOC.source.url)}" target="_blank" rel="noopener">Senate Committee on Rules and Administration</a></span>
            </div>
            <h1>Standing Rules of the Senate</h1>
            <div class="rules-page-meta">
                <span><b>${rules.length}</b> rules</span>
${updatedHtml}            </div>
        </div>

${body}
    </main>

    <footer class="site-footer">
        <div class="site-footer-primary">
            <span class="site-footer-brand">Monitoring the Senate Floor</span>
            <span class="site-footer-sep">&middot;</span>
            <span class="site-footer-copy">&copy; <span id="footer-year"></span> Evan M. Hollander</span>
        </div>
    </footer>
    <script defer src="lib/util.js?v=20261118a"></script>
    <script defer src="lib/source-pop.js?v=20261123f"></script>
    <script defer src="lib/scroll-fade.js?v=20261003a"></script>
    <script defer src="lib/toc.js?v=20261205c"></script>
    <script defer src="lib/rules-page.js?v=20261207a"></script>
    <script defer src="lib/page-search.js?v=20261207a"></script>
</body>
</html>
`;
const out = path.join(root, 'senate-rules.html');
fs.writeFileSync(out, html);
console.log(`${rules.length} rules, ${Math.round(html.length / 1024)} KB -> ${out}`);
