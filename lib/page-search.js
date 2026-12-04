// Search for the reference pages (Rules of the House, Standing Rules of the Senate, the Constitution, Jefferson's Manual): a button at the right of the top bar, and Command-K (Ctrl-K) anywhere on the page,
// open a box that finds words in the page's own text. Each result is a passage (a clause, a section) with the matched words marked; choosing one glides to it (the page's own glide, lib/rules-page.js).
// Every word typed must appear, in any order, and a result shows the section it is in.
(function () {
  const header = document.querySelector('.rules-page-header');
  const page = document.querySelector('.rules-page');
  if (!header || !page) return;
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

  let units = null;
  const build = () => {
    units = [];
    for (const sec of page.querySelectorAll('.rules-page-rule')) {
      const h = sec.querySelector(':scope > h2');
      const where = h ? h.textContent.replace(/\s+/g, ' ').trim() : '';
      if (h) units.push({ el: h, where, text: where, n: norm(where) });
      for (const c of sec.querySelectorAll('.rules-page-clause')) {
        const t = c.textContent.replace(/\s+/g, ' ').trim();
        if (t) units.push({ el: c, where, text: t, n: norm(t) });
      }
    }
  };

  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'page-search-btn';
  btn.setAttribute('aria-label', 'Search this page');
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="1.1em" height="1.1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span>Search</span><kbd><span>' + (mac ? '⌘' : 'Ctrl') + '</span><span>K</span></kbd>';
  header.append(btn);

  const box = document.createElement('div');
  box.className = 'page-search'; box.hidden = true;
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Search this page');
  box.innerHTML = '<input type="search" class="page-search-input" placeholder="Search this page" aria-label="Search this page" autocomplete="off" spellcheck="false"><ol class="page-search-results" role="listbox"></ol>';
  document.body.append(box);
  const input = box.querySelector('input');
  const list = box.querySelector('ol');
  let hits = [], at = -1;

  const snippet = (u, words) => {
    const first = Math.min(...words.map((w) => { const i = u.n.indexOf(w); return i < 0 ? 1e9 : i; }));
    const start = Math.max(0, Math.min(first, u.text.length) - 40);
    const out0 = esc(u.text.slice(start, start + 200));
    let out = out0;
    for (const w of words) out = out.replace(new RegExp('(' + esc(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>');
    return (start > 0 ? '…' : '') + out + (start + 200 < u.text.length ? '…' : '');
  };

  const move = (i) => {
    if (!hits.length) return;
    at = (i + hits.length) % hits.length;
    list.querySelectorAll('li').forEach((li, k) => { li.classList.toggle('is-on', k === at); if (k === at) li.scrollIntoView({ block: 'nearest' }); });
  };
  const draw = () => {
    const words = norm(input.value).split(' ').filter(Boolean);
    list.textContent = '';
    hits = []; at = -1;
    if (!words.length) return;
    if (!units) build();
    hits = units.filter((u) => words.every((w) => u.n.includes(w))).slice(0, 40);
    if (!hits.length) { list.innerHTML = '<li class="page-search-none">Nothing on this page matches.</li>'; return; }
    list.innerHTML = hits.map((u, i) => '<li role="option" data-i="' + i + '"><span class="page-search-where">' + esc(u.where) + '</span><span class="page-search-text">' + snippet(u, words) + '</span></li>').join('');
    move(0);
  };
  const open = () => { box.hidden = false; btn.setAttribute('aria-expanded', 'true'); input.focus(); input.select(); };
  const close = () => { box.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  // the words that were typed are lit in the passage chosen (the browser's own text highlight, so the page's markup is left alone) until the next search, Escape, or a click in the text
  const clearLit = () => { if (window.CSS && CSS.highlights) CSS.highlights.delete('page-search'); };
  const light = (el, words) => {
    clearLit();
    if (!(window.CSS && CSS.highlights && window.Highlight)) return;
    const ranges = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      const text = norm(t.data);
      if (text.length !== t.data.length) continue;   // a character that changes length when folded would put the range out of place
      for (const w of words) for (let at = text.indexOf(w); at >= 0; at = text.indexOf(w, at + w.length)) { const r = new Range(); r.setStart(t, at); r.setEnd(t, at + w.length); ranges.push(r); }
    }
    if (ranges.length) CSS.highlights.set('page-search', new Highlight(...ranges));
  };
  const go = (i) => {
    const u = hits[i]; if (!u) return;
    const words = norm(input.value).split(' ').filter(Boolean);
    close();
    light(u.el, words);
    if (window.RulesPageGo) window.RulesPageGo(u.el); else u.el.scrollIntoView({ block: 'start' });
  };

  btn.addEventListener('click', () => (box.hidden ? open() : close()));
  input.addEventListener('input', () => { clearLit(); draw(); });
  document.addEventListener('click', (e) => { if (!box.contains(e.target) && !btn.contains(e.target) && !e.target.closest('.page-search-results')) clearLit(); });
  list.addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) go(+li.dataset.i); });
  list.addEventListener('mousemove', (e) => { const li = e.target.closest('li[data-i]'); if (li && +li.dataset.i !== at) move(+li.dataset.i); });
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); if (box.hidden) open(); else close(); return; }
    if (box.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); btn.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); move(at + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(at - 1); }
    else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); go(at); }
  });
  document.addEventListener('mousedown', (e) => { if (!box.hidden && !box.contains(e.target) && !btn.contains(e.target)) close(); });
})();
