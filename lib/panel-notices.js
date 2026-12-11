// PANEL NOTICES: a line of text under a panel's heading, set by hand on the admin page (/admin), for when a panel needs a word about itself ("the Clerk's feed is late", "votes pushed to 6:30").
// Both sites load this. The Worker's /api/panel-notices answers { notices: { 'house:bills': { text }, ... } }, keyed by the site and the panel's id; a panel without a notice has nothing added. A notice opens and
// closes with an easing (the height and the fade), and a panel that is not on this page is ignored.
(function (root) {
  'use strict';
  const API = 'https://api.evanhollander.org/house-floor/api/panel-notices';
  const board = () => (/^senate/i.test(location.hostname) || /\/senate/.test(location.pathname) ? 'senate' : 'house');
  // the panel's id, or for the one panel with none (the live vote display) a name of its own
  const panelFor = (id) => (id === 'happening-now' ? document.querySelector('.vote-display') : document.getElementById(id));
  const headerOf = (panel) => panel && Array.from(panel.children).find((c) => c.classList && c.classList.contains('panel-header'));

  const easternDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  // key -> text for this site, from the answer: a notice shows from its `from` day to its `to` day (Eastern, inclusive), either of which may be absent
  function forBoard(notices, b, today = easternDay()) {
    const out = {};
    for (const [k, v] of Object.entries(notices || {})) {
      if (!k.startsWith(b + ':') || !v || !v.text) continue;
      if ((v.from && today < v.from) || (v.to && today > v.to)) continue;
      out[k.slice(b.length + 1)] = String(v.text);
    }
    return out;
  }

  // The text lines up under the heading's own text (not under its symbol) and ends where the header's right padding does, whatever the panel's padding or symbol is.
  function align(box) {
    const head = box.previousElementSibling;
    if (!head) return;
    const label = head.querySelector('.panel-label');
    const h = head.getBoundingClientRect();
    const cs = getComputedStyle(head);
    let left = parseFloat(cs.paddingLeft) || 0;
    if (label) {
      const text = Array.from(label.childNodes).find((n) => n.nodeType === 3 && n.textContent.trim());
      if (text) { const r = document.createRange(); r.selectNodeContents(text); left = r.getBoundingClientRect().left - h.left; }
    }
    box.style.setProperty('--notice-left', Math.max(0, Math.round(left)) + 'px');
    box.style.setProperty('--notice-right', (parseFloat(cs.paddingRight) || 0) + 'px');
  }

  function draw(wanted) {
    const present = new Set();
    for (const [id, text] of Object.entries(wanted)) {
      const head = headerOf(panelFor(id));
      if (!head) continue;
      present.add(id);
      let box = head.nextElementSibling && head.nextElementSibling.classList.contains('panel-notice') ? head.nextElementSibling : null;
      if (!box) {
        box = document.createElement('div');
        box.className = 'panel-notice'; box.dataset.noticeFor = id; box.setAttribute('role', 'note');
        box.innerHTML = '<div class="panel-notice-in"><p></p></div>';
        head.after(box);
        requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('open')));   // two frames, so the closed state is painted first and the opening eases
      }
      const p = box.querySelector('p');
      if (p.textContent !== text) p.textContent = text;
      align(box);
      box.classList.add('open');
    }
    document.querySelectorAll('.panel-notice').forEach((box) => {
      if (present.has(box.dataset.noticeFor)) return;
      box.classList.remove('open');
      setTimeout(() => { if (!box.classList.contains('open')) box.remove(); }, 400);
    });
  }

  // notices a page adds to the real ones before drawing (the staging sample file sets this; nothing sets it on the live site)
  const state = { sample: {} };
  let last = '';
  // ?notice=bills~Votes pushed to 6:30  previews a notice on one panel without saving anything (for looking at the style on staging)
  function preview() {
    const v = new URLSearchParams(location.search).get('notice');
    const i = v ? v.indexOf('~') : -1;
    return i > 0 ? { [v.slice(0, i)]: v.slice(i + 1).slice(0, 240) } : null;
  }
  async function load() {
    const pv = preview();
    if (pv) { draw({ ...(state.sample || {}), ...pv }); return; }
    try {
      const r = await fetch(API, { cache: 'no-store' });
      const j = r.ok ? await r.json() : null;
      if (!j || typeof j.notices !== 'object') return;
      const wanted = { ...(state.sample || {}), ...forBoard(j.notices, board()) };
      const sig = JSON.stringify(wanted);
      if (sig === last) return;
      last = sig;
      draw(wanted);
    } catch { /* the page as it is */ }
  }

  function init() {
    if (/^\/admin/.test(location.pathname)) return;
    window.addEventListener('resize', () => document.querySelectorAll('.panel-notice').forEach(align));
    setTimeout(load, 1500);   // after the panels are drawn
    setInterval(load, 120000);
  }
  root.PanelNotices = { forBoard, state };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PanelNotices;
  if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
