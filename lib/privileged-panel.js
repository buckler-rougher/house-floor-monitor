// The PRIVILEGED RESOLUTIONS notices, moved out of app.js (no change to what it does). They are drawn inside the Discharge Petitions panel.
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

// PRIVILEGED RESOLUTIONS a Member has given notice of: the Worker's /api/privileged-resolutions reads the Clerk's floor record of the last ten days
// (lib/privileged-notices.js) and says, for each notice, how many legislative days have passed and whether the resolution was called up. They sit above the
// petitions while one is pending or was decided in the last few days, and the panel shows only its petitions when there is nothing to show.
let _privileged = null;
const PRIVILEGED_KEEP_DAYS = 4;   // a decided or lapsed notice stays this many calendar days
const PRIVILEGED_STANDING = {
    noticed: { cls: 'waiting', label: (n) => `${n.days} of 2 legislative days` },
    due: { cls: 'eligible', label: () => 'Due: second legislative day' },
    considered: { cls: 'eligible', label: () => 'Called up' },
    lapsed: { cls: 'off', label: () => 'Notice lapsed' },
    resolved: { cls: 'off', label: (n) => n.outcome },
};
function privilegedShown() {
    if (!_privileged) return [];
    const now = Date.now();
    return _privileged.notices.filter((n) => n.kind !== 'discharge').filter((n) => {
        if (n.state === 'noticed' || n.state === 'due' || n.state === 'considered') return true;
        return now - new Date(n.noticeAt).getTime() < PRIVILEGED_KEEP_DAYS * 86400000;
    });
}
// The Member a notice names ("Massie", "Green of Texas", "Smith (TX)"): the exact surname, and only if it lands on one Member (a near match would show the wrong face), from the
// same roster the live privilege panel reads. `member` is the Member's name in the shape dischargeSponsorHtml reads.
async function privilegeNoticeMember(raw) {
    const paren = String(raw).match(/^(.*?)\s*\(([A-Z]{2})\)$/);
    const ofState = String(raw).match(/^(.*?)\s+of\s+(.+)$/i);
    const surname = (paren ? paren[1] : ofState ? ofState[1] : String(raw)).trim();
    const state = paren ? paren[2] : ofState ? (STATE_NAME_TO_ABBR[ofState[2].trim()] || '') : '';
    if (!surname) return null;
    try {
        const doc = parseMemberDataXml(await getMemberDataXml());
        const hits = [];
        for (const m of doc.querySelectorAll('member')) {
            const last = m.querySelector('lastname'), first = m.querySelector('firstname'), id = m.querySelector('bioguideID');
            if (!last || !first || !id) continue;
            // the Clerk may give the whole name ("Al Green (TX)"): the Member's surname closes it, and what comes before has to open their first name
            const sur = last.textContent.trim().toLowerCase(), fn = first.textContent.trim().toLowerCase();
            const full = surname.toLowerCase();
            if (full !== sur) {
                if (!full.endsWith(' ' + sur)) continue;
                const lead = full.slice(0, full.length - sur.length).trim();
                if (!(fn.startsWith(lead) || lead.startsWith(fn))) continue;
            }
            const st = (m.querySelector('state')?.getAttribute('postal-code') || '').toUpperCase();
            if (state && st !== state) continue;
            hits.push({ sponsor: `${first.textContent.trim()} ${last.textContent.trim()}`, sponsorId: id.textContent.trim(), sponsorSeat: { party: m.querySelector('party')?.textContent.trim() || '', state: st, district: m.querySelector('district')?.textContent.trim() || '' } });
        }
        return hits.length === 1 ? hits[0] : null;
    } catch { return null; }
}
function renderPrivileged() {
    const block = document.getElementById('privileged-block');
    const list = document.getElementById('privileged-list');
    if (!block || !list) return;
    const shown = privilegedShown();
    const isActive = (n) => n.state === 'noticed' || n.state === 'due' || n.state === 'considered';
    const when = (iso) => new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/New_York' });
    const card = (n) => {
        const st = PRIVILEGED_STANDING[n.state];
        const live = isActive(n);
        const what = n.title || 'Privileged resolution';
        const running = n.state === 'noticed' || n.state === 'due';
        const who = n.seat ? dischargeSponsorHtml(n.seat, 'Gave notice') : `<span class="dp-sponsor-name">Mr. ${escapeHtml(n.member)}</span>`;
        // the rule the notice rests on, when the Clerk's sentence names one: a chip that opens it
        const cited = globalThis.RuleModal ? globalThis.RuleModal.firstCitation(n.text) : null;
        const ruleChip = cited ? `<span>${globalThis.RuleModal.button(cited)}</span>` : '';
        return {
            key: n.noticeAt, at: n.noticeAt,
            html: `
        <div class="dp-item pr-item${live ? ' is-eligible' : ''}">
            <div class="dp-top">
                <span class="dp-id"><span class="dp-chip">Notice</span>${n.id ? `<button type="button" class="bill-open" data-bill-open="${escapeHtml(n.id.replace(/^H\.\s?Res\./i, 'H.Res.'))}">${escapeHtml(billLabel(n.id))}</button>` : ''}</span>
                <span class="dp-count-col"><span class="dp-count"><b>${n.days}</b> of 2 legislative days</span>${daysTracker(n.days)}</span>
            </div>
            <div class="dp-what">${escapeHtml(what)}</div>
            <div class="dp-meta">
                ${running ? '<span class="dp-clock gi gi-clock" aria-hidden="true"></span>' : ''}<span class="dp-standing is-${st.cls}">${escapeHtml(n.state === 'noticed' ? 'Notice given' : st.label(n))}</span>
                <span>noticed ${escapeHtml(when(n.noticeAt))}</span>
                ${ruleChip}
                <a class="ext" href="https://clerk.house.gov/FloorSummary/ViewFloorActions?date=${escapeHtml(encodeURIComponent(new Date(n.noticeAt).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', timeZone: 'America/New_York' })))}" target="_blank" rel="noopener">Floor record</a>
            </div>
            <div class="dp-people">${who}</div>
        </div>`,
        };
    };
    // ACTIVE: a clock is running on it (or it is on the floor now): privileged resolutions and the petitions whose motion a signer has announced, newest first
    const activePetitions = _discharge ? _discharge.petitions.filter((p) => p.signatures != null && p.signatures >= _discharge.needed).map((p) => ({ p, ann: dischargeAnnounced(p) })).filter((x) => x.ann) : [];
    const active = [...shown.filter(isActive).map(card), ...activePetitions.map(({ p, ann }) => ({ key: 'p' + p.number, at: ann.noticeAt, html: dischargeItem(p) }))]
        .sort((x, y) => String(y.at).localeCompare(String(x.at)));
    const decided = shown.filter((n) => !isActive(n)).map(card);
    block.hidden = !active.length && !decided.length;
    document.getElementById('dp-petitions-head').hidden = block.hidden;
    if (block.hidden) return;
    const head = document.getElementById('privileged-head');
    head.hidden = !active.length;
    head.textContent = `Active now · ${active.length}`;
    ListSync.sync(list, active);
    const dHead = document.getElementById('decided-head');
    const dList = document.getElementById('decided-list');
    dHead.hidden = !decided.length;
    dHead.textContent = `Decided or lapsed · ${decided.length}`;
    ListSync.sync(dList, decided);
}
function loadPrivileged() {
    fetch('https://api.evanhollander.org/house-floor/api/privileged-resolutions')
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(async (d) => { await Promise.all(d.notices.filter((n) => n.kind !== 'discharge').map(async (n) => { n.seat = await privilegeNoticeMember(n.member); })); _privileged = d; renderPrivileged(); if (_discharge) renderDischargePetitions(); })
        .catch(() => { /* the petitions stand alone without it */ });
}
