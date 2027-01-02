#!/usr/bin/env node
// THE REDLINE PAGE: house-rules-redline.html, the Rules of the House as the 120th Congress's draft resolution would change them, clause by clause, with a switch between the 119th rules, the redline, and the rules as amended.
//
//   node dev/house-rules-redline-page.mjs
//
// The pieces come from lib/house-rules-redline.js (dev/rules-redline.mjs: the 119th clauses in dev/hres5/house-rule-clauses-119.js with the operations in dev/rules-redline-changes.mjs applied, and checked against the
// resolution's own quoted text). Nothing here is written by hand or by a model. Every rule and clause is on the page; the ones the resolution touches carry the redline.
import fs from 'node:fs';
import { SITE_FOOTER } from './site-footer.mjs';
import { SITE_HEADER } from './site-header.mjs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
require(path.join(root, 'dev/hres5/house-rule-clauses-119.js'));
require(path.join(root, 'lib/house-rules-redline.js'));
const RM = require(path.join(root, 'lib/rule-modal.js'));
const DOC = globalThis.HouseRuleClauses;
const RL = globalThis.HouseRulesRedline;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI', 'XXII', 'XXIII', 'XXIV', 'XXV', 'XXVI', 'XXVII', 'XXVIII', 'XXIX'];
const ruleId = (r) => `rule-${r.toLowerCase()}`;
const clauseId = (r, n) => `${ruleId(r)}-clause-${n}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dateText = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? `${m[3]} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : ''; };

// a clause's pieces as one string with private-use marks around what is struck (E000 E001) and what is inserted (E002 E003), so it can be cut into its lettered parts and each part drawn with its own tags
const D0 = '\uE000', D1 = '\uE001', I0 = '\uE002', I1 = '\uE003', MK = '[\\uE000-\\uE003]*';
const marked = (segs) => segs.map(([k, s]) => (k === 'd' ? D0 + s + D1 : k === 'i' ? I0 + s + I1 : s)).join('');
const SPLIT = new RegExp(`(?<=[.:;\\u2014\\u201d\\u201c"]${MK})\\s+(?=${MK}(?:\\([a-z]\\)(?:\\(\\d{1,2}\\))?\\s|\\(\\d{1,2}\\)\\s))`);
// draw a marked string as HTML, starting inside the state the previous part ended in; returns [html, state]
function draw(str, state) {
  let html = ''; let buf = '';
  const flush = () => { if (buf) { html += state === 'd' ? `<del class="rl-del">${esc(buf)}</del>` : state === 'i' ? `<ins class="rl-ins">${esc(buf)}</ins>` : esc(buf); buf = ''; } };
  for (const ch of str) {
    if (ch === D0) { flush(); state = 'd'; } else if (ch === I0) { flush(); state = 'i'; } else if (ch === D1 || ch === I1) { flush(); state = ''; } else buf += ch;
  }
  flush(); return [html, state];
}
function rows(segs, status) {
  const parts = marked(segs).split(SPLIT);
  let state = '';
  return parts.map((p) => {
    const plain = p.replace(/[\uE000-\uE003]/g, '');
    const m = /^(\((?:[a-z]|\d{1,2})\)(?:\(\d{1,2}\))?)\s+/.exec(plain);
    let label = '', rest = p;
    if (m) {   // walk the marked string past the label's visible characters
      let seen = 0; let i = 0; const want = m[0].length; let lead = '';
      for (; i < p.length && seen < want; i++) { const ch = p[i]; if (/[\uE000-\uE003]/.test(ch)) { lead += ch; } else { seen++; lead += ch; } }
      label = lead; rest = p.slice(i);
    }
    const startState = state;
    const [lh, ls] = draw(label.replace(/\s+$/, ''), startState);
    const [rh, rs] = draw(rest, ls || (label ? ls : startState));
    const wasState = state; state = rs;
    const lab = m ? lh.replace(/\s+$/, '') : '';
    const whole = lab + rh;
    const onlyDel = /^(?:<del class="rl-del">[^<]*<\/del>)+$/.test(whole) ? ' rl-row-del' : '';
    const onlyIns = /^(?:<ins class="rl-ins">[^<]*<\/ins>)+$/.test(whole) ? ' rl-row-ins' : '';
    return `                <div class="rules-page-row${/^\(\d{1,2}\)$/.test(m ? m[1] : '') ? ' lv1' : ''}${onlyDel}${onlyIns}"><div class="rules-page-lab">${lab}</div><div class="rules-page-text">${rh}</div></div>`;
  }).join('\n');
}
// "Sec. 2(f)" links to the draft's PDF, opened at the page the section begins on with its heading searched for (the PDF open parameters #page= and #search=; a viewer that ignores the search still opens the page)
const pdfLink = (ch) => `<a class="rl-cite" href="${esc(RL.source.url)}#page=${ch.page}&amp;search=${encodeURIComponent(ch.find)}" target="_blank" rel="noopener" title="Open the draft resolution's PDF at this section (page ${ch.page})">${esc(ch.cite)}</a>`;
const note = (c) => { const ch = RL.changes.find((x) => x.id === c.change.split(',')[0]); return ch ? `${pdfLink(ch)} ${esc(ch.title)}` : ''; };
const STATUS = { new: 'New clause', removed: 'Struck', renumbered: 'Renumbered', changed: '' };

const rulesWith = ROMAN.filter((r) => DOC.rules[r] || RL.newRules[r]);
let clauseTotal = 0; let touched = 0;
// an untouched clause is its 119th text, drawn the same way as a changed one
const plainClause = (r, n) => { const c = DOC.rules[r][n]; return { status: 'same', heading: c.heading || null, segs: [['s', c.text]] }; };
const body = rulesWith.map((r) => {
  const isNew = !!RL.newRules[r];
  const title = isNew ? RL.newRules[r].title : DOC.titles[r] || '';
  const map = new Map();   // clause number -> view
  if (isNew) for (const n of Object.keys(RL.newRules[r].clauses)) map.set(n, { status: 'new', heading: RL.newRules[r].clauses[n].heading, change: RL.newRules[r].change, segs: [['i', RL.newRules[r].clauses[n].text]] });
  else {
    const was = new Set(Object.values(RL.rules[r] || {}).filter((v) => v.status === 'renumbered').map((v) => String(v.was)));
    for (const n of Object.keys(DOC.rules[r])) if (!(RL.rules[r] && RL.rules[r][n]) && !was.has(n)) map.set(n, plainClause(r, n));
    for (const [n, v] of Object.entries(RL.rules[r] || {})) map.set(n, v);
  }
  const items = [...map.entries()].map(([n, v]) => ({ n, v })).sort((a, b) => Number(a.n) - Number(b.n));
  clauseTotal += items.length; touched += items.filter((x) => x.v.status !== 'same').length;
  const clauses = items.map(({ n, v }) => {
    const same = v.status === 'same';
    const only = v.status === 'new' ? ' rl-only-new' : v.status === 'removed' ? ' rl-only-old' : same ? ' rl-same' : '';
    const was = v.status === 'renumbered' ? ` <span class="rl-was">was clause ${esc(v.was)}</span>` : '';
    const tag = STATUS[v.status] ? `<span class="rl-status rl-status-${v.status}">${STATUS[v.status]}</span>` : '';
    const absent = v.status === 'new' ? `<div class="rl-absent rl-absent-old">Not in the 119th rules.</div>` : v.status === 'removed' ? `<div class="rl-absent rl-absent-new">Struck from the 120th draft.</div>` : '';
    return `            <div class="rules-page-clause${only}" id="${clauseId(r, n)}">
                <h3>Clause ${esc(n)}${was}${v.heading ? ` <span>${esc(v.heading)}</span>` : ''} ${tag}</h3>
${same ? '' : `                <div class="rl-note">${note(v)}</div>\n`}${absent}                <div class="rl-body">
${rows(v.segs, v.status)}
                </div>
            </div>`;
  }).join('\n');
  const rcount = RL.rules[r] || isNew;
  return `        <section class="rules-page-rule${isNew ? ' rl-rule-new' : ''}${rcount ? ' rl-rule-changed' : ''}" id="${ruleId(r)}" data-toc="${esc(`${r} · ${title}`)}">
            <h2><span class="rules-page-num">Rule ${r}</span> ${esc(title)}${isNew ? ' <span class="rl-status rl-status-new">New rule</span>' : ''}</h2>
${clauses}
        </section>`;
}).join('\n\n');

const changeList = RL.changes.map((c) => `<li>${pdfLink(c)} ${esc(c.title)} <span class="rl-at">${c.at.map((a) => { const [r, n] = a.split('.'); return `<a href="#${n ? clauseId(r, n) : ruleId(r)}">${esc(n ? `${r}.${n}` : `Rule ${r}`)}</a>`; }).join(', ')}</span></li>`).join('\n');

const title = 'Rules of the House: 120th Congress draft redline | Monitoring the House Floor';
const desc = 'The Rules of the House of Representatives for the 119th Congress, the changes the 120th Congress draft resolution would make, and the rules as amended, clause by clause.';
const html = `<!DOCTYPE html>
<!-- GENERATED by dev/house-rules-redline-page.mjs from lib/house-rules-redline.js. Do not edit. -->
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(desc)}">
    <link rel="canonical" href="https://house-floor.evanhollander.org/house-rules-redline">
    <meta property="og:type" content="website">
    <meta property="og:url" content="https://house-floor.evanhollander.org/house-rules-redline">
    <meta property="og:title" content="${esc(title)}">
    <meta property="og:description" content="${esc(desc)}">
    <meta property="og:image" content="https://house-floor.evanhollander.org/house-social.webp">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${esc(title)}">
    <meta name="twitter:description" content="${esc(desc)}">
    <meta name="twitter:image" content="https://house-floor.evanhollander.org/house-social.webp">
    <link rel="stylesheet" href="styles.house.css?v=bd3f95f06b">
    <link rel="icon" type="image/svg+xml" href="favicon.svg">
    <link rel="icon" type="image/png" sizes="64x64" href="favicon.png">
    <link rel="icon" type="image/x-icon" href="favicon.ico">
    <script src="lib/api-base.js?v=90709dd754"></script>
</head>
<body>
${SITE_HEADER}

    <main class="rules-page rl-page" data-view="redline" data-scope="all" data-draft-date="${esc(RL.source.date)}">
        <div class="rules-page-intro">
            <div class="rules-page-top">
                <div class="rules-page-eyebrow" data-rl="eyebrow">119th Congress to 120th Congress draft</div>
                <span class="panel-source">Source: <a href="${esc(RL.source.url)}" target="_blank" rel="noopener" data-rl="source">Draft resolution (House Democrats)</a></span>
            </div>
            <h1>Rules of the House: redline</h1>
            <div class="rules-page-meta">
                <span><b>${RL.changes.length}</b> changes</span>
                <span><b>${touched}</b> of <b>${clauseTotal}</b> clauses changed</span>
                <span class="rules-page-date" data-rl="meta">Draft dated <b>${esc(dateText(RL.source.date))}</b></span>
            </div>
            <div class="rl-switch-row">
                <div class="bills-sort-switcher rl-switch" role="group" aria-label="Which version of the rules to show">
                    <button type="button" class="bills-sort-btn" data-view="old" aria-pressed="false">119th rules</button>
                    <button type="button" class="bills-sort-btn active" data-view="redline" aria-pressed="true">Redline</button>
                    <button type="button" class="bills-sort-btn" data-view="new" aria-pressed="false" data-rl="pill">120th draft</button>
                </div>
                <div class="bills-sort-switcher rl-switch rl-scope" role="group" aria-label="Which clauses to show">
                    <button type="button" class="bills-sort-btn active" data-scope="all" aria-pressed="true">All clauses</button>
                    <button type="button" class="bills-sort-btn" data-scope="changed" aria-pressed="false">Changed only</button>
                </div>
            </div>
        </div>

        <div class="rl-lede">
            <div class="rl-status-lede" data-rl="lede"><p>This is a <b>draft</b> resolution for the 120th Congress (${esc(dateText(RL.source.date))}); it is not yet adopted. Section 2 amends the standing rules; those changes are shown here against the 119th Congress's rules, word for word from the draft. The draft's separate orders (sections 3 to 5) are not rules text and are not shown.</p></div>
            <aside class="rl-disclosure" aria-label="How this redline was made">
                <h2>Made with AI</h2>
                <p>The redline and the 120th draft version of the rules on this page were created with artificial intelligence (AI) from the original draft from the Rules Committee. The 119th rules are the House's own text, unchanged.</p>
                <p>Accuracy was tested in four ways:</p>
                <ol>
                    <li>The draft resolution's PDF was converted to text by software, and each amendment instruction in section 2 (strike, insert, replace, add at the end) was written out as a checked list of changes, using the draft's own words.</li>
                    <li>A program confirmed that every passage quoted in section 2 of the draft appears in that list, so a skipped or mistyped change stops the build.</li>
                    <li>Each passage to be struck was required to appear exactly once in the 119th clause it names, and no two changes were allowed to touch the same words.</li>
                    <li>An automated test confirmed that, for every changed clause, the unchanged and struck words put back together match the 119th rules word for word.</li>
                </ol>
                <p>A sampling of sections was also checked by hand against the draft for accuracy. Errors may remain. The <a href="${esc(RL.source.url)}" target="_blank" rel="noopener">draft resolution</a> and the <a href="/house-rules">Rules of the House</a> are the authorities.</p>
            </aside>
            <details class="rl-changes"><summary>All ${RL.changes.length} changes</summary><ol>
${changeList}
            </ol></details>
        </div>

${body}
    </main>

${SITE_FOOTER}
    <script defer src="lib/util.js?v=b7959b3e35"></script>
    <script defer src="lib/source-pop.js?v=52c7fedc02"></script>
    <script defer src="lib/scroll-fade.js?v=409062b89e"></script>
    <script defer src="lib/toc.js?v=b352a74a11"></script>
    <script defer src="lib/site-footer.js?v=415cfb658c"></script>
    <script defer src="lib/ai-pref.js?v=47bc5558bc"></script>
    <script defer src="lib/rules-page.js?v=c84d64cf60"></script>
    <script defer src="lib/rules-redline.js?v=052a82284d"></script>
    <script defer src="lib/rules-redline-status.js?v=3a20ba3eab"></script>
    <script defer src="lib/page-search.js?v=91aa893dd6"></script>
</body>
</html>
`;
fs.writeFileSync(path.join(root, 'house-rules-redline.html'), html);
console.log(`${rulesWith.length} rules, ${clauseTotal} clauses (${touched} changed), ${Math.round(html.length / 1024)} KB -> house-rules-redline.html`);
