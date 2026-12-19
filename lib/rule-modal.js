// THE RULE MODAL. A citation of the House's Rules ("clause 2(a)(1) of rule IX") becomes a button that opens the rule itself, verbatim, in the bill window's chrome, with the cited paragraph tinted.
//
//   RuleModal.linkify(escapedText)   -> html: the same text with each citation made a button. The text must already be HTML-escaped; only the citations are touched.
//   RuleModal.citations(text)        -> [{ rule: 'IX', clause: '2', para: '(a)(1)', start, end }] in reading order
//   RuleModal.button(cite, label?)   -> the button's html for one citation
//   RuleModal.open({ rule, clause, para })
//
// The text comes from /rules/IX.json (one static file per rule, generated from lib/house-rule-clauses.js, which was read off the House's own PDF); nothing here is written by hand or by a model. A button anywhere on the page
// that carries data-rule-open="IX" (and optionally data-clause, data-para) opens it, through one click handler on the document.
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
    return String(text || '').split(/(?<=[.:;—”“"]) (?=\([a-z]\)(?:\(\d{1,2}\))?\s|\(\d{1,2}\)\s)/).map((p) => {
      const m = p.match(/^(\((?:[a-z]|\d{1,2})\)(?:\(\d{1,2}\))?)\s+([\s\S]*)$/);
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
    if (!ref || !ref.rule || typeof document === 'undefined') return;
    close();
    const rule = String(ref.rule).toUpperCase();
    const clause = ref.clause ? String(ref.clause) : '1';
    const pill = `Rule ${esc(rule)}${ref.clause ? ` · Clause ${esc(clause)}` : ''}`;
    const overlay = document.createElement('div');
    overlay.className = 'bill-modal-overlay rule-modal-overlay';
    overlay.innerHTML = `<div class="bill-modal rule-modal" role="dialog" aria-modal="true" aria-labelledby="rule-modal-title">
        <button type="button" class="bill-modal-close" aria-label="Close">✕</button>
        <div class="bill-modal-scroll">
            <div class="bill-modal-top"><div class="bill-modal-header"><span class="bill-modal-id">${pill}</span></div><h2 class="bill-modal-title" id="rule-modal-title">&nbsp;</h2></div>
            <div class="rule-modal-body" aria-live="polite"><p class="rule-modal-empty">Loading the rule…</p></div>
            <div class="rule-modal-foot">Source: <a class="bill-modal-source-link" href="${SOURCE_URL}" target="_blank" rel="noopener">Rules of the House, 119th Congress (House Rules Committee)</a></div>
        </div></div>`;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('.bill-modal-close')) close(); });
    document.addEventListener('keydown', onKey);
    current = { overlay, onKey, opener: document.activeElement };
    document.body.appendChild(overlay);
    const closeBtn = overlay.querySelector('.bill-modal-close');
    if (closeBtn) closeBtn.focus();
    load(rule).then((data) => {
      // the pamphlet this rule was read from (its title and address), so a new Congress's rules need no edit here
      const link = overlay.querySelector('.rule-modal-foot a');
      if (link && data.source && /^https:\/\/rules\.house\.gov\//.test(data.source.url || '')) { link.href = data.source.url; if (data.source.congress) { const n = data.source.congress, r = n % 100; link.textContent = 'Rules of the House, ' + n + ((r > 10 && r < 14) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')) + ' Congress (House Rules Committee)'; } }
      if (!current || current.overlay !== overlay) return;
      overlay.querySelector('.bill-modal-title').textContent = data.title || `Rule ${rule}`;
      overlay.querySelector('.rule-modal-body').innerHTML = bodyHtml(data, { rule, clause, para: ref.para || '' }) + (data.clauses && data.clauses[clause] ? `<p class="rule-modal-more"><a class="bill-modal-source-link" href="/house-rules#rule-${esc(rule.toLowerCase())}-clause-${esc(clause)}" target="_blank" rel="noopener">Read all of Rule ${esc(rule)}</a></p>` : '');
      const hit = overlay.querySelector('.is-cited');
      if (hit && hit.scrollIntoView) hit.scrollIntoView({ block: 'center' });
    }).catch(() => {
      if (!current || current.overlay !== overlay) return;
      overlay.querySelector('.bill-modal-title').textContent = `Rule ${rule}`;
      overlay.querySelector('.rule-modal-body').innerHTML = '<p class="rule-modal-empty">The rule could not be loaded. It is in the Rules of the House, linked below.</p>';
    });
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      const b = e.target && e.target.closest && e.target.closest('[data-rule-open]');
      if (!b) return;
      e.preventDefault();
      open({ rule: b.dataset.ruleOpen, clause: b.dataset.clause || '', para: b.dataset.para || '' });
    });
  }

  const api = { citations, linkify, button, firstCitation, parts, citedLabels, labelOf, open, close };
  root.RuleModal = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
