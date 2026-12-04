#!/usr/bin/env node
// THE CONSTITUTION PAGE: constitution.html, the Preamble, the seven Articles, the signers, and all 27 Amendments in full, as one long static page built like the Rules page (the footer links to it).
//
//   node dev/constitution-page.mjs
//
// The text is dev/constitution.json, which dev/constitution-parse.mjs read off the National Archives' transcriptions; nothing here is written by hand or by a model. Rerun this after that one. The page
// uses the Rules page's markup, styles, and script (lib/rules-page.js hands the units to the site's Contents list). Ids are "article-i", "article-i-section-2", "amendment-xiv-section-3". A reference in
// the Archives' own notes ("Article I, section 2", "20th amendment") links to the place it names.
import fs from 'node:fs';
import path from 'node:path';
const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const DOC = JSON.parse(fs.readFileSync(path.join(root, 'dev/constitution.json'), 'utf8'));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
const units = DOC.units;
const ids = new Set(units.map((u) => u.id));
const roman = (n) => { let s = ''; for (const [v, r] of [[20, 'XX'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) while (n >= v) { s += r; n -= v; } return s; };
const secId = (u, n) => `${u.id}-section-${n}`;

// the Archives' notes name other places ("Article I, section 2", "amendment 21", "the 20th amendment"): each that exists becomes a link
function linked(text) {
  const t = String(text || '');
  const found = [];
  for (const m of t.matchAll(/Article ([IVX]+), section (\d+)/gi)) {
    const id = `article-${m[1].toLowerCase()}-section-${m[2]}`;
    if (exists(id)) found.push({ at: m.index, end: m.index + m[0].length, id });
  }
  for (const m of t.matchAll(/\b(?:amendment (\d{1,2})|(\d{1,2})(?:st|nd|rd|th) amendment)\b/gi)) {
    const n = Number(m[1] || m[2]);
    const id = `amendment-${roman(n).toLowerCase()}`;
    if (n >= 1 && n <= 27 && ids.has(id)) found.push({ at: m.index, end: m.index + m[0].length, id });
  }
  found.sort((a, b) => a.at - b.at);
  let out = ''; let at = 0;
  for (const f of found) { if (f.at < at) continue; out += esc(t.slice(at, f.at)) + `<a href="#${f.id}">${esc(t.slice(f.at, f.end))}</a>`; at = f.end; }
  return out + esc(t.slice(at));
}
// does an id exist (a unit, or a numbered section of one)?
function exists(id) {
  if (ids.has(id)) return true;
  return units.some((u) => u.sections.some((s) => s.n != null && secId(u, s.n) === id));
}

const row = (text, html) => `                <div class="rules-page-row nolab"><div class="rules-page-text">${html == null ? linked(text) : html}</div></div>`;
const note = (text) => `            <p class="rules-page-note">${linked(text)}</p>`;

const body = units.map((u) => {
  const head = `<h2><span class="rules-page-num">${esc(u.num)}</span></h2>`;   // every heading alike: the Preamble, an Article, the signers, an Amendment are peers
  const sections = u.sections.map((s) => {
    const rows = s.paras.map((p) => row(p)).join('\n');
    return `            <div class="rules-page-clause"${s.n != null ? ` id="${secId(u, s.n)}"` : ''}>
${s.n != null ? `                <h3>Section ${s.n}</h3>\n` : ''}${rows}
            </div>`;
  }).join('\n');
  const signers = u.kind === 'signers' ? `            <div class="rules-page-clause">
${u.signers.map((g) => row('', `<div class="rules-page-signers"><b>${esc(g.state || g.names[0])}</b>${g.state ? `<span>${g.names.map(esc).join('<br>')}</span>` : `<span>${esc(g.note)}</span>`}</div>`)).join('\n')}
            </div>` : '';
  const meta = u.meta ? note(u.meta) + '\n' : '';
  const notes = (u.notes || []).map((n) => note('Note: ' + n)).join('\n');
  const foot = (u.footnotes || []).map(note).join('\n');
  return `        <section class="rules-page-rule" id="${u.id}" data-toc="${esc(u.num)}">
            ${head}
${meta}${notes ? notes + '\n' : ''}${sections}
${signers ? signers + '\n' : ''}${foot ? foot + '\n' : ''}        </section>`;
}).join('\n\n');

// "Last amended 07 May 1992": the latest ratification date the Archives give for any amendment (nothing is shown if none parses)
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ratified = units.map((u) => /Ratified ([A-Z][a-z]+)\.? (\d{1,2}), (\d{4})/.exec(u.meta || '')).filter(Boolean)
  .map((m) => ({ y: Number(m[3]), m: MONTHS.findIndex((x) => x.startsWith(m[1].slice(0, 3))), d: Number(m[2]) })).filter((r) => r.m >= 0)
  .sort((a, b) => (a.y - b.y) || (a.m - b.m) || (a.d - b.d)).pop();
const amendedHtml = ratified ? `                <span class="rules-page-date">Last amended <b>${String(ratified.d).padStart(2, '0')} ${MONTHS[ratified.m]} ${ratified.y}</b></span>\n` : '';
// "Archives reviewed 20 November 2025": the earliest review date of the three transcriptions (the notes come from the oldest), as dev/constitution-parse.mjs read it
const rev = /^(\d{4})-(\d{2})-(\d{2})$/.exec(DOC.source.reviewed || '');
const reviewedHtml = rev ? `                <span class="rules-page-date">Archives reviewed <b>${String(Number(rev[3])).padStart(2, '0')} ${MONTHS[Number(rev[2]) - 1]} ${rev[1]}</b></span>\n` : '';
const nArticles = units.filter((u) => u.kind === 'article').length;
const nAmendments = units.filter((u) => u.kind === 'amendment').length;
const title = 'The Constitution | Monitoring the House Floor';
const desc = 'The Constitution of the United States, the Preamble, all seven Articles, and all 27 Amendments in full, from the National Archives transcription.';
const html = `<!DOCTYPE html>
<!-- GENERATED by dev/constitution-page.mjs from dev/constitution.json. Do not edit. -->
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(desc)}">
    <link rel="canonical" href="https://house-floor.evanhollander.org/constitution">
    <meta property="og:type" content="website">
    <meta property="og:url" content="https://house-floor.evanhollander.org/constitution">
    <meta property="og:title" content="${esc(title)}">
    <meta property="og:description" content="${esc(desc)}">
    <meta property="og:image" content="https://house-floor.evanhollander.org/house-social.webp">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${esc(title)}">
    <meta name="twitter:description" content="${esc(desc)}">
    <meta name="twitter:image" content="https://house-floor.evanhollander.org/house-social.webp">
    <!-- The generated stylesheet with every rule and no comments, as the other pages use. Bump the tag when styles.css changes (npm run css). -->
    <link rel="stylesheet" href="styles.house.css?v=20261207a">
    <!-- Bare names on purpose: the middleware resolves these to the asking chamber's icons. -->
    <link rel="icon" type="image/svg+xml" href="favicon.svg">
    <link rel="icon" type="image/png" sizes="64x64" href="favicon.png">
    <link rel="icon" type="image/x-icon" href="favicon.ico">
</head>
<body>
    <header class="rules-page-header">
        <a href="/">&larr; Monitoring the House Floor</a>
    </header>

    <main class="rules-page">
        <div class="rules-page-intro">
            <div class="rules-page-top">
                <div class="rules-page-eyebrow" aria-hidden="true">&nbsp;</div>   <!-- no eyebrow text here; the line stays so the title block is the Rules page's height -->
                <span class="panel-source">Source: <a href="${esc(DOC.source.url)}" target="_blank" rel="noopener">National Archives and Records Administration</a></span>
            </div>
            <h1>The Constitution</h1>
            <div class="rules-page-meta">
                <span><b>${nArticles}</b> articles</span>
                <span><b>${nAmendments}</b> amendments</span>
${amendedHtml}${reviewedHtml}            </div>
        </div>

${body}
    </main>

    <footer class="site-footer">
        <div class="site-footer-primary">
            <span class="site-footer-brand">Monitoring the House Floor</span>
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
const out = path.join(root, 'constitution.html');
fs.writeFileSync(out, html);
console.log(`${units.length} units, ${Math.round(html.length / 1024)} KB -> ${out}`);
