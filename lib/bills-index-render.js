/**
 * The bill index and search (/bills): every bill of a Congress, found by number, title, sponsor, or policy area, filtered by type, status, and policy area.
 *
 *   BillsIndex.run(rows, params) -> { total, page, pages, items[], policies[] }     rows: dev/billstatus-full.mjs indexRow() arrays, read from the release's bill-index-<congress>.json.gz
 *   BillsIndex.render(result, params, { congress }) -> { title, description, html }
 *   BillsIndex.exactBill(q) -> { type, number } | null                                "HR 1234", "h.r. 1234", "s 5", "sjres12": a query that is one bill's number
 *   BillsIndex.paramsOf(URLSearchParams) -> params
 *   BillsIndex.parseQuery(q) -> { congress, types, status, party, sponsor, topic, free, notes }   plain English by rules: "bills from 119 about veterans", "resolutions from john smith"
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
  const STATUS = { law: 'Became law', passed: 'Passed a chamber', active: 'Pending', failed: 'Failed' };
  const SORTS = { recent: 'Latest action', introduced: 'Newest', number: 'Number' };
  // the kinds of measure, as a reader names them: "bills" are HR and S; the resolutions are the other six
  const KINDS = { bill: ['hr', 's'], joint: ['hjres', 'sjres'], resolution: ['hres', 'sres', 'hconres', 'sconres'] };
  const KIND_LABEL = { bill: 'Bills', joint: 'Joint resolutions', resolution: 'Resolutions' };
  const PER = 40;
  const [T, N, TI, SP, PARTY, STATE, POLICY, INTRO, LDATE, LTEXT, ST] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  function paramsOf(sp) {
    const get = (k) => String(sp.get(k) || '').trim();
    const type = get('type').toLowerCase(), status = get('status').toLowerCase(), sort = get('sort').toLowerCase(), kind = get('kind').toLowerCase();
    return { q: get('q').slice(0, 120), type: LABEL[type] ? type : '', kind: KINDS[kind] ? kind : '', status: STATUS[status] ? status : '', policy: get('policy').slice(0, 80), sort: SORTS[sort] ? sort : 'recent', page: Math.max(1, parseInt(get('page'), 10) || 1), strict: get('strict') === '1' };
  }

  function exactBill(q) {
    const m = /^\s*(h\.?\s*r\.?|h\.?\s*res\.?|h\.?\s*j\.?\s*res\.?|h\.?\s*con\.?\s*res\.?|s\.?|s\.?\s*res\.?|s\.?\s*j\.?\s*res\.?|s\.?\s*con\.?\s*res\.?)\s*(\d{1,5})\s*$/i.exec(String(q || ''));
    if (!m) return null;
    const type = m[1].toLowerCase().replace(/[^a-z]/g, '');
    return LABEL[type] ? { type, number: Number(m[2]) } : null;
  }

  // PLAIN ENGLISH, by rules (no model): "bills from 119 about veterans", "resolutions from john smith", "laws about taxes", "Senate bills by Republicans".
  // Each piece is recognized, taken out of the words, and turned into a filter; what is left is searched as words. Returns what was understood, so the page can say so.
  //   { congress, types[], status, party, sponsor, topic, free, notes[] }
  const STOP = new Set(['a', 'an', 'the', 'all', 'any', 'some', 'of', 'and', 'or', 'to', 'show', 'me', 'find', 'list', 'get', 'give', 'please', 'that', 'which', 'are', 'is', 'were', 'was', 'have', 'has', 'been', 'with', 'new', 'recent', 'latest']);
  const ordinal = (n) => { const v = n % 100, x = ['th', 'st', 'nd', 'rd']; return `${n}${x[(v - 20) % 10] || x[v] || x[0]}`; };
  function parseQuery(q, maxCongress) {
    const out = { congress: 0, types: [], status: '', party: '', sponsor: '', topic: '', free: '', notes: [] };
    let t = ` ${String(q || '').toLowerCase().replace(/[“”"]/g, ' ').replace(/\s+/g, ' ').trim()} `;
    const take = (re, fn) => { const m = re.exec(t); if (!m) return false; t = t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length); fn(m); return true; };
    const top = maxCongress || 150;
    // the Congress: "from 119", "in the 118th", "119th congress"
    take(/\s(?:(?:from|in|during|of)\s+(?:the\s+)?)?(\d{2,3})(?:st|nd|rd|th)?\s+congress\b|\s(?:from|in|during)\s+(?:the\s+)?(\d{2,3})(?:st|nd|rd|th)?(?=\s)/, (m) => { const c = Number(m[1] || m[2]); if (c >= 93 && c <= top) { out.congress = c; out.notes.push(`${ordinal(c)} Congress`); } else t += ' ' + m[0]; });
    // a bare Congress number among the words ("war powers passed 119", "119 veterans"), unless it follows a measure or section word ("hr 119", "section 108")
    if (!out.congress) {
      const re = /(?:^|\s)(?:(\S+)\s+)?(\d{2,3})(?:st|nd|rd|th)?(?=\s|$)/g; let m;
      while ((m = re.exec(t))) {
        const c = Number(m[2]), prev = (m[1] || '').replace(/\./g, '');
        if (c >= 93 && c <= top && !/^(?:h|hr|hres|hjres|hconres|s|sres|sjres|sconres|res|con|j|no|number|section|sec|roll|pl|law)$/.test(prev)) { out.congress = c; out.notes.push(`${ordinal(c)} Congress`); t = t.slice(0, m.index) + (m[1] ? ` ${m[1]} ` : ' ') + t.slice(m.index + m[0].length); break; }
      }
    }
    // the chamber and the kind of measure
    let chamber = '';
    take(/\s(house|senate)(?=\s)(?!\s+of\b)/, (m) => { chamber = m[1]; });   // "senate bills", "senate republican", "house resolutions": the chamber the measure began in
    const kinds = [];
    if (take(/\s(?:joint resolutions?|joint res)\b/, () => kinds.push('hjres', 'sjres'))) out.notes.push('joint resolutions');
    if (take(/\s(?:concurrent resolutions?|concurrent res)\b/, () => kinds.push('hconres', 'sconres'))) out.notes.push('concurrent resolutions');
    if (take(/\s(?:simple resolutions?)\b/, () => kinds.push('hres', 'sres'))) out.notes.push('simple resolutions');
    if (take(/\sresolutions?\b/, () => kinds.push(...KINDS.resolution))) out.notes.push('resolutions');
    if (take(/\s(?:bills?|acts?|measures?)\b/, () => kinds.push(...KINDS.bill))) out.notes.push('bills');
    // laws, passed, failed, pending
    if (take(/\s(?:laws?|became law|become law|signed into law|enacted|public laws?)\b/, () => { out.status = 'law'; out.notes.push('became law'); }) && !kinds.length) { /* "laws about taxes": every kind that became law */ }
    else if (take(/\s(?:passed|agreed to)\b/, () => { out.status = 'passed'; out.notes.push('passed a chamber'); })) { /* */ }
    else if (take(/\s(?:failed|defeated|rejected)\b/, () => { out.status = 'failed'; out.notes.push('failed'); })) { /* */ }
    else if (take(/\s(?:pending|in progress|stalled|still alive)\b/, () => { out.status = 'active'; out.notes.push('pending'); })) { /* */ }
    if (chamber) { const pre = chamber === 'house' ? /^h/ : /^s/; const base = kinds.length ? kinds : Object.keys(LABEL); const some = base.filter((k) => pre.test(k)); out.types = some; out.notes.unshift(chamber === 'house' ? 'House' : 'Senate'); }
    else out.types = kinds;
    out.types = [...new Set(out.types)];
    // whose: "from john smith", "by Rep. Pingree", "sponsored by Republicans"
    const END = '(?=\\s(?:about|on|regarding|concerning|related|relating|for|in|during|that|which|with|re|and|passed|failed)\\b|\\s*$)';
    take(new RegExp(`\\s(?:sponsored by|introduced by|authored by|from|by)\\s+(?:(?:rep|reps|representative|sen|senator|senators|congressman|congresswoman|mr|mrs|ms)\\.?\\s+)?([a-z][a-z'.-]*(?:\\s+[a-z][a-z'.-]*){0,2}?)${END}`), (m) => {
      const w = m[1].trim().replace(/\.$/, '');
      const party = /^(?:the\s+)?(dems?|democrat(?:s|ic)?|repubs?|republicans?|gop|independents?)$/.exec(w);
      if (party) { out.party = party[1][0] === 'd' ? 'D' : party[1][0] === 'r' ? 'R' : 'I'; out.notes.push(`from ${out.party === 'D' ? 'Democrats' : out.party === 'R' ? 'Republicans' : 'Independents'}`); }
      else { out.sponsor = w; out.notes.push(`from ${w.replace(/\b[a-z]/g, (c) => c.toUpperCase())}`); }
    });
    // the party as an adjective: "republican health bills", "democratic resolutions"
    if (!out.party) take(/\s(dems?|democrat(?:s|ic)?|repubs?|republicans?|gop)(?=\s)/, (m) => { out.party = m[1][0] === 'd' ? 'D' : 'R'; out.notes.push(out.party === 'D' ? 'Democratic sponsor' : 'Republican sponsor'); });
    // what it is about
    take(new RegExp(`\\s(?:about|on|regarding|concerning|related to|relating to|dealing with)\\s+(?:the\\s+)?(.+?)(?=\\s(?:from|by|in|during|sponsored|introduced|that|which)\\b|\\s*$)`), (m) => { out.topic = m[1].trim(); out.notes.push(`about ${out.topic}`); });
    out.free = t.split(/\s+/).filter((w) => w && !STOP.has(w)).join(' ');
    return out;
  }

  const stem = (w) => (w.length > 4 ? w.replace(/(?:ies|es|s)$/, (x) => (x === 'ies' ? 'y' : '')) : w);
  const words = (s) => String(s || '').toLowerCase().split(/[^a-z0-9']+/).filter(Boolean);

  // Strictly first; if nothing fits, the same words with the status, party, and kind left out ("laws about war powers" with no such law shows the war powers measures).
  function run(rows, params, maxCongress) {
    const res = runOnce(rows, params, maxCongress, false);
    if (res.relaxed) res.showing = showingFor(params.q, res.unmatched);
    if (res.total || !res.droppable || params.strict) return res;
    const loose = runOnce(rows, params, maxCongress, true);
    if (loose.total) { loose.dropped = res.droppable; const nl = parseQuery(params.q, maxCongress); loose.showing = [nl.topic, nl.sponsor, nl.free].filter(Boolean).join(' '); }
    return loose.total ? loose : res;
  }
  // the query as typed, less the words nothing matched: "war powers passed zebra" -> "war powers passed"
  const showingFor = (q, gone) => { const drop = new Set((gone || []).map((w) => stem(w))); return String(q || '').split(/\s+/).filter((w) => !drop.has(stem(w.toLowerCase().replace(/[^a-z0-9']/g, '')))).join(' '); };
  function runOnce(rows, params, maxCongress, loose) {
    const nl = parseQuery(params.q, maxCongress);
    const droppable = [nl.status && 'status', nl.party && 'party', nl.types.length && 'kind'].filter(Boolean);
    if (loose) { nl.status = ''; nl.party = ''; nl.types = []; }
    const allowed = new Set(); if (params.type) allowed.add(params.type);
    const kindSet = params.kind ? new Set(KINDS[params.kind]) : null;
    const typeSet = nl.types.length ? new Set(nl.types) : null;
    const status = params.status || nl.status;
    const hay = (r) => `${r[T]}${r[N]} ${LABEL[r[T]]} ${r[N]} ${r[TI]} ${r[SP]} ${r[PARTY]}-${r[STATE]} ${r[POLICY]}`.toLowerCase();
    const policies = [...new Set(rows.map((r) => r[POLICY]).filter(Boolean))].sort();
    const has = (h, list) => list.every((w) => h.includes(stem(w)));
    const free = words(nl.free), topic = words(nl.topic).filter((w) => !STOP.has(w)), who = words(nl.sponsor);
    const hard = (r) => {
      if (params.type && r[T] !== params.type) return false;
      if (kindSet && !kindSet.has(r[T])) return false;
      if (typeSet && !typeSet.has(r[T])) return false;
      if (status && r[ST] !== status) return false;
      if (params.policy && r[POLICY] !== params.policy) return false;
      if (nl.party && r[PARTY] !== nl.party) return false;
      return true;
    };
    const terms = [].concat(who.map((w) => ['s', w]), topic.map((w) => ['t', w]), free.map((w) => ['a', w]));
    const fields = { s: (r) => String(r[SP]).toLowerCase(), t: (r) => `${r[TI]} ${r[POLICY]}`.toLowerCase(), a: hay };
    const score = (r) => terms.reduce((n, [k, w]) => n + (fields[k](r).includes(stem(w)) ? 1 : 0), 0);
    const pool = rows.filter(hard);
    let hit = pool.filter((r) => score(r) === terms.length), relaxed = false;
    let ranked = null, unmatched = [];
    // nothing matched every word: the closest ones instead (the most words matched first), never an empty page for a query that has some match
    if (!hit.length && terms.length > 1 && !params.strict) {
      const sc = new Map(); let best = 0;
      for (const r of pool) { const n = score(r); if (n > 0) { sc.set(r, n); if (n > best) best = n; } }
      hit = pool.filter((r) => sc.get(r) === best); relaxed = hit.length ? best : false;
      ranked = relaxed ? sc : null;
      unmatched = relaxed ? terms.filter(([k, w]) => !hit.some((r) => fields[k](r).includes(stem(w)))).map((x) => x[1]) : [];
    }
    if (params.sort === 'recent') hit = hit.slice().sort((a, b) => String(b[LDATE]).localeCompare(String(a[LDATE])) || b[N] - a[N]);
    else if (params.sort === 'introduced') hit = hit.slice().sort((a, b) => String(b[INTRO]).localeCompare(String(a[INTRO])) || b[N] - a[N]);
    else hit = hit.slice().sort((a, b) => (a[T] < b[T] ? -1 : a[T] > b[T] ? 1 : a[N] - b[N]));
    const pages = Math.max(1, Math.ceil(hit.length / PER)), page = Math.min(params.page, pages);
    return { total: hit.length, page, pages, items: hit.slice((page - 1) * PER, page * PER), policies, of: rows.length, notes: nl.notes, droppable: droppable.length && (nl.free || nl.topic || nl.sponsor) ? droppable : null, unmatched, relaxed: relaxed ? { matched: relaxed, of: terms.length } : null };
  }

  // the filter pills: the site's segmented control (.bills-sort-switcher). Each is a submit button too, so the page works with no script.
  const pills = (name, options, cur, label) => `<div class="bills-sort-switcher bx-pills" role="group" aria-label="${esc(label)}">${options.map(([v, text]) => `<button type="submit" class="bills-sort-btn${v === cur ? ' active' : ''}" name="${name}" value="${esc(v)}" data-bx="${name}">${esc(text)}</button>`).join('')}</div>`;

  function render(res, params, ctx) {
    const c = ctx.congress;
    const qs = (over) => { const p = Object.assign({}, params, over), o = []; for (const k of ['q', 'kind', 'type', 'status', 'policy']) if (p[k]) o.push(`${k}=${encodeURIComponent(p[k])}`); if (p.sort && p.sort !== 'recent') o.push(`sort=${p.sort}`); if (p.strict) o.push('strict=1'); if (p.page > 1) o.push(`page=${p.page}`); if (ctx.asked) o.push(`c=${c}`); return o.length ? '?' + o.join('&') : ''; };
    const form = `<form class="bx-form" id="bx-form" method="get" action="/bills" role="search">
<div class="bx-tools"><input class="bx-search" type="search" name="q" value="${esc(params.q)}" placeholder="Search" aria-label="Search bills" autocomplete="off" spellcheck="false">
${pills('kind', [['', 'All'], ['bill', 'Bills'], ['joint', 'Joint'], ['resolution', 'Resolutions']], params.kind, 'Kind of measure')}
${pills('status', [['', 'Any status'], ['law', 'Law'], ['passed', 'Passed'], ['active', 'Pending'], ['failed', 'Failed']], params.status, 'Status')}
${pills('sort', Object.keys(SORTS).map((k) => [k, SORTS[k]]), params.sort, 'Sort by')}</div></form>`;
    const items = res.items.map((r) => {
      const href = `/bill/${c}/${r[T]}/${r[N]}`;
      const sp = r[SP] ? `${esc(r[SP])}${r[PARTY] || r[STATE] ? ` (${esc([r[PARTY], r[STATE]].filter(Boolean).join('-'))})` : ''}` : '';
      const flag = r[ST] === 'law' || r[ST] === 'passed' || r[ST] === 'failed' ? `<span class="bp-badge ${r[ST] === 'failed' ? 'failed' : 'passed'}">${esc(STATUS[r[ST]])}</span>` : '';
      const bits = [sp, r[POLICY] ? esc(r[POLICY]) : '', r[LDATE] ? esc(dateText(r[LDATE])) : ''].filter(Boolean);
      return `<li class="bx-item"><a class="bx-link" href="${href}"><span class="bp-id">${esc(LABEL[r[T]])} ${r[N]}</span>—${esc(r[TI] || 'Untitled')}</a>${flag}${bits.length ? `<div class="bx-meta">${bits.join(' · ')}</div>` : ''}</li>`;
    }).join('');
    const nav = res.pages > 1 ? `<nav class="bx-pages" aria-label="Pages">${res.page > 1 ? `<a class="bp-pill bx-page" href="/bills${qs({ page: res.page - 1 })}" rel="prev">Previous</a>` : ''}<span class="bp-loc">Page ${num(res.page)} of ${num(res.pages)}</span>${res.page < res.pages ? `<a class="bp-pill bx-page" href="/bills${qs({ page: res.page + 1 })}" rel="next">Next</a>` : ''}</nav>` : '';
    const ord = (n) => { const v = n % 100, s = ['th', 'st', 'nd', 'rd']; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };
    const filtered = params.q || params.kind || params.type || params.status || params.policy;
    const read = (res.notes && res.notes.length ? `<p class="bx-read">Reading this as: ${esc(res.notes.join(' · '))}</p>` : '') + ((res.dropped || res.relaxed) ? `<p class="bx-read bx-showing">Showing results for “<b>${esc(res.showing)}</b>”. Search instead for “<a class="bx-strict" href="/bills${esc(qs({ strict: '1', page: 1 }))}">${esc(params.q)}</a>”.</p>` : '');
    const html = `<article class="bp bx"><div class="bp-top"><div class="bp-eyebrow">${esc(ord(c))} Congress</div></div><h1 class="bp-title">Bills</h1>
<p class="bp-official">Every bill and resolution of the ${esc(ord(c))} Congress, from GovInfo's bulk data. Search by number, title, sponsor, or subject, or in plain words: “bills about veterans”, “resolutions from Pingree”, “laws about taxes”.</p>
${form}
<div class="bx-results" data-total="${res.total}">${read}<p class="bx-count">${num(res.total)} ${res.total === 1 ? 'measure' : 'measures'}${filtered ? ` of ${num(res.of)}` : ''}</p>${items ? `<ul class="bx-list">${items}</ul>` : '<p class="bp-note">No bill matches. Try fewer words, or clear a filter.</p>'}${nav}</div></article>`;
    return { title: `Bills of the ${ord(c)} Congress${params.q ? `: ${params.q}` : ''}`, description: `Search every bill and resolution of the ${ord(c)} Congress by number, title, sponsor, or subject.`, html };
  }

  const parse = (q, maxCongress) => parseQuery(q, maxCongress);
  const api = { run, render, exactBill, paramsOf, parseQuery: parse, LABEL, KINDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BillsIndex = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
