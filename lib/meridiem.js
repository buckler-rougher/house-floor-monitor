/**
 * AM and PM in small caps (the owner's style guide).
 *
 * Every time the board shows is written "1:30 PM" in plain text (so titles, aria labels, tooltips, link previews, email subjects and copied text all keep "PM").
 * This one script wraps the meridiem (and a time zone after it) of each time it finds in a page's text in <span class="mer">PM</span>, and styles.css sets `.mer` as small caps over lowercase letters
 * (text-transform: lowercase, then font-variant-caps: all-small-caps): a font with real small caps (OpenType smcp) draws them, and a font without them has the browser
 * synthesize smaller capitals. The text stays "PM" in the DOM, so nothing that reads, compares or copies a time sees a difference.
 *
 * It runs on the page once and on everything added or changed afterwards, so each of the many places that write a time needs no change of its own. Text inside a script,
 * style, form field, <title>, or a span already wrapped is left alone; attributes are never touched.
 */
(function (root) {
  'use strict';
  const doc = root.document;
  if (!doc) return;
  // "1:30 PM", "01:30:45 PM EDT", "9 AM": a time, then the meridiem, as a whole word (so "AMERICA" or "PMS" never match).
  // A time zone right after it ("EST", "EDT", "UTC", "ET") is set the same way, or the small-cap meridiem would sit oddly beside full capitals.
  const RE = /(\d(?::\d{2}){0,2}\s?)(AM|PM)(?:( )([CEMP][SD]T|UTC|GMT|ET)\b)?(?![A-Za-z])/g;
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'TITLE', 'NOSCRIPT', 'OPTION', 'SELECT', 'CODE', 'PRE']);

  function wrap(text) {
    if (!text.parentNode) return;
    const v = text.nodeValue;
    if (!v || !RE.test(v)) { RE.lastIndex = 0; return; }
    RE.lastIndex = 0;
    const p = text.parentNode;
    if (p.nodeType === 1 && (SKIP.has(p.tagName) || p.closest('.mer, [contenteditable="true"]'))) return;
    // A line set in all capitals (text-transform: uppercase) keeps its AM/PM and zone in capitals too, at the line's own size: small caps there would sit oddly beside the full capitals.
    if (p.nodeType === 1 && root.getComputedStyle && root.getComputedStyle(p).textTransform === 'uppercase') return;
    const frag = doc.createDocumentFragment();
    let last = 0, m;
    while ((m = RE.exec(v))) {
      const end = m.index + m[1].length;
      frag.appendChild(doc.createTextNode(v.slice(last, end)));
      const s = doc.createElement('span');
      s.className = 'mer';
      s.textContent = m[2];
      frag.appendChild(s);
      last = end + m[2].length;
      if (m[4]) {
        frag.appendChild(doc.createTextNode(m[3]));
        const z = doc.createElement('span');
        z.className = 'mer';
        z.textContent = m[4];
        frag.appendChild(z);
        last += m[3].length + m[4].length;
      }
    }
    RE.lastIndex = 0;
    frag.appendChild(doc.createTextNode(v.slice(last)));
    p.replaceChild(frag, text);
  }

  function scan(node) {
    if (!node) return;
    if (node.nodeType === 3) { wrap(node); return; }
    if (node.nodeType !== 1 || SKIP.has(node.tagName) || node.classList.contains('mer')) return;
    const w = doc.createTreeWalker(node, 4 /* SHOW_TEXT */, {
      acceptNode: (t) => (t.parentNode && SKIP.has(t.parentNode.tagName) ? 2 : 1),
    });
    const hits = [];
    for (let t = w.nextNode(); t; t = w.nextNode()) if (/(?:AM|PM)\b/.test(t.nodeValue)) hits.push(t);
    hits.forEach(wrap);
  }

  let queued = new Set(), raf = 0;
  function flush() {
    raf = 0;
    const q = queued; queued = new Set();
    q.forEach((n) => { if (n.isConnected !== false) scan(n); });
  }
  function start() {
    scan(doc.body);
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'characterData') queued.add(r.target);
        else r.addedNodes.forEach((n) => queued.add(n));
      }
      if (!raf && queued.size) raf = root.requestAnimationFrame ? root.requestAnimationFrame(flush) : setTimeout(flush, 16);
    }).observe(doc.body, { childList: true, subtree: true, characterData: true });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
  root.Meridiem = { scan };
})(typeof globalThis !== 'undefined' ? globalThis : this);
