// The bill index (/bills): as the reader types or changes a filter, the results are fetched and swapped in place, with a short fade, and the address follows. Without this script the
// form still works: it is a plain GET form the server answers in full.
(() => {
  const form = document.querySelector('.bx-form');
  if (!form) return;
  const box0 = form.querySelector('.bx-search');
  if (box0 && window.SearchField) window.SearchField.mount(box0, { fields: ['Number', 'Title', 'Sponsor', 'Subject'], examples: ['bills about veterans', 'resolutions from Pingree', 'laws about taxes', 'Senate bills from Republicans', 'HR 1', 'passed bills about health'] });
  const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let timer = 0, seq = 0;
  async function update() {
    const box = document.querySelector('.bx-results');
    const qs = new URLSearchParams();
    if (box0 && box0.value.trim()) qs.set('q', box0.value.trim());
    for (const g of form.querySelectorAll('.bx-pills')) { const on = g.querySelector('.bills-sort-btn.active'); if (on && on.value && !(on.name === 'sort' && on.value === 'recent')) qs.set(on.name, on.value); }
    const url = '/bills' + (qs.toString() ? '?' + qs : '');
    const mine = ++seq;
    if (box && !reduce()) box.style.opacity = '0.4';
    try {
      const r = await fetch(url, { headers: { accept: 'text/html' }, redirect: 'manual' });
      if (mine !== seq) return;
      if (r.type === 'opaqueredirect' || r.status === 302) { location.href = url; return; }   // a query that is one bill's number opens that bill
      const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
      const next = doc.querySelector('.bx-results');
      if (box && next) { box.innerHTML = next.innerHTML; box.dataset.total = next.dataset.total; }
      history.replaceState(null, '', url);
    } catch { /* the form can still be submitted */ }
    if (box) box.style.opacity = '';
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault(); clearTimeout(timer);
    const b = e.submitter && e.submitter.closest && e.submitter.closest('.bills-sort-btn');
    if (b) {   // a pill: the site's segmented control, where pressing the one already on goes back to the first
      const g = b.closest('.bx-pills'), cur = g.querySelector('.bills-sort-btn.active');
      const first = g.querySelector('.bills-sort-btn');
      const next = b === cur && b !== first && b.name !== 'sort' ? first : b;
      g.querySelectorAll('.bills-sort-btn').forEach((x) => x.classList.toggle('active', x === next));
    }
    update();
  });
  form.addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(update, 250); });
  document.addEventListener('click', (e) => {   // the pager, too
    const a = e.target.closest && e.target.closest('.bx-page, .bx-strict');
    if (!a) return;
    e.preventDefault();
    const box = document.querySelector('.bx-results');
    fetch(a.getAttribute('href')).then((r) => r.text()).then((t) => {
      const next = new DOMParser().parseFromString(t, 'text/html').querySelector('.bx-results');
      if (box && next) { box.innerHTML = next.innerHTML; history.replaceState(null, '', a.getAttribute('href')); box.scrollIntoView({ behavior: reduce() ? 'auto' : 'smooth', block: 'start' }); }
    }).catch(() => { location.href = a.getAttribute('href'); });
  });
})();
