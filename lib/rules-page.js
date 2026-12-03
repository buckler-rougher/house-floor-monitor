// The Rules page (house-rules.html): hands its rules to the site's Contents list (lib/toc.js), sets the footer's year, and glides to a clause when a link in the text points at one.
(function () {
  const year = document.getElementById('footer-year');
  if (year) year.textContent = new Date().getFullYear();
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

  // the title block sticks to the top of the column: how tall it is now (0 where it does not stick, on a phone), so a clause scrolled to lands below it
  const intro = document.querySelector('.rules-page-intro');
  const stickyHeight = () => (intro && getComputedStyle(intro).position === 'sticky' ? intro.offsetHeight : 0);
  const setSticky = () => document.documentElement.style.setProperty('--rules-sticky-h', stickyHeight() + 'px');
  setSticky();
  window.addEventListener('resize', setSticky);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(setSticky);

  // THE BACK-LINK BAR hides when the reader scrolls down and returns on any scroll up. A scroll the page makes itself (a glide to a clause, arriving on an address) does not bring it back.
  const bar = document.querySelector('.rules-page-header');
  const html = document.documentElement;
  let lastY = window.scrollY, quietUntil = 0;
  const barHeight = () => (bar ? bar.offsetHeight : 0);
  const setBarH = () => html.style.setProperty('--rules-bar-h', barHeight() + 'px');
  setBarH();
  window.addEventListener('resize', setBarH);
  const quiet = (ms) => { quietUntil = performance.now() + ms; };
  const setAway = (away) => html.classList.toggle('bar-away', away);
  if (window.scrollY > barHeight()) setAway(true);
  window.addEventListener('scroll', () => {
    const y = window.scrollY, dy = y - lastY;
    if (y <= barHeight()) setAway(false);
    else if (performance.now() < quietUntil) setAway(true);
    else if (dy <= -3) setAway(false);
    else if (dy >= 3) setAway(true);
    if (Math.abs(dy) >= 3 || y <= barHeight()) lastY = y;
  }, { passive: true });

  // arriving on a clause by address: land it under the title block, with the bar left away
  { const target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1))); if (target) { quiet(600); target.scrollIntoView(); } }

  const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);   // slow out of the start, slow into the landing
  let raf = 0;

  // the clause a link landed on is tinted (and the tint fades in); the one before it is released
  function mark(id) {
    document.querySelectorAll('.rules-page-clause.is-target').forEach((e) => e.classList.remove('is-target'));
    const el = id && document.getElementById(id);
    if (el && el.classList.contains('rules-page-clause')) { void el.offsetWidth; el.classList.add('is-target'); }
  }

  function glide(el, done) {
    cancelAnimationFrame(raf);
    quiet((reduce() ? 100 : 1300));
    const from = window.scrollY;
    const to = Math.max(0, Math.min(el.getBoundingClientRect().top + from - stickyHeight() - 24, document.documentElement.scrollHeight - window.innerHeight));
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

  // a link in the text to another clause or rule
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('.rules-page-text a[href^="#"]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const id = decodeURIComponent(a.getAttribute('href').slice(1));
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    glide(el, () => { history.pushState(null, '', '#' + id); mark(id); });
  });

  // arriving on a clause by address, or coming back to one with the browser's buttons
  mark(decodeURIComponent(location.hash.slice(1)));
  window.addEventListener('hashchange', () => { quiet(600); mark(decodeURIComponent(location.hash.slice(1))); });
  window.addEventListener('popstate', () => { quiet(600); mark(decodeURIComponent(location.hash.slice(1))); });
})();
