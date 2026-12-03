// THE RULE MODAL. A citation of the House's Rules ("clause 2(a)(1) of rule IX") becomes a button that opens the rule itself, verbatim, in the bill window's chrome, with the cited paragraph tinted.
//
//   RuleModal.linkify(escapedText)   -> html: the same text with each citation made a button. The text must already be HTML-escaped; only the citations are touched.
//   RuleModal.citations(text)        -> [{ rule: 'IX', clause: '2', para: '(a)(1)', start, end }] in reading order
//   RuleModal.button(cite, label?)   -> the button's html for one citation
//   RuleModal.open({ rule, clause, para })   one cited paragraph, tinted, with links to the whole rule and to all the Rules
//   RuleModal.open({ rule, full: true })      every clause of one rule
//   RuleModal.open({ all: true })             the table of contents: every rule, in order (the footer's "Rules of the House")
//
// The text comes from /rules/IX.json (one static file per rule, generated from lib/house-rule-clauses.js, which was read off the House's own PDF); nothing here is written by hand or by a model. A button anywhere on the page
// that carries data-rule-open="IX" (and optionally data-clause, data-para), data-rule-full="IX", or data-rule-all opens it, through one click handler on the document.
(function (root) {
  'use strict';
  const RULES_DIR = '/rules/';   // one static file per rule (dev/house-rule-clauses.mjs writes them): the Worker is not involved, so a citation opens even when it is down
  const SOURCE_URL = 'https://rules.house.gov/sites/evo-subsites/rules.house.gov/files/documents/houserules119thupdated.pdf';
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI', 'XXII', 'XXIII', 'XXIV', 'XXV', 'XXVI', 'XXVII', 'XXVIII', 'XXIX'];
  const PARA = '((?:\\([a-z0-9]{1,3}\\))*)';
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);

  // "clause 2(a)(1) of rule IX" and "rule IX, clause 2(a)(1)", in reading order, never overlapping, and only for a rule that exists
  function citations(text) {
    const t = String(text || '');
    const found = [];
    const a = new RegExp('\\bclause\\s+(\\d{1,2})' + PARA + '\\s+of\\s+rule\\s+([IVXL]{1,6})\\b', 'gi');
    const b = new RegExp('\\brule\\s+([IVXL]{1,6}),?\\s+clause\\s+(\\d{1,2})' + PARA, 'gi');
    let m;
    while ((m = a.exec(t))) found.push({ rule: m[3].toUpperCase(), clause: m[1], para: m[2] || '', start: m.index, end: m.index + m[0].length });
    while ((m = b.exec(t))) found.push({ rule: m[1].toUpperCase(), clause: m[2], para: m[3] || '', start: m.index, end: m.index + m[0].length });
    found.sort((x, y) => x.start - y.start);
    const out = [];
    for (const c of found) {
      if (!ROMAN.includes(c.rule)) continue;
      if (out.length && c.start < out[out.length - 1].end) continue;
      out.push(c);
    }
    return out;
  }

  const labelOf = (c) => `Rule ${c.rule}, clause ${c.clause}${c.para}`;

  function button(c, label) {
    return `<button type="button" class="rule-cite" data-rule-open="${esc(c.rule)}" data-clause="${esc(c.clause)}" data-para="${esc(c.para)}">${label == null ? esc(labelOf(c)) : label}</button>`;
  }

  function linkify(escaped) {
    const t = String(escaped || '');
    const cs = citations(t);
    if (!cs.length) return t;
    let out = ''; let at = 0;
    for (const c of cs) { out += t.slice(at, c.start) + button(c, t.slice(c.start, c.end)); at = c.end; }
    return out + t.slice(at);
  }

  const firstCitation = (text) => citations(text)[0] || null;

  // "(a)(1) ... (2) ... (3) ... (b) ..." into one entry per labelled part. A label counts only at the start of a sentence, so "paragraph (a) of this clause" is not split.
  function parts(text) {
    return String(text || '').split(/(?<=[.:;—”“"]) (?=\([a-z]\)(?:\(\d\))?\s|\(\d\)\s)/).map((p) => {
      const m = p.match(/^(\((?:[a-z]|\d)\)(?:\(\d\))?)\s+([\s\S]*)$/);
      return m ? { label: m[1], text: m[2] } : { label: '', text: p };
    });
  }

  // which parts a citation points at: the exact one ("(a)(1)"), else the lettered paragraph it names ("(a)": its first part up to the next letter), else the nearest one that exists
  function citedLabels(list, para) {
    const labs = list.map((p) => p.label);
    let q = String(para || '');
    while (q) {
      if (labs.includes(q)) return new Set([q]);
      const letter = q.match(/^\(([a-z])\)$/);
      if (letter) {
        const out = new Set(); let on = false;
        for (const l of labs) { const m = l.match(/^\(([a-z])\)/); if (m) on = m[1] === letter[1]; if (on) out.add(l); }
        if (out.size) return out;
      }
      const shorter = q.replace(/\([^)]*\)$/, '');
      if (shorter === q) break;
      q = shorter;
    }
    return new Set();
  }

  function bodyHtml(data, ref) {
    const clause = data.clauses && data.clauses[ref.clause];
    if (!clause) return `<p class="rule-modal-empty">The Rules have no clause ${esc(ref.clause)} in rule ${esc(ref.rule)}.</p>`;
    const list = parts(clause.text);
    const hit = citedLabels(list, ref.para);
    return (clause.heading ? `<div class="rule-modal-heading">${esc(clause.heading)}</div>` : '') +
      list.map((p) => `<div class="rule-modal-row${hit.has(p.label) ? ' is-cited' : ''}"><div class="rule-modal-lab">${esc(p.label)}</div><div class="rule-modal-text">${esc(p.text)}</div></div>`).join('');
  }

  const cache = {};
  function load(rule) {
    if (!cache[rule]) {
      cache[rule] = fetch(`${RULES_DIR}${encodeURIComponent(rule)}.json`).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).catch((e) => { delete cache[rule]; throw e; });
    }
    return cache[rule];
  }

  let indexCache = null;
  function loadIndex() {
    if (!indexCache) indexCache = fetch(`${RULES_DIR}index.json`).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).catch((e) => { indexCache = null; throw e; });
    return indexCache;
  }

  const navHtml = (rule) => `<div class="rule-modal-nav">${rule ? `<button type="button" class="rule-modal-navlink" data-rule-full="${esc(rule)}">Read all of Rule ${esc(rule)}</button>` : ''}<button type="button" class="rule-modal-navlink" data-rule-all>All the Rules</button></div>`;

  // every clause of one rule, in order, none tinted
  function fullHtml(data, rule) {
    const nums = Object.keys(data.clauses || {}).sort((a, b) => Number(a) - Number(b));
    return nums.map((n) => {
      const c = data.clauses[n];
      return `<div class="rule-modal-clause"><div class="rule-modal-heading">Clause ${esc(n)}${c.heading ? ` · ${esc(c.heading)}` : ''}</div>` +
        parts(c.text).map((p) => `<div class="rule-modal-row"><div class="rule-modal-lab">${esc(p.label)}</div><div class="rule-modal-text">${esc(p.text)}</div></div>`).join('') + '</div>';
    }).join('') + navHtml(null);
  }

  function tocHtml(index) {
    return `<div class="rule-modal-toc">${index.rules.map((r) => `<button type="button" class="rule-modal-toc-row" data-rule-full="${esc(r.rule)}"><span class="rule-modal-lab">Rule ${esc(r.rule)}</span><span class="rule-modal-toc-title">${esc(r.title || '')}</span><span class="rule-modal-toc-n">${r.clauses} ${r.clauses === 1 ? 'clause' : 'clauses'}</span></button>`).join('')}</div>`;
  }

  let current = null;
  function close() {
    if (!current) return;
    const { overlay, onKey, opener } = current;
    current = null;
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    if (opener && opener.isConnected && opener.focus) opener.focus();
  }

  function open(ref) {
    if (!ref || (!ref.rule && !ref.all) || typeof document === 'undefined') return;
    close();
    const all = !!ref.all;
    const rule = all ? '' : String(ref.rule).toUpperCase();
    const clause = ref.clause ? String(ref.clause) : '1';
    const pill = all ? 'Rules of the House' : `Rule ${esc(rule)}${!ref.full && ref.clause ? ` · Clause ${esc(clause)}` : ''}`;
    const overlay = document.createElement('div');
    overlay.className = 'bill-modal-overlay rule-modal-overlay';
    overlay.innerHTML = `<div class="bill-modal rule-modal" role="dialog" aria-modal="true" aria-labelledby="rule-modal-title">
        <button type="button" class="bill-modal-close" aria-label="Close">✕</button>
        <div class="bill-modal-scroll">
            <div class="bill-modal-top"><div class="bill-modal-header"><span class="bill-modal-id">${pill}</span></div><h2 class="bill-modal-title" id="rule-modal-title">${all ? 'All the Rules' : '&nbsp;'}</h2></div>
            <div class="rule-modal-body" aria-live="polite"><p class="rule-modal-empty">Loading the ${all ? 'Rules' : 'rule'}…</p></div>
            <div class="rule-modal-foot">Source: <a class="bill-modal-source-link" href="${SOURCE_URL}" target="_blank" rel="noopener">Rules of the House, 119th Congress (rules.house.gov)</a></div>
        </div></div>`;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('.bill-modal-close')) close(); });
    document.addEventListener('keydown', onKey);
    current = { overlay, onKey, opener: document.activeElement };
    document.body.appendChild(overlay);
    const closeBtn = overlay.querySelector('.bill-modal-close');
    if (closeBtn) closeBtn.focus();
    const fail = (msg) => { if (current && current.overlay === overlay) overlay.querySelector('.rule-modal-body').innerHTML = `<p class="rule-modal-empty">${msg}</p>`; };
    if (all) {
      loadIndex().then((index) => {
        if (!current || current.overlay !== overlay) return;
        overlay.querySelector('.rule-modal-body').innerHTML = tocHtml(index);
      }).catch(() => fail('The Rules could not be loaded. They are in the Rules of the House, linked below.'));
      return;
    }
    load(rule).then((data) => {
      if (!current || current.overlay !== overlay) return;
      overlay.querySelector('.bill-modal-title').textContent = data.title || `Rule ${rule}`;
      const body = overlay.querySelector('.rule-modal-body');
      body.innerHTML = ref.full ? fullHtml(data, rule) : bodyHtml(data, { rule, clause, para: ref.para || '' }) + navHtml(rule);
      const hit = body.querySelector('.is-cited');
      if (hit && hit.scrollIntoView) hit.scrollIntoView({ block: 'center' });
    }).catch(() => {
      if (!current || current.overlay !== overlay) return;
      overlay.querySelector('.bill-modal-title').textContent = `Rule ${rule}`;
      fail('The rule could not be loaded. It is in the Rules of the House, linked below.');
    });
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      const t = e.target && e.target.closest && e.target.closest('[data-rule-open], [data-rule-full], [data-rule-all]');
      if (!t) return;
      e.preventDefault();
      if (t.hasAttribute('data-rule-all')) open({ all: true });
      else if (t.dataset.ruleFull) open({ rule: t.dataset.ruleFull, full: true });
      else open({ rule: t.dataset.ruleOpen, clause: t.dataset.clause || '', para: t.dataset.para || '' });
    });
  }

  const api = { citations, linkify, button, firstCitation, parts, citedLabels, labelOf, open, close };
  root.RuleModal = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
