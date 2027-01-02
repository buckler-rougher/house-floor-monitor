/**
 * A bill's text as HTML, from GovInfo's own bill XML (https://www.govinfo.gov/content/pkg/BILLS-<congress><type><number><version>/xml/BILLS-<congress><type><number><version>.xml).
 *
 *   BillText.render(xml) -> { html, head: { legisNum, officialTitle, chamber }, sections: n } | null
 *   BillText.packageName(congress, type, number, versionCode) -> 'BILLS-<congress><type><number><code>'
 *   BillText.versionsOf(record)  -> [{ code, type, date, formats[] }] newest first, read from the bill's textVersions (package names in their urls)
 *
 * The XML is the bill as printed: division, title, section, subsection, paragraph, subparagraph, clause, subclause, item, with an <enum> ("(a)") and a <header> ("IN GENERAL.") at the head of each and the
 * words in <text>. A block becomes a <div class="bt-<name>"> whose first paragraph carries the enum and header and the first <text>; its children follow. Quoted amendments (<quoted-block>) become block
 * quotes. Inline markup (quote, term, italic, bold, cross-references, act names) is kept as spans, links to the U.S. Code and Statutes stay plain text. Anything not known is passed through as its text,
 * so a new element never loses words. The output is escaped here; nothing from the file is trusted.
 * No browser objects: runs in the Pages function and in the tests.
 */
(function (root) {
  'use strict';
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '\u2014', ndash: '\u2013', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d', sect: '\u00a7', para: '\u00b6', deg: '\u00b0', hellip: '\u2026' };
  const decode = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, d, h, n) => (n ? (ENT[n.toLowerCase()] != null ? ENT[n.toLowerCase()] : m) : String.fromCodePoint(d ? +d : parseInt(h, 16))));

  // blocks with an enum and a header at the head
  const BLOCKS = new Set(['division', 'title', 'subtitle', 'part', 'subpart', 'chapter', 'subchapter', 'section', 'subsection', 'paragraph', 'subparagraph', 'clause', 'subclause', 'item', 'subitem', 'subsubitem',
    'appropriations-major', 'appropriations-intermediate', 'appropriations-small', 'resolved-clause', 'whereas', 'preamble', 'amendment-block', 'legis-body', 'resolution-body', 'amendment-body', 'continuation-text', 'after-quoted-block']);
  const SKIP = new Set(['metadata', 'dublinCore', 'toc', 'form', 'attestation', 'endorsement', 'pagebreak', 'table-of-contents']);
  const INLINE_CLASS = { quote: 'bt-quote', term: 'bt-term', 'short-title': 'bt-short', 'act-name': 'bt-act', 'committee-name': 'bt-cm', 'external-xref': 'bt-xref', 'internal-xref': 'bt-xref', 'quote-t': 'bt-quote', 'strike': 'bt-strike', 'superscript': 'bt-sup', 'subscript': 'bt-sub' };

  // a tolerant tree (tags, attributes, text, CDATA)
  function tree(xml) {
    const rootEl = { name: '#root', kids: [], attrs: {} }, stack = [rootEl];
    const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
    let m;
    while ((m = re.exec(xml))) {
      const top = stack[stack.length - 1];
      if (m[1] !== undefined) top.kids.push({ text: m[1] });
      else if (m[6] !== undefined) { top.kids.push({ text: decode(m[6]) }); }
      else if (m[3]) {
        if (m[2]) { if (stack.length > 1) stack.pop(); } else {
          const attrs = {};
          String(m[4] || '').replace(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (_, k, a, b) => { attrs[k] = decode(a != null ? a : b); return ''; });
          const el = { name: m[3], kids: [], attrs }; top.kids.push(el); if (!m[5]) stack.push(el);
        }
      }
    }
    return rootEl;
  }
  const textOf = (el) => (el.text != null ? el.text : el.kids.map(textOf).join(''));
  const one = (el, name) => el.kids.find((k) => k.name === name);

  function inline(node) {
    if (node.text != null) return esc(node.text);
    const n = node.name;
    if (SKIP.has(n)) return '';
    const inner = node.kids.map(inline).join('');
    if (n === 'italic' || n === 'i') return `<em>${inner}</em>`;
    if (n === 'bold' || n === 'b') return `<strong>${inner}</strong>`;
    if (n === 'linebreak') return '<br>';
    if (n === 'enum' || n === 'header') return inner;
    if (INLINE_CLASS[n]) return `<span class="${INLINE_CLASS[n]}">${inner}</span>`;
    if (BLOCKS.has(n) || n === 'quoted-block') return block(node, 0);
    return inner;   // unknown inline markup: its words are kept
  }
  // a <text> that holds blocks of its own (a quoted block inside a sentence) is cut into runs of words and blocks
  function textRuns(el) {
    const words = [], blocks = [];
    for (const k of el.kids) {
      if (k.name && (BLOCKS.has(k.name) || k.name === 'quoted-block')) blocks.push(block(k, 1));
      else words.push(inline(k));
    }
    return { words: words.join(''), blocks: blocks.join('') };
  }

  let count = 0, toc = [], quoted = 0;   // quoted: inside a quoted amendment, whose sections belong to another law and are not this bill's contents
  const TOC_LABEL = { division: 'Division', title: 'Title', subtitle: 'Subtitle', part: 'Part', subpart: 'Subpart', chapter: 'Chapter', subchapter: 'Subchapter', section: 'Sec.' };
  const TOC_DEPTH = { division: 0, title: 1, subtitle: 2, part: 2, subpart: 3, chapter: 2, subchapter: 3, section: 4 };
  function block(el, depth) {
    const n = el.name;
    if (SKIP.has(n)) return '';
    if (n === 'quoted-block') { quoted++; const inner = el.kids.map((k) => (k.name ? block(k, depth + 1) : esc(k.text || '').trim() ? `<p>${esc(k.text)}</p>` : '')).join(''); quoted--; return `<blockquote class="bt-quoted">${inner}</blockquote>`; }
    if (!BLOCKS.has(n)) {
      if (n === 'text') { const r = textRuns(el); return `<p class="bt-text">${r.words}</p>${r.blocks}`; }
      if (n === 'table' || n === 'tgroup') return `<pre class="bt-table">${esc(textOf(el).replace(/\n\s+/g, '\n'))}</pre>`;
      // an element this reader does not know: its blocks are drawn if it holds any, else its words are kept as a paragraph, so no words are lost
      if (el.kids.some((k) => k.name && (BLOCKS.has(k.name) || k.name === 'text' || k.name === 'quoted-block'))) return el.kids.map((k) => (k.name ? block(k, depth) : '')).join('');
      const words = inline(el).trim();
      return words ? `<p class="bt-p">${words}</p>` : '';
    }
    if (n === 'section' && !quoted) count++;
    const en = one(el, 'enum'), hd = one(el, 'header');
    const lead = [en ? `<span class="bt-enum">${esc(textOf(en).trim())}</span>` : '', hd ? `<span class="bt-header">${inline(hd)}</span>` : ''].filter(Boolean).join(' ');
    let anchor = el.attrs && el.attrs.id ? `bt-${el.attrs.id}` : '';
    if (TOC_LABEL[n] && (en || hd) && !quoted) {
      if (!anchor) anchor = `bt-n${toc.length + 1}`;
      toc.push({ depth: TOC_DEPTH[n], label: [TOC_LABEL[n] + (en ? ' ' + textOf(en).trim().replace(/\.$/, '') : ''), hd ? textOf(hd).replace(/\s+/g, ' ').trim() : ''].filter(Boolean).join(n === 'section' ? '. ' : ': '), id: anchor });
    }
    let firstText = true, out = '', head = lead;
    // a section or a larger division is headed on a line of its own (SEC. 2. THING.); a subsection's header leads its first words (IN GENERAL.—)
    if (!/[^\s]/.test(textOf({ kids: [en, hd].filter(Boolean) }))) head = '';
    if (head && /^(division|title|subtitle|part|subpart|chapter|subchapter|section|appropriations-major|appropriations-intermediate)$/.test(n)) { out += `<p class="bt-p bt-heading">${head}</p>`; head = ''; }
    for (const k of el.kids) {
      if (k === en || k === hd) continue;
      if (k.name === 'text') {
        const r = textRuns(k);
        if (firstText && head) { out += `<p class="bt-p">${head}${head && r.words ? ' ' : ''}${r.words}</p>${r.blocks}`; head = ''; }
        else out += `<p class="bt-p">${r.words}</p>${r.blocks}`;
        firstText = false;
      } else if (k.name) {
        if (head) { out += `<p class="bt-p">${head}</p>`; head = ''; }
        out += block(k, depth + 1);
      } else if (k.text && k.text.trim()) { out += `<p class="bt-p">${esc(k.text.trim())}</p>`; }
    }
    if (head) out += `<p class="bt-p">${head}</p>`;
    const tag = n === 'section' || n === 'division' || n === 'title' ? ' data-level="major"' : '';
    const id = anchor ? ` id="${esc(anchor)}"` : '';
    return `<div class="bt-${esc(n)}"${id}${tag}>${out}</div>`;
  }

  // The entries the side contents list (lib/toc.js) carries, for EVERY bill's text: as deep as reads well, 2 to 60 (a phone shows one dot each): divisions, titles and subtitles; else divisions and titles;
  // else divisions; else the sections (up to 150); else whatever top-level entries there are; else nothing here (the page still lists "The text" itself, so no text is without the list).
  function sideToc(list) {
    for (const max of [2, 1, 0]) {
      const pick = list.filter((x) => x.depth <= max && x.depth < 4);
      if (pick.length >= 2 && pick.length <= 60) return pick;
    }
    const secs = list.filter((x) => x.depth === 4);
    if (secs.length >= 1 && secs.length <= 150) return secs;
    const top = list.filter((x) => x.depth < 4);
    return top.length ? top.slice(0, 60) : secs.slice(0, 150);
  }

  function render(xml) {
    const src = String(xml || '');
    if (!/<(bill|resolution|amendment-doc)\b/.test(src)) return null;
    count = 0; toc = []; quoted = 0;
    const t = tree(src);
    const doc = (function find(e) { for (const k of e.kids || []) { if (k.name && /^(bill|resolution|amendment-doc)$/.test(k.name)) return k; const f = k.name && find(k); if (f) return f; } return null; })(t);
    if (!doc) return null;
    const meta = one(doc, 'form') || {};
    const head = {
      legisNum: textOf(meta.kids && (function f(e) { for (const k of e.kids || []) { if (k.name === 'legis-num') return k; const r = k.name && f(k); if (r) return r; } return null; })(meta) || { text: '' }).trim(),
      officialTitle: textOf((function f(e) { for (const k of e.kids || []) { if (k.name === 'official-title') return k; const r = k.name && f(k); if (r) return r; } return null; })(doc) || { text: '' }).replace(/\s+/g, ' ').trim(),
    };
    const parts = [];
    const preamble = one(doc, 'preamble');
    if (preamble) parts.push(block(preamble, 0));
    for (const k of doc.kids) if (k.name && (k.name === 'legis-body' || k.name === 'resolution-body' || k.name === 'amendment-body')) parts.push(k.kids.map((c) => (c.name ? block(c, 0) : esc(c.text || '').trim() ? `<p class="bt-p">${esc(c.text.trim())}</p>` : '')).join(''));
    const html = parts.join('');
    if (!html.trim()) return null;
    // the entries of the side list are marked where they stand (data-toc holds the label), and lib/bill-page.js hands them to the site's Contents list
    const side = sideToc(toc);
    let marked = html;
    for (const x of side) marked = marked.replace(`id="${x.id}"`, `id="${x.id}" data-toc="${esc(x.label)}"`);
    return { html: marked, head, sections: count, toc, side: side.length };
  }

  const packageName = (congress, type, number, code) => `BILLS-${congress}${type}${number}${code}`;
  function versionsOf(rec) {
    const out = [];
    for (const v of [].concat((rec && rec.textVersions) || [])) {
      const urls = [].concat(v.formats || []).map((f) => f.url || '');
      let code = null;
      for (const u of urls) { const m = /BILLS-\d+[a-z]+\d+([a-z]+\d*)\.(?:htm|pdf|xml|txt)/i.exec(u); if (m) { code = m[1].toLowerCase(); break; } }
      if (code) out.push({ code, type: v.type || code.toUpperCase(), date: v.date || '', formats: [].concat(v.formats || []) });
    }
    return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }
  const xmlUrl = (pkg) => `https://www.govinfo.gov/content/pkg/${pkg}/xml/${pkg}.xml`;
  const pdfUrl = (pkg) => `https://www.govinfo.gov/content/pkg/${pkg}/pdf/${pkg}.pdf`;

  const api = { sideToc, render, packageName, versionsOf, xmlUrl, pdfUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BillText = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
