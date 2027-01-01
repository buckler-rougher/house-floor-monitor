// The WHIP NOTICES panel, moved out of app.js (no change to what it does): the schedule cards, the notice-type filter and the Show original text toggle.
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

// Called by the SSE event: whip-feed handler with payload { floor: [...], notices: [...] }
// pushed by the Durable Object every 2 min (single poll for all connected clients).
function applyWhipFeedData({ floor = [], notices = [] }) {
    const tag = (items, type) => (items || []).map(it => ({ ...it, noticeType: it.noticeType || type }));
    // DomeWatch stores ET times with a +00:00 UTC label (e.g. 6:41 PM ET → "18:41+00:00").
    // Firestore floor timestamps are real UTC. Add the EDT offset (4h) to DomeWatch
    // timestamps so the two series sort chronologically against each other.
    const EDT_OFFSET_MS = 4 * 60 * 60 * 1000;
    // Sort purely by real (corrected) publishedAt; a prior version anchored non-floor
    // notices (daily/nightly/weekly previews) to a fixed noon-UTC point derived from
    // publishDate instead, ignoring their actual publish time entirely. Since a Daily
    // and Nightly notice for the same target date share that identical artificial
    // anchor, and it lands later than same-day floor updates published in the morning,
    // real chronology got scrambled: e.g. a 9:01am Daily preview and a 6:16pm-the-
    // PRIOR-evening Nightly preview would both outrank a 10:51am floor update. True
    // timestamps (with the EDT correction, which is a genuine and separate fix; see
    // above) sort correctly with no special-casing needed.
    const sortKey = (item) => {
        const t = item.publishedAt ? new Date(item.publishedAt).getTime() : 0;
        return (item.noticeType || 'floor') === 'floor' ? t : t + EDT_OFFSET_MS;
    };
    const all = [
        ...tag(floor,   'floor'),
        ...tag(notices, null),
    ].sort((a, b) => sortKey(b) - sortKey(a));
    whipFloorItems = all;
    renderWhipNoticesFeed(whipFloorItems);
    renderVoteTimeline(whipFloorItems);
}

// ── Whip Notices feed (scrollable, all items) ─────────────────────────────
// What the whip is called right now (lib/whip-label.js: the Democratic Whip until 12 noon EST on 03 January 2027, then the Majority Leader, and /admin can force either). Words drawn by script ask here each time;
// the ones that stay on the page carry data-whip attributes, which WhipLabel.apply fills when the name changes.
const whipWord = (k) => (globalThis.WhipLabel ? globalThis.WhipLabel.get(k) : { name: 'Democratic Whip', short: 'Dem Whip', upper: 'DEMOCRATIC WHIP', upperShort: 'DEM WHIP' }[k]);
const WHIP_NOTICE_TYPE_LABEL = {
    floor:          'FLOOR UPDATE',
    'floor update': 'FLOOR UPDATE',
    daily:          'DAILY PREVIEW',
    nightly:        'NIGHTLY PREVIEW',
    weekly:         'WEEKLY PREVIEW',
};

// Whip schedule times, restyled: "9:45 – 10:00 a.m." becomes "9:45–10:00 AM", "Approximately 4:45 p.m." becomes "~4:45 PM".
// Anything that does not match exactly is left as written.
const whipShowOriginal = new Set();
function whipRestyleTimes(v) {
    return String(v).split('\n').map(line => {
        const t = line.trim();
        let m = /^(Approximately\s+)?(\d{1,2}(?::\d{2})?)\s*[–-]\s*(\d{1,2}(?::\d{2})?)\s*([ap])\.?m\.?$/i.exec(t);
        if (m) {
            const h = n => parseInt(n, 10) % 12;
            if (h(m[2]) > h(m[3])) return line;   // meridiem ambiguous across the range
            return (m[1] ? '~' : '') + m[2] + '\u2013' + m[3] + ' ' + m[4].toUpperCase() + 'M';
        }
        m = /^(.*?)(\d{1,2}(?::\d{2})?)\s*([ap])\.?m\.?(.*)$/i.exec(t);
        if (m && !/\d\s*[ap]\.?m/i.test(m[4]) && !/\d{1,2}:\d{2}/.test(m[1])) {
            return (m[1].replace(/\bApproximately\s+$/i, '~')) + m[2] + ' ' + m[3].toUpperCase() + 'M' + m[4];
        }
        return line;
    }).join('\n');
}
function whipSchedStatsHtml(stats, showOrig) {
    if (showOrig) {
        // the original: plain text, nothing shortened or reflowed into cards, every line exactly as the Whip wrote it
        const full = { 'MEETS': 'House Meets', 'FIRST VOTES': 'First Votes', 'LAST VOTES': 'Last Votes' };
        return `<div class="whip-sched-raw">${stats.map(([label, raw]) =>
            `<div><strong>${full[label] || label}:</strong> ${escapeHtml(String(raw)).replace(/\n/g, '<br>')}</div>`).join('')}</div>`;
    }
    return stats.map(([label, raw]) => {
        const v = whipRestyleTimes(raw);
        return `<div class="whip-sched-stat"><div class="whip-sched-label">${label}</div><div class="whip-sched-val">${escapeHtml(v).replace(/\n/g, '<br>')}</div></div>`;
    }).join('');
}
document.addEventListener('click', e => {
    const btn = e.target.closest('[data-whip-orig]');
    if (!btn) return;
    const id = btn.getAttribute('data-whip-orig');
    const on = !whipShowOriginal.has(id);
    on ? whipShowOriginal.add(id) : whipShowOriginal.delete(id);
    const box = btn.closest('.whip-update-item')?.querySelector('.whip-notice-schedule');
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on ? 'Show formatted' : 'Show original text';
    const item = (typeof whipFloorItems !== 'undefined' ? whipFloorItems : []).find(i => String(i.id) === id);
    if (!box || !item) return;
    const stats = [
        item.houseMeetsAt ? ['MEETS', item.houseMeetsAt] : null,
        item.firstVotes   ? ['FIRST VOTES', item.firstVotes] : null,
        item.lastVotes    ? ['LAST VOTES', item.lastVotes] : null,
    ].filter(Boolean);
    box.classList.add('is-swapping');
    setTimeout(() => { box.innerHTML = whipSchedStatsHtml(stats, on); box.classList.remove('is-swapping'); }, 150);
});

function renderWhipNoticesFeed(items) {
    const feed = document.getElementById('whip-updates-feed');
    if (!feed) return;

    // Apply active filter
    const filtered = whipNoticeFilter
        ? items.filter(it => (it.noticeType || 'floor').toLowerCase() === whipNoticeFilter)
        : items;

    if (filtered.length === 0) {
        // a filter with no match: the filter itself, as its chip, is the way out (its click is the same data-filter-type handler the filter control uses)
        feed.innerHTML = whipNoticeFilter
            ? EmptyState.filtered({ shape: 'cards', noun: 'notices', term: WHIP_NOTICE_TYPE_LABEL[whipNoticeFilter] || String(whipNoticeFilter).toUpperCase(), tone: whipNoticeFilter, attrs: 'data-filter-type="all"', label: 'Show all notices' })
            : EmptyState.html({ shape: 'cards', title: 'No notices today', text: `The ${whipWord('name')}\u2019s notices appear here as they are posted.` });
        return;
    }

    feed.innerHTML = filtered.map(item => {
        const typeKey   = (item.noticeType || 'floor').toLowerCase();
        const typeLabel = WHIP_NOTICE_TYPE_LABEL[typeKey] || typeKey.toUpperCase();
        const isFloor   = typeKey === 'floor';

        // Always show a timestamp. Format: "10 Jun at 3:41 PM EDT" for all types.
        // Floor: accurate Firestore UTC timestamps → convert to user's local TZ.
        // Daily/nightly/weekly: DomeWatch stores ET as +00:00 UTC; render in UTC
        // to recover the correct ET send time. No weekday, day-before-month.
        let whenStr = '';
        if (item.publishedAt) {
            const d = new Date(item.publishedAt);
            const tz = isFloor ? undefined : 'UTC'; // UTC recovers ET for DomeWatch
            const day   = d.toLocaleDateString('en-US', { day: '2-digit',   timeZone: tz });
            const month = d.toLocaleDateString('en-US', { month: 'short',   timeZone: tz });
            const time  = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit',
                                                           timeZone: tz, timeZoneName: isFloor ? 'short' : undefined });
            const tzLabel = isFloor ? '' : ' ET';
            whenStr = `${day} ${month} at ${time}${tzLabel}`;
        }

        // Schedule block for daily/nightly/weekly; horizontal stat cards
        let schedHtml = '';
        if (!isFloor && (item.houseMeetsAt || item.firstVotes || item.lastVotes)) {
            const showOrig = whipShowOriginal.has(String(item.id));
            const stats = [
                item.houseMeetsAt ? ['MEETS',       item.houseMeetsAt] : null,
                item.firstVotes   ? ['FIRST VOTES', item.firstVotes]   : null,
                item.lastVotes    ? ['LAST VOTES',  item.lastVotes]    : null,
            ].filter(Boolean);
            schedHtml = `<div class="whip-notice-schedule" data-notice-id="${escapeHtml(String(item.id))}">${whipSchedStatsHtml(stats, showOrig)}</div>
                <div class="whip-sched-toggle-row"><button type="button" class="whip-sched-toggle" data-whip-orig="${escapeHtml(String(item.id))}" aria-pressed="${showOrig}">${showOrig ? 'Show formatted' : 'Show original text'}</button></div>`;
        }

        return `
            <div class="whip-update-item">
                <div class="whip-update-meta">
                    <span class="whip-type-badge whip-type-${typeKey}" data-filter-type="${typeKey}">${typeLabel}</span>
                    <span class="whip-update-title">${escapeHtml(item.title)}</span>
                    ${whenStr ? `<span class="whip-update-time">${escapeHtml(whenStr)}</span>` : ''}
                </div>
                ${schedHtml}
                <div class="whip-update-body">${sanitizeHtml(item.body)}</div>
            </div>`;
    }).join('');
}

function renderWhipFilterDropdown() {
    const dropdown = document.getElementById('whip-filter-dropdown');
    if (!dropdown) return;

    const presentTypes = [...new Set(whipFloorItems.map(it => (it.noticeType || 'floor').toLowerCase()))];
    const allTypes = ['floor', 'daily', 'nightly', 'weekly'].filter(t => presentTypes.includes(t));

    // The shared filter control (`.bills-sort-switcher`), each option in its notice type's own colour (`data-tone`): washed out until chosen
    const chips = [
        `<button class="bills-sort-btn${whipNoticeFilter === null ? ' active' : ''}" data-filter-type="all" data-tone="all">ALL</button>`,
        ...allTypes.map(t => {
            const label = WHIP_NOTICE_TYPE_LABEL[t] || t.toUpperCase();
            return `<button class="bills-sort-btn${whipNoticeFilter === t ? ' active' : ''}" data-filter-type="${t}" data-tone="${t}">${label}</button>`;
        }),
    ];
    dropdown.innerHTML = `<div class="whip-filter-inner"><div class="bills-sort-switcher tone-switcher">${chips.join('')}</div></div>`;
    dropdown.hidden = false;
}

function setWhipFilter(type) {
    whipNoticeFilter = (type === 'all' || type === whipNoticeFilter) ? null : type;
    const btn = document.getElementById('whip-filter-btn');
    if (btn) {
        btn.classList.toggle('active', whipNoticeFilter !== null);
        btn.dataset.activeFilter = whipNoticeFilter || '';
    }
    // Re-render chips in-place so active state updates without closing drawer
    renderWhipFilterDropdown();
    renderWhipNoticesFeed(whipFloorItems);
}
