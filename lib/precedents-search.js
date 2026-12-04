// The Precedents page's search (precedents.html): type what is happening on the floor, in the Clerk's words or your own, and get the House precedents that say what the Chair held about it.
// The text is precedents-data/deschler.json (dev/precedents-index.py): each of Deschler's and Deschler-Brown's 13,000 precedents as the one sentence stating what was held, its volume, chapter, and
// number, and the opening of its account; each result links to the full section at the Government Publishing Office. Ranking is BM25 over the words (the held sentence counts three times), run here in the
// browser: no request is made per search, and no model reads anything. Loaded on first use (7 MB, once).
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
      search(query, k = 20) {
        const q = [...new Set(tokens(query))];
        if (!q.length) return [];
        const idf = q.map((w) => (df.has(w) ? Math.log(1 + (N - df.get(w) + 0.5) / (df.get(w) + 0.5)) : 0));
        const scored = [];
        for (let i = 0; i < N; i++) {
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
  const frag = (r) => '#:~:text=' + encodeURIComponent(('Sec. ' + r[2] + ' ' + r[4].split(/\s+/).slice(0, 3).join(' ')).trim()).replace(/-/g, '%2D');
  const pkgOf = (gid) => (/^GPO-HPREC-DESCHLERS-V(?:10-11|12-13)/.exec(gid) || /^GPO-HPREC-DESCHLERS-V\d+/.exec(gid) || [''])[0];
  const href = (r) => `https://www.govinfo.gov/content/pkg/${pkgOf(r[3])}/html/${esc(r[3])}.htm${esc(frag(r))}`;
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const citation = (r) => `${Number(r[0]) >= 10 ? 'Deschler-Brown' : 'Deschler'} \u00b7 Vol. ${r[0]} \u00b7 Ch. ${r[1]} \u00b7 \u00a7 ${r[2]}`;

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

  function mount(cfg) {
    const input = document.querySelector(cfg.input); const out = document.querySelector(cfg.results);
    if (!input || !out) return;
    let engine = null; let loading = null; let chapters = {}; let timer = 0;
    const load = () => loading || (loading = fetch(cfg.data).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((d) => { chapters = d.chapters; engine = build(d.rows); }));
    const hi = (text, words) => { const e = esc(text); return words.length ? e.replace(new RegExp(`\\b(${words.join('|')})`, 'gi'), '<mark>$1</mark>') : e; };
    async function run() {
      const text = input.value.trim();
      if (!text) { out.innerHTML = ''; return; }
      if (!engine) { out.innerHTML = '<p>Loading the precedents (7 MB, once)&hellip;</p>'; try { await load(); } catch { out.innerHTML = '<p>The precedents could not be loaded. Try again in a moment.</p>'; loading = null; return; } if (input.value.trim() !== text) return; }
      const hits = group(engine.search(text, 80), 20);
      if (!hits.length) { out.innerHTML = root.EmptyState ? root.EmptyState.html({ shape: 'rows', title: 'No precedent matches', term: text, text: 'Try the words the Chair would use.' }) : '<p>No precedent uses those words. Try the words the Chair would use.</p>'; return; }
      const words = [...new Set((text.toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !STOP.has(w)))];
      out.innerHTML = `<ul class="prec-hits">${hits.map(({ row: r, also }) => `<li><a class="prec-cite ext" href="${href(r)}" target="_blank" rel="noopener">${esc(citation(r))}</a><span class="prec-chapter">${esc(chapters[r[1]] || '')}</span><p class="prec-holding"><span class="prec-label">Ruling</span>${hi(r[4], words)}</p>${r[5] ? `<p class="prec-account"><span class="prec-label">Context</span>${esc(r[5])}</p>` : ''}${also.length ? `<p class="prec-also"><span class="prec-label">Also in</span>${also.map((x) => `<span class="prec-also-item"><a class="ext" href="${href(x)}" target="_blank" rel="noopener">${esc(citation(x))}</a>${chapters[x[1]] ? `<span class="prec-chapter-inline">${esc(chapters[x[1]])}</span>` : ''}</span>`).join('')}</p>` : ''}</li>`).join('')}</ul>`;
    }
    input.addEventListener('focus', () => { load().catch(() => {}); }, { once: true });
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 140); });
    if (root.SearchField) root.SearchField.mount(input, { fields: ['What is happening'], examples: cfg.examples || [] });
  }
  root.PrecedentsSearch = { tokens, build, group, mount };
  if (typeof module !== 'undefined') module.exports = root.PrecedentsSearch;
})(typeof window !== 'undefined' ? window : globalThis);
