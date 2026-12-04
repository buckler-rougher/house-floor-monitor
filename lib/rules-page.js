// The Rules page (house-rules.html): hands its rules to the site's Contents list (lib/toc.js), sets the footer's year, and glides to a clause when a link in the text points at one.
(function () {
  const year = document.getElementById('footer-year');
  if (year) year.textContent = new Date().getFullYear();
  // The Constitution page is one file for both sites: on the Senate's host its back link, footer, and title say Senate (the Senate's own pages are written that way already)
  if (/^senate-floor(?:-staging)?\./.test(location.hostname)) {
    document.querySelectorAll('.rules-page-header a, .site-footer-brand').forEach((e) => { e.textContent = e.textContent.replace('House Floor', 'Senate Floor'); });
    document.title = document.title.replace('House Floor', 'Senate Floor');
  }
  const items = [...document.querySelectorAll('.rules-page-rule')].map((s) => ({ id: s.id, label: s.dataset.toc }));
  if (items.length && window.Toc) window.Toc.mount({ items, width: 300 });   // wider than the board's 176px: the rules' titles are long, and the room is there on a wide screen (it still shrinks to what fits)

  // Each entry reads "IX · Questions of Privilege". Split it so the numerals sit in a column of one width and the titles start on one line, however long the numeral.
  // The list sets its first entry's text itself on its first pass, so this runs again after it (it skips an entry already split).
  const splitLabels = () => document.querySelectorAll('.toc a[data-i], .toc-card a[data-i]').forEach((a) => {
    const label = a.dataset.label || '';
    const at = label.indexOf(' · ');
    const span = a.firstElementChild;
    if (at < 0 || !span || span.querySelector('.rules-page-tocnum')) return;
    span.textContent = '';
    const num = document.createElement('span');
    num.className = 'rules-page-tocnum';
    num.textContent = label.slice(0, at);
    span.append(num, label.slice(at + 3));
  });
  splitLabels();
  setTimeout(splitLabels, 300);
  setTimeout(splitLabels, 1700);

  // THE BACK-LINK BAR and the title block are both fixed at the top (the block only on a screen wide enough; on a phone it scrolls with the page). Their heights are measured here so the page starts
  // below them (--rules-bar-h, --rules-intro-h) and a clause scrolled to lands below both (--rules-sticky-h, their sum).
  const bar = document.querySelector('.rules-page-header');
  const intro = document.querySelector('.rules-page-intro');
  // exact heights, not whole pixels: at some screen scales the bar is a fraction over, and rounding it down left a hairline gap
  const stickyHeight = () => (bar ? bar.getBoundingClientRect().height : 0) + (intro && getComputedStyle(intro).position === 'fixed' ? intro.getBoundingClientRect().height - 1 : 0);
  const setSticky = () => {
    const root = document.documentElement.style;
    const barH = bar ? bar.getBoundingClientRect().height : 0;
    root.setProperty('--rules-bar-h', barH + 'px');
    root.setProperty('--rules-intro-h', (stickyHeight() - barH) + 'px');
    root.setProperty('--rules-sticky-h', stickyHeight() + 'px');
    // each section's pinned heading is as tall as its own title wraps: its subsections (a clause's heading) pin right under it
    for (const sec of document.querySelectorAll('.rules-page-rule')) { const h = sec.querySelector(':scope > h2'); if (h) sec.style.setProperty('--rules-h2-h', h.getBoundingClientRect().height + 'px'); }
  };
  setSticky();
  window.addEventListener('resize', setSticky);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(setSticky);

  // arriving on a clause by address: land it under the bar and the title block
  { const target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1))); if (target) target.scrollIntoView(); }

  const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);   // slow out of the start, slow into the landing
  let raf = 0;

  // the clause a link landed on is tinted (and the tint fades in); the one before it is released
  function markEl(el) {
    document.querySelectorAll('.rules-page-clause.is-target').forEach((e) => e.classList.remove('is-target'));
    if (el && el.classList.contains('rules-page-clause')) { void el.offsetWidth; el.classList.add('is-target'); }
  }
  function mark(id) { markEl(id && document.getElementById(id)); }

  function glide(el, done) {
    cancelAnimationFrame(raf);
    const from = window.scrollY;
    const to = Math.max(0, Math.min(el.getBoundingClientRect().top + from - stickyHeight() - 32, document.documentElement.scrollHeight - window.innerHeight));
    const dist = Math.abs(to - from);
    if (reduce() || dist < 2) { window.scrollTo(0, to); done(); return; }
    const ms = Math.min(1100, 380 + dist * 0.12);   // longer for a longer trip, never more than about a second
    const t0 = performance.now();
    const stop = () => { cancelAnimationFrame(raf); };
    for (const ev of ['wheel', 'touchstart', 'keydown']) window.addEventListener(ev, stop, { once: true, passive: true });   // the reader takes over
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      window.scrollTo(0, from + (to - from) * ease(t));
      if (t < 1) raf = requestAnimationFrame(step); else done();
    };
    raf = requestAnimationFrame(step);
  }

  // the page's search (lib/page-search.js) glides to a passage the same way
  window.RulesPageGo = (el) => glide(el, () => { if (el.id) history.pushState(null, '', '#' + el.id); markEl(el); });

  // a link in the text (or in a note under a heading) to another clause, rule, article, or amendment
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('.rules-page-text a[href^="#"], .rules-page-note a[href^="#"], .rules-page-notes a[href^="#"]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const id = decodeURIComponent(a.getAttribute('href').slice(1));
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    glide(el, () => { history.pushState(null, '', '#' + id); mark(id); });
  });

  // arriving on a clause by address, or coming back to one with the browser's buttons
  mark(decodeURIComponent(location.hash.slice(1)));
  window.addEventListener('hashchange', () => { mark(decodeURIComponent(location.hash.slice(1))); });
  window.addEventListener('popstate', () => { mark(decodeURIComponent(location.hash.slice(1))); });
})();
