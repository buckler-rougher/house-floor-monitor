// The BILL WINDOW, moved out of app.js (no change to what it does): opening a bill from a card, a link or the address, its details, special rule, debate lines, and closing it.
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

// num / enBlocNums narrow the Amendments panel to a specific amendment (or en bloc
// group) instead of showing the full submitted-amendments list; used when jumping
// here from an amendment-vote indicator (bill card or Vote Series item), where we
// already know exactly which amendment(s) the vote was about.
function openBillModalToAmendments(billId, num = null, enBlocNums = null) {
    openBillModal(billId);

    // openBillModal's own reset (amendmentsExactFilter = null) already ran by now;
    // set the real target after it, then force a re-render for the case where
    // loadAmendments hit its in-memory cache and already rendered synchronously
    // (a fresh fetch will pick up amendmentsExactFilter once it resolves).
    amendmentsExactFilter = (enBlocNums && enBlocNums.length) ? enBlocNums : (num != null ? num : null);
    const body = document.getElementById('amendments-body');
    if (body) {
        const searchInput = document.querySelector('#bill-amendments-panel-el [data-amdt-search]');
        if (searchInput) {
            searchInput.value = enBlocNums && enBlocNums.length ? `En Bloc: ${enBlocNums.join(', ')}` : (num != null ? `#${num}` : '');
            searchInput._searchField?.refresh();
        }
        const slug = body.dataset.amendmentsSlug;
        const cached = slug && _amendmentsDataCache.get(slug);
        if (cached) renderAmendmentsTable(cached, body);
    }

    // Switch immediately to amendments panel after the modal is built
    const nav = document.getElementById('bill-panel-nav');
    const mainPanel = document.getElementById('bill-main-panel');
    const amendmentsPanel = document.getElementById('bill-amendments-panel-el');
    if (nav && mainPanel && amendmentsPanel) {
        nav.querySelectorAll('.bill-panel-nav-btn').forEach(b => b.classList.remove('is-active'));
        nav.querySelector('[data-panel="amendments"]')?.classList.add('is-active');
        mainPanel.classList.remove('panel-visible');
        amendmentsPanel.classList.add('panel-visible');
    }
}

// ── Deep links ───────────────────────────────────────────────────────────────
// A bill modal is shareable via ?bill=<slug> (e.g. ?bill=hr8646). Opening a modal
// writes the param; closing clears it; on load we auto-open the linked bill once
// the bills data has arrived.
function billSlug(id) { return normalizeBillIdForRules(id).toLowerCase(); } // "H.R. 8646" → "hr8646"

function setBillUrlParam(slug) {
    try {
        const url = new URL(location.href);
        if (slug) url.searchParams.set('bill', slug);
        else url.searchParams.delete('bill');
        history.replaceState(history.state, '', url);
    } catch {}
}

let _deepLinkOpened = false;
function maybeOpenDeepLinkedBill() {
    if (_deepLinkOpened) return;
    let slug;
    try { slug = new URL(location.href).searchParams.get('bill'); } catch { slug = null; }
    if (!slug) { _deepLinkOpened = true; return; } // nothing to open
    slug = slug.toLowerCase();
    for (const id of billDataMap.keys()) {
        if (billSlug(id) === slug) { _deepLinkOpened = true; openBillModal(id); return; }
    }
    // Not in billDataMap yet (bills still loading); leave the flag false to retry
    // on the next updateBillsDisplay.
}

// Fill what a week's bill lacks from Congress.gov's answer for it (lib/remote-bill.js): only the gaps, so what the House's own list says is never overwritten.
function applyRemoteDetails(bill, r) {
    const empty = (v) => v == null || v === '' || (Array.isArray(v) && !v.length);
    for (const k of ['sponsor', 'support', 'cosponsorCount', 'committees', 'committeeReport', 'committeeReportDate', 'committeeReportUrl', 'committeeReportCitation', 'policyArea', 'summary',
        'textVersionUrl', 'textVersionType', 'textVersionDate', 'cboCostEstimateUrl', 'cboCostEstimateTitle', 'sapUrl', 'ruleUrl', 'ruleTitle']) {
        if (empty(bill[k]) && !empty(r[k])) bill[k] = r[k];
    }
}

// Warm the details before they are asked for: the Worker reads Congress.gov slowly and keeps what it reads, so asking early (on a pointer over a bill, and in the background for the
// week's bills) means the click finds it kept.
(() => {
    const API = 'https://api.evanhollander.org/house-floor/api';
    const ID = /^(H\.?\s?R\.?|S\.?|H\.?\s?J\.?\s?Res\.?|H\.?\s?Con\.?\s?Res\.?)\s*\d+$/i;
    const warm = (id) => { if (id && ID.test(id) && !RemoteBill.cached(id)) RemoteBill.fetch(id, API); };
    ['pointerover', 'focusin', 'touchstart'].forEach((t) => document.addEventListener(t, (e) => {
        const el = e.target.closest && e.target.closest('[data-bill-id], [data-bill-open]');
        if (el) warm(el.dataset.billId || el.dataset.billOpen);
    }, { capture: true, passive: true }));
    const sweep = () => {   // kept, not scheduled: for a way to warm the list on purpose
        const queue = [...billDataMap.values()].filter((b) => b && b.id && !b.sponsor && !b.summary).map((b) => b.id);
        const worker = async () => { while (queue.length) { const id = queue.shift(); if (id && ID.test(id) && !RemoteBill.cached(id)) await RemoteBill.fetch(id, API); } };
        worker(); worker();
    };
    // (no background sweep of the week's bills: it asked the Worker for about thirty bills on every page load, and each cold one cost Congress.gov calls and KV writes; a pointer over a bill is enough)
})();

// The Worker's Congress.gov record can be slow: the modal then opens with the rest and gets the sponsor and subject when the full answer lands (lib/remote-bill.js).
document.addEventListener('remotebill:full', (e) => {
    const { id, bill: full } = e.detail;
    const ov = document.getElementById('bill-modal-overlay');
    if (!ov || ov.hidden || ov.dataset.closing) return;
    const open = document.querySelector('#bill-modal-overlay .bill-modal-id')?.textContent || '';
    if (billSlug(open) !== billSlug(id)) return;
    const wk = billDataMap.get(id) || [...billDataMap.values()].find((b) => billSlug(b.id) === billSlug(id));
    if (wk) { applyRemoteDetails(wk, full); openBillModal(wk.id, { refresh: true }); } else openRemoteBillModal(id);
});


// ── What a special rule does (BETA) ─────────────────────────────────────────────
// Read from the rule's text by the Worker (/special-rule, lib/special-rule.js): the card's two tags (how amendments are handled, how long debate is) and the modal's section. A model is
// fetched once per rule and kept; a card draws its tags from the kept one and fills them in when the answer arrives.
const SPECIAL_RULE_API = 'https://api.evanhollander.org/house-floor/api';
const specialRuleCache = new Map();   // number -> { model, complete, state: 'loading' | 'done' | 'failed' }
function specialRuleLoad(n, force) {
    n = Number(n);
    const hit = specialRuleCache.get(n);
    if (hit && !force && (hit.state === 'loading' || hit.state === 'done')) return hit.promise;
    const entry = { model: hit ? hit.model : null, complete: false, state: 'loading' };
    entry.promise = fetch(`${SPECIAL_RULE_API}/special-rule?n=${n}`).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((d) => {
        entry.model = d.model || null; entry.complete = !!d.complete; entry.state = 'done';
        document.querySelectorAll(`[data-sr-tags="${n}"]`).forEach((el) => { el.innerHTML = specialRuleTagsHtml(n); });
        return entry;
    }).catch(() => { entry.state = 'failed'; return entry; });
    specialRuleCache.set(n, entry);
    return entry.promise;
}
function specialRuleTagsHtml(n) {
    const hit = specialRuleCache.get(Number(n));
    return hit && hit.model && hit.model.tags.length ? hit.model.tags.map((t) => `<span class="sr-fact">${escapeHtml(t)}</span>`).join('') : '';
}
// A card's tag row: what is already known, and a request for the rest. The row keeps its place so the card does not jump when the tags arrive.
function specialRuleCardTags(n) {
    if (!globalThis.SpecialRuleModel) return '';
    specialRuleLoad(n);
    return `<div class="sr-facts sr-card-facts" data-sr-tags="${n}">${specialRuleTagsHtml(n)}</div>`;
}
async function fillSpecialRuleModal(overlay, n) {
    const host = overlay.querySelector('[data-sr-modal]');
    if (!host || !globalThis.SpecialRuleModel) return;
    const draw = (entry) => {
        if (!overlay.contains(host)) return;
        host.innerHTML = entry.model ? SpecialRuleModel.html(entry.model) + (entry.complete ? '' : '<p class="sr-note">Some earlier rules are still being read, so a chain of extensions may be missing steps. Reopen this in a minute.</p>') : '';
        host.hidden = !entry.model;
        SpecialRuleModel.wire(host);
        host.dispatchEvent(new CustomEvent('sr-drawn', { bubbles: true }));
    };
    const entry = await specialRuleLoad(n);
    draw(entry);
    if (entry.model && !entry.complete) setTimeout(async () => { if (overlay.contains(host)) draw(await specialRuleLoad(n, true)); }, 12_000);
}

// A bill's record by any spelling of its id (the week's bills are keyed "H.R. 3590", rule resolutions "hres-1203").
function findBillRecord(billId) {
    let bill = billDataMap.get(billId);
    if (!bill && /H\.?\s*Res\./i.test(billId)) {
        const n = billId.match(/(\d+)/)?.[1];
        if (n) bill = billDataMap.get(`hres-${n}`);
    }
    if (!bill) {
        const norm = normalizeBillIdForRules(billId);
        for (const [key, val] of billDataMap) {
            if (normalizeBillIdForRules(key) === norm) { bill = val; break; }
        }
    }
    return bill;
}

// When debate began on a measure, read off the bill lists the Worker sent (its `debateAt`). A special rule is drawn from the rule map, not from those lists, so its card has no
// `debateAt` of its own; without this, only a rule listed under suspension (H. Res. 1696) showed a link and the two listed as "may be considered" (1698, 1699) did not (15 December 2026).
function debateAtFromBills(billId) {
    const want = normalizeBillIdForRules(billId);
    for (const g of BILL_GROUPS) {
        for (const b of billsData[g] || []) {
            if (b && b.debateAt && normalizeBillIdForRules(b.id) === want) return b.debateAt;
        }
    }
    return null;
}

// VOTE SERIES: under each item's description, "Debate began 04:34 PM · Watch video ↗" when the Clerk's floor log says when debate on that bill began (the Worker's `debateAt`).
// The link opens the Time Machine at that minute in a new tab. Drawn here, not in the item's template, because the bills load separately and can arrive after the series; called after both draw.
function decorateDebateLines() {
    const body = document.getElementById('vote-series-body');
    if (!body) return;
    for (const item of body.querySelectorAll('.vote-tl-item')) {
        const have = item.querySelector('.vote-tl-debate');
        const id = item.dataset.billId || (item.dataset.act === 'openBillModalToAmendments' ? (() => { try { return JSON.parse(item.dataset.args)[0]; } catch { return null; } })() : null);
        const bill = id ? findBillRecord(id) : null;
        const link = bill && bill.debateAt ? debateReplayLink(bill.debateAt) : null;
        if (!link) { if (have) have.remove(); continue; }
        if (have && have.dataset.href === link.href) continue;
        if (have) have.remove();
        const line = document.createElement('div');
        line.className = 'vote-tl-debate';
        line.dataset.href = link.href;
        line.addEventListener('click', (e) => e.stopPropagation());   // the whole item opens the bill; the video link inside it only follows its own link
        line.innerHTML = `Debate began ${escapeHtml(link.when)} · <a class="ext" href="${escapeHtml(BoardUtil.safeHref(link.href))}" target="_blank" rel="noopener" title="${escapeHtml(link.title)}">Watch video</a>`;
        const content = item.querySelector('.vote-tl-content');
        const anchor = content.querySelector('.vote-tl-badges');
        anchor ? content.insertBefore(line, anchor) : content.appendChild(line);
    }
}

// "Watch the Debate": the Time Machine opened at the moment the Clerk's floor log says debate on this bill began (the Worker's `debateAt`, an instant). It opens in a new tab so the live page stays.
// The Time Machine takes the day and the Eastern clock minute: /?replay=YYYYMMDD&t=HH:MM.
function debateReplayLink(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return null;
    const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const p = {}; for (const x of f.formatToParts(d)) p[x.type] = x.value;
    const day = `${p.year}-${p.month}-${p.day}`;
    const h12 = ((Number(p.hour) + 11) % 12) + 1, ampm = Number(p.hour) < 12 ? 'AM' : 'PM';
    const clock = `${h12}:${p.minute} ${ampm}`;
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const dayLabel = day === today ? '' : `${BoardUtil.fmtIso(day)}, `;
    return {
        href: `${location.origin}/?replay=${p.year}${p.month}${p.day}&t=${p.hour}:${p.minute}&sound=1`,   // sound: the Time Machine takes the mute off (lib/replay-shim.js)
        label: `Watch the Debate (${dayLabel}${clock})`,
        when: `${dayLabel}${clock}`,
        title: `Opens the Time Machine at ${clock} Eastern on ${BoardUtil.fmtIso(day)}, when the House Clerk's floor log says debate began`,
    };
}

// The House Calendar bills with the committee that reported each (/api/calendar-committees), read once; a bill window whose own committee list has not arrived uses it instead of a generic "Committee" chip.
let _calCommittees = null, _calCommitteesLoading = false;
const _billKey = (id) => String(id || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function calendarCommittees(billId) {
    if (!_calCommittees && !_calCommitteesLoading) {
        _calCommitteesLoading = true;
        fetch('https://api.evanhollander.org/house-floor/api/calendar-committees').then((r) => (r.ok ? r.json() : null)).then((d) => {
            _calCommittees = new Map(((d && d.bills) || []).map((b) => [_billKey(b.id), b.committees || []]));
        }).catch(() => {}).finally(() => { _calCommitteesLoading = false; });
    }
    return (_calCommittees && _calCommittees.get(_billKey(billId))) || [];
}
function openBillModal(billId, opts = {}) {
    let bill = findBillRecord(billId);
    if (!bill) {
        // Not in this week's business: the same modal from Congress.gov's record (lib/remote-bill.js), the one the Senate board opens for every bill
        openRemoteBillModal(billId);
        return;
    }
    // Off the schedule, so the week's list carries no sponsor, summary or committees for it: the Congress.gov modal does
    if (bill.offSchedule) {
        openRemoteBillModal(billId);
        return;
    }

    // The sponsor, summary and committees normally arrive with the week's list, but that call waits on Congress.gov and can run long or fail. A modal that finds none of them asks for
    // this one bill itself (the answer is kept, and one request however many ask), says it is waiting, and draws the details when they arrive; if Congress.gov does not answer, it says
    // so and offers "Try again".
    const API_BASE = 'https://api.evanhollander.org/house-floor/api';
    const hasDetails = (b) => !!(b.sponsor || b.summary || (b.committees && b.committees.length));
    let detailsState = null;
    // "Senate amendment to H.R. 2347" is how the schedule words the Senate's amendment, not a bill number: Congress.gov has no record under that name (the lookup always failed), and the record it does have
    // is of the House bill the amendment amends. So the window does not ask, and points to that bill.
    const amends = /^Senate amendment to\s+(H\.\s?R\.|S\.|H\.\s?J\.\s?Res\.|S\.\s?J\.\s?Res\.|H\.\s?Con\.\s?Res\.|S\.\s?Con\.\s?Res\.)\s*(\d+)/i.exec(bill.id || '');
    const amendedId = amends ? `${amends[1].replace(/\s+/g, '')} ${amends[2]}` : null;
    if (!hasDetails(bill) && amendedId) {
        detailsState = 'amendment';
    } else if (!hasDetails(bill) && !/\d/.test(String(bill.id || ''))) {
        detailsState = 'unnumbered';   // scheduled before it has a number ("H.R. ___"): there is nothing to look up, so nothing is asked
    } else if (!hasDetails(bill) && bill.scheduledRule) {
        detailsState = 'unposted';
    } else if (!hasDetails(bill)) {
        const hit = RemoteBill.cached(bill.id);
        if (hit && !hit.error) applyRemoteDetails(bill, hit.bill);
        else if (hit && hit.error) detailsState = hit.error === 'not-found' ? 'notfound' : 'failed';
        else {
            detailsState = 'loading';
            // A refresh never asks again: the first opening's request is the one in flight. (A partial Congress.gov answer is not kept, so a refresh that asked again found nothing kept,
            // drew "loading", asked, got another partial one, and refreshed again, forever: the modal flashed open over and over. The full answer arrives by 'remotebill:full'.)
            if (!opts.refresh) RemoteBill.fetch(bill.id, API_BASE).then((res) => {
                if (res.bill) applyRemoteDetails(bill, res.bill);
                // Draw again only if there is something new to show: the details, a kept answer, or a failure; a partial answer with none of them waits for the full one
                if (!(res.error || hasDetails(bill) || RemoteBill.cached(bill.id))) return;
                const ov = document.getElementById('bill-modal-overlay');
                if (ov && !ov.hidden && !ov.dataset.closing && ov.dataset.billId === bill.id) openBillModal(billId, { refresh: true });
            });
        }
    }

    const procedureClass = bill.procedure === 'suspension' ? 'suspension' : (bill.procedure === 'maybe' || bill.procedure === 'also') ? 'maybe' : bill.procedure === 'hres' ? 'rule' : 'rule';
    const procedureLabel = bill.procedure === 'suspension' ? 'UNDER SUSPENSION' : bill.procedure === 'maybe' ? 'MAY BE CONSIDERED' : bill.procedure === 'also' ? 'NOT ON THE SCHEDULE' : bill.procedure === 'hres' ? 'SPECIAL RULE' : 'SUBJECT TO A RULE';
    const queuedByRule = !!bill.queuedByRule;
    const statusClass = queuedByRule ? 'roll-call' : (bill.status || 'scheduled');
    const statusLabel = queuedByRule ? 'RULE ADOPTED' : bill.status === 'disposed'
        ? (/^referred/i.test(bill.latestAction || bill.statusText || '') ? 'REFERRED' : /^tabled/i.test(bill.latestAction || bill.statusText || '') ? 'TABLED' : 'SET ASIDE')
        : ({ passed: 'PASSED', failed: 'FAILED', 'roll-call': 'VOTE REQUESTED' }[bill.status] || 'SCHEDULED');
    const actionText = queuedByRule ? 'Rule adopted, awaiting vote' : (bill.statusText || bill.latestAction || 'Scheduled for consideration');
    const actionDate = bill.latestActionDate ? formatDate(bill.latestActionDate) : '';
    // Decode Congress.gov HTML entities (&nbsp; &mdash; etc.) and strip any tags before escaping
    const summaryText = bill.summary ? inertHtml(bill.summary).textContent.trim() : '';
    let actionTimeStr = '';
    // Congress.gov only has date precision (actionDate = "YYYY-MM-DD", stored as midnight UTC).
    // Bluesky and proceedings timestamps have real time precision; show the time for those.
    if ((bill.actionSource === 'bluesky' || bill.actionSource === 'proceedings') && bill.latestActionDate) {
        try {
            actionTimeStr = new Date(bill.latestActionDate).toLocaleTimeString('en-US', {
                hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
            });
        } catch (_) {}
    }
    const congressUrl = billIdToCongressUrl(bill.id);
    let actionSourceHtml = '';
    if (bill.actionSource === 'bluesky' && bill.actionSourceUrl) {
        actionSourceHtml = ` <a href="${escapeHtml(globalThis.BoardUtil.safeHref(bill.actionSourceUrl))}" class="bill-modal-source-link" target="_blank" rel="noopener">Bluesky</a>`;
    } else if (bill.actionSource === 'proceedings' && bill.actionSourceUrl) {
        actionSourceHtml = ` <a href="${escapeHtml(globalThis.BoardUtil.safeHref(bill.actionSourceUrl))}" class="bill-modal-source-link" target="_blank" rel="noopener">House Clerk</a>`;
    } else if (bill.actionSource === 'congress' && congressUrl) {
        actionSourceHtml = ` <a href="${congressUrl}/actions" class="bill-modal-source-link" target="_blank" rel="noopener">Congress.gov</a>`;
    }

    // The sections below are lib/bill-sections.js, shared with the Senate modal.
    const sp = bill.sponsor;
    const sponsorHtml = BillSections.sponsor(sp ? {
        id: sp.bioguideId || sp.bioguide || '',
        name: sp.name || `${sp.firstName} ${sp.lastName}`,
        party: sp.party,
        loc: sp.state + (sp.district != null ? `-${String(sp.district).padStart(2, '0')}` : ''),
        photoUrl: (sp.bioguideId || sp.bioguide) ? buildBioguidePhotoUrl(sp.bioguideId || sp.bioguide) : '',
        placeholder: MEMBER_PHOTO_PLACEHOLDER,
    } : {});

    // Cosponsors bar (includes sponsor in count)
    const allSupporters = [
        ...(bill.sponsor ? [bill.sponsor] : []),
        ...(bill.cosponsors || []),
    ];
    const cosponsorsHtml = (bill.support && !bill.cosponsors) ? BillSections.support({ ...bill.support, cosponsorCount: bill.cosponsorCount }) : BillSections.support({
        D: allSupporters.filter(m => m.party === 'D').length,
        R: allSupporters.filter(m => m.party === 'R').length,
        I: allSupporters.filter(m => m.party !== 'R' && m.party !== 'D').length,
        total: allSupporters.length,
        cosponsorCount: bill.cosponsors?.length || 0,
    });

    // Committee; the report vote is carried on the first chip itself as a green-ayes / red-nays
    // tally, so the committee and its vote read as one unit; the date sits to the right.
    const committeeHtml = BillSections.committees({
        committees: (bill.committees && bill.committees.length) ? bill.committees : calendarCommittees(billId),   // no committee list yet: the one that reported it, from the House Calendar data the committee window reads
        report: bill.committeeReport,
        reportDate: bill.committeeReportDate,
        formatDate,
    });

    // Kept for the sections list below (committee report now lives inside committeeHtml).
    const committeeReportHtml = '';

    let overlay = document.getElementById('bill-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'bill-modal-overlay';
        overlay.className = 'bill-modal-overlay';
        document.body.appendChild(overlay);
        overlay.addEventListener('click', e => { if (e.target === overlay) closeBillModal(); });
    }

    // while the details load, the modal is already the shape it will be: the generic member image and a shimmer for the name, a shimmer for the support bar and the committee, and
    // lines where the summary goes. The one quiet line names the source, since that is what is slow.
    const pending = RemoteBill.pending(MEMBER_PHOTO_PLACEHOLDER);
    const pendingHtml = pending.sections, summaryPendingHtml = pending.summary;
    const detailsStateHtml = detailsState === 'loading'
        ? pendingHtml
        : detailsState === 'amendment'
            ? `<div class="bill-modal-details-state" role="status"><span>This is the Senate\u2019s amendment to <button type="button" class="bill-open" data-bill-open="${escapeHtml(amendedId)}">${escapeHtml(billLabel(amendedId))}</button>, so Congress.gov has no record of its own for it. The House bill it amends has one.</span></div>`
        : detailsState === 'unposted'
            ? '<div class="bill-modal-details-state" role="status"><span>Congress.gov has not posted this resolution yet. The schedule\u2019s own text is linked below.</span></div>'
        : detailsState === 'unnumbered'
            ? '<div class="bill-modal-details-state" role="status"><span>This bill has not been numbered yet, so there are no details to load. The schedule\u2019s own title and status are shown.</span></div>'
        : detailsState === 'notfound'
            ? '<div class="bill-modal-details-state" role="status"><span>This bill has a number, but neither GovInfo nor Congress.gov has its record yet. The details should appear shortly.</span><button class="bill-retry" type="button">Check again</button></div>'
        : detailsState === 'failed'
            ? `<div class="bill-modal-details-state is-failed" role="status"><span>${SourceError.text('details', 'congress')}</span><button class="bill-retry" type="button">Try again</button></div>`
            : '';

    const modalRule = bill.procedure === 'rule' ? ruleForBill(bill.id) : null;
    // Fall back to governingHres from the schedule XML when specialRulesMap doesn't have a match
    // (e.g. the H.Res fell outside the top-50 Congress.gov results or the rules endpoint is stale).
    const fallbackHres = (!modalRule && bill.procedure === 'rule' && bill.governingHres) ? bill.governingHres : null;
    const modalRuleTagHtml = modalRule ? (() => {
        const sc = modalRule.ruleStatus === 'passed' ? 'rule-tag-passed'
            : modalRule.ruleStatus === 'reported' ? 'rule-tag-reported'
            : 'rule-tag-unknown';
        return `<button class="bill-rule-tag ${sc} bill-rule-tag-modal" type="button" data-bill-id="hres-${modalRule.hresNum}">${modalRule.hres}${modalRule.ruleStatus === 'passed' ? ' <span class="gi gi-check" role="img" aria-label="passed"></span>' : ''}</button>`;
    })() : fallbackHres ? (() => {
        const hresNum = fallbackHres.match(/(\d+)$/)?.[1];
        if (!hresNum) return `<span class="bill-rule-tag rule-tag-unknown bill-rule-tag-modal">${fallbackHres}</span>`;
        return `<button class="bill-rule-tag rule-tag-unknown bill-rule-tag-modal" type="button" data-bill-id="hres-${hresNum}">${fallbackHres}</button>`;
    })() : '';

    const rulesSlug = (bill.procedure === 'rule') ? billIdToRulesSlug(bill.id) : null;
    // Bill-text PDF; provided by the worker (the exact floor doc, GovInfo fallback).
    // Last resort if missing: the Congress.gov text page (has a PDF download button).
    const textUrl = bill.textUrl || (congressUrl ? `${congressUrl}/text` : null);

    if (rulesSlug) overlay.classList.add('has-amendments');
    else overlay.classList.remove('has-amendments');

    overlay.dataset.billId = bill.id;
    if (opts.refresh) { overlay.classList.add('is-refresh'); requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.remove('is-refresh'))); }   // the same modal, filled in: no second entrance
    overlay.innerHTML = `
        ${rulesSlug ? `
        <div class="bill-panel-nav" id="bill-panel-nav">
            <button class="bill-panel-nav-btn is-active" data-panel="main">Bill Details</button>
            <button class="bill-panel-nav-btn" data-panel="amendments">Amendments</button>
        </div>` : ''}
        <div class="bill-modal" id="bill-main-panel" role="dialog" aria-modal="true">
            <button class="bill-modal-close" id="bill-modal-close" aria-label="Close">✕</button>
            <div class="bill-modal-scroll">
            <div class="bill-modal-top">
                <div class="bill-modal-header">
                    <span class="bill-modal-id">${billLabel(bill.id)}</span>
                    <span class="bill-modal-badge ${statusClass}">${statusLabel}</span>
                    <span class="bill-modal-badge ${procedureClass}">${procedureLabel}</span>
                    ${bill.policyArea ? `<span class="bill-modal-badge policy">${escapeHtml(bill.policyArea)}</span>` : ''}
                    ${modalRuleTagHtml}
                    ${whipRecTagHtml(bill.id)}
                </div>
                <h2 class="bill-modal-title">${escapeHtml(bill.title)}</h2>
            </div>
            <div class="bill-modal-sections">
                ${detailsStateHtml}
                ${sponsorHtml}
                ${cosponsorsHtml}
                ${committeeHtml}
                ${committeeReportHtml}
            </div>
            ${detailsState === 'loading' ? summaryPendingHtml : BillSections.summary(summaryText)}
            ${bill.procedure === 'hres' && (bill.id.match(/\d+/) || [])[0] ? `<div class="sr-section" data-sr-modal="${(bill.id.match(/\d+/) || [])[0]}" hidden></div>` : ''}
            <div class="bill-modal-foot">
                ${BillSections.action({
                    textHtml: actionText,
                    dateHtml: actionDate ? `${actionDate}${actionTimeStr ? `, ${actionTimeStr}` : ''}${actionSourceHtml}` : '',
                })}
                ${BillSections.links({
                    linkClass: procedureClass,
                    page: BillSections.billPageUrl(bill.id),
                    debate: bill.debateAt ? debateReplayLink(bill.debateAt) : null,
                    text: bill.textVersionUrl || textUrl,
                    textLabel: bill.textVersionUrl ? bill.textVersionType : null,
                    textTitle: bill.textVersionUrl ? textVersionTitle(bill) : null,
                    report: bill.committeeReportUrl,
                    reportTitle: bill.committeeReportCitation,
                    cbo: bill.cboCostEstimateUrl,
                    cboTitle: bill.cboCostEstimateTitle,
                    rule: bill.ruleUrl,
                    ruleTitle: bill.ruleTitle,
                    memo: bill.sapUrl,
                    // The (?) beside the memo button. Shown once its explanation exists; in ?fixtures so the
                    // button can be reviewed before then.
                    memoHelp: (InfoPopup.has('sap') || new URLSearchParams(location.search).has('fixtures')) ? 'sap' : null,
                    reportHelp: (InfoPopup.has('committee-report') || new URLSearchParams(location.search).has('fixtures')) ? 'committee-report' : null,
                    congress: congressUrl,
                })}
                ${BillSections.source(congressUrl)}
            </div>
            </div>
        </div>
        ${rulesSlug ? `
        <div class="bill-amendments-panel" id="bill-amendments-panel-el">
            <div class="bill-amendments-panel-header">
                <div class="amdt-header-left">
                    <span class="bill-amendments-panel-title">Amendments</span>
                    <span class="bill-amendments-count" id="amendments-count"></span>
                </div>
                <div class="amdt-controls">
                    <div class="bills-sort-switcher amdt-filter-switcher">
                        <button class="bills-sort-btn amdt-filter-btn active" data-filter="all">All</button>
                        <button class="bills-sort-btn amdt-filter-btn" data-filter="dem">D</button>
                        <button class="bills-sort-btn amdt-filter-btn" data-filter="rep">R</button>
                        <button class="bills-sort-btn amdt-filter-btn" data-filter="bipartisan">Bipartisan</button>
                    </div>
                    <div class="bills-sort-switcher amdt-sort-switcher">
                        <button class="bills-sort-btn amdt-sort-btn" data-sort="status">Status</button>
                        <button class="bills-sort-btn amdt-sort-btn" data-sort="listed">Listed</button>
                    </div>
                </div>
            </div>
            <div class="amdt-search-bar">
                <input type="search" class="amdt-search-input" data-amdt-search aria-label="Search amendments by number, sponsor or summary" autocomplete="off">
            </div>
            <div class="bill-amendments-panel-body" id="amendments-body">
                <div class="loading-indicator" role="status" aria-label="Loading amendments"><i></i><i></i><i></i></div>
            </div>
            <div class="bill-modal-foot">
                <div class="bill-doc-links">
                    <a href="https://rules.house.gov/bill/${CURRENT_CONGRESS}/${rulesSlug}" class="bill-modal-link rule ext" target="_blank" rel="noopener">View on rules.house.gov</a>
                </div>
            </div>
        </div>` : ''}
    `;
    overlay.hidden = false;
    { const srN = (bill.procedure === 'hres' && (bill.id.match(/\d+/) || [])[0]) || null; if (srN) fillSpecialRuleModal(overlay, srN); }
    if (!opts.refresh) _billModalTrigger = document.activeElement;
    // Deep link: reflect the open bill in the URL so it's shareable.
    setBillUrlParam(billSlug(billId));
    const closeBtn = document.getElementById('bill-modal-close');
    closeBtn.addEventListener('click', closeBillModal);
    if (!opts.refresh) document.addEventListener('keydown', onBillModalKey);
    const modal = document.getElementById('bill-main-panel');
    if (modal && !opts.refresh) { _billModalTrapCleanup = trapFocus(overlay); closeBtn.focus(); }
    overlay.querySelector('.bill-retry')?.addEventListener('click', () => { RemoteBill.forget(bill.id); openBillModal(billId, { refresh: true }); });

    // Copy-link button; copies the current (deep-linked) URL.
    BillSections.wireCopyLink(overlay);
    BillSections.wireSource(overlay, bill.id, 'https://api.evanhollander.org/house-floor/api');

    // Rule-tag buttons in the modal open the modal for that H.Res.
    overlay.querySelectorAll('.bill-rule-tag-modal[data-bill-id]').forEach(btn => {
        btn.addEventListener('click', () => openBillModal(btn.dataset.billId));
    });

    // Reset amendment filters on every new modal open so All is always active initially
    amendmentsPartyFilter = 'all';
    amendmentsMemberFilter = null;
    amendmentsSearchQuery = '';
    amendmentsExactFilter = null;
    // Sync sort + filter buttons without CSS transitions (prevents flash/fade on open)
    overlay.querySelectorAll('.amdt-filter-btn, .amdt-sort-btn').forEach(btn => { btn.style.transition = 'none'; });
    overlay.querySelectorAll('.amdt-sort-btn').forEach(btn =>
        btn.classList.toggle('active', btn.dataset.sort === amendmentsSortMode));
    overlay.querySelectorAll('.amdt-filter-btn').forEach(btn =>
        btn.classList.toggle('active', btn.dataset.filter === amendmentsPartyFilter));
    overlay.querySelectorAll('[data-amdt-search]').forEach(i => SearchField.mount(i, AMDT_SEARCH));
    requestAnimationFrame(() =>
        overlay.querySelectorAll('.amdt-filter-btn, .amdt-sort-btn').forEach(btn => { btn.style.transition = ''; }));

    if (rulesSlug) {
        const mainPanel = document.getElementById('bill-main-panel');
        const amendmentsPanel = document.getElementById('bill-amendments-panel-el');
        const nav = document.getElementById('bill-panel-nav');
        if (nav && mainPanel && amendmentsPanel) {
            mainPanel.classList.add('panel-visible');
            nav.querySelectorAll('.bill-panel-nav-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    nav.querySelectorAll('.bill-panel-nav-btn').forEach(b => b.classList.remove('is-active'));
                    btn.classList.add('is-active');
                    if (btn.dataset.panel === 'main') {
                        mainPanel.classList.add('panel-visible');
                        amendmentsPanel.classList.remove('panel-visible');
                    } else {
                        mainPanel.classList.remove('panel-visible');
                        amendmentsPanel.classList.add('panel-visible');
                    }
                });
            });
        }
        loadAmendments(rulesSlug);
    }
}


// Focus trap utility; returns a cleanup function
function trapFocus(el) {
    const sel = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';
    function handler(e) {
        if (e.key !== 'Tab') return;
        const nodes = [...el.querySelectorAll(sel)];
        if (!nodes.length) return;
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (e.shiftKey) { if (document.activeElement === first) { e.preventDefault(); last.focus(); } }
        else            { if (document.activeElement === last)  { e.preventDefault(); first.focus(); } }
    }
    el.addEventListener('keydown', handler);
    return () => el.removeEventListener('keydown', handler);
}

let _billModalTrigger = null;
let _billModalTrapCleanup = null;

// A bill that is not in the week's floor business: sponsor, cosponsors, committees, CRS summary, latest action and links from Congress.gov through the Worker.
// It uses the same overlay, close and Escape handling as the floor modal.
async function openRemoteBillModal(billId, trigger) {
    if (!billId) return;
    _billModalTrigger = trigger || document.activeElement || null;
    let overlay = document.getElementById('bill-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'bill-modal-overlay';
        overlay.className = 'bill-modal-overlay';
        document.body.appendChild(overlay);
        overlay.addEventListener('click', e => { if (e.target === overlay) closeBillModal(); });
    }
    overlay.classList.remove('has-amendments');
    overlay.hidden = false;
    delete overlay.dataset.closing;
    delete overlay.dataset.billId;   // a week's-bill modal still waiting for its details must not draw over this one
    const API = 'https://api.evanhollander.org/house-floor/api';
    const opts = { linkClass: 'rule', photoUrlFor: buildBioguidePhotoUrl, placeholder: MEMBER_PHOTO_PLACEHOLDER, formatDate: (d) => formatDate(d) };
    const wire = () => {
        overlay.querySelector('#bill-modal-close')?.addEventListener('click', closeBillModal);
        if (_billModalTrapCleanup) { _billModalTrapCleanup(); _billModalTrapCleanup = null; }
        if (overlay.querySelector('.bill-modal')) { _billModalTrapCleanup = trapFocus(overlay); overlay.querySelector('#bill-modal-close')?.focus(); }
    };
    const hit = RemoteBill.cached(billId);
    overlay.innerHTML = hit ? (hit.error ? RemoteBill.skeleton(billId, hit.error === 'not-found' ? `Neither GovInfo nor Congress.gov has ${billId} yet. Its details should appear shortly.` : SourceError.text('details', 'congress')) : RemoteBill.content(hit.bill, opts)) : RemoteBill.skeleton(billId, undefined, MEMBER_PHOTO_PLACEHOLDER);
    wire();
    document.addEventListener('keydown', onBillModalKey);
    if (hit) { if (!hit.error) { BillSections.wireCopyLink(overlay); BillSections.wireSource(overlay, hit.bill.id || billId, API); } return; }
    const entry = await RemoteBill.fetch(billId, API);
    if (overlay.hidden || overlay.dataset.closing) return;
    overlay.innerHTML = entry.error ? RemoteBill.skeleton(billId, entry.error === 'not-found' ? `Neither GovInfo nor Congress.gov has ${billId} yet. Its details should appear shortly.` : SourceError.text('details', 'congress')) : RemoteBill.content(entry.bill, opts);
    overlay.querySelector('.bill-modal-scroll')?.classList.add('is-filled');   // the content fades in over the dots
    wire();
    if (!entry.error) { BillSections.wireCopyLink(overlay); BillSections.wireSource(overlay, entry.bill.id || billId, API); }
}

function closeBillModal() {
    const overlay = document.getElementById('bill-modal-overlay');
    hideAfterAnimation(overlay);
    document.removeEventListener('keydown', onBillModalKey);
    if (_billModalTrapCleanup) { _billModalTrapCleanup(); _billModalTrapCleanup = null; }
    if (_billModalTrigger) { _billModalTrigger.focus(); _billModalTrigger = null; }
    setBillUrlParam(null); // drop ?bill= so the URL reflects the closed state
}

function onBillModalKey(e) {
    if (e.key === 'Escape') closeBillModal();
}
