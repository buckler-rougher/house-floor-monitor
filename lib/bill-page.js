// A bill page's sections ease open and shut. Without this script they are plain <details> (instant, and still fully usable); with it the body's height is animated both ways.
// Not run for a reader who asked for less motion.
(() => {
  const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MS = 260, EASE = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
  function run(details, opening) {
    const body = details.querySelector('.bp-section-body');
    if (!body || reduce() || !body.animate) { details.open = opening; return; }
    if (details._anim) details._anim.cancel();
    if (opening) details.open = true;
    const h = body.scrollHeight;
    const from = opening ? 0 : body.getBoundingClientRect().height, to = opening ? h : 0;
    body.style.overflow = 'hidden';
    const a = body.animate([{ height: from + 'px', opacity: opening ? 0 : 1 }, { height: to + 'px', opacity: opening ? 1 : 0 }], { duration: MS, easing: EASE });
    details._anim = a;
    const done = () => { details._anim = null; body.style.overflow = ''; if (!opening) details.open = false; };
    a.onfinish = done; a.oncancel = () => { details._anim = null; body.style.overflow = ''; };
  }
  document.addEventListener('click', (e) => {
    const sum = e.target.closest && e.target.closest('.bp-section > summary');
    if (!sum || e.target.closest('a')) return;
    e.preventDefault();
    const d = sum.parentNode;
    run(d, !(d.open && !d._closing));
  });
  // a link to a section's own address (#actions) opens it
  const openHash = () => { const d = location.hash && document.querySelector(`.bp-section${location.hash.replace(/[^#\w-]/g, '')}`); if (d) d.open = true; };
  window.addEventListener('hashchange', openHash); openHash();

  // the side Contents list every long page on the site carries (lib/toc.js): the sections of a bill page, or the divisions, titles and sections of a bill's text, marked data-toc where they stand
  const mountToc = () => {
    const els = [...document.querySelectorAll('.bp-page [data-toc]')].filter((e) => e.id);
    const items = els.map((e) => ({ id: e.id, label: e.dataset.toc }));
    // choosing a section in the Contents list opens it as well as scrolling to it (before lib/toc.js scrolls, so the page moves to a section already on its way open)
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[data-i]');
      const d = a && els[Number(a.dataset.i)];
      if (d && d.classList.contains('bp-section') && !d.open) run(d, true);
    }, true);
    if ((items.length > 1 || document.querySelector('.bt-page')) && items.length && window.Toc) window.Toc.mount({ items, width: 300 });
  };
  // A member's photo that finished (or failed) before lib/actions.js was listening never got its fade-in (the photo sits at opacity 0 until it is told it loaded): do it for those now
  const settlePhotos = () => document.querySelectorAll('img[data-img="fade"]').forEach((i) => {
    if (!i.complete) return;
    if (i.naturalWidth) i.style.opacity = '1';
    else { const m = /^https:\/\/clerk\.house\.gov\/images\/members\/([A-Z]\d{6})\.jpg$/.exec(i.src); if (m && !i.dataset.photoFallback) { i.dataset.photoFallback = '1'; i.src = 'https://bioguide.congress.gov/photo/' + m[1] + '.jpg'; } else i.style.display = 'none'; }
  });
  // the summary scrolls in its box, with the modal's fade along the bottom edge while there is more to read (lib/scroll-fade.js)
  const fadeSummary = () => { if (window.ScrollFade) document.querySelectorAll('.bill-modal-summary-scroll').forEach((n) => window.ScrollFade.watch(n)); };
  // the Actions list: the site's filter row (lib/segmented.js: choosing the one already on goes back to All), the rows fading as they change, and a long list clamped to its first few with the + / - (lib/clamp-list.js)
  const wireActions = () => {
    const list = document.querySelector('#actions [data-clamp]'), bar = document.querySelector('[data-action-filter]');
    if (!list) return;
    const clamp = window.ClampList ? window.ClampList.mount(list, { keep: 8, peek: 56, count: true }) : null;
    const sec = document.getElementById('actions');
    if (clamp && sec) sec.addEventListener('toggle', () => { if (sec.open) clamp.refresh(); });
    if (!bar) return;
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let now = 'all';
    bar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-filter]'); if (!btn) return;
      const next = window.Segmented ? window.Segmented.next('filter', now, btn.dataset.filter) : btn.dataset.filter;
      if (next === now) return;
      now = next;
      bar.querySelectorAll('[data-filter]').forEach((x) => x.classList.toggle('active', x.dataset.filter === now));
      const apply = () => { list.querySelectorAll('.bp-action').forEach((li) => { li.hidden = now !== 'all' && !li.dataset.kinds.split(' ').includes(now); }); if (clamp) { clamp.close(); clamp.refresh(); } };
      if (reduced || !list.animate) { apply(); return; }
      list.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: 'ease-out', fill: 'forwards' }).finished.then(() => { apply(); list.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-in', fill: 'forwards' }).finished.then(() => list.getAnimations().forEach((a) => a.cancel())); });
    });
  };
  const start = () => { wireActions(); mountToc(); settlePhotos(); fadeSummary(); if (window.BillSections) window.BillSections.wireCopyLink(document); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
