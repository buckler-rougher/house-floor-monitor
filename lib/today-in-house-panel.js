// The TODAY IN THE HOUSE panel, moved out of app.js (no change to what it does): the adjournment, the next meeting and the votes once the House is out.
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

// The Clerk's "1:30 p.m. on October 13, 2026" in the board's format: "01:30 PM EDT" and "Tuesday, 13 October 2026" (the zone is Eastern, as the House meets, EDT or EST by that date).
// A sentence of a shape the parser does not know is shown as the Clerk wrote it rather than guessed at.
function nextMeetingHtml(next) {
    const raw = decodeHtml(next);
    const p = globalThis.HouseWrapup.parseNext(raw);
    if (!p) return escapeHtml(raw);
    const [y, m, d] = p.day.split('-').map(Number);
    const clock12 = `${(p.hour + 11) % 12 + 1}:${String(p.minute).padStart(2, '0')} ${p.hour >= 12 ? 'PM' : 'AM'}`;
    const zone = new Date(Date.UTC(y, m - 1, d, 17)).toLocaleTimeString('en-US', { timeZone: 'America/New_York', timeZoneName: 'short' }).split(' ').pop();
    return `<span class="today-time">${clock12} ${zone}</span> ${escapeHtml(globalThis.BoardUtil.fmtIsoLong(p.day))}`;
}

// TODAY IN THE HOUSE, once the House is out (the panel is drawn always and shown by CSS only in recess-mode, and only with something to say). All of it
// is the House Clerk's, each from its own file and shown as it was sent:
//   CONVENED, ADJOURNED   the times of the Clerk's own floor entries for the day ("The House convened, ...", the adjournment);
//   NEXT MEETING          the Clerk's sentence from the adjournment entry ("The next meeting is scheduled for 1:30 p.m. on October 13, 2026."), shown in the board's format (nextMeetingHtml: "01:30 PM EDT  Tuesday, 13 October 2026"), or as sent when its shape is not known;
//   VOTES                 the day's roll calls from the Clerk's roll call files: the question, the result, the tally, who did not vote, each party's split.
// The votes come from the Worker's /api/house-rolls (the files are 90 KB each, with every member's vote; it sends only each roll's metadata). Only the
// rolls the Clerk dated to the day the proceedings are for are shown, so looking at an earlier day never shows today's.
let _todayItems = null;
const _rollsByDay = {};   // MM/DD/YYYY -> { at, rolls, loading }
function loadRollsFor(day) {
    const have = _rollsByDay[day];
    if (have && have.loading) return;
    _rollsByDay[day] = { ...have, loading: true };
    fetch('https://api.evanhollander.org/house-floor/api/house-rolls?date=' + encodeURIComponent(day))
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then((d) => { _rollsByDay[day] = { at: Date.now(), rolls: d.rolls || [] }; })
        .catch(() => { _rollsByDay[day] = { at: Date.now(), rolls: (have && have.rolls) || [], failed: true }; })
        .finally(() => renderTodayInHouse());
}
function rollMetadataXml(raw) {
    const doc = new DOMParser().parseFromString(raw, 'text/xml');
    if (!doc.documentElement || doc.querySelector('parsererror')) return raw;
    const lines = [];
    SourcePop.xml.emit(doc.documentElement, 0, lines);
    return lines.join('\n');
}
// The Congressional Record index (lib/crec-index.js, built each morning): each Member's latest remarks on the floor and each day's Daily Digest. One request, shared.
const crecIndex = (() => { let p = null; return () => (p = p || fetch('https://api.evanhollander.org/house-floor/api/crec').then((r) => (r.ok ? r.json() : null)).catch(() => null)); })();
// A day's Daily Digest (its House section) in the "Last sitting day" panel, once the Record has it (it posts the morning after, so a sitting day in progress has none). Added as a last row and
// put back after each redraw of the panel.
function fillRecordRow(body, iso) {
    if (!body || !/^\d{4}-\d{2}-\d{2}$/.test(iso || '') || !globalThis.CrecIndex) return;
    crecIndex().then((idx) => {
        const d = idx && idx.days && idx.days[iso];
        const dig = d && (d.digest || []).find((x) => /House of Representatives$/.test(x[0]));
        if (!dig || body.querySelector('.today-record-row')) return;
        body.insertAdjacentHTML('beforeend', `<div class="today-row today-record-row"><div class="today-label">RECORD</div><div class="today-value"><a class="ext" href="${escapeHtml(globalThis.CrecIndex.granuleUrl(iso, dig[1]))}" target="_blank" rel="noopener">Daily Digest</a> <span class="today-time"><cite>Congressional Record</cite>, vol. ${escapeHtml(String(d.vol || ''))}, no. ${escapeHtml(String(d.no || ''))}</span><div class="rec-item" data-date="${escapeHtml(iso)}" data-id="${escapeHtml(dig[1])}"><button type="button" class="rec-read" data-rec-read aria-expanded="false">Read it here</button><div class="rec-text" hidden></div></div></div></div>`);
        if (globalThis.BillRecord) BillRecord.wire(body.querySelector('.today-record-row'), crecGranule, crecFast);
    });
}

// A granule's text: the day's file the nightly job read (instant), else GPO through the Worker (15 to 30 seconds the first time).
const crecDays = new Map();
// Text already on hand: the day's file the nightly job read. Never GPO.
const crecFast = async (date, id) => {
    if (!crecDays.has(date)) crecDays.set(date, fetch(`https://api.evanhollander.org/house-floor/api/crec-text?date=${encodeURIComponent(date)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    const day = await crecDays.get(date);
    return day && day[id] ? { text: day[id], truncated: false } : null;
};
// A granule's text: on hand, else GPO through the Worker (15 to 30 seconds the first time).
const crecGranule = async (date, id) => (await crecFast(date, id)) || fetch(`https://api.evanhollander.org/house-floor/api/crec-granule?date=${encodeURIComponent(date)}&id=${encodeURIComponent(id)}`).then((r) => (r.ok ? r.json() : null));
function renderTodayInHouse(items) {
    const panel = document.getElementById('today-house');
    const body = document.getElementById('today-house-body');
    if (!panel || !body) return;
    if (items) _todayItems = items;
    items = _todayItems;
    if (!items || !items.length) { panel.classList.remove('has-data'); return; }
    const etDay = (d) => eastern(d, { year: 'numeric', month: '2-digit', day: '2-digit' });
    const day = etDay(proceedingsDateOverride ? new Date(proceedingsDateOverride) : new Date(items[0].pubDate));
    const isToday = day === etDay(new Date());
    const clock = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
    const rows = [];
    const { convened, adjourned } = HouseWrapup.summarize({ items });

    // the votes: asked for only once the panel can be seen, and again every two minutes on a day that is still going
    const cached = _rollsByDay[day];
    if (document.body.classList.contains('recess-mode') && (!cached || (isToday && !cached.loading && Date.now() - cached.at > 120000))) loadRollsFor(day);
    const rolls = (cached && cached.rolls) || [];

    if (convened) rows.push(['CONVENED', `<span class="today-time">${escapeHtml(clock(convened.at))}</span>`]);
    if (rolls.length) {
        const split = (p) => p && (p.yeas || p.nays) ? `${p.yeas}\u2013${p.nays}` : '';
        rows.push([rolls.length === 1 ? 'VOTE' : `${rolls.length} VOTES`, `<div class="today-votes">${rolls.map((r) => {
            const t = r.totals || {};
            const verdict = /^(?:passed|agreed to)/i.test(r.result) ? 'ok' : /^(?:failed|rejected|not agreed)/i.test(r.result) ? 'no' : '';
            const parts = [
                `<span class="yea">${t.yeas ?? 0}</span>\u2013<span class="nay">${t.nays ?? 0}</span>`,
                t.notVoting ? `${t.notVoting} not voting` : '',
                split(r.parties && r.parties.D) ? `Dem ${split(r.parties.D)}` : '', split(r.parties && r.parties.R) ? `Rep ${split(r.parties.R)}` : '', split(r.parties && r.parties.I) ? `Ind ${split(r.parties.I)}` : '',
                r.time ? escapeHtml(r.time) : '',
            ].filter(Boolean).map((x) => `<span class="nb">${x}</span>`).join(' \u00b7 ');   // an item is never broken across lines ("Ind 1-" / "0")
            const what = [r.legis, r.question].filter(Boolean).join(' \u00b7 ');
            return `<div class="today-vote"><span class="today-vote-roll">${escapeHtml(String(r.roll))}</span><span class="today-vote-what">${escapeHtml(what || 'Vote')}</span>`
                + (r.desc ? `<span class="today-vote-desc">${escapeHtml(r.desc)}</span>` : '')
                + `<span class="today-vote-tally">${r.result ? `<span class="today-vote-result ${verdict}">${escapeHtml(r.result)}</span> ` : ''}${parts}</span></div>`;
        }).join('')}</div>`]);
    }
    if (adjourned) {
        rows.push(['ADJOURNED', `<span class="today-time">${escapeHtml(clock(adjourned.at))}</span>`]);
        if (adjourned.next) rows.push(['NEXT MEETING', nextMeetingHtml(adjourned.next)]);
    }

    if (!rows.length) { panel.classList.remove('has-data'); if (globalThis.SourcePop) SourcePop.set(panel, null); return; }
    const put = (id, v) => { const n = document.getElementById(id); if (n && n.textContent !== v) n.textContent = v; };
    put('today-house-label', isToday ? 'TODAY IN THE HOUSE' : 'LAST SITTING DAY');
    put('today-house-date', fmtDate(new Date(proceedingsDateOverride || items[0].pubDate)));
    setIfChanged(body, rows.map(([label, value]) => `<div class="today-row"><div class="today-label">${label}</div><div class="today-value">${value}</div></div>`).join(''));
    panel.classList.add('has-data');
    fillRecordRow(body, `${day.slice(6)}-${day.slice(0, 2)}-${day.slice(3, 5)}`);

    // The source link's popover: the Clerk's entries the times and the next meeting were read from, then each roll's own metadata, as the Clerk wrote it.
    if (globalThis.SourcePop) {
        const parts = [];
        const entries = [convened, adjourned].filter(Boolean).map((x) => clerkEntry(x.entry));
        if (entries.length) parts.push({
            request: 'GET https://clerk.house.gov/FloorSummary/ViewFloorActions?date=' + day,
            note: 'The Clerk\'s entries the times and the next meeting are read from.',
            json: { entries },
        });
        for (const r of rolls) parts.push({
            request: `GET https://clerk.house.gov/evs/${day.slice(6)}/roll${String(r.roll).padStart(3, '0')}.xml`,
            note: 'The roll call\'s metadata. The member-by-member votes that follow it in the file, and the table headers, are left out.',
            xml: rollMetadataXml(r.metadata),
        });
        SourcePop.set(panel, parts.length ? { parts } : null);
    }
}

document.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const billOpen = t.closest('[data-bill-open]');
    if (billOpen) { openBillModal(billOpen.dataset.billOpen); return; }
    const cm = t.closest('[data-committee-open]');
    if (cm) { openCommitteeModal(cm.dataset.committeeOpen); return; }
    const sortBtn = t.closest('[data-dp-sort]');
    if (sortBtn) { const next = Segmented.next('sort', _dischargeSort, sortBtn.dataset.dpSort); if (next !== _dischargeSort) { _dischargeSort = next; const l = document.getElementById('discharge-list'); l?._dp?.doneClamp.close(); l?._dp?.openClamp.close(); renderDischargePetitions(); } }
    const sig = t.closest('[data-dp-signers]');
    if (sig) openDischargeSigners(sig.dataset.dpSigners, sig.dataset.dpNumber, sig);
});
