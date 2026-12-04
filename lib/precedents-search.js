// The Precedents page's search (precedents.html): type what is happening on the floor, in the Clerk's words or your own, and get the House precedents that say what the Chair held about it.
// The text is precedents-data/ (dev/precedents-index.py, -index-old.py, -index-2017.py): deschler.json (Deschler's and Deschler-Brown's 12,800 precedents), hinds.json, cannon.json, and p2017.json (the 2017
// series), each precedent as the one sentence stating what was held, its volume, chapter, and number, and the opening of its account; each result links to the full section at govinfo. Ranking is BM25 over
// the words (the held sentence counts three times), run here in the browser: no request is made per search, and no model reads anything. All four load on first use, once.
//
//   PrecedentsSearch.tokens(text)          the words a text is searched by (lowercased, stop words dropped, plurals and -ed/-ing folded)
//   PrecedentsSearch.build(rows)           -> { search(query, k) } over rows [vol, ch, num, granule, holding, account]   (pure; test/precedents-search.test.js)
(function (root) {
  const STOP = new Set('a an and are as at be by for from has have in is it of on or that the this to was were which with not no any shall may under upon his her their its into than then there these those who whom'.split(' '));
  const stem = (w) => { for (const suf of ['ing', 'ed', 'es', 's']) if (w.endsWith(suf) && w.length > suf.length + 3) return w.slice(0, -suf.length); return w; };
  const tokens = (s) => (String(s).toLowerCase().match(/[a-z]{2,}/g) || []).filter((w) => !STOP.has(w)).map(stem);

  function build(rows) {
    const docs = rows.map((r) => { const h = tokens(r[4]); return h.concat(h, h, tokens(r[5])); });   // the holding three times
    const df = new Map();
    const tfs = docs.map((d) => { const tf = new Map(); for (const w of d) tf.set(w, (tf.get(w) || 0) + 1); for (const w of tf.keys()) df.set(w, (df.get(w) || 0) + 1); return tf; });
    const N = docs.length; const avg = docs.reduce((n, d) => n + d.length, 0) / (N || 1);
    return {
      search(query, k = 20, only) {      // only: a set key (d, h, c, p) to search that set alone
        const q = [...new Set(tokens(query))];
        if (!q.length) return [];
        const idf = q.map((w) => (df.has(w) ? Math.log(1 + (N - df.get(w) + 0.5) / (df.get(w) + 0.5)) : 0));
        const scored = [];
        for (let i = 0; i < N; i++) {
          if (only && rows[i].s !== only) continue;
          let s = 0; const L = docs[i].length; const tf = tfs[i];
          for (let j = 0; j < q.length; j++) { const f = tf.get(q[j]); if (f) s += (idf[j] * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * L) / avg)); }
          if (s > 0) scored.push([s, i]);
        }
        scored.sort((a, b) => b[0] - a[0]);
        return scored.slice(0, k).map(([score, i]) => ({ score, row: rows[i] }));
      },
    };
  }

  // Deschler's volumes 1 to 9 are his; the later ones were finished by Brown. A granule's package: V10-11 and V12-13 are one package each.
  // govinfo's pages are one plain-text block with no anchors, so the link carries a text fragment (#:~:text=) that scrolls to and marks the section's heading line: "Sec. 8.4" and the holding's first words
  // Four sets, one row shape [vol, ch, num, granule, holding, account] (the 2017 series adds the PDF page): d = Deschler and Deschler-Brown, h = Hinds', c = Cannon's, p = the 2017 series. A row's set is r.s.
  // Hinds' and Cannon's sections are numbered paragraphs ("1964. In the electoral count ..."), so their fragment is the number and the holding's first words; the 2017 series is PDF only, so its link opens the page.
  const frag = (r) => '#:~:text=' + encodeURIComponent(((r.s === 'h' || r.s === 'c' ? r[2] + '.' : 'Sec. ' + r[2]) + ' ' + r[4].split(/\s+/).slice(0, 3).join(' ')).trim()).replace(/-/g, '%2D');
  const pkgOf = (gid) => (/^GPO-HPREC-DESCHLERS-V(?:10-11|12-13)/.exec(gid) || /^GPO-HPREC-(?:DESCHLERS|HINDS|CANNONS|PRECEDENTS)-V\d+/.exec(gid) || [''])[0];
  const href = (r) => (r.s === 'p' ? `https://www.govinfo.gov/content/pkg/${pkgOf(r[3])}/pdf/${esc(r[3])}.pdf#page=${Number(r[6]) || 1}` : `https://www.govinfo.gov/content/pkg/${pkgOf(r[3])}/html/${esc(r[3])}.htm${esc(frag(r))}`);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const WHO = { h: "Hinds'", c: "Cannon's", p: '2017 series' };
  const citation = (r) => `${WHO[r.s] || (Number(r[0]) >= 10 ? 'Deschler-Brown' : 'Deschler')} \u00b7 Vol. ${r[0]} \u00b7 Ch. ${r[1]} \u00b7 \u00a7 ${r[2]}`;
  const lead = (r) => (r.s === 'p' && !String(r[2]).includes('.') ? 'Overview' : 'Ruling');   // a 2017-series section without a decimal is the Parliamentarian's explanation, not a numbered precedent

  // Deschler files one ruling under several chapters (the previous question in the Committee of the Whole is under Ch. 19 and Ch. 23): hits that state the same holding are one result, the best-ranked
  // section first, the others as "also in" citations. Pure: test/precedents-search.test.js
  const same = (r) => r[4].toLowerCase().replace(/\s+/g, ' ').trim();
  function group(hits, k = 20) {
    const by = new Map(); const out = [];
    for (const h of hits) {
      const key = same(h.row); const g = by.get(key);
      if (g) g.also.push(h.row); else { const n = { score: h.score, row: h.row, also: [] }; by.set(key, n); out.push(n); }
    }
    return out.slice(0, k);
  }

  // The set filter is the site's shared filter control (.bills-sort-switcher.tone-switcher, as the whip notices use): ALL and one chip per set, each in its own colour (data-tone), narrowing to the one clicked; clicking it again or ALL goes back.
  const CHIPS = [['h', "Hinds'", 'hinds', "Hinds' Precedents (1907)"], ['c', "Cannon's", 'cannon', "Cannon's Precedents (1936)"], ['d', 'Deschler', 'deschler', "Deschler's and Deschler-Brown Precedents (1977 to 2013)"], ['p', '2017', 'series', 'Precedents of the U.S. House of Representatives (2017 series)']];

  function mount(cfg) {
    const input = document.querySelector(cfg.input); const out = document.querySelector(cfg.results);
    if (!input || !out) return;
    let engine = null; let loading = null; const chapters = {}; let timer = 0; let only = null;
    const bar = cfg.filter && document.querySelector(cfg.filter);
    const sets = cfg.sets || [{ key: 'd', url: cfg.data }];
    // every set loads at once on first use and is searched as one: a row carries its set (r.s)
    const load = () => loading || (loading = Promise.all(sets.map((s) => fetch(s.url).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((d) => { chapters[s.key] = d.chapters; d.rows.forEach((r) => { r.s = s.key; }); return d.rows; })))
      .then((all) => { engine = build([].concat(...all)); }));
    const chap = (r) => (chapters[r.s || 'd'] || {})[r[1]] || '';
    const hi = (text, words) => { const e = esc(text); return words.length ? e.replace(new RegExp(`\\b(${words.join('|')})`, 'gi'), '<mark>$1</mark>') : e; };
    async function run() {
      const text = input.value.trim();
      if (!text) { out.innerHTML = ''; return; }
      if (!engine) { out.innerHTML = '<p>Loading the precedents (a few seconds, once)&hellip;</p>'; try { await load(); } catch { out.innerHTML = '<p>The precedents could not be loaded. Try again in a moment.</p>'; loading = null; return; } if (input.value.trim() !== text) return; }
      const hits = group(engine.search(text, 80, only), 20);
      if (!hits.length) { out.innerHTML = root.EmptyState ? root.EmptyState.html({ shape: 'rows', title: 'No precedent matches', term: text, text: 'Try the words the Chair would use.' }) : '<p>No precedent uses those words. Try the words the Chair would use.</p>'; return; }
      const words = [...new Set((text.toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !STOP.has(w)))];
      out.innerHTML = `<ul class="prec-hits">${hits.map(({ row: r, also }) => `<li><a class="prec-cite ext" href="${href(r)}" target="_blank" rel="noopener">${esc(citation(r))}</a><span class="prec-chapter">${esc(chap(r))}</span><p class="prec-holding"><span class="prec-label">${lead(r)}</span>${hi(r[4], words)}</p>${r[5] ? `<p class="prec-account"><span class="prec-label">Context</span>${esc(r[5])}</p>` : ''}${also.length ? `<p class="prec-also"><span class="prec-label">Also in</span>${also.map((x) => `<span class="prec-also-item"><a class="ext" href="${href(x)}" target="_blank" rel="noopener">${esc(citation(x))}</a>${chap(x) ? `<span class="prec-chapter-inline">${esc(chap(x))}</span>` : ''}</span>`).join('')}</p>` : ''}</li>`).join('')}</ul>`;
    }
    function drawChips() {
      if (!bar) return;
      bar.innerHTML = `<div class="bills-sort-switcher tone-switcher" role="group" aria-label="Search one set of precedents"><button type="button" class="bills-sort-btn${only === null ? ' active' : ''}" data-set="all" data-tone="all">All</button>${CHIPS.map(([k, label, tone, title]) => `<button type="button" class="bills-sort-btn${only === k ? ' active' : ''}" data-set="${k}" data-tone="${tone}" title="${esc(title)}" aria-pressed="${only === k}">${esc(label)}</button>`).join('')}</div>`;
    }
    if (bar) {
      drawChips();
      bar.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-set]'); if (!b) return;
        only = b.dataset.set === 'all' || b.dataset.set === only ? null : b.dataset.set;
        drawChips(); run();
      });
    }
    input.addEventListener('focus', () => { load().catch(() => {}); }, { once: true });
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 140); });
    if (root.SearchField) root.SearchField.mount(input, { fields: ['Topic'], examples: cfg.examples || [] });
  }
  root.PrecedentsSearch = { tokens, build, group, mount };
  if (typeof module !== 'undefined') module.exports = root.PrecedentsSearch;
})(typeof window !== 'undefined' ? window : globalThis);
