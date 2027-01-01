// The BILLS THIS WEEK list, moved out of app.js (no change to what it does): the columns, sorting and filtering, the committee filter drawer, and the bill cards.
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

// An empty column of Bills This Week (lib/empty-state.js). It says where the week's bills are when the other column has them, so "No bills subject to a rule" is never left unexplained.
function emptyBillsColumn(kind, otherCount) {
    if (billsCommitteeKey) return EmptyState.filtered({ shape: 'doc', noun: 'bills', term: billsCommitteeLabel(), cls: 'bills-committee-clear', label: 'Show all bills' });   // its click clears the committee filter
    if (billsTrackedFilterOn) return EmptyState.filtered({ shape: 'doc', noun: 'bills', term: 'TRACKED', cls: 'bills-tracked-filter-btn', label: 'Show all bills' });   // its click is the tracked filter's own toggle
    const none = kind === 'rule' ? 'No bills subject to a rule' : 'No bills under suspension';
    const where = kind === 'rule' ? 'under suspension' : 'subject to a rule';
    if (!otherCount) return EmptyState.column('No bills this week yet', 'They are listed here once the weekly schedule is posted.');
    return EmptyState.column(none, otherCount === 1 ? `This week\u2019s only bill is ${where}.` : `All ${otherCount} of this week\u2019s bills are ${where}.`);
}

// Update bills display
// A bill the House took up that is not on the schedule ("Also on the floor") has only what the Clerk's floor log says, and a row of the log without a quoted title leaves the card with none. The bill's window
// asks Congress.gov for its record (lib/remote-bill.js, kept and shared), so the card asks the same way and shows the title from it when it arrives. Asked once for each bill (again after five minutes if it failed).
const _offScheduleTitles = new Map();   // bill id -> the title from the record
const _offScheduleAsked = new Map();    // bill id -> when it was asked
function offScheduleTitle(bill) {
    if (bill.title || !bill.offSchedule) return bill.title || '';
    const kept = _offScheduleTitles.get(bill.id);
    if (kept) return kept;
    const at = _offScheduleAsked.get(bill.id);
    if (globalThis.RemoteBill && (!at || Date.now() - at > 5 * 60 * 1000)) {
        _offScheduleAsked.set(bill.id, Date.now());
        RemoteBill.fetch(bill.id, 'https://api.evanhollander.org/house-floor/api').then((res) => {
            const t = res && res.bill && res.bill.title;
            if (t) { _offScheduleTitles.set(bill.id, t); updateBillsDisplay(); }
        });
    }
    return '';
}

function updateBillsDisplay() {
    if (!elements.ruleBillsList || !elements.suspensionBillsList) return;

    const billsSection = document.querySelector('.bills-section');
    if (billsSection) {
        const debug = billsSection.querySelector('.bills-raw-headers');
        if (debug) debug.remove();
    }

    billDataMap.clear();

    // Nothing has arrived yet: a loading placeholder, not "no bills" (applyBillsData stamps lastUpdated).
    if (billsData.lastUpdated == null && !billsTrackedFilterOn) {
        const sk = '<div class="panel-skeleton" data-kind="cards" role="status" aria-label="Loading bills"><i></i><i></i><i></i></div>';
        setIfChanged(elements.ruleBillsList, sk);
        setIfChanged(elements.suspensionBillsList, sk);
        return;
    }

    // QUEUED BY ITS RULE: once the special rule is adopted, a measure under it waits for the vote on passage, the way a suspension bill waits once a recorded vote is requested. It is shown the same
    // way (the yellow ring, sorted after the ones not yet taken up) but is NOT given the 'roll-call' status itself: that would fire a "Vote opened" alert for it.
    for (const b of billsData.ruleBills || []) {
        const r = ruleForBill(b.id);
        b.queuedByRule = !!(r && r.ruleStatus === 'passed' && b.status === 'scheduled');
    }
    // the filters on the sort row: tracked only, and one committee
    const filterBills = arr => { const out = billsTrackedFilterOn ? arr.filter(b => isBillTracked(b.id)) : arr; return billsCommitteeKey ? out.filter(b => CommitteeFilter.matches(b, billsCommitteeKey)) : out; };
    const sortedRule = sortBillsForDisplay(filterBills(billsData.ruleBills));
    const sortedSuspension = sortBillsForDisplay(filterBills(billsData.suspensionBills));

    if (sortedRule.length > 0) {
        setIfChanged(elements.ruleBillsList, sortedRule.map(bill => createBillCard(bill, 'rule')).join(''));
    } else {
        setIfChanged(elements.ruleBillsList, emptyBillsColumn('rule', sortedSuspension.length));
    }

    if (sortedSuspension.length > 0) {
        setIfChanged(elements.suspensionBillsList, sortedSuspension.map(bill => createBillCard(bill, 'suspension')).join(''));
    } else {
        setIfChanged(elements.suspensionBillsList, emptyBillsColumn('suspension', sortedRule.length));
    }

    const trackedFilterBtn = document.getElementById('bills-tracked-filter-btn');
    if (trackedFilterBtn) {
        trackedFilterBtn.classList.toggle('active', billsTrackedFilterOn);
        trackedFilterBtn.querySelector('.bills-tracked-filter-count')?.remove();
        if (trackedBillIds.size > 0) {
            trackedFilterBtn.insertAdjacentHTML('beforeend', `<span class="bills-tracked-filter-count count-box">${trackedBillIds.size}</span>`);
        }
    }

    if (elements.billsLastUpdate) {
        elements.billsLastUpdate.textContent = billsData.weekDate || 'THIS WEEK';
    }
    // The Worker falls back to the last schedule posted when the new week's is not out yet (Thanksgiving week, a recess), so say so rather than call last week's bills "this week".
    paintBillsWeekLabels();

    // Column count; injected directly into title text
    const ruleTitleEl = document.getElementById('rule-bills-title');
    if (ruleTitleEl) ruleTitleEl.textContent = sortedRule.length ? `SUBJECT TO A RULE (${sortedRule.length})` : 'SUBJECT TO A RULE';
    const suspTitleEl = document.getElementById('suspension-bills-title');
    if (suspTitleEl) suspTitleEl.textContent = sortedSuspension.length ? `UNDER SUSPENSION (${sortedSuspension.length})` : 'UNDER SUSPENSION';

    // [data-sort] scope: only target bills-panel sort buttons, not vote-recs modal buttons
    // which also use .bills-sort-btn but carry data-preset/data-pref-val instead of data-sort.
    document.querySelectorAll('.bills-sort-btn[data-sort]:not(.amdt-sort-btn):not(.amdt-filter-btn)').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.sort === billsSortMode);
    });

    // Populate SPECIAL RULE(S) section
    const ruleTagsContainer = document.getElementById('rule-tags-container');
    const ruleGoverningSection = document.getElementById('rule-governing-section');
    if (ruleTagsContainer && specialRulesMap.size > 0) {
        const seen = new Set();
        const cards = [];
        for (const bill of billsData.ruleBills) {
            const rule = ruleForBill(bill.id);
            if (rule && !seen.has(rule.hresNum)) {
                seen.add(rule.hresNum);
                const statusClass = rule.ruleStatus === 'passed' ? 'passed'
                    : rule.ruleStatus === 'failed' ? 'failed'
                    : rule.ruleStatus === 'reported' ? 'scheduled'
                    : 'scheduled';
                const statusSymbol = StatusMarks.card(rule.ruleStatus);
                // Same shape as every other card's status line: "Passed (Roll Call
                // 311): 214-208". The rule used to read "Passed 214-208" while the
                // measures it governed read the full form.
                const voteStr = rule.passageVote
                    ? (rule.passageRoll ? ` (Roll Call ${rule.passageRoll}): ${rule.passageVote}` : ` ${rule.passageVote}`)
                    : '';
                const actionText = rule.ruleStatus === 'passed' ? `Passed${voteStr}`
                    : rule.ruleStatus === 'failed' ? `Failed${voteStr}`
                    : rule.ruleStatus === 'reported' ? 'Reported by Rules Committee'
                    : 'Pending';
                const ruleCardId = `hres-${rule.hresNum}`;
                const congressUrl = `https://www.congress.gov/bill/${CURRENT_CONGRESS_SLUG}/house-resolution/${rule.hresNum}`;
                billDataMap.set(ruleCardId, {
                    id: rule.hres,
                    title: rule.title || 'Special rule governing floor consideration',
                    procedure: 'hres',
                    status: rule.ruleStatus === 'passed' ? 'passed' : rule.ruleStatus === 'failed' ? 'failed' : 'scheduled',
                    statusText: actionText,
                    latestAction: actionText,
                    congressUrl,
                    pdfUrl: rule.pdfUrl || null,
                    coveredBills: rule.bills || [],
                    sponsor: rule.sponsor || null,
                    scheduledRule: !!rule.fromSchedule,   // built from the schedule: Congress.gov has no record of it yet, so the window does not ask for one
                    debateAt: debateAtFromBills(rule.hres),   // the rule's own debate, read off the schedule's row for it (see debateAtFromBills)
                });
                cards.push(`
                    <button class="bill-card" data-bill-id="${ruleCardId}" data-status="${statusClass}" type="button">
                        <div class="bill-status ${statusClass}" aria-hidden="true">${statusSymbol}</div>
                        <div class="bill-info">
                            <div class="bill-id-row">
                                <span class="bill-id">${rule.hres}</span>
                                ${whipRecTagHtml(rule.hres)}
                            </div>
                            <div class="bill-title">${escapeHtml(rule.title || 'Special rule governing floor consideration')}</div>
                            ${specialRuleCardTags(rule.hresNum)}
                            <div class="bill-meta">
                                <div class="bill-action">${actionText}</div>
                            </div>
                        </div>
                        <div class="bill-chevron gi gi-chev-right" aria-hidden="true"></div>
                    </button>
                `);
            }
        }
        ruleTagsContainer.innerHTML = cards.join('');
        const show = cards.length > 0;
        const headerEl = document.getElementById('special-rules-header');
        if (headerEl) headerEl.textContent = cards.length === 1 ? 'SPECIAL RULE' : 'SPECIAL RULES';
        if (ruleGoverningSection) ruleGoverningSection.style.display = show ? '' : 'none';
        ruleTagsContainer.style.display = show ? '' : 'none';
        // bills-column-header-sub adds top margin meant to separate this header from the
        // Special Rules section above it; only wanted when that section is actually showing.
        document.getElementById('rule-bills-title')?.closest('.bills-column-header')
            ?.classList.toggle('bills-column-header-sub', show);
    } else {
        if (ruleGoverningSection) ruleGoverningSection.style.display = 'none';
        if (ruleTagsContainer) ruleTagsContainer.style.display = 'none';
        document.getElementById('rule-bills-title')?.closest('.bills-column-header')
            ?.classList.remove('bills-column-header-sub');
    }

    // Populate MAY BE CONSIDERED section; exclude H.Res. bills already shown as special rules
    const mayBeConsideredList = document.getElementById('may-be-considered-list');
    const mayBeConsideredSection = document.getElementById('may-be-considered-section');
    const shownHresNorms = new Set([...specialRulesMap.values()].map(r => normalizeBillIdForRules(r.hres)));
    const sortedMaybe = sortBillsForDisplay(
        filterBills((billsData.mayBeConsideredBills || []).filter(b => !shownHresNorms.has(normalizeBillIdForRules(b.id))))
    );
    if (mayBeConsideredList) {
        if (sortedMaybe.length > 0) {
            setIfChanged(mayBeConsideredList, sortedMaybe.map(bill => createBillCard(bill, 'maybe')).join(''));
            if (mayBeConsideredSection) mayBeConsideredSection.style.display = '';
        } else {
            setIfChanged(mayBeConsideredList, '');
            if (mayBeConsideredSection) mayBeConsideredSection.style.display = 'none';
        }
    }

    // ALSO ON THE FLOOR: taken up on the floor but not on the schedule. Own group below, never mixed into the scheduled ones.
    const alsoList = document.getElementById('also-on-floor-list');
    const alsoSection = document.getElementById('also-on-floor-section');
    const sortedAlso = sortBillsForDisplay(filterBills(billsData.alsoOnFloorBills || []));
    if (alsoList) {
        if (sortedAlso.length > 0) {
            setIfChanged(alsoList, sortedAlso.map(bill => createBillCard(bill, 'also')).join(''));
            if (alsoSection) alsoSection.style.display = '';
        } else {
            setIfChanged(alsoList, '');
            if (alsoSection) alsoSection.style.display = 'none';
        }
    }

    paintBillsCommitteeDrawer();

    // Auto-open a ?bill=<slug> deep link once its bill has loaded.
    maybeOpenDeepLinkedBill();

    // Re-evaluate VIEW BILL button; bills may have just loaded for the first time
    syncVoteBillBtn();

    checkTrackedBillStatusTransitions();

    // The series may have drawn before these bills arrived: give it its debate lines now.
    decorateDebateLines();
}

// The committee filter's name for its chip and its empty state: the committee as the chips write it.
function billsCommitteeLabel() {
    const o = CommitteeFilter.options(BILL_GROUPS.flatMap((g) => billsData[g] || [])).find((x) => x.key === billsCommitteeKey);
    return o ? Committees.committeeMark(o.committee).name : billsCommitteeKey;
}

// The drawer under the sort row: one chip per committee the week's bills are in, with how many bills it has; the chip chosen is on, and choosing it again goes back to every bill. A bill whose
// committees have not arrived yet (they come from Congress.gov after the schedule does) is counted in a note so the chips are not mistaken for the whole week.
function paintBillsCommitteeDrawer() {
    const body = document.getElementById('bills-committee-body');
    const drawer = document.getElementById('bills-committee-drawer');
    const btn = document.getElementById('bills-committee-btn');
    if (!body || !drawer || !btn || !globalThis.CommitteeFilter) return;
    const all = BILL_GROUPS.flatMap((g) => billsData[g] || []);
    const opts = CommitteeFilter.options(all);
    const missing = CommitteeFilter.without(all);
    const chips = opts.map((o) => `<button type="button" class="bills-committee-opt${o.key === billsCommitteeKey ? ' is-on' : ''}" data-committee="${escapeHtml(o.key)}" aria-pressed="${o.key === billsCommitteeKey}">${Committees.committeeChipHtml(o.committee, `<span class="bills-committee-count">${o.count}</span>`)}</button>`).join('');
    const note = !opts.length
        ? '<p class="bills-committee-note">No committees are listed for this week\u2019s bills yet.</p>'
        : missing ? `<p class="bills-committee-note">${missing} ${missing === 1 ? 'bill has' : 'bills have'} no committee listed yet.</p>` : '';
    setIfChanged(body, `<div class="bills-committee-opts">${chips}</div>${note}`);
    drawer.classList.toggle('is-open', billsCommitteeOpen);
    drawer.setAttribute('aria-hidden', String(!billsCommitteeOpen));
    drawer.inert = !billsCommitteeOpen;
    btn.setAttribute('aria-expanded', String(billsCommitteeOpen));
    btn.classList.toggle('active', !!billsCommitteeKey);
    const badge = document.getElementById('bills-committee-badge');
    const on = billsCommitteeKey && opts.find((o) => o.key === billsCommitteeKey);
    if (badge) { badge.hidden = !billsCommitteeKey; badge.textContent = on ? Committees.committeeMark(on.committee).abbr : (billsCommitteeKey ? '?' : ''); }
}

function createBillCard(bill, procedure) {
    billDataMap.set(bill.id, { ...bill, procedure });
    const queued = !!bill.queuedByRule;   // its special rule has been adopted and the vote on passage is next
    const statusClass = queued ? 'roll-call' : (bill.status || 'scheduled');
    const statusSymbol = StatusMarks.card(bill.status);
    const actionText = queued ? 'Rule adopted, awaiting vote' : (bill.statusText || bill.latestAction || 'Scheduled for consideration');
    const actionDate = bill.latestActionDate ? formatDate(bill.latestActionDate) : '';

    const rice = computeRiceIndex(bill);
    const riceSpan = isUnanimousConsentReport(bill)
        ? `<span class="bill-rice is-uc" data-tooltip="Reported out of committee by unanimous consent (no vote was counted)">UC</span>`
        : rice !== null
        ? `<span class="bill-rice" data-tooltip="Rice Index of Cohesion · 0 = evenly split · 1 = unanimous" style="color:${riceIndexColor(rice)}"><span class="bill-rice-label">RICE </span>${rice.toFixed(2)}</span>`
        : '';

    const tracked = isBillTracked(bill.id);
    const trackTooltip = tracked ? 'Stop tracking this bill' : 'Track this bill';
    const trackBtnHtml = `<button class="bill-track-btn${tracked ? ' tracked' : ''}" data-bill-id="${bill.id}" data-tooltip="${trackTooltip}" type="button" aria-pressed="${tracked}" aria-label="${trackTooltip}">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="${tracked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2.14" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
    </button>`;

    const cardHtml = `
        <button class="bill-card" data-bill-id="${bill.id}" data-status="${statusClass}" data-tracked="${tracked}" type="button">
            <div class="bill-status ${statusClass}" aria-hidden="true">${statusSymbol}</div>
            <div class="bill-info">
                <div class="bill-id-row">
                    <span class="bill-id">${billLabel(bill.id)}</span>
                    ${whipRecTagHtml(bill.id)}
                </div>
                <div class="bill-title">${escapeHtml(offScheduleTitle(bill))}</div>
                <div class="bill-meta">
                    <div class="bill-action">${actionText}</div>
                    <div class="bill-date">${actionDate}</div>
                    ${riceSpan}
                </div>
            </div>
            <div class="bill-chevron gi gi-chev-right" aria-hidden="true"></div>
        </button>`;

    // Live proceedings map wins; fall back to value stored on the bill object (survives daily rollover)
    const mtrResolved = motionsToRecommit.get(normalizeBillIdForRules(bill.id)) || bill.mtr || null;
    // A "pending" MTR from proceedings text alone is noise (can be stale/leftover from an
    // earlier bill); but if today's Whip vote-series notice explicitly lists an MTR for
    // this bill as an upcoming vote, that's fresh, current-day evidence it's really next.
    const mtrSeriesItem = (!mtrResolved || !mtrResolved.voteText) && procedure === 'rule'
        ? (currentVotesList || []).find(v => v.billId && /motion to (?:re)?commit/i.test(v.action || '') &&
            normalizeBillIdForRules(v.billId) === normalizeBillIdForRules(bill.id))
        : null;
    const mtr = (mtrResolved && mtrResolved.voteText) ? mtrResolved
              : mtrSeriesItem ? { type: /recommit/i.test(mtrSeriesItem.action) ? 'recommit' : 'commit', status: 'pending', voteText: null }
              : null;
    const hasMtr = !!mtr;

    // Amendment votes; only rule bills can have amendments (suspension/may-be-considered never do)
    const amdtVotes = procedure === 'rule'
        ? (getAmendmentVotesForBill(bill.id).length ? getAmendmentVotesForBill(bill.id) : (bill.amendmentVotes || []))
        : [];

    if (!hasMtr && !amdtVotes.length) return `<div class="bill-card-wrap">${trackBtnHtml}${cardHtml}</div>`;

    let mtrBlockHtml = '';
    if (hasMtr) {
        const mtrTypeName = mtr.type === 'commit' ? 'Motion to Commit' : 'Motion to Recommit';
        const mtrLabel = mtr.status === 'failed' ? `${mtrTypeName} Failed${mtr.voteText ? ' · ' + mtr.voteText : ''}`
                       : mtr.status === 'passed' ? `${mtrTypeName} Passed${mtr.voteText ? ' · ' + mtr.voteText : ''}`
                       : `${mtrTypeName} · Vote Pending`;
        const mtrHelpKey = (InfoPopup.has('motion-to-recommit') || inFixtures()) ? 'motion-to-recommit' : null;
        const mtrIcon = StatusMarks.chip(mtr.status);
        mtrBlockHtml = `
        <div class="mtr-card mtr-${mtr.status}" data-bill-id="${bill.id}">
            <span class="mtr-circle" aria-hidden="true">${mtrIcon}</span>
            <span class="mtr-label">${mtrLabel}</span>${mtrHelpKey ? helpButtonHtml(mtrHelpKey, 'About the motion to recommit', 'mtr-help') : ''}
        </div>
        <div class="mtr-connector" aria-hidden="true"></div>`;
    }

    const amdtBlockHtml = amdtVotes.map(v => {
        const label = v.enBlocNum
            ? `${v.sponsorRaw} Amendment En Bloc No. ${v.enBlocNum}`
            : `${v.sponsorRaw} Amendment${v.num ? ' No. ' + v.num : ''}`;
        const statusText = v.status === 'passed' ? `Passed${v.voteText ? ' · ' + v.voteText : ''}`
                          : v.status === 'failed' ? `Failed${v.voteText ? ' · ' + v.voteText : ''}`
                          : 'Recorded Vote Requested';
        const icon = StatusMarks.chip(v.status);
        const numAttr = v.num != null ? ` data-amdt-num="${v.num}"` : '';
        const enBlocAttr = v.enBlocNums && v.enBlocNums.length ? ` data-amdt-enbloc-nums="${v.enBlocNums.join(',')}"` : '';
        return `
        <div class="amdt-vote-card amdt-vote-${v.status}" data-bill-id="${bill.id}"${numAttr}${enBlocAttr} role="button" tabindex="0">
            <span class="amdt-vote-circle" aria-hidden="true">${icon}</span>
            <span class="amdt-vote-label">${escapeHtml(label)} ${statusText}</span>
        </div>
        <div class="amdt-vote-connector" aria-hidden="true"></div>`;
    }).join('');

    return `<div class="bill-slot">
        ${amdtBlockHtml}${mtrBlockHtml}
        <div class="bill-card-wrap">${trackBtnHtml}${cardHtml}</div>
    </div>`;
}

// "Introduced in House, Mar 14, 2025": the tooltip of the bill-text link, which goes to the current version.
function textVersionTitle(b) {
    const d = globalThis.BoardUtil.fmtIso(b.textVersionDate);
    return [b.textVersionType, d].filter(Boolean).join(', ');
}

function billIdToCongressUrl(billId) {
    const norm = billId.trim().replace(/([A-Z])\.\s+(?=[A-Z])/gi, '$1.');
    const m = norm.match(/^(H\.R\.|H\.Con\.Res\.|H\.J\.Res\.|H\.Res\.|S\.Con\.Res\.|S\.J\.Res\.|S\.Res\.|S\.)\s*(\d+)$/i);
    if (!m) return null;
    const typeMap = {
        'h.r.': 'house-bill', 'h.con.res.': 'house-concurrent-resolution',
        'h.j.res.': 'house-joint-resolution', 'h.res.': 'house-resolution',
        's.': 'senate-bill', 's.con.res.': 'senate-concurrent-resolution',
        's.j.res.': 'senate-joint-resolution', 's.res.': 'senate-resolution',
    };
    const slug = typeMap[m[1].toLowerCase()];
    return slug ? `https://www.congress.gov/bill/${CURRENT_CONGRESS_SLUG}/${slug}/${m[2]}` : null;
}

function billIdToRulesSlug(billId) {
    const m = billId.trim().match(/^(H\.R\.|H\.Con\.Res\.|H\.J\.Res\.|H\.Res\.|S\.)\s*(\d+)$/i);
    if (!m) return null;
    const typeSlug = m[1].toLowerCase().replace(/\./g, '').replace(/\s/g, '');
    return `${typeSlug}-${m[2]}`;
}
