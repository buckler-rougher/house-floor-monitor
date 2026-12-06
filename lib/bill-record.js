// A bill window's Congressional Record: the debate it had on the floor (who spoke, and the Record's own text, read here) and the statements Members had printed about it (Extensions of Remarks).
// From the nightly index (lib/crec-index.js, served at /api/crec); the Record posts the morning after, so a bill taken up today has nothing yet and the section is absent.
//
//   BillRecord.key('H.R. 3514')                  -> 'HR3514'  (the index's key: the type and the number)
//   BillRecord.html(entry, { names })            -> the section's HTML ('' when the bill has neither); entry = index.bills[key]; names = Map bioguideId -> "Smith (MO)"
//   BillRecord.mount(slot, billId, { index, names, granule })   draws it into `slot` and wires "Read the debate here"; granule(date, id) -> Promise<{ text, truncated, url }>
(function (root) {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); };
  const CI = () => root.CrecIndex;

  const key = (billId) => String(billId || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();

  function html(entry, opts) {
    if (!entry) return '';
    const names = (opts && opts.names) || new Map();
    const ci = CI();
    const T = (t) => esc(ci ? ci.title(t) : t);
    const url = (d, id) => esc(ci ? ci.granuleUrl(d, id) : '#');
    const nameOf = (id) => names.get(id) || '';
    const debate = (entry.d || []).slice().sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([d, id, title, cite, who]) => {
      const spoke = (who || []).map(nameOf).filter(Boolean);
      return `<div class="rec-item" data-date="${esc(d)}" data-id="${esc(id)}">
        <div class="rec-head"><span class="rec-date">${esc(fmtDate(d))}</span><a class="ext" href="${url(d, id)}" target="_blank" rel="noopener"><cite>Congressional Record</cite>, ${esc(cite)}</a></div>
        ${spoke.length ? `<div class="rec-who"><span class="rec-who-n">${spoke.length} ${spoke.length === 1 ? 'Member' : 'Members'} spoke</span>${spoke.map((n) => `<span class="rec-chip">${esc(n)}</span>`).join('')}</div>` : ''}
        <button type="button" class="rec-read" data-rec-read aria-expanded="false">Read the debate here</button>
        <div class="rec-text" hidden></div>
      </div>`;
    }).join('');
    const statements = (entry.s || []).slice().sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([d, id, title, cite, who]) => {
      const by = (who || []).map(nameOf).filter(Boolean).join(', ');
      return `<div class="rec-item rec-statement" data-date="${esc(d)}" data-id="${esc(id)}">
        <div class="rec-head"><span class="rec-date">${esc(fmtDate(d))}</span><a class="ext" href="${url(d, id)}" target="_blank" rel="noopener"><cite>Congressional Record</cite>, ${esc(cite)}</a></div>
        <div class="rec-title">${T(title)}${by ? ` <span class="rec-by">${esc(by)}</span>` : ''}</div>
        <button type="button" class="rec-read" data-rec-read aria-expanded="false">Read it here</button>
        <div class="rec-text" hidden></div>
      </div>`;
    }).join('');
    if (!debate && !statements) return '';
    return `<div class="bill-modal-section bill-record-section">
      ${debate ? `<div class="bill-modal-section-label">DEBATE (CONGRESSIONAL RECORD)</div>${debate}` : ''}
      ${statements ? `<div class="bill-modal-section-label${debate ? ' rec-gap' : ''}">SUBMITTED FOR THE RECORD</div><p class="rec-note">Statements Members had printed. Not spoken on the floor.</p>${statements}` : ''}
    </div>`;
  }

  // The Record prints hard-wrapped lines of about 70 characters, a new paragraph starting with an indent. Read as paragraphs, with each speaker's name in bold; a block that is
  // laid out in columns (a table, a vote tally) keeps its lines as printed.
  const SPEAKER = /^((?:Mr|Ms|Mrs|Dr)\. [A-Z][A-Za-z'’ -]*?(?: of [A-Z][A-Za-z ]+?)?\.|The (?:SPEAKER|ACTING|CHAIR|CLERK|PRESIDING)[A-Za-z ]*\.)(\s|$)/;
  // What a reader does not need: each roll call's lists of names (kept as the totals), the page and time markers, and the rule printed under an entry.
  function declutter(text) {
    const out = [], tally = [];
    let inNames = false;
    for (const line of String(text || '').replace(/\r/g, '').split('\n')) {
      const t = /^\s+(YEAS|NAYS|NOT VOTING|ANSWERED ["'`]+PRESENT["'`]+)--(\d+)\s*$/.exec(line);
      if (t) { inNames = true; tally.push(`${t[1].toLowerCase().replace(/answered .*/, 'present')} ${t[2]}`); continue; }
      if (inNames) {
        if (/^ {5}\S/.test(line) || !line.trim()) continue;   // a name (or the gap between lists)
        inNames = false;
        if (tally.length) { out.push('  Vote: ' + tally.join(', ') + '. The names are in the roll call.'); tally.length = 0; }
      }
      if (/^\s*\[\[Page [^\]]*\]\]\s*$/.test(line) || /^\s*_{5,}\s*$/.test(line) || /^\s*\{time\}\s*\d*\s*$/.test(line)) continue;
      out.push(line);
    }
    if (tally.length) out.push('  Vote: ' + tally.join(', ') + '. The names are in the roll call.');
    return out.join('\n');
  }
  // `who` is a Member's surname: show what that Member said, not the Speaker's lines, the clerk, or the vote. When they go back and forth with someone, the exchange is shown whole.
  function reflow(text, who) {
    const frag = document.createDocumentFragment();
    const blocks = declutter(text).split(/\n\s*\n|\n(?=  \S)/);
    const items = [];
    blocks.forEach((b, i) => {
      b = b.replace(/\s+$/, '');
      if (!b.trim()) return;
      b = b.replace(/``/g, '\u201c').replace(/''/g, '\u201d');
      if (/ {3,}\S/.test(b) && !/^\s*\[Roll No\. \d+\]\s*$/.test(b)) { items.push({ table: b }); return; }
      const flat = b.replace(/\s*\n\s*/g, ' ').trim();
      if (i === 0 && flat === flat.toUpperCase() && flat.length < 120) return;   // the heading is the entry's own title, already shown above
      items.push({ flat, m: SPEAKER.exec(flat) });
    });
    let shown = items, exchange = false;
    const me = String(who || '').toUpperCase();
    if (me) {
      let cur = '', first = -1, last = -1, between = false, seenOther = false;
      items.forEach((it, k) => {
        if (it.m) cur = it.m[1].toUpperCase().includes(me) ? 'me' : 'other';
        // "(Mr. THOMPSON asked and was given permission to address the House for 1 minute.)" belongs to the Member it names
        it.who = it.table ? '' : (!it.m && /^\(/.test(it.flat) && it.flat.toUpperCase().includes(me)) ? 'me' : cur;
        if (it.who === 'me') { if (first < 0) first = k; else if (seenOther) between = true; last = k; seenOther = false; }
        else if (it.who === 'other' && first >= 0) seenOther = true;
      });
      exchange = between;
      if (first >= 0) shown = items.filter((it, k) => !it.table && (between ? k >= first && k <= last : it.who === 'me'));
    }
    shown.forEach((it, n) => {
      const p = document.createElement(it.table ? 'pre' : 'p');
      p.dataset.key = String(n);   // the site's ClampList counts and clips these
      if (it.table) { p.textContent = it.table; frag.appendChild(p); return; }
      if (it.m) { const strong = document.createElement('strong'); strong.textContent = it.m[1]; p.appendChild(strong); p.appendChild(document.createTextNode(it.flat.slice(it.m[1].length))); }
      else p.textContent = it.flat;
      frag.appendChild(p);
    });
    return frag;
  }
  function fill(el, text, note, who) {
    el.textContent = '';
    el.appendChild(reflow(text, who));
    if (note) { const n = document.createElement('p'); n.className = 'rec-end'; n.textContent = note; el.appendChild(n); }
  }

  function mount(slot, billId, o) {
    if (!slot || !o || !o.index || !o.index.bills) return;
    const entry = o.index.bills[key(billId)];
    const h = html(entry, { names: o.names });
    if (!h) { slot.innerHTML = ''; return; }
    slot.innerHTML = h;
    wire(slot, o.granule, o.fast);
  }

  // "Read it here" buttons inside `slot` (any .rec-item with data-date, data-id, a [data-rec-read] button, and a .rec-text element) open the Record's text in place
  function wire(slot, granule, fast) {
    if (!slot || slot.dataset.recWired) return;
    slot.dataset.recWired = '1';
    // GPO answers in 15 to 30 seconds the first time; the Worker keeps the text after that. Start asking as soon as a pointer or focus reaches a button.
    const asked = new Map();
    const ask = (item) => { const k = item.dataset.date + item.dataset.id; if (!asked.has(k)) asked.set(k, Promise.resolve(granule(item.dataset.date, item.dataset.id)).catch(() => { asked.delete(k); return null; })); return asked.get(k); };
    const warm = (ev) => { const btn = ev.target.closest && ev.target.closest('[data-rec-read]'); if (btn) ask(btn.closest('.rec-item')); };
    // Text that is already on hand (the nightly files) is shown at once as a short preview with "Show more"; only text that would have to be fetched from GPO waits for a click.
    if (fast) slot.querySelectorAll('.rec-item').forEach((item) => {
      Promise.resolve(fast(item.dataset.date, item.dataset.id)).then((g) => {
        const pre = item.querySelector('.rec-text'), btn = item.querySelector('[data-rec-read]');
        if (!g || !g.text || !pre || !btn) return;
        fill(pre, g.text, g.truncated ? 'The rest is in the Record: use the link above.' : '', item.dataset.who);
        pre.hidden = false; pre.dataset.loaded = '1';
        item.classList.add('is-preview'); btn.hidden = true;
        // the site's own clamp: the first paragraph and the top of the next, faded, with its "Show N more" / "Show less"
        if (root.ClampList) root.ClampList.mount(pre, { keep: 1, peek: 36, count: true, words: ['More', 'Less'] });
      }).catch(() => {});
    });
    slot.addEventListener('mouseover', warm);
    slot.addEventListener('focusin', warm);
    slot.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-rec-read]');
      if (!btn) return;
      const item = btn.closest('.rec-item'), pre = item.querySelector('.rec-text');
      if (!pre.hidden) { pre.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.textContent = btn.dataset.label || btn.textContent; return; }
      btn.dataset.label = btn.textContent;
      btn.setAttribute('aria-expanded', 'true'); btn.textContent = 'Hide';
      if (pre.dataset.loaded) { pre.hidden = false; return; }
      pre.hidden = false; pre.textContent = 'Reading the Record… the Government Publishing Office can take up to 30 seconds the first time.';
      ask(item).then((g) => {
        if (!g || !g.text) throw new Error('none');
        pre.dataset.loaded = '1';
        fill(pre, g.text, g.truncated ? 'The rest is in the Record: use the link above.' : '', item.dataset.who);
      }).catch(() => { pre.textContent = 'The Record’s text could not be read just now. The link above opens it.'; });
    });
  }

  const api = { key, html, mount, wire, reflow };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BillRecord = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
