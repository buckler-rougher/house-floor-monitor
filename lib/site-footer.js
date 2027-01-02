// The static pages' footer (dev/site-footer.mjs) is the House's. On the Senate's host this turns it into the Senate's: its name and disclaimer, its own rules in Resources (no Jefferson's Manual, Precedents, or Members), a link back to the House site, and its contact subject.
(function () {
  const year = document.getElementById('footer-year');
  if (year) year.textContent = new Date().getFullYear();
  if (!/^senate-floor(?:-staging)?\./.test(location.hostname)) return;
  const head = document.querySelector('.rules-page-header');
  if (head) {
    const word = head.querySelector('.site-header-wordmark'); if (word) word.textContent = word.textContent.replace('THE HOUSE', 'THE SENATE');
    const home = head.querySelector('.site-header-home'); if (home) home.setAttribute('aria-label', 'Back to Monitoring the Senate Floor');
    const logo = head.querySelector('.site-header-logo img'); if (logo) logo.setAttribute('src', '/senate-logo.svg');
  }
  const foot = document.querySelector('.site-footer-grid');
  if (!foot) return;
  const brand = foot.querySelector('.site-footer-brand');
  if (brand) brand.innerHTML = brand.innerHTML.replace('THE HOUSE', 'THE SENATE');
  const sec = foot.querySelector('.site-footer-secondary');
  if (sec) sec.textContent = 'Not affiliated with the US Senate. For informational purposes only.';
  for (const a of foot.querySelectorAll('a')) {
    const href = a.getAttribute('href');
    if (href === '/house-rules') { a.setAttribute('href', '/senate-rules'); a.textContent = 'Standing Rules of the Senate'; }
    else if (href === '/jefferson' || href === '/precedents' || href === '/glossary' || a.hasAttribute('data-open-members') || a.hasAttribute('data-open-committees')) a.remove();
    else if (/^https:\/\/senate-floor\./.test(href)) { a.setAttribute('href', 'https://house-floor.evanhollander.org'); a.textContent = 'House site'; }
    else if (/contact\//.test(href)) a.setAttribute('href', href.replace('the%20House%20Floor', 'the%20Senate%20Floor'));
  }
})();
