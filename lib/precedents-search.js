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

  // A precedent's date, read from the opening of its account ("On Nov. 17, 1967, during ..."): the first full date, else the first year, else null (undated, last when sorted newest first; a date before 1970 is negative, so null and not 0 means none). Pure.
  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  const FULL = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),?\s+(1[789]\d\d|20[012]\d)\b/;
  const YEAR = /\b(1[789]\d\d|20[012]\d)\b/;
  function dateOf(r) {
    const t = String(r[5] || '');
    const f = FULL.exec(t);
    if (f) return Date.UTC(Number(f[3]), MONTHS[f[1].toLowerCase()], Number(f[2]));
    const y = YEAR.exec(t);
    return y ? Date.UTC(Number(y[1]), 0, 1) : null;
  }
  const yearOf = (t) => new Date(t).getUTCFullYear();

  // The citation the House's own writers use: "Deschler's Precedents Ch. 19 § 2.6", "3 Hinds' Precedents § 1964" (volume first, sections numbered straight through), "Precedents (Wickham) Ch. 1 § 3.5" for the 2017 series (as its own notes cite it). Pure.
  function cite(r) {
    if (r.s === 'h') return `${r[0]} Hinds\u2019 Precedents \u00a7 ${r[2]}`;
    if (r.s === 'c') return `${r[0]} Cannon\u2019s Precedents \u00a7 ${r[2]}`;
    if (r.s === 'p') return `Precedents (Wickham) Ch. ${r[1]} \u00a7 ${r[2]}`;
    return `${Number(r[0]) >= 10 ? 'Deschler-Brown' : 'Deschler\u2019s'} Precedents Ch. ${r[1]} \u00a7 ${r[2]}`;
  }

  // The set filter is the site's shared filter control (.bills-sort-switcher, plain, no colour key): ALL and one chip per set, oldest to newest, narrowing to the one clicked; clicking it again or ALL goes back.
  const CHIPS = [['h', "Hinds'", "Hinds' Precedents (1907)"], ['c', "Cannon's", "Cannon's Precedents (1936)"], ['d', 'Deschler', "Deschler's and Deschler-Brown Precedents (1977 to 2013)"], ['p', '2017', 'Precedents of the U.S. House of Representatives (2017 series)']];

  function mount(cfg) {
    const input = document.querySelector(cfg.input); const out = document.querySelector(cfg.results);
    if (!input || !out) return;
    let engine = null; let allRows = []; let loading = null; const chapters = {}; let timer = 0; let only = null; let order = 'rel';
    const bro = cfg.browse && document.querySelector(cfg.browse);
    const bar = cfg.filter && document.querySelector(cfg.filter);
    const sets = cfg.sets || [{ key: 'd', url: cfg.data }];
    // every set loads at once on first use and is searched as one: a row carries its set (r.s)
    const load = () => loading || (loading = Promise.all(sets.map((s) => fetch(s.url).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((d) => { chapters[s.key] = d.chapters; d.rows.forEach((r) => { r.s = s.key; r.t = dateOf(r); }); return d.rows; })))
      .then((all) => { allRows = [].concat(...all); engine = build(allRows); }));
    const chap = (r) => (chapters[r.s || 'd'] || {})[r[1]] || '';
    const hi = (text, words) => { const e = esc(text); return words.length ? e.replace(new RegExp(`\\b(${words.join('|')})`, 'gi'), '<mark>$1</mark>') : e; };
    const card = (r, also, words) => `<li><a class="prec-cite ext" href="${href(r)}" target="_blank" rel="noopener">${esc(citation(r))}</a><span class="prec-chapter">${esc(chap(r))}${r.t != null ? ` \u00b7 ${yearOf(r.t)}` : ''}</span><p class="prec-holding"><span class="prec-label">${lead(r)}</span>${hi(r[4], words)}</p>${r[5] ? `<p class="prec-account"><span class="prec-label">Context</span>${esc(r[5])}</p>` : ''}<div class="bill-doc-links prec-tools"><button class="bill-modal-link bill-copy-link prec-copy" type="button" data-cite="${esc(cite(r))}" aria-label="Copy the citation ${esc(cite(r))}"><svg class="bill-copy-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.31" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg><span class="bill-copy-text">Copy citation</span></button></div>${also.length ? `<p class="prec-also"><span class="prec-label">Also in</span>${also.map((x) => `<span class="prec-also-item"><a class="ext" href="${href(x)}" target="_blank" rel="noopener">${esc(citation(x))}</a>${chap(x) ? `<span class="prec-chapter-inline">${esc(chap(x))}</span>` : ''}</span>`).join('')}</p>` : ''}</li>`;
    async function run() {
      const text = input.value.trim();
      remember(text);
      if (!text) { out.innerHTML = ''; return; }
      if (!engine) { out.innerHTML = '<p>Loading the precedents (a few seconds, once)&hellip;</p>'; try { await load(); } catch { out.innerHTML = '<p>The precedents could not be loaded. Try again in a moment.</p>'; loading = null; return; } if (input.value.trim() !== text) return; }
      let hits = group(engine.search(text, 80, only), 80);
      if (order === 'new') hits.sort((a, b) => (b.row.t == null ? -Infinity : b.row.t) - (a.row.t == null ? -Infinity : a.row.t));      // newest first among the 80 best matches (undated last), so a weak match is not lifted by its date
      hits = hits.slice(0, 20);
      if (!hits.length) { out.innerHTML = root.EmptyState ? root.EmptyState.html({ shape: 'rows', title: 'No precedent matches', term: text, text: 'Try the words the Chair would use.' }) : '<p>No precedent uses those words. Try the words the Chair would use.</p>'; return; }
      const words = [...new Set((text.toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !STOP.has(w)))];
      out.innerHTML = `<ul class="prec-hits">${hits.map(({ row: r, also }) => card(r, also, words)).join('')}</ul>`;
    }
    function drawChips() {
      if (!bar) return;
      bar.innerHTML = `<div class="prec-controls"><div class="bills-sort-switcher" role="group" aria-label="Search one set of precedents"><button type="button" class="bills-sort-btn${only === null ? ' active' : ''}" data-set="all">All</button>${CHIPS.map(([k, label, title]) => `<button type="button" class="bills-sort-btn${only === k ? ' active' : ''}" data-set="${k}" title="${esc(title)}" aria-pressed="${only === k}">${esc(label)}</button>`).join('')}</div><div class="bills-sort-switcher" role="group" aria-label="Order of results"><button type="button" class="bills-sort-btn${order === 'rel' ? ' active' : ''}" data-order="rel">Best match</button><button type="button" class="bills-sort-btn${order === 'new' ? ' active' : ''}" data-order="new">Newest</button></div></div>`;
    }
    // the search lives in the address (?q=previous+question&set=h&order=new), so a link opens the same results
    function remember(text) {
      try {
        const u = new URL(location.href);
        const set = (k, v) => { if (v) u.searchParams.set(k, v); else u.searchParams.delete(k); };
        set('q', text); set('set', text ? only : null); set('order', text && order === 'new' ? 'new' : null);
        history.replaceState(null, '', u);
      } catch { /* an address that cannot be rewritten: the search still works */ }
    }
    if (bar) {
      drawChips();
      bar.addEventListener('click', (e) => {
        const o = e.target.closest('button[data-order]');
        if (o) { order = o.dataset.order; drawChips(); run(); return; }
        const b = e.target.closest('button[data-set]'); if (!b) return;
        only = b.dataset.set === 'all' || b.dataset.set === only ? null : b.dataset.set;
        drawChips(); run();
      });
    }
    [out, bro].filter(Boolean).forEach((box) => box.addEventListener('click', async (e) => {
      const b = e.target.closest('.prec-copy'); if (!b) return;
      try {
        await navigator.clipboard.writeText(b.dataset.cite);
        const label = b.querySelector('.bill-copy-text'); const prev = label.textContent;
        label.textContent = 'Copied'; b.classList.add('copied');
        setTimeout(() => { label.textContent = prev; b.classList.remove('copied'); }, 1500);
      } catch { /* clipboard blocked: nothing to say */ }
    }));

    // BROWSE: the same cards, a chapter at a time, for reading the precedents rather than searching them
    if (bro) {
      let bset = null; let bch = null; let shown = 30;
      const num = (r) => String(r[2]).split('.').map((n) => parseInt(n, 10) || 0);
      const cmp = (a, b) => { const x = num(a); const y = num(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
      let byChapter = null;
      const index = () => { byChapter = {}; allRows.forEach((r) => { const set = (byChapter[r.s] = byChapter[r.s] || {}); (set[r[1]] = set[r[1]] || []).push(r); }); };
      const draw = () => {
        const sw = `<div class="bills-sort-switcher" role="group" aria-label="Browse one set of precedents">${CHIPS.map(([k, label, title]) => `<button type="button" class="bills-sort-btn${bset === k ? ' active' : ''}" data-bset="${k}" title="${esc(title)}" aria-pressed="${bset === k}">${esc(label)}</button>`).join('')}</div>`;
        let body = '';
        if (bset && !engine) body = '<p>Loading the precedents (a few seconds, once)&hellip;</p>';
        else if (bset && bch == null) {
          const chs = byChapter[bset] || {};
          body = `<ul class="prec-chapters">${Object.keys(chs).sort((a, b) => parseInt(a, 10) - parseInt(b, 10)).map((c) => `<li><button type="button" data-bch="${esc(c)}"><span class="prec-ch-no">Ch. ${esc(c)}</span><span class="prec-ch-title">${esc((chapters[bset] || {})[c] || '')}</span><span class="prec-ch-n">${chs[c].length.toLocaleString('en-US')}</span></button></li>`).join('')}</ul>`;
        } else if (bset) {
          const rows = (byChapter[bset][bch] || []).slice().sort(cmp);
          body = `<p class="prec-back"><button type="button" data-bch="">&larr; All chapters</button></p><h3 class="prec-ch-head">${esc((chapters[bset] || {})[bch] || '')}</h3><p class="prec-ch-count">${rows.length.toLocaleString('en-US')} rulings</p><ul class="prec-hits">${rows.slice(0, shown).map((r) => card(r, [], [])).join('')}</ul>${rows.length > shown ? `<p class="prec-more"><button type="button" class="bills-sort-btn" data-more="1">Show ${Math.min(30, rows.length - shown)} more</button></p>` : ''}`;
        }
        bro.innerHTML = `<div class="prec-controls">${sw}</div><div class="prec-browse-body">${body}</div>`;
      };
      bro.addEventListener('click', async (e) => {
        const s = e.target.closest('button[data-bset]');
        const c = e.target.closest('button[data-bch]');
        const m = e.target.closest('button[data-more]');
        if (s) { bset = s.dataset.bset === bset ? null : s.dataset.bset; bch = null; shown = 30; draw(); if (bset && !engine) { try { await load(); index(); } catch { bro.querySelector('.prec-browse-body').innerHTML = '<p>The precedents could not be loaded. Try again in a moment.</p>'; loading = null; return; } draw(); } return; }
        if (c) { bch = c.dataset.bch === '' ? null : c.dataset.bch; shown = 30; draw(); if (bch != null) bro.querySelector('.prec-back').scrollIntoView({ block: 'start' }); return; }
        if (m) { shown += 30; draw(); }
      });
      draw();
    }
    try {
      const q = new URL(location.href).searchParams;
      if (CHIPS.some((c) => c[0] === q.get('set'))) only = q.get('set');
      if (q.get('order') === 'new') order = 'new';
      if (bar) drawChips();
      if (q.get('q')) { input.value = q.get('q'); run(); }
    } catch { /* no address to read */ }
    input.addEventListener('focus', () => { load().catch(() => {}); }, { once: true });
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 140); });
    if (root.SearchField) root.SearchField.mount(input, { fields: ['Topic'], examples: cfg.examples || [] });
  }
  root.PrecedentsSearch = { tokens, build, group, dateOf, cite, mount };
  if (typeof module !== 'undefined') module.exports = root.PrecedentsSearch;
})(typeof window !== 'undefined' ? window : globalThis);
