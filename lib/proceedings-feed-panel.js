// The PROCEEDINGS feed, moved out of app.js (no change to what it does): the Clerk entries, the Time Machine link on each, and the polling.
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

// A proceedings entry's Time Machine link: the day and the Eastern clock second of the entry, less 30 seconds (the Clerk logs an action just after it happens, so the lead-in is on screen too).
// Opens in a new tab, as "Watch the Debate" does, so the live page stays. /?replay=YYYYMMDD&t=HH:MM:SS (lib/replay-shim.js).
const REPLAY_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.5h4.5"/><path d="M12 12V8"/><path d="M12 12l2.8 1.8"/></svg>';
function proceedingReplayHtml(pubDate) {
    if (!(pubDate instanceof Date) || isNaN(pubDate)) return '';
    const at = new Date(pubDate.getTime() - 30000);
    const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    const p = {}; for (const x of f.formatToParts(at)) p[x.type] = x.value;
    const href = `${location.pathname}?replay=${p.year}${p.month}${p.day}&t=${p.hour}:${p.minute}:${p.second}&sound=1`;
    return `<a class="proceedings-replay" href="${href}" target="_blank" rel="noopener" title="Watch this moment in the Time Machine" aria-label="Watch this moment in the Time Machine">${REPLAY_ICON}</a>`;
}

function renderProceedingsFeedPanel(items, future) {
    if (!elements.proceedingsFeed) return;
    if ((!items || items.length === 0) && !(future && future.length)) {
        setIfChanged(elements.proceedingsFeed, EmptyState.html({ shape: 'rows', title: 'No proceedings yet', text: 'The Clerk\u2019s record of the day appears here as the House meets.' }));
        return;
    }
    items = items || [];
    setProceedingsManifest(items);
    renderTodayInHouse(items);
    const proceedingsDate = proceedingsDateOverride
        ? new Date(proceedingsDateOverride)
        : new Date(items[0]?.pubDate || (future && future[0] && future[0].pubDate) || new Date());
    const dateStr = fmtDate(proceedingsDate);
    const timelineText = floorData.timeline?.first_votes?.text || '';
    const timelineHtml = timelineText ? `
        <div class="proceedings-next-header">
            <span class="proceedings-next-label">NEXT</span>
            <span class="proceedings-next-text">${escapeHtml(timelineText)}</span>
        </div>` : '';
    // Time machine only: the entries that have not happened yet at the moment shown, greyed, ahead of the rest (lib/replay-shim.js)
    const html = [...(future || []).map(i => ({ ...i, _future: true })), ...items].map(item => {
        const pubDate = new Date(item.pubDate);
        const timeStr = pubDate.toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
        });
        const agoStr = proceedingsAgo(pubDate.getTime());
        return `
        <div class="proceedings-item${item._future ? ' is-future' : ''}" data-ts="${item.timestamp || ''}">
            <div class="proceedings-text">
                <span class="proceedings-time">${timeStr}${proceedingReplayHtml(pubDate)}</span>
                ${linkifyBillNumbers(unlinkClerkBills(decodeHtml(item.description)))}
            </div>
        </div>`;
    }).join('');
    setIfChanged(elements.proceedingsFeed, timelineHtml + html);
    if (elements.proceedingsLastUpdate) {
        elements.proceedingsLastUpdate.textContent = dateStr;
    }
}

// Update proceedings feed (autoscroll removed)
async function updateProceedingsFeed() {
    if (!elements.proceedingsFeed) return;

    // Only show the loading placeholder on the very first load (feed is empty)
    if (!elements.proceedingsFeed.querySelector('.proceedings-item')) {
        setIfChanged(elements.proceedingsFeed, '<div class="proceedings-loading">FETCHING PROCEEDINGS...</div>');
    }

    try {
        const proceedingsUrl = proceedingsDateOverride
            ? `${RSS_CONFIG.workerUrl}?date=${encodeURIComponent(proceedingsDateOverride)}`
            : RSS_CONFIG.workerUrl;
        const response = await fetch(proceedingsUrl, { cache: 'no-store' });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        const data = await response.json();

        if (data.error) {
            throw new Error(data.error);
        }

        if (!data.items || data.items.length === 0) {
            if (data.future && data.future.length) renderProceedingsFeedPanel([], data.future);
            else setIfChanged(elements.proceedingsFeed, EmptyState.html({ shape: 'rows', title: 'No proceedings yet', text: 'The Clerk\u2019s record of the day appears here as the House meets.' }));
            return;
        }

        // Render the panel (HTML + date header)
        renderProceedingsFeedPanel(data.items, data.future);

        // Store items globally so debate/mode sections can re-render after bills load
        proceedingsData = data.items;
        nextSessionAt = parseNextSessionFromProceedings(data.items);

        // Auto-switch mode based on latest proceeding
        autoSwitchModeFromProceedings(data.items);

        // Mark any voice-vote or agreed-to passages reflected in proceedings
        updateBillStatusFromProceedings(data.items);

        // Update motion to recommit and amendment vote indicators on bill cards (one redraw)
        if ([updateMotionsToRecommit(data.items), updateAmendmentVotes(data.items)].some(Boolean)) updateBillsDisplay();

        // Update debate section with latest bill information
        updateDebateSection(data.items);

        // Update prayer, silence, and pledge sections
        updatePrayerSection(data.items);
        updateSilenceSection(data.items);
        updatePledgeSection(data.items);
        updateSpeakerSection(data.items);
        updateCommitteeChairSection(data.items);
        updateJournalSection(data.items);
        updateOathSection(data.items);
        updateMessageSection(data.items);
        updateTellersSection(data.items);
        if (document.body.classList.contains('tellers-mode') && !findTellersProceeding(data.items)) {
            showTellersEmptyState('No appointment of tellers appears in these proceedings.');
        }

        // Update new mode sections
        updateCertElectionSection(data.items);
        updateCertElectoralSection(data.items);
        updateSineDieSection(data.items);
        updateNewSessionSection(data.items);
        updateAdminOathSection(data.items);
        updateJointSessionSection(data.items);
        updateNextSessionCountdown();

    } catch (error) {
        console.error('Error fetching proceedings:', error);
        setIfChanged(elements.proceedingsFeed, SourceError.panel('proceedings', 'clerk', 'rows'));
    }
}
