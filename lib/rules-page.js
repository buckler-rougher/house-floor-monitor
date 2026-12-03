// The Rules page (house-rules.html): hands its rules to the site's Contents list (lib/toc.js), and sets the footer's year. Each rule's section carries its list entry in data-toc.
(function () {
  const year = document.getElementById('footer-year');
  if (year) year.textContent = new Date().getFullYear();
  const items = [...document.querySelectorAll('.rules-page-rule')].map((s) => ({ id: s.id, label: s.dataset.toc }));
  if (items.length && window.Toc) window.Toc.mount({ items, width: 300 });   // wider than the board's 176px: the rules' titles are long, and the room is there on a wide screen (it still shrinks to what fits)
})();
