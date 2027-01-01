// The COMMITTEE MEETINGS panel, moved out of app.js (no change to what it does).
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

// COMMITTEE MEETINGS: the day's hearings and markups from the Clerk's Committee Repository (docs.house.gov), through the Worker's /api/committee-meetings.
// Asked for today only: a day with nothing on (a recess, a weekend) says so, and no other day is shown in its place. Titles, committees, times and rooms are the Clerk's own words;
// a markup's title is the bills it takes up.
let _committee = null;
const _committeeExtra = new Map();   // event id -> a meeting on a day after the one the panel shows, with its date (MM/DD/YYYY), from the committee window's look ahead
const _committeeDetail = {};        // event id -> /api/committee-event answer, or 'loading' / 'error'
const COMMITTEE_SHOWN = 5;
// Each meeting is a CARD, as a bill is: the time, the title, the committee and the room, and a chevron. Pressing it opens a window with everything the Clerk has on the meeting (witnesses and their
// documents, the legislation and amendments of a markup, notices), so the list stays a list. Nothing is fetched until a meeting is opened.
// The Clerk names a meeting's committee as "Committee on Homeland Security" or, for a subcommittee, "Subcommittee on Health (Committee on Veterans' Affairs)". The window and the card show the committee as the
// bill window does, with the committee chip (lib/committees.js: its seal or monogram and its name), and a subcommittee's own name after it.
function committeeParts(committee) {
    const m = /^(.+?)\s*\((Committee on [^)]+)\)\s*$/.exec(committee || '');
    const full = m ? m[2] : (committee || '');
    const sub = m ? m[1] : '';
    const name = /^Committee on /i.test(full) ? full.replace(/^Committee on (?:the )?/i, '') + ' Committee' : full;   // "Committee on the Budget" is the Budget Committee, as the bill window names it
    const chip = globalThis.Committees ? globalThis.Committees.committeeChipHtml({ name, chamber: 'House' }) : `<span>${escapeHtml(full)}</span>`;
    return { chip, sub };
}
// The card's committee row: the chip, and a subcommittee's own name after it.
function committeeChipsHtml(committee) {
    const { chip, sub } = committeeParts(committee);
    return `${chip}${sub ? `<span class="cm-sub">${escapeHtml(sub)}</span>` : ''}`;
}
function renderCommitteeMeetings() {
    const list = document.getElementById('committee-list');
    if (!list || !_committee) return;
    const d = _committee;
    const today = eastern(new Date(), { year: 'numeric', month: '2-digit', day: '2-digit' });
    const dayText = globalThis.BoardUtil.fmtIsoLong(`${d.date.slice(6)}-${d.date.slice(0, 2)}-${d.date.slice(3, 5)}`);
    const put = (id, v) => { const n = document.getElementById(id); if (n && n.textContent !== v) n.textContent = v; };
    put('committee-date', d.events.length ? (d.date === today ? 'Today' : dayText) : '');
    if (!d.events.length) {
        setIfChanged(list, EmptyState.html({ shape: 'rows', title: 'No committee meetings today', text: 'Meetings are listed here on days committees meet.' }));
    } else {
        if (!list._clamp) { list.innerHTML = ''; ClampList.mount(list, { keep: COMMITTEE_SHOWN }); }
        const entries = d.events.map((e) => ({ key: e.id, html: `
        <button type="button" class="committee-card" data-committee-open="${escapeHtml(e.id)}">
            <span class="committee-when">
                <span class="committee-time">${escapeHtml(e.time)}</span>
                <span class="committee-room">${escapeHtml(e.location)}</span>
            </span>
            <span class="committee-what">
                <span class="committee-title">${escapeHtml(e.title.replace(/^[\s:\u2022]+/, ""))}${(e.status || []).map((t) => `<span class="committee-status">${escapeHtml(t)}</span>`).join("")}</span>
                <span class="committee-name">${committeeChipsHtml(e.committee)}</span>
            </span>
            <span class="bill-chevron gi gi-chev-right" aria-hidden="true"></span>
        </button>` }));
        ListSync.sync(list, entries);
        list._clamp?.refresh();
    }
    const link = document.getElementById('committee-source-link');
    if (link) link.href = 'https://docs.house.gov/Committee/Calendar/ByDay.aspx?DayID=' + d.date.replace(/\//g, '');
    if (globalThis.SourcePop) {
        const dayPart = d.table ? { request: 'GET https://docs.house.gov/Committee/Calendar/ByDay.aspx?DayID=' + d.date.replace(/\//g, ''), html: d.table } : null;
        SourcePop.set(document.getElementById('committee-meetings'), dayPart ? { ...dayPart, at: d.at } : null);
    }
}

// A bill number at the start of a legislation or amendment line ("• H.R. 1031 (Rep. Tenney), ..." or "H.R. 9590 Webster_051 ANS") becomes a bill-number link that opens that bill's window.
const COMMITTEE_BILL_RE = /^(?:•\s*)?(H\.\s?J\.\s?Res\.|H\.\s?Con\.\s?Res\.|H\.\s?Res\.|H\.R\.|S\.\s?J\.\s?Res\.|S\.\s?Con\.\s?Res\.|S\.\s?Res\.|S\.)\s*(\d+)/;
function committeeItemHtml(item, withText) {
    const nice = (t) => t.replace(/_\d\d\.\d\d\.\d{4}$/, '').replace(/_/g, ' ');
    const link = (label) => item.url ? `<a class="ext" href="${escapeHtml(globalThis.BoardUtil.safeHref(item.url))}" target="_blank" rel="noopener">${escapeHtml(label)}</a>` : '';
    const m = COMMITTEE_BILL_RE.exec(item.title || '');
    if (!m) return item.url ? link(nice(item.title)) : escapeHtml(nice(item.title));
    const id = `${m[1].replace(/\s+/g, '')} ${m[2]}`;
    const rest = item.title.slice(m[0].length);
    return `<button type="button" class="bill-open" data-bill-open="${escapeHtml(id)}">${escapeHtml(billLabel(id))}</button>${escapeHtml(nice(rest))}${item.url ? ` ${link(withText || 'Text')}` : ''}`;
}
// A markup's title is the list of bills it takes up, which can run to a paragraph. The window's heading says what it is instead, and the list is in the Text of Legislation section below it.
function committeeHeading(ev, x) {
    const t = ev.title.replace(/^[\s:\u2022]+/, '');
    if (t.length <= 160) return t;
    const leg = x && x !== 'loading' && x !== 'error' ? x.sections.find((s) => /legislation/i.test(s.title)) : null;
    if (leg) return `Markup of ${leg.items.length} measure${leg.items.length === 1 ? '' : 's'}`;
    return t.slice(0, 150).replace(/\s+\S*$/, '') + '\u2026';
}
function committeeModalBodyHtml(ev, x) {
    const dd = ev.date || (_committee && _committee.date);   // an upcoming meeting carries its own date
    const day = dd ? globalThis.BoardUtil.fmtIsoLong(`${dd.slice(6)}-${dd.slice(0, 2)}-${dd.slice(3, 5)}`) : '';
    const head = `
        <h2 class="cm-title" id="cm-title">${escapeHtml(committeeHeading(ev, x))}${(ev.status || []).map((t) => `<span class="committee-status">${escapeHtml(t)}</span>`).join("")}</h2>
        <div class="cm-meta">${committeeParts(ev.committee).sub ? `<span class="cm-meta-sub">${escapeHtml(committeeParts(ev.committee).sub)}</span>` : ''}<span>${escapeHtml(day)}</span><span class="cm-meta-time">${escapeHtml(ev.time)}</span><span class="cm-meta-room">${escapeHtml(ev.location)}</span></div>`;
    if (!x || x === 'loading') {
        const bar = (w, h) => `<i class="bsk" style="width:${w};height:${h}"></i>`;
        return `${head}<div class="cm-loading" role="status" aria-label="Loading the meeting's details">${bar('9rem', '0.8rem')}${[0, 1, 2].map(() => `<div class="cm-load-row">${bar('55%', '1rem')}${bar('80%', '0.8rem')}</div>`).join('')}</div>`;
    }
    if (x === 'error') return `${head}<p class="cm-note">${SourceError.text('details', 'clerk')}</p>`;
    const doc = (i) => i.url ? `<a class="ext" href="${escapeHtml(globalThis.BoardUtil.safeHref(i.url))}" target="_blank" rel="noopener">${escapeHtml(i.title.replace(/_\d\d\.\d\d\.\d{4}$/, '').replace(/_/g, ' '))}</a>` : escapeHtml(i.title.replace(/_\d\d\.\d\d\.\d{4}$/, '').replace(/_/g, ' '));
    const witnesses = x.witnesses.length ? `<h3 class="cm-h">Witnesses <em>${x.witnesses.length}</em></h3><div class="cm-witnesses">${x.witnesses.map((w) => `
        <div class="cm-witness"><div class="cm-witness-name">${escapeHtml(w.name)}</div><div class="cm-witness-role">${escapeHtml(w.role)}</div>
        ${w.docs.length ? `<div class="cm-docs">${w.docs.map(doc).join('')}</div>` : ''}</div>`).join('')}</div>` : '';
    const sections = x.sections.map((s) => {
        const bills = /legislation|amendment/i.test(s.title);
        return `<h3 class="cm-h">${escapeHtml(s.title)} <em>${s.items.length}</em></h3><ul class="cm-list">${s.items.map((i) => `<li>${bills ? committeeItemHtml(i, /amendment/i.test(s.title) ? 'Text' : 'Text') : doc(i)}</li>`).join('')}</ul>`;
    }).join('');
    const empty = !witnesses && !sections ? EmptyState.detail('Nothing posted yet. Witnesses and documents appear here when the committee posts them.') : '';
    return `${head}${witnesses}${sections}${empty}`;
}
let _committeeModal = null;
function closeCommitteeModal() {
    if (!_committeeModal) return;
    const { ov, trap, onKey } = _committeeModal; _committeeModal = null;
    document.removeEventListener('keydown', onKey);
    ov.classList.remove('is-open');
    setTimeout(() => ov.remove(), 220);
    if (trap) trap.release();
}
function openCommitteeModal(id) {
    const ev = (_committee && _committee.events.find((e) => e.id === id)) || _committeeExtra.get(id);
    if (!ev) return;
    closeCommitteeModal();
    const ov = document.createElement('div');
    ov.className = 'tm-picker-overlay cm-overlay';
    ov.innerHTML = `<div class="tm-picker cm-dialog" role="dialog" aria-modal="true" aria-labelledby="cm-title">
        <div class="tm-picker-head"><span class="cm-kicker">${committeeParts(ev.committee).chip}</span><button type="button" class="tm-picker-close" aria-label="Close"></button></div>
        <div class="cm-body"></div>
        <div class="cm-foot"><span class="panel-source">Source: <a href="${escapeHtml(globalThis.BoardUtil.safeHref(ev.url))}" target="_blank" rel="noopener">Committee Repository (House Clerk)</a></span></div>
    </div>`;
    document.body.appendChild(ov);
    const body = ov.querySelector('.cm-body');
    const paint = () => { setIfChanged(body, committeeModalBodyHtml(ev, _committeeDetail[id])); body.setAttribute('aria-busy', String(_committeeDetail[id] === 'loading' || !_committeeDetail[id])); };
    const onKey = (e) => { if (e.key === 'Escape') closeCommitteeModal(); };
    document.addEventListener('keydown', onKey);
    const trap = globalThis.FocusTrap ? globalThis.FocusTrap.activate(ov.querySelector('.tm-picker'), { initial: '.tm-picker-close' }) : null;
    _committeeModal = { ov, trap, onKey };
    ov.querySelector('.tm-picker-close').addEventListener('click', closeCommitteeModal);
    ov.addEventListener('click', (e) => { if (e.target === ov) closeCommitteeModal(); });
    requestAnimationFrame(() => ov.classList.add('is-open'));
    if (!_committeeDetail[id] || _committeeDetail[id] === 'error') {
        _committeeDetail[id] = 'loading';
        paint();
        fetch(`https://api.evanhollander.org/house-floor/api/committee-event?id=${encodeURIComponent(id)}`)
            .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
            .then((d) => { _committeeDetail[id] = d; })
            .catch(() => { _committeeDetail[id] = 'error'; })
            .then(() => { if (_committeeModal && _committeeModal.ov === ov) paint(); });
    } else paint();
}
function loadCommitteeMeetings() {
    let today = eastern(new Date(), { year: 'numeric', month: '2-digit', day: '2-digit' });
    const dayParam = new URLSearchParams(location.search).get('committeeDay');   // ?committeeDay=YYYY-MM-DD: another day's meetings
    if (/^\d{4}-\d{2}-\d{2}$/.test(dayParam || '')) today = `${dayParam.slice(5, 7)}/${dayParam.slice(8, 10)}/${dayParam.slice(0, 4)}`;
    fetch('https://api.evanhollander.org/house-floor/api/committee-meetings?date=' + encodeURIComponent(today))
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then((d) => { _committee = d; renderCommitteeMeetings(); })
        .catch(() => { if (!_committee) setIfChanged(document.getElementById('committee-list'), SourceError.panel('committee meetings', 'docs', 'rows')); });
}
