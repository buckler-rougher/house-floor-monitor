// COMMITTEES: a window that lists the House's committees and opens any one of them, built the way the Members window (lib/members.js) is.
//
//   CommitteeWindow.init({ roster, today, day, bills })
//   CommitteeWindow.open()        the directory: search, a kind filter, sortable columns
//   CommitteeWindow.open(code)    straight to one committee (a Clerk code, "JU00")
//   CommitteeWindow.openByName(n) the same, from a committee's name as a chip writes it ("Judiciary", "Veterans' Affairs"); false when the name is not one of the House's
//
// Everything here is read from a source, nothing is typed in:
//   members, chairs, ranking Members, subcommittees   the Clerk's Member roster (each Member's committee assignments, with rank and leadership), the same file the Members window reads
//   meetings                                          the Clerk's Committee Repository calendar: today's from the Committee Meetings panel, the days after from the same endpoint
//   bills                                             this week's bills from Bills This Week, matched on the committee Congress.gov lists for each
// Needs lib/members.js (its committee and subcommittee names), lib/committees.js (the chip), lib/committee-filter.js (matching a bill to a committee).
(function (root) {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const PARTY = { D: 'democrat', R: 'republican', I: 'independent' };
  const SELECT = new Set(['IG00', 'ZS00']);
  const JOINT = new Set(['EC00', 'JL00', 'JP00', 'IT00']);
  const KIND = (c) => (JOINT.has(c) ? 'joint' : SELECT.has(c) ? 'select' : 'standing');
  const KINDS = [['all', 'ALL'], ['standing', 'STANDING'], ['select', 'SELECT'], ['joint', 'JOINT']];
  const AHEAD = 10;   // days after today whose meetings are read for a committee's upcoming list
  const REDUCED = () => !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);

  let opts = {}, ov = null, onKey = null, trap = null, opener = null, built = null, building = null;
  const st = { q: '', kind: 'all', sort: 'name', dir: 1, code: null };
  const days = new Map();   // MM/DD/YYYY -> { at, events } | null
  const md = () => root.Members && root.Members.committeeData;

  // ── the roster, as committees ──────────────────────────────────────────────
  const leadRank = (l) => (l === 'Chair' ? 0 : l === 'Vice Chair' ? 1 : l === 'Ranking Member' ? 2 : l ? 3 : 4);
  // The Clerk's roster labels the majority's leaders ("Chairman", "Chairwoman", "Vice Chairman"; the Clerk's wording varies) and gives every Member a rank within their own party, but has no label for
  // the minority's leader: the ranking Member is the minority Member ranked first, the chair's party being the majority.
  const tidyLead = (l) => (/^vice chair/i.test(l) ? 'Vice Chair' : /^chair/i.test(l) ? 'Chair' : l || '');
  function lead(list) {
    list = list.map((m) => ({ ...m, lead: tidyLead(m.lead) }));
    const chair = list.find((m) => m.lead === 'Chair') || null;
    const minority = chair ? list.filter((m) => m.party !== chair.party) : [];
    const first = minority.reduce((a, m) => (m.rank && (!a || m.rank < a.rank) ? m : a), null);
    if (first) first.lead = 'Ranking Member';
    list.sort((a, b) => leadRank(a.lead) - leadRank(b.lead) || (a.rank || 99) - (b.rank || 99) || a.last.localeCompare(b.last));
    return { list, chair, ranking: first, majority: chair ? chair.party : null };
  }
  function build(people) {
    const { COMMITTEES, SUBS } = md();
    const by = new Map();
    for (const code of Object.keys(COMMITTEES)) by.set(code, { code, name: COMMITTEES[code], kind: KIND(code), members: [], subs: new Map() });
    for (const p of people) {
      for (const c of p.committees || []) { const t = by.get(c.code); if (t) t.members.push({ ...p, rank: c.rank, lead: c.lead }); }
      for (const s of p.subcommittees || []) {
        const t = by.get(s.code.slice(0, 2) + '00'); if (!t || !SUBS[s.code]) continue;
        if (!t.subs.has(s.code)) t.subs.set(s.code, { code: s.code, name: SUBS[s.code], members: [] });
        t.subs.get(s.code).members.push({ ...p, rank: s.rank, lead: s.lead });
      }
    }
    for (const t of by.values()) {
      const l = lead(t.members);
      t.members = l.list; t.chair = l.chair; t.ranking = l.ranking; t.majority = l.majority;
      t.count = { D: 0, R: 0, other: 0 };
      for (const m of t.members) t.count[m.party === 'D' || m.party === 'R' ? m.party : 'other']++;
      for (const s of t.subs.values()) { const x = lead(s.members); s.members = x.list; s.chair = x.chair; s.ranking = x.ranking; s.majority = x.majority; }
      t.subList = [...t.subs.values()].sort((a, b) => a.name.localeCompare(b.name));
    }
    return new Map([...by].filter(([, t]) => t.members.length));
  }
  function load() {
    if (built) return Promise.resolve(built);
    if (!building) building = Promise.resolve(opts.roster()).then((people) => { built = build(people || []); return built; }).catch((e) => { building = null; throw e; });
    return building;
  }

  // ── meetings ───────────────────────────────────────────────────────────────
  const dayLabel = (d) => { const [m, dd, y] = d.split('/').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); };
  const addDays = (d, n) => { const [m, dd, y] = d.split('/').map(Number); const t = new Date(y, m - 1, dd + n); return `${String(t.getMonth() + 1).padStart(2, '0')}/${String(t.getDate()).padStart(2, '0')}/${t.getFullYear()}`; };
  const isWeekend = (d) => { const [m, dd, y] = d.split('/').map(Number); const w = new Date(y, m - 1, dd).getDay(); return w === 0 || w === 6; };
  const todayData = () => { const t = opts.today && opts.today(); return t && Array.isArray(t.events) ? t : null; };
  // the committee a meeting belongs to, as a code ('JU00' for the committee, 'JU03' for one of its subcommittees)
  const keyOf = (ev) => (md() ? md().eventKey(ev) : '');
  function meetingsOn(code, events) {
    const p = code.slice(0, 2);
    return (events || []).map((ev) => ({ ev, via: keyOf(ev) })).filter((x) => x.via && x.via.slice(0, 2) === p);
  }
  // [{ date, label, today, items }] for the committee: today's, then each coming weekday that has one
  function meetingGroups(code) {
    const out = [];
    const t = todayData();
    if (t) { const items = meetingsOn(code, t.events); if (items.length) out.push({ date: t.date, label: 'Today', today: true, items }); }
    if (t) for (let i = 1, d = t.date; i <= AHEAD; i++) {
      d = addDays(t.date, i);
      const day = days.get(d);
      if (day && day.events) { const items = meetingsOn(code, day.events); if (items.length) out.push({ date: d, label: dayLabel(d), today: false, items }); }
    }
    return out;
  }
  function readAhead(then) {
    const t = todayData(); if (!t || !opts.day) return;
    const want = [];
    for (let i = 1; i <= AHEAD; i++) { const d = addDays(t.date, i); if (isWeekend(d)) continue; const c = days.get(d); if (!c || Date.now() - c.at > 600000) want.push(d); }
    Promise.all(want.map((d) => Promise.resolve(opts.day(d)).then((r) => { const events = r && r.events ? r.events : []; days.set(d, { at: Date.now(), events }); if (opts.known) opts.known(d, events); }).catch(() => days.set(d, { at: Date.now() - 540000, events: [] })))).then(then);
  }
  const meetHtml = (g, { ev, via }, subName) => {
    const sub = !via.endsWith('00') && subName(via);
    const what = `<b>${esc(ev.title.replace(/^[\s:\u2022]+/, '').slice(0, 220))}</b><i>${sub ? esc(sub) + ' · ' : ''}${esc(ev.location || '')}</i>`;
    const when = `<span class="mem-meet-time">${g.today ? '' : `<small>${esc(g.label)}</small>`}<span>${esc(ev.time)}</span></span>`;
    return `<button type="button" class="mem-meet cw-meet" data-key="${esc(ev.id)}" data-committee-open="${esc(ev.id)}">${when}<span class="mem-meet-what">${what}</span></button>`;
  };

  // ── pieces ─────────────────────────────────────────────────────────────────
  const photo = (id, big) => `<span class="mem-photo${big ? ' is-big' : ''}"><img src="https://clerk.house.gov/images/members/${esc(id)}.jpg" alt="" loading="lazy" data-img="fade"></span>`;
  const seat = (m) => `<span class="absentee-party-tag ${PARTY[m.party] || 'independent'}">${esc(m.party)}</span> <span class="absentee-state">${esc(m.state)}${m.district ? '-' + esc(m.district) : ''}</span>`;
  const chip = (t) => (root.Committees ? root.Committees.committeeChipHtml({ name: t.name, chamber: JOINT.has(t.code) ? 'Joint' : 'House' }) : `<span>${esc(t.name)}</span>`);
  const person = (m, role) => `<button type="button" class="cw-person" data-key="${esc(m.id)}" data-member="${esc(m.id)}">${photo(m.id)}<span class="mem-who"><b>${esc(m.first)} ${esc(m.last)}</b><i>${seat(m)}</i></span>${role ? `<em class="cw-role">${esc(role)}</em>` : ''}</button>`;
  const lastName = (m) => (m ? `<span class="mem-who"><b>${esc(m.last)}</b><i>${seat(m)}</i></span>` : '<span class="mem-dim">–</span>');
  const loadingHtml = () => {
    const bar = (w, h) => `<i class="bsk" style="width:${w};height:${h}"></i>`;
    return `<div class="mem-loading" role="status" aria-label="Loading the committees">${[92, 84, 96, 78, 88, 70, 90].map((w) => `<div class="mem-load-row">${bar('2.4rem', '2.4rem')}${bar(w + '%', '0.9rem')}</div>`).join('')}</div>`;
  };
  // The site's own party bar (the Party Breakdown panel's: .party-bar and its fills), the majority on the left; the counts are on the Members card above it.
  const splitBar = (t) => {   // the House balance panel's own parts: the four numbers above, the bar below
    const c = t.count, total = c.D + c.R + c.other; if (!total) return '';
    const fill = (n, cls, title) => (n ? `<div class="${cls}" style="width:${(100 * n / total).toFixed(3)}%" title="${title}: ${n}"></div>` : '');
    const metric = (cls, label, n) => `<div class="party-metric ${cls}"><span class="party-label">${label}</span><span class="party-value">${n}</span></div>`;
    return `<div class="party-breakdown-content cw-split" role="img" aria-label="${c.R} Republicans, ${c.D} Democrats${c.other ? ', ' + c.other + ' independent' : ''}">
      <div class="party-breakdown-metrics">${c.D > c.R ? metric('dem-metric', 'Democrats', c.D) + metric('rep-metric', 'Republicans', c.R) : metric('rep-metric', 'Republicans', c.R) + metric('dem-metric', 'Democrats', c.D)}${c.other ? metric('ind-metric', 'Independent', c.other) : ''}${metric('total-metric', 'Total', total)}</div>
      <div class="party-breakdown-visual"><div class="party-bar">${c.D > c.R ? fill(c.D, 'dem-fill', 'Democrats') + fill(c.R, 'rep-fill', 'Republicans') : fill(c.R, 'rep-fill', 'Republicans') + fill(c.D, 'dem-fill', 'Democrats')}${fill(c.other, 'ind-fill', 'Independents')}</div></div>
    </div>`;
  };

  // ── directory ──────────────────────────────────────────────────────────────
  const COLS = [
    { k: 'chair', label: 'Chair', sortable: false },
    { k: 'ranking', label: 'Ranking Member', sortable: false },
    { k: 'members', label: 'Members', title: 'Members on the committee, and how they split by party' },
    { k: 'subs', label: 'Subcommittees', title: 'Subcommittees the Clerk lists Members on' },
  ];
  const meetsToday = (t) => { const d = todayData(); return d ? meetingsOn(t.code, d.events).length : 0; };
  const cmp = (k, dir) => (a, b) => {
    if (k === 'members') return (a.members.length - b.members.length) * dir || a.name.localeCompare(b.name);
    if (k === 'subs') return (a.subList.length - b.subList.length) * dir || a.name.localeCompare(b.name);
    return a.name.localeCompare(b.name) * dir;
  };
  function visible() {
    const q = st.q.trim().toLowerCase();
    return [...built.values()].filter((t) => (st.kind === 'all' || t.kind === st.kind) && (!q || `${t.name} ${t.chair ? t.chair.first + ' ' + t.chair.last : ''} ${t.ranking ? t.ranking.first + ' ' + t.ranking.last : ''} ${t.subList.map((s) => s.name).join(' ')}`.toLowerCase().includes(q))).sort(cmp(st.sort, st.dir));
  }
  function rowHtml(t) {
    const mt = meetsToday(t);
    const split = t.majority ? `<i>${t.count.R} R · ${t.count.D} D</i>` : '';
    return `<button type="button" class="mem-row cw-row" data-code="${esc(t.code)}"><span class="cw-name">${chip(t)}${mt ? `<span class="mem-dot" title="${mt} meeting${mt === 1 ? '' : 's'} today"></span>` : ''}</span>
      <span class="cw-who c0">${lastName(t.chair)}</span><span class="cw-who c1">${lastName(t.ranking)}</span>
      <span class="mem-cell c2"><b>${t.members.length}</b>${split}</span><span class="mem-cell c3">${t.subList.length ? `<b>${t.subList.length}</b>` : '<span class="mem-dim">0</span>'}</span></button>`;
  }
  function drawList() {
    const list = ov.querySelector('.mem-list'); if (!list) return;
    const rows = visible();
    ov.querySelector('.mem-count').textContent = `${rows.length} ${rows.length === 1 ? 'Committee' : 'Committees'}`;
    ov.querySelectorAll('.mem-th').forEach((th) => {
      const on = th.dataset.k === st.sort;
      th.classList.toggle('is-sorted', on); th.classList.toggle('is-asc', on && st.dir > 0);
      th.setAttribute('aria-sort', on ? (st.dir < 0 ? 'descending' : 'ascending') : 'none');
    });
    if (!rows.length) { list.innerHTML = root.EmptyState ? root.EmptyState.html({ shape: 'rows', title: 'No committee matches your search', term: st.q }) : '<p class="mem-empty">No committee matches your search.</p>'; return; }
    // kept and reordered, not redrawn, so each row glides from where it was to where it now is (as the Members list does)
    const have = new Map([...list.querySelectorAll('.cw-row')].map((e) => [e.dataset.code, e]));
    const before = new Map(); have.forEach((e, c) => before.set(c, e.getBoundingClientRect().top));
    const keep = new Set(rows.map((t) => t.code));
    have.forEach((e, c) => { if (!keep.has(c)) e.remove(); });
    [...list.children].filter((e) => !e.classList.contains('cw-row')).forEach((e) => e.remove());
    const frag = document.createDocumentFragment(), tpl = document.createElement('template');
    for (const t of rows) { let e = have.get(t.code); if (!e) { tpl.innerHTML = rowHtml(t).trim(); e = tpl.content.firstChild; } frag.appendChild(e); }
    list.appendChild(frag);
    if (!have.size || REDUCED()) return;
    const vr = list.closest('.mem-body').getBoundingClientRect();
    const near = (y) => y > vr.top - 160 && y < vr.bottom + 160;
    for (const e of list.children) {
      const was = before.get(e.dataset.code); if (was == null) continue;
      const now = e.getBoundingClientRect().top, dy = was - now;
      if (Math.abs(dy) < 2 || (!near(was) && !near(now))) continue;
      e.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    }
  }
  // A filter change eases the list rather than swapping it: the rows fade out, the new set is drawn, and the list's height eases to its new size as the rows fade in.
  function swapList(update) {
    const list = ov && ov.querySelector('.mem-list');
    if (!list || REDUCED() || !list.animate || list._swapping) return update();
    list._swapping = true;
    const h0 = list.offsetHeight;
    const out = list.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease-out', fill: 'forwards' });
    out.onfinish = () => {
      if (!ov) return;
      update();
      const h1 = list.offsetHeight;
      out.cancel();
      list.style.overflow = 'hidden';
      const inn = list.animate([{ opacity: 0, height: h0 + 'px' }, { opacity: 1, height: h1 + 'px' }], { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      inn.onfinish = inn.oncancel = () => { list.style.overflow = ''; list._swapping = false; };
    };
  }
  const ARROW = '<svg class="mem-arrow" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M6 2v8M2.8 6.8L6 10l3.2-3.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function directoryHtml() {
    return `<div class="mem-tools">
        <input class="mem-search" type="search" placeholder="Search" aria-label="Search committees" autocomplete="off" spellcheck="false" value="${esc(st.q)}">
        <div class="bills-sort-switcher mem-parties cw-kinds">${KINDS.map(([k, l]) => `<button class="bills-sort-btn${st.kind === k ? ' active' : ''}" data-kind="${k}">${l}</button>`).join('')}</div>
        <span class="mem-count"></span>
      </div>
      <div class="mem-head cw-head"><button type="button" class="mem-th mem-th-name" data-k="name" title="Sort by name">Committee${ARROW}</button>${COLS.map((c, i) => (c.sortable === false ? `<span class="cw-th c${i}">${esc(c.label)}</span>` : `<button type="button" class="mem-th c${i}" data-k="${c.k}" title="${esc(c.title)}">${esc(c.label)}${ARROW}</button>`)).join('')}</div>
      <div class="mem-list" role="list"></div>`;
  }

  // ── one committee ──────────────────────────────────────────────────────────
  const subOf = (t, code) => t.subs.get(code);
  function meetingsHtml(t) {
    const groups = meetingGroups(t.code);
    const subName = (via) => { const s = md().SUBS[via]; return s ? `${s} Subcommittee` : ''; };
    const reading = !!todayData() && [...Array(AHEAD).keys()].some((i) => { const d = addDays(todayData().date, i + 1); return !isWeekend(d) && !days.has(d); });
    const n = groups.reduce((a, g) => a + g.items.length, 0);
    const body = groups.length ? groups.map((g) => g.items.map((x) => meetHtml(g, x, subName)).join('')).join('') : `<p class="mem-none">${todayData() ? `No meetings on the Clerk's calendar${reading ? ' yet' : ' for the next ' + AHEAD + ' days'}.` : 'The meetings calendar is not loaded.'}</p>`;
    return `<h3 class="mem-h">Meetings <em>${n ? n + ' coming, today and the next ' + AHEAD + ' days' : 'today and the next ' + AHEAD + ' days'}${reading ? ' · reading the calendar' : ''}</em></h3><div class="cw-meetings" data-clamp="4">${body}</div>`;
  }
  // A bill row is the Members window's own (an ol.mem-rolls.mem-floor: a label column, then the bill's chip and title), so a bill looks the same in both windows.
  const billChip = (id) => { const b = root.BillId && root.BillId.parseBillId ? root.BillId.parseBillId(id) : null; const shown = b && b.display ? b.display : id; return { shown, html: `<span class="cw-bill-id">${esc(shown)}</span>` }; };
  const billRow = (id, label, title) => { const c = billChip(id); return `<li data-key="${esc(id)}" role="button" tabindex="0" data-act="openBillModal" data-args="${esc(JSON.stringify([c.shown]))}"><span class="mem-roll-n">${esc(label)}</span><span class="mem-roll-t">${c.html}${title ? `<small>${esc(title)}</small>` : ''}</span><span class="mem-roll-d"></span></li>`; };
  function floorBills(t) {
    const list = (opts.bills && opts.bills()) || [];
    const CF = root.CommitteeFilter;
    return CF ? list.filter((b) => CF.matches(b, root.Committees.committeeKey(t.name))) : [];
  }
  function billsHtml(t) {
    const mine = floorBills(t);
    if (!mine.length) return '<h3 class="mem-h">On the floor this week</h3><p class="mem-none">None of this committee\u2019s bills are on the floor this week.</p>';
    return `<h3 class="mem-h mem-h-live"><span class="mem-dot"></span>On the floor this week <em>${mine.length} from this committee</em></h3><ol class="mem-rolls mem-floor cw-bills" data-clamp="2">${mine.map((b) => billRow(b.id, b.group || '', b.shortTitle || b.title || '')).join('')}</ol>`;
  }
  // The bills a committee has reported that are waiting for the floor (the House or Union Calendar, no floor action yet), from the pipeline's list with each bill's reporting committee.
  const calendar = { bills: null, pending: 0, loading: false, tries: 0 };
  function calendarFor(t) {
    const key = root.Committees.committeeKey(t.name);
    return (calendar.bills || []).filter((b) => b.committees.some((c) => root.Committees.committeeKey(c) === key));
  }
  function awaitingHtml(t) {
    if (!opts.calendar) return '';
    const mine = calendarFor(t);
    if (!mine.length) return `<h3 class="mem-h">Awaiting a floor vote</h3><p class="mem-none">${calendar.failed && !calendar.bills ? 'The House Calendar could not be read just now.' : calendar.pending || !calendar.bills ? 'Reading the reporting committees\u2026' : 'No bill this committee reported is waiting on the Calendar.'}</p>`;
    const note = calendar.pending ? ' \u00b7 still reading some' : '';
    return `<h3 class="mem-h">Awaiting a floor vote <em>${mine.length} reported, on the Calendar${note}</em></h3><ol class="mem-rolls mem-floor cw-bills" data-clamp="2">${mine.map((b) => billRow(b.id, b.cal ? 'Cal. ' + b.cal : 'Calendar', b.ti || '')).join('')}</ol>`;
  }
  function loadCalendar(code) {
    if (!opts.calendar || calendar.loading) return;
    if (calendar.bills && !calendar.pending) return;
    calendar.loading = true;
    Promise.resolve(opts.calendar()).then((r) => {
      calendar.loading = false;
      if (!r || !Array.isArray(r.bills)) { failed(code); return; }
      calendar.bills = r.bills; calendar.pending = r.pending || 0;
      const t = ov && st.code === code && built.get(code);
      const slot = t && ov.querySelector('[data-slot="awaiting"]');
      if (slot) { slot.innerHTML = awaitingHtml(t); clamp(slot); }
      if (calendar.pending && calendar.tries++ < 12) setTimeout(() => ov && st.code === code && loadCalendar(code), 8000);
    }).catch(() => { calendar.loading = false; failed(code); });
  }
  function failed(code) {   // say so, rather than reading forever
    calendar.failed = true;
    const t = ov && st.code === code && built.get(code), slot = t && ov.querySelector('[data-slot="awaiting"]');
    if (slot) slot.innerHTML = awaitingHtml(t);
  }
  function subsHtml(t) {
    if (!t.subList.length) return '';
    const mt = meetingGroups(t.code).flatMap((g) => g.items).reduce((m, x) => { m[x.via] = (m[x.via] || 0) + 1; return m; }, {});
    return `<h3 class="mem-h">Subcommittees <em>${t.subList.length}</em></h3><div class="cw-subs">${t.subList.map((s) => `
      <div class="mem-comm-block cw-sub${mt[s.code] ? ' has-meeting' : ''}" data-key="${esc(s.code)}" data-sub="${esc(s.code)}">
        <button type="button" class="cw-sub-head" data-fold-sub="${esc(s.code)}" aria-expanded="false"><span class="cw-sub-name"><b>${esc(s.name)}</b>${mt[s.code] ? `<span class="mem-live"><span class="mem-dot"></span>${mt[s.code]} coming</span>` : ''}</span>
          <span class="cw-sub-lead">${s.chair ? `<em>Chair</em> ${esc(s.chair.last)} <span class="absentee-party-tag ${PARTY[s.chair.party] || 'independent'}">${esc(s.chair.party)}</span>` : ''}${s.ranking ? `<em>Ranking</em> ${esc(s.ranking.last)} <span class="absentee-party-tag ${PARTY[s.ranking.party] || 'independent'}">${esc(s.ranking.party)}</span>` : ''}</span>
          <span class="cw-sub-n">${s.members.length}</span><svg class="cw-chev" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <div class="mem-fold"><div class="mem-fold-in"><div class="cw-members" data-clamp="6">${s.members.map((m) => person(m, m.lead)).join('')}</div></div></div>
      </div>`).join('')}</div>`;
  }
  function membersHtml(t) {
    const maj = t.majority, side = (m) => (maj && m.party === maj ? 0 : 1);
    const a = t.members.filter((m) => side(m) === 0), b = t.members.filter((m) => side(m) === 1);
    const grp = (title, list) => (list.length ? `<h4 class="cw-h4">${title} <em>${list.length}</em></h4><div class="cw-members" data-clamp="6">${list.map((m) => person(m, m.lead)).join('')}</div>` : '');
    const names = { R: 'Republicans', D: 'Democrats' };
    return `<h3 class="mem-h">Members <em>${t.members.length}</em></h3>${maj ? grp(names[maj] || 'Majority', a) + grp(b[0] ? names[b[0].party] || 'Minority' : 'Minority', b) : grp('', t.members)}`;
  }
  function detailHtml(t) {
    const mt = meetsToday(t);
    const cards = [
      ['Subcommittees', String(t.subList.length), t.subList.length ? 'with their own chairs' : 'none listed'],
      ['On the floor', String(floorBills(t).length || '–'), 'bills this week'],
      ['Meeting today', mt ? String(mt) : '–', mt ? (mt === 1 ? 'on the Clerk\u2019s calendar' : 'on the Clerk\u2019s calendar') : 'none on the calendar'],
    ];
    const lead = [t.chair && person(t.chair, 'Chair'), t.ranking && person(t.ranking, 'Ranking Member')].filter(Boolean).join('');
    return `<div class="mem-id cw-id"><div><h2>${esc(JOINT.has(t.code) ? 'Joint ' : '')}${esc(t.name)}</h2><p>${t.kind === 'joint' ? 'Joint committee' : t.kind === 'select' ? 'Select committee' : 'Standing committee'}${t.majority ? ` <span class="majority-badge cw-majority ${String(t.majority).toLowerCase()}-control">${t.majority === 'R' ? 'REPUBLICAN' : t.majority === 'D' ? 'DEMOCRATIC' : esc(String(t.majority).toUpperCase())} MAJORITY</span>` : ''}</p>
        <p class="mem-links"><span class="cw-site" data-site="${esc(t.code)}"></span><a class="mem-ext ext" href="https://clerk.house.gov/committees/${esc(t.code)}" target="_blank" rel="noopener">Clerk page</a></p></div></div>
      <div class="mem-cards cw-cards">${cards.map(([a, b, c]) => `<div class="mem-card"><span>${a}</span><b>${b}</b><i>${esc(c)}</i></div>`).join('')}</div>
      ${splitBar(t)}
      ${lead ? `<h3 class="mem-h">Leadership</h3><div class="cw-members cw-lead">${lead}</div>` : ''}
      <div class="cw-slot" data-slot="meetings">${meetingsHtml(t)}</div>
      ${billsHtml(t)}
      <div class="cw-slot" data-slot="awaiting">${awaitingHtml(t)}</div>
      ${subsHtml(t)}
      ${membersHtml(t)}`;
  }

  // A long list (Members, subcommittees, meetings, bills) shows its first few and the top of the next, behind the site's clamp; the subcommittees' lists are mounted when they are opened, since a closed one has no height to measure.
  const clamp = (scope) => { if (root.ClampList) scope.querySelectorAll('[data-clamp]:not([data-clamped])').forEach((l) => { if (!scope.classList.contains('mem-fold') && l.closest('.mem-fold')) return; l.dataset.clamped = '1'; root.ClampList.mount(l, { keep: Number(l.dataset.clamp) || 6 }); }); };
  // The committee's own website, as the Clerk's page for it gives it (read by the Worker); a committee with none shows no link.
  const sites = new Map();
  function fillSite(code) {
    if (!opts.site) return;
    const put = (url) => { const el = ov && ov.querySelector(`[data-site="${code}"]`); if (el && /^https?:\/\//i.test(url || '')) el.innerHTML = `<a class="mem-ext ext" href="${esc(url)}" target="_blank" rel="noopener">Committee website</a>`; };
    if (sites.has(code)) return put(sites.get(code));
    Promise.resolve(opts.site(code)).then((r) => { const u = r && r.website; sites.set(code, u || null); put(u); }).catch(() => {});
  }
  // ── the window ─────────────────────────────────────────────────────────────
  const setHash = (h) => { try { history.replaceState(null, '', location.pathname + location.search + (h || '')); } catch (e) {} };
  function render() {
    const body = ov.querySelector('.mem-body');
    const t = st.code && built.get(st.code);
    body.innerHTML = t ? detailHtml(t) : directoryHtml();
    ov.querySelector('.mem-headleft').innerHTML = t
      ? '<button type="button" class="mem-back"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/></svg>All Committees</button><span class="tm-picker-title mem-title">COMMITTEE</span>'
      : '<span class="tm-picker-title mem-title">COMMITTEES</span>';
    setHash(t ? '#committee/' + st.code : '#committees');
    body.scrollTop = 0;
    if (t) { clamp(body); fillSite(t.code); loadCalendar(t.code); }
    if (!t) { drawList(); if (root.SearchField) root.SearchField.mount(body.querySelector('.mem-search'), { fields: ['Committee', 'Chair'], examples: root.SearchField.sample([...built.values()].map((x) => x.name), 12) }); }
    else readAhead(() => { if (ov && st.code === t.code) { const slot = ov.querySelector('[data-slot="meetings"]'); if (slot) { slot.innerHTML = meetingsHtml(t); clamp(slot); } } });
  }
  function close() {
    if (!ov) return;
    setHash('');
    const o = ov; ov = null;
    o.classList.remove('is-open'); setTimeout(() => o.remove(), 220);
    window.removeEventListener('keydown', onKey, true);
    if (trap) { trap.release(); trap = null; }
    if (opener && opener.focus) try { opener.focus(); } catch (e) {}
  }
  const topmost = () => { const all = document.querySelectorAll('.tm-picker-overlay'); return all[all.length - 1] === ov; };
  async function open(code) {
    if (ov) { if (code && built) { st.code = code; render(); } return; }
    opener = document.activeElement;
    st.code = code || null; st.fromList = !code;
    ov = document.createElement('div');
    ov.className = 'tm-picker-overlay mem-overlay cw-overlay';
    ov.innerHTML = `<div class="tm-picker mem-dialog" role="dialog" aria-modal="true" aria-label="Committees"><div class="tm-picker-head mem-head-bar"><span class="mem-headleft"></span><button type="button" class="tm-picker-close" aria-label="Close"></button></div><div class="mem-body" aria-busy="true">${loadingHtml()}</div><div class="mem-foot"><span class="panel-source">Source: <a href="https://clerk.house.gov/xml/lists/MemberData.xml" target="_blank" rel="noopener">Member Data (House Clerk)</a>, <a href="https://docs.house.gov/Committee/Calendar/ByDay.aspx" target="_blank" rel="noopener">Committee Repository (House Clerk)</a></span></div></div>`;
    document.body.appendChild(ov);
    ov.addEventListener('error', (e) => { if (e.target && e.target.tagName === 'IMG') e.target.remove(); }, true);
    requestAnimationFrame(() => ov && ov.classList.add('is-open'));
    // on the window, in the capture phase, so this window's Escape closes only this window when the Members window sits beneath it
    onKey = (e) => { if (e.key !== 'Escape' || !ov || !topmost()) return; e.stopPropagation(); if (st.code && st.fromList) { st.code = null; render(); } else close(); };
    window.addEventListener('keydown', onKey, true);
    if (root.FocusTrap) trap = root.FocusTrap.activate(ov.querySelector('.mem-dialog'), { initial: '.tm-picker-close' });
    ov.querySelector('.tm-picker-close').addEventListener('click', close);
    ov.addEventListener('click', (e) => {
      if (e.target === ov) return close();
      const t = e.target;
      if (t.closest('[data-act], [data-committee-open]')) { ov.style.zIndex = ''; }
      const m = t.closest('[data-member]'); if (m && root.Members) { root.Members.open(m.dataset.member); return; }
      const f = t.closest('[data-fold-sub]');
      if (f) { const blk = f.closest('.cw-sub'), fold = blk.querySelector('.mem-fold'); const on = !fold.classList.contains('is-open'); fold.classList.toggle('is-open', on); if (on) clamp(fold); f.setAttribute('aria-expanded', String(on)); blk.classList.toggle('is-open', on); return; }
      const row = t.closest('.cw-row'); if (row) { st.code = row.dataset.code; st.fromList = true; render(); return; }
      if (t.closest('.mem-back')) { st.code = null; render(); return; }
      const k = t.closest('[data-kind]'); if (k) { st.kind = root.Segmented ? root.Segmented.next('filter', st.kind, k.dataset.kind, 'all') : k.dataset.kind; ov.querySelectorAll('[data-kind]').forEach((b) => b.classList.toggle('active', b.dataset.kind === st.kind)); swapList(drawList); return; }
      const th = t.closest('.mem-th'); if (th) { if (st.sort === th.dataset.k) st.dir = -st.dir; else { st.sort = th.dataset.k; st.dir = th.dataset.k === 'name' ? 1 : -1; } drawList(); }
    });
    ov.addEventListener('input', (e) => { if (e.target.classList.contains('mem-search')) { st.q = e.target.value; drawList(); } });
    try { await load(); } catch (e) {
      if (ov) ov.querySelector('.mem-body').innerHTML = root.EmptyState ? root.EmptyState.error('The committees are unavailable', 'The Clerk\u2019s Member roster could not be loaded. Check back shortly.', 'rows') : '<p class="mem-lede">The committees are unavailable.</p>';
      return;
    }
    if (!ov) return;
    ov.querySelector('.mem-body').setAttribute('aria-busy', 'false');
    if (st.code && !built.has(st.code)) st.code = null;
    render();
    if (!st.code) { const s = ov.querySelector('.mem-search'); if (s) s.focus(); }
  }
  function openByName(name) {
    const c = md() && md().codeFor(name);
    if (!c) return false;
    open(c); return true;
  }

  function init(o) {
    opts = o || {};
    document.documentElement.classList.add('has-committee-window');   // the committee chips on the page are links now (see styles.css)
    // A committee chip anywhere on the page opens that committee. One inside a button (a meeting's card) or another link keeps its own job, and the filter's chips filter.
    document.addEventListener('click', (e) => {
      const c = e.target.closest && e.target.closest('.bill-modal-committee:not(.is-senate)');
      if (!c || c.closest('.bills-committee-opt, button, a[href], .committee-card')) return;
      const n = c.querySelector('.committee-chip-name');
      if (n && openByName(n.textContent)) e.preventDefault();
    });
    // the Members window's committee chips
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('.mem-comm[href]');
      const m = a && /\/committees\/([A-Z]{2}00)$/.exec(a.getAttribute('href'));
      if (m && md() && md().COMMITTEES[m[1]]) { e.preventDefault(); open(m[1]); }
    });
    document.addEventListener('click', (e) => { const b = e.target.closest('[data-open-committees]'); if (b) { e.preventDefault(); open(); } });
    const h = location.hash.match(/^#committee\/([A-Z]{2}\d\d)$/);
    if (h) open(h[1]); else if (location.hash === '#committees') open();
  }

  root.CommitteeWindow = { init, open, openByName, close, build, _test: { KIND } };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.CommitteeWindow;
})(typeof globalThis !== 'undefined' ? globalThis : this);
