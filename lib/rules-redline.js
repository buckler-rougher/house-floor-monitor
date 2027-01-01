// The redline page (house-rules-redline.html): the switch between the 119th rules (deleted words stay, inserted words go), the redline (both, marked), and the 120th draft (the reverse).
// The page keeps its place: the clause in view when the switch is pressed stays in view, and the text fades between versions rather than jumping.
(function () {
  const page = document.querySelector('.rl-page');
  const btns = [...document.querySelectorAll('.rl-switch:not(.rl-scope) .bills-sort-btn')];
  if (!page || !btns.length) return;
  const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const views = ['old', 'redline', 'new'];
  function set(view, animate) {
    if (views.indexOf(view) < 0 || page.dataset.view === view) return;
    const apply = () => {
      page.dataset.view = view;
      btns.forEach((b) => { const on = b.dataset.view === view; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    };
    if (!animate || reduce()) { apply(); return; }
    // keep the clause at the top of the screen where it is while the text around it changes length
    const els = [...document.querySelectorAll('.rules-page-clause')].filter((e) => e.getBoundingClientRect().bottom > 120);
    const anchor = els[0]; const before = anchor ? anchor.getBoundingClientRect().top : 0;
    page.classList.add('rl-swap');
    setTimeout(() => {
      apply();
      if (anchor) window.scrollBy(0, anchor.getBoundingClientRect().top - before);
      requestAnimationFrame(() => page.classList.remove('rl-swap'));
    }, 140);
  }
  btns.forEach((b) => b.addEventListener('click', () => set(b.dataset.view, true)));
  // "Changed only" hides the untouched clauses and the rules with no change in them; the Contents list and the page keep their place by the same anchor trick
  const scopeBtns = [...document.querySelectorAll('.rl-scope .bills-sort-btn')];
  function setScope(scope) {
    if (page.dataset.scope === scope) return;
    const apply = () => { page.dataset.scope = scope; scopeBtns.forEach((b) => { const on = b.dataset.scope === scope; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }); };
    if (reduce()) { apply(); return; }
    const els = [...document.querySelectorAll('.rules-page-clause:not(.rl-same)')].filter((e) => e.getBoundingClientRect().bottom > 120);
    const anchor = els[0]; const before = anchor ? anchor.getBoundingClientRect().top : 0;
    page.classList.add('rl-swap');
    setTimeout(() => { apply(); if (anchor) window.scrollBy(0, anchor.getBoundingClientRect().top - before); requestAnimationFrame(() => page.classList.remove('rl-swap')); }, 140);
  }
  scopeBtns.forEach((b) => b.addEventListener('click', () => setScope(b.dataset.scope)));
  const fromHash = /[#&]view=(old|redline|new)\b/.exec(location.hash);
  if (fromHash) set(fromHash[1], false);
})();
