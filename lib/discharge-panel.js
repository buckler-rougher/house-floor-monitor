// The DISCHARGE PETITIONS panel, moved out of app.js (no change to what it does): the list, the standing of each petition, and the signers window.
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

// DISCHARGE PETITIONS: the House Clerk's list for this Congress, each with the number of signatures it has against the 218 it needs, through the Worker's
// /api/discharge-petitions. The ones that reached 218 are pinned on top in green; the open ones are bars below, in the order picked (closest to 218,
// newest petition, most recent signature). The count of a petition is the rows of its own signature table at the Clerk, and the button on each opens that
// table (/api/discharge-petition). After the 218th signature the motion goes on the Discharge Calendar; it can be called up once seven legislative days
// have passed, when a signer gives notice and the Speaker must schedule it within two legislative days (House Rule XV, clause 2; CRS R45920 v5, Feb 2026). The Clerk does not say whether that happened, so a petition at 218 shows
// where its resolution stands on Congress.gov, in that site's words.
// (a list that keeps what has not changed and animates what does: lib/list-sync.js)
const reconcileList = (list, entries) => ListSync.sync(list, entries);
let _discharge = null;
let _dischargeSort = 'close';
let _dischargeCal = null;   // /api/discharge-calendar: the motions on the Discharge Calendar and the legislative days each has waited
const DISCHARGE_WAIT_DAYS = 7;
const DISCHARGE_SHOWN = 3;        // open petitions shown whole before the fade
const DISCHARGE_DONE_SHOWN = 1;   // the same for the ones at 218, in the grouped sort
const DISCHARGE_MIXED_SHOWN = 4;  // all of them, in the other sorts
function dischargeParts(p) {
    // "Providing for consideration of the bill (H.R. 1589) to authorize ..." -> the bill, and what it does
    const m = (p.description || '').match(/\(([^)]*\d[^)]*)\)\s*(.*)$/);
    const what = m && m[2] ? m[2].replace(/,\s*and for other purposes\.?$/i, '').replace(/\.$/, '') : (p.description || '');
    return { bill: m ? m[1].replace(/\s+/g, ' ') : (p.billNumber || ''), what: what.charAt(0).toUpperCase() + what.slice(1) };
}
function dischargeDateKey(d) { return d ? d.slice(6) + d.slice(0, 2) + d.slice(3, 5) : ''; }
function dischargeDate(d) { return d ? globalThis.BoardUtil.fmtIso(d.slice(6) + '-' + d.slice(0, 2) + '-' + d.slice(3, 5)) : ''; }
// Where a petition at 218 stands on the Discharge Calendar (the House Calendars' own list): waiting out seven legislative days, eligible, or off it.
// null when the calendar could not be read (nothing is claimed then).
// A signer's announcement of the motion (the Clerk's "notified the House of his intent to offer a motion to discharge ... of H. Res. N"): the Chair then entertains it within
// two legislative days, so while that holds it is what the petition stands at, whatever the Discharge Calendar says.
function dischargeAnnounced(p) {
    if (!_privileged) return null;
    const ids = [p.billNumber].filter(Boolean).map((x) => x.replace(/\s+/g, ''));
    return _privileged.notices.find((n) => n.kind === 'discharge' && (n.state === 'noticed' || n.state === 'due') && ids.includes(String(n.bill).replace(/\s+/g, ''))) || null;
}
function dischargeStanding(p) {
    if (_discharge && p.signatures >= _discharge.needed) {
        const ann = dischargeAnnounced(p);
        if (ann) {
            const day = new Date(ann.noticeAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/New_York' });
            return { kind: 'eligible', badge: 'waiting', running: true, label: 'Notice given', detail: `motion noticed ${day} by Mr. ${ann.member}` };
        }
    }
    if (!_dischargeCal || p.signatures < _discharge.needed) return null;
    const m = _dischargeCal.pending.find((x) => x.number === p.number);
    if (m) {
        if (m.elapsed == null) return { kind: 'listed', label: 'On the Discharge Calendar' };
        return m.elapsed >= DISCHARGE_WAIT_DAYS
            ? { kind: 'eligible', label: 'Eligible for action', detail: `${m.elapsed} legislative days on the calendar` }
            : { kind: 'waiting', label: `${m.elapsed} of ${DISCHARGE_WAIT_DAYS} legislative days`, detail: 'on the Discharge Calendar' };
    }
    // reached 218 on the newest calendar's day or after: not entered yet. Earlier and not listed: the House has dealt with it.
    return dischargeDateKey(p.lastSigned) >= _dischargeCal.date.replace(/-/g, '')
        ? { kind: 'entering', label: 'Just reached 218', detail: 'not on the calendar yet' }
        : { kind: 'off', label: 'Off the Discharge Calendar' };
}
const DISCHARGE_STANDING_RANK = { eligible: 0, waiting: 1, listed: 1, entering: 2, off: 3 };
function dischargeSorted(list) {
    const by = {
        close: (a, b) => (b.signatures >= _discharge.needed) - (a.signatures >= _discharge.needed)
            || ((DISCHARGE_STANDING_RANK[dischargeStanding(a)?.kind] ?? 3) - (DISCHARGE_STANDING_RANK[dischargeStanding(b)?.kind] ?? 3))
            || b.signatures - a.signatures || b.number - a.number,
        new: (a, b) => b.number - a.number,
        recent: (a, b) => dischargeDateKey(b.lastSigned).localeCompare(dischargeDateKey(a.lastSigned)) || b.number - a.number,
    }[_dischargeSort] || ((a, b) => b.number - a.number);
    return [...list].sort(by);
}
function dischargeSponsorHtml(p, role = 'Sponsor') {
    const seat = p.sponsorSeat;
    const party = seat ? (/^R/i.test(seat.party) ? 'R' : /^D/i.test(seat.party) ? 'D' : 'I') : null;
    const cls = party === 'R' ? 'republican' : party === 'D' ? 'democrat' : 'independent';
    const loc = seat ? seat.state + (/^\d+$/.test(seat.district || '') ? '-' + String(seat.district).padStart(2, '0') : '') : '';
    const photo = p.sponsorId ? buildBioguidePhotoUrl(p.sponsorId) : null;
    return `<div class="absentee-member dp-sponsor"${p.sponsorId ? ` data-open-member="${escapeHtml(p.sponsorId)}"` : ''} title="${role}">
        <div class="absentee-photo-wrap"><div class="absentee-photo-placeholder">${MEMBER_PHOTO_PLACEHOLDER}</div>${photo ? `<img class="absentee-photo" src="${escapeHtml(photo)}" alt="" loading="lazy" data-img="fade">` : ''}</div>
        <div class="absentee-meta"><span class="absentee-name">${escapeHtml(p.sponsor)}</span>${party ? `<span class="absentee-party-tag ${cls}">${party}</span>` : ''}${loc ? `<span class="absentee-state">${escapeHtml(loc)}</span>` : ''}<span class="dp-role">${role}</span></div>
    </div>`;
}
// The two legislative days a notice has, as two small segments that fill as days pass (a day the House met, pro forma days included).
function daysTracker(days) {
    const d = Math.max(0, Math.min(2, Number(days) || 0));
    return `<span class="dp-days" role="img" aria-label="${d} of 2 legislative days"><i${d >= 1 ? ' class="on"' : ''}></i><i${d >= 2 ? ' class="on"' : ''}></i></span>`;
}
// One petition's card. Top level because an announced motion is drawn in the active group above the petitions as well as here.
function dischargeItem(p) {
    const need = _discharge.needed;
    const bar = (p) => {
        const pct = Math.min(100, Math.round(1000 * p.signatures / need) / 10);
        const state = p.signatures >= need ? 'done' : p.signatures >= need - 5 ? 'close' : '';
        return `<div class="dp-bar ${state}" role="progressbar" aria-valuemin="0" aria-valuemax="${need}" aria-valuenow="${p.signatures}" aria-label="${p.signatures} of ${need} signatures"><span style="width:${pct}%"></span></div>`;
    };
    // a bill or a resolution opens its modal here (data-bill-open), it does not leave the board
    const billBtn = (id) => id ? `<button type="button" class="bill-open" data-bill-open="${escapeHtml(id)}">${escapeHtml(billLabel(id))}</button>` : '';
    const item = (p) => {
        const { bill, what } = dischargeParts(p);
        const isDone = p.signatures >= need;
        const more = need - p.signatures;
        const url = p.id ? `https://clerk.house.gov/DischargePetition/${p.id}` : 'https://clerk.house.gov/DischargePetition';
        const hasRule = p.billNumber && p.billNumber.replace(/\s+/g, '') !== bill.replace(/\s+/g, '');
        const standing = isDone ? dischargeStanding(p) : null;
        const ann = isDone ? dischargeAnnounced(p) : null;   // the motion's two legislative days are running
        return `
        <div class="dp-item${isDone ? ' is-done' : ''}${standing && standing.kind === 'eligible' ? ' is-eligible' : ''}${standing && standing.kind === 'off' ? ' is-off' : ''}">
            <div class="dp-top">
                <span class="dp-id"><span class="dp-chip">No. ${p.number}</span>${billBtn(bill)}${hasRule ? `<span class="dp-rule">rule ${billBtn(p.billNumber)}</span>` : ''}</span>
                ${ann ? `<span class="dp-count-col"><span class="dp-count"><b>${ann.days}</b> of 2 legislative days</span>${daysTracker(ann.days)}</span>`
                    : `<span class="dp-count">${isDone ? `<span class="dp-check gi gi-check" aria-hidden="true"></span> ` : ''}<b>${p.signatures}</b> of ${need}</span>`}
            </div>
            <div class="dp-what">${escapeHtml(what)}</div>
            ${ann ? `<div class="dp-barrow">${bar(p)}<span class="dp-count"><span class="dp-check gi gi-check" aria-hidden="true"></span> <b>${p.signatures}</b> of ${need}</span></div>` : bar(p)}
            <div class="dp-meta">
                ${isDone ? `<span class="dp-need is-done">Reached ${need}${p.lastSigned ? ` on ${escapeHtml(dischargeDate(p.lastSigned))}` : ''}</span>${standing ? `${standing.running ? '<span class="dp-clock gi gi-clock" aria-hidden="true"></span>' : ''}<span class="dp-standing is-${standing.badge || standing.kind}">${escapeHtml(standing.label)}</span>${standing.detail ? `<span>${escapeHtml(standing.detail)}</span>` : ''}` : ''}`
                    : `<span class="dp-need${more <= 5 ? ' is-close' : ''}">${more === 1 ? '1 more signature' : `${more} more signatures`}</span>`}
                ${p.petitionDate ? `<span>filed ${escapeHtml(p.petitionDate.replace(/(\d+)(st|nd|rd|th)/, '$1'))}</span>` : ''}
                ${!isDone && p.lastSigned ? `<span>last signed ${escapeHtml(dischargeDate(p.lastSigned))}</span>` : ''}
                <a class="ext" href="${escapeHtml(globalThis.BoardUtil.safeHref(url))}" target="_blank" rel="noopener">View petition</a>
            </div>
            ${isDone && p.action ? `<div class="dp-action"><span title="From Congress.gov">Latest action${p.action.date ? `, ${escapeHtml(dischargeDate(p.action.date.slice(5, 7) + '/' + p.action.date.slice(8, 10) + '/' + p.action.date.slice(0, 4)))}` : ''}:</span> ${escapeHtml(p.action.text)}</div>` : ''}
            <div class="dp-people">
                ${p.sponsor ? dischargeSponsorHtml(p) : ''}
                ${p.id ? `<button type="button" class="dp-signers-btn" data-dp-signers="${escapeHtml(p.id)}" data-dp-number="${p.number}">Signers (${p.signatures})</button>` : ''}
            </div>
        </div>`;
    };
    return item(p);
}
function renderDischargePetitions() {
    const list = document.getElementById('discharge-list');
    if (!list || !_discharge) return;
    const need = _discharge.needed;
    // a petition whose motion a signer has announced is in the active group above (renderPrivileged), not in these lists
    const all = _discharge.petitions.filter((p) => p.signatures != null && !(p.signatures >= need && dischargeAnnounced(p)));
    const open = dischargeSorted(all.filter((p) => p.signatures < need));
    const done = dischargeSorted(all.filter((p) => p.signatures >= need));
    const put = (id, v) => { const n = document.getElementById(id); if (n && n.textContent !== v) n.textContent = v; };
    put('discharge-summary', `${open.length} open`);
    document.querySelectorAll('#dp-sort [data-dp-sort]').forEach((b) => { const on = b.dataset.dpSort === _dischargeSort; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    const item = dischargeItem;
    const entries = [];
    const card = (p) => ({ key: p.id || 'n' + p.number, html: item(p) });
    // two clipped lists, made once: the petitions at 218 (with their label above) and the rest. Each shows its first petitions whole and the top of the next under a fade,
    // with a + to open it (lib/clamp-list.js). Closest to 218 puts the finished ones in the first; the other sorts mix them all into the second, finished ones green.
    if (!list._dp) {
        list.innerHTML = '';
        const block = document.createElement('div');
        block.id = 'dp-done-block';
        block.innerHTML = '<div class="dp-group-head" id="dp-done-head"></div>';
        const doneRegion = document.createElement('div'); doneRegion.className = 'dp-region'; doneRegion.id = 'dp-done';
        block.append(doneRegion);
        const openBlock = document.createElement('div');
        openBlock.id = 'dp-open-block';
        openBlock.innerHTML = '<div class="dp-group-head" id="dp-open-head" hidden></div>';
        const openRegion = document.createElement('div'); openRegion.className = 'dp-region'; openRegion.id = 'dp-open';
        openBlock.append(openRegion);
        list.append(block, openBlock);
        list._dp = { block, doneRegion, openRegion, doneClamp: ClampList.mount(doneRegion, { keep: DISCHARGE_DONE_SHOWN }), openClamp: ClampList.mount(openRegion, { keep: () => (_dischargeSort === 'close' ? DISCHARGE_SHOWN : DISCHARGE_MIXED_SHOWN) }) };
    }
    const dp = list._dp;
    const grouped = _dischargeSort === 'close' && done.length > 0;
    dp.block.hidden = !grouped;
    // the same shape as the open group's label below: a count, and for the ones at 218 how many are eligible for action now (only said when the Discharge Calendar has been read:
    // without it eligibility is not known, and a "0" would claim it is)
    const eligibleNow = _dischargeCal ? done.filter((p) => { const s = dischargeStanding(p); return s && s.kind === 'eligible'; }).length : null;
    document.getElementById('dp-done-head').textContent = `Reached ${need} \u00b7 ${done.length}` + (eligibleNow == null ? '' : ` \u00b7 ${eligibleNow} eligible`);
    // when the ones at 218 have their own label, the rest has one too (the other sorts are one list and have none)
    const openHead = document.getElementById('dp-open-head');
    openHead.hidden = !grouped;
    openHead.textContent = `Open \u00b7 ${open.length}`;
    ListSync.sync(dp.doneRegion, grouped ? done.map(card) : []);
    const rest = grouped ? open : dischargeSorted(all);
    ListSync.sync(dp.openRegion, rest.length ? rest.map(card) : [{ key: 'none', html: EmptyState.html({ shape: 'doc', title: 'No open petitions', text: 'A discharge petition appears here from its first signature.' }) }]);
    dp.doneClamp.refresh(); dp.openClamp.refresh();
    renderPrivileged();
    if (globalThis.SourcePop) {
        // the Clerk's own list entries (tidied, see lib/discharge-petitions.js), each with where its signature count comes from
        const html = `<!-- GET https://clerk.house.gov/DischargePetition/DischargePetitions?CongressNum=${_discharge.congress}: ${_discharge.total} petitions, ${open.length} still open. The number of signatures of each is the number of rows in the signature table on its own page. -->\n`
            + [...open, ...done].map((p) => `<!-- ${p.signatures} signatures: GET https://clerk.house.gov/DischargePetition/${p.id} -->\n${p.block}`).join('\n');
        const listPart = { request: `GET https://clerk.house.gov/DischargePetition/DischargePetitions?CongressNum=${_discharge.congress}`, html };
        const calPart = _dischargeCal && _dischargeCal.table ? [{ request: `GET ${_dischargeCal.source}`, html: `<pre>${escapeHtml(_dischargeCal.table)}</pre>` }] : [];
        SourcePop.set(document.getElementById('discharge-petitions'), calPart.length ? { parts: [listPart, ...calPart], at: _discharge.at } : { ...listPart, at: _discharge.at });
    }
}

function loadDischargeCalendar() {
    fetch('https://api.evanhollander.org/house-floor/api/discharge-calendar')
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then((d) => { _dischargeCal = d; if (_discharge) renderDischargePetitions(); })
        .catch(() => { /* no standing is shown without it */ });
}
function loadDischargePetitions() {
    fetch('https://api.evanhollander.org/house-floor/api/discharge-petitions')
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then((d) => { _discharge = d; renderDischargePetitions(); restoreDischargeSigners(); })
        .catch(() => { if (!_discharge) setIfChanged(document.getElementById('discharge-list'), SourceError.panel('discharge petitions', 'clerk', 'doc')); });
}

// Everyone who signed one petition, in a window: searchable, by party, newest signers first or in the order signed.
let _dpModalReturn = null;
// the open signers window is in the address (?signers=<petition id>), so a reload opens it again once the petitions are known
function setDischargeParam(id) {
    try { const u = new URL(location.href); if (id) u.searchParams.set('signers', id); else u.searchParams.delete('signers'); history.replaceState(history.state, '', u); } catch { /* none */ }
}
let _signersRestored = false;
function restoreDischargeSigners() {
    if (_signersRestored || !_discharge) return;
    let id; try { id = new URL(location.href).searchParams.get('signers'); } catch { id = null; }
    _signersRestored = true;
    const p = id && (_discharge.petitions || []).find((x) => String(x.id) === id);
    if (p) openDischargeSigners(p.id, p.number, null);
}
let _dpTrap = null;
function closeDischargeSigners() {
    const o = document.getElementById('dp-modal-overlay');
    if (o) {
        o.id = '';   // a new one may open while this one leaves
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) o.remove();
        else { o.classList.add('is-closing'); setTimeout(() => o.remove(), 220); }
    }
    if (_dpTrap) { _dpTrap.release(false); _dpTrap = null; }
    document.removeEventListener('keydown', dischargeModalKey);
    setDischargeParam(null);
    if (_dpModalReturn && document.contains(_dpModalReturn)) _dpModalReturn.focus();
    _dpModalReturn = null;
}
function dischargeModalKey(e) { if (e.key === 'Escape') closeDischargeSigners(); }
function openDischargeSigners(id, number, trigger) {
    closeDischargeSigners();
    setDischargeParam(id);
    _dpModalReturn = trigger || null;
    const o = document.createElement('div');
    o.id = 'dp-modal-overlay';
    o.className = 'dp-modal-overlay';
    o.innerHTML = `<div class="dp-modal" role="dialog" aria-modal="true" aria-label="Signers of discharge petition ${number}">
        <div class="dp-modal-head"><span class="dp-modal-title">Discharge Petition No. ${number} <span class="dp-modal-count" id="dp-modal-count"></span><button type="button" class="dp-modal-toggle" id="dp-modal-unsigned" aria-pressed="false" disabled title="Show the members who have not signed">Not signed</button></span><button type="button" class="dp-modal-close" id="dp-modal-close" aria-label="Close">✕</button></div>
        <div class="dp-modal-tools">
            <input type="search" id="dp-modal-search" class="dp-modal-search" aria-label="Search signers by name or state" autocomplete="off">
            <div class="bills-sort-bar dp-modal-sort">
                <span class="bills-sort-label">PARTY</span>
                <div class="bills-sort-switcher" id="dp-modal-filters">
                    <button type="button" class="bills-sort-btn active" data-party="">All</button>
                    <button type="button" class="bills-sort-btn" data-party="D">D</button>
                    <button type="button" class="bills-sort-btn" data-party="R">R</button>
                    <button type="button" class="bills-sort-btn" data-party="I">I</button>
                </div>
            </div>
            <button type="button" class="dp-modal-order" id="dp-modal-order" aria-label="Newest first" title="Newest first"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 3v10M4 9l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        </div>
        <div class="dp-modal-list" id="dp-modal-list"><div class="loading-indicator" role="status" aria-label="Loading signers"><i></i><i></i><i></i></div></div>
        <div class="dp-modal-foot dp-modal-source">Source: <a href="https://clerk.house.gov/DischargePetition/${escapeHtml(id)}" target="_blank" rel="noopener">Discharge Petition ${number} (House Clerk)</a></div>
    </div>`;
    document.body.appendChild(o);
    document.addEventListener('keydown', dischargeModalKey);
    o.addEventListener('click', (e) => { if (e.target === o) closeDischargeSigners(); });
    document.getElementById('dp-modal-close').addEventListener('click', closeDischargeSigners);
    document.getElementById('dp-modal-close').focus();
    if (window.FocusTrap) _dpTrap = window.FocusTrap.activate(o.querySelector('.dp-modal'), { initial: '#dp-modal-close' });   // Tab stays inside; focus goes back to the trigger below
    if (!trigger) QuietFocus(o);   // reopened by a reload: focused as after a click, not lit
    let signers = [], party = '', order = 'new', unsigned = false, absent = [];   // absent: the members who have not signed, from the Clerk's roster
    const letter = (p) => /^R/i.test(p) ? 'R' : /^D/i.test(p) ? 'D' : 'I';
    const draw = () => {
        const q = document.getElementById('dp-modal-search').value.trim().toLowerCase();
        const pool = unsigned ? absent : signers;
        const rows = pool.filter((s) => (!party || letter(s.party) === party) && (!q || `${s.name} ${s.state} ${s.stateName}`.toLowerCase().includes(q)));
        // signed: by the order they signed (n), newest first unless flipped; not signed: by surname
        if (!unsigned) rows.sort((a, b) => (order === 'new' ? b.n - a.n : a.n - b.n));
        const word = unsigned ? 'not signed' : `signer${pool.length === 1 ? '' : 's'}`;
        document.getElementById('dp-modal-count').textContent = `${rows.length === pool.length ? pool.length : rows.length + ' of ' + pool.length} ${word}`;
        const entries = rows.map((s) => {
            const l = letter(s.party), cls = l === 'R' ? 'republican' : l === 'D' ? 'democrat' : 'independent';
            const loc = s.state + (/^\d+$/.test(s.district) ? '-' + s.district.padStart(2, '0') : '');
            const photo = s.id ? buildBioguidePhotoUrl(s.id) : null;
            return { key: unsigned ? 'u' + s.id : String(s.n), html: `<div class="absentee-member dp-signer"${s.id ? ` data-open-member="${escapeHtml(s.id)}"` : ''}>
                <span class="dp-signer-n">${unsigned ? '' : s.n}</span>
                <div class="absentee-photo-wrap"><div class="absentee-photo-placeholder">${MEMBER_PHOTO_PLACEHOLDER}</div>${photo ? `<img class="absentee-photo" src="${escapeHtml(photo)}" alt="" loading="lazy" data-img="fade">` : ''}</div>
                <div class="absentee-meta"><span class="absentee-name">${escapeHtml(s.name)}</span><span class="absentee-party-tag ${cls}">${l}</span><span class="absentee-state">${escapeHtml(loc)}</span></div>
                <span class="dp-signer-date">${unsigned ? '' : escapeHtml(dischargeDate(s.date))}</span>
            </div>` };
        });
        if (!entries.length) entries.push({ key: 'none', html: q ? EmptyState.filtered({ shape: 'people', noun: 'signers', term: `\u201c${document.getElementById('dp-modal-search').value.trim()}\u201d`, attrs: 'data-clear-signer-search', label: 'Clear search' }) : EmptyState.html({ shape: 'people', title: 'No signers in this view', text: 'Try the other party, or the other list.' }) });
        reconcileList(document.getElementById('dp-modal-list'), entries);
    };
    const searchField = SearchField.mount(document.getElementById('dp-modal-search'), { fields: ['Name', 'State'] });
    // examples out of the list being searched: the signers, or the members who have not signed
    const syncExamples = () => { const pool = unsigned ? absent : signers; searchField?.setExamples([...pool.map((s) => s.name), ...pool.map((s) => s.stateName || s.state)]); };
    document.getElementById('dp-modal-search').addEventListener('input', draw);
    document.getElementById('dp-modal-list').addEventListener('click', (e) => { if (!e.target.closest('[data-clear-signer-search]')) return; const inp = document.getElementById('dp-modal-search'); inp.value = ''; inp.dispatchEvent(new Event('input')); inp.focus(); });
    document.getElementById('dp-modal-order').addEventListener('click', (e) => {
        order = order === 'new' ? 'old' : 'new';
        const t = order === 'new' ? 'Newest first' : 'Oldest first';
        e.currentTarget.classList.toggle('is-up', order === 'old');
        e.currentTarget.title = t; e.currentTarget.setAttribute('aria-label', t);
        draw();
    });
    // Who has NOT signed: every sitting member of the Clerk's roster whose bioguide id is not among the signers
    const toggle = document.getElementById('dp-modal-unsigned');
    toggle.addEventListener('click', async () => {
        unsigned = !unsigned;
        toggle.classList.toggle('active', unsigned);
        toggle.setAttribute('aria-pressed', String(unsigned));
        document.getElementById('dp-modal-order').hidden = unsigned;
        if (unsigned && !absent.length) {
            try {
                const doc = new DOMParser().parseFromString(await getMemberXml(), 'text/xml');
                const have = new Set(signers.map((x) => x.id));
                absent = [...doc.querySelectorAll('member')].map(memberMatchFromElement)
                    .filter((m) => m.bioguideId && m.lastName && !have.has(m.bioguideId) && !['DC', 'PR', 'GU', 'VI', 'AS', 'MP'].includes(m.state))   // Delegates and the Resident Commissioner cannot sign
                    .map((m) => ({ id: m.bioguideId, name: m.fullName, last: m.lastName, state: m.state, stateName: '', district: m.district, party: m.party }))
                    .sort((a, b) => a.last.localeCompare(b.last) || a.name.localeCompare(b.name));
            } catch { unsigned = false; toggle.classList.remove('active'); toggle.setAttribute('aria-pressed', 'false'); document.getElementById('dp-modal-order').hidden = false; }
        }
        syncExamples();
        draw();
    });
    document.getElementById('dp-modal-filters').addEventListener('click', (e) => {
        const b = e.target.closest('[data-party]'); if (!b) return;
        party = Segmented.next('filter', party, b.dataset.party, '');   // a filter: the option on again goes back to All
        document.querySelectorAll('#dp-modal-filters [data-party]').forEach((x) => x.classList.toggle('active', x.dataset.party === party));
        draw();
    });
    // The window opens first, with its dots; the request starts after that has been painted, and the names are drawn once the opening has finished and fade in, so
    // an answer that is already in the browser's cache does not arrive in the middle of the opening and turn it into a flash.
    const opened = performance.now();
    const load = () => fetch(`https://api.evanhollander.org/house-floor/api/discharge-petition?id=${encodeURIComponent(id)}`)
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then((d) => new Promise((res) => setTimeout(() => res(d), Math.max(0, 300 - (performance.now() - opened)))))
        .then((d) => {
            if (!document.contains(o)) return;
            signers = d.signers || [];
            document.getElementById('dp-modal-unsigned').disabled = false;
            document.getElementById('dp-modal-list')?.classList.add('is-filled');
            draw();
            // examples out of the list itself: signers' names and the states they come from
            syncExamples();
            if (globalThis.SourcePop) SourcePop.set(o, { request: `GET https://clerk.house.gov/DischargePetition/${id}`, html: `<!-- ${d.count} signers: the signature table of the petition's page -->\n${d.rows || ''}`, at: d.at });
        })
        .catch(() => { const l = document.getElementById('dp-modal-list'); if (l) l.innerHTML = `${SourceError.panel('signers', 'clerk', 'people')}`; });
    requestAnimationFrame(() => requestAnimationFrame(load));
}
