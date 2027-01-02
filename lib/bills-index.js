// The bill index (/bills): as the reader types or changes a filter, the results are fetched and swapped in place, with a short fade, and the address follows. Without this script the
// form still works: it is a plain GET form the server answers in full.
(() => {
  const form = document.querySelector('.bx-form');
  if (!form) return;
  const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let timer = 0, seq = 0;
  async function update() {
    const box = document.querySelector('.bx-results');
    const qs = new URLSearchParams(new FormData(form));
    for (const [k, v] of [...qs]) if (!v || (k === 'sort' && v === 'recent')) qs.delete(k);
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
  form.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(timer); update(); });
  form.addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(update, e.target.matches('input[type="search"]') ? 250 : 0); });
  document.addEventListener('click', (e) => {   // the pager, too
    const a = e.target.closest && e.target.closest('.bx-page');
    if (!a) return;
    e.preventDefault();
    const box = document.querySelector('.bx-results');
    fetch(a.getAttribute('href')).then((r) => r.text()).then((t) => {
      const next = new DOMParser().parseFromString(t, 'text/html').querySelector('.bx-results');
      if (box && next) { box.innerHTML = next.innerHTML; history.replaceState(null, '', a.getAttribute('href')); box.scrollIntoView({ behavior: reduce() ? 'auto' : 'smooth', block: 'start' }); }
    }).catch(() => { location.href = a.getAttribute('href'); });
  });
})();
