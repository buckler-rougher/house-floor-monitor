// The APPROPRIATIONS panel both boards carry: the twelve regular bills of the fiscal year, each with how far it has got and, opened, the steps it took.
// Data: the Worker's /api/appropriations (the bills and their Congress.gov actions, lib/appropriations.js) and /api/appropriations-markups (the subcommittee and
// full committee markups of the House committee repository, read a stretch of days at a time, so it fills in over a few calls).
//
//   AppropsPanel.mount({ base, votingDays })    base: the board's Worker API base; loads both now and again every ten minutes. votingDays: the House board only, a count of the House's scheduled voting days
//   left before the funding date (the Senate's calendar plans every weekday outside a recess, which is not a count of voting days).
//
// A bill whose text is carried by a minibus or omnibus takes that package's stage (`/appropriations-packages`) and says so, since its own record never moves.
// Five steps (the House's, as CRS's Appropriations Status Table lays them out, which the board does not read: it is behind a challenge no script passes): subcommittee approval, committee approval, passed the House, passed the
// Senate, law. Subcommittee and committee approval come from the markup meetings (the committee's report, which the actions show, also proves the committee
// approved it), so a bill whose markups the repository does not list still shows committee approval from its report. A markup's vote count is in a PDF, so
// each step links the roll call votes, it does not read them. Furthest along first, then the committee's order; four shown whole and the top of the fifth under a fade, a + to open the rest (lib/clamp-list.js).

(function (root) {
  const { escapeHtml: esc, setIfChanged } = root.BoardUtil;
  const SHOWN = 4;
  const STEPS = ['Subcommittee', 'Committee', 'Passed House', 'Passed Senate', 'Law'];
  const STEPS_SHORT = ['Sub', 'Cmte', 'House', 'Senate', 'Law'];
  const STAGES_LABEL = { 3: 'Passed the House', 4: 'Passed the Senate', 5: 'Enacted' };
  let data = null, markups = null, pkgs = null, wantVotingDays = false;
  const open = new Set();

  const date = (iso) => root.BoardUtil.fmtIso(iso);   // the board's date format, "04 June 2026"
  const plLaw = (n) => String(n == null ? '' : n).replace(/^(\d+)-(?=\d)/, '$1–');   // the style guide: "PL 119–25", an en dash between the Congress and the number
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });   // YYYY-MM-DD

  // The markups that have happened for one bill, and the stage they and the actions together prove (0 to 5).
  function view(b) {
    const ev = ((markups && markups.events) || []).filter((e) => (e.shorts || []).includes(b.short) && e.date <= today());
    const sub = ev.filter((e) => e.kind === 'subcommittee').sort((x, y) => x.date.localeCompare(y.date))[0] || null;
    const full = ev.filter((e) => e.kind === 'full').sort((x, y) => x.date.localeCompare(y.date))[0] || null;
    // a stage set by hand on the admin page is the owner's word and wins over everything the board works out itself
    if (b.override) return { sub, full, stage: b.override.stage, pkg: null, hand: true };
    const stage = Math.max(b.stage, sub ? 1 : 0, full ? 2 : 0, sub && b.stage >= 2 ? 2 : 0);
    // a bill reported has been through the committee, and so through its subcommittee
    const eff = b.stage >= 2 ? Math.max(stage, 2) : stage;
    // a package (a minibus or omnibus, lib/appropriations.js `divisions`) that carries this bill's text: the bill has not moved on its own, so its own record is stale
    const pkg = ((pkgs && pkgs.packages) || []).filter((p) => (p.shorts || []).includes(b.short) && p.stage > eff).sort((x, y) => y.stage - x.stage)[0] || null;
    return { sub, full, stage: pkg ? pkg.stage : eff, pkg };
  }

  function milestones(b, v) {
    const doc = (url, label) => (url ? { label, url } : null);
    const out = [];
    if (v.sub) out.push({ date: v.sub.date, label: 'Subcommittee markup', detail: null, links: [doc(v.sub.docs && v.sub.docs.votes, 'Roll call votes'), doc(v.sub.url, 'Meeting')].filter(Boolean) });
    if (v.full) out.push({ date: v.full.date, label: 'Full committee markup', detail: null, links: [doc(v.full.docs && v.full.docs.votes, 'Roll call votes'), doc(v.full.docs && v.full.docs.amendments, 'Amendments'), doc(v.full.url, 'Meeting')].filter(Boolean) });
    for (const m of b.milestones || []) out.push({ date: m.date, label: m.label, detail: m.detail, links: [doc(m.url, 'Report')].filter(Boolean) });
    if (v.pkg) {
      // the package's own steps (its House and Senate passage, read from its actions), each naming the package as a bill link; the step for its current stage falls back to its latest action's date
      const p = v.pkg, byKey = Object.fromEntries((p.milestones || []).map((m) => [m.key, m]));
      const step = (key, label, stage, fallbackDate) => {
        const m = byKey[key];
        if (!m && !(p.stage >= stage && fallbackDate)) return;
        out.push({ date: m ? m.date : fallbackDate, label, bill: p.id, detail: m ? m.detail : (key === 'law' && p.law ? `Public Law ${dash(p.law)}` : null), links: [] });
      };
      step('house', 'Passed the House in', 3, null);
      step('senate', 'Passed the Senate in', 4, p.stage === 4 ? p.latestActionDate : null);
      step('law', 'Enacted in', 5, p.enacted ? p.latestActionDate : null);
    }
    return out.sort((x, y) => String(x.date).localeCompare(String(y.date)));
  }

  // "· 9 voting days left": the House's scheduled voting days from today through the funding date (lib/funding-deadline.js `votingDaysLeft`), after the date. Today counts only while the House
  // still sits (not in recess-mode, which is the chamber out for the day). Empty when the board has no schedule yet or is not the House.
  function votingDaysHtml(through) {
    const FD = root.FundingDeadline, VC = root.VotingCalendar;
    if (!wantVotingDays || !FD || !VC || !VC.items) return '';
    const n = FD.votingDaysLeft(VC.items(), today(), through, !document.body.classList.contains('recess-mode'));
    if (n == null) return '';
    const tip = `House voting days from today through ${date(through)}, from the House's published schedule. The schedule changes: days are added and cancelled.`;
    return ` <span class="cr-vd" title="${esc(tip)}">· <b>${n}</b> voting ${n === 1 ? 'day' : 'days'} left</span>`;
  }

  // The band under the header: "CR IN EFFECT", the date it funds through and a dial of the days left; or, past that date with bills still not enacted, "FUNDING LAPSED",
  // since when and the days it has lasted (lib/funding-deadline.js `status` decides, and says nothing it cannot back). The law is named by its PL number, plain text:
  // its bill (H.R. 6500) began as another bill and a modal for it would open on that history. Absent when the Worker could not read the resolution.
  // The funding date is the last day funded, so today counts: on the date itself it reads "1 day left" (st.left, the gap in calendar days, is 0), matching the voting days, which also count today.
  // The resolution's number, in the slot the PL number has: "PL 119\u2013103" once it is law, "HR 1520" while Congress.gov has not listed it as one yet (style guide: no periods, an en dash
  // between the Congress and the number). A link to its Congress.gov page like every other link out (class `ext`, so it gets the arrow); the long name beside it stays plain text so the
  // arrow is never cut off by the ellipsis.
  const dash = (law) => String(law || '').replace(/-/g, '\u2013');
  function crLabel(f) {
    const plain = (x) => String(x || '').replace(/\./g, '');
    const text = f.law ? `PL ${dash(f.law)}` : plain(f.bill);
    if (!text) return '';
    const tip = f.law ? `Enacted as ${plain(f.bill)}` : `${f.title || plain(f.bill)}: not yet listed as a law on Congress.gov`;
    return f.url ? `<a class="cr-pl ext" href="${esc(root.BoardUtil.safeHref(f.url))}" target="_blank" rel="noopener" title="${esc(tip)}">${esc(text)}</a>` : `<span class="cr-pl" title="${esc(tip)}">${esc(text)}</span>`;
  }

  function deadline(rows) {
    const el = document.getElementById('approps-deadline');
    if (!el) return;
    const FD = root.FundingDeadline;
    const f = data && data.funding;
    const unfunded = rows.filter((r) => r.v.stage < 5).length;
    const st = FD && data ? FD.status({ funding: f, checked: data.fundingChecked, fundingYear: data.fundingYear, listYear: data.fiscalYear, today: today(), unfunded }) : null;
    if (!st) { el.hidden = true; return; }
    const longDate = (iso) => root.BoardUtil.fmtIso(iso);
    const dial = (cls, fill, num, unit) => {
      const C = 2 * Math.PI * 19;
      return `<div class="cr-clock${cls}" role="img" aria-label="${num} ${unit}"><span class="cr-dial"><svg viewBox="0 0 44 44" aria-hidden="true"><circle class="cr-ring-track" cx="22" cy="22" r="19"/><circle class="cr-ring-arc" cx="22" cy="22" r="19" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - fill)).toFixed(1)}"/></svg><span class="cr-num">${num}</span></span><span class="cr-unit">${esc(unit)}</span></div>`;
    };
    let html;
    if (st.kind === 'full') {
      // all twelve enacted: funded to the end of the fiscal year (30 September), which is the next deadline. The law (or laws) that did it, from the packages read.
      const urgency = st.left <= 3 ? ' is-urgent' : st.left <= 14 ? ' is-soon' : '';
      const span = FD.days(st.through, `${st.fiscalYear - 1}-10-01`);
      const elapsed = span > 0 ? Math.max(0, Math.min(1, 1 - st.left / span)) : 0;
      const laws = ((pkgs && pkgs.packages) || []).filter((p) => p.enacted && p.law).sort((x, y) => y.shorts.length - x.shorts.length);
      const via = laws.length
        ? `<span class="cr-pl" title="${esc(laws.map((p) => `PL ${dash(p.law)} (${p.id})`).join(', '))}">PL ${esc(dash(laws[0].law))}</span><span class="cr-law-name">${esc(laws[0].title)}${laws.length > 1 ? ` · and ${laws.length - 1} more` : ''}</span>`
        : `<span class="cr-law-name">All ${rows.length} bills enacted</span>`;
      html = `<div class="cr-main">`
        + `<span class="cr-badge is-full" title="${esc('All of the regular appropriations bills have been enacted, so the government is funded to the end of the fiscal year.')}">Full-year funding</span>`
        + `<div class="cr-text"><span class="cr-through">Funded through <b>${esc(longDate(st.through))}</b>${votingDaysHtml(st.through)}</span><span class="cr-law">${via}</span></div>`
        + dial(' is-full' + urgency, elapsed, st.left + 1, st.left + 1 === 1 ? 'day left' : 'days left')
        + `</div>`;
    } else if (st.kind === 'cr') {
      const urgency = st.left <= 3 ? ' is-urgent' : st.left <= 14 ? ' is-soon' : '';
      // the ring is how much of the resolution's whole stretch (1 October of its fiscal year to its end date) has gone, filling toward the deadline, with the days left
      // in its middle, so it needs no legend
      const span = FD.days(f.through, `${(f.fiscalYear || data.fiscalYear) - 1}-10-01`);
      const elapsed = span > 0 ? Math.max(0, Math.min(1, 1 - st.left / span)) : 0;
      html = `<div class="cr-main">`
        + `<span class="cr-badge" title="${esc('Once a regular appropriations bill is enacted it replaces the resolution for the projects it covers.')}">CR in effect</span>`
        + `<div class="cr-text"><span class="cr-through">Funded through <b>${esc(longDate(f.through))}</b>${votingDaysHtml(f.through)}</span>`
        + `<span class="cr-law">${crLabel(f)}<span class="cr-law-name">${esc(f.title)}</span></span></div>`
        + dial(urgency, elapsed, st.left + 1, st.left + 1 === 1 ? 'day left' : 'days left')
        + `</div>`;
    } else {
      const n = rows.length;
      const why = st.why === 'ended'
        ? `<span class="cr-pl" title="${esc(`Enacted as ${String(f.bill || '').replace(/\./g, '')}`)}">PL ${esc(dash(f.law))}</span><span class="cr-law-name">ended ${esc(longDate(f.through))} · no newer funding law found</span>`
        : `<span class="cr-law-name">No continuing resolution or appropriations law found for FY${esc(data.fundingYear)}</span>`;
      html = `<div class="cr-main">`
        + `<span class="cr-badge is-lapse" title="${esc(`No resolution is in effect and ${unfunded} of ${n} regular appropriations bills have not been enacted. Found by the board from Congress.gov, not announced by an agency.`)}">Funding lapsed</span>`
        + `<div class="cr-text"><span class="cr-through">Since <b>${esc(longDate(st.since))}</b></span><span class="cr-law">${why}</span></div>`
        + dial(' is-urgent', 1, st.days, st.days === 1 ? 'day lapsed' : 'days lapsed')
        + `</div>`;
    }
    if (el._html !== html) { el.innerHTML = html; el._html = html; }
    el.hidden = false;
  }

  // "Also extended through 11 Dec 2026": the programs the continuing resolution extends to its own end date (lib/funding-deadline.js `expires`, from the resolution's text),
  // under its band while it is the resolution in effect. A long list: one bullet shown and a + for the rest (lib/clamp-list.js).
  const SMALL = new Set(['of', 'the', 'for', 'and', 'to', 'in', 'on', 'a', 'an', 'or', 'by', 'with', 'from', 'at']);
  const KEEP_UPPER = new Set(['VA', 'US', 'ACES', 'TSCA', 'IT', 'DC']);
  const titleCase = (h) => String(h).toLowerCase().split(' ').map((w, i) => (KEEP_UPPER.has(w.toUpperCase()) ? w.toUpperCase() : (i && SMALL.has(w)) ? w : w.replace(/^([("']*)([a-z])/, (_, a, c) => a + c.toUpperCase()))).join(' ');
  function expiring() {
    const el = document.getElementById('approps-expires');
    if (!el) return;
    const f = data && data.funding;
    const FD = root.FundingDeadline;
    const items = f && Array.isArray(f.expires) ? f.expires : [];
    const live = items.length && FD && FD.days(f.through, today()) >= 0 && el._live !== false;
    // only while the resolution is the thing in effect (not under a lapse band or a full-year one)
    const band = document.getElementById('approps-deadline');
    const showing = live && band && !band.hidden && band.querySelector('.cr-badge:not(.is-lapse):not(.is-full)');
    if (!showing) { el.hidden = true; return; }
    if (!el._built) {
      el.innerHTML = '<div class="cr-expires-head"></div><div class="cr-expires-list" id="approps-expires-list"></div>';
      root.ClampList.mount(el.querySelector('.cr-expires-list'), { keep: 1, peek: 16, count: false });   // one bullet and the top of the next under the fade: a footnote, not a section
      el._built = true;
    }
    const head = el.querySelector('.cr-expires-head');
    const h = `Also extended through <b>${esc(date(f.through))}</b> <span>${items.length} ${items.length === 1 ? 'program' : 'programs'}</span>`;
    if (head._h !== h) { head.innerHTML = h; head._h = h; }
    const list = el.querySelector('.cr-expires-list');
    root.ListSync.sync(list, items.map((x) => ({ key: x, html: `<div class="cr-expires-item">${esc(titleCase(x))}</div>` })));
    list._clamp && list._clamp.refresh();
    el.hidden = false;
  }

  function render() {
    const list = document.getElementById('approps-list');
    if (!list || !data) return;
    const stages = data.stages;
    const rows = data.bills.map((b, i) => ({ b, i, v: view(b) })).sort((x, y) => (y.v.stage - x.v.stage) || (x.i - y.i));
    const put = (id, v) => { const n = document.getElementById(id); if (n && n.textContent !== v) n.textContent = v; };
    // the year is in the title; above the list, the twelve regular bills are named for what they are against the stopgap above them, with the five steps their tracks show
    put('approps-label', `FY${data.fiscalYear} APPROPRIATIONS`);
    put('approps-fy', 'Full-year bills');
    const legend = document.getElementById('approps-legend');
    if (legend && !legend.firstChild) {
      legend.innerHTML = STEPS.map((l, i) => `<span title="${esc(l)}"><b class="long">${esc(l)}</b><b class="short">${esc(STEPS_SHORT[i])}</b></span>`).join('');
    }
    // where the twelve stand, as two counts: passed the House, enacted (0 is shown, it is the news). No Senate count: these bills start in the House, so once the Senate passes one it is next to enacted; enacted is green once there is one
    const n = rows.length, atLeast = (k) => rows.filter((r) => r.v.stage >= k).length;
    const tally = [['House', atLeast(3)], ['Enacted', atLeast(5)]]
      .map(([label, c]) => `<span class="approps-count${label === 'Enacted' && c ? ' is-law' : ''}"><span>${label}</span> <b>${c}</b><i>/${n}</i></span>`).join('');
    const sum = document.getElementById('approps-summary');
    if (sum && sum._html !== tally) { sum.innerHTML = tally; sum._html = tally; sum.title = `Of ${n} bills: passed the House, enacted`; }
    deadline(rows);
    expiring();
    const bl = (x) => (globalThis.BillId ? globalThis.BillId.label(x) : x);
    const billBtn = (id) => `<button type="button" class="bill-open" data-bill-open="${esc(id)}">${esc(bl(id))}</button>`;
    const item = ({ b, v }) => {
      const word = !b.known && !v.hand ? 'Not found' : stages[v.stage];
      const when = v.hand ? null : v.pkg ? v.pkg.latestActionDate : [null, v.sub && v.sub.date, b.reported || (v.full && v.full.date), b.housePassed, b.senatePassed, typeof b.law === 'string' && b.law.length >= 10 ? b.law : null][v.stage];
      const ms = milestones(b, v);
      const isOpen = open.has(b.id);
      return `
        <div class="approps-item">
            <div class="approps-top">
                <span class="approps-id"><span class="approps-name">${esc(b.short)}</span><button type="button" class="bill-open" data-bill-open="${esc(b.id)}" title="${esc(b.title || b.name)}">${esc(b.id)}</button></span>
                <span class="approps-stage${v.stage === 5 ? ' is-law' : ''}">${esc(word)}${v.hand ? ' <span>Set by hand</span>' : when && b.known ? ` <span>${esc(date(when))}</span>` : ''}</span>
            </div>
            <div class="approps-track" role="img" aria-label="${esc(b.known ? `${word}: step ${v.stage} of 5` : 'Not found on Congress.gov')}">${STEPS.map((s, n) => `<i class="${n + 1 <= v.stage ? (v.stage === 5 ? 'is-law' : 'on') : ''}" title="${esc(s)}"></i>`).join('')}</div>
            ${v.pkg ? `<div class="approps-action"><span>In ${billBtn(v.pkg.id)}${v.pkg.law ? ` (PL ${esc(dash(v.pkg.law))})` : ''}${v.pkg.latestActionDate ? `, ${esc(date(v.pkg.latestActionDate))}` : ''}:</span> ${esc(v.pkg.latestAction || '')}</div>` : b.latestAction ? `<div class="approps-action"><span>Latest action${b.latestActionDate ? `, ${esc(date(b.latestActionDate))}` : ''}:</span> ${esc(b.latestAction)}</div>` : ''}
            ${ms.length ? `<button type="button" class="committee-more" data-approps-ms="${esc(b.id)}" aria-expanded="${isOpen}">${isOpen ? 'Hide steps' : `Show steps (${ms.length})`}</button>` : ''}
            ${isOpen ? `<div class="approps-ms">${ms.map((m) => `<div class="approps-ms-row"><span class="approps-ms-date">${esc(date(m.date))}</span><span class="approps-ms-what">${esc(m.label)}${m.bill ? ` ${billBtn(m.bill)}` : ''}${m.detail ? ` <span>${esc(m.detail)}</span>` : ''}${m.links.length ? `<span class="approps-ms-links">${m.links.map((l) => `<a class="ext" href="${esc(globalThis.BoardUtil.safeHref(l.url))}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join('')}</span>` : ''}</span></div>`).join('')}</div>` : ''}
        </div>`;
    };
    // the four furthest along shown whole, the top of the fifth under a fade, a + to open the rest (lib/clamp-list.js)
    if (!list._clamp) { list.innerHTML = ''; root.ClampList.mount(list, { keep: SHOWN }); }
    root.ListSync.sync(list, rows.map((r) => ({ key: r.b.id, html: item(r) })));
    list._clamp.refresh();
  }

  // The markups are asked for the stretch of days the bills' own dates point to: from two weeks before the earliest report (or six weeks back, before any bill is
  // reported) to the latest report (or a week ahead while a bill is still to be reported). It answers a stretch at a time; ask again until it says it is complete.
  function markupRange() {
    const day = (ms) => new Date(ms).toISOString().slice(0, 10);
    const now = Date.now();
    const reported = data.bills.map((b) => b.reported).filter(Boolean).sort();
    const from = reported.length ? day(Date.parse(reported[0] + 'T00:00:00Z') - 14 * 86400000) : day(now - 45 * 86400000);
    const pending = data.bills.some((b) => b.stage < 2);
    const to = pending || !reported.length ? day(now + 7 * 86400000) : reported[reported.length - 1];
    return { from, to: to < from ? from : to };
  }

  function mount({ base, votingDays }) {
    wantVotingDays = !!votingDays;
    // the schedule can arrive after the panel: draw again when it does
    if (wantVotingDays && root.VotingCalendar && root.VotingCalendar.onData) root.VotingCalendar.onData(() => { if (data) render(); });
    let tries = 0;
    const loadMarkups = () => {
      if (!data) return;
      const { from, to } = markupRange();
      fetch(`${base}/appropriations-markups?fy=${data.fiscalYear}&from=${from}&to=${to}`)
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then((d) => { markups = d; render(); if (!d.complete && ++tries < 14) setTimeout(loadMarkups, 15000); else tries = 0; })
        .catch(() => { /* the panel is right without them: the steps come from the actions */ });
    };
    const loadPackages = () => {
      if (!data) return;
      fetch(`${base}/appropriations-packages?fy=${data.fiscalYear}`)
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then((d) => { pkgs = d; render(); })
        .catch(() => { /* each bill is right on its own record without it */ });
    };
    const load = () => fetch(`${base}/appropriations`).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((d) => { data = d; render(); loadMarkups(); loadPackages(); })
      .catch(() => { const l = document.getElementById('approps-list'); if (l && !data) setIfChanged(l, `${SourceError.panel('appropriations', 'congress', 'rows')}`); });
    load();
    setInterval(load, 10 * 60 * 1000);
    document.addEventListener('click', (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      const ms = t.closest('[data-approps-ms]');
      if (ms) { const id = ms.dataset.appropsMs; if (open.has(id)) open.delete(id); else open.add(id); render(); root.ClampList.follow(document.getElementById('approps-list')); }
    });
  }

  root.AppropsPanel = { mount, view, milestones };
})(globalThis);
