#!/usr/bin/env node
// PRECEDENTS OF THE HOUSE: precedents.html, an index of the House's published precedents (Hinds', Cannon's, Deschler's and Deschler-Brown, and the 2017 series), one volume to a section, each chapter, part, and
// section listed with its title and linked to the Government Publishing Office's own text of it.
//
//   node dev/precedents-page.mjs
//
// The list is dev/precedents.json, which dev/precedents-fetch.mjs read from govinfo; nothing here is written by hand or by a model, and none of the precedents' text is copied: every link goes to govinfo, which serves
// each chapter and section as HTML. A heading with no text of its own (a part such as "A. General Principles") is not a link. Uses the Rules page's markup, styles, and script. Ids are the volume's govinfo id, lowercased.
import fs from 'node:fs';
import path from 'node:path';
const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const DOC = JSON.parse(fs.readFileSync(path.join(root, 'dev/precedents.json'), 'utf8'));
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);

const SHORT = { hinds: "Hinds'", cannon: "Cannon's", deschler: 'Deschler', precedents: '2017 series' };
const volNo = (v) => (/-V(\d+(?:-\d+)?)$/.exec(v.id) || [, ''])[1].replace('-', '–');
const nice = (t) => String(t).replace(/^(Chapter \d+)-\s*/, '$1 - ');   // govinfo files Hinds' first chapter as "Chapter 1- The Meeting"
const link = (pkg, g) => (g.html ? `<a class="ext" href="https://www.govinfo.gov/content/pkg/${pkg}/html/${g.id}.htm" target="_blank" rel="noopener">${esc(nice(g.title))}</a>` : esc(nice(g.title)));

// a volume's granules come in reading order and the id carries the place ("...-1-2-3" is the third child of "...-1-2"): a nested list, each entry under the one its id extends
function tree(v) {
  const nodes = new Map(); const top = [];
  let last = null;
  for (const g of v.granules) {
    const node = { g, kids: [] };
    const parent = nodes.get(g.id.replace(/-\d+$/, ''));
    if (parent) parent.kids.push(node);
    else if (last && g.depth > last.g.depth) last.kids.push(node);   // an id whose parent was not listed hangs from the entry before it
    else top.push(node);
    nodes.set(g.id, node); last = node;
  }
  return top;
}
// the parsed rulings (dev/precedents-index*.py) by set and chapter: a chapter in the outline that has some carries a button that opens them in place (lib/precedents-search.js)
const SETKEY = { hinds: 'h', cannon: 'c', deschler: 'd', precedents: 'p' };
const DATA = { h: ['hinds'], c: ['cannon'], d: ['deschler', 'd18'], p: ['p2017'] };   // Deschler-Brown volume 18 is PDF only, so its rulings are a file of their own
const COUNT = {};
for (const [k, files] of Object.entries(DATA)) {
  COUNT[k] = {};
  for (const f of files) {
    const file = path.join(root, `precedents-data/${f}.json`);
    if (!fs.existsSync(file)) continue;
    for (const r of JSON.parse(fs.readFileSync(file, 'utf8')).rows) COUNT[k][r[1]] = (COUNT[k][r[1]] || 0) + 1;
  }
}
const countOf = (set, g) => { const m = /^(?:Chapter|Ch\.) (\d+)/.exec(g.title); return m && COUNT[set] && COUNT[set][m[1]] ? [m[1], COUNT[set][m[1]]] : null; };
// a chapter with parsed rulings is a dropdown: the row opens its rulings (the cards are filled in by lib/precedents-search.js), the Government Publishing Office's own chapter link and its sub-outline sit inside
const CHEVRON = '<svg class="prec-chev" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5"/></svg>';
const list = (pkg, nodes, set) => `<ul>${nodes.map((n) => {
  const c = n.g.depth === 1 ? countOf(set, n.g) : null;
  const kids = n.kids.length ? list(pkg, n.kids, set) : '';
  if (!c) return `<li>${link(pkg, n.g)}${kids}</li>`;
  const gpo = `<a class="ext prec-gpo-link" href="https://www.govinfo.gov/content/pkg/${pkg}/pdf/${n.g.id}.pdf" target="_blank" rel="noopener" aria-label="The whole chapter as a PDF at the Government Publishing Office">PDF</a>`;   // govinfo serves every chapter as a PDF, the 2017 series' too (no HTML)
  return `<li class="prec-chapter-item"><div class="prec-chapter-head"><button type="button" class="prec-open" data-set="${set}" data-ch="${c[0]}" aria-expanded="false">${CHEVRON}<span class="prec-open-title">${esc(nice(n.g.title))}</span><span class="prec-open-n">${c[1].toLocaleString('en-US')}</span></button>${gpo}</div>`
    + `<div class="prec-chapter-rulings" inert><div class="prec-panel-inner"><div class="prec-slot"></div><details class="prec-outline"><summary>Outline at the Government Publishing Office</summary>${n.g.html ? `<p class="prec-outline-chapter">${link(pkg, n.g)}</p>` : ''}${kids}</details></div></div></li>`;
}).join('')}</ul>`;

// a volume that is only an index (Cannon's 9 to 11, an index and digest of the volumes before them) has no text to read or search: it is one line at the foot of the page, not a section of entries
const isIndex = (v) => v.granules.every((g) => /^(?:Index|Front Matter)/.test(g.title));
const INDEXES = DOC.sets.flatMap((s) => s.volumes.filter(isIndex).map((v) => ({ set: s.id, v })));
const nGran = DOC.sets.reduce((n, s) => n + s.volumes.filter((v) => !isIndex(v)).reduce((m, v) => m + v.granules.length, 0), 0);
const nVol = DOC.sets.reduce((n, s) => n + s.volumes.filter((v) => !isIndex(v)).length, 0);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const f = /^(\d{4})-(\d{2})-(\d{2})$/.exec(DOC.source.fetched || '');
const fetchedHtml = f ? `                <span class="rules-page-date">Listed <b>${f[3]} ${MONTHS[Number(f[2]) - 1]} ${f[1]}</b></span>\n` : '';

// the search, first on the page: the box and the results are filled by lib/precedents-search.js from precedents-data/deschler.json (dev/precedents-index.py)
const searchSection = `        <section class="rules-page-rule" id="search" data-toc="Search">
            <h2>Search the precedents</h2>
            <div class="rules-page-clause">
                <div class="rules-page-text rules-page-ui rules-page-flow">
                    <p>Search the House&rsquo;s precedents in your own words. Each result links to the full section.</p>
                    <input type="search" id="prec-search" autocomplete="off" aria-label="Search the precedents" aria-controls="prec-results">
                    <div id="prec-filter" class="prec-filter"></div>
                    <div id="prec-results" aria-live="polite"></div>
                </div>
            </div>
        </section>

`;

const body = DOC.sets.flatMap((s) => s.volumes.filter((v) => !isIndex(v)).map((v) => {
  const label = `${SHORT[s.id]} Vol. ${volNo(v)}`;
  return `        <section class="rules-page-rule prec-volume" id="${v.id.toLowerCase()}" data-toc="${esc(label)}">
            <h2>${esc(v.title)}</h2>
            <div class="rules-page-clause">
                <div class="rules-page-text rules-page-ui rules-page-flow">${list(v.id, tree(v), SETKEY[s.id])}</div>
                <div class="rules-page-notes"><p>The whole volume: <a class="ext" href="${esc(v.pdf)}" target="_blank" rel="noopener">PDF at the Government Publishing Office</a></p></div>
            </div>
        </section>`;
})).join('\n\n');

const volLabel = ({ v }) => `<a class="ext" href="${esc(v.pdf)}" target="_blank" rel="noopener">${esc(String(volNo(v)))}</a>`;
const indexLine = INDEXES.length ? `\n        <p class="prec-indexes">${SHORT[INDEXES[0].set]} index and digest: Volumes ${INDEXES.map(volLabel).reduce((a, b, i, all) => (i === 0 ? b : a + (all.length > 2 ? ', ' : ' ') + (i === all.length - 1 ? 'and ' : '') + b), '')} (PDFs)</p>\n` : '';

const title = 'Precedents of the House | Monitoring the House Floor';
const desc = `The House's published precedents (Hinds', Cannon's, Deschler's, and the 2017 series): ${nVol} volumes, each chapter and section linked to the Government Publishing Office's text.`;
const html = `<!DOCTYPE html>
<!-- GENERATED by dev/precedents-page.mjs from dev/precedents.json. Do not edit. -->
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(desc)}">
    <link rel="canonical" href="https://house-floor.evanhollander.org/precedents">
    <meta property="og:type" content="website">
    <meta property="og:url" content="https://house-floor.evanhollander.org/precedents">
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
    <link rel="stylesheet" href="styles.house.css?v=20261206p">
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
                <div class="rules-page-eyebrow" aria-hidden="true">&nbsp;</div>
                <span class="panel-source">Source: <a href="${esc(DOC.source.url)}" target="_blank" rel="noopener">Government Publishing Office</a></span>
            </div>
            <h1>Precedents of the House</h1>
            <div class="rules-page-meta">
                <span><b>${nVol}</b> volumes</span>
                <span><b>${nGran.toLocaleString('en-US')}</b> chapters and sections</span>
${fetchedHtml}            </div>
        </div>

${searchSection}${body}${indexLine}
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
    <script defer src="lib/rules-page.js?v=20261205c"></script>
    <script defer src="lib/search-field.js?v=20261016b"></script>
    <script defer src="lib/empty-state.js?v=20261123h"></script>
    <script defer src="lib/precedents-search.js?v=20261206p"></script>
    <script defer src="lib/precedents-page.js?v=20261206d"></script>
</body>
</html>
`;
const out = path.join(root, 'precedents.html');
fs.writeFileSync(out, html);
console.log(`${nVol} volumes, ${nGran} entries, ${Math.round(html.length / 1024)} KB -> ${out}`);
