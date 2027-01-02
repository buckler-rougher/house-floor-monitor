/**
 * The bill index and search (/bills): every bill of a Congress, found by number, title, sponsor, or policy area, filtered by type, status, and policy area.
 *
 *   BillsIndex.run(rows, params) -> { total, page, pages, items[], policies[] }     rows: dev/billstatus-full.mjs indexRow() arrays, read from the release's bill-index-<congress>.json.gz
 *   BillsIndex.render(result, params, { congress }) -> { title, description, html }
 *   BillsIndex.exactBill(q) -> { type, number } | null                                "HR 1234", "h.r. 1234", "s 5", "sjres12": a query that is one bill's number
 *   BillsIndex.paramsOf(URLSearchParams) -> params
 *
 * Server-side, so it works with no script; lib/bills-index.js only swaps the results in place as the reader types. No browser objects: runs in the Pages function and in the tests.
 */
(function (root) {
  'use strict';
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const dateText = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : ''; };
  const num = (n) => Number(n).toLocaleString('en-US');
  const LABEL = { hr: 'HR', hres: 'H Res', hjres: 'H J Res', hconres: 'H Con Res', s: 'S', sres: 'S Res', sjres: 'S J Res', sconres: 'S Con Res' };
  const TYPE_NAME = { hr: 'House bills', hres: 'House simple resolutions', hjres: 'House joint resolutions', hconres: 'House concurrent resolutions', s: 'Senate bills', sres: 'Senate simple resolutions', sjres: 'Senate joint resolutions', sconres: 'Senate concurrent resolutions' };
  const STATUS = { law: 'Became law', passed: 'Passed a chamber', failed: 'Failed', active: 'In progress' };
  const SORTS = { recent: 'Latest action', introduced: 'Newest introduced', number: 'Bill number' };
  const PER = 40;
  const [T, N, TI, SP, PARTY, STATE, POLICY, INTRO, LDATE, LTEXT, ST] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  function paramsOf(sp) {
    const get = (k) => String(sp.get(k) || '').trim();
    const type = get('type').toLowerCase(), status = get('status').toLowerCase(), sort = get('sort').toLowerCase();
    return { q: get('q').slice(0, 120), type: LABEL[type] ? type : '', status: STATUS[status] ? status : '', policy: get('policy').slice(0, 80), sort: SORTS[sort] ? sort : 'recent', page: Math.max(1, parseInt(get('page'), 10) || 1) };
  }

  function exactBill(q) {
    const m = /^\s*(h\.?\s*r\.?|h\.?\s*res\.?|h\.?\s*j\.?\s*res\.?|h\.?\s*con\.?\s*res\.?|s\.?|s\.?\s*res\.?|s\.?\s*j\.?\s*res\.?|s\.?\s*con\.?\s*res\.?)\s*(\d{1,5})\s*$/i.exec(String(q || ''));
    if (!m) return null;
    const type = m[1].toLowerCase().replace(/[^a-z]/g, '');
    return LABEL[type] ? { type, number: Number(m[2]) } : null;
  }

  function run(rows, params) {
    const words = params.q.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = (r) => `${r[T]}${r[N]} ${LABEL[r[T]]} ${r[N]} ${r[TI]} ${r[SP]} ${r[PARTY]}-${r[STATE]} ${r[POLICY]}`.toLowerCase();
    const policies = [...new Set(rows.map((r) => r[POLICY]).filter(Boolean))].sort();
    let hit = rows.filter((r) => (!params.type || r[T] === params.type) && (!params.status || r[ST] === params.status) && (!params.policy || r[POLICY] === params.policy));
    if (words.length) hit = hit.filter((r) => { const h = hay(r); return words.every((w) => h.includes(w)); });
    if (params.sort === 'recent') hit = hit.slice().sort((a, b) => String(b[LDATE]).localeCompare(String(a[LDATE])) || b[N] - a[N]);
    else if (params.sort === 'introduced') hit = hit.slice().sort((a, b) => String(b[INTRO]).localeCompare(String(a[INTRO])) || b[N] - a[N]);
    else hit = hit.slice().sort((a, b) => (a[T] < b[T] ? -1 : a[T] > b[T] ? 1 : a[N] - b[N]));
    const pages = Math.max(1, Math.ceil(hit.length / PER)), page = Math.min(params.page, pages);
    return { total: hit.length, page, pages, items: hit.slice((page - 1) * PER, page * PER), policies, of: rows.length };
  }

  function render(res, params, ctx) {
    const c = ctx.congress;
    const qs = (over) => { const p = Object.assign({}, params, over), o = []; for (const k of ['q', 'type', 'status', 'policy']) if (p[k]) o.push(`${k}=${encodeURIComponent(p[k])}`); if (p.sort && p.sort !== 'recent') o.push(`sort=${p.sort}`); if (p.page > 1) o.push(`page=${p.page}`); return o.length ? '?' + o.join('&') : ''; };
    const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
    const form = `<form class="bx-form" method="get" action="/bills" role="search">
<input class="bx-input" type="search" name="q" value="${esc(params.q)}" placeholder="Search by number, title, sponsor, or subject" aria-label="Search bills" autocomplete="off">
<select class="bx-select" name="type" aria-label="Type of measure">${opt('', 'All types', params.type)}${Object.keys(LABEL).map((k) => opt(k, TYPE_NAME[k], params.type)).join('')}</select>
<select class="bx-select" name="status" aria-label="Status">${opt('', 'Any status', params.status)}${Object.keys(STATUS).map((k) => opt(k, STATUS[k], params.status)).join('')}</select>
<select class="bx-select" name="policy" aria-label="Policy area">${opt('', 'Any policy area', params.policy)}${res.policies.map((p) => opt(p, p, params.policy)).join('')}</select>
<select class="bx-select" name="sort" aria-label="Sort by">${Object.keys(SORTS).map((k) => opt(k, 'Sort: ' + SORTS[k], params.sort)).join('')}</select>
<noscript><button class="bp-pill" type="submit">Search</button></noscript></form>`;
    const items = res.items.map((r) => {
      const href = `/bill/${c}/${r[T]}/${r[N]}`;
      const sp = r[SP] ? `${esc(r[SP])}${r[PARTY] || r[STATE] ? ` <span class="bp-loc">(${esc([r[PARTY], r[STATE]].filter(Boolean).join('-'))})</span>` : ''}` : '';
      return `<li class="bx-item"><a class="bx-link" href="${href}"><span class="bp-id">${esc(LABEL[r[T]])} ${r[N]}</span>—${esc(r[TI] || 'Untitled')}</a>
<div class="bx-meta"><span class="bp-badge ${r[ST] === 'law' || r[ST] === 'passed' ? 'passed' : r[ST] === 'failed' ? 'failed' : ''}">${esc(STATUS[r[ST]] || '')}</span>${sp ? `<span>${sp}</span>` : ''}${r[POLICY] ? `<span class="bp-pill policy">${esc(r[POLICY])}</span>` : ''}${r[LDATE] ? `<span class="bp-loc">${esc(dateText(r[LDATE]))}</span>` : ''}</div>
${r[LTEXT] ? `<div class="bx-action">${esc(r[LTEXT])}</div>` : ''}</li>`;
    }).join('');
    const nav = res.pages > 1 ? `<nav class="bx-pages" aria-label="Pages">${res.page > 1 ? `<a class="bp-pill bx-page" href="/bills${qs({ page: res.page - 1 })}" rel="prev">Previous</a>` : ''}<span class="bp-loc">Page ${num(res.page)} of ${num(res.pages)}</span>${res.page < res.pages ? `<a class="bp-pill bx-page" href="/bills${qs({ page: res.page + 1 })}" rel="next">Next</a>` : ''}</nav>` : '';
    const ord = (n) => { const v = n % 100, s = ['th', 'st', 'nd', 'rd']; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };
    const filtered = params.q || params.type || params.status || params.policy;
    const html = `<article class="bp bx"><div class="bp-top"><div class="bp-eyebrow">${esc(ord(c))} Congress</div></div><h1 class="bp-title">Bills</h1>
<p class="bp-official">Every bill and resolution of the ${esc(ord(c))} Congress, from GovInfo's bulk data. Open one for its summary, actions, cosponsors, committees, and full text.</p>
${form}
<div class="bx-results" data-total="${res.total}"><p class="bx-count">${num(res.total)} ${res.total === 1 ? 'bill' : 'bills'}${filtered ? ` of ${num(res.of)}` : ''}</p>${items ? `<ul class="bx-list">${items}</ul>` : '<p class="bp-note">No bill matches. Try fewer words, or clear a filter.</p>'}${nav}</div></article>`;
    return { title: `Bills of the ${ord(c)} Congress${params.q ? `: ${params.q}` : ''}`, description: `Search every bill and resolution of the ${ord(c)} Congress by number, title, sponsor, or subject.`, html };
  }

  const api = { run, render, exactBill, paramsOf, LABEL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BillsIndex = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
