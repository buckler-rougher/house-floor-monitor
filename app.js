// Dome Watch - Single Vote Tracker

// Helpers both boards share (lib/util.js). Declared first so nothing can reach them early.
const { escapeHtml, setIfChanged, MONTH_NAMES, DAY_NAMES, fmtDate, fmtDateLong } = globalThis.BoardUtil;
// A bill number as the owner's style guide writes it: "HR 123", "S 123", "H.Res. 123". Display only; keys and data attributes keep the source's spelling (lib/bill-id.js).
const billLabel = (x) => (globalThis.BillId ? globalThis.BillId.label(x) : String(x == null ? '' : x));


// The groups of the Bills panel, in the order they are drawn. The first three are the Majority Leader's schedule; ALSO ON THE FLOOR is what the Clerk's floor log shows the House taking
// up that the schedule never listed (the Worker's offScheduleBills). Every place that looks a bill up across the groups, or updates one from the proceedings, reads this one list.
const BILL_GROUPS = ['ruleBills', 'suspensionBills', 'mayBeConsideredBills', 'alsoOnFloorBills'];
// A status the floor has settled: passed, failed, or disposed of (the House set it aside without adopting it: tabled, or referred to committee).
const isFinalBillStatus = (s) => s === 'passed' || s === 'failed' || s === 'disposed';

// Shared member photo placeholder: US flag (left) + person silhouette, scales to any size
// The Office of the Clerk's quill, lifted out of their wordmark where it forms
// the K. Inline and drawn in currentColor so it takes the row's colour and dims
// with every other state, which a flat image could not do; the source art is
// solid navy and would vanish against this panel.
const CLERK_QUILL = `<svg class="pip-speaker-quill" viewBox="0 0 38.82 51.71" fill="currentColor" aria-hidden="true"><path transform="translate(-153.94152,-0.020019)" d="m 167.11,18.28 c -7,9.88 -10.38,21.33 -11.93,28.17 l -1.22755,4.836119 a 0.35545882,0.35545882 52.153335 0 0 0.34414,0.442911 l 0.40824,4.57e-4 c 0.26243,2.94e-4 0.51457,-0.208562 0.5698,-0.465106 0.67491,-3.13484 2.60619,-8.850302 4.74537,-11.474362 2.92,-3.58 13.79,-7.75 19,-14.62 -5.02052,0.640969 -9.95418,1.838329 -14.71,3.57 3.39,-2.75 9.55,-5.85 17.16,-7.67 0.95314,-2.400178 1.60478,-4.909346 1.94,-7.47 -4.06722,0.666082 -8.06187,1.717482 -11.93,3.14 3.86036,-2.873623 8.19176,-5.05286 12.8,-6.44 0.38845,-1.1089223 0.88413,-2.1773136 1.48,-3.19 1.74,-3 7,-7.09 7,-7.09 0,0 -14.61,2.59 -25.65,18.26 z"/></svg>`;

// Font Awesome's "legal" (a gavel) from Wikimedia Commons (Legal_font_awesome.svg), in currentColor
const GAVEL_SVG = '<svg viewBox="0 -256 1792 1792" aria-hidden="true"><g transform="matrix(1,0,0,-1,-7.5932203,1262.6441)"><path fill="currentColor" d="m 1771,0 q 0,-53 -37,-90 l -107,-108 q -39,-37 -91,-37 -53,0 -90,37 l -363,364 q -38,36 -38,90 0,53 43,96 L 832,608 706,482 q -14,-14 -34,-14 -20,0 -34,14 2,-2 12.5,-12 10.5,-10 12.5,-13 2,-3 10,-11.5 8,-8.5 10,-13.5 2,-5 6,-13.5 4,-8.5 5.5,-16.5 1.5,-8 1.5,-18 0,-38 -28,-68 -3,-3 -16.5,-18 Q 638,283 632.5,277.5 627,272 614,261 q -13,-11 -22,-15.5 -9,-4.5 -22,-9 -13,-4.5 -26,-4.5 -40,0 -68,28 L 68,668 q -28,28 -28,68 0,13 4.5,26 4.5,13 9,22 4.5,9 15.5,22 11,13 16.5,18.5 5.5,5.5 20.5,19 15,13.5 18,16.5 30,28 68,28 10,0 18,-1.5 8,-1.5 16.5,-5.5 8.5,-4 13.5,-6 5,-2 13.5,-10 8.5,-8 11.5,-10 3,-2 13,-12.5 10,-10.5 12,-12.5 -14,14 -14,34 0,20 14,34 l 348,348 q 14,14 34,14 20,0 34,-14 -2,2 -12.5,12 -10.5,10 -12.5,13 -2,3 -10,11.5 -8,8.5 -10,13.5 -2,5 -6,13.5 -4,8.5 -5.5,16.5 -1.5,8 -1.5,18 0,38 28,68 3,3 16.5,18 13.5,15 19,20.5 5.5,5.5 18.5,16.5 13,11 22,15.5 9,4.5 22,9 13,4.5 26,4.5 40,0 68,-28 l 408,-408 q 28,-28 28,-68 0,-13 -4.5,-26 -4.5,-13 -9,-22 -4.5,-9 -15.5,-22 -11,-13 -16.5,-18.5 -5.5,-5.5 -20.5,-19 -15,-13.5 -18,-16.5 -30,-28 -68,-28 -10,0 -18,1.5 -8,1.5 -16.5,5.5 -8.5,4 -13.5,6 -5,2 -13.5,10 -8.5,8 -11.5,10 -3,2 -13,12.5 -10,10.5 -12,12.5 14,-14 14,-34 0,-20 -14,-34 L 928,704 1184,448 q 43,43 96,43 52,0 91,-37 L 1734,91 q 37,-39 37,-91 z"/></g></svg>';
const MEMBER_PHOTO_PLACEHOLDER = `<svg viewBox="0 0 28 28" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg"><rect width="28" height="28" fill="#2a3a5c"/><g transform="translate(-1.5 0)"><rect y="0" width="12" height="4" fill="#a83a45"/><rect y="4" width="12" height="4" fill="#cfd4e0"/><rect y="8" width="12" height="4" fill="#a83a45"/><rect y="12" width="12" height="4" fill="#cfd4e0"/><rect y="16" width="12" height="4" fill="#a83a45"/><rect y="20" width="12" height="4" fill="#cfd4e0"/><rect y="24" width="12" height="4" fill="#a83a45"/><rect width="5" height="12" fill="#34407a"/><rect x="9" width="19" height="28" fill="#2a3a5c" opacity="0.6"/></g><circle cx="15.5" cy="11" r="5" fill="#9fb0c4"/><path d="M4.5 28C4.5 20 9.5 17 15.5 17C21.5 17 26.5 20 26.5 28Z" fill="#9fb0c4"/></svg>`;

// Current Congress number; auto-advances on Jan 3 of each odd year.
// 119th started Jan 3, 2025; 120th starts Jan 3, 2027; no code change needed.
const CURRENT_CONGRESS = CongressClock.congressAt(Date.now());   // noon Eastern on 3 January of each odd year: lib/congress-clock.js, loaded before this file
// A law can move the day a Congress convenes (lib/convening-law.js, found by the Worker): ask it, and reload at the moment the Congress changes, so every link and label is the new one's, open tab or not.
CongressClock.watch('https://api.evanhollander.org/house-floor/api/congress-clock', () => location.reload());
// Ordinal slug for congress.gov URLs, e.g. "119th-congress", "121st-congress"
const CURRENT_CONGRESS_SLUG = (function(n) {
    const s = n % 100;
    if (s >= 11 && s <= 13) return `${n}th-congress`;
    const r = n % 10;
    if (r === 1) return `${n}st-congress`;
    if (r === 2) return `${n}nd-congress`;
    if (r === 3) return `${n}rd-congress`;
    return `${n}th-congress`;
}(CURRENT_CONGRESS));

// Guard against unnecessary DOM thrashing; skip innerHTML update if content unchanged
// Set a member profile link, showing friendly text instead of raw URL
// Put a photograph in a panel, and do nothing at all if it is already there.
//
// Every one of these panels refreshes on each poll of the proceedings feed, a few
// times a minute, and each one set opacity to 0 and then assigned src. Assigning
// the SAME src does not fire load again, so the picture faded out and stayed out
// until something else happened to change; which on screen is a photograph
// blinking every few seconds. The Speaker pro tempore's is the one anybody
// notices, because that panel is up for long stretches, but it was all of them.
//
// Guarding on the URL is what the speaker row under the video already does, for
// the same reason. Doing it once here rather than nine times is also why the nine
// copies could drift: one of them faded to nothing on error instead of falling
// back to the placeholder.
function setMemberPhoto(img, url, alt, placeholder) {
    if (!img) return;
    if (!url) {
        img.style.display = 'none';
        delete img.dataset.photo;
        if (placeholder) placeholder.style.display = placeholder.dataset.shown || 'flex';
        return;
    }
    if (img.dataset.photo === url) {          // already showing this person
        if (alt) img.alt = alt;
        return;
    }
    delete img.dataset.photoFallback; delete img.dataset.fbTried;
    img.dataset.photo = url;
    img.style.display = 'block';
    img.style.opacity = '0';
    img.onload = () => {
        img.style.opacity = '1';
        if (placeholder) placeholder.style.display = 'none';
    };
    img.onerror = () => {
        if (img.dataset.photoFallback && !img.dataset.fbTried) { img.dataset.fbTried = '1'; return; }   // a senator: lib/actions.js has already asked the Biographical Directory
        img.style.display = 'none';
        delete img.dataset.photo;             // so a retry is possible
        if (placeholder) placeholder.style.display = placeholder.dataset.shown || 'flex';
    };
    img.src = url;
    if (alt) img.alt = alt;
}

function setMemberProfileLink(el, url) {
    if (!el) return;
    const words = (t) => (globalThis.SourcePop && el.classList.contains('source-link') ? SourcePop.retext(el, t) : (el.textContent = t));
    if (!url || url === '#') {
        el.href = '#';
        el.classList.remove('source-link', 'has-tail', 'ext');
        delete el.dataset.tied;
        el.textContent = '--';
        return;
    }
    el.href = url;
    // the link-out arrow is the board's own (lib/source-pop.js), not a typed one
    el.classList.add('ext');
    if (!el.classList.contains('source-link')) { el.textContent = url.includes('congress.gov') ? 'View on Congress.gov' : 'View profile'; globalThis.SourcePop?.decorateExt(el.parentNode); }
    else words(url.includes('congress.gov') ? 'View on Congress.gov' : 'View profile');
}

const DEBUG_LOG_ALLOW = [
    'SSE connection opened',
    'SSE data received:',
    'SSE disconnected, falling back to polling',
    'DomeWatch response:',
    'DomeWatch payload:',
    'SSE error:',
    'Failed to start SSE streaming:',
    'Fetch floor data failed:',
    // Voting days
    'Today:', 'Today event found:', 'All events:', 'Is fly-in day:', 'Event summary:',
    'Final todayStatus:', 'Updating session status to:', 'Session text element:', 'Session status updated to:',
    // Timer
    '=== TIMER UPDATE', 'Timer data:', 'Timer element:', 'Timer value:',
    'Timestamp:', 'Seconds remaining:', 'Timer data available:', 'Timer element available:',
    // Bills
    '=== BILLS FETCH START ===', 'Rule bills list element:', 'Suspension bills list element:',
    'Bills API response:', 'Found ', 'Vote map state updated:',
    // Debate section debug
    '[debate]', '[debate-nav]', '[bills→debate]',
];

const __originalConsoleLog = console.log.bind(console);
console.log = (...args) => {
    const first = String(args[0] ?? '');
    if (DEBUG_LOG_ALLOW.some(prefix => first.startsWith(prefix))) {
        __originalConsoleLog(...args);
    }
};

// Update Today's Date
function updateTodayDate() {
    if (elements.todayDate) {
        elements.todayDate.textContent = fmtDateLong(new Date());
    }
    
    // Update source links with dynamic year
    updateSourceLinks();
}

// Update source links with current year
function updateSourceLinks() {
    const currentYear = new Date().getFullYear();
    const clerkUrl = `https://clerk.house.gov/evs/${currentYear}/index.asp`;
    document.querySelectorAll('a[href*="clerk.house.gov/evs/"]').forEach(a => {
        a.href = clerkUrl;
    });
}

// Fetch House Voting Days
async function fetchVotingDays() {
    try {
        // Fetch voting days data from worker
        const response = await fetch(VOTING_DAYS_CONFIG.workerUrl);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        
        const data = await response.json();
        if (data.error) {
            throw new Error(data.error);
        }
        
        // Convert voting days to events format
        const events = data.votingDays.map(item => ({ 
            date: item.date, 
            summary: item.summary || 'Vote Day'
        }));
        
        // Determine today's session status
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        
        let todayStatus = 'unknown';
        let todayEvent = null;
        
        // Find today's events (there may be multiple)
        const todayEvents = [];
        for (const event of events) {
            const [ey, em, ed] = event.date.split('-').map(Number);
            const eventDate = new Date(ey, em - 1, ed);
            
            if (eventDate.getTime() === today.getTime()) {
                todayEvents.push(event);
            }
        }
        
        // Prioritize fly-in events if multiple exist for today
        if (todayEvents.length > 0) {
            const flyInEvent = todayEvents.find(event =>
                event.summary.toLowerCase().includes('fly-in')
            );
            todayEvent = flyInEvent || todayEvents[0];
        }

        const lastActualVoteDate = data.lastActualVoteDate || null;

        if (todayEvent) {
            // Determine if it's a fly-in day
            const isFlyIn = checkIfFlyInDay(today, events);

            const isWeekend = today.getDay() === 0 || today.getDay() === 6;
            const summaryLower = todayEvent.summary.toLowerCase();

            // Explicit ICS event type wins over the gap heuristic.
            // Check named types first so e.g. a pro-forma session that happens
            // to fall after a multi-day gap isn't misclassified as fly-in.
            if (/pro[- ]forma/i.test(todayEvent.summary)) {
                todayStatus = 'pro-forma';
            } else if (!isWeekend && (isFlyIn || summaryLower.includes('fly-in') || summaryLower.includes('fly in'))) {
                todayStatus = 'fly-in';
                // Promote airport delays panel on fly-in days
                const absenteePanel = document.getElementById('absentee');
                const airportPanel = document.getElementById('airport-delays');
                if (absenteePanel && airportPanel && absenteePanel.nextElementSibling !== airportPanel) {
                    absenteePanel.insertAdjacentElement('afterend', airportPanel);
                }
            } else if (summaryLower.includes('added')) {
                todayStatus = 'added-votes';
            } else if (isWeekend) {
                todayStatus = 'no-session';
            } else {
                todayStatus = 'in-session';
            }
        } else {
            todayStatus = 'no-session';
        }
        
        votingDaysData = {
            days: events,
            lastUpdated: new Date(),
            currentSessionStatus: todayStatus
        };

        setVotingCalendarData(events
            .map(item => {
                const summary = (item.summary || '')
                    .replace(/[^a-z0-9 ]+/gi, ' ')
                    .replace(/\s+/g, ' ')
                    .trim()
                    .toLowerCase();
                let type = null;
                if (/fly.?in/.test(summary)) {
                    type = 'fly-in';
                } else if (/fly.?out/.test(summary)) {
                    type = 'fly-out';
                } else if (/added|additional/.test(summary) && /vote/.test(summary)) {
                    type = 'added';
                } else if (/cancel/.test(summary) && /vote/.test(summary)) {
                    type = 'cancelled';
                } else if (/vote|voting/.test(summary)) {
                    type = 'vote-day';
                }
                return {
                    ...item,
                    type
                };
            })
            // setData() redraws the grid and the week strip itself.
            .filter(item => item.type));

        updateSessionStatus();
        
    } catch (error) {
        console.error('Error fetching voting days:', error);
        updateSessionStatus('error');
    }
}

// The calendar grid, week strip and month nav live in lib/voting-calendar.js so
// the Senate board renders the same calendar from its own session days. Items
// go in through setData(); the rendering is not duplicated.
const { setData: setVotingCalendarData, renderThisWeek, renderVotingDaysCalendar } = globalThis.VotingCalendar;

// Fly-in day = today is on the ICS calendar but yesterday is not.
// Simple calendar check; no KV heuristics.
function checkIfFlyInDay(today, events) {
    const pad = n => String(n).padStart(2, '0');
    const toStr = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;

    if (!events.some(e => e.date === toStr(today))) return false;

    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    return !events.some(e => e.date === toStr(yesterday));
}

// Update Session Status Display
function updateSessionStatus(status = null) {
    if (!elements.sessionText) return;
    
    const sessionStatus = status || votingDaysData.currentSessionStatus;

    // On a day with no session the board is legitimately empty, which looks
    // indistinguishable from a broken site to anyone arriving for the first
    // time. Point them at the demo instead, and only then -- a live vote needs
    // the space far more than an advert for a simulation of one.
    const demoPrompt = document.getElementById('session-demo-prompt');
    if (demoPrompt) demoPrompt.hidden = (sessionStatus !== 'no-session');
    
    // Update session status based on voting days calendar
    const proFormaHelp = document.getElementById('pro-forma-help');
    if (proFormaHelp) proFormaHelp.classList.toggle('is-off', !(sessionStatus === 'pro-forma' && (InfoPopup.has('pro-forma') || inFixtures())));

    switch (sessionStatus) {
        case 'fly-in':
            elements.sessionText.textContent = 'FLY-IN DAY';
            break;
        case 'in-session':
            elements.sessionText.textContent = 'IN SESSION';
            break;
        case 'pro-forma':
            elements.sessionText.textContent = 'PRO-FORMA SESSION';
            break;
        case 'added-votes':
            elements.sessionText.textContent = 'IN SESSION';
            break;
        case 'no-session':
            elements.sessionText.textContent = 'OUT OF SESSION';
            break;
        case 'error':
            elements.sessionText.textContent = 'SESSION UNKNOWN';
            break;
        default:
            elements.sessionText.textContent = 'SESSION UNKNOWN';
            break;
    }
    updateNextSessionCountdown();
}

function parseNextSessionFromProceedings(items) {
    if (!Array.isArray(items) || items.length === 0) return null;
    const latest = items[0];
    const text = (latest?.description || '').replace(/\s+/g, ' ').trim();
    const match = text.match(/next meeting is scheduled for\s+(.+?)\s+on\s+([A-Za-z]+\s+\d{1,2},\s+\d{4})\s*\.?$/i);
    if (!match) return null;

    const timeText = match[1]
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\b([ap])\.m\.?/ig, (_, ap) => `${ap.toUpperCase()}M`)
        .replace(/\b([ap])m\b/ig, (_, ap) => `${ap.toUpperCase()}M`);
    const dateText = match[2].replace(/\s+/g, ' ').trim();
    const parsed = new Date(`${dateText} ${timeText}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

// API Configuration
const API_CONFIG = {
    corsProxy: 'https://proxy.pmzzg4fpnj.workers.dev/proxy?url=',
    refreshInterval: 30000, // 30 seconds
    fallbackMode: true
};


// State for DomeWatch floor data
// The election of the Speaker is a roll by candidate, not yeas and nays: its "roll call" (the Clerk's roll 2) must not reach the vote panel as a vote, live or in the Time Machine, as the last
// vote or the current one. lib/speaker-panel.js is its display. Returns the roll call and counts to use.
const isSpeakerElectionRoll = (rc, counts, now) => !!rc && (/election\s+of\s+(?:the\s+|a\s+)?speaker/i.test(rc.question || '')
    // a quorum call ("Call by States") that is OVER has present votes and no yeas or nays: not a vote to keep showing as the last one. One under way (the floor says voting) is shown: that is the
    // live roll of the opening day's quorum.
    || (/call\s+by\s+states|quorum/i.test(rc.question || '') && counts && counts.totals && !(Number(counts.totals.yeas) || 0) && !(Number(counts.totals.nays) || 0)
        && !/vot/i.test(`${(now && (now.value || now.text)) || ''}`)));

let floorData = {
    lastUpdated: null,
    currentStatus: null,
    rollCall: null,
    voteCounts: null,
    timer: null,
    timeline: null
};

// ── Roll call log ─────────────────────────────────────────────────────────────
// Tracks DomeWatch vote counts per roll call. Overwrites current roll's entry
// as tallies stream in; finalises and starts a new entry when roll number changes.
let rollLog = [];           // in-memory mirror of what's been POSTed to worker
let rollLogCurrentRoll = null; // roll number we're currently tracking
let workerRollLog = [];     // the Worker's log as it last arrived; rollLog is this plus the Clerk's rolls it has no entry for

// The Worker saves a roll only while its poll sees the vote (and the stream's Durable Object can be out of quota for a day), so its log can miss rolls the House has taken: on 15 December three of
// the day's five (358, 361, 362) were never saved, and the rows for them read pending beside rows that had results. The Clerk's own roll calls (/api/house-rolls) have every roll with its party
// splits, so a roll the log lacks, or still holds only as a provisional tally, is taken from there in the log's own shape and every lookup below finds it as before.
let clerkRolls = [];
let clerkRollsAt = 0;
function clerkRollEntry(r) {
    const party = (p) => ({ yeas: p?.yeas || 0, nays: p?.nays || 0, present: p?.present || 0, notVoting: p?.notVoting || 0 });
    return {
        roll: String(r.roll),
        bill: null,   // the Worker's `bill` is a title; the question names the measure ("H RES 1699 - On Agreeing to the Resolution")
        question: [r.legis, r.question].filter(Boolean).join(' - '),
        totals: party(r.totals), dem: party(r.parties?.D), rep: party(r.parties?.R), ind: party(r.parties?.I),
        result: r.result, updatedAt: new Date().toISOString(), provisional: false, tallySource: 'clerk-roll',
    };
}
function mergeClerkRolls(entries, clerk) {
    if (!clerk.length) return entries;
    const have = new Map(entries.map((e) => [String(e.roll), e]));
    const added = clerk.filter((c) => { const e = have.get(c.roll); return !e || e.provisional === true; });
    if (!added.length) return entries;
    const replaced = new Set(added.map((c) => c.roll));
    return [...entries.filter((e) => !replaced.has(String(e.roll))), ...added].sort((a, b) => Number(a.roll) - Number(b.roll));
}
// Asked for only while a Vote Series row is pending with a later row already decided or on the floor (a gap, not a vote simply not taken yet), at most once every 90 seconds.
async function refreshClerkRolls() {
    if (Date.now() - clerkRollsAt < 90_000) return;
    clerkRollsAt = Date.now();
    const day = (d) => d.toLocaleDateString('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
    const days = new Set([day(new Date()), ...(typeof whipFloorItems !== 'undefined' && whipFloorItems[0]?.publishedAt ? [day(new Date(whipFloorItems[0].publishedAt))] : [])]);
    try {
        const got = [];
        for (const d of days) {
            const r = await fetch('https://api.evanhollander.org/house-floor/api/house-rolls?date=' + encodeURIComponent(d));
            if (r.ok) got.push(...((await r.json()).rolls || []));
        }
        clerkRolls = got.map(clerkRollEntry);
        rollLog = mergeClerkRolls(workerRollLog, clerkRolls);
        applyRollLogToBills(rollLog, getActiveRollNumber());
        updateVoteTimelineStatus();
    } catch (e) { clerkRollsAt = Date.now() - 60_000; }   // try again in 30 seconds
}

// floorData.rollCall stays populated with the LAST roll's info indefinitely; DomeWatch
// doesn't clear it just because the vote concluded or the House adjourned. Treating its
// mere presence as "this roll is still in progress" (as every call site here used to)
// means a roll's real, final result can never be read out of rollLog once the House
// moves on: the "skip the active roll" guards below would skip it forever. Only trust
// rollCall.number as "active" when the floor status itself says a vote is underway;
// matching the same currentStatus check worker.js's maybeWriteRollLog already uses.
// A roll-log entry the Worker has not yet replaced with the Clerk's final roll call is only the last tally seen while the vote was open (it read 211–211 and "failed" for a
// previous question that passed). It decides nothing for ten minutes; after that, the Clerk has either replaced it or is not going to.
const isProvisionalRoll = (e) => !!e && e.provisional === true && Date.now() - new Date(e.updatedAt || 0).getTime() < 10 * 60 * 1000;
function isFloorVoteInProgress() {
    const status = floorData?.currentStatus?.value || floorData?.now?.value;
    return status === 'vote' || status === 'voting';
}

// Whether a saved roll passed. The Clerk's own verdict when the entry carries one; otherwise the rule of its question: a motion to suspend the rules needs two thirds of those voting, anything else a
// majority. Comparing yeas with nays alone read roll 362 (H.Res. 1696, 220‒202, two thirds not reached) as PASSED.
function rollPassed(entry) {
    const verdict = String(entry?.result || '');
    if (/^(?:passed|agreed)/i.test(verdict)) return true;
    if (/^(?:failed|rejected|not agreed)/i.test(verdict)) return false;
    const yeas = entry?.totals?.yeas || 0, nays = entry?.totals?.nays || 0;
    return /suspend/i.test(entry?.question || '') ? yeas * 3 >= (yeas + nays) * 2 : yeas > nays;
}
function getActiveRollNumber() {
    if (!isFloorVoteInProgress()) return null;
    return floorData?.rollCall?.number ? String(floorData.rollCall.number) : null;
}

// Called by both the initial REST load and the SSE event: roll-log handler.
function applyRollLogData(entries) {
    if (!Array.isArray(entries)) return;
    workerRollLog = entries;
    rollLog = mergeClerkRolls(entries, clerkRolls);
    const activeRoll = getActiveRollNumber();
    const isSubstantive = e => {
        if (activeRoll && String(e.roll) === activeRoll) return false;
        const total = (e.totals?.yeas || 0) + (e.totals?.nays || 0);
        if (total < 150) return false;
        const q = (e.question || '').toLowerCase();
        if (/motion to (commit|recommit|table)|previous question|ordering the previous/i.test(q)) return false;
        return true;
    };
    const last = [...rollLog].reverse().find(isSubstantive) || rollLog[rollLog.length - 1];
    if (last && !_lastVoteAbsences) {
        _lastVoteAbsences = {
            d: last.dem?.notVoting ?? '--',
            r: last.rep?.notVoting ?? '--',
            i: last.ind?.notVoting ?? 0,
            roll: last.roll || null,
            question: last.question || null,
        };
        updateLastVoteAbsencesDisplay();
    }
    applyRollLogToBills(rollLog, activeRoll);
    updateVoteTimelineStatus(); // refresh absence badges with newly loaded data
}

// Cold-DO fallback only (see the SSE 'connected' listener); one combined request
// instead of separate roll-log/whip-floor-updates/whip-notices-feed calls.
// When the live stream's Durable Object is out of quota (Cloudflare's free tier, 3 December 2026: "Exceeded allowed volume of requests in Durable Objects free tier"), the
// stream's first event says so (sourceOfTruth 'worker-singleton-fallback') and it carries only the DomeWatch votes: no bills, rules, whip notices, or proceedings ever
// arrive, so those panels sat on their loading state all day. Then the page asks for them itself, on a timer, and hands each answer to the handler the stream's event
// would have reached, so nothing else changes. The timers stop when a stream connects with the Durable Object working again.
let restFallbackTimers = null;
function stopRestFallback() {
    if (!restFallbackTimers) return;
    restFallbackTimers.forEach(clearInterval);
    restFallbackTimers = null;
}
function startRestFallback(es) {
    if (restFallbackTimers) return;
    const base = 'https://api.evanhollander.org/house-floor/api';
    const get = (path) => fetch(base + path).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const push = (type, data) => { if (data) es.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) })); };
    const bills = async () => {
        const [b, rules, whip] = await Promise.all([get('/bills'), get('/rules'), get('/whip-notices')]);
        if (b && !b.error) push('bills', { bills: b, rules, whip });
    };
    const proceedings = async () => { const p = await get('/proceedings'); if (p && !p.error) push('proceedings', p); };
    // The floor updates and daily notices too: with the stream out nothing else refreshes them, and the panel stayed on an older notice for as long as the page was open.
    const whipFeed = async () => {
        const [floor, notices] = await Promise.all([get('/whip-floor-updates'), get('/whip-notices-feed')]);
        if (floor && notices && !floor.error) push('whip-feed', { floor: floor.items || [], notices: notices.items || [] });
    };
    // The roll log too: it is the votes' results, and the page asked for it once at most (the connected event's cold start), so in this mode a row for a roll taken after the page opened read pending all day.
    const rolls = async () => { const r = await get('/roll-log'); if (r && Array.isArray(r.entries)) push('roll-log', r); };
    bills();
    proceedings();
    whipFeed();
    rolls();
    // Every open tab polls while the stream is out, and each request counts against the Worker's daily allowance on the free plan, so: a hidden tab does not ask, and the pace is a minute and a half for the
    // proceedings and six minutes for the bills.
    restFallbackTimers = [setInterval(() => { if (!document.hidden) bills(); }, 360_000), setInterval(() => { if (!document.hidden) proceedings(); }, 90_000), setInterval(() => { if (!document.hidden) whipFeed(); }, 90_000), setInterval(() => { if (!document.hidden) rolls(); }, 90_000)];
}

async function loadColdStartBundle(wantRollLog, wantWhipFeed) {
    try {
        const resp = await fetch('https://api.evanhollander.org/house-floor/api/cold-start-bundle');
        const data = await resp.json();
        if (wantRollLog) applyRollLogData(data.rollLog || []);
        if (wantWhipFeed) applyWhipFeedData({ floor: data.whipFloor || [], notices: data.whipNotices || [] });
    } catch(e) { console.error('[loadColdStartBundle]', e); }
}

function applyRollLogToBills(entries, activeRoll) {
    if (!Array.isArray(entries) || !billsData) return;
    // Bill-id matching lives in lib/bill-id.js: the roll-call question spells
    // ids "H RES 1499" while the schedule spells them "H. Res. 1499", and
    // comparing those raw is what hid every resolution's result here.
    let changed = false;
    for (const entry of entries) {
        if (activeRoll && String(entry.roll) === activeRoll) continue; // skip active vote
        const q = entry.question || '';

        // Motion to commit/recommit: update the MTR indicator but skip bill passage logic
        if (/motion to (?:re)?commit/i.test(q)) {
            const yeas = entry.totals?.yeas || 0;
            const nays = entry.totals?.nays || 0;
            if (yeas + nays > 0) {
                // Try question string first, then fall back to the dedicated bill field.
                // parseBillId directly, not billIdFromRollCallQuestion; an MTR is a
                // procedural motion, which that helper deliberately rejects, and here
                // the procedural motion is exactly what we are recording.
                const qm = BillId.parseBillId(q, { anchored: true })
                        || (entry.bill ? BillId.parseBillId(entry.bill) : null);
                const bid = qm ? qm.normalized : null;
                if (bid) {
                    const existing = motionsToRecommit.get(bid);
                    const status = yeas > nays ? 'passed' : 'failed';
                    if (!existing || existing.status === 'pending' || !existing.type) {
                        const mtrType = /recommit/i.test(q) ? 'recommit' : 'commit';
                        const mtrData = { type: mtrType, status, voteText: `${yeas}‒${nays}` };
                        motionsToRecommit.set(bid, mtrData);
                        // Persist onto bill object so it survives proceedings rollover
                        for (const key of BILL_GROUPS) {
                            const bill = (billsData[key] || []).find(b => normalizeBillIdForRules(b.id) === bid);
                            if (bill) { bill.mtr = mtrData; break; }
                        }
                        saveMtrToStorage();
                        changed = true;
                    }
                }
            }
            continue;
        }

        const yeas = entry.totals?.yeas || 0;
        const nays = entry.totals?.nays || 0;
        if (yeas + nays === 0) continue;
        // null for procedural motions and amendment votes; both name a bill
        // number without being a vote on the bill itself.
        const billNorm = BillId.billIdFromRollCallQuestion(q);
        if (!billNorm) continue;
        const parsedQ = BillId.parseBillId(q, { anchored: true });
        const billId = parsedQ.display;
        const isSuspension = /suspend/i.test(q);
        const required = isSuspension ? Math.ceil((yeas + nays) * 2 / 3) : Math.floor((yeas + nays) / 2) + 1;
        const passed = yeas >= required;
        for (const key of BILL_GROUPS) {
            const bill = (billsData[key] || []).find(b => normalizeBillIdForRules(b.id) === billNorm);
            if (bill && !isFinalBillStatus(bill.status)) {
                bill.status = passed ? 'passed' : 'failed';
                bill.latestAction = passed ? `Passed (Roll Call ${entry.roll}): ${yeas}‒${nays}` : `Failed (Roll Call ${entry.roll}): ${yeas}‒${nays}`;
                changed = true;
            }
        }
        // Also handle H.Res. rule passage
        if (/^H\.Res\.\s*\d+$/i.test(billId)) {
            const hresNum = billId.match(/(\d+)/)?.[1];
            if (hresNum) {
                for (const e of specialRulesMap.values()) {
                    if (String(e.hresNum) === String(hresNum) && e.ruleStatus !== 'passed' && e.ruleStatus !== 'failed') {
                        e.ruleStatus = passed ? 'passed' : 'failed';
                        e.passageVote = `${yeas}‒${nays}`;
                        e.passageRoll = entry.roll;
                        changed = true;
                    }
                }
            }
        }
    }
    if (changed) updateBillsDisplay();
}

// ─────────────────────────────────────────────────────────────────────────────

// SSE streaming state
let sseConnection = null;
let isStreaming = false;
let lastSseTallyAt  = 0;   // ms timestamp of last vote.tally received (for stale detection)
let lastFloorSseAt  = 0;   // ms timestamp of last event: floor received from DO
let _lastVoteAbsences = null;  // { d, r, roll, question }; committed when vote ends
let _stagedVoteAbsences = null; // staging: updated every tally, never shown directly
let _wasInVote = false;         // tracks vote→non-vote transition
let lastSseReconnectAt = 0; // ms timestamp of last watchdog-forced reconnect (loop guard only)
let sseReconnectCount = 0; // how many times we've reconnected to the SSE endpoint
let lastFloorPollAt   = 0; // ms timestamp of last REST floor poll (for countdown display)

// ── Connection dashboard tooltip ──────────────────────────────────────────────
(function initConnectionDashboard() {
    const trigger   = document.getElementById('brand-trigger');
    const dashboard = document.getElementById('connection-dashboard');
    if (!trigger || !dashboard) return;

    const $ = (id) => document.getElementById(id);
    let tickInterval  = null;
    let hideTimer     = null;
    let workerStatus  = null; // cached from last /status fetch
    const POLL_MS     = () => window._pollModeState?.intervalMs || 10_000; // mirrors server adaptive interval

    function badge(cls, text) {
        return `<span class="conn-dash-badge ${cls}">${text}</span>`;
    }

    function ago(ms) {
        if (!ms) return '—';
        const s = Math.round((Date.now() - ms) / 1000);
        if (s < 5)  return 'just now';
        if (s < 60) return `${s}s ago`;
        const m = Math.floor(s / 60);
        return `${m}m ${s % 60}s ago`;
    }

    function isoAgo(iso) {
        if (!iso) return '—';
        return ago(new Date(iso).getTime());
    }

    function render() {
        // ── Your browser ──────────────────────────────────────────────────────
        const rs     = sseConnection ? sseConnection.readyState : -1;
        const isLive = rs === EventSource.OPEN;
        const isConn = rs === EventSource.CONNECTING;

        const dot = $('cd-dot');
        if (dot) {
            dot.className = 'conn-dash-dot ' +
                (isLive ? 'state-live' : isConn ? 'state-connecting' : 'state-error');
        }
        const statusEl = $('cd-status');
        if (statusEl) {
            statusEl.textContent = isLive ? 'Live stream active' : isConn ? 'Connecting…' : 'Disconnected';
        }

        const streamEl = $('cd-stream');
        if (streamEl) {
            streamEl.innerHTML = isLive ? badge('green', 'SSE connected') :
                                 isConn ? badge('amber', 'connecting') :
                                          badge('red', 'disconnected');
        }

        const lastDataEl = $('cd-last-data');
        if (lastDataEl) {
            const dataTs = floorData?.lastUpdated ? floorData.lastUpdated.getTime() : 0;
            lastDataEl.textContent = dataTs ? ago(dataTs) : '—';
        }

        const reconnEl = $('cd-reconnects');
        if (reconnEl) reconnEl.textContent = sseReconnectCount === 0 ? 'none' : String(sseReconnectCount);

        // ── Worker (server) ───────────────────────────────────────────────────
        const ws = workerStatus;
        const upstreamEl = $('cd-upstream');
        if (upstreamEl) {
            upstreamEl.innerHTML = ws == null ? '—' :
                ws.upstreamConnected ? badge('green', 'connected') : badge('red', 'disconnected');
        }

        const clientsEl = $('cd-clients');
        if (clientsEl) {
            if (ws == null) { clientsEl.textContent = '—'; }
            else {
                const n = ws.connectedClients ?? '?';
                clientsEl.textContent = `${n} browser${n !== 1 ? 's' : ''}`;
            }
        }

        const srvReconnEl = $('cd-srv-reconnects');
        if (srvReconnEl) {
            if (ws == null) { srvReconnEl.textContent = '—'; }
            else {
                const n = ws.upstreamReconnects ?? 0;
                srvReconnEl.textContent = n === 0 ? 'none' : String(n);
            }
        }

        const lastEventEl = $('cd-last-event');
        if (lastEventEl) lastEventEl.textContent = ws?.lastEventAt ? isoAgo(ws.lastEventAt) : '—';

        // ── Floor ─────────────────────────────────────────────────────────────
        const floorStatusEl = $('cd-floor-status');
        if (floorStatusEl) {
            const val  = floorData?.currentStatus?.value || '';
            const text = floorData?.currentStatus?.text  || val || '—';
            floorStatusEl.innerHTML = val ? badge('blue', text) : '—';
        }

        // Poll mode indicator
        const pollModeEl = $('cd-poll-mode');
        if (pollModeEl) {
            const pm = window._pollModeState;
            if (!pm) {
                pollModeEl.textContent = '—';
            } else {
                const interval = pm.fast ? '10s / 5s' : '3m';
                const reasonLabel = pm.reason === 'schedule'
                    ? (pm.fast ? 'business hours' : 'after hours')
                    : pm.reason.replace(/_/g, ' ');
                pollModeEl.innerHTML = pm.fast
                    ? badge('green', `FAST · ${interval}`) + ` <small style="opacity:.6">${reasonLabel}</small>`
                    : badge('amber', `SLOW · ${interval}`) + ` <small style="opacity:.6">${reasonLabel}</small>`;
            }
        }

        // Countdown to next REST poll
        const countdownEl = $('cd-next-poll');
        if (countdownEl) {
            if (!lastFloorPollAt) {
                countdownEl.textContent = '—';
            } else {
                const elapsed = Date.now() - lastFloorPollAt;
                const remaining = Math.max(0, Math.ceil((POLL_MS() - elapsed) / 1000));
                countdownEl.textContent = remaining === 0 ? 'now…' : `${remaining}s`;
            }
        }
    }

    function fetchWorkerStatus() {
        fetch('https://api.evanhollander.org/house-floor/api/stream/votes/current/status')
            .then(r => r.ok ? r.json() : null)
            .then(data => { workerStatus = data; render(); })
            .catch(() => {});
    }

    function cancelHide() {
        if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    }

    function scheduleHide() {
        cancelHide();
        // Small delay so cursor can cross the gap between trigger and panel
        hideTimer = setTimeout(() => {
            dashboard.classList.remove('visible');
            dashboard.setAttribute('aria-hidden', 'true');
            clearInterval(tickInterval);
            tickInterval = null;
            workerStatus = null;
        }, 120);
    }

    function show() {
        cancelHide();
        if (dashboard.classList.contains('visible')) return; // already open
        dashboard.classList.add('visible');
        dashboard.setAttribute('aria-hidden', 'false');
        fetchWorkerStatus();
        render();
        tickInterval = setInterval(render, 1000);
    }

    trigger.addEventListener('mouseenter', show);
    trigger.addEventListener('mouseleave', scheduleHide);
    dashboard.addEventListener('mouseenter', cancelHide);
    dashboard.addEventListener('mouseleave', scheduleHide);

    // Keyboard: toggle on Enter/Space, close on Escape
    trigger.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            dashboard.classList.contains('visible') ? scheduleHide() : show();
        } else if (e.key === 'Escape') {
            scheduleHide();
            trigger.focus();
        }
    });

    // Keep aria-expanded in sync
    const observer = new MutationObserver(() => {
        trigger.setAttribute('aria-expanded', dashboard.classList.contains('visible') ? 'true' : 'false');
    });
    observer.observe(dashboard, { attributes: true, attributeFilter: ['class'] });
})();
// ── End connection dashboard ──────────────────────────────────────────────────

// ── Vote countdown timer ──────────────────────────────────────────────────────
// The DomeWatch SSE sends timer.value ("MM:SS") every ~1s.
// We record that value + the moment we received it, then interpolate locally
// at 500ms so the display is smooth between server ticks and self-corrects on
// the next tick.
const voteTimer = {
    interval: null,      // setInterval handle
    seconds: 0,          // parsed seconds from last server sync
    syncedAt: 0,         // Date.now() at last server sync
    openedAt: null,      // timer.timestamp (when the vote clock was opened)
};

const VOTE_OVERTIME_KEY = 'voteOvertimeStartedAt'; // sessionStorage key

function syncVoteTimer(timerData) {
    if (!timerData?.value) return;
    const parts = timerData.value.split(':').map(Number);
    if (parts.length !== 2 || parts.some(isNaN)) return;
    const newSeconds = parts[0] * 60 + parts[1];

    if (newSeconds === 0) {
        // During overtime DomeWatch sets timestamp = the exact moment the clock hit 0.
        // Use it directly so late joiners and refreshes both get the correct duration.
        const serverExpiry = timerData.timestamp ? new Date(timerData.timestamp).getTime() : 0;
        const stored       = sessionStorage.getItem(VOTE_OVERTIME_KEY);
        const anchor       = serverExpiry || (stored ? parseInt(stored, 10) : 0) || Date.now();
        voteTimer.syncedAt = anchor;
        voteTimer.seconds  = 0;
        // Keep sessionStorage in sync as a fallback for when timestamp isn't available
        if (!stored || parseInt(stored, 10) !== anchor) {
            sessionStorage.setItem(VOTE_OVERTIME_KEY, String(anchor));
        }
    } else {
        // Normal countdown; clear any stale overtime anchor
        sessionStorage.removeItem(VOTE_OVERTIME_KEY);
        voteTimer.seconds  = newSeconds;
        voteTimer.syncedAt = Date.now();
    }

    // Only update openedAt during countdown; in overtime, DomeWatch repurposes
    // timestamp to mean "moment the clock hit 0", not "when the vote opened".
    // Preserving the last countdown value keeps the OPENED label correct.
    // DomeWatch can hand a tally a timer whose timestamp was left over from an
    // earlier vote (a live vote showed OPENED 09:50 AM at 6:42 PM). Votes are held
    // open well past 30 minutes, so only a timestamp from hours back (a different
    // vote) or from the future is not this vote's open time: show no OPENED
    // rather than a wrong one.
    if (newSeconds > 0) {
        const openedMs = timerData.timestamp ? new Date(timerData.timestamp).getTime() : NaN;
        const age = Date.now() - openedMs;
        voteTimer.openedAt = Number.isFinite(openedMs) && age >= -60000 && age <= 4 * 3600000
            ? timerData.timestamp : null;
    }
    if (!voteTimer.interval) {
        voteTimer.interval = setInterval(tickVoteTimer, 100);
    }
}

function tickVoteTimer() {
    const elapsedMs = Date.now() - voteTimer.syncedAt;
    const totalMs   = voteTimer.seconds * 1000 - elapsedMs; // negative = overtime
    const overtime  = totalMs < 0;
    const absMs     = Math.abs(totalMs);
    const mm        = Math.floor(absMs / 60000);
    const ss        = Math.floor((absMs % 60000) / 1000);
    const cs        = Math.floor((absMs % 1000) / 10); // centiseconds (2 digits)
    const display   = (overtime ? '+' : '')
                    + `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;

    const el = document.getElementById('last-update');
    if (el) {
        el.className = 'vote-timer-value';
        if (overtime)              el.classList.add('overtime');
        else if (totalMs < 60000)  el.classList.add('warning');
        else                       el.classList.add('active');
        el.textContent = display;
    }

    // Drive SVG timer arc; fills from 0→full as 15-min constitutional floor elapses
    const arcFill = document.getElementById('vta-fill');
    if (arcFill) {
        const CIRC = 125.66; // 2π × r=20
        const progress = overtime
            ? 1
            : Math.max(0, Math.min(1, 1 - totalMs / 900000));
        arcFill.style.strokeDashoffset = String((CIRC * (1 - progress)).toFixed(2));
        arcFill.style.stroke = overtime
            ? 'var(--accent-red)'
            : totalMs < 60000
                ? 'var(--accent-amber)'
                : 'var(--accent-green)';
    }
    // Don't clear; keep running in overtime until the 30s REST poll confirms vote ended
}

function clearVoteTimer() {
    voteTimer.openedAt = null;   // the last vote's open time must not label the next one
    if (voteTimer.interval) {
        clearInterval(voteTimer.interval);
        voteTimer.interval = null;
    }
    voteTimer.seconds  = 0;
    voteTimer.syncedAt = 0;
    sessionStorage.removeItem(VOTE_OVERTIME_KEY);
}
// ─────────────────────────────────────────────────────────────────────────────

// Fast-path vote count update; called on every SSE tick, touches only the count
// DOM elements. Keeps the numbers in sync without triggering the full render.
// Flip-clock digit animator; animates only the digit places that changed.
// e.g. 68→69 flips only the last digit; 69→70 flips both; 9→10 flips all.
function flipToNumber(el, newVal) {
    const newStr = (newVal === null || newVal === undefined)
        ? '--'
        : String(Math.max(0, parseInt(newVal) || 0));
    const oldStr = el.dataset.flipVal || '';
    if (oldStr === newStr) return;
    el.dataset.flipVal = newStr;

    const FLIP_MS = 180;

    // First render or to/from placeholder; no animation, just build structure
    if (!oldStr || oldStr.includes('-') || newStr.includes('-')) {
        el.innerHTML = [...newStr].map(ch =>
            `<span class="flip-digit"><span class="flip-digit-char">${ch}</span></span>`
        ).join('');
        return;
    }

    if (oldStr.length === newStr.length) {
        // Same digit count; animate only changed positions
        const digitEls = el.querySelectorAll('.flip-digit');
        [...newStr].forEach((newCh, i) => {
            if (newCh === oldStr[i]) return;
            const wrapper = digitEls[i];
            const oldSpan = wrapper.querySelector('.flip-digit-char:not(.exiting)');
            if (!oldSpan) return;
            oldSpan.classList.add('exiting');
            oldSpan.addEventListener('animationend', () => oldSpan.remove(), { once: true });
            const newSpan = document.createElement('span');
            newSpan.className = 'flip-digit-char entering';
            newSpan.textContent = newCh;
            wrapper.appendChild(newSpan);
            newSpan.addEventListener('animationend', () => newSpan.classList.remove('entering'), { once: true });
        });
    } else {
        // Digit count changed; exit ALL old digits, then enter ALL new digits
        el.querySelectorAll('.flip-digit-char:not(.exiting)').forEach(span => span.classList.add('exiting'));
        setTimeout(() => {
            el.innerHTML = [...newStr].map(ch =>
                `<span class="flip-digit"><span class="flip-digit-char entering">${ch}</span></span>`
            ).join('');
            el.querySelectorAll('.flip-digit-char.entering').forEach(s =>
                s.addEventListener('animationend', () => s.classList.remove('entering'), { once: true })
            );
        }, FLIP_MS);
    }
}

function updateVoteCountsDisplay(counts) {
    if (!counts) return;
    const totals = counts.totals || {};
    const iv = v => Math.max(parseInt(v) || 0, 0);
    const yeas    = iv(totals.yeas);
    const nays    = iv(totals.nays);
    const present = iv(totals.present);
    const notVoting = iv(totals.not_voting);
    const totalVotes = yeas + nays + present;

    if (elements.yeasCount)    flipToNumber(elements.yeasCount,    yeas);
    if (elements.naysCount)    flipToNumber(elements.naysCount,    nays);
    if (elements.presentCount) flipToNumber(elements.presentCount, present);
    if (elements.totalVotes)   elements.totalVotes.textContent   = totalVotes > 0 ? `Total: ${(yeas + nays + present + notVoting).toLocaleString()}` : 'Total: --';

    if (totalVotes > 0) {
        const yPct = yeas    / totalVotes * 100;
        const nPct = nays    / totalVotes * 100;
        const pPct = present / totalVotes * 100;
        if (elements.yeasPercent)    elements.yeasPercent.textContent    = `${yPct.toFixed(1)}%`;
        if (elements.naysPercent)    elements.naysPercent.textContent    = `${nPct.toFixed(1)}%`;
        if (elements.presentPercent) elements.presentPercent.textContent = `${pPct.toFixed(1)}%`;
        if (elements.yeasBar)    elements.yeasBar.style.width    = `${yPct}%`;
        if (elements.naysBar)    elements.naysBar.style.width    = `${nPct}%`;
        if (elements.presentBar) elements.presentBar.style.width = `${pPct}%`;

        // Round the right edge of whichever bar sits at the far right
        if (elements.presentBar) elements.presentBar.classList.toggle('right-cap', present > 0 && nays === 0);
        if (elements.yeasBar)    elements.yeasBar.classList.toggle('right-cap',    yeas > 0 && nays === 0 && present === 0);
    }

    // Bold whichever side is leading
    if (elements.yeasCount && elements.naysCount) {
        elements.yeasCount.style.fontWeight = yeas > nays ? 'bold' : 'normal';
        elements.naysCount.style.fontWeight = nays > yeas ? 'bold' : 'normal';
    }

    // Stage D/R absences; only committed to _lastVoteAbsences when the vote ends,
    // so mid-vote "not_voting" (people who haven't cast yet) never pollutes the display.
    const blue = counts.blue || {};
    const red  = counts.red  || {};

    // Party breakdown under yeas/nays
    const white = counts.white || {};
    const dY = Math.max(parseInt(blue.yeas)  || 0, 0);
    const rY = Math.max(parseInt(red.yeas)   || 0, 0);
    const iY = Math.max(parseInt(white.yeas) || 0, 0);
    const dN = Math.max(parseInt(blue.nays)  || 0, 0);
    const rN = Math.max(parseInt(red.nays)   || 0, 0);
    const iN = Math.max(parseInt(white.nays) || 0, 0);
    if (elements.yeasD) elements.yeasD.innerHTML = `${dY}<span class="cpb-suffix">D</span>`;
    if (elements.yeasR) elements.yeasR.innerHTML = `${rY}<span class="cpb-suffix">R</span>`;
    if (elements.yeasI) { elements.yeasI.innerHTML = `${iY}<span class="cpb-suffix">I</span>`; elements.yeasI.style.display = iY > 0 ? '' : 'none'; }
    if (elements.naysD) elements.naysD.innerHTML = `${dN}<span class="cpb-suffix">D</span>`;
    if (elements.naysR) elements.naysR.innerHTML = `${rN}<span class="cpb-suffix">R</span>`;
    if (elements.naysI) { elements.naysI.innerHTML = `${iN}<span class="cpb-suffix">I</span>`; elements.naysI.style.display = iN > 0 ? '' : 'none'; }

    // "X not yet voted" contextual label
    const notYetEl = document.getElementById('vote-not-yet');
    if (notYetEl) {
        if (notVoting > 0) {
            notYetEl.textContent = `${notVoting} not yet voted`;
            notYetEl.hidden = false;
        } else {
            notYetEl.hidden = true;
        }
    }

    const dNV = Math.max(parseInt(blue.not_voting) || 0, 0);
    const rNV = Math.max(parseInt(red.not_voting)  || 0, 0);
    _stagedVoteAbsences = {
        d: dNV,
        r: rNV,
        i: Math.max(notVoting - dNV - rNV, 0),
        roll: floorData.rollCall?.number || null,
        question: floorData.rollCall?.question || null,
    };

    // Update floor grid with party breakdown (fast DOM, no network)
    const ivf  = v => Math.max(parseInt(v) || 0, 0);
    state.data = {
        vote: {
            yeas, nays, present, not_voting: notVoting, total: totalVotes,
            votesNeeded: getVotesNeeded(/suspend/i.test(floorData.rollCall?.question || '')),
            dem: { yeas: ivf(blue.yeas), nays: ivf(blue.nays), present: ivf(blue.present) },
            rep: { yeas: ivf(red.yeas),  nays: ivf(red.nays),  present: ivf(red.present)  },
        }
    };
    updateFloorGrid();
    // Refresh vote-series timeline circles on every tally tick
    updateVoteTimelineStatus();
}

function updateLastVoteAbsencesDisplay() {
    if (!_lastVoteAbsences || !elements.lastVoteAbsences) return;
    elements.lastVoteDAbsent.textContent = _lastVoteAbsences.d;
    elements.lastVoteRAbsent.textContent = _lastVoteAbsences.r;
    if (elements.lastVoteIAbsent) elements.lastVoteIAbsent.textContent = _lastVoteAbsences.i ?? 0;
    if (elements.lastVoteLabel) {
        const roll = _lastVoteAbsences.roll ? `Roll Call ${_lastVoteAbsences.roll}` : '';
        elements.lastVoteLabel.textContent = roll;
    }
    elements.lastVoteAbsences.style.display = '';
}

// SSE Streaming for real-time updates
function startSSEStreaming() {
    if (isStreaming) return;
    
    try {
        isStreaming = true;
        
        // Use worker proxy for SSE streaming to avoid CORS issues
        const eventSource = new EventSource('https://api.evanhollander.org/house-floor/api/stream/votes/current');
        
        // Show connecting state initially
        const liveIndicator = document.querySelector('.live-indicator');
        if (liveIndicator) {
            liveIndicator.classList.add('connecting');
            liveIndicator.classList.remove('live');
        }
        
        eventSource.onopen = () => {
            const liveIndicator = document.querySelector('.live-indicator');
            if (liveIndicator) {
                liveIndicator.classList.add('live');
                liveIndicator.classList.remove('connecting');
            }
        };

        // DomeWatch sends named events; onmessage only fires for unnamed events,
        // so we must use addEventListener for each event type.

        // vote.tally: real-time tally during an active roll call vote
        // Data shape: { tickAt, vote: { counts, roll_call, timer } }
        // Throttled full render; at most once per 2 seconds from SSE ticks
        let sseRenderPending = false;
        const scheduleFullRender = () => {
            if (sseRenderPending) return;
            sseRenderPending = true;
            setTimeout(() => { sseRenderPending = false; updateFloorDisplay(); }, 2000);
        };

        eventSource.addEventListener('vote.tally', (event) => {
            try {
                const data = JSON.parse(event.data);
                const v = data.vote || {};
                // Ignore DomeWatch test votes
                if (/test vote/i.test(v.roll_call?.question || '')) return;
                // The election of the Speaker is a roll by candidate, not yeas and nays: this panel would show Yea 0, Nay 0 and a timer for the whole of it (and for hours after, in the Time Machine).
                // The Speaker election panel (lib/speaker-panel.js) is its display.
                if (/election\s+of\s+(?:the\s+|a\s+)?speaker/i.test(v.roll_call?.question || '')) return;
                lastSseTallyAt = Date.now(); // track liveness for stale watchdog
                floorData = {
                    ...floorData,
                    lastUpdated: new Date(),
                    // A tally carries counts, not prose. Replacing the whole
                    // object dropped .text, and the header fell back to
                    // "Unknown" from the first tally until the next 30s REST
                    // poll put it back -- for the whole of every live vote, the
                    // one time the line matters. Keep whatever text we have
                    // unless the event brings its own.
                    currentStatus: {
                        value: 'vote',
                        text: v.now?.text || floorData.currentStatus?.text,
                    },
                    rollCall: v.roll_call || floorData.rollCall,
                    voteCounts: v.counts || floorData.voteCounts,
                    timer: v.timer || floorData.timer,
                };
                syncVoteTimer(v.timer);
                // Hot path: update count numbers immediately every tick.
                // Use floorData.voteCounts (already has v.counts || old fallback) so a
                // tally event with empty/null counts never flashes 0-0-0.
                updateVoteCountsDisplay(floorData.voteCounts);
                // Slow path: full re-render throttled to 2s (floor grid etc.)
                scheduleFullRender();
            } catch (error) {
                console.error('Error parsing SSE vote.tally:', error);
            }
        });

        // connected: initial handshake; starts the ping loop, and tells us whether the
        // DO actually had roll-log/whip-feed cached to replay (a warm DO) or not (just
        // instantiated; its first poll hasn't resolved yet). Only fall back to a direct
        // REST fetch in the cold case; a warm DO already delivered this data above via
        // sendCachedDataToClient, so firing REST unconditionally on every connect was
        // pure duplicate cost (scattered across edge isolates, hitting KV) for no benefit.
        eventSource.addEventListener('connected', (event) => {
            try {
                const { rollLogCold, whipFeedCold } = JSON.parse(event.data);
                if (JSON.parse(event.data).sourceOfTruth === 'worker-singleton-fallback') startRestFallback(eventSource); else stopRestFallback();
                if (rollLogCold || whipFeedCold) loadColdStartBundle(rollLogCold, whipFeedCold);
            } catch {}
        });

        // Proceedings pushed from DO every 5s; replaces per-client REST polling
        eventSource.addEventListener('proceedings', (event) => {
            try {
                const data = JSON.parse(event.data);
                if (Array.isArray(data.items)) {
                    proceedingsData = data.items;
                    renderProceedingsFeedPanel(data.items, data.future); // update the visible panel
                    autoSwitchModeFromProceedings(data.items);
                    updateBillStatusFromProceedings(data.items);
                    // Both updaters run; one redraw if either changed anything.
                    if ([updateMotionsToRecommit(data.items), updateAmendmentVotes(data.items)].some(Boolean)) updateBillsDisplay();
                    updateDebateSection(data.items);
                    updatePrayerSection(data.items);
                    updateSilenceSection(data.items);
                    updatePledgeSection(data.items);
                    updateSpeakerSection(data.items);
                    updateCommitteeChairSection(data.items);
                    updateJournalSection(data.items);
                    updateOathSection(data.items);
                    updateMessageSection(data.items);
                    updateCertElectionSection(data.items);
                    updateCertElectoralSection(data.items);
                    updateSineDieSection(data.items);
                }
            } catch {}
        });

        // All data pushed from DO; one shared fetch for all connected clients
        eventSource.addEventListener('floor', (event) => {
            try {
                const data = JSON.parse(event.data);
                lastFloorSseAt = Date.now();
                applyFloorData(data);
            } catch {}
        });
        eventSource.addEventListener('bills', (event) => {
            try { applyBillsData(JSON.parse(event.data)); } catch {}
        });
        eventSource.addEventListener('tweets', (event) => {
            try { Reporters.push(JSON.parse(event.data)); } catch {}
        });
        eventSource.addEventListener('airportdelays', (event) => {
            try { fetchAirportDelays(JSON.parse(event.data)); } catch {}
        });
        eventSource.addEventListener('housemakeup', (event) => {
            try { fetchHouseMakeup(JSON.parse(event.data)); } catch {}
        });
        eventSource.addEventListener('poll-mode', (event) => {
            try { window._pollModeState = JSON.parse(event.data); } catch {}
        });
        eventSource.addEventListener('whip-feed', (event) => {
            try { applyWhipFeedData(JSON.parse(event.data)); } catch {}
        });
        eventSource.addEventListener('roll-log', (event) => {
            try { applyRollLogData(JSON.parse(event.data).entries); } catch {}
        });
        eventSource.addEventListener('casualty-list', (event) => {
            try { applyCasualtyData(JSON.parse(event.data)); } catch {}
        });

        // Fallback for any unnamed default messages
        eventSource.onmessage = (event) => {
            try {
                const data = withoutTestVote(JSON.parse(event.data));
                // Map REST-style shape if present
                floorData = {
                    ...floorData,
                    lastUpdated: new Date(),
                    currentStatus: data.now || floorData.currentStatus,
                    rollCall: isSpeakerElectionRoll(data.roll_call, data.votes?.counts, data.now) ? floorData.rollCall : (data.roll_call || floorData.rollCall),
                    voteCounts: isSpeakerElectionRoll(data.roll_call, data.votes?.counts, data.now) ? floorData.voteCounts : (data.votes?.counts || floorData.voteCounts),
                    timer: data.timer || floorData.timer,
                    timeline: data.timeline || floorData.timeline
                };
                updateFloorDisplay();
            } catch (error) {
                console.error('Error parsing SSE data:', error);
            }
        };

        eventSource.onerror = (error) => {
            console.error('SSE error:', error);
            // Close the broken connection so the browser stops auto-reconnecting it;
            // we manage reconnects ourselves to avoid duplicate connections.
            eventSource.close();
            if (sseConnection === eventSource) sseConnection = null;
            isStreaming = false;
            sseReconnectCount++;
            const liveIndicator = document.querySelector('.live-indicator');
            if (liveIndicator) {
                liveIndicator.classList.remove('live');
                liveIndicator.classList.add('connecting');
            }
            // Retry SSE after 5s rather than permanently falling back to polling
            setTimeout(() => {
                if (!isStreaming) {
                    startSSEStreaming();
                }
            }, 5000);
        };
        
        sseConnection = eventSource;
        
    } catch (error) {
        console.error('Failed to start SSE streaming:', error);
        isStreaming = false;
        // Fall back to polling
        fetchFloorData();
    }
}

// Fetch DomeWatch Floor Data (fallback)
// Process a floor state payload; called by both the SSE event: floor handler
// and the fallback fetchFloorData() REST fetch. All transition logic lives here.
// DomeWatch's own test votes ("JOURNAL - K 342 This is a test vote.") sit in its feed as an open vote, sometimes for hours. The tally stream already drops them; the floor poll did not, so a
// debate showed the test vote's title, its stale clock (and its leftover timestamp as OPENED) and the vote mode. A test vote is no vote: nothing of it reaches the page.
const isTestVoteRoll = (rc) => /test vote/i.test(rc?.question || '');
function withoutTestVote(data) {
    if (!data || !isTestVoteRoll(data.roll_call || data.votes?.roll_call)) return data;
    const inVote = data.now?.value === 'vote' || data.now?.value === 'voting';
    const prior = floorData.currentStatus;
    const priorInVote = prior?.value === 'vote' || prior?.value === 'voting';
    return {
        ...data,
        now: inVote ? (prior && !priorInVote ? prior : { value: 'unknown', text: 'Unknown' }) : data.now,
        roll_call: null,
        timer: null,
        votes: { ...(data.votes || {}), counts: null, roll_call: null, timer: null },
    };
}

function applyFloorData(data) {
    data = withoutTestVote(data);
    lastFloorPollAt = Date.now();

    if (!data || data.error) {
        updateFloorDisplay('error');
        return;
    }
    setDomeWatchManifest(data);

    // Detect vote → non-vote transition BEFORE overwriting floorData,
    // so reconcileVoteWithBills can still read the last roll call + counts.
    const nowInVote = data.now?.value === 'vote' || data.now?.value === 'voting';
    if (_wasInVote && !nowInVote) {
        reconcileVoteWithBills(true); // force=true: bypass the in-vote guard
    }

    // During an active vote, the DomeWatch tally SSE delivers live counts every ~1s
    // while the floor REST is cached up to 10s; using stale REST counts would snap
    // the display backwards. Keep SSE-sourced voteCounts when the stream is fresh.
    const sseRecentlyTallied = lastSseTallyAt > 0 && (Date.now() - lastSseTallyAt) < 15_000;
    floorData = {
        lastUpdated: new Date(),
        currentStatus: data.now,
        rollCall: isSpeakerElectionRoll(data.roll_call, data.votes?.counts, data.now) ? null : data.roll_call,
        voteCounts: isSpeakerElectionRoll(data.roll_call, data.votes?.counts, data.now) ? null : (sseRecentlyTallied ? (floorData.voteCounts || data.votes?.counts) : data.votes?.counts),
        timer: data.timer,
        timeline: data.timeline
    };

    if (_wasInVote && !nowInVote && _stagedVoteAbsences) {
        // Only commit absences if this was a substantive vote (≥150 yea/nay, non-procedural).
        const vc = floorData.voteCounts || {};
        const t  = vc.totals || {};
        const stagedTotal = (parseInt(t.yeas) || 0) + (parseInt(t.nays) || 0);
        const stagedQ = (_stagedVoteAbsences.question || '').toLowerCase();
        const stagedIsSubstantive = stagedTotal >= 150 &&
            !/motion to (commit|recommit|table)|previous question|ordering the previous/i.test(stagedQ);
        if (stagedIsSubstantive) {
            _lastVoteAbsences = { ..._stagedVoteAbsences };
            updateLastVoteAbsencesDisplay();
        }
    }
    _wasInVote = nowInVote;

    if (!nowInVote) clearVoteTimer();

    // Update vote map state
    if (floorData.voteCounts) {
        const t = floorData.voteCounts.totals || {};
        const d = floorData.voteCounts.blue  || {};
        const r = floorData.voteCounts.red   || {};
        const iv = v => Math.max(parseInt(v) || 0, 0);
        state.data = {
            vote: {
                yeas: iv(t.yeas), nays: iv(t.nays), present: iv(t.present), not_voting: iv(t.not_voting),
                dem: { yeas: iv(d.yeas), nays: iv(d.nays), present: iv(d.present) },
                rep: { yeas: iv(r.yeas), nays: iv(r.nays), present: iv(r.present) },
                title: floorData.rollCall?.question || 'Loading...',
                id: floorData.rollCall?.number || '--',
                date: floorData.rollCall?.bill?.considered_on || null,
                votesNeeded: getVotesNeeded(/suspend/i.test(floorData.rollCall?.question || ''))
            }
        };
    }

    updateAbsenteeTracking();
    updateQuorumStatus();
    updateBillsDisplay();
    updateFloorGrid();
    updateFloorDisplay();
}

// Fetch floor data directly; used for initial page load and as SSE fallback.
// Under normal operation the DO pushes event: floor every 5s; this only fires
// when the SSE stream hasn't delivered a floor event recently.
async function fetchFloorData(silent = false) {
    try {
        if (!silent && elements.voteTitle) {
            elements.voteTitle.textContent = 'FETCHING...';
        }
        const response = await fetch(DOMEWATCH_CONFIG.workerUrl, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        applyFloorData(data);
    } catch (error) {
        console.error('Fetch floor data failed:', error);
        updateFloorDisplay('error');
    }
}

// Returns the billDataMap entry matching the current roll call vote, or null.
// Used to show/hide the VIEW BILL button during votes.
// DomeWatch question format: "H R 8464 - On Passage" or "H Res 100 - On Agreeing"
// (space-separated, no dots); same format reconcileVoteWithBills expects.
function findBillForCurrentVote() {
    if (!floorData?.rollCall?.question || !billDataMap.size) return null;
    const q = floorData.rollCall.question;
    // Skip procedural votes that don't map to a bill card
    if (/motion to (commit|recommit|table)|previous question|ordering the previous|motion to refer|quorum/i.test(q)) return null;

    // Normalize "HR", "H R", "H.R.", "H. R." etc → canonical key via same map used elsewhere
    const normType = raw => {
        const t = raw.replace(/\s*\.\s*/g, '.').replace(/\s+/g, '').toUpperCase();
        return { 'HR':'H.R.','H.R.':'H.R.','H':'H.R.',
                 'HRES':'H.Res.','H.RES.':'H.Res.',
                 'HJRES':'H.J.Res.','H.J.RES.':'H.J.Res.',
                 'HCONRES':'H.Con.Res.','H.CON.RES.':'H.Con.Res.',
                 'S':'S.','S.':'S.',
                 'SRES':'S.Res.','S.RES.':'S.Res.',
                 'SJRES':'S.J.Res.','SCONRES':'S.Con.Res.' }[t] || null;
    };

    // Match both dotted ("H.R. 8464") and DomeWatch space-separated ("H R 8464", "H 8464") formats
    const m = q.match(/(?:^|\s-\s|\s)(H\.?\s*R\.?|H\.?\s*(?:J\.?\s*)?(?:Con\.?\s*)?Res\.?|H|S\.?(?:\s*(?:J\.?\s*)?(?:Con\.?\s*)?Res\.?)?|S)\s+(\d+)/i);
    if (!m) return null;

    const type = normType(m[1]);
    if (!type) return null;
    const billId = `${type} ${m[2]}`;

    let bill = billDataMap.get(billId);
    if (bill) return bill;

    // H.Res. may be stored as hres-XXXX
    if (type === 'H.Res.') {
        bill = billDataMap.get(`hres-${m[2]}`);
        if (bill) return bill;
    }

    // Last-resort: normalized key scan
    for (const [key, val] of billDataMap) {
        if (/^hres-/.test(key)) continue;
        if (key.replace(/\s+/g, ' ').trim() === billId) return val;
    }
    return null;
}

// Show/hide the VIEW BILL button based on whether there's a matching bill card.
// Called from both updateFloorDisplay (floor state changes) and updateBillsDisplay
// (bills load) so the button appears as soon as either piece of data is ready.
function syncVoteBillBtn() {
    if (!elements.voteBillBtn) return;
    const bill = findBillForCurrentVote();
    if (bill) {
        elements.voteBillBtn.dataset.billId = bill.id;
        elements.voteBillBtn.style.display = '';
    } else {
        elements.voteBillBtn.style.display = 'none';
        delete elements.voteBillBtn.dataset.billId;
    }
}

// Update Floor Display with DomeWatch Data
function updateFloorDisplay(status = null) {
    if (status === 'error') {
        // Don't overwrite live vote data with an error message; just silently skip.
        // The SSE stream is still updating tallies; a transient REST error is not user-facing.
        return;
    }

    if (!floorData.currentStatus) return;

    
    // Update session status based on DomeWatch data
    const statusText = floorData.currentStatus.text || 'Unknown';
    const statusValue = floorData.currentStatus.value || 'unknown';
    
    // Auto-switch mode based on DomeWatch status.
    // REST API returns value "voting"; SSE handler sets value "vote"; handle both.
    // Switch INTO vote mode whenever REST says so (don't require SSE; SSE may be slow
    // to connect on page load, leaving the app stuck in debate mode during a live vote).
    // Switch OUT of vote mode only when REST says non-vote AND SSE has gone quiet (>90s),
    // so stale cached REST data can't snap us out of vote mode while tallies still flow.
    const statusLower = (statusText + ' ' + statusValue).toLowerCase();
    const sseIsLive = lastSseTallyAt > 0 && (Date.now() - lastSseTallyAt) < 90_000;
    const restSaysVote = statusLower.includes('vote') || statusLower.includes('voting');
    const isTestVote = /test vote/i.test(floorData.rollCall?.question || '');
    if (!window._modeLocked) {
        if (restSaysVote && !isTestVote) {
            window.setMode('vote');
        } else if (!sseIsLive && statusLower.includes('debate')) {
            window.setMode('debate');
        } else if (!sseIsLive && (statusLower.includes('adjourn') || statusLower.includes('recess'))) {
            window.setMode('recess');
        }
    }

    // Update floor status with house adjournment information
    if (elements.floorStatus) {
        elements.floorStatus.textContent = statusText;
    }
    
    // With no roll call to show (none yet, or the one there was is the Speaker election or a quorum call, which are not votes) the vote panel is "-- / FETCHING..." and says nothing: hide it
    // until there is a vote. (Three cards were stacked at 2:48 PM on opening day, one of them this.)
    for (const sel of ['.vote-display', '#threshold', '#quorum', '#floor-grid']) {
        const box = document.querySelector(sel);
        if (box) box.classList.toggle('is-empty', !floorData.rollCall);   // the threshold, the quorum and the map of a vote that is not there say "--" and 0 (they did at 2:45 PM on opening day)
    }

    // Update vote title - show roll call question with title below
    if (elements.voteTitle && floorData.rollCall && floorData.rollCall.question) {
        const question = floorData.rollCall.question;
        const title = floorData.rollCall.bill?.title || '';
        
        // The (?) goes right after the question text, before the bill's name on the line below.
        const helpKey = questionHelpKey(question);
        const help = document.createElement('span');
        if (helpKey) help.innerHTML = helpButtonHtml(helpKey, 'About this question', 'vote-title-help');
        if (title) {
            elements.voteTitle.textContent = '';
            const sub = document.createElement('span');
            sub.style.cssText = 'font-weight:300;opacity:0.8';
            sub.textContent = title;
            elements.voteTitle.append(question, ...help.childNodes, document.createElement('br'), sub);
        } else {
            elements.voteTitle.textContent = question;
            elements.voteTitle.append(...help.childNodes);
        }
    }

    // Update vote ID with roll call info if available
    if (elements.voteId && floorData.rollCall) {
        const rollCallNumber = floorData.rollCall.number || '';
        if (rollCallNumber) {
            elements.voteId.innerHTML = `Roll Call<span class="vote-id-num">${escapeHtml(String(rollCallNumber))}</span>`;
        } else {
            elements.voteId.innerHTML = 'Roll Call<span class="vote-id-num">--</span>';
        }
        updateVoteTypeTag(floorData.rollCall.question);
        updateVoteThresholdPill(floorData.rollCall.question);
    }

    // Show VIEW BILL button IFF the current vote maps to a bill card
    syncVoteBillBtn();

    // Update vote counts if available
    if (floorData.voteCounts && elements.yeasCount && elements.naysCount && elements.presentCount) {
        const totals = floorData.voteCounts.totals || {};
        const yeas = parseInt(totals.yeas) || 0;
        const nays = parseInt(totals.nays) || 0;
        const present = parseInt(totals.present) || 0;
        const notVoting = parseInt(totals.not_voting) || 0;
        const totalVotes = yeas + nays + present; // Exclude Not Voting from progress bar
        const totalVotesWithNotVoting = yeas + nays + present + notVoting; // For display purposes

        // updateVoteCountsDisplay handles all count/percent/bar DOM writes
        updateVoteCountsDisplay(floorData.voteCounts);

        // Update state for floor grid; include per-party breakdown if available
        const iv = v => Math.max(parseInt(v) || 0, 0);
        const blue = floorData.voteCounts.blue || {};
        const red  = floorData.voteCounts.red  || {};
        state.data = {
            vote: {
                yeas, nays, present,
                not_voting: notVoting,
                total: totalVotes,
                votesNeeded: getVotesNeeded(/suspend/i.test(floorData.rollCall?.question || '')),
                dem: { yeas: iv(blue.yeas), nays: iv(blue.nays), present: iv(blue.present) },
                rep: { yeas: iv(red.yeas),  nays: iv(red.nays),  present: iv(red.present)  },
            }
        };
        updateThresholdAnalysis();
        // updateFloorGrid() is called from updateVoteCountsDisplay() on every SSE tick
        // and from fetchFloorData() on the 30s poll; not needed here.

        // updateQuorumStatus() reaches the Clerk's XML on its fallback path, which
        // is why it used to be left to the 30s REST poll. But when a vote is live
        // it answers from floorData.voteCounts and returns before either fetch;
        // and that is exactly when the panel should be tracking the tally rather
        // than lagging up to half a minute behind it. Run it here for the live
        // case only; the network path stays on the poll.
        if (floorData.currentStatus?.value === 'vote' || floorData.currentStatus?.value === 'voting') {
            updateQuorumStatus();
        }
    }

    // Countdown display is handled by tickVoteTimer() / syncVoteTimer().
    // Here we only update the "STARTED HH:MM" label from the timer's open timestamp.
    const timerStartElement = document.getElementById('vote-timer-start');
    if (timerStartElement) {
        // Use voteTimer.openedAt only; floorData.timer.timestamp changes meaning
        // in overtime (becomes clock-hit-0 time) so we never read it for display.
        const openedAt = voteTimer.openedAt;
        if (openedAt) {
            const startStr = new Date(openedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
            timerStartElement.textContent = `OPENED ${startStr}`;
            timerStartElement.hidden = false;
        } else {
            timerStartElement.hidden = true;
        }
    }
    // If we have timer data from a REST poll (not SSE), sync it once so the
    // local countdown starts even if SSE hasn't delivered a tick yet.
    if (floorData.timer?.value && !voteTimer.interval) {
        syncVoteTimer(floorData.timer);
    }

    // Update timeline info if available
    if (floorData.timeline && elements.nextVotes) {
        const timelineText = floorData.timeline.first_votes?.text || '';
        if (timelineText) {
            elements.nextVotes.textContent = timelineText;
        }
    }

}

// After a vote finishes, look up the bill in billsData by roll call question and update its status.
function reconcileVoteWithBills(force = false) {
    if (!floorData.rollCall || !floorData.voteCounts) return;
    // Don't update while a vote is actively in progress (unless called at transition)
    if (!force && floorData.currentStatus?.value === 'vote') return;

    const totals = floorData.voteCounts.totals || {};
    const yeas = parseInt(totals.yeas) || 0;
    const nays = parseInt(totals.nays) || 0;
    if (yeas + nays === 0) return;

    // Parse bill ID from question, e.g. "S 1003 - On Motion to Suspend..." or "H R 1041 - ..."
    const question = floorData.rollCall.question || '';

    // Procedural motions are not passage votes, and the roll-call question spells
    // ids "H RES 1499" / "H 8464" while the schedule spells them "H. Res. 1499";
    // both rules live in lib/bill-id.js.
    const billNorm = BillId.billIdFromRollCallQuestion(question);
    if (!billNorm) return;
    const billId = BillId.parseBillId(question, { anchored: true }).display;

    // Look for the bill across all three billsData arrays
    const allArrays = BILL_GROUPS;
    let found = false;
    for (const key of allArrays) {
        const arr = billsData[key] || [];
        const bill = arr.find(b => BillId.normalizeBillId(b.id) === billNorm);
        if (bill) {
            // Determine pass/fail: suspension requires 2/3 of votes cast; regular = simple majority
            const isSuspension = /suspend/i.test(question);
            const required = isSuspension ? Math.ceil((yeas + nays) * 2 / 3) : Math.floor((yeas + nays) / 2) + 1;
            const passed = yeas >= required;
            const rollNum = floorData.rollCall.number ? ` (Roll Call ${floorData.rollCall.number})` : '';
            bill.status = passed ? 'passed' : 'failed';
            bill.latestAction = passed
                ? `Passed${rollNum}: ${yeas}‒${nays}`
                : `Failed${rollNum}: ${yeas}‒${nays}`;
            bill.considered = true;
            found = true;
            break;
        }
    }
    // If not found in billsData, check if this is an H.Res. rule in specialRulesMap
    // (the rule itself isn't a "bill" in the list, but its passage updates rule status tags)
    if (!found && /^H\.Res\.\s*\d+$/i.test(billId)) {
        const hresNum = billId.match(/(\d+)/)?.[1];
        if (hresNum) {
            const passed = yeas > nays;
            const rollNum = floorData.rollCall.number ? ` (Roll Call ${floorData.rollCall.number})` : '';
            let ruleUpdated = false;
            for (const entry of specialRulesMap.values()) {
                if (String(entry.hresNum) === String(hresNum)) {
                    entry.ruleStatus = passed ? 'passed' : 'failed';
                    entry.passageVote = `${yeas}‒${nays}`;
                    entry.passageRoll = floorData.rollCall.number || null;
                    ruleUpdated = true;
                }
            }
            if (ruleUpdated) updateBillsDisplay();
        }
    }
    if (found) updateBillsDisplay();
}

// State Management
let state = {
    isConnected: false,
    lastUpdate: null,
    data: null
};

let floorGridResizeObserver = null;

// DOM Elements
const elements = {
    localTime: document.getElementById('local-time'),
    dcTime: document.getElementById('dc-time'),
    localAnalog: document.getElementById('local-analog'),
    dcAnalog: document.getElementById('dc-analog'),
    utcAnalog: document.getElementById('utc-analog'),
    utcTime: document.getElementById('utc-time'),
    voteTitle: document.getElementById('vote-title'),
    voteId: document.getElementById('vote-id'),
    voteBillBtn: document.getElementById('vote-bill-btn'),
    yeasCount: document.getElementById('yeas-count'),
    yeasPercent: document.getElementById('yeas-percent'),
    yeasD: document.getElementById('yeas-d'),
    yeasR: document.getElementById('yeas-r'),
    yeasI: document.getElementById('yeas-i'),
    yeaThreshold: document.getElementById('yea-threshold'),
    presentCount: document.getElementById('present-count'),
    presentPercent: document.getElementById('present-percent'),
    naysCount: document.getElementById('nays-count'),
    naysPercent: document.getElementById('nays-percent'),
    naysD: document.getElementById('nays-d'),
    naysR: document.getElementById('nays-r'),
    naysI: document.getElementById('nays-i'),
    nayThreshold: document.getElementById('nay-threshold'),
    yeasBar: document.getElementById('yeas-bar'),
    presentBar: document.getElementById('present-bar'),
    naysBar: document.getElementById('nays-bar'),
    totalVotes: document.getElementById('total-votes'),
    thresholdState: document.getElementById('threshold-state'),
    votesRemaining: document.getElementById('votes-remaining'),
    yeasNeeded: document.getElementById('yeas-needed'),
    naysToBlock: document.getElementById('nays-to-block'),
    maxPossibleYeas: document.getElementById('max-possible-yeas'),
    lastVoteAbsences: document.getElementById('last-vote-absences'),
    lastVoteDAbsent: document.getElementById('last-vote-d-absent'),
    lastVoteRAbsent: document.getElementById('last-vote-r-absent'),
    lastVoteIAbsent: document.getElementById('last-vote-i-absent'),
    lastVoteLabel: document.getElementById('last-vote-label'),
        weatherPanel: document.getElementById('weather-panel'),
    capcamVideo: document.getElementById('capcam-video'),
    weatherTemp: document.getElementById('weather-temp'),
    weatherCondition: document.getElementById('weather-condition'),
    membersPresent: document.getElementById('members-present'),
    sessionStatus: document.getElementById('session-status'),
    quorumIndicator: document.getElementById('quorum-indicator'),
    quorumFill: document.getElementById('quorum-fill'),
    quorumSessionStatus: document.getElementById('quorum-session-status'),
    floorArch: document.getElementById('floor-arch'),
    proceedingsFeed: document.getElementById('proceedings-feed'),
    proceedingsLastUpdate: document.getElementById('proceedings-last-update'),
        absenteeRep: document.getElementById('absentee-rep'),
    absenteeDem: document.getElementById('absentee-dem'),
    absenteeInd: document.getElementById('absentee-ind'),
    absenteeIndMetric: document.getElementById('absentee-ind-metric'),
    absenteeTotal: document.getElementById('absentee-total'),
    absenteeList: document.getElementById('absentee-list'),
    debateSection: document.getElementById('debate-section'),
    debateLengthTag: document.getElementById('debate-length-tag'),
    debateLengthText: document.getElementById('debate-length-text'),
    debateBillTitle: document.getElementById('debate-bill-title'),
    debateTime: document.getElementById('debate-time'),
    debatePanelNav: document.getElementById('debate-panel-nav'),
    debateBillPanel: document.getElementById('debate-bill-panel'),
    debateAmendmentsPanel: document.getElementById('debate-amendments-panel'),
    cotwIndicator: document.getElementById('cotw-indicator'),
    debateRuleTag: document.getElementById('debate-rule-tag'),
    debateSourceLink: document.getElementById('debate-source-link'),
    prayerSection: document.getElementById('prayer-section'),
    prayerImage: document.getElementById('prayer-image'),
    prayerImagePlaceholder: document.getElementById('prayer-image-placeholder'),
    prayerLeaderTitle: document.getElementById('prayer-leader-title'),
    prayerLeaderName: document.getElementById('prayer-leader-name'),
    prayerLeaderDescription: document.getElementById('prayer-leader-description'),
    // Three call sites in updatePrayerSection guard on this and have never
    // found it, so the link has always stayed on the static href in the
    // markup -- pointing at the House Chaplain's page on guest chaplain days.
    prayerLeaderWebsite: document.getElementById('prayer-leader-website'),
    prayerTime: document.getElementById('prayer-time'),
    pledgeSection: document.getElementById('pledge-section'),
    pledgeImage: document.getElementById('pledge-image'),
    pledgeImagePlaceholder: document.getElementById('pledge-image-placeholder'),
    pledgeLeaderTitle: document.getElementById('pledge-leader-title'),
    pledgeLeaderName: document.getElementById('pledge-leader-name'),
    pledgePartyTag: document.getElementById('pledge-party-tag'),
    pledgeTime: document.getElementById('pledge-time'),
    pledgeLeaderDetails: document.getElementById('pledge-leader-details'),
    pledgeLeaderAdditional: document.getElementById('pledge-leader-additional'),
    pledgeLeaderWebsite: document.getElementById('pledge-leader-website'),
    journalImage: document.getElementById('journal-image'),
    journalImagePlaceholder: document.getElementById('journal-image-placeholder'),
    journalChairTitle: document.getElementById('journal-chair-title'),
    journalChairName: document.getElementById('journal-chair-name'),
    journalPartyTag: document.getElementById('journal-party-tag'),
    journalTime: document.getElementById('journal-time'),
    journalChairDetails: document.getElementById('journal-chair-details'),
    journalChairAdditional: document.getElementById('journal-chair-additional'),
    journalChairWebsite: document.getElementById('journal-chair-website'),
    journalLastSessionDate: document.getElementById('journal-last-session-date'),
    privilegeTime: document.getElementById('privilege-time'),
    privilegeDescription: document.getElementById('privilege-description'),
    privilegeImage: document.getElementById('privilege-image'),
    privilegeImagePlaceholder: document.getElementById('privilege-image-placeholder'),
    privilegeMemberName: document.getElementById('privilege-member-name'),
    privilegePartyTag: document.getElementById('privilege-party-tag'),
    privilegeMemberDetails: document.getElementById('privilege-member-details'),
    privilegeMemberAdditional: document.getElementById('privilege-member-additional'),
    privilegeMemberWebsite: document.getElementById('privilege-member-website'),
    privilegePillTime: document.getElementById('privilege-pill-time'),
    privilegeCard: document.getElementById('privilege-card'),
    privilegeSection: document.getElementById('privilege-section'),
    privilegeTagText: document.getElementById('privilege-tag-text'),
    privilegeHelp: document.getElementById('privilege-help'),
    privilegePills: document.getElementById('privilege-pills'),
    privilegeResolution: document.getElementById('privilege-resolution'),
    privilegeResolutionId: document.getElementById('privilege-resolution-id'),
    privilegeResolutionTitle: document.getElementById('privilege-resolution-title'),
    privilegeResolutionOutcome: document.getElementById('privilege-resolution-outcome'),
    privilegeNoticeSection: document.getElementById('privilege-notice-section'),
    privilegeNoticeTime: document.getElementById('privilege-notice-time'),
    privilegeNoticeDescription: document.getElementById('privilege-notice-description'),
    privilegeNoticeCard: document.getElementById('privilege-notice-card'),
    privilegeNoticeImage: document.getElementById('privilege-notice-image'),
    privilegeNoticeMemberName: document.getElementById('privilege-notice-member-name'),
    privilegeNoticePartyTag: document.getElementById('privilege-notice-party-tag'),
    privilegeNoticeMemberDetails: document.getElementById('privilege-notice-member-details'),
    privilegeNoticeMemberAdditional: document.getElementById('privilege-notice-member-additional'),
    privilegeNoticeMemberWebsite: document.getElementById('privilege-notice-member-website'),
    oneMinuteTime: document.getElementById('one-minute-time'),
    oneMinuteDescriptionLine: document.getElementById('one-minute-description-line'),
    specialOrderTime: document.getElementById('special-order-time'),
    specialOrderDescriptionLine: document.getElementById('special-order-description-line'),
    jointMeetingTime: document.getElementById('joint-meeting-time'),
    jointMeetingDescriptionLine: document.getElementById('joint-meeting-description-line'),
    tellersTime: document.getElementById('tellers-time'),
    tellersDescription: document.getElementById('tellers-description'),
    tellersList: document.getElementById('tellers-list'),
    messageTime: document.getElementById('message-time'),
    messageFromLine: document.getElementById('message-from-line'),
    messageBody: document.getElementById('message-body'),
    morningHourTime: document.getElementById('morning-hour-time'),
    certElectionTime: document.getElementById('cert-election-time'),
    certElectionText: document.getElementById('cert-election-text'),
    certElectoralTime: document.getElementById('cert-electoral-time'),
    certElectoralText: document.getElementById('cert-electoral-text'),
    sineDieTime: document.getElementById('sine-die-time'),
    sineDieDescriptionLine: document.getElementById('sine-die-description-line'),
    newSessionTime: document.getElementById('new-session-time'),
    newSessionDescriptionLine: document.getElementById('new-session-description-line'),
    adminOathTime: document.getElementById('admin-oath-time'),
    adminOathAdministeredBy: document.getElementById('admin-oath-administered-by'),
    adminOathRecipients: document.getElementById('admin-oath-recipients'),
    jointSessionTime: document.getElementById('joint-session-time'),
    jointSessionDescriptionLine: document.getElementById('joint-session-description-line'),
    jointSessionPresidingLine: document.getElementById('joint-session-presiding-line'),
    silenceSection: document.getElementById('silence-section'),
    silenceTitle: document.getElementById('silence-title'),
    silenceDescription: document.getElementById('silence-description'),
    silenceTime: document.getElementById('silence-time'),
    oathSection: document.getElementById('oath-section'),
    oathImagePlaceholder: document.getElementById('oath-image-placeholder'),
    oathImage: document.getElementById('oath-image'),
    oathMemberTitle: document.getElementById('oath-member-title'),
    oathMemberName: document.getElementById('oath-member-name'),
    oathMemberDescription: document.getElementById('oath-member-description'),
    oathTime: document.getElementById('oath-time'),
    committeeChairSection: document.getElementById('committee-chair-section'),
    committeeChairImage: document.getElementById('committee-chair-image'),
    committeeChairImagePlaceholder: document.getElementById('committee-chair-image-placeholder'),
    committeeChairMemberTitle: document.getElementById('committee-chair-member-title'),
    committeeChairMemberName: document.getElementById('committee-chair-member-name'),
    committeeChairPartyTag: document.getElementById('committee-chair-party-tag'),
    committeeChairTime: document.getElementById('committee-chair-time'),
    committeeChairMemberDetails: document.getElementById('committee-chair-member-details'),
    committeeChairMemberAdditional: document.getElementById('committee-chair-member-additional'),
    committeeChairMemberWebsite: document.getElementById('committee-chair-member-website'),
    speakerSection: document.getElementById('speaker-section'),
    speakerImage: document.getElementById('speaker-image'),
    speakerImagePlaceholder: document.getElementById('speaker-image-placeholder'),
    speakerMemberTitle: document.getElementById('speaker-member-title'),
    speakerMemberName: document.getElementById('speaker-member-name'),
    speakerPartyTag: document.getElementById('speaker-party-tag'),
    speakerTime: document.getElementById('speaker-time'),
    speakerMemberDetails: document.getElementById('speaker-member-details'),
    speakerMemberAdditional: document.getElementById('speaker-member-additional'),
    speakerMemberWebsite: document.getElementById('speaker-member-website'),
    speakerMemberDescription: document.getElementById('speaker-member-description'),
    congressInfo: document.getElementById('congress-info'),
    nextSessionCountdown: document.getElementById('next-session-countdown'),
    airportDelaysList: document.getElementById('airport-delays-list'),
    absenteeRollInfo: document.getElementById('absentee-roll-info'),
    // Bills This Week elements
    billsLastUpdate: document.getElementById('bills-last-update'),
    ruleBillsList: document.getElementById('rule-bills-list'),
    suspensionBillsList: document.getElementById('suspension-bills-list'),
    // Header elements
    todayDate: document.getElementById('today-date'),
    sessionStatus: document.getElementById('session-status'),
    sessionIndicator: document.getElementById('session-status')?.querySelector('.session-indicator'),
    sessionText: document.getElementById('session-status')?.querySelector('.session-text'),
    nextVotes: document.getElementById('next-votes'),
    floorStatus: document.getElementById('floor-status'),
};

// Debate rule tag: clicking the PURSUANT TO button opens the H.Res. modal
if (elements.debateRuleTag) {
    elements.debateRuleTag.addEventListener('click', e => {
        const btn = e.target.closest('[data-bill-id]');
        if (btn) openBillModal(btn.dataset.billId);
    });
}

// VIEW BILL button in vote header
if (elements.voteBillBtn) {
    elements.voteBillBtn.addEventListener('click', () => {
        const billId = elements.voteBillBtn.dataset.billId;
        if (billId) openBillModal(billId);
    });
}

// RSS Feed Configuration
const RSS_CONFIG = {
    workerUrl: 'https://api.evanhollander.org/house-floor/api/proceedings',
    refreshInterval: 5000 // 5 seconds; proceedings drives mode switching
};

// Date override for testing proceedings from a specific date (set via console)
let proceedingsDateOverride = null;

// News Ticker Configuration
// DomeWatch API Configuration
const DOMEWATCH_CONFIG = {
    baseUrl: 'https://data.domewatch.us/v1',
    workerUrl: 'https://api.evanhollander.org/house-floor/api/domewatch-floor',
    refreshInterval: 10000 // 10 seconds for floor data
};

// House Makeup Configuration
const HOUSE_MAKEUP_CONFIG = {
    url: 'https://clerk.house.gov/xml/lists/MemberData.xml',
    refreshInterval: 300000 // 5 minutes
};

// State for RSS feed
let proceedingsData = [];
let nextSessionAt = null;
// The countdown's text and its show-or-hide are lib/session-clock.js, shared with the Senate board.
function updateNextSessionCountdown() { SessionClock.show(elements.nextSessionCountdown, nextSessionAt); }

// Absentee filter state
// The Vote Series panel with nothing to show (lib/empty-state.js): three ghost steps in the shape of a real series, so the panel says what will fill it.
const VOTE_SERIES_EMPTY_HTML = EmptyState.html({ shape: 'timeline', title: 'No active vote series', text: 'Each vote will appear here as a step, in the order it is called.' });
let _absenteePanel = null; // lib/missing-members.js, made in initEventListeners

// State for House makeup
let houseMakeup = null;
let vacancies = [];
let lastUpdatedDate = null;
let _chaplainPhotoCache = null; // { name, url }; avoids repeat Wikipedia lookups
let _lastChaplainName = null;   // last House Chaplain name seen; drives the info popup

// Congress Information
let currentCongress = null;
let currentSession = null;
let controllingParty = null;

// Worker endpoint configurations
const MEMBER_DATA_CONFIG = {
    workerUrl: 'https://api.evanhollander.org/house-floor/api/member-data',
    refreshInterval: 3600000 // 1 hour
};

// getMemberXml(); alias for getMemberDataXml(), defined further below

const CONGRESS_INDEX_CONFIG = {
    workerUrl: 'https://api.evanhollander.org/house-floor/api/congress-index',
    refreshInterval: 300000 // 5 minutes
};

// ISO 7001 PI TF 016 (Arrivals; landing plane) and a vertical-flip of the same for Departures.
// PI TF 016 path renders reliably at small sizes; PI TF 015 (departures) does not, so we derive
// the departure glyph by flipping PI TF 016 vertically (plane ascending instead of descending).
// Airport delays live in lib/airport-delays.js so the Senate board renders the
// identical panel. The closure-window and runway-NOTAM rules in there are the
// reason: two copies would have meant two versions of those judgements.
const { fetchAirportNames, fetchAirportDelays, updateAirportDelaysDisplay, FAA_CONFIG } = globalThis.AirportDelays;

// Convert a string to Title Case, respecting common minor words
function toTitleCase(str) {
    const minors = new Set(['a','an','the','and','but','or','for','nor','on','at','to','by','of','in','up']);
    return str.toLowerCase().replace(/\b\w+/g, (word, offset) =>
        (offset === 0 || !minors.has(word)) ? word.charAt(0).toUpperCase() + word.slice(1) : word
    );
}

// Captions arrive capitalized throughout. A name read out of them sits next to
// names the Clerk publishes in mixed case, so it is normalised to match -- but
// only when it really is all caps, because lowercasing first would turn an
// already-published "McGovern" into "Mcgovern".
function spokenNameCase(str) {
    const name = String(str || '').trim().replace(/\s+/g, ' ');
    return /[a-z]/.test(name) ? name
        : name.toLowerCase().replace(/\b([a-z])/g, (m, c) => c.toUpperCase());
}

// Parse a debate length phrase like "forty minutes" or "one hour" into "40 MIN" / "1 HR"
function parseDebateLength(text) {
    const lower = text.trim().toLowerCase();
    const wordMap = {
        'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5,
        'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10,
        'fifteen': 15, 'twenty': 20, 'thirty': 30, 'forty': 40,
        'forty-five': 45, 'forty five': 45,
        'sixty': 60, 'ninety': 90,
        'one and a half': 90, 'one and one-half': 90,
    };
    const m = lower.match(/^(.+?)\s+(hours?|minutes?)$/);
    if (!m) return null;
    const numPart = m[1].trim();
    const unit = m[2];
    const n = wordMap[numPart] ?? parseInt(numPart, 10);
    if (!n || isNaN(n)) return null;
    return unit.startsWith('hour') ? (n === 1 ? '1 HOUR' : `${n} HOURS`) : `${n} MIN`;
}

// Utility function to format dates

// Accepts date strings in various formats (ISO, M/D/YY, M/D/YYYY) → "20 May 2026"
function formatDate(dateStr) {
    if (!dateStr) return 'No date';

    // Parse "4/22/26" or "1/6/2026"
    const slash = dateStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (slash) {
        const fullYear = slash[3].length === 2 ? 2000 + parseInt(slash[3]) : parseInt(slash[3]);
        const d = new Date(fullYear, parseInt(slash[1]) - 1, parseInt(slash[2]));
        return fmtDate(d);
    }

    // ISO or any other parseable string; parse as local date to avoid UTC offset shifting the day
    const isoLocal = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoLocal) {
        const d = new Date(parseInt(isoLocal[1]), parseInt(isoLocal[2]) - 1, parseInt(isoLocal[3]));
        return fmtDate(d);
    }

    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) return fmtDate(d);

    return dateStr;
}

// House Voting Days Configuration
const VOTING_DAYS_CONFIG = {
    workerUrl: 'https://api.evanhollander.org/house-floor/api/voting-days',
    refreshInterval: 3600000 // 1 hour
};

// State for voting days data
let votingDaysData = {
    days: [],
    lastUpdated: null,
    currentSessionStatus: 'unknown'
};



// Bills This Week Configuration
const BILLS_CONFIG = {
    workerUrl: 'https://api.evanhollander.org/house-floor/api/bills',
    refreshInterval: 300000 // 5 minutes; SSE + fetchFloorData() already trigger bills refresh on vote events
};

// State for bills data
const billDataMap = new Map();

// Map from normalized bill ID -> rule info {hres, hresNum, pdfUrl, ruleStatus}
const specialRulesMap = new Map();

// Map from normalized bill ID -> Democratic Whip recommendation
// { recommendation: "YES"|"NO", confidence: "high"|"medium"|"low" }
const whipRecMap = new Map();

// Lookup map from member name -> casualty status (e.g. "Retiring", "Running for Senate")
// Populated at startup from /api/casualty-list.  Keys: "FIRSTNAME LASTNAME" and "LASTNAME".
let casualtyMap = {};

// Committee marks and chips are lib/committees.js, shared with the Senate board's bill modal.
const { committeeChipHtml } = Committees;

// Normalize a bill ID to match the rules.house.gov slug format, e.g. "H.R. 1041" -> "HR1041"
function normalizeBillIdForRules(billId) {
    // One rule, shared with worker.js; see lib/bill-id.js. Kept as a wrapper
    // because this name is used in ~30 places here.
    return BillId.normalizeBillId(billId);
}

// Extract a normalized bill ID from arbitrary text (question, legisNum, etc.).
// Flexible: allows optional dots and spaces inside the bill type prefix AND
// between the prefix and number, e.g. "H. R. 3633", "H.R.3633", "H.R. 3633",
// "H.Res. 45", "S. 1234", "S.1234" all return the same normalized form.
// Uses \s* (not \s+) because DomeWatch legisNum can be "H.R.3633" (no space).
// Returns the normalized string (e.g. "HR3633") or null if no match.
function extractBillNormFromText(text) {
    if (!text) return null;
    const m = text.match(/\b(H\.?\s*J\.?\s*Res\.?|H\.?\s*Con\.?\s*Res\.?|H\.?\s*Res\.?|H\.?\s*R\.?|S\.?\s*J\.?\s*Res\.?|S\.?\s*Con\.?\s*Res\.?|S\.?\s*Res\.?|S\.?)\s*(\d+)/i);
    if (!m) return null;
    return normalizeBillIdForRules(m[1] + m[2]);
}

// Called by SSE event: casualty-list. Populates casualtyMap.
function applyCasualtyData(data) {
    if (data && typeof data === 'object' && !data.error) casualtyMap = data;
}

// Look up a member's casualty status using their match object from the Clerk XML.
// Returns e.g. "Retiring", "Running for Senate", or null if not on the casualty list.
function getCasualtyStatus(match) {
    if (!match || !casualtyMap) return null;
    const firstName = (match.firstName || '').toUpperCase();
    const lastName  = (match.lastName  || '').toUpperCase();
    if (firstName && lastName) {
        const full = `${firstName} ${lastName}`;
        if (full in casualtyMap) return casualtyMap[full];
    }
    if (lastName && lastName in casualtyMap) return casualtyMap[lastName];
    return null;
}

// fetchSpecialRules() and fetchWhipRecs() removed; both are delivered via
// the SSE event: bills payload (rules + whip bundled by the Durable Object).

// ── Whip Floor Updates (Firestore ActivityFeeds via worker proxy) ────────────
// Shared cache of the last fetched items; lets updateVoteTimelineStatus()
// refresh circle states on each SSE tick without re-fetching Firestore.
let whipFloorItems = [];
let whipNoticeFilter = null; // null = all; 'floor'|'daily'|'nightly'|'weekly' = filtered

// ── Vote recs state ──────────────────────────────────────────────────────────
// currentVotesList: [{billId, text, duration, action}] from latest series render
let currentVotesList = [];

// Who controls the House right now.
//
// Derived from the Clerk's MemberData <majority> element, the same source the
// control badge reads, so a change of control needs no edit here. The constant
// is only the value to assume before that XML has loaded; it does not need to
// be right after a flip, it needs to be a sane default for the first second of
// a page load.
//
// This used to be a hand-maintained const with "flip this when control
// changes" on it, which meant control could change in the badge (live from the
// Clerk) and not in the vote-recommendation presets (stale by hand), and the
// two would quietly disagree.
// ── Which chamber is this board ──────────────────────────────────────────────
//
// One codebase, two hostnames. Every recurring title on the board that names a
// chamber lives here, so a Senate build overrides this object rather than
// hunting through 12,000 lines for the word "House".
//
// Only the repeating titles are here. One-off prose -- the sine die line, the
// question-of-privileges line, the info-popup bodies -- is not chamber-variable
// so much as chamber-specific writing, and a Senate build wants its own copy of
// those rather than a swapped noun.
//
// The values below are exactly what the board has always rendered, so the House
// output is unchanged by this indirection.
const CHAMBERS = {
    house: {
        id: 'house', name: 'House',
        chaplainTitle:  'House Chaplain',
        presidingTitle: 'Speaker of the House',
        readingClerk:   'House Reading Clerk',
        teller:         'House teller',
        officers:       'Officers of the House',
        dean:           'Dean of the House',
    },
    senate: {
        id: 'senate', name: 'Senate',
        chaplainTitle:  'Senate Chaplain',
        presidingTitle: 'President pro tempore',
        readingClerk:   'Senate Reading Clerk',
        teller:         'Senate teller',
        officers:       'Officers of the Senate',
        // The Senate has no Dean; the President pro tempore administers the oath.
        dean:           'President pro tempore',
    },
};

// The hostname decides, because one Pages project serves both domains. The
// markup carries data-chamber="house" so CSS has it before this runs; anything
// unrecognised stays the House, which is what the board is today.
const CHAMBER = CHAMBERS[/(^|\.)senate-/.test(location.hostname) ? 'senate' : 'house'];
try { document.body?.setAttribute('data-chamber', CHAMBER.id); } catch (_) {}

const MAJORITY_PARTY_FALLBACK = 'R';
function majorityParty() {
    return (controllingParty === 'R' || controllingParty === 'D')
        ? controllingParty
        : MAJORITY_PARTY_FALLBACK;
}

// Granular auto-fill preferences (persisted to localStorage)
let voteRecsPrefs = (() => {
    try {
        const s = localStorage.getItem('voteRecsPrefs');
        if (s) {
            const parsed = JSON.parse(s);
            // Migrate old boolean followWhip → string ('follow'/'oppose'/null)
            if (parsed.followWhip === true)  parsed.followWhip = 'follow';
            if (parsed.followWhip === false) parsed.followWhip = null;
            return parsed;
        }
    } catch (e) {}
    return { followWhip: null, pq: null, rule: null, ruleMeasures: null, suspensions: null, mtr: null };
})();

// Last-clicked preset button ('nothing' | 'D' | 'R'), for button highlighting
let voteRecsPreset = localStorage.getItem('voteRecsPreset') || 'nothing';

// per-vote rec: key → {vote: null|'YES'|'NO', note: ''}
// key = (billId || text) + '|' + (action || '')
const voteRecsMap = new Map();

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

// ── Vote Series Timeline ───────────────────────────────────────────────────
// Matches "Floor Update – N Votes – …" notice titles.
const VOTE_SERIES_RE = /floor\s+update\s*[–\-]\s*\d+\s*votes?/i;

// A floor update that announces the next votes in a sentence, with no "N Votes" title and no list:
// "...another series of votes on the motion to recommit and passage of H.R. 11245, passage of S. 4668,
// and adoption of H.Con.Res. 126. These will be the last votes of the day." Without this the Vote Series
// panel kept showing the earlier series and never the votes still to come.
const PROSE_SERIES_RE = /\b(?:another|next|final|last)\s+series\s+of\s+votes?\b|\bseries\s+of\s+votes?\b/i;
function parseProseVoteItems(htmlBody) {
    const text = String(htmlBody || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const start = text.search(PROSE_SERIES_RE);
    if (start < 0) return [];
    let seg = text.slice(start);
    const end = seg.search(/\bthese\s+will\s+be\b|\bthe\s+last\s+votes\b/i);
    if (end > 0) seg = seg.slice(0, end);
    const re = /(H\.\s*J\.\s*Res\.|H\.\s*Con\.\s*Res\.|H\.\s*Res\.|H\.\s*R\.|S\.\s*J\.\s*Res\.|S\.\s*Con\.\s*Res\.|S\.\s*Res\.|S\.)\s*(\d+)/gi;
    const out = [], seen = new Set();
    let last = 0, m;
    while ((m = re.exec(seg)) !== null) {
        const before = seg.slice(last, m.index).toLowerCase();
        last = m.index + m[0].length;
        const billId = `${m[1].replace(/\s+/g, '')} ${m[2]}`;
        const actions = [];
        if (/recommit/.test(before)) actions.push('motion to recommit');
        if (/previous\s+question/.test(before)) actions.push('previous question');
        if (/passage/.test(before)) actions.push('passage');
        else if (/adopt|agree/.test(before)) actions.push('adoption');
        if (!actions.length) actions.push(null);
        for (const action of actions) {
            const k = `${billId}::${action ?? ''}`;
            if (seen.has(k)) continue;
            seen.add(k);
            out.push({ text: '', billId, duration: null, action });
        }
    }
    return out;
}
// The Whip's forecast of the votes coming next, when it names rules rather than bills:
// "Next votes predicted: at approximately 3:45 p.m., on Rule #3 (NDAA) and and Rule #1 (College Sports)."
// Each rule comes back as { ruleNo, hint }; the hint (the words in parentheses) is how the page finds the rule's H.Res. (resolveRuleVoteItems).
const PREDICTED_RE = /\bnext(?:\/last)?(?:\s+expected)?\s+votes?\s+predicted\b/i;
function parsePredictedRuleItems(htmlBody) {
    const text = String(htmlBody || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const start = text.search(PREDICTED_RE);
    if (start < 0) return [];
    const seg = text.slice(start).split(/\*\*|\bmembers\s+are\b/i)[0];
    const out = [], seen = new Set();
    for (const m of seg.matchAll(/\brule\s*#\s*(\d+)\s*(?:\(([^)]*)\))?/gi)) {
        if (seen.has(m[1])) continue;
        seen.add(m[1]);
        out.push({ text: `Rule #${m[1]}${m[2] ? ` (${m[2].trim()})` : ''}`, billId: null, duration: null, action: null, ruleRef: { ruleNo: Number(m[1]), hint: (m[2] || '').trim() } });
    }
    return out;
}
// A floor notice counts as a series announcement by its title, or by announcing a series of votes in its words
const isVoteSeriesNotice = (item) => VOTE_SERIES_RE.test(item.title) ||
    ((item.noticeType || 'floor') === 'floor' && (parsePredictedRuleItems(item.body).length > 0 || parseProseVoteItems(item.body).length > 0));
// The votes coming next come first: a notice that forecasts rule votes ahead of a later series of votes lists the forecast (its 3:45 PM rules), not the later series
const parseSeriesItems = (item) => VOTE_SERIES_RE.test(item.title)
    ? parseVoteItemsFromHtml(item.body)
    : (parsePredictedRuleItems(item.body).length ? parsePredictedRuleItems(item.body) : parseProseVoteItems(item.body));

// Find the rule behind each "Rule #N (hint)" row, by the name the Whip gives it ("NDAA", "College Sports") against the title of the rule and of the bills it covers.
// A row whose rule is not found keeps the Whip's own words.
function hintMatchesTitle(hint, title) {
    const h = String(hint || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim(), t = String(title || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ');
    if (!h) return false;
    if (t.includes(h)) return true;
    if (/^[a-z]{3,}$/.test(h)) {   // an acronym: its letters are the initials of some of the title's words, in order
        let i = 0;
        for (const w of t.split(/\s+/).filter(Boolean)) if (w[0] === h[i]) i++;
        return i === h.length;
    }
    return false;
}
function resolveRuleVoteItems(votes) {
    return votes.map((v) => {
        if (!v.ruleRef) return v;
        const matches = [];
        for (const entry of specialRulesMap.values()) {
            if (matches.some(e => e.hresNum === entry.hresNum)) continue;
            const titles = [entry.title, ...(entry.bills || []).map(b => {
                for (const [key, val] of billDataMap) if (normalizeBillIdForRules(key) === b) return val.title;
                return '';
            })];
            if (titles.some(t => hintMatchesTitle(v.ruleRef.hint, t))) matches.push(entry);
        }
        return matches.length === 1 ? { ...v, billId: matches[0].hres, text: '' } : v;
    });
}

// Parse vote items from a Whip notice body HTML.
// The Whip's format is inconsistent: first vote often appears in a plain <p>,
// subsequent votes in <ol><li>. Scan ALL <p> and <li> elements and keep only
// those that contain a bill reference. Deduplicate by billId (same bill can
// appear in both a "Following this vote..." paragraph AND an <ol><li>).
// Outside HTML, parsed without being brought to life: a <template>'s content belongs to a document with no browsing context, so an image in it is not
// fetched and no handler runs. A plain detached <div> does both (only the Content-Security-Policy stopped the handler). `|| t` is for the tests' stand-in document.
function inertHtml(html) {
    const t = document.createElement('template');
    t.innerHTML = html || '';
    return t.content || t;
}

function parseVoteItemsFromHtml(htmlBody) {
    // inertHtml, written out: the tests lift this function out of the file by itself
    const tpl = document.createElement('template');
    tpl.innerHTML = htmlBody || '';
    const div = tpl.content || tpl;
    const seen = new Set();
    const results = [];
    const SUSPENSION_RE = /under\s+suspension\s+of\s+the\s+rules/i;

    // Elements that contain a bill reference but are NOT actual vote items;
    // scheduling context, reminders, postponements, cancellations.
    const NON_VOTE_RE = new RegExp([
        /^[\*\s]*members\s+are\s+(?:advised|reminded|further\s+advised)\b/,
        /^any\s+recorded\s+votes?\s+requested\s+on\b/,
        /\bwill\s+be\s+postponed\b/,
        /\bhave\s+been\s+postponed\b/,
        // A forecast of votes still to come, not an item in THIS series. Unanchored and
        // tolerant of the Whip's variants ("Next votes predicted:", "Next/Last expected
        // votes predicted:"); the anchored, literal-"next/last" version this replaces
        // matched neither of the forms the feed actually publishes, and the phrase is
        // appended to the end of a paragraph as often as it starts one.
        /\bnext(?:\/last)?(?:\s+expected)?\s+votes?\s+predicted\b/,
        // Scheduling sentences for LATER business: "At approximately 5:00 p.m., the
        // House will take a vote on passage of H.R. 8035." They name a bill, so without
        // this they became phantom rows carrying no action; across the Whip's whole
        // feed this was the ONLY reason a series ever showed more votes than the notice
        // announced. Real items open with an action ("Passage of…", "Adoption of…",
        // "Motion on Ordering…") or a bare bill ID, never with a clock time.
        // The series' own start estimate reads "At approximately…" from the notice text
        // in parseVoteSeriesMeta, independently of this parse, so it is unaffected.
        /^at\s+approximately\b/,
        /^(?:after|following)\s+(?:last\s+votes?|(?:general\s+)?debate|the\s+(?:first|second|third|fourth)\s+vote\s+series|this\s+vote\s+series)\b/,
        /\bsign\s+the\s+\S+\s+discharge\s+petition\b/i,
        /house\s+republicans\s+have\s+pulled\s+the\s+vote/,
        // Intro/connector sentences ("The House is now taking the following votes on
        // H.R. 8800 – ...:" / "...the House will take the following vote on a bill
        // considered under suspension...:") often name the bill under consideration,
        // which made them get parsed as if they were a real vote item for that bill;
        // showing up as a phantom entry with whatever rollLog result happened to match
        // that bill number first, unrelated to any real vote/action.
        /\bthe\s+following\s+votes?\b/,
    ].map(r => r.source).join('|'), 'i');

    // The sentence introducing the NEXT vote is frequently tacked onto the END of the
    // CURRENT <li> rather than living in its own element:
    //   <li>…Passage of H.J.Res. 1 – … – 15 minutes<br><br>Following this vote, the
    //   House will take the following vote:</li>
    // Because NON_VOTE_RE vetoes the whole element, that trailing connector took the
    // real vote item down with it and the first vote of the series vanished from the
    // timeline entirely. Cut the text at the connector so the veto below judges only
    // this item's own words.
    // No leading \b: <br> contributes no text, so the element reads
    // "…15 minutesFollowing this vote…" with no separator at all.
    // A connector at position 0 is deliberately left alone; nothing precedes it, so
    // the element really is pure connector text and NON_VOTE_RE should still veto it
    // (that guard is what stops intro sentences naming a bill from becoming phantom
    // vote entries).
    const NEXT_VOTE_CONNECTOR_RE = /(?:following\s+(?:this|that|these)\s+votes?\b|after\s+(?:this|these)\s+votes?\b|the\s+house\s+will\s+then\s+take\b)/i;

    // Full action-prefix regex; order matters (longer/more-specific first)
    const ACTION_RE = /^(?:\(IF\s+(?:REQUESTED|OFFERED)\)\s*)?(?:(?:democratic|republican)\s+)?(concurring\s+in\s+the\s+senate\s+amendments?\s+to|final\s+passage\s+of|adoption\s+of|passage\s+of|consideration\s+of|amendment\s+to|motion\s+on\s+ordering\s+the\s+previous\s+question\s*(?:\([^)]*\))?|motion\s+to\s+recommit\s+on|motion\s+to\s+(?:re)?commit\s+on|motion\s+to\s+discharge\s+(?:on\s+)?|motion\s+to\s+table\s+(?:on\s+)?|motion\s+to\s+refer\s+(?:on\s+)?)\s*/i;

    // Normalize raw action string → canonical token
    function canonicalAction(raw) {
        const a = raw.toLowerCase();
        if (/senate\s+amendment/.test(a))      return 'senate amendment';
        if (/final\s+passage/.test(a))          return 'final passage';
        if (/adoption/.test(a))                 return 'adoption';
        if (/passage/.test(a))                  return 'passage';
        if (/consideration/.test(a))            return 'consideration';
        if (/amendment\s+to/.test(a))           return 'amendment to rule';
        if (/previous\s+question/.test(a))      return 'previous question';
        if (/motion\s+to\s+recommit/.test(a))   return 'motion to recommit';
        if (/motion\s+to\s+(?:re)?commit/.test(a)) return 'motion to commit';
        if (/motion\s+to\s+discharge/.test(a))  return 'motion to discharge';
        if (/motion\s+to\s+table/.test(a))      return 'motion to table';
        if (/motion\s+to\s+refer/.test(a))      return 'motion to refer';
        return null;
    }

    let suspensionContext = false;

    for (const el of div.querySelectorAll('p, li')) {
        const rawFull = el.textContent.trim();
        if (!rawFull) continue;

        // Suspension context is read from the full text; it can be stated in the same
        // element that carries a trailing connector.
        if (SUSPENSION_RE.test(rawFull)) suspensionContext = true;

        const connM = NEXT_VOTE_CONNECTOR_RE.exec(rawFull);
        const raw = (connM && connM.index > 0) ? rawFull.slice(0, connM.index).trim() : rawFull;
        if (!raw) continue;
        if (NON_VOTE_RE.test(raw)) continue; // scheduling/reminder text; not a vote item

        // Check for the "Sponsor #N" amendment format FIRST, before the generic bill-ID
        // scan below; an amendment's own summary text can legitimately reference some
        // OTHER, unrelated bill (e.g. "Self #28 – ... This amendment is identical to
        // H.R.8769, introduced by Rep. Keith Self..."), which the generic scan would
        // otherwise match and mistake for this item's actual subject, hiding it from the
        // amendment-vote handling entirely. "Sponsor #N –" is a distinctive prefix used
        // only for amendment vote-series items, so it always wins when present.
        if (el.tagName.toLowerCase() === 'li') {
            const amdtPrefixM = raw.match(/^([A-Za-z][A-Za-z.\s'"()-]*?)\s+#\s*(\d+)\b/);
            if (amdtPrefixM) {
                const labelText = raw
                    .replace(/\s*[–\-]\s*VOTE\s+(?:YES|NO)\b/gi, '')
                    .replace(/\s*[–\-]\s*\d+\s*min(?:utes?)?/gi, '')
                    .trim();
                const durMatch = raw.match(/\b(\d+)\s*min(?:utes?)?/i);
                const sponsorKey = amendmentSponsorKey(amdtPrefixM[1]);
                let amdtBillId = null, amdtNum = null, amdtEnBlocNums = null, amdtStatus = null, amdtVoteText = null, amdtAbsences = null;
                const entry = resolveAmendmentVoteEntry(sponsorKey, parseInt(amdtPrefixM[2], 10));
                if (entry) {
                    amdtBillId = entry.billId; amdtNum = entry.num; amdtEnBlocNums = entry.enBlocNums;
                    amdtStatus = entry.status; amdtVoteText = entry.voteText; amdtAbsences = entry.absences || null;
                }
                // billId stays null (this item's status/label must NOT be driven by the
                // underlying bill's own votes; a passed suspension vote on the same bill
                // would otherwise make an unrelated, still-pending amendment show as
                // "passed"). amdtBillId/amdtNum/amdtEnBlocNums are only used to make the
                // item clickable and to narrow the Amendments panel to the right entry.
                // amdtSponsorKey lets updateVoteTimelineStatus re-resolve the live entry
                // fresh on every fast-path update instead of trusting this snapshot, which
                // would otherwise go stale between full re-renders (every ~2min at most).
                results.push({ text: labelText, billId: null, duration: durMatch ? `${durMatch[1]} min` : null, action: null, amdtBillId, amdtNum, amdtEnBlocNums, amdtSponsorKey: sponsorKey, amdtStatus, amdtVoteText, amdtAbsences });
                continue;
            }
        }

        const m = raw.match(/(H\.J\.\s*Res\.|H\.Con\.\s*Res\.|H\.\s*Res\.|H\.R\.|S\.J\.\s*Res\.|S\.Con\.\s*Res\.|S\.\s*Res\.|S\.)\s*(\d+)/i);

        // Items with no bill reference: include <li> elements that aren't connector
        // phrases; covers things like "Quorum Call" and "Manual Roll Call Vote on the
        // Election of the Speaker" that appear in FDOC notices without a bill ID.
        if (!m) {
            if (el.tagName.toLowerCase() !== 'li') continue;
            if (/^(?:following|after)\b/i.test(raw)) continue; // connector phrase
            const labelText = raw
                .replace(/\s*[–\-]\s*VOTE\s+(?:YES|NO)\b/gi, '')
                .replace(/\s*[–\-]\s*\d+\s*min(?:utes?)?/gi, '')
                .trim();
            if (!labelText) continue;
            const durMatch = raw.match(/\b(\d+)\s*min(?:utes?)?/i);
            results.push({ text: labelText, billId: null, duration: durMatch ? `${durMatch[1]} min` : null, action: null });
            continue;
        }

        const billId = `${m[1].replace(/\s+/g, '')} ${m[2]}`;

        // Strip inline connector phrases and VOTE YES/NO badges
        const stripped = raw
            .replace(/^(?:following this vote[^:]*:?\s*|the house will then take[^:]*:?\s*)/i, '')
            .replace(/\s*[–\-]\s*VOTE\s+(?:YES|NO)\b/gi, '')
            .trim();

        const actionMatch = ACTION_RE.exec(stripped);
        let action;
        if (actionMatch) {
            // actionMatch[1] is the captured group (the part after any party/IF-prefix)
            action = canonicalAction(actionMatch[1] || actionMatch[0]);
            suspensionContext = false;
        } else {
            // A special rule ("Rule providing for consideration of…") is never taken up under suspension of the Rules; the flag a nearby sentence set (H.Res. 1696) is not about it. 15 December 2026:
            // the Protect College Sports rule read "Suspend the Rules and Pass".
            action = suspensionContext && !/\bproviding\s+for\s+(?:the\s+)?consideration\b/i.test(stripped) ? 'suspension' : null;
        }

        // Deduplicate on (billId, action) so the same bill can appear twice with
        // different actions (e.g. Previous Question + Adoption on H.Res. 1398).
        const seenKey = `${billId}::${action ?? ''}`;
        if (seen.has(seenKey)) continue;
        seen.add(seenKey);

        const text = actionMatch ? stripped.slice(actionMatch[0].length).trim() : stripped;
        const durMatch = text.match(/\b(\d+)\s*min(?:utes?)?/i);
        const duration = durMatch ? `${durMatch[1]} min` : null;
        results.push({ text, billId, duration, action });
    }
    return results;
}

// Map action token → patterns that a roll call's question should match.
// Used to disambiguate two items with the same billId (e.g. PQ and Rule adoption
// both reference H.Res. 722; we only mark the one whose question type matches).
const ACTION_QUESTION_PATTERNS = {
    'previous question':   [/previous\s+question/i],
    'motion to recommit':  [/recommit/i],
    'motion to commit':    [/commit/i],
    'motion to table':     [/motion\s+to\s+table/i],
    'motion to discharge': [/discharge/i],
    'motion to refer':     [/motion\s+to\s+refer/i],
    'senate amendment':    [/concur|senate\s+amendment/i],
    'adoption':            [/agreeing|adoption/i],
    'passage':             [/passage/i],
    'final passage':       [/passage/i],
    'suspension':          [/suspend/i],
    'consideration':       [/consideration/i],
    'amendment to rule':   [/amendment/i],
};

function questionMatchesAction(question, action) {
    // A row with no action named is the measure's own vote, never a motion on it: the previous question, a motion to recommit or to table is a roll call of its own, and its tally on
    // the measure's plain row (the rule's adoption showing the previous question's 212–210) is a wrong total.
    if (!action) return !/previous\s+question|motion\s+to\s+(?:re)?commit|motion\s+to\s+table|motion\s+to\s+refer|motion\s+to\s+discharge/i.test(question || '');
    const patterns = ACTION_QUESTION_PATTERNS[action.toLowerCase()];
    if (!patterns) return true; // unknown action; don't filter
    return patterns.some(re => re.test(question));
}

// Actions that are a motion ON a bill rather than a vote on the bill itself. Their
// outcome only ever lives in that motion's own roll call; never in the bill-level
// status billDataMap/specialRulesMap carry.
const PROCEDURAL_TL_ACTIONS = new Set([
    'previous question', 'motion to recommit', 'motion to commit', 'motion to table',
    'motion to discharge', 'motion to refer', 'consideration', 'amendment to rule',
]);

// Resolve one vote-timeline item's status AND where that verdict came from:
//   'active'  ; this is the roll call currently on the floor
//   'rollcall'; a completed roll call matching this bill AND this question type
//   'rules'   ; specialRulesMap's recorded outcome for an H.Res. rule
//   'billdata'; the bill's own status (Clerk proceedings feed / Congress.gov). Weak:
//                it is ONE status for the whole bill, not one per question, so it says
//                nothing about where the series has actually got to; see the ordering
//                guard in resolveVoteSeriesStatuses().
//   'none'    ; nothing resolved it (pending)
// Status is one of 'pending' | 'active' | 'passed' | 'failed'.
function getVoteTlStatusDetail(billId, action = null, skipActive = false) {
    if (!billId) return { status: 'pending', source: 'none' };

    // Normalize for H.Res. lookups
    const hresMatch = billId.match(/^H\.Res\.\s*(\d+)/i);
    const hresNum = hresMatch ? hresMatch[1] : null;
    const billNorm = normalizeBillIdForRules(billId);
    const isProcedural = PROCEDURAL_TL_ACTIONS.has((action || '').toLowerCase());

    // Check if this bill is currently being voted on.
    // Strategy: match bill# in question or bill.legisNum, then verify the question
    // type matches the expected action so PQ and Rule adoption on the same H.Res.
    // don't both show as active simultaneously.
    // Gated on the floor status actually saying a vote is underway: rollCall stays
    // populated after a vote ends (see getActiveRollNumber), so its mere presence would
    // otherwise pin the last-voted item at "VOTING" indefinitely.
    const activeRC = isFloorVoteInProgress() && !skipActive ? floorData.rollCall : null;
    if (activeRC) {
        const activeQ = activeRC.question || '';
        // Match via extractBillNormFromText, NOT a literal-period regex. A resolution's
        // question routinely carries no bill number at all ("On Agreeing to the
        // Resolution"), leaving rollCall.bill.legisNum as the only handle; and that
        // arrives in the Clerk/DomeWatch dotless form ("H RES 1490"), which a
        // /H\.\s*Res\./-style pattern never matches. The vote actually on the floor
        // therefore never resolved to 'active' and sat there reading pending while the
        // rest of the series showed results around it. Same literal-period trap already
        // fixed in voteTlResultText/getVoteTlAbsences.
        const qNorm = extractBillNormFromText(activeQ);
        const lNorm = extractBillNormFromText(activeRC.bill?.legisNum || '');
        // The question's own measure wins over the bill field, which DomeWatch can leave on the previous vote's measure (a 317–16 tally on HRes 1693's row)
        const billMatches = qNorm ? qNorm === billNorm : lNorm === billNorm;
        // A rule's plain row (no action named) is its adoption: it is not the vote on the floor while that is the previous question on the rule.
        const plainRuleDuringPQ = !action && hresNum && (/previous\s+question/i.test(activeQ) || !/agree|resolution|adopt|rule/i.test(activeQ));   // a rule's own row is its adoption ("On Agreeing to the Resolution"), nothing else
        if (billMatches && !plainRuleDuringPQ && questionMatchesAction(activeQ, action)) return { status: 'active', source: 'active' };

        // PQ votes often omit the H.Res. number from the question text entirely.
        // If the question matches a PQ pattern and this item's action is 'previous
        // question', treat it as active; the question type alone is sufficient since
        // there can only be one PQ vote at a time.
        // Only when the live roll names no measure at all: with one named (H RES 1692), a Previous Question row for another rule (1691, 1693) is not the vote on the floor.
        if (!billMatches && !qNorm && !lNorm && action === 'previous question' && /previous\s+question/i.test(activeQ)) {
            return { status: 'active', source: 'active-any-pq' };   // a guess: any previous question row fits, so the series decides which (resolveVoteSeriesStatuses)
        }
    }

    // For H.Res. resolutions, check specialRulesMap; rule votes store their
    // outcome in ruleStatus, not in billDataMap.status. ruleStatus describes the
    // resolution's own adoption, so it must not answer for a procedural motion on
    // that same H.Res. (its Previous Question item has its own roll call).
    if (hresNum && !isProcedural) {
        for (const entry of specialRulesMap.values()) {
            if (String(entry.hresNum) === hresNum) {
                if (entry.ruleStatus === 'passed') return { status: 'passed', source: 'rules' };
                if (entry.ruleStatus === 'failed') return { status: 'failed', source: 'rules' };
            }
        }
    }

    // Check rollLog directly; also check entry.bill (not just entry.question)
    // since some procedural votes ("On Ordering the Previous Question") don't
    // include the H.Res. number in the question text.
    // extractBillNormFromText handles flexible spacing ("H. R." vs "H.R.").
    // IMPORTANT: Check rollLog BEFORE billDataMap so completed votes are detected
    // even if they haven't been updated in billDataMap yet (e.g., during final vote).
    // Also skip the currently active roll to avoid marking in-progress votes as completed.
    const activeRoll = getActiveRollNumber();
    let anyMatchedRoll = null; // roll number of a resolved entry for this bill (any action); used for the PQ fallback below
    for (const entry of rollLog) {
        if (activeRoll && String(entry.roll) === activeRoll) continue; // Skip active roll
        if (isProvisionalRoll(entry)) continue;   // not final yet: the row stays pending
        const qNorm = extractBillNormFromText(entry.question);
        const bNorm = extractBillNormFromText(entry.bill);
        if (qNorm !== billNorm && bNorm !== billNorm) continue;
        // Guard against a DIFFERENT vote on the same bill number; e.g. an amendment
        // roll call ("H R 8595 - Boebert ... - On Agreeing to the Amendment"); being
        // misattributed to this item just because the bill number matches. Require the
        // question text to actually match the expected type. Skip this guard for
        // 'previous question' items: the branch below intentionally needs to find the
        // SUBSTANTIVE (non-PQ) vote on this bill to save its roll for the PQ-adjacency
        // fallback, so it can't itself require PQ-shaped question text.
        if (action !== 'previous question' && !questionMatchesAction(entry.question || '', action)) continue;
        const yeas = entry.totals?.yeas || 0;
        const nays = entry.totals?.nays || 0;
        if (yeas + nays > 0) {
            if (action !== 'previous question') return { status: rollPassed(entry) ? 'passed' : 'failed', source: 'rollcall' };
            // If this entry IS the PQ roll (question contains "previous question"), resolve directly.
            // (DomeWatch often includes the bill ID in the PQ question text, so qNorm matches billNorm
            // here even though rc.bill is empty; we can read the result straight from this entry.)
            if (/previous\s+question/i.test(entry.question || '')) return { status: rollPassed(entry) ? 'passed' : 'failed', source: 'rollcall' };
            // Otherwise it's a substantive vote for the same bill; save roll for adjacency fallback below.
            anyMatchedRoll = entry.roll;
        }
    }

    // PQ roll-call entries sometimes carry no bill reference at all (DomeWatch's rc.bill
    // is empty for "On Ordering the Previous Question"), so the loop above never
    // matches by billNorm. PQ always votes on the immediately preceding roll number
    // relative to the substantive vote on the same bill; use that adjacency.
    if (action === 'previous question' && anyMatchedRoll != null) {
        const pqRoll = String(Number(anyMatchedRoll) - 1);
        const pqEntry = rollLog.find(e => String(e.roll) === pqRoll && /previous\s+question/i.test(e.question || ''));
        if (pqEntry && !isProvisionalRoll(pqEntry)) {
            const yeas = pqEntry.totals?.yeas || 0;
            const nays = pqEntry.totals?.nays || 0;
            if (yeas + nays > 0) return { status: rollPassed(pqEntry) ? 'passed' : 'failed', source: 'rollcall' };
        }
    }

    // A procedural motion stops here. billDataMap holds ONE status for the whole bill,
    // so reading it for a Motion to Recommit / Previous Question stamps the BILL's
    // outcome onto the motion's item; that is how a single H.R. could show both its
    // Motion to Recommit AND its Passage as PASSED off one flag, neither vote taken.
    if (isProcedural) return { status: 'pending', source: 'none' };

    // Check billDataMap (updated by applyRollLogToBills via SSE)
    let bill = billDataMap.get(billId);
    if (!bill && hresNum) bill = billDataMap.get(`hres-${hresNum}`);
    // Normalized scan; handles "H. Res. 1335" (XML) vs "H.Res. 1335" (Whip) spacing mismatch
    if (!bill) {
        for (const [key, val] of billDataMap) {
            if (normalizeBillIdForRules(key) === billNorm) { bill = val; break; }
        }
    }
    if (bill?.status === 'passed') return { status: 'passed', source: 'billdata' };
    if (bill?.status === 'failed') return { status: 'failed', source: 'billdata' };

    return { status: 'pending', source: 'none' };
}

// Status every item of a vote series at once. Resolving items one at a time can't see
// that an EARLIER vote in the series hasn't happened yet, and that context is what
// separates a real result from a misattributed one.
// Items may carry a live amendment status instead of a billId (amendment items
// deliberately have none; see parseVoteItemsFromHtml).
function resolveVoteSeriesStatuses(votes) {
    const details = votes.map(({ billId, action, amdtStatus }) => {
        if (amdtStatus === 'passed') return { status: 'passed', source: 'amendment' };
        if (amdtStatus === 'failed') return { status: 'failed', source: 'amendment' };
        const d = getVoteTlStatusDetail(billId, action);
        // a previous question the floor names no measure for fits every previous question row; one the roll log has already decided is not the one on the floor
        if (d.source === 'active-any-pq') { const own = getVoteTlStatusDetail(billId, action, true); if (own.status !== 'pending') return own; }
        return d;
    });

    // The House takes a vote series in the order the Whip notice lists it, so nothing
    // below the vote currently on the floor can already be finished. Only 'billdata'
    // verdicts are walked back: those are inferences about the bill, not a record of
    // this question being called, and they are the ones that jump ahead of the series.
    // Roll-call/rule/amendment outcomes are left alone; an item whose proceedings were
    // postponed legitimately stays pending while later votes complete.
    // And only one vote is on the floor: a live roll can match several rows (a previous question that names no measure matches every previous question row in the series; a bill's
    // plain row and its other questions share a number), and each used to light up yellow. The first one the series reaches is the vote happening; the rest wait.
    let sawUnfinished = false, sawActive = false;
    return details.map(({ status, source }) => {
        if (status === 'active') { if (sawActive) return 'pending'; sawActive = true; }
        if (status === 'pending' || status === 'active') { sawUnfinished = true; return status; }
        if (sawUnfinished && source === 'billdata') return 'pending';
        return status;
    });
}

// The roll that has just closed for this row but is still PROVISIONAL (the last tally the poll saw; the Clerk's final roll call replaces it a minute or two later). The row cannot say passed or
// failed from it (a one-vote change after 0:00 once turned a 212-211 pass into FAILED 211-211), but the tally itself is still worth showing right away, marked as unconfirmed.
function provisionalRollFor(billId, action) {
    if (!billId) return null;
    const rlNorm = normalizeBillIdForRules(billId);
    const activeRoll = getActiveRollNumber();
    const live = (e) => !(activeRoll && String(e.roll) === activeRoll) && isProvisionalRoll(e) && ((e.totals?.yeas || 0) + (e.totals?.nays || 0)) > 0;
    for (const e of rollLog) {
        if (!live(e)) continue;
        const qNorm = extractBillNormFromText(e.question), bNorm = extractBillNormFromText(e.bill);
        if ((qNorm === rlNorm || bNorm === rlNorm) && questionMatchesAction(e.question || '', action)) return e;
    }
    // a previous question the Clerk and DomeWatch give no measure: it is the roll just before the rule's own vote
    if (action === 'previous question') {
        for (const sub of rollLog) {
            const qNorm = extractBillNormFromText(sub.question), bNorm = extractBillNormFromText(sub.bill);
            if ((qNorm !== rlNorm && bNorm !== rlNorm) || /previous\s+question/i.test(sub.question || '')) continue;
            const pq = rollLog.find((e) => String(e.roll) === String(Number(sub.roll) - 1) && /previous\s+question/i.test(e.question || ''));
            if (pq && live(pq)) return pq;
        }
    }
    return null;
}

// Format a vote result badge string for a completed/active circle.
// The last tally each row showed while its vote was on the floor, kept for the seconds after the vote closes: the Worker saves a roll only once DomeWatch's tally has stopped moving (about 30 seconds),
// and until then the row would have no tally at all. It is shown marked CONFIRMING, never as PASSED or FAILED, and dropped after three minutes or once the roll is saved.
const heldLiveTallies = new Map();
const HELD_TALLY_MS = 3 * 60 * 1000;
function voteTlResultText(billId, status, action = null) {
    const heldKey = `${billId}::${action ?? ''}`;
    if (status === 'pending') {
        const p = provisionalRollFor(billId, action);
        if (p) return `${p.totals.yeas}‒${p.totals.nays} · CONFIRMING`;
        const h = heldLiveTallies.get(heldKey);
        if (h && Date.now() - h.at < HELD_TALLY_MS && !rollLog.some(e => String(e.roll) === h.roll)) return `${h.yeas}‒${h.nays} · CONFIRMING`;
        return '';
    }
    if (status === 'active') {
        // Live DomeWatch counts nest the running tally under .totals (with .blue/.red
        // holding the party splits); the same shape getVoteTlAbsences reads just below
        // and every other consumer of floorData.voteCounts uses. Reading vc.yeas/vc.nays
        // off the top level always found undefined, so this badge rendered a frozen
        // "VOTING 0–0" that never moved no matter how many tally ticks arrived.
        const totals = floorData.voteCounts?.totals;
        if (totals) {
            const iv = v => Math.max(parseInt(v) || 0, 0);
            const roll = getActiveRollNumber();
            if (roll) heldLiveTallies.set(heldKey, { yeas: iv(totals.yeas), nays: iv(totals.nays), roll, at: Date.now() });
            return `VOTING ${iv(totals.yeas)}‒${iv(totals.nays)}`;
        }
        return 'VOTING';
    }
    // passed/failed; find the vote counts from specialRulesMap, rollLog, or billDataMap.
    // Every lookup below is narrowed to this item's own question type: a bill can carry
    // several roll calls (Motion to Recommit, Previous Question, Passage), and matching
    // on the bill number alone printed whichever tally came first onto all of them.
    const isProcedural = PROCEDURAL_TL_ACTIONS.has((action || '').toLowerCase());
    const hresNum = billId?.match(/^H\.Res\.\s*(\d+)/i)?.[1];
    // For H.Res., specialRulesMap stores passageVote as "yeas-nays"; the resolution's
    // own adoption, so it can't answer for a procedural motion on that resolution.
    if (hresNum && !isProcedural) {
        for (const entry of specialRulesMap.values()) {
            if (String(entry.hresNum) === hresNum && entry.passageVote) {
                return `${status.toUpperCase()} ${entry.passageVote.replace('-', '‒')}`;
            }
        }
    }
    // extractBillNormFromText (same helper getVoteTlStatusDetail/getVoteTlAbsences use) allows
    // "H R 9237" (no periods, as rollLog question text actually reads); the previous
    // inline regex here required literal periods ("H.R."), so it never matched rollLog's
    // real format and this always fell through to the billDataMap fallback below,
    // silently dropping the vote count even once status correctly resolved to passed/failed.
    const rlNorm = normalizeBillIdForRules(billId || '');
    const activeRoll = getActiveRollNumber();
    for (const entry of rollLog) {
        if (activeRoll && String(entry.roll) === activeRoll) continue; // in-progress tally isn't this item's result
        const qNorm = extractBillNormFromText(entry.question);
        const bNorm = extractBillNormFromText(entry.bill);
        if (qNorm !== rlNorm && bNorm !== rlNorm) continue;
        if (!questionMatchesAction(entry.question || '', action)) continue;
        const y = entry.totals?.yeas || 0;
        const n = entry.totals?.nays || 0;
        if (y + n > 0) return `${status.toUpperCase()} ${y}‒${n}`;
    }
    // A procedural motion has no bill-level fallback; its result exists only as its own
    // roll call, so report the outcome without a tally rather than the bill's.
    if (isProcedural) return status.toUpperCase();
    // Fallback to billDataMap latestAction vote counts
    let bill = billId ? billDataMap.get(billId) : null;
    if (!bill && hresNum) bill = billDataMap.get(`hres-${hresNum}`);
    if (!bill && billId) {
        const norm = normalizeBillIdForRules(billId);
        for (const [key, val] of billDataMap) {
            if (normalizeBillIdForRules(key) === norm) { bill = val; break; }
        }
    }
    const m = (bill?.latestAction || '').match(/(\d+)-(\d+)/);
    if (m) return `${status.toUpperCase()} ${m[1]}‒${m[2]}`;
    return status.toUpperCase();
}

// Returns { d, r, i } absences for a vote-timeline item, or null if unavailable.
// Active vote: live not_voting from current tally. Completed: from roll log.
function getVoteTlAbsences(billId, status, action = null) {
    if (status === 'pending') return null;
    if (status === 'active') {
        const vc = floorData?.voteCounts;
        if (!vc) return null;
        const d = Math.max(parseInt(vc.blue?.not_voting)   || 0, 0);
        const r = Math.max(parseInt(vc.red?.not_voting)    || 0, 0);
        const tNV = Math.max(parseInt(vc.totals?.not_voting) || 0, 0);
        const i = Math.max(tNV - d - r, 0);
        return { d, r, i };
    }
    // passed / failed; match against roll log
    if (!billId) return null;
    const billNorm = normalizeBillIdForRules(billId);
    const activeRoll = getActiveRollNumber();
    for (const entry of rollLog) {
        if (activeRoll && String(entry.roll) === activeRoll) continue; // in-progress tally isn't this item's result
        // Search question first, then fall back to bill legisNum; same as applyRollLogToBills.
        // extractBillNormFromText allows spaces inside bill-type prefixes ("H. R." etc.)
        // and no-space formats ("H.R.3633") that DomeWatch sometimes returns.
        const qNorm = extractBillNormFromText(entry.question);
        const bNorm = extractBillNormFromText(entry.bill);
        if (qNorm !== billNorm && bNorm !== billNorm) continue;
        // Narrowed to this item's question type, as in voteTlResultText; otherwise the
        // absences from a different roll call on the same bill get shown here.
        if (!questionMatchesAction(entry.question || '', action)) continue;
        const d = entry.dem?.notVoting ?? null;
        const r = entry.rep?.notVoting ?? null;
        if (d !== null || r !== null) return { d: d ?? 0, r: r ?? 0, i: entry.ind?.notVoting ?? 0 };
    }
    return null;
}

// Build colored HTML for the absences badge. Safe; content is numbers only.
// `status` matters because not_voting means two different things. On a closed
// vote it is the absence count. On one still open it is everyone who has not
// reached the floor yet -- two minutes into a fifteen-minute vote that is most
// of the chamber, and labelling 304 members "absent" reads as a quorum failure
// rather than a vote in progress. Same number either way; only the word changes.
function buildAbsenceHtml(absences, status = null) {
    if (!absences) return '';
    const { d, r, i: rawI = 0 } = absences;
    const i = rawI;
    const total = (typeof d === 'number' && typeof r === 'number') ? d + r + i : null;
    let html = `<span class="absent-d">D ${d}</span> · <span class="absent-r">R ${r}</span>`;
    if (i > 0) html += ` · <span class="absent-i">I ${i}</span>`;
    if (total !== null) html += ` · ${total} ${status === 'active' ? 'not yet voted' : 'absent'}`;
    return html;
}

// Re-render just the status circles/badges (called on every SSE vote.tally tick).
function updateVoteTimelineStatus() {
    const body = document.getElementById('vote-series-body');
    if (!body) return;
    const items = Array.from(body.querySelectorAll('.vote-tl-item'));
    // Pass 1; collect each item's live inputs. Amendment-vote items have no
    // data-bill-id (see parseVoteItemsFromHtml/renderVoteTimeline) so the bill lookup
    // always reads 'pending' for them. Re-resolve the LIVE entry from amendmentVotes by
    // sponsor+number on every call (not the amdtStatus/amdtVoteText snapshotted onto
    // currentVotesList at whip-notice-parse time); that snapshot only gets refreshed by
    // a full renderVoteTimeline re-render, which can be ~2min+ apart (or longer, since
    // it only fires when the notice text itself changes), so trusting it here left
    // amendments stuck showing whatever status they had when the notice was last parsed
    // even after they'd actually resolved. Without this, the "all complete" hide check
    // below can also never fire while any amendment item is present.
    const liveVotes = items.map((item, idx) => {
        const vote = currentVotesList[idx] || {};
        const liveAmdt = vote.amdtSponsorKey ? resolveAmendmentVoteEntry(vote.amdtSponsorKey, vote.amdtNum) : null;
        return {
            billId: item.dataset.billId || null,
            action: item.dataset.action || null,
            amdtStatus: liveAmdt?.status ?? vote.amdtStatus,
            amdtVoteText: liveAmdt?.voteText ?? vote.amdtVoteText,
            amdtAbsences: liveAmdt?.absences ?? vote.amdtAbsences,
        };
    });
    // Pass 2; status the series as a whole, so the ordering guard can see every item
    // (resolving one at a time can't tell an earlier vote hasn't been taken yet).
    const liveStatuses = resolveVoteSeriesStatuses(liveVotes);
    items.forEach((item, idx) => {
        const { billId, action, amdtVoteText, amdtAbsences } = liveVotes[idx];
        const status = liveStatuses[idx];
        const circle = item.querySelector('.vote-tl-circle');
        const result = item.querySelector('.vote-tl-result');
        if (circle) {
            circle.className = `vote-tl-circle ${status}`;
        }
        const text = amdtVoteText ? `${status.toUpperCase()} ${amdtVoteText.replace('-', '‒')}` : voteTlResultText(billId, status, action);
        if (result) {
            result.className = `vote-tl-result ${status}`;
            result.textContent = text;
            result.style.display = text ? '' : 'none';
        } else if (text) {
            // Item was rendered as pending (no result span); inject one now
            let badges = item.querySelector('.vote-tl-badges');
            if (!badges) {
                badges = document.createElement('div');
                badges.className = 'vote-tl-badges';
                item.querySelector('.vote-tl-content').appendChild(badges);
            }
            const span = document.createElement('span');
            span.className = `vote-tl-result ${status}`;
            span.textContent = text;
            badges.appendChild(span);
        }
        // Update absences badge
        const absences = amdtVoteText ? amdtAbsences : getVoteTlAbsences(billId, status, action);
        const absHtml = buildAbsenceHtml(absences, status);
        const absEl = item.querySelector('.vote-tl-absences');
        if (absEl) {
            absEl.innerHTML = absHtml;
            absEl.style.display = absHtml ? '' : 'none';
        } else if (absHtml) {
            let badges = item.querySelector('.vote-tl-badges');
            if (!badges) {
                badges = document.createElement('div');
                badges.className = 'vote-tl-badges';
                item.querySelector('.vote-tl-content').appendChild(badges);
            }
            const span = document.createElement('span');
            span.className = 'vote-tl-absences';
            span.innerHTML = absHtml;
            badges.appendChild(span);
        }
        // the (?) on the counts (and a ! when the Clerk's count and DomeWatch's disagree): there when the row has a result or absences, gone when it has neither
        const badgesEl = item.querySelector('.vote-tl-badges');
        const mismatch = (text || absHtml) ? getVoteTlMismatch(billId, status, action) : -1;
        if (badgesEl && badgesEl.dataset.infoSig !== String(mismatch)) {
            badgesEl.querySelectorAll('.vote-tl-info, .vote-tl-warn').forEach(el => el.remove());
            if (mismatch >= 0) badgesEl.insertAdjacentHTML('beforeend', voteTlInfoHtml());
            if (mismatch > 0) {
                const resEl = badgesEl.querySelector('.vote-tl-result');
                if (resEl) resEl.insertAdjacentHTML('afterend', voteTlWarnHtml(mismatch));
            }
            badgesEl.dataset.infoSig = String(mismatch);
        }
        // the (?) stays last, even when the absence badge was added after it
        const infoEl = badgesEl && badgesEl.querySelector('.vote-tl-info');
        if (infoEl && infoEl.nextElementSibling) badgesEl.appendChild(infoEl);
    });
    // a pending row with a later row decided or on the floor is a roll the Worker's log lacks: ask the Clerk
    const firstPending = liveStatuses.indexOf('pending');
    if (firstPending >= 0 && liveStatuses.slice(firstPending + 1).some((s) => s !== 'pending')) refreshClerkRolls();
    // Once every vote has a terminal result the series is over; hide immediately
    // rather than waiting for the next full re-render (matches renderVoteTimeline).
    if (liveStatuses.length && liveStatuses.every(s => s === 'passed' || s === 'failed')) {
        currentVotesList = [];
        body.innerHTML = VOTE_SERIES_EMPTY_HTML;
        const subHeader = document.getElementById('vote-series-sub-header');
        if (subHeader) subHeader.hidden = true;
        return;
    }
    // Refresh connector-dotted classes based on updated statuses
    items.forEach((item, i) => {
        const nextStatus = liveStatuses[i + 1];
        const dotted = nextStatus !== undefined && (liveStatuses[i] === 'pending' || nextStatus === 'pending');
        item.classList.toggle('connector-dotted', dotted);
    });
}

// Build the display label and description for a vote-timeline item.
// Prefers billDataMap title over Whip raw text; cleaner and authoritative.
// Motion types (Motion to Commit, Previous Question, etc.) are appended
// when detectable from rollLog or the Whip text.
// Returns { label, desc, canOpenModal }.
function voteTlLabelAndDesc(billId, whipText, action) {
    const hresNum = billId?.match(/^H\.Res\.\s*(\d+)/i)?.[1];

    // Resolve the billDataMap entry; try direct, hres-XXXX, then normalized scan
    // to handle spacing differences between Whip text and schedule XML legisNum.
    let bill = billId ? billDataMap.get(billId) : null;
    if (!bill && hresNum) bill = billDataMap.get(`hres-${hresNum}`);
    if (!bill && billId) {
        const norm = normalizeBillIdForRules(billId);
        for (const [key, val] of billDataMap) {
            if (normalizeBillIdForRules(key) === norm) { bill = val; break; }
        }
    }

    // Build label; bill ID first, qualifier in parens
    // e.g. "H.Res. 1335 (Adoption)", "H.R. 9238 (Suspend the Rules and Pass)"
    const baseLabel = billId || whipText.split(/\s[–\-]\s/)[0].trim();
    const ACTION_QUALIFIER_MAP = {
        'suspension':           'Suspend the Rules and Pass',
        'senate amendment':     'Senate Amendment',
        'final passage':        'Final Passage',
        'adoption':             'Adoption',
        'passage':              'Passage',
        'consideration':        'Consideration',
        'amendment to rule':    'Amendment to Rule',
        'previous question':    'Previous Question',
        'motion to recommit':   'Motion to Recommit',
        'motion to commit':     'Motion to Commit',
        'motion to discharge':  'Motion to Discharge',
        'motion to table':      'Motion to Table',
        'motion to refer':      'Motion to Refer',
    };
    // A simple or concurrent resolution is agreed to, not passed ("On Motion to Suspend the Rules and Agree", the Clerk's words for H.Res. 1696); a bill or joint resolution passes.
    const agreed = /^(?:H|S)\.(?:Con\.)?Res\./i.test(billId || '');
    const actionQualifier = action ? ((agreed && action.toLowerCase() === 'suspension' ? 'Suspend the Rules and Agree' : ACTION_QUALIFIER_MAP[action.toLowerCase()]) || null) : null;
    const label = actionQualifier ? `${baseLabel} (${actionQualifier})` : baseLabel;

    // Primary description: bill title from billDataMap
    let desc = bill?.title || '';

    // For H.Res. with no billDataMap entry, check specialRulesMap for context
    if (!desc && hresNum) {
        for (const [key, entry] of specialRulesMap.entries()) {
            if (String(entry.hresNum) === hresNum) {
                desc = `Rule for ${key}`;
                break;
            }
        }
    }

    // Fall back to cleaned Whip text (strip bill ID prefix, duration, connectors)
    if (!desc) {
        desc = whipText
            .replace(/^(H\.J\.Res\.|H\.Con\.Res\.|H\.Res\.|H\.R\.|S\.J\.Res\.|S\.Con\.Res\.|S\.Res\.|S\.)\s*\d+\s*[–\-]?\s*/i, '')
            .replace(/\s*[–\-]\s*\d+\s*min(?:utes?)?/gi, '')
            .replace(/\s*following this vote.*$/is, '')
            .trim();
    }

    desc = desc.replace(/^[–\-]\s*/, '');   // the Whip's "– Democrats are urged…" lead-in dash

    // If the action qualifier already covers the motion type (e.g. "Motion to Recommit"),
    // skip the motionKeywords scan; avoids duplicating it in both label and desc.
    // Still run the scan if action is a procedural qualifier (passage/adoption/suspension)
    // so that any motion embedded in the rollLog question still surfaces in desc.
    const actionIsMotion = actionQualifier && /motion|previous question/i.test(actionQualifier);
    if (!actionIsMotion) {
        const motionKeywords = [
            [/motion\s+to\s+recommit/i,          'Motion to Recommit'],
            [/motion\s+to\s+(?:re)?commit/i,      'Motion to Commit'],
            [/previous\s+question/i,              'Previous Question'],
            [/motion\s+to\s+table/i,              'Motion to Table'],
            [/motion\s+to\s+discharge/i,          'Motion to Discharge'],
            [/motion\s+to\s+refer/i,              'Motion to Refer'],
        ];
        let motion = '';
        const billNormMK = normalizeBillIdForRules(billId || '');
        for (const entry of rollLog) {
            const eq = entry.question || '';
            const eb = entry.bill || '';
            const em = (eq + ' ' + eb).match(/(H\.J\.\s*Res\.|H\.Con\.\s*Res\.|H\.\s*Res\.|H\.R\.|S\.J\.\s*Res\.|S\.Con\.\s*Res\.|S\.\s*Res\.|S\.)\s*(\d+)/i);
            if (em && normalizeBillIdForRules(`${em[1]} ${em[2]}`) === billNormMK) {
                for (const [re, lbl] of motionKeywords) {
                    if (re.test(eq)) { motion = lbl; break; }
                }
                break;
            }
        }
        if (!motion) {
            for (const [re, lbl] of motionKeywords) {
                if (re.test(whipText)) { motion = lbl; break; }
            }
        }
        if (motion && desc && !desc.toLowerCase().includes(motion.toLowerCase())) {
            desc = `${motion} • ${desc}`;
        } else if (motion && !desc) {
            desc = motion;
        }
    }

    return { label, desc };
}

// Convert an hour+minute in America/New_York to a UTC Date,
// anchored to the same ET calendar day as refDate.
function etHMtoDate(h24, min, refDate) {
    // Get a Date object whose getHours()/getMinutes() return ET wall time
    const etRef = new Date(refDate.toLocaleString('en-US', { timeZone: 'America/New_York' }));
    // Compute the UTC↔ET offset at refDate
    const offsetMs = refDate.getTime() - etRef.getTime();
    // Build target ET time on the same day
    const target = new Date(etRef);
    target.setHours(h24, min, 0, 0);
    return new Date(target.getTime() + offsetMs);
}

// Parse vote-series notice metadata: start time, live flag, total est. duration, end time.
function parseVoteSeriesMeta(currentItem, allVotes) {
    const text = inertHtml(currentItem.body).textContent;
    const ref = currentItem.publishedAt ? new Date(currentItem.publishedAt) : new Date();

    // Detect "the House is now taking the following vote(s)"
    const isLive = /the\s+house\s+is\s+now\s+taking\b/i.test(text);

    // Parse "At approximately H:MM [– H:MM] a.m./p.m."
    let approxStart = null;
    // A notice can announce more than one series ("At approximately 3:45 p.m., the House will take votes" ... "At approximately 8:15 p.m., the House will take a second
    // series of votes on ..."). A prose-announced series takes the time of the sentence that announces ITS votes: the last time before the phrase, not the first in the text.
    const TIME_RE = /at\s+approximately\s+(\d{1,2}):(\d{2})\s*(?:[-–—]\s*\d{1,2}:\d{2})?\s*(a\.m\.|p\.m\.)/gi;
    const predictedAt = VOTE_SERIES_RE.test(currentItem.title) ? -1 : text.search(PREDICTED_RE);
    const proseAt = VOTE_SERIES_RE.test(currentItem.title) || predictedAt >= 0 ? -1 : text.search(PROSE_SERIES_RE);
    const times = [...text.matchAll(TIME_RE)];
    // The forecast's own time follows its words ("Next votes predicted: at approximately 3:45 p.m."); a prose series' time comes before them
    const mTime = (predictedAt >= 0 && parsePredictedRuleItems(currentItem.body).length && times.find(t => t.index >= predictedAt))
        || (proseAt >= 0 && times.filter(t => t.index < proseAt).pop()) || times[0] || null;
    if (mTime) {
        let h = parseInt(mTime[1], 10);
        const mn = parseInt(mTime[2], 10);
        if (/p\.m\./i.test(mTime[3]) && h < 12) h += 12;
        if (/a\.m\./i.test(mTime[3]) && h === 12) h = 0;
        approxStart = etHMtoDate(h, mn, ref);
    }

    // Total estimate: first vote doubled (travel time), rest as listed
    let totalMin = 0;
    allVotes.forEach((v, i) => {
        const d = v.duration ? parseInt(v.duration, 10) : 0;
        totalMin += (i === 0) ? d * 2 : d;
    });

    // End time anchored to: approxStart (pre-vote) or publishedAt (live/unknown)
    const baseDate = approxStart || ref;
    const endTime = totalMin > 0 ? new Date(baseDate.getTime() + totalMin * 60000) : null;

    return { isLive, approxStart, totalMin, endTime };
}

// Which notice is the series, and which votes it lists, in order. Pure (no page, no clock but Date.now() for a notice with no time), so test/vote-series-select.test.js can run it on the day's real notices.
// Returns null when no notice announces a series.
function selectVoteSeries(items) {
    // Always use the MOST RECENT matching notice as the authoritative list
    // (stale high-vote-count notices from earlier series must not win).
    // Then look back up to 90 minutes to find bills that appeared in the
    // previous notice but were dropped once they completed; that way a
    // follow-up "1 vote" notice doesn't erase already-voted items.
    // ONE series at a time: the newest notice that announces votes, whether by a "Floor Update – N Votes" title or in a sentence (prose), is the series. An
    // earlier series' votes are not carried into it (12 rows once the day's earlier series were all merged in).
    const seriesItems = items.filter(isVoteSeriesNotice);
    if (!seriesItems.length) return null;
    const currentItem = seriesItems[0]; // newest-first from Firestore

    const currentVotes = parseSeriesItems(currentItem);
    // Dedup key must include the action, not just the bill; a single bill can have
    // several distinct vote-series entries (e.g. Motion to Recommit AND Final Passage
    // both on H.R. 8800). Keying by billId alone meant that once ANY entry for a bill
    // was in the current list, every OTHER entry for that same bill got silently
    // dropped when merging in completed votes from older notices below; e.g. once
    // Final Passage of H.R. 8800 was in the current list, its earlier Motion to
    // Recommit (a different action, same bill) could never be merged back in from the
    // older notice that still had it, and vice versa; exactly the "Final Passage is
    // missing" symptom reported. Amendment items (billId null, tracked via amdtBillId/
    // amdtSponsorKey/amdtNum instead) get an analogous composite key.
    const voteKey = v => v.billId ? `${v.billId}::${v.action ?? ''}`
        : v.amdtBillId ? `amdt::${v.amdtBillId}::${v.amdtSponsorKey ?? ''}::${v.amdtNum ?? (v.amdtEnBlocNums || []).join(',')}`
        : null;   // no bill (a motion to adjourn, a quorum call): never carried over from an older notice, it belongs to that notice's own series
    const currentKeySet = new Set(currentVotes.map(voteKey).filter(Boolean));

    // A titled notice's own count ("Floor Update – 5 Votes") says how many votes the series has. When the notice lists fewer (the ones already taken are
    // dropped from it), the missing ones are taken from the earlier titled notices of this series, never more than the shortfall, within 90 minutes.
    const LOOKBACK_MS = 90 * 60 * 1000;
    const baseTime = currentItem.publishedAt ? new Date(currentItem.publishedAt).getTime() : Date.now();
    const declared = VOTE_SERIES_RE.test(currentItem.title) ? Number((currentItem.title.match(/(\d+)\s*votes?/i) || [])[1]) || 0 : 0;
    const completedVotes = [];
    for (let i = 1; i < seriesItems.length && declared > currentVotes.length + completedVotes.length; i++) {
        const prev = seriesItems[i];
        if (!VOTE_SERIES_RE.test(prev.title) || !prev.publishedAt) continue;
        if (baseTime - new Date(prev.publishedAt).getTime() > LOOKBACK_MS) break;
        for (const vote of parseSeriesItems(prev)) {
            const key = voteKey(vote);
            if (key && !currentKeySet.has(key) && declared > currentVotes.length + completedVotes.length) {
                completedVotes.push(vote);
                currentKeySet.add(key);
            }
        }
    }

    // Completed (older) votes come first in the timeline; current/pending after
    return { currentItem, votes: [...completedVotes, ...currentVotes] };
}

// Render the full vote-series timeline from the latest matching notice.
function renderVoteTimeline(items) {
    const body = document.getElementById('vote-series-body');
    const subHeader = document.getElementById('vote-series-sub-header');
    const subStatus = document.getElementById('vote-series-sub-status');
    const subTiming = document.getElementById('vote-series-sub-timing');
    if (!body) return;

    const hideSubHeader = () => { if (subHeader) subHeader.hidden = true; };

    const selected = selectVoteSeries(items);
    if (!selected) {
        body.innerHTML = EmptyState.html({ shape: 'timeline', title: 'No vote series announced yet', text: `The ${whipWord('name')} posts a series when the House schedules a run of votes.` });
        hideSubHeader();
        return;
    }
    const { currentItem } = selected;
    const votes = resolveRuleVoteItems(selected.votes);
    if (votes.length === 0) {
        body.innerHTML = EmptyState.html({ shape: 'timeline', title: 'The notice lists no votes', text: 'When it names them, they will appear here in order.' });
        hideSubHeader();
        return;
    }

    // Hide the section once the most-recent series is no longer useful:
    //  (a) every vote has a terminal result (all passed/failed); the series concluded; or
    //  (b) it's stale; the latest notice is too old to be the current session's series
    //      (its roll-log data may also have been purged, which would render blank circles).
    // Staleness is measured in elapsed time (not calendar day) so an overnight series
    // posted the previous night still shows the next morning.
    // Amendment items carry their own real status (from the amendment-vote map, keyed
    // by sponsor+number) since billId is intentionally null for them; see
    // parseVoteItemsFromHtml. 'requested' (not yet a recorded-vote result) maps to
    // the normal 'pending' circle.
    const statuses = resolveVoteSeriesStatuses(votes);
    const meta = parseVoteSeriesMeta(currentItem, votes);
    const allComplete = statuses.every(s => s === 'passed' || s === 'failed');
    // Anchor staleness to elapsed time, NOT meta.isLive: a notice's "the House is now
    // taking..." text is frozen, so an 11-day-old series still parses as isLive; the very
    // case we must hide. A genuinely live series is inherently recent, so the time window
    // alone correctly keeps it visible.
    const staleAnchor = meta.endTime || (currentItem.publishedAt ? new Date(currentItem.publishedAt) : null);
    const VOTE_SERIES_STALE_MS = 12 * 60 * 60 * 1000; // hide ~12h after the series' estimated end
    const isStale = staleAnchor && (Date.now() - staleAnchor.getTime() > VOTE_SERIES_STALE_MS);
    if (allComplete || isStale) {
        currentVotesList = [];
        body.innerHTML = VOTE_SERIES_EMPTY_HTML;
        hideSubHeader();
        return;
    }

    // ── Secondary header ─────────────────────────────────────────────────────
    if (subHeader && subStatus && subTiming) {
        const { isLive, approxStart, totalMin, endTime } = meta;
        const etFmt = (d, opts) => d.toLocaleTimeString('en-US', { timeZone: 'America/New_York', ...opts });

        // Left: status message
        if (isLive) {
            const word = votes.length === 1 ? 'vote' : 'votes';
            subStatus.textContent = `The House is now taking the following ${word}:`;
        } else if (approxStart) {
            subStatus.textContent = `Est. start: ${etFmt(approxStart, { hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' })}`;
        } else {
            subStatus.textContent = '';
        }

        // Right: update time (precise) + est. total + est. end
        const timingParts = [];
        if (currentItem.publishedAt) {
            const upd = etFmt(new Date(currentItem.publishedAt), {
                hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true, timeZoneName: 'short'
            });
            timingParts.push(`Updated ${upd}`);
        }
        if (totalMin > 0) timingParts.push(`~${totalMin} min`);
        if (endTime) {
            timingParts.push(`Est. end ~${etFmt(endTime, { hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' })}`);
        }
        subTiming.textContent = timingParts.join(' · ');

        subHeader.hidden = !(subStatus.textContent || subTiming.textContent);
    }
    // ─────────────────────────────────────────────────────────────────────────

    // Store for vote-recs modal access
    currentVotesList = votes;

    const itemsHtml = votes.map(({ text, billId, duration, action, amdtBillId, amdtNum, amdtEnBlocNums, amdtVoteText, amdtAbsences }, i) => {
        const status = statuses[i];
        const nextStatus = statuses[i + 1];
        // Dotted connector when this item or the next is pending
        const connectorDotted = nextStatus !== undefined && (status === 'pending' || nextStatus === 'pending');
        // Amendment items have no billId (deliberately, see parseVoteItemsFromHtml) so
        // voteTlResultText/getVoteTlAbsences can't look anything up for them via rollLog
        //—use the tally/absences already resolved onto amdtVoteText/amdtAbsences instead
        // (matched to the amendment's own rollLog entry by sponsor+number).
        const resultText = amdtVoteText ? `${status.toUpperCase()} ${amdtVoteText.replace('-', '‒')}` : voteTlResultText(billId, status, action);
        const absences = amdtVoteText ? amdtAbsences : getVoteTlAbsences(billId, status, action);
        const absHtml = buildAbsenceHtml(absences, status);
        const { label: billLabel, desc } = voteTlLabelAndDesc(billId, text, action);
        const billAttr = billId ? ` data-bill-id="${escapeHtml(billId)}"` : '';
        const actionAttr = action ? ` data-action="${escapeHtml(action)}"` : '';
        const extraClass = connectorDotted ? ' connector-dotted' : '';
        const hasBadges = duration || resultText || absHtml;
        // Amendment-vote items (e.g. "Boebert #1") carry no billId of their own (see
        // parseVoteItemsFromHtml) but amdtBillId links to the bill's Amendments tab,
        // narrowed to the exact amendment (or en bloc group) via amdtNum/amdtEnBlocNums.
        const amdtArgs = [amdtBillId, amdtNum != null ? amdtNum : null, amdtEnBlocNums || null];
        const clickAttr = billId ? ` data-act="openBillModal" data-args="${escapeHtml(JSON.stringify([billId]))}"`
                         : amdtBillId ? ` data-act="openBillModalToAmendments" data-args="${escapeHtml(JSON.stringify(amdtArgs))}"`
                         : '';
        return `
            <div class="vote-tl-item${extraClass}${clickAttr ? ' is-link' : ''}"${billAttr}${actionAttr}${clickAttr}${clickAttr ? ' role="button" tabindex="0"' : ''}>
                <div class="vote-tl-circle ${status}"><span class="vote-tl-num">${i + 1}</span></div>
                <div class="vote-tl-content">
                    <div class="vote-tl-bill">${escapeHtml(billLabel)}</div>
                    ${desc ? `<div class="vote-tl-desc">${escapeHtml(desc)}</div>` : ''}
                    ${hasBadges ? `<div class="vote-tl-badges" data-info-sig="${resultText || absHtml ? getVoteTlMismatch(billId, status, action) : -1}">
                        ${duration ? `<span class="vote-tl-duration">${escapeHtml(duration)}</span>` : ''}
                        ${resultText ? `<span class="vote-tl-result ${status}">${escapeHtml(resultText)}</span>` : ''}
                        ${resultText ? voteTlWarnHtml(getVoteTlMismatch(billId, status, action)) : ''}
                        ${absHtml ? `<span class="vote-tl-absences">${absHtml}</span>` : ''}
                        ${resultText || absHtml ? voteTlInfoHtml() : ''}
                    </div>` : ''}
                </div>
            </div>`;
    }).join('');

    body.innerHTML = `<div class="vote-tl-items">${itemsHtml}</div>`;

    // Bill cards read currentVotesList (just updated above) to show a "Vote Pending"
    // MTR indicator ahead of the actual proceedings text existing; redraw now so
    // that shows up immediately rather than waiting on some unrelated refresh.
    updateBillsDisplay();
    decorateDebateLines();
}

// Build the Dem Whip recommendation tag for a bill, or '' if none.
function whipRecTagHtml(billId) {
    const rec = whipRecMap.get(normalizeBillIdForRules(billId));
    if (!rec || (rec.recommendation !== 'YES' && rec.recommendation !== 'NO')) return '';
    const dir = rec.recommendation === 'YES' ? 'yes' : 'no';
    const conf = (rec.confidence || '').toLowerCase();
    const confShort = conf === 'high' ? 'high' : conf === 'medium' ? 'med' : conf === 'low' ? 'low' : '';
    const title = `House ${whipWord('name')} recommends voting ${rec.recommendation}` +
        (conf ? ` (${conf} confidence)` : '') + '; source: DomeWatch';
    return `<span class="whip-tag" title="${title}" data-whip-tpl="House {name} recommends voting ${rec.recommendation}${conf ? ` (${conf} confidence)` : ''}; source: DomeWatch" data-whip-to="title">` +
        `<span class="whip-tag-label" aria-label="${whipWord('name')}" data-whip="name" data-whip-to="aria-label"><span class="whip-short" data-whip="upperShort">${whipWord('upperShort')}</span><span class="whip-full" aria-hidden="true" data-whip="upper">${whipWord('upper')}</span></span>` +
        `<span class="whip-tag-rec whip-${dir}">${rec.recommendation}</span>` +
        `</span>`;
}

// ── Vote Recs Modal ──────────────────────────────────────────────────────────

// Compare two pref objects key-by-key.
function prefsMatch(a, b) {
    return ['followWhip', 'pq', 'rule', 'ruleMeasures', 'suspensions', 'mtr']
        .every(k => a[k] === b[k]);
}

// Return which preset ('nothing'|'D'|'R'|'custom') the current prefs match.
function computeCurrentPreset() {
    const nothing = { followWhip: null, pq: null, rule: null, ruleMeasures: null, suspensions: null, mtr: null };
    if (prefsMatch(voteRecsPrefs, nothing))        return 'nothing';
    if (prefsMatch(voteRecsPrefs, getPartyPrefs('D'))) return 'D';
    if (prefsMatch(voteRecsPrefs, getPartyPrefs('R'))) return 'R';
    return 'custom';
}

// Reflect voteRecsPreset in the switcher buttons and show/hide the verify note.
function syncPresetButtons() {
    document.querySelectorAll('#vrec-preset-switcher .bills-sort-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.preset === voteRecsPreset);
    });
    const note = document.getElementById('vrec-autofill-note');
    if (note) note.hidden = (voteRecsPreset === 'nothing');
}

function voteRecKey(billId, action, text) {
    return (billId || text || '') + '|' + (action || '');
}

function getWhipRecFor(billId) {
    if (!billId) return null;
    const rec = whipRecMap.get(normalizeBillIdForRules(billId));
    if (!rec || (rec.recommendation !== 'YES' && rec.recommendation !== 'NO')) return null;
    return rec.recommendation; // 'YES' or 'NO'
}

// Return the party preset preference object for 'D' or 'R',
// accounting for current majority/minority roles.
function getPartyPrefs(party) {
    const isMajority = party === majorityParty();
    if (party === 'D') {
        // Follow Dem Whip recs where available; other positions by role
        return isMajority
            ? { followWhip: 'follow', pq: 'YES', rule: 'YES', ruleMeasures: 'YES', suspensions: 'YES', mtr: 'NO'  }
            : { followWhip: 'follow', pq: 'NO',  rule: 'NO',  ruleMeasures: 'NO',  suspensions: 'YES', mtr: 'YES' };
    }
    if (party === 'R') {
        // Oppose Dem Whip by default (Republicans vote against Dem Whip position)
        return isMajority
            ? { followWhip: 'oppose', pq: 'YES', rule: 'YES', ruleMeasures: 'YES', suspensions: 'YES', mtr: 'NO'  }
            : { followWhip: 'oppose', pq: 'NO',  rule: 'NO',  ruleMeasures: 'NO',  suspensions: 'YES', mtr: 'YES' };
    }
    return { followWhip: null, pq: null, rule: null, ruleMeasures: null, suspensions: null, mtr: null };
}

// Derive the auto-fill vote for one item from current prefs.
function applyPrefsToVote(billId, action) {
    const p = voteRecsPrefs;
    // Dem Whip rec takes priority when followWhip is 'follow'
    if (p.followWhip === 'follow' && billId) {
        const whipRec = getWhipRecFor(billId);
        if (whipRec) return whipRec;
    }
    // Flip Dem Whip rec when followWhip is 'oppose'
    if (p.followWhip === 'oppose' && billId) {
        const whipRec = getWhipRecFor(billId);
        if (whipRec) return whipRec === 'YES' ? 'NO' : 'YES';
    }
    // Map vote action to pref bucket
    switch (action) {
        case 'previous question':  return p.pq;
        case 'adoption':           return p.rule;        // Rule H.Res. adoption
        case 'consideration':      return p.rule;        // Considering the rule
        case 'amendment to rule':  return p.rule;
        case 'passage':
        case 'final passage':
        case 'senate amendment':   return p.ruleMeasures;
        case 'suspension':         return p.suspensions;
        case 'motion to recommit':
        case 'motion to commit':   return p.mtr;
        default:
            // null action + billId → assume rule measure
            return billId ? p.ruleMeasures : null;
    }
}

// Re-apply current prefs to all entries in voteRecsMap (overwrites vote, keeps note).
function applyVoteRecsAutoFill() {
    for (const { billId, text, action } of currentVotesList) {
        const key = voteRecKey(billId, action, text);
        const entry = voteRecsMap.get(key) || { vote: null, note: '' };
        entry.vote = applyPrefsToVote(billId, action);
        voteRecsMap.set(key, entry);
    }
}

// ── Prefs panel ──────────────────────────────────────────────────────────────

// Canonical string representation of a pref value for data-pref-val matching.
function prefValToStr(val) {
    if (val === null || val === undefined) return 'null';
    return String(val); // 'YES', 'NO', 'PRESENT', 'follow', 'oppose'
}

// Surgically toggle active classes on pref toggle buttons without re-rendering DOM.
// Called by setVrecPref() so pref clicks never teardown/rebuild any HTML.
function updatePrefToggles() {
    const body = document.getElementById('vrec-prefs-body');
    if (!body) return;
    body.querySelectorAll('[data-pref-key]').forEach(container => {
        const prefKey = container.dataset.prefKey;
        const valStr = prefValToStr(voteRecsPrefs[prefKey]);
        container.querySelectorAll('.bills-sort-btn[data-pref-val]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.prefVal === valStr);
        });
    });
}

// Full re-render of the prefs panel (called on modal open and preset changes only).
function renderVoteRecsPrefs() {
    const body = document.getElementById('vrec-prefs-body');
    if (!body) return;
    const p = voteRecsPrefs;

    function prefToggle(prefKey, label) {
        const valStr = prefValToStr(p[prefKey]);
        const cls = dv => dv === valStr ? ' active' : '';
        const k = escapeHtml(prefKey);
        return `<div class="vrec-pref-row">
            <span class="vrec-pref-label">${label}</span>
            <div class="bills-sort-switcher" data-pref-key="${k}">
                <button class="bills-sort-btn${cls('null')}"    data-pref-val="null"    data-act="setVrecPref" data-args="${escapeHtml(JSON.stringify([prefKey,null]))}" >—</button>
                <button class="bills-sort-btn${cls('YES')}"     data-pref-val="YES"     data-act="setVrecPref" data-args="${escapeHtml(JSON.stringify([prefKey,"YES"]))}" >Yes</button>
                <button class="bills-sort-btn${cls('NO')}"      data-pref-val="NO"      data-act="setVrecPref" data-args="${escapeHtml(JSON.stringify([prefKey,"NO"]))}" >No</button>
                <button class="bills-sort-btn${cls('PRESENT')}" data-pref-val="PRESENT" data-act="setVrecPref" data-args="${escapeHtml(JSON.stringify([prefKey,"PRESENT"]))}" >Pres</button>
            </div>
        </div>`;
    }

    // followWhip: null=—, 'follow'=Follow, 'oppose'=Oppose
    const fwStr = prefValToStr(p.followWhip);
    const fwCls = dv => dv === fwStr ? ' active' : '';

    body.innerHTML = `
        <div class="vrec-follow-whip-row">
            <span class="vrec-pref-label vrec-whip-label" aria-label="${whipWord('name')}" data-whip="name" data-whip-to="aria-label"><span class="vrec-whip-short" data-whip="short">${whipWord('short')}</span><span class="vrec-whip-full" aria-hidden="true" data-whip="name">${whipWord('name')}</span></span>
            <div class="bills-sort-switcher" data-pref-key="followWhip">
                <button class="bills-sort-btn${fwCls('null')}"   data-pref-val="null"   data-act="setVrecPref" data-args='["followWhip",null]' >—</button>
                <button class="bills-sort-btn${fwCls('follow')}" data-pref-val="follow" data-act="setVrecPref" data-args='["followWhip","follow"]' >Follow</button>
                <button class="bills-sort-btn${fwCls('oppose')}" data-pref-val="oppose" data-act="setVrecPref" data-args='["followWhip","oppose"]' >Oppose</button>
            </div>
        </div>
        ${prefToggle('pq',           'Previous Question')}
        ${prefToggle('rule',         'Rule adoption')}
        ${prefToggle('ruleMeasures', 'Rule measures')}
        ${prefToggle('suspensions',  'Suspensions')}
        ${prefToggle('mtr',          'Recommit / Commit')}`;
}

// Called by pref toggle buttons. Saves the pref, re-applies auto-fill to all rows,
// and surgically updates both the row buttons and pref toggles.
function setVrecPref(prefKey, val) {
    if (val === 'null') val = null; // safety: HTML attribute string → real null
    voteRecsPrefs[prefKey] = val;
    localStorage.setItem('voteRecsPrefs', JSON.stringify(voteRecsPrefs));
    voteRecsPreset = computeCurrentPreset();
    localStorage.setItem('voteRecsPreset', voteRecsPreset);
    applyVoteRecsAutoFill();
    syncPresetButtons();
    updatePrefToggles();
    updateAllRowButtons();
}

// Surgically update every row's selection indicator from voteRecsMap.
// Sets data-sel on the .vrec-vote-btns container; CSS does the styling.
// No class manipulation; can't be silently cleared by any re-render side effect.
function updateAllRowButtons() {
    const body = document.getElementById('vrec-body');
    if (!body) return;
    body.querySelectorAll('.vrec-row').forEach(row => {
        const key = row.dataset.vrecKey;
        const entry = voteRecsMap.get(key) || { vote: null, note: '' };
        const btns = row.querySelector('.vrec-vote-btns');
        if (btns) btns.dataset.sel = entry.vote || '';
    });
}

// ── Rows ─────────────────────────────────────────────────────────────────────

function renderVoteRecsRows() {
    const body = document.getElementById('vrec-body');
    if (!body) return;
    if (!currentVotesList.length) {
        body.innerHTML = '<div class="vrec-empty">No votes in the current series.</div>';
        updateVrecCount();
        return;
    }
    body.innerHTML = currentVotesList.map(({ billId, text, action }, i) => {
        const key = voteRecKey(billId, action, text);
        const entry = voteRecsMap.get(key) || { vote: null, note: '' };
        const { label } = voteTlLabelAndDesc(billId, text, action);
        const whipRec = getWhipRecFor(billId);
        const whipChip = whipRec
            ? `<span class="vrec-whip-chip vrec-whip-${whipRec.toLowerCase()}"><span data-whip="upperShort">${whipWord('upperShort')}</span>: ${whipRec}</span>`
            : '';
        const safeKey = escapeHtml(key);
        // Label is clickable if there's a bill to look up
        const labelEl = billId
            ? `<button class="vrec-row-label clickable" data-act="openBillModal" data-args="${escapeHtml(JSON.stringify([billId]))}">${escapeHtml(label)}</button>`
            : `<span class="vrec-row-label">${escapeHtml(label)}</span>`;
        // data-sel on the container drives the CSS highlight; no sel-* classes needed
        return `<div class="vrec-row" data-vrec-key="${safeKey}">
            <div class="vrec-row-top">
                <span class="vrec-row-num">${i + 1}.</span>
                ${labelEl}
                ${whipChip}
            </div>
            <div class="vrec-vote-btns" data-sel="${escapeHtml(entry.vote || '')}">
                <button class="vrec-vote-btn" data-vote="YES"     data-act="setVoteRec" data-args="${escapeHtml(JSON.stringify([key,"YES"]))}">YES</button>
                <button class="vrec-vote-btn" data-vote="NO"      data-act="setVoteRec" data-args="${escapeHtml(JSON.stringify([key,"NO"]))}">NO</button>
                <button class="vrec-vote-btn" data-vote="PRESENT" data-act="setVoteRec" data-args="${escapeHtml(JSON.stringify([key,"PRESENT"]))}">PRESENT</button>
                <button class="vrec-vote-btn" data-vote=""        data-act="setVoteRec" data-args="${escapeHtml(JSON.stringify([key,null]))}" aria-label="No recommendation" title="No recommendation">—</button>
            </div>
            <input class="vrec-note-input" type="text" placeholder="Note (optional)"
                value="${escapeHtml(entry.note || '')}"
                data-act-input="setVoteRecNote" data-args="${escapeHtml(JSON.stringify([key]))}">
        </div>`;
    }).join('');
    updateVrecCount();
}

// "3 of 7 decided" in the footer, and the line under the title
function updateVrecCount() {
    const n = currentVotesList.length;
    const done = currentVotesList.filter(({ billId, text, action }) => (voteRecsMap.get(voteRecKey(billId, action, text)) || {}).vote).length;
    const count = document.getElementById('vrec-count');
    if (count) count.textContent = n ? `${done} of ${n} decided` : '';
    const sub = document.getElementById('vrec-sub');
    if (sub) sub.textContent = n ? `${n} ${n === 1 ? 'vote' : 'votes'} in the current series` : '';
}

function setVoteRec(key, vote) {
    const entry = voteRecsMap.get(key) || { vote: null, note: '' };
    entry.vote = vote;
    voteRecsMap.set(key, entry);
    // Set data-sel on the button group container; CSS does the rest.
    // Using data attribute means no class list to accidentally clear.
    const row = document.querySelector(`.vrec-row[data-vrec-key="${CSS.escape(key)}"]`);
    if (row) {
        const btns = row.querySelector('.vrec-vote-btns');
        if (btns) btns.dataset.sel = vote || '';
    }
    updateVrecCount();
}

function setVoteRecNote(key, note) {
    const entry = voteRecsMap.get(key) || { vote: null, note: '' };
    entry.note = note;
    voteRecsMap.set(key, entry);
}

// ── Preset buttons (Nothing / D / R) ─────────────────────────────────────────

function setVoteRecsPreset(preset) {
    if (preset === 'custom') return; // auto-derived; clicking it is a no-op

    voteRecsPreset = preset;
    localStorage.setItem('voteRecsPreset', preset);

    if (preset === 'nothing') {
        // Clear all prefs and blank all votes (preserve notes)
        voteRecsPrefs = { followWhip: null, pq: null, rule: null, ruleMeasures: null, suspensions: null, mtr: null };
        for (const [, entry] of voteRecsMap) { entry.vote = null; }
    } else {
        voteRecsPrefs = getPartyPrefs(preset);
        applyVoteRecsAutoFill();
    }
    localStorage.setItem('voteRecsPrefs', JSON.stringify(voteRecsPrefs));

    syncPresetButtons();
    renderVoteRecsPrefs();
    updateAllRowButtons(); // surgical; keeps note fields intact
}

// ── Open / close ─────────────────────────────────────────────────────────────

let _vrecTrap = null;
function openVoteRecsModal() {
    const overlay = document.getElementById('vrec-overlay');
    if (!overlay) return;

    // Initialize entries for any new votes (preserve existing notes/votes)
    for (const { billId, text, action } of currentVotesList) {
        const key = voteRecKey(billId, action, text);
        if (!voteRecsMap.has(key)) {
            voteRecsMap.set(key, { vote: applyPrefsToVote(billId, action), note: '' });
        }
    }

    syncPresetButtons();
    renderVoteRecsPrefs();
    renderVoteRecsRows();
    overlay.removeAttribute('hidden');
    overlay.onclick = e => { if (e.target === overlay) closeVoteRecsModal(); };
    document.addEventListener('keydown', _vrecEscHandler);
    if (window.FocusTrap && !_vrecTrap) _vrecTrap = window.FocusTrap.activate(overlay.querySelector('.vrec-modal'), { initial: '.vrec-close-x' });   // Tab stays inside; closing hands focus back

    // Push hash so the modal survives reload and can be shared
    if (location.hash !== '#build-vote-recs') {
        history.pushState(null, '', '#build-vote-recs');
    }
}

function closeVoteRecsModal() {
    const overlay = document.getElementById('vrec-overlay');
    if (!overlay || overlay.hasAttribute('hidden') || overlay.classList.contains('is-closing')) return;
    hideAfterAnimation(overlay);
    document.removeEventListener('keydown', _vrecEscHandler);
    if (_vrecTrap) { _vrecTrap.release(); _vrecTrap = null; }
    // Remove hash when modal is closed
    if (location.hash === '#build-vote-recs') {
        history.pushState(null, '', location.pathname + location.search);
    }
}

function _vrecEscHandler(e) {
    if (e.key === 'Escape') closeVoteRecsModal();
}

function exportVoteRecs() {
    const lines = ['VOTE RECS', ''];
    currentVotesList.forEach(({ billId, text, action }, i) => {
        const key = voteRecKey(billId, action, text);
        const entry = voteRecsMap.get(key) || { vote: null, note: '' };
        const { label } = voteTlLabelAndDesc(billId, text, action);
        const voteStr = entry.vote || '—';
        const notePart = entry.note ? ` (note: ${entry.note})` : '';
        lines.push(`${i + 1}. ${label}: ${voteStr}${notePart}`);
    });
    const text = lines.join('\n');
    navigator.clipboard.writeText(text).then(() => {
        const btn = document.getElementById('vrec-export-btn');
        const label = btn && btn.querySelector('.bill-copy-text');
        if (!label) return;
        const orig = label.textContent;
        label.textContent = 'Copied';
        btn.classList.add('copied');
        setTimeout(() => { label.textContent = orig; btn.classList.remove('copied'); }, 1500);
    }).catch(() => {
        // Fallback: select text from a temporary textarea
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
    });
}

// ── Rice Index of Cohesion ──────────────────────────────────────────────────
// Parses the bill's latestAction/statusText for a vote score.
// Voice/unanimous → 1.0. Recorded vote "X-Y" → |X-Y|/(X+Y). No data → null.
function computeRiceIndex(bill) {
    // Use bill.committeeReport; the formatted committee-vote string the worker extracts
    // from Congress.gov action history. Possible values:
    //   "Reported by Committee (voice vote)"
    //   "Reported out of cmte by unanimous consent"
    //   "Reported by Committee 28 – 16"
    //   "Reported by Committee"  (no vote data → null)
    const text = (bill.committeeReport || '').trim();
    if (!text) return null;
    // A report by unanimous consent is not scored: no vote was counted (see isUnanimousConsentReport). A voice vote still reads as 1.0.
    if (isUnanimousConsentReport(bill)) return null;
    if (/voice vote/i.test(text)) return 1.0;
    // No colon needed; the formatted text is just "... X – Y"
    const m = text.match(/(\d+)\s*[-–‒]\s*(\d+)/);
    if (m) {
        const a = parseInt(m[1], 10);
        const b = parseInt(m[2], 10);
        if (a + b >= 5) return Math.abs(a - b) / (a + b);
    }
    return null;
}

// Reported out of committee by unanimous consent ("Reported out of cmte by unanimous consent"; "without objection" is the same thing). That is not the same as the committee voting unanimously: nobody
// was counted, so there is no cohesion to score, and the card says UC where it would show the Rice score (owner, 17 November 2026).
function isUnanimousConsentReport(bill) {
    return /unanimous consent|without objection/i.test(String((bill && bill.committeeReport) || ''));
}

// HSL color for a Rice value: 0 = red (hue 0°), 1 = green (hue 120°)
function riceIndexColor(rice) {
    const hue = Math.round(rice * 120);
    const lum = rice > 0.65 ? 44 : 55;
    return `hsl(${hue},60%,${lum}%)`;
}

// Sort mode: 'status' (default) | 'listed'
let billsSortMode = 'status';
// When true, the three bill lists show only bills in trackedBillIds
let billsTrackedFilterOn = false;
let billsCommitteeKey = null;      // the committee filter of Bills This Week: null = every bill, else a Committees.committeeKey (lib/committee-filter.js)
let billsCommitteeOpen = false;    // whether its drawer, under the sort row, is open

const BILL_STATUS_SORT_ORDER = { scheduled: 0, 'roll-call': 1, passed: 2, failed: 2, disposed: 2, postponed: 2 };

// Amendment sort mode: 'status' | 'listed'
let amendmentsSortMode = 'status';
// Made-in-order/adopted first (most actionable), pending middle, withdrawn/failed last
const AMENDMENT_STATUS_SORT_ORDER = { adopted: 0, submitted: 1, failed: 2 };
// Amendment party filter: 'all' | 'rep' | 'dem' | 'bipartisan'
let amendmentsPartyFilter = 'all';
// Amendment member filter: null = no filter, string = only amendments with this sponsor
let amendmentsMemberFilter = null;
// Amendment text search query
let amendmentsSearchQuery = '';
// What the amendments search box is for, and how its examples come out of the amendments it searches (renderAmendmentsTable): numbers, sponsors and words of the summaries
const AMDT_SEARCH = { fields: ['Number', 'Sponsor', 'Summary'] };
function amendmentExamples(amendments) {
    const words = [];
    for (const a of amendments) for (const w of String(a.summary || '').split(/[^A-Za-z]+/)) if (w.length >= 7 && !/^(provides|include|including|amendment|section|requires|prohibits|appropriations|provision)$/i.test(w)) words.push(w.toLowerCase());
    return [
        ...amendments.map(a => '#' + a.num),
        ...amendments.flatMap(a => (a._enrichedSponsors || []).map(s => s.name)),
        ...SearchField.sample(words, 12),
    ];
}
// Deep-link narrowing: number | number[] | null. Set when jumping to the Amendments
// panel from an amendment-vote indicator (bill card or Vote Series item) so the panel
// opens narrowed to that specific amendment (or en bloc group) instead of the full list.
// Cleared whenever the user types in the search box manually.
let amendmentsExactFilter = null;

function sortBillsForDisplay(bills) {
    const indexed = bills.map((b, i) => ({ ...b, _origIdx: b._origIdx ?? i }));
    if (billsSortMode === 'status') {
        return indexed.sort((a, b) => {
            const pa = BILL_STATUS_SORT_ORDER[a.queuedByRule ? 'roll-call' : a.status] ?? 0;
            const pb = BILL_STATUS_SORT_ORDER[b.queuedByRule ? 'roll-call' : b.status] ?? 0;
            if (pa !== pb) return pa - pb;
            return a._origIdx - b._origIdx;
        });
    }
    return indexed.sort((a, b) => a._origIdx - b._origIdx);
}

let billsData = {
    ruleBills: [],
    suspensionBills: [],
    mayBeConsideredBills: [],
    alsoOnFloorBills: [],
    rawHeaders: null,
    lastUpdated: null
};

// How many weeks old the schedule behind Bills This Week is (0: this week's; "Week of 16 Nov 2026" on the Monday of 23 Nov is 1). 0 when it cannot be told.
function billsWeekAge() {
    const m = /week of (.+)$/i.exec((billsData && billsData.weekDate) || ''); if (!m) return 0;
    const d = new Date(m[1] + ' 12:00'); if (isNaN(d)) return 0;
    const mon = (t) => { const x = new Date(t); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
    return Math.max(0, Math.round((mon(new Date()) - mon(d)) / 604800000));
}
// The Bills This Week panel's heading and its entries in the contents list (lib/toc.js), worded for the age of the schedule behind them.
function paintBillsWeekLabels() {
    const age = billsWeekAge();
    const panel = document.querySelector('#bills .panel-header .panel-label');
    if (panel) panel.textContent = age > 0 ? (age === 1 ? 'BILLS LAST WEEK' : 'BILLS FROM AN EARLIER WEEK') : 'BILLS THIS WEEK';
    const toc = age > 0 ? (age === 1 ? 'Bills last week' : 'Bills, earlier week') : 'Bills this week';
    document.querySelectorAll('.toc-list a[href="#bills"]').forEach((a) => { a.dataset.label = toc; if (a.firstChild) a.firstChild.textContent = toc; });
}
// Bills This Week Functions
// True after the first successful full fetch (with Congress.gov enrichment).
// Subsequent calls use ?quick=1 and preserve enrichment fields from the initial load.
let billsFullyEnriched = false;

// Merge incoming bill data with what we already have locally.
// Rules:
//  1. Never downgrade a higher-priority status (e.g. passed → scheduled).
//  2. When enrichment is partial (quick-mode server response), carry over
//     Congress.gov fields (summary, sponsor, committees) from the previous state.
const STATUS_PRIORITY = { passed: 4, failed: 4, disposed: 4, 'roll-call': 3, postponed: 2, scheduled: 1 };
function mergeBills(newArr, existingArr, isQuick = false) {
    const byId = Object.fromEntries((existingArr || []).map(b => [b.id, b]));
    return (newArr || []).map((bill, i) => {
        const prev = byId[bill.id];
        // Stamp committeeAction on first arrival so floor-vote rewrites to latestAction never clobber it
        if (!prev) return { ...bill, committeeAction: bill.latestAction || '', _origIdx: i };

        const keepOldStatus = (STATUS_PRIORITY[prev.status] || 0) > (STATUS_PRIORITY[bill.status] || 0);
        const statusFields = keepOldStatus
            ? { status: prev.status, latestAction: prev.latestAction, considered: prev.considered,
                actionSource: prev.actionSource, actionSourceUrl: prev.actionSourceUrl,
                latestActionDate: prev.latestActionDate }
            : {};

        const enrichment = isQuick ? {
            summary:             bill.summary             ?? prev.summary,
            sponsor:             bill.sponsor             ?? prev.sponsor,
            cosponsors:          bill.cosponsors          ?? prev.cosponsors,
            committees:          bill.committees          ?? prev.committees,
            committeeReport:     bill.committeeReport     ?? prev.committeeReport,
            committeeReportDate: bill.committeeReportDate ?? prev.committeeReportDate,
        } : {};

        // Always carry forward a stored MTR outcome; it won't come back from the API
        const mtrField = bill.mtr ?? prev.mtr ? { mtr: bill.mtr ?? prev.mtr } : {};

        return { ...bill, ...enrichment, ...statusFields, ...mtrField,
                 committeeAction: prev.committeeAction || bill.latestAction || '',
                 _origIdx: i };
    });
}

// The special rule that governs a bill, by its id as the schedule words it. A Senate amendment is listed as "Senate amendment to H.R. 2347", which normalizes to a key of its own and never matches the
// rule's "HR2347", so the bill number inside the text is the fallback.
function ruleForBill(billId) {
    return specialRulesMap.get(normalizeBillIdForRules(billId)) || specialRulesMap.get(extractBillNormFromText(billId)) || undefined;
}

// The special rules the Majority Leader's schedule lists under "May be considered" ("H. Res. 1679: Providing for consideration of the bill (H.R. 11142) ...; providing for consideration of the bill (H.R. 3495) ..."),
// in the shape /api/rules gives, for any rule Congress.gov does not have yet (`known`: the numbers it does). The bills are the ones the title names; the status is pending, which is what the schedule says.
function scheduledRules(mayBe, known) {
    const out = [];
    for (const b of mayBe || []) {
        const m = /^H\.\s?Res\.\s*(\d+)$/i.exec(String(b.id || '').trim());
        if (!m || known.has(m[1]) || !/providing for consideration/i.test(b.title || '')) continue;
        const bills = [];
        for (const t of String(b.title).matchAll(/\b(H\.R\.|S\.|H\.J\.Res\.|H\.Con\.Res\.|S\.Con\.Res\.|S\.J\.Res\.|S\.Res\.)\s*(\d+)/gi)) bills.push(normalizeBillIdForRules(`${t[1]} ${t[2]}`));
        if (!bills.length) continue;
        out.push({ hres: `H.Res. ${m[1]}`, hresNum: m[1], title: String(b.title).replace(/\s+/g, ' ').trim(), bills, ruleStatus: 'filed', passageVote: null, passageRoll: null, pdfUrl: b.textUrl || null, sponsor: null, fromSchedule: true });
    }
    return out;
}

// Apply a combined bills+rules+whip payload (from either an initial fetch or an
// SSE push from the DO). Handles all merge/override logic in one place.
function applyBillsData({ bills: data, rules: rulesData, whip: whipData }, isQuick = false) {
    if (!data) return;

    billsData = {
        ruleBills:            mergeBills(data.ruleBills,            billsData.ruleBills,            isQuick),
        suspensionBills:      mergeBills(data.suspensionBills,      billsData.suspensionBills,      isQuick),
        mayBeConsideredBills: mergeBills(data.mayBeConsideredBills, billsData.mayBeConsideredBills, isQuick),
        // an answer from before the group existed (a copy kept in the Worker's cache) says nothing about it, so what the page already has stays
        alsoOnFloorBills:     data.alsoOnFloorBills === undefined ? (billsData.alsoOnFloorBills || []) : mergeBills(data.alsoOnFloorBills, billsData.alsoOnFloorBills, isQuick),
        rawHeaders:  data.rawHeaders  || billsData.rawHeaders  || null,
        lastUpdated: data.lastUpdated || new Date(),
        weekDate:    data.weekDate    || billsData.weekDate    || 'No current week bills available'
    };

    if (!isQuick) billsFullyEnriched = true;

    // Apply rules; preserve any in-memory ruleStatus overrides set by reconcileVoteWithBills.
    // The rules are Congress.gov's, PLUS any rule the Majority Leader's schedule names that Congress.gov does not have yet (it can take a day or more): that one is built from the schedule's own title
    // (scheduledRules, below). Without it the Special Rule cards were LAST week's rule, still mapped to the bills it once covered, and this week's rules sat in May Be Considered as plain cards.
    {
        const ruleStatusOverrides = new Map();
        const prevRuleStatus = new Map(); // hresNum -> ruleStatus, for notification transitions below
        for (const entry of specialRulesMap.values()) {
            if ((entry.ruleStatus === 'passed' || entry.ruleStatus === 'failed') &&
                !ruleStatusOverrides.has(entry.hresNum)) {
                ruleStatusOverrides.set(entry.hresNum, { ruleStatus: entry.ruleStatus, passageVote: entry.passageVote, passageRoll: entry.passageRoll });
            }
            if (!prevRuleStatus.has(entry.hresNum)) prevRuleStatus.set(entry.hresNum, entry.ruleStatus);
        }
        const fromCongress = rulesData ? (rulesData.rules || []) : null;   // null: this payload carries no rules (a quick poll), so the map is kept as it is
        if (fromCongress) specialRulesMap.clear();
        const known = new Set(fromCongress ? fromCongress.map((r) => String(r.hresNum)) : [...specialRulesMap.values()].map((r) => String(r.hresNum)));
        const fromSchedule = scheduledRules(billsData.mayBeConsideredBills, known);
        // Sort ascending by H.Res. number so that when a bill has been re-attached to
        // successive rules across weeks, the newest rule always wins the .set() below;
        // Congress.gov's updateDate order is not reliable for this (a bill can appear in
        // several rules, and the map must resolve to whichever one currently governs it).
        // Only this week's rules attach to bills: a measure that is up again (S 4668) is not still under last week's rule, failed or adopted (BillId.rulesForWeek).
        const weekIds = (billsData.mayBeConsideredBills || []).map((b) => b.id);
        const sortedRules = BillId.rulesForWeek([...(fromCongress || []), ...fromSchedule], weekIds).sort((a, b) => Number(a.hresNum) - Number(b.hresNum));
        for (const rule of sortedRules) {
            const override = ruleStatusOverrides.get(rule.hresNum);
            const resolvedStatus = override?.ruleStatus ?? rule.ruleStatus;
            for (const billKey of rule.bills) {
                const existing = specialRulesMap.get(billKey);
                if (existing && Number(existing.hresNum) > Number(rule.hresNum)) continue;   // a newer rule already governs it
                specialRulesMap.set(billKey, {
                    hres: rule.hres, hresNum: rule.hresNum, title: rule.title || null,
                    passageVote: override?.passageVote ?? rule.passageVote ?? null,
                    passageRoll: override?.passageRoll ?? rule.passageRoll ?? null,
                    pdfUrl: rule.pdfUrl, ruleStatus: resolvedStatus,
                    bills: rule.bills, sponsor: rule.sponsor || null, fromSchedule: !!rule.fromSchedule,
                });
            }
            // Notify once per rule (not per bill) when it's reported or adopted, if any
            // tracked bill is covered; combines multiple tracked bills under one rule.
            const prev = prevRuleStatus.get(rule.hresNum);
            if (prev !== resolvedStatus && (resolvedStatus === 'reported' || resolvedStatus === 'passed')) {
                const anyTracked = rule.bills.some(b => [...trackedBillIds].some(id => normalizeBillIdForRules(id) === b));
                if (anyTracked) {
                    notifyOnce(`rule-${rule.hresNum}-${resolvedStatus}`,
                        resolvedStatus === 'passed' ? `${rule.hres} adopted` : `${rule.hres} reported`,
                        rule.title || '');
                }
            }
        }
    }

    // Apply whip recs
    if (whipData) {
        whipRecMap.clear();
        for (const [key, rec] of Object.entries(whipData.recs || {})) {
            whipRecMap.set(key, rec);
        }
    }

    // Apply any completed roll results from the roll log (catches missed transitions)
    const activeRoll = getActiveRollNumber();
    applyRollLogToBills(rollLog, activeRoll);

    // Restore MTR outcomes from localStorage (survives page reloads & daily proceedings rollover)
    loadMtrFromStorage();
    applyStoredMtrToBills();

    // Restore amendment vote outcomes from localStorage (same pattern as MTR)
    loadAmendmentVotesFromStorage();
    applyStoredAmendmentVotesToBills();

    applyHandBillOverrides();
    updateBillsDisplay();

    // Backfill motion to recommit and amendment vote outcomes from past proceedings (runs once
    // after the first bills load)
    if (!backfillFromProceedings._done) {
        backfillFromProceedings._done = true;
        backfillFromProceedings();
    }
    if (proceedingsData.length) updateDebateSection(proceedingsData);
}

// Bills the owner hides, or gives a status, on the admin page (/admin): { 'HR1234': { hidden: true } | { status: 'passed' } }. A hidden bill is left out of the weekly schedule; a status wins until the owner
// goes back to Auto; a title set by hand replaces the sources' (passed, failed, and postponed are final enough that the page's own vote reading does not change them: it skips a bill that is already passed or failed).
let handBillOverrides = {};
function applyHandBillOverrides() {
    const map = handBillOverrides;
    if (!map || !Object.keys(map).length) return;
    for (const key of BILL_GROUPS) {
        if (!Array.isArray(billsData[key])) continue;
        billsData[key] = billsData[key].filter((b) => !(map[BillId.normalizeBillId(b.id)] || {}).hidden);
        for (const b of billsData[key]) {
            const o = map[BillId.normalizeBillId(b.id)];
            if (o && o.status && b.status !== o.status) b.status = o.status;
            if (o && o.title && b.title !== o.title) b.title = o.title;
        }
    }
}
async function loadHandBillOverrides() {
    try {
        const r = await fetch('https://api.evanhollander.org/house-floor/api/bill-overrides', { cache: 'no-store' });
        const j = r.ok ? await r.json() : null;
        if (!j || typeof j.overrides !== 'object') return;
        if (JSON.stringify(j.overrides) === JSON.stringify(handBillOverrides)) return;
        handBillOverrides = j.overrides;
        if (typeof fetchBillsThisWeek === 'function') fetchBillsThisWeek();   // re-read the week so a bill set back to Auto returns, and a new one takes effect now
    } catch { /* the schedule as it is */ }
}
setInterval(loadHandBillOverrides, 120000);
setTimeout(loadHandBillOverrides, 2000);

async function fetchBillsThisWeek() {
    try {
        // Quick mode: skip Congress.gov enrichment on repeat fetches; DO SSE handles those.
        const isQuick = billsFullyEnriched;
        let billsUrl = proceedingsDateOverride
            ? `${BILLS_CONFIG.workerUrl}?date=${encodeURIComponent(proceedingsDateOverride)}`
            : BILLS_CONFIG.workerUrl;
        if (isQuick) billsUrl += (billsUrl.includes('?') ? '&' : '?') + 'quick=1';

        // rules + whip-notices delivered via SSE event: bills; fetch bills only here.
        // This path is only reached for date overrides (setDate/clearDate).
        const billsResp = await fetch(billsUrl);
        const data = billsResp.ok ? await billsResp.json() : null;

        if (!data || data.error) throw new Error(data?.error || `HTTP ${billsResp.status}`);

        applyBillsData({ bills: data, rules: null, whip: null }, isQuick);

    } catch (error) {
        console.error('Error fetching bills:', error);
        if (elements.ruleBillsList) {
            setIfChanged(elements.ruleBillsList, `${SourceError.panel('bills', 'docs', 'column')}`);
        }
        if (elements.suspensionBillsList) {
            setIfChanged(elements.suspensionBillsList, `${SourceError.panel('bills', 'docs', 'column')}`);
        }
    }
}

// Mark bills as passed when proceedings contain a voice vote passage.
// Roll call votes are handled via DomeWatch SSE. This covers voice votes, which
// emit two separate items: the outcome row ("On motion to suspend the rules…
// Agreed to by voice vote") contains no bill ID; the bill ID lives in a nearby
// item ("H.R. 1234 – Considered under suspension…"). Mirror the worker's
// ±3-row window to correlate the two.
function updateBillStatusFromProceedings(items) {
    if (!items || items.length === 0) return;

    const billIdPattern = /\b(H\.R\.|H\.Res\.|H\.J\.Res\.|H\.Con\.Res\.|S\.(?:Res\.|J\.Res\.|Con\.Res\.)?|S\.)\s*(\d+)/i;
    const allArrays = BILL_GROUPS;
    let changed = false;

    const extractBillId = desc => {
        const m = desc.match(billIdPattern);
        return m ? `${m[1].replace(/\s+/g, '')} ${m[2]}` : null;
    };

    const isOutcomeRow = desc =>
        /on motion to suspend the rules and (pass|agree)/i.test(desc) ||
        /\bon passage\b/i.test(desc) ||
        /on agreeing to the (resolution|amendment)\b/i.test(desc);

    const isPassed = desc =>
        /(agreed to|passed)\b/i.test(desc) &&
        !/not agreed to|failed/i.test(desc) &&
        /voice vote|without objection/i.test(desc);

    for (let i = 0; i < items.length; i++) {
        const desc = items[i].description || '';
        if (!isOutcomeRow(desc) || !isPassed(desc)) continue;

        // Outcome row rarely contains the bill ID itself; look at nearby items
        let billId = extractBillId(desc);
        for (let j = 1; j <= 3 && !billId; j++) {
            if (i + j < items.length) billId = extractBillId(items[i + j].description || '');
            if (!billId && i - j >= 0) billId = extractBillId(items[i - j].description || '');
        }
        if (!billId) continue;

        const normId = billId.replace(/\s+/g, '');
        for (const key of allArrays) {
            const bill = (billsData[key] || []).find(b => b.id.replace(/\s+/g, '') === normId);
            if (bill && !isFinalBillStatus(bill.status)) {
                bill.status = 'passed';
                bill.latestAction = 'Passed (voice vote)';
                bill.latestActionDate = items[i].pubDate || '';
                bill.actionSource = 'proceedings';
                bill.actionSourceUrl = items[i].link || '';
                changed = true;
            }
        }
    }

    if (changed) updateBillsDisplay();

    // Separately: scan for H.Res. rule outcomes from recorded votes and update specialRulesMap.
    // "On agreeing to the resolution Agreed to by recorded vote: 213 - 211 (Roll no. 211)."
    // isPassed() excludes these because they aren't voice votes, so handle them here.
    let ruleChanged = false;
    for (let i = 0; i < items.length; i++) {
        const desc = items[i].description || '';
        if (!/on agreeing to the resolution\b/i.test(desc)) continue;
        if (!/(agreed to|passed)\b/i.test(desc) || /not agreed to|failed/i.test(desc)) continue;
        // Look for H.Res. number in this item or nearby
        let hresId = null;
        const hresPattern = /H\.?\s*Res\.\s*(\d+)/i;
        for (let j = 0; j <= 3 && !hresId; j++) {
            if (i + j < items.length) { const m = (items[i + j].description || '').match(hresPattern); if (m) hresId = m[1]; }
            if (!hresId && i - j >= 0) { const m = (items[i - j].description || '').match(hresPattern); if (m) hresId = m[1]; }
        }
        if (!hresId) continue;
        // Extract vote counts if present: "recorded vote: 213 - 211"
        const votesMatch = desc.match(/recorded vote:\s*(\d+)\s*[-–‒]\s*(\d+)/i);
        const passageVote = votesMatch ? `${votesMatch[1]}‒${votesMatch[2]}` : null;
        for (const entry of specialRulesMap.values()) {
            if (String(entry.hresNum) === String(hresId) && entry.ruleStatus !== 'passed' && entry.ruleStatus !== 'failed') {
                entry.ruleStatus = 'passed';
                if (passageVote) entry.passageVote = passageVote;
                ruleChanged = true;
            }
        }
    }
    if (ruleChanged) updateBillsDisplay();
}

// ── Tracked bills ─────────────────────────────────────────────────────────
// Set of normalizedBillId the user has starred. Persists indefinitely (no TTL);
// unlike MTR/amendment outcomes, this is a deliberate user choice, not proceedings-derived.
const trackedBillIds = new Set();
const TRACKED_BILLS_STORAGE_KEY = 'tracked-bills';

function saveTrackedBillsToStorage() {
    try {
        localStorage.setItem(TRACKED_BILLS_STORAGE_KEY, JSON.stringify([...trackedBillIds]));
    } catch {}
}

function loadTrackedBillsFromStorage() {
    try {
        const raw = localStorage.getItem(TRACKED_BILLS_STORAGE_KEY);
        if (!raw) return;
        for (const id of JSON.parse(raw)) trackedBillIds.add(id);
    } catch {}
}

// Tracked ids live in localStorage as whatever spelling the schedule used when
// the star was clicked. The schedule is not consistent about spacing ("H.R. 9436"
// vs "H.R.1869"), and the worker now normalizes it, so a raw string compare would
// silently un-track a bill whose id spelling changed under the user. Compare
// normalized instead; "HR1869" either way.
function isBillTracked(billId) {
    if (trackedBillIds.has(billId)) return true;
    const n = normalizeBillIdForRules(billId);
    for (const id of trackedBillIds) if (normalizeBillIdForRules(id) === n) return true;
    return false;
}

function toggleBillTracked(billId) {
    if (isBillTracked(billId)) {
        const n = normalizeBillIdForRules(billId);
        for (const id of [...trackedBillIds]) {
            if (normalizeBillIdForRules(id) === n) trackedBillIds.delete(id);
        }
    } else {
        trackedBillIds.add(billId);
    }
    saveTrackedBillsToStorage();
    updateBillsDisplay();
}

// ── Tracked-bill notifications ───────────────────────────────────────────────
// Client-side only: fires while this tab is open (background/unfocused is fine),
// not true push; no backend, no service worker, nothing survives the tab closing.
let notificationsEnabled = localStorage.getItem('bills-alerts-on') === '1';
// De-dup guard for notifications, persisted across reloads.
//
// This was an in-memory Set, which started empty on every page load; so the
// first data poll after a reload re-announced every event that had ALREADY
// happened: each open vote, each debate under way, each resolved rule. Reloading
// the page produced a burst of notifications about nothing new.
//
// Keys are stamped and pruned after three days. That is long enough that a
// reload, or leaving the tab open overnight, never re-announces yesterday's
// votes, and short enough that the store cannot grow without bound. Storage is
// per-browser and may throw (private windows, blocked site data), so every access
// is guarded and the in-memory Set remains the source of truth for this session.
const NOTIFY_STORE_KEY = 'dw-notified-events';
const NOTIFY_KEY_TTL_MS = 3 * 24 * 60 * 60 * 1000;

function loadNotifiedKeys() {
    const now = Date.now();
    const fresh = new Map();
    try {
        const raw = localStorage.getItem(NOTIFY_STORE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            for (const [k, ts] of Object.entries(parsed || {})) {
                if (typeof ts === 'number' && now - ts < NOTIFY_KEY_TTL_MS) fresh.set(k, ts);
            }
        }
    } catch {}
    return fresh;
}

const _notifiedEventKeys = loadNotifiedKeys();

function rememberNotifiedKey(key) {
    _notifiedEventKeys.set(key, Date.now());
    try {
        localStorage.setItem(NOTIFY_STORE_KEY, JSON.stringify(Object.fromEntries(_notifiedEventKeys)));
    } catch {}
}

function canNotify() {
    return notificationsEnabled && typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

// eventKey is the de-dup unit; e.g. keying rule events by hresNum instead of by bill
// id is what naturally collapses multiple tracked bills under one rule into one alert.
function notifyOnce(eventKey, title, body, billId = null) {
    if (_notifiedEventKeys.has(eventKey)) return;
    rememberNotifiedKey(eventKey);
    if (!canNotify()) return;
    try {
        const n = new Notification(title, { body, tag: eventKey, icon: '/house-favicon.png' });
        n.onclick = () => {
            window.focus();
            if (billId) openBillModal(billId);
            n.close();
        };
    } catch {}
}

function toggleNotificationsEnabled() {
    if (Notification.permission === 'granted') {
        notificationsEnabled = !notificationsEnabled;
        localStorage.setItem('bills-alerts-on', notificationsEnabled ? '1' : '0');
        updateAlertsButtonUI();
        return;
    }
    if (Notification.permission === 'denied') {
        updateAlertsButtonUI();
        return;
    }
    Notification.requestPermission().then(perm => {
        notificationsEnabled = perm === 'granted';
        localStorage.setItem('bills-alerts-on', notificationsEnabled ? '1' : '0');
        updateAlertsButtonUI();
    });
}

function updateAlertsButtonUI() {
    const btn = document.getElementById('bills-alerts-btn');
    if (!btn) return;
    const denied = typeof Notification !== 'undefined' && Notification.permission === 'denied';
    const on = canNotify();
    btn.classList.toggle('active', on);
    btn.classList.toggle('denied', denied);
    btn.dataset.tooltip = denied
        ? 'Blocked by your browser: allow notifications in site settings to enable'
        : 'Notifies you while this tab stays open (background is fine); closing the tab or browser stops alerts';
}

// Per-tracked-bill status snapshot, diffed on every updateBillsDisplay() call to
// detect vote-open (→ roll-call) / vote-close (→ passed/failed) transitions, including
// the voice-vote case where a suspension bill resolves without ever hitting roll-call.
const _trackedStatusSnapshot = new Map();
function checkTrackedBillStatusTransitions() {
    for (const id of trackedBillIds) {
        const bill = billDataMap.get(id);
        if (!bill) continue;
        const prev = _trackedStatusSnapshot.get(id);
        _trackedStatusSnapshot.set(id, bill.status);
        if (prev === bill.status || prev === undefined) continue;
        if (bill.status === 'roll-call') {
            notifyOnce(`vote-open-${id}`, `Vote opened: ${id}`, bill.title || '', id);
        } else if (bill.status === 'passed' || bill.status === 'failed') {
            const viaVoiceVote = prev !== 'roll-call';
            notifyOnce(`vote-close-${id}`,
                `${id} ${bill.status}${viaVoiceVote ? ' (voice vote)' : ''}`,
                bill.statusText || bill.latestAction || '', id);
        }
    }
}

// ── Motion to Recommit / Commit ──────────────────────────────────────────────
// Map: normalizedBillId → { status: 'pending'|'failed'|'passed', voteText: string|null }
// Populated from proceedings items; shown as an indicator above the bill card.
const motionsToRecommit = new Map();

// Fetch the previous two days' proceedings once and backfill, from them, both the motion to
// recommit outcomes and the amendment vote outcomes. Called once after bills load, so bill
// objects exist to stamp. This was two functions, identical but for which updater they
// called, each fetching the same two days: four requests for what is two.
//
// Yesterday and the day before only: an MTR or an amendment vote on an older bill is no
// longer relevant to the board.
async function backfillFromProceedings() {
    const API = 'https://api.evanhollander.org/house-floor/api/proceedings';
    const nowET = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
    let changed = false;
    for (let d = 1; d <= 2; d++) {
        const dt = new Date(nowET);
        dt.setDate(dt.getDate() - d);
        const mm = String(dt.getMonth() + 1).padStart(2, '0');
        const dd = String(dt.getDate()).padStart(2, '0');
        const yyyy = dt.getFullYear();
        try {
            const resp = await fetch(`${API}?date=${mm}/${dd}/${yyyy}`, { signal: AbortSignal.timeout(8000) });
            if (!resp.ok) continue;
            const data = await resp.json();
            if (data?.items?.length) {
                // Each updater keeps its own map and says whether it changed anything.
                if (updateMotionsToRecommit(data.items)) changed = true;
                if (updateAmendmentVotes(data.items)) changed = true;
            }
        } catch { /* non-critical */ }
    }
    if (changed) updateBillsDisplay();
}

const MTR_STORAGE_KEY = 'mtr-outcomes';
const MTR_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function saveMtrToStorage() {
    try {
        const entries = [];
        for (const [id, data] of motionsToRecommit) {
            if (data.status === 'passed' || data.status === 'failed') {
                entries.push([id, { ...data, _saved: Date.now() }]);
            }
        }
        localStorage.setItem(MTR_STORAGE_KEY, JSON.stringify(entries));
    } catch {}
}

function loadMtrFromStorage() {
    try {
        const raw = localStorage.getItem(MTR_STORAGE_KEY);
        if (!raw) return;
        const now = Date.now();
        const entries = JSON.parse(raw);
        for (const [id, data] of entries) {
            if (now - (data._saved || 0) > MTR_TTL_MS) continue; // expired
            if (!motionsToRecommit.has(id)) {
                motionsToRecommit.set(id, { type: data.type || null, status: data.status, voteText: data.voteText || null });
            }
        }
    } catch {}
}

// Apply stored MTR outcomes onto bill objects in billsData (called after bills load)
function applyStoredMtrToBills() {
    for (const [billId, mtrData] of motionsToRecommit) {
        if (mtrData.status !== 'passed' && mtrData.status !== 'failed') continue;
        for (const key of BILL_GROUPS) {
            const bill = (billsData[key] || []).find(b => normalizeBillIdForRules(b.id) === billId);
            if (bill && !bill.mtr) { bill.mtr = mtrData; break; }
        }
    }
}

// Scan proceedings items for motion to commit/recommit events and update the map.
// Returns true if anything changed (caller should redraw bills if so).
function updateMotionsToRecommit(items) {
    if (!items?.length) return false;
    const billIdPat = /\b(H\.R\.|H\.Res\.|H\.J\.Res\.|H\.Con\.Res\.|S\.(?:Res\.|J\.Res\.|Con\.Res\.)?|S\.)\s*(\d+)/i;
    const extractNormId = text => {
        const m = text.match(billIdPat);
        return m ? normalizeBillIdForRules(`${m[1].trim()} ${m[2]}`) : null;
    };
    let changed = false;
    for (let i = 0; i < items.length; i++) {
        const desc = items[i].description || '';
        if (!/motion to (?:re)?commit/i.test(desc)) continue;

        let status, voteText;
        if (/^\s*on motion to (?:re)?commit/i.test(desc)) {
            // Outcome row; "On motion to commit: Failed by recorded vote: 20-16"
            const failed = /\b(failed|not agreed to)\b/i.test(desc);
            const passed = !failed && /(agreed to|passed)\b/i.test(desc);
            status = failed ? 'failed' : passed ? 'passed' : 'pending';
            const vm = desc.match(/(?:vote|nays):\s*(\d+)\s*[-–‒]\s*(\d+)/i);
            if (vm) voteText = `${vm[1]}‒${vm[2]}`;
        } else {
            // Motion offered but not yet voted on
            status = 'pending';
        }

        // Find the associated bill in nearby proceedings items (±5)
        let billId = extractNormId(desc);
        for (let j = 1; j <= 5 && !billId; j++) {
            if (i + j < items.length) billId = extractNormId(items[i + j].description || '');
            if (!billId && i - j >= 0) billId = extractNormId(items[i - j].description || '');
        }
        if (!billId) continue;

        const existing = motionsToRecommit.get(billId);
        // Never downgrade a definitive outcome back to pending
        if (existing?.status === 'failed' || existing?.status === 'passed') {
            if (status === 'pending') continue;
        }
        if (!existing || existing.status !== status || existing.voteText !== voteText || !existing.type) {
            const mtrType = /recommit/i.test(desc) ? 'recommit' : 'commit';
            const mtrData = { type: mtrType, status, voteText: voteText || null };
            motionsToRecommit.set(billId, mtrData);
            // Persist onto bill object so it survives proceedings rollover
            if (status === 'passed' || status === 'failed') {
                for (const key of BILL_GROUPS) {
                    const bill = (billsData[key] || []).find(b => normalizeBillIdForRules(b.id) === billId);
                    if (bill) { bill.mtr = mtrData; break; }
                }
                saveMtrToStorage();
            }
            const trackedRaw = [...trackedBillIds].find(id => normalizeBillIdForRules(id) === billId);
            if (trackedRaw) {
                const typeName = mtrType === 'commit' ? 'Motion to Commit' : 'Motion to Recommit';
                if (status === 'pending') notifyOnce(`mtr-${billId}-pending`, `${typeName} offered: ${trackedRaw}`, '', trackedRaw);
                else notifyOnce(`mtr-${billId}-${status}`, `${typeName} ${status}: ${trackedRaw}`, voteText || '', trackedRaw);
            }
            changed = true;
        }
    }
    return changed;
}

// ── Amendment votes ──────────────────────────────────────────────────────────
// Map: `${normalizedBillId}|${sponsorKey}|${enBlocNum ?? num ?? 'x'}` →
//   { billId, sponsorRaw, num, enBlocNum, enBlocNums, status: 'requested'|'passed'|'failed', voteText }
// Populated from proceedings items; shown as indicator(s) above the bill card.
// Only amendments where a recorded vote was requested/held get an entry; the vast
// majority that pass/fail by voice vote are intentionally never recorded here.
const amendmentVotes = new Map();

function getAmendmentVotesForBill(billId) {
    const norm = normalizeBillIdForRules(billId);
    return [...amendmentVotes.values()].filter(v => v.billId === norm);
}

// Resolve the amendment-vote entry for a sponsor key + amendment number (matches
// either an individual amendment or an en bloc grouping number). Used to give
// whip-notice vote-series items like "Boebert #1" a clickable, precisely-targeted
// link into the Amendments panel even though the notice text never mentions the
// underlying bill or which specific amendment(s) the number refers to.
function resolveAmendmentVoteEntry(sponsorKey, num) {
    for (const v of amendmentVotes.values()) {
        if (v.sponsorKey === sponsorKey && (v.num === num || v.enBlocNum === String(num))) return v;
    }
    return null;
}

// Match a resolved amendment vote to its rollLog entry (by sponsor name + amendment/en
// bloc number appearing in the roll's question text, e.g. "H R 8595 - Boebert of
// Colorado Part A Amendment No. 1 - On Agreeing to the Amendment", or "... Carter of
// Texas Amendment En Bloc No. 2") so the per-party not-voting breakdown can be shown
// alongside the amendment's pass/fail tally, same as regular bill votes get.
const AMDT_ROLLLOG_QUESTION_RE = /-\s*([A-Za-z][A-Za-z.\s'"()-]*?)\s+(?:of\s+[A-Za-z]+\s+)?(?:Part\s+[A-Z]\s+)?Amendment(?:\s+En\s+Bloc)?\s+No\.\s*(\d+)\b/i;
function findRollLogEntryForAmendment(sponsorKey, num, enBlocNum) {
    const target = enBlocNum != null ? Number(enBlocNum) : num;
    if (target == null) return null;
    for (const entry of rollLog) {
        const m = (entry.question || '').match(AMDT_ROLLLOG_QUESTION_RE);
        if (!m) continue;
        if (amendmentSponsorKey(m[1]) !== sponsorKey) continue;
        if (parseInt(m[2], 10) !== target) continue;
        return entry;
    }
    return null;
}
function amendmentAbsencesFromRollLog(sponsorKey, num, enBlocNum) {
    const entry = findRollLogEntryForAmendment(sponsorKey, num, enBlocNum);
    if (!entry) return null;
    return { d: entry.dem?.notVoting ?? 0, r: entry.rep?.notVoting ?? 0, i: entry.ind?.notVoting ?? 0 };
}

// "Mr. Carter (TX)" / "Ms. Wasserman Schultz (FL)" / "Carter of Texas" → "carter-tx" (or just "carter" if no state)
function amendmentSponsorKey(raw) {
    const cleaned = (raw || '').replace(/^(Mr\.|Ms\.|Mrs\.)\s+/i, '').trim();
    const parenMatch = cleaned.match(/^(.+?)\s*\(([A-Z]{2})\)$/);
    if (parenMatch) return `${parenMatch[1].trim().toLowerCase()}-${parenMatch[2].toLowerCase()}`;
    const ofMatch = cleaned.match(/^(.+?)\s+of\s+([A-Za-z]+)$/i);
    if (ofMatch) return ofMatch[1].trim().toLowerCase();
    return cleaned.toLowerCase();
}

const AMDT_STORAGE_KEY = 'amendment-vote-outcomes';
const AMDT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function saveAmendmentVotesToStorage() {
    try {
        const entries = [];
        for (const [key, data] of amendmentVotes) {
            if (data.status === 'passed' || data.status === 'failed') {
                entries.push([key, { ...data, _saved: Date.now() }]);
            }
        }
        localStorage.setItem(AMDT_STORAGE_KEY, JSON.stringify(entries));
    } catch {}
}

function loadAmendmentVotesFromStorage() {
    try {
        const raw = localStorage.getItem(AMDT_STORAGE_KEY);
        if (!raw) return;
        const now = Date.now();
        const entries = JSON.parse(raw);
        for (const [key, data] of entries) {
            if (now - (data._saved || 0) > AMDT_TTL_MS) continue; // expired
            if (!amendmentVotes.has(key)) {
                const { _saved, ...rest } = data;
                amendmentVotes.set(key, rest);
            }
        }
    } catch {}
}

// Apply stored amendment vote outcomes onto bill objects (called after bills load)
function applyStoredAmendmentVotesToBills() {
    for (const data of amendmentVotes.values()) {
        if (data.status !== 'passed' && data.status !== 'failed') continue;
        for (const key of BILL_GROUPS) {
            const bill = (billsData[key] || []).find(b => normalizeBillIdForRules(b.id) === data.billId);
            if (bill) {
                bill.amendmentVotes = bill.amendmentVotes || [];
                if (!bill.amendmentVotes.some(v => v.sponsorKey === data.sponsorKey && v.enBlocNum === data.enBlocNum && v.num === data.num)) {
                    bill.amendmentVotes.push(data);
                }
                break;
            }
        }
    }
}

// Scan proceedings items for amendment-vote lifecycle events (en bloc composition,
// recorded-vote requests, and resolved recorded-vote outcomes) and update the map.
// Returns true if anything changed (caller should redraw bills if so).
//
// Proceedings items arrive newest-first (reverse chronological; confirmed against
// /api/proceedings output). Postponed ("requested") amendment votes are typically
// taken up as a batch well after the original debate, and the resulting outcome row
// almost never repeats the en bloc/amendment number; so this function walks the
// array in true chronological order (oldest → newest, i.e. from the end of the array
// backwards) and matches each outcome to the OLDEST unresolved "requested" entry for
// that sponsor (FIFO), which mirrors how the House actually clears postponed votes.
function updateAmendmentVotes(items) {
    if (!items?.length) return false;
    const billIdPat = /\b(H\.R\.|H\.Res\.|H\.J\.Res\.|H\.Con\.Res\.|S\.(?:Res\.|J\.Res\.|Con\.Res\.)?|S\.)\s*(\d+)/i;
    const extractNormId = text => {
        const m = text.match(billIdPat);
        return m ? normalizeBillIdForRules(`${m[1].trim()} ${m[2]}`) : null;
    };
    const findBillId = i => {
        let billId = extractNormId(items[i].description || '');
        for (let j = 1; j <= 10 && !billId; j++) {
            if (i + j < items.length) billId = extractNormId(items[i + j].description || '');
            if (!billId && i - j >= 0) billId = extractNormId(items[i - j].description || '');
        }
        return billId;
    };
    // Fallback bill association: amendment-marathon proceedings are dominated by rows
    // about one bill, but the amendment-specific rows themselves rarely mention the
    // bill inline (see comment above on why proximity search can miss it entirely for
    // a delayed outcome row); so fall back to whichever bill is mentioned most often
    // in this batch.
    const billMentionCounts = new Map();
    for (const item of items) {
        const id = extractNormId(item.description || '');
        if (id) billMentionCounts.set(id, (billMentionCounts.get(id) || 0) + 1);
    }
    let dominantBillId = null, dominantCount = 0;
    for (const [id, count] of billMentionCounts) {
        if (count > dominantCount) { dominantBillId = id; dominantCount = count; }
    }

    // Pass 1 (chronological order): gather en bloc compositions ("...offered by Mr.
    // Carter (TX), comprised of the following amendments printed in ... as en bloc
    // No. 2: Nos. 1, 14, 15, 19, 25, 28, and 32.") keyed by sponsorKey|enBlocNum, plus
    // individual amendment numbers ("An amendment, offered by Mr. Joyce (OH), numbered
    // 21...") keyed by sponsorKey.
    const enBlocCompositions = new Map(); // "sponsorKey|N" → number[]
    const individualNums = new Map();     // sponsorKey → number (most recently offered)
    const enBlocRe = /Amendments?\s+en\s+bloc\s+offered\s+by\s+([^,]+),[\s\S]*?as\s+en\s+bloc\s+No\.\s*(\d+):\s*Nos?\.\s*((?:\d+,\s*)*(?:and\s+)?\d+)\./i;
    const individualRe = /An\s+amendment,\s*offered\s+by\s+([^,]+),\s*numbered\s+(\d+)/i;
    const debateRe = /debate\s+on\s+the\s+(.+?)\s+amendment\s+No\.\s*(\d+)\b/i;
    for (let i = items.length - 1; i >= 0; i--) {
        const desc = items[i].description || '';
        const enBlocM = desc.match(enBlocRe);
        if (enBlocM) {
            const sponsorKey = amendmentSponsorKey(enBlocM[1]);
            const nums = enBlocM[3].split(/,|\band\b/).map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
            enBlocCompositions.set(`${sponsorKey}|${enBlocM[2]}`, nums);
            continue;
        }
        const indM = desc.match(individualRe);
        if (indM) { individualNums.set(amendmentSponsorKey(indM[1]), parseInt(indM[2], 10)); continue; }
        const debM = desc.match(debateRe);
        if (debM) { individualNums.set(amendmentSponsorKey(debM[1]), parseInt(debM[2], 10)); }
    }

    let changed = false;
    const requestedRe = /at the conclusion of debate on the (.+?) amendment(?:\s+en\s+bloc\s+No\.\s*(\d+)|\s+No\.\s*(\d+))?,[\s\S]*?demanded a recorded vote/i;
    // recorded vote's tally can appear two ways: inline ("recorded vote: 219 - 206") or,
    // as the Clerk actually formats it in the current session, as just a roll reference
    // ("recorded vote: (Roll no. 273)") with no tally in the text at all; the real yeas/
    // nays then has to be looked up from rollLog by that roll number (see below).
    const outcomeRe = /On agreeing to the (.+?) amendments?(?:\s+en\s+bloc\s+No\.\s*(\d+))?;?\s*(?:as \w+\s+)?(Agreed to|Not agreed to|Failed)\s+by\s+(voice vote|recorded vote:\s*(?:(\d+)\s*[-–‒]\s*(\d+)|\(Roll no\.\s*(\d+)\)))/i;

    const applyEntry = (mapKey, entry) => {
        amendmentVotes.set(mapKey, entry);
        if (entry.status === 'passed' || entry.status === 'failed') {
            for (const key of BILL_GROUPS) {
                const bill = (billsData[key] || []).find(b => normalizeBillIdForRules(b.id) === entry.billId);
                if (bill) {
                    bill.amendmentVotes = bill.amendmentVotes || [];
                    const idx = bill.amendmentVotes.findIndex(v => v.sponsorKey === entry.sponsorKey && v.enBlocNum === entry.enBlocNum && v.num === entry.num);
                    if (idx >= 0) bill.amendmentVotes[idx] = entry; else bill.amendmentVotes.push(entry);
                    break;
                }
            }
            saveAmendmentVotesToStorage();
        }
        changed = true;
    };

    // Pass 2 (true chronological order; process requests before their later outcomes)
    const pendingBySpon = new Map(); // sponsorKey → [mapKey, ...] oldest-unresolved first
    for (let i = items.length - 1; i >= 0; i--) {
        const desc = items[i].description || '';
        const reqM = desc.match(requestedRe);
        const outM = !reqM ? desc.match(outcomeRe) : null;
        if (!reqM && !outM) continue;

        const sponsorRaw = (reqM ? reqM[1] : outM[1]).trim();
        const sponsorKey = amendmentSponsorKey(sponsorRaw);
        const billId = findBillId(i) || dominantBillId;
        if (!billId) continue;

        if (reqM) {
            const enBlocNum = reqM[2] || null;
            const num = enBlocNum ? null : (reqM[3] ? parseInt(reqM[3], 10) : (individualNums.get(sponsorKey) ?? null));
            const enBlocNums = enBlocNum ? (enBlocCompositions.get(`${sponsorKey}|${enBlocNum}`) || null) : null;
            const mapKey = `${billId}|${sponsorKey}|${enBlocNum ?? num ?? 'x'}`;
            const existing = amendmentVotes.get(mapKey);
            // Only a brand-new entry counts as a change; re-affirming an already
            // "requested" entry on every SSE tick shouldn't trigger a re-render, and an
            // already-resolved entry must never be downgraded back to requested.
            if (!existing) {
                applyEntry(mapKey, { billId, sponsorRaw, sponsorKey, num, enBlocNum, enBlocNums, status: 'requested', voteText: null });
            }
            if (!pendingBySpon.has(sponsorKey)) pendingBySpon.set(sponsorKey, []);
            pendingBySpon.get(sponsorKey).push(mapKey);
            continue;
        }

        // Outcome row
        const isVoice = /voice vote/i.test(outM[4]);
        if (isVoice) continue; // voice-vote-only outcome; never create a card

        const explicitEnBlocNum = outM[2] || null;
        let mapKey, base;
        if (explicitEnBlocNum) {
            mapKey = `${billId}|${sponsorKey}|${explicitEnBlocNum}`;
            base = amendmentVotes.get(mapKey) || {
                billId, sponsorRaw, sponsorKey, num: null, enBlocNum: explicitEnBlocNum,
                enBlocNums: enBlocCompositions.get(`${sponsorKey}|${explicitEnBlocNum}`) || null,
            };
        } else {
            const queue = pendingBySpon.get(sponsorKey);
            if (queue && queue.length) {
                mapKey = queue.shift(); // FIFO: postponed votes are cleared in the order demanded
                base = amendmentVotes.get(mapKey);
            } else {
                // No prior postponement seen (e.g. an immediate recorded vote); key by
                // the individual amendment number if we have one.
                const num = individualNums.get(sponsorKey) ?? null;
                mapKey = `${billId}|${sponsorKey}|${num ?? 'x'}`;
                base = amendmentVotes.get(mapKey) || { billId, sponsorRaw, sponsorKey, num, enBlocNum: null, enBlocNums: null };
            }
        }
        if (!base) continue;

        const failed = /Not agreed to|Failed/i.test(outM[3]);
        const status = failed ? 'failed' : 'passed';
        let voteText;
        if (outM[5] && outM[6]) {
            voteText = `${outM[5]}‒${outM[6]}`;
        } else if (outM[7]) {
            // Tally wasn't in the text; look it up from rollLog by roll number. If
            // rollLog hasn't caught up yet (it polls independently), skip for now and
            // pick this back up on the next proceedings update once it has.
            const rollEntry = rollLog.find(e => String(e.roll) === outM[7]);
            if (!rollEntry) continue;
            voteText = `${rollEntry.totals?.yeas ?? 0}‒${rollEntry.totals?.nays ?? 0}`;
        } else {
            continue;
        }
        if (base.status !== status || base.voteText !== voteText) {
            const absences = amendmentAbsencesFromRollLog(base.sponsorKey, base.num, base.enBlocNum);
            applyEntry(mapKey, { ...base, status, voteText, absences });
        }
    }
    return changed;
}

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

// ── Amendment rendering helpers (module-level so sort re-render can call them) ──

const _amendmentsDataCache = new Map(); // slug → { amendments, xmlDoc }

function amendmentStatusClass(s) {
    const l = (s || '').toLowerCase();
    if (l.includes('made in order') || l.includes('adopted')) return 'adopted';
    if (l.includes('not') || l.includes('failed') || l.includes('withdrawn')) return 'failed';
    return 'submitted';
}
const _amdtPartyClass = p => {
    const l = (p || '').toLowerCase();
    if (l === 'r' || l.startsWith('rep')) return 'rep';
    if (l === 'd' || l.startsWith('dem')) return 'dem';
    return 'ind';
};
const _amdtPartyLetter = p => _amdtPartyClass(p) === 'rep' ? 'R' : _amdtPartyClass(p) === 'dem' ? 'D' : 'I';
const _amdtParseSponsorTokens = str =>
    str.split(/,\s*(?=[A-Z])/).map(t => {
        const m = t.trim().match(/^(.+?)\s*\(([A-Z]{2})\)$/);
        return m ? { raw: t.trim(), lastName: m[1].trim(), state: m[2] } : { raw: t.trim(), lastName: null, state: null };
    }).filter(t => t.raw);
const _amdtCleanDistrict = d => {
    if (!d) return d;
    const stripped = d.replace(/\b(\d+)(?:st|nd|rd|th)\b/gi, '$1').trim();
    return /^\d+$/.test(stripped) ? stripped.padStart(2, '0') : stripped;
};

// Pre-compute enriched sponsors + bipartisan flag once after fetch,
// so renderAmendmentsTable never needs xmlDoc at render time.
function enrichAmendments(amendments, xmlDoc) {
    return amendments.map(a => {
        const tokens = _amdtParseSponsorTokens(a.sponsors || '');
        const enrichedSponsors = tokens.map(t => {
            const match = (xmlDoc && t.lastName && t.state)
                ? findBestMemberMatchByName(xmlDoc, t.lastName, t.state) : null;
            const party = match ? _amdtPartyClass(match.party) : _amdtPartyClass(a.party);
            const dist = match?.district && match.district !== '0' ? _amdtCleanDistrict(match.district) : '';
            return {
                name: match ? match.fullName : t.raw,
                party,
                letter: party === 'rep' ? 'R' : party === 'dem' ? 'D' : 'I',
                photoUrl: match ? buildBioguidePhotoUrl(match.bioguideId) : null,
                profileUrl: match ? buildCongressProfileUrl(match.bioguideId) : null,
                distLabel: match ? `${match.state}${dist ? '-' + dist : ''}` : (t.state || ''),
            };
        });
        const parties = new Set([...enrichedSponsors.map(s => s.party), _amdtPartyClass(a.party)]);
        const isBipartisan = parties.has('rep') && parties.has('dem');
        return {
            ...a,
            _enrichedSponsors: enrichedSponsors,
            _isBipartisan: isBipartisan,
            _dotParty: isBipartisan ? 'bipartisan' : _amdtPartyClass(a.party),
        };
    });
}

function sortAmendmentsForDisplay(amendments) {
    const indexed = amendments.map((a, i) => ({ ...a, _origIdx: i }));
    if (amendmentsSortMode === 'status') {
        return indexed.sort((a, b) => {
            const sa = AMENDMENT_STATUS_SORT_ORDER[amendmentStatusClass(a.status)] ?? 1;
            const sb = AMENDMENT_STATUS_SORT_ORDER[amendmentStatusClass(b.status)] ?? 1;
            if (sa !== sb) return sa - sb;
            return a._origIdx - b._origIdx;
        });
    }
    return indexed.sort((a, b) => a._origIdx - b._origIdx); // 'listed'
}

function renderAmendmentsTable({ amendments }, body) {
    // the search box above this table rotates through examples out of THESE amendments
    body.parentElement?.querySelectorAll('[data-amdt-search]').forEach(i => i._searchField?.setExamples(amendmentExamples(amendments)));
    let display = sortAmendmentsForDisplay(amendments);

    // Deep-link narrowing (from an amendment-vote indicator); exact match on
    // amendment number(s), takes priority over the other filters below.
    if (amendmentsExactFilter != null) {
        const targets = (Array.isArray(amendmentsExactFilter) ? amendmentsExactFilter : [amendmentsExactFilter]).map(Number);
        display = display.filter(a => targets.includes(Number(a.num)));
    }

    // Party filter
    if (amendmentsPartyFilter === 'bipartisan') {
        display = display.filter(a => a._isBipartisan);
    } else if (amendmentsPartyFilter !== 'all') {
        display = display.filter(a => a._dotParty === amendmentsPartyFilter);
    }

    // Member filter (show only amendments that include this sponsor)
    if (amendmentsMemberFilter) {
        display = display.filter(a =>
            a._enrichedSponsors?.some(s => s.name === amendmentsMemberFilter));
    }

    // Text search; matches amendment #, sponsor names, summary
    if (amendmentsSearchQuery) {
        const q = amendmentsSearchQuery.toLowerCase();
        display = display.filter(a =>
            String(a.num).includes(q) ||
            (a.summary || '').toLowerCase().includes(q) ||
            (a._enrichedSponsors || []).some(s => s.name.toLowerCase().includes(q)));
    }

    const renderSponsors = (a) => {
        const dotParty = a._dotParty || _amdtPartyClass(a.party);
        const chips = (a._enrichedSponsors || []).map(s => {
            const isActive = amendmentsMemberFilter === s.name;
            const safeAttr = s.name.replace(/"/g, '&quot;');
            const imgHtml = s.photoUrl ? `<img class="amdt-sponsor-photo" src="${s.photoUrl}" alt="" data-img="fade">` : '';
            const wrapHtml = `<div class="amdt-sponsor-photo-wrap"><div class="amdt-sponsor-photo-placeholder">${MEMBER_PHOTO_PLACEHOLDER}</div>${imgHtml}</div>`;
            const photoHtml = s.profileUrl
                ? `<a href="${escapeHtml(globalThis.BoardUtil.safeHref(s.profileUrl))}" target="_blank" rel="noopener" class="amdt-sponsor-photo-link">${wrapHtml}</a>`
                : wrapHtml;
            return `<div class="amdt-sponsor-chip">
                ${photoHtml}
                <span class="amdt-sponsor-name">
                    <button class="amdt-member-btn${isActive ? ' active' : ''}" type="button" data-member-name="${safeAttr}" title="Filter to ${s.name}'s amendments">${s.name}
</button>
                    <span class="amdt-sponsor-party-tag ${s.party}">${s.letter}</span>
                    ${s.distLabel ? `<span class="amdt-sponsor-dist"> ${s.distLabel}</span>` : ''}
                </span>
            </div>`;
        });
        // The dot leads the cell on purpose: it is the AMENDMENT's party (and the
        // row's filter), not the sponsor's. The letter badge inside each chip is
        // the member's. Two different facts, so the cell reads
        // dot > photo > name > party, and the chip itself still matches every
        // other member chip on the board.
        return `<button class="amdt-party ${dotParty}" type="button" data-filter-party="${dotParty}" title="Filter by party" aria-label="Filter by ${dotParty}"></button>
                <div class="amdt-sponsor-list">${chips.join('')}</div>`;
    };

    body.innerHTML = display.length ? `
        <table class="amendments-table">
            <thead><tr><th>#</th><th>Sponsor(s)</th><th>Summary</th><th>Status ${helpButtonHtml('amendment-status', 'About amendment statuses', 'is-quiet')}</th><th></th></tr></thead>
            <tbody>${display.map(a => `
                <tr>
                    <td class="amdt-num">${escapeHtml(String(a.num ?? ''))}</td>
                    <td class="amdt-sponsors">${renderSponsors(a)}</td>
                    <td class="amdt-summary">${escapeHtml(a.summary ?? '')}</td>
                    <td><span class="amdt-status-badge ${amendmentStatusClass(a.status)}">${escapeHtml(a.status ?? '')}</span></td>
                    <td class="amdt-pdf-cell">${a.pdfUrl ? `<a href="${escapeHtml(globalThis.BoardUtil.safeHref(a.pdfUrl))}" class="amdt-pdf-btn" target="_blank" rel="noopener" title="Open amendment PDF"><span class="gi gi-out" aria-hidden="true"></span></a>` : ''}</td>
                </tr>`).join('')}
            </tbody>
        </table>` : '<div class="bill-amendments-empty">No amendments match this filter.</div>';
}

async function loadAmendments(slug, bodyId = 'amendments-body', countId = 'amendments-count') {
    const body = document.getElementById(bodyId);
    const countEl = document.getElementById(countId);
    if (!body) return;
    try {
        let cached = _amendmentsDataCache.get(slug);
        if (!cached) {
            const congress = CURRENT_CONGRESS;
            const [resp, xmlText] = await Promise.all([
                fetch(`https://api.evanhollander.org/house-floor/api/amendments?bill=${encodeURIComponent(slug)}&congress=${congress}`),
                getMemberDataXml().catch(() => null)
            ]);
            const data = await resp.json();
            const xmlDoc = xmlText ? parseMemberDataXml(xmlText) : null;
            cached = { amendments: enrichAmendments(data.amendments || [], xmlDoc) };
            _amendmentsDataCache.set(slug, cached);
        }
        if (!cached.amendments.length) {
            body.innerHTML = '<div class="bill-amendments-empty">No amendments submitted.</div>';
            return;
        }
        if (countEl) countEl.textContent = `${cached.amendments.length} submitted`;
        body.dataset.amendmentsSlug = slug;
        renderAmendmentsTable(cached, body);
        // Sync sort + filter buttons to current mode
        document.querySelectorAll('.amdt-sort-btn').forEach(btn =>
            btn.classList.toggle('active', btn.dataset.sort === amendmentsSortMode));
        document.querySelectorAll('.amdt-filter-btn').forEach(btn =>
            btn.classList.toggle('active', btn.dataset.filter === amendmentsPartyFilter));
    } catch (e) {
        body.innerHTML = `<div class="bill-amendments-empty">${SourceError.text('amendments', 'congress')}</div>`;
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

// Info popup entries (the House's). See lib/info-popup.js.
const INFO_CONTENT = {
    'prayer': {
        title: 'Opening Prayer',
        tags: ['ELECTED SINCE 1789', 'TWO-YEAR TERM', 'GUEST CHAPLAINS WELCOME'],
        image: {
            url: 'https://images.collections.yale.edu/iiif/2/yuag:241bd49f-0b2b-40d4-82de-f4c9e0031a1c/full/!1200,1200/0/default.jpg',
            alt: 'The First Prayer in Congress, September 1774 in Carpenters Hall Philadelphia',
            caption: 'Harvey S. Sadd, <em>The First Prayer in Congress, September 1774</em>, ca. 1848. Steel engraving. <a href="https://artgallery.yale.edu/collections/objects/16816" target="_blank" rel="noopener">Yale University Art Gallery</a>.'
        },
        body: () => {
            const name = _lastChaplainName || `the ${CHAMBER.chaplainTitle}`;
            return `The House opens each day with a prayer, as House Rule II requires. The custom began in the Continental Congress, and the House has had an elected chaplain since 1789, except for a brief period in the 1850s. The House Chaplain is elected at the start of each Congress to a two-year term, and Members frequently invite guest chaplains from many faiths to deliver the prayer.\n\nThe Chaplain also serves as a spiritual counselor to Members, their families, and staff, and coordinates religious studies, discussion sessions and prayer meetings for Members and staff. The current Chaplain is ${name}.`;
        },
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/R/PDF/R41807/R41807.5.pdf" target="_blank" rel="noopener">CRS Report R41807</a> (2024)'
    },
    'moment-of-silence': {
        title: 'Moment of Silence',
        tags: [],
        body: `"The House has observed moments of silence as a way to honor notable individuals, fallen heroes and soldiers of wars, and victims of national tragedies. In one instance, the House stood in silent prayer in observance of the Nazi invasion of France."`,
        source: '<a href="https://www.govinfo.gov/content/pkg/GPO-HPREC-DESCHLERS-V17/pdf/GPO-HPREC-DESCHLERS-V17-4-14.pdf" target="_blank" rel="noopener">Deschler-Brown-Johnson Precedents, Ch. 36 § 13</a>'
    },
    'speaker-pro-tempore': {
        title: 'Speaker Pro Tempore',
        tags: ['MAX 3 LEGISLATIVE DAYS'],
        body: `Simple designation — without formal House approval — is permitted for up to three legislative days. The Speaker may designate a Member orally (in open House or off the record) or in writing when absent at the start of a session. The designation may also be withdrawn.

The designated Speaker pro tempore must ordinarily seek House consent before carrying out sensitive functions a Speaker would handle as a matter of course — such as administering the oath of office, appointing conferees, or referring Presidential messages to committees.`,
        source: '<a href="https://www.govinfo.gov/content/pkg/GPO-HPREC-DESCHLERS-V1/pdf/GPO-HPREC-DESCHLERS-V1-6-3-4.pdf" target="_blank" rel="noopener">Deschler\'s Precedents, Ch. 6 § 12</a>'
    },
    'journal': {
        title: "Approval of the Journal",
        tags: [],
        body: `The Constitution requires each chamber to keep a Journal. The House Journal is the official record of House proceedings: the bills introduced, the results of votes, presidential veto messages, and other official matters. It is not a transcript of debate. That is the Congressional Record. If the two disagree about what happened, the Journal is treated as the correct account.

At the start of each legislative day, the Speaker announces approval of the Journal. Approval is automatic unless a Member demands a vote, in which case the Speaker holds or postpones a voice or record vote. Members have used these votes to check that a quorum is present, delay proceedings, protest an action, or gather Members before a major vote or announcement.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/R/PDF/R45209/R45209.4.pdf" target="_blank" rel="noopener">CRS Report R45209</a> (2018)'
    },
    'under-rule': {
        title: 'Consideration Under a Rule',
        tags: ['RULES COMMITTEE', 'MAJORITY VOTE'],
        body: `Most major bills reach the floor under a special rule: a House resolution (H.Res.), reported by the Rules Committee, that sets the terms for debating the measures it names. The House must adopt the rule by majority vote before any of those measures can be taken up under it.

A rule usually fixes the length of general debate (often one hour) and says which amendments may be offered, if any. An <strong>open rule</strong> adds no limits on amendments beyond the standing rules, such as the requirement that they be germane; a <strong>closed rule</strong> permits none; a <strong>structured rule</strong> allows some and blocks others. Because the majority party leadership controls the Rules Committee and the votes to adopt its rules, this is also how it manages the floor agenda.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/R/PDF/R48308/R48308.2.pdf" target="_blank" rel="noopener">CRS Report R48308</a> (2024)'
    },
    'under-suspension': {
        title: 'Suspension of the Rules',
        tags: ['2/3 MAJORITY REQUIRED', '40 MIN DEBATE', 'NO FLOOR AMENDMENTS', 'MON, TUE & WED'],
        body: `Suspension is a way the House often acts quickly on legislation. It is governed mainly by clause 1 of House Rule XV. "Suspension" means setting aside the normal House rules to pass a measure with limited debate.

Passage requires a two-thirds vote of the Members present and voting. Debate is limited to 40 minutes in total, often divided between the committee's chair and ranking minority member. No floor amendments are in order, though the Member making the motion can include amendments in it. The Speaker controls the procedure, and no Member has a right to make a suspension motion. Motions are in order only on Mondays, Tuesdays, and Wednesdays unless the House agrees otherwise.

A bill that fails to get two-thirds can be considered again, for example under a rule from the Rules Committee, which needs only a simple majority.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/RS/PDF/98-314/98-314.16.pdf" target="_blank" rel="noopener">CRS Report 98-314</a> (2025)'
    },
    'discharge-petitions': {
        title: 'Discharge Petitions',
        tags: ['A MAJORITY OF THE HOUSE', '218 SIGNATURES', 'BYPASSES COMMITTEE'],
        body: `A discharge petition lets a majority of the House bring a measure to the floor when its committee has not reported it and the majority-party leadership has not scheduled it. Any Member can file one for a measure that has been in committee for at least 30 legislative days, and Members sign it at the rostrum.

Names can be added or removed until the petition has 218 signatures, a majority of the House's 435 Members. At 218 the list is frozen and the motion goes on the Calendar of Motions to Discharge Committees.

Seven legislative days later, a signer may give notice that they will offer the motion, and the Speaker must schedule it within two legislative days. It gets 20 minutes of debate. If adopted, the committee is discharged and any signer may move to consider the measure.

In recent Congresses, most petitions target a special rule (H.Res.) for a measure rather than the measure itself. Supporters write the rule, so they set the terms of debate and amendment.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/R/PDF/R45920/R45920.5.pdf" target="_blank" rel="noopener">CRS Report R45920</a> (2026)'
    },
    'committee-report': {
        title: 'Committee Report',
        tags: ['FILED WITH A REPORTED BILL', 'REQUIRED BY HOUSE RULES', 'RECORDS COMMITTEE VOTES'],
        body: `A committee report is the written report a House committee files with a bill when it sends the bill to the floor. It explains the measure and the committee's action on it.

Most reports explain the bill's purpose and the need for it, its cost, the committee's votes on amendments and on the measure itself, the position of the executive branch, and the specific changes the bill would make in existing law.

House rules and certain statutes set what a report must contain, mainly clause 3 of House Rule XIII, though not every requirement applies to every report. The required contents include the recorded votes, with the totals for and against and how each Member voted, and any minority, additional, or dissenting views that Members submit in time.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/R/PDF/R47039/R47039.2.pdf" target="_blank" rel="noopener">CRS Report R47039</a> (2022)'
    },
    'vacancies': {
        title: 'House Vacancies',
        tags: ['GOVERNOR ORDERS THE ELECTION', 'NO INTERIM APPOINTMENTS', 'TIMING SET BY STATE LAW'],
        body: `A vacancy opens when a Representative dies, resigns, or otherwise leaves office before the end of their term. The Constitution directs the state's executive authority, usually the governor, to issue a writ of election to fill it. Unlike the Senate, the Constitution has no provision for appointing an interim Representative.

Each state's law sets the date of its special election, so the timing varies. In the 118th Congress, 11 special elections were held, on average 120 days after the vacancy occurred, with a range of 67 to 195 days. Some states let a seat that opens within six months of the end of a Congress stay vacant for the rest of the term.

Until a successor is elected, the Clerk of the House supervises the staff and manages the office of a Member who has died, resigned, or been expelled.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/IF/PDF/IF11722/IF11722.4.pdf" target="_blank" rel="noopener">CRS Report IF11722</a> (2024)'
    },
    'committee-of-the-whole': {
        title: 'Committee of the Whole',
        tags: ['EVERY MEMBER SERVES', 'QUORUM OF 100', 'FIVE-MINUTE AMENDMENT DEBATE'],
        body: `The Committee of the Whole is a committee of the House made up of every Representative, meeting in the House chamber. It allows more Members to take part in debate and offer amendments than the House's own rules do. House rules require revenue, appropriations, and authorization measures to be considered there first, and the House uses it for most other major measures that are expected to be amended.

The practice goes back to the First Congress in 1789, and colonial legislatures and the Continental Congress used it before that. It comes from English parliamentary practice. A historian CRS cites traces it to the time of the Stuarts, when the House of Commons suspected that its Speaker was reporting to the King, and met in secret under a chairman it trusted instead.

The House usually resolves into it through a special rule from the Rules Committee, which authorizes the Speaker to declare the House resolved into the Committee for a particular measure. It can also do so by unanimous consent.

[[table]]

When the Committee finishes, it rises and reports its recommendation to the House, which then votes on the recommendation and on the measure itself.`,
        // The two columns are 98-143's own table (2014); the quorum cell's "presumed present" is RL32200's (2023).
        table: {
            columns: ['', 'The House', 'Committee of the Whole'],
            rows: [
                ['Presiding', 'The Speaker', 'A chair the Speaker appoints'],
                ['The mace', 'Raised', 'Lowered'],
                ['Quorum', '218 (with no vacancies)', '100, presumed present unless shown otherwise'],
                ['Debate on amendments', 'One-hour rule', 'Typically the five-minute rule: proponent and opponent get five minutes each'],
                ['Demanding a recorded vote', 'One-fifth of Members present (44 at a minimum quorum)', '25 Members'],
                ['Previous question', 'In order', 'Not in order (motions to limit or end debate are)'],
                ['Motion to recommit', 'In order', 'Not in order'],
                ['Motion to reconsider', 'In order', 'Not in order']
            ]
        },
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/RS/PDF/RS20147/RS20147.8.pdf" target="_blank" rel="noopener">CRS Report RS20147</a> (2013), <a href="https://www.congress.gov/crs_external_products/RL/PDF/RL32200/RL32200.7.pdf" target="_blank" rel="noopener">CRS Report RL32200</a> (2023) and <a href="https://www.congress.gov/crs_external_products/RS/PDF/98-143/98-143.10.pdf" target="_blank" rel="noopener">CRS Report 98-143</a> (2014)'
    },
    'motion-to-recommit': {
        title: 'Motion to Recommit',
        tags: ['OFFERED BY THE MINORITY', 'NO INSTRUCTIONS OR DEBATE', 'ALMOST ALWAYS FAILS'],
        body: `A motion to recommit proposes to send a bill back to committee. It comes before the final vote on passage, as a late-stage chance for opponents of the measure to force a vote. If the bill was never sent to a committee, it is called a motion to commit.

House rules protect the minority's ability to offer the motion. A special rule for a bill or joint resolution cannot prevent the minority leader or their designee from offering it, though the protection has exceptions: it does not cover simple or concurrent resolutions or Senate amendments. The Speaker gives priority in recognition to a Member opposed to the measure, starting with the minority leader or their designee, so in practice the minority party offers it.

Since the 117th Congress (2021–2022), the motion cannot include instructions to change the bill's text and is not debatable. Before that, it could carry an amendment and had 10 minutes of debate.

It is one of the most common roll call votes in the House, and it almost always fails, typically along party lines. Since the 117th Congress, only one has succeeded: on 01 May 2024, six Republicans joined 204 Democrats to approve a motion on HR 2925, 210‒204. The House passed the bill a week later, 216‒195. If one passes, the bill goes back to committee, which is not required to act on it again. That can effectively end the measure or prompt changes.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/R/PDF/R48566/R48566.3.pdf" target="_blank" rel="noopener">CRS Report R48566</a> (2026)'
    },
    'previous-question': {
        title: 'Previous Question',
        tags: ['ENDS DEBATE AND AMENDMENT', 'USUALLY ON A SPECIAL RULE', 'ROUTINELY ADOPTED'],
        body: `Ordering the previous question ends debate and amendment and brings the House to an immediate vote on the question before it. The motion asks, "Shall the main question be now put?" It is most often moved on a special rule, the resolution that sets the terms for debating a bill, at the end of the first hour of debate on the rule. If it is adopted, the House votes right away on adopting the rule.

The motion cannot be debated, laid on the table, or postponed, so the vote usually comes directly after it is made. It needs a simple majority and is usually decided along party lines. The previous question on a special rule has not been defeated since 1988.

The minority often urges a "no" vote and describes it as a vote on policy. If the previous question were defeated, the rule would stay open to debate and amendment. The minority floor manager would control the second hour of debate and could offer a germane amendment to the rule, for example one that permits an additional amendment to the bill.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/R/PDF/R48316/R48316.2.pdf" target="_blank" rel="noopener">CRS Report R48316</a> (2024)'
    },
    'quorum': {
        title: 'Quorum',
        tags: ['MAJORITY OF THE HOUSE', '218 WITH NO VACANCIES', 'PRESUMED PRESENT'],
        body: `The Constitution requires a quorum, a majority of the House (218 if there are no vacancies), to be present when the House does business. In practice few Members are on the floor during debate, because the House always presumes a quorum is present unless a Member shows otherwise. Neither the Speaker nor the chair may stop to count on their own. Members almost always raise it only when a vote is under way, and a majority is rarely on the floor except during an electronic vote or quorum call.

A Member can object to a voice or division vote on the ground that a quorum is not present. If the Speaker finds none, an electronic vote is ordered on the pending question. It decides the question and shows whether a quorum is present at the same time. If enough Members vote or are present to make a majority, the House continues.

A "call of the House" is, in effect, a quorum call. The Speaker may recognize a Member to move one at any time, and once a quorum responds, further efforts to bring in absent Members are dropped. If a majority fails to respond, the House can only adjourn or compel absent Members to attend.

In the Committee of the Whole, a quorum is 100 Members.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/RL/PDF/98-988/98-988.5.pdf" target="_blank" rel="noopener">CRS Report 98-988</a> (2023)'
    },
    'forms-of-vote': {
        title: 'House Voting Procedures',
        tags: ['VOICE', 'DIVISION', 'ROLL CALL'],
        body: `Most questions are first put to a voice vote: Members call out "aye" or "no," and the chair says which side appears to have won. After that, any Member can ask for a closer count: a division, where Members stand to be counted, or an electronic roll call, where each Member's vote is recorded. If no one asks, the chair's announcement is final. The ROLL CALL tag marks a roll call.

[[table]]

An electronic vote stays open for at least 15 minutes, and the Speaker can keep it open longer. The Speaker can shorten a vote that follows another one to as little as two minutes. For certain questions, including passing a bill or adopting a resolution, the Speaker can also postpone the vote for up to two legislative days, so that several votes happen back to back.`,
        table: {
            columns: ['', 'How it works', 'How it is ordered'],
            rows: [
                ['Voice vote', 'Members call out "aye", then "no", and the chair announces which side prevails. No record of how any Member voted.', 'How most questions are first put'],
                ['Division vote', 'Those in favor stand to be counted, then those opposed. Only the totals are announced.', 'Any Member can demand one after a voice vote, or the chair may call one if in doubt. Rarely used'],
                ['Roll call', 'Taken by electronic device. Each Member\u2019s vote is recorded.', 'One-fifth of those present, or 44 Members. Also forced by a no-quorum objection. Required for veto overrides']
            ]
        },
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/RL/PDF/98-988/98-988.5.pdf" target="_blank" rel="noopener">CRS Report 98-988</a> (2023)'
    },
    'privileges-of-the-house': {
        title: 'Question of the Privileges of the House',
        tags: ['THE HOUSE\u2019S COLLECTIVE RIGHTS', 'OFFERED AS A RESOLUTION', 'SPEAKER RULES ON VALIDITY'],
        body: `A question of the privileges of the House is a Member's claim that something affects "the rights of the House collectively, its safety, dignity, and the integrity of its proceedings." Examples include the seating of Members, the health and safety of Members and staff, the integrity of the Journal or of an electronic vote, and attempted bribery or corruption of Members. It is privileged business, so it can interrupt other business.

The Member raises it by offering a resolution. If the majority leader or minority leader offers it, the Speaker rules at once on whether it is a valid question. If any other Member does, consideration may be put off to a time within the next two legislative days. The Speaker decides whether it qualifies. It cannot be used to change the House's rules or to make something privileged that would not otherwise be.

If it is valid, the House considers the resolution under the one-hour rule, with debate time divided between the Member who offered it and the majority or minority leader. The House can order the previous question and vote on it, or it can table or refer the resolution, or postpone its consideration.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/RS/PDF/98-411/98-411.12.pdf" target="_blank" rel="noopener">CRS Report 98-411</a> (2023)'
    },
    'privilege-notice': {
        title: 'Notice of a Privileged Resolution',
        tags: ['NOTICE COMES FIRST', 'OFFERED WITHIN TWO LEGISLATIVE DAYS', 'SPEAKER SCHEDULES IT'],
        body: `A resolution raising a question of the privileges of the House is about "the rights of the House collectively, its safety, dignity, and the integrity of its proceedings." If a committee reports it, or the majority leader or minority leader offers it from the floor, it is considered immediately.

Any other Member who wants to offer one first announces to the House an intention to offer the resolution. The Clerk records that announcement as a notification of intent to offer a resolution. The resolution then has the same privilege, but only at a time the Speaker schedules within two legislative days after the announcement.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs-product/R48449" target="_blank" rel="noopener">CRS Report R48449</a> (2025)'
    },
    'personal-privilege': {
        title: 'Question of Personal Privilege',
        tags: ['RESPONDS TO AN ALLEGATION', 'ONE HOUR TO SPEAK', 'NO VOTE'],
        body: `A question of personal privilege, which the Clerk records as a point of personal privilege, lets a Member respond to an allegation that affects their own rights, reputation, or conduct in their representative capacity. It must refer to an individual Member and reflect directly on their integrity or reputation. General criticism of their votes or views does not qualify. Neither does language spoken in debate on the floor, where the remedy is a demand that the words be taken down.

A Member raises it by stating on the floor that they are rising to a question of personal privilege. The Speaker asks the Member to explain the grounds and decides whether it is valid. If it is, the Member is recognized immediately to speak for one hour. After that the House takes no further action on the matter, and there is no vote, because there is no question for the House to decide.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/RS/PDF/98-411/98-411.12.pdf" target="_blank" rel="noopener">CRS Report 98-411</a> (2023)'
    },
    'joint-sessions': {
        title: 'Joint Session vs. Joint Meeting',
        tags: ['HOUSE AND SENATE TOGETHER'],
        body: `The House and Senate usually work separately, but sometimes they gather as one body, most often in the House chamber. There are two forms.

[[table]]

At the President's address, the Speaker presides. At the electoral count, the Vice President presides as President of the Senate, or the President pro tempore if the Vice President does not.`,
        table: {
            columns: ['', 'Joint meeting', 'Joint session'],
            rows: [
                ['How it is arranged', 'By invitation. The House and Senate agree on whom to invite and when', 'A concurrent resolution agreed to by both chambers sets the date and time. The electoral count\u2019s date is also set by law'],
                ['Usually held to', 'Hear a prominent person, often a foreign leader', 'Hear the President (the State of the Union), or count the presidential electoral votes']
            ]
        },
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/IF/PDF/IF10211/IF10211.20.pdf" target="_blank" rel="noopener">CRS Report IF10211</a> (2026), <a href="https://www.congress.gov/crs_external_products/R/PDF/R44770/R44770.28.pdf" target="_blank" rel="noopener">CRS Report R44770</a> (2026), and <a href="https://www.congress.gov/crs_external_products/R/PDF/R48309/R48309.2.pdf" target="_blank" rel="noopener">CRS Report R48309</a> (2024)'
    },
    'pledge': {
        title: 'The Pledge of Allegiance',
        tags: ['PRACTICE SINCE 1988', 'REQUIRED BY HOUSE RULES', 'THIRD ITEM OF THE DAY'],
        body: `The House recites the Pledge of Allegiance as part of its daily order of business. House Rule XIV sets that order: unless the House orders otherwise, the day begins with the Chaplain's opening prayer, followed by approval of the Journal, and then the Pledge.

The House had recited the pledge as a practice since 1988. The rules adopted for the 104th Congress (H.Res. 6) wrote it into the daily order of business, after approval of the Journal, making the practice part of the rules.

On days with morning-hour debate, the prayer, the Journal, and the Pledge are put off until the House resumes after the debate.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/RL/PDF/RL33610/RL33610.8.pdf" target="_blank" rel="noopener">CRS Report RL33610</a> (2012) and <a href="https://www.congress.gov/crs_external_products/R/PDF/R46626/R46626.4.pdf" target="_blank" rel="noopener">CRS Report R46626</a> (2025)'
    },
    'message-received': {
        title: 'Messages to the House',
        tags: ['IN WRITING', 'FROM THE SENATE OR THE PRESIDENT'],
        body: `The House and Senate communicate with each other by written message, and the President communicates formally with Congress the same way. A message received on the floor is one of these.

In the House, messages from the President and from the Senate are referred to the appropriate committees, except those about Senate action on certain bills. If the Senate has passed a bill that the House's rules do not allow it to consider in the Committee of the Whole, the House may act immediately on the message about that bill.

A presidential message is printed in full in the Journal and the Congressional Record. A veto message is not referred to a committee if the House votes immediately on overriding it.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/IF/PDF/IF12854/IF12854.1.pdf" target="_blank" rel="noopener">CRS Report IF12854</a> (2024)'
    },
    'oath': {
        title: 'The Oath of Office',
        tags: ['REQUIRED BY THE CONSTITUTION', 'TEXT SET BY STATUTE'],
        body: `Members of the House take an oath of office. Article VI of the Constitution requires it, and 5 USC 3331 sets its text.

On the first day of a new Congress, the Speaker is sworn in by the dean of the House, the longest-serving Member, then administers the oath to all Members-elect together, including the nonvoting Delegates and the Resident Commissioner. Members who were not present may take it later that day.

Sometimes a Member-elect's swearing-in is delayed by illness or other circumstances. The House then adopts a resolution, and the Member is sworn in later by someone the Speaker designates, either another Member or a judge, in the chamber or elsewhere. If a swearing-in is challenged, the Member-elect remains seated while the others are sworn in, and the House decides the challenge.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/RL/PDF/RL30725/RL30725.37.pdf" target="_blank" rel="noopener">CRS Report RL30725</a> (2026)'
    },
    'tellers-speaker': {
        title: 'Tellers in the Speaker Election',
        tags: ['MEMBERS-ELECT', 'VOTE COUNTERS'],
        body: `Tellers count the votes cast in the election of the Speaker.

On the first day of a new Congress, the Clerk appoints Members-elect as majority and minority tellers, usually two from each party. As the roll is called, each Member-elect states aloud the surname of the candidate they choose, and the tellers tally the vote.

The Speaker is elected by a majority of the votes cast, not a plurality.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/RL/PDF/RL30725/RL30725.37.pdf" target="_blank" rel="noopener">CRS Report RL30725</a> (2026) and <a href="https://www.congress.gov/crs_external_products/R/PDF/R44243/R44243.22.pdf" target="_blank" rel="noopener">CRS Report R44243</a> (2026)'
    },
    'tellers-electoral': {
        title: 'Tellers in the Electoral Count',
        tags: ['HOUSE AND SENATE', 'VOTE COUNTERS'],
        body: `Tellers count the presidential electoral votes in the joint session of Congress.

Federal law has the presiding officer of each chamber appoint two Members as tellers, so there are four. They are usually the chair and ranking member of the House Administration Committee and of the Senate Rules and Administration Committee.

In the joint session, the tellers verify that each state's certificates are authentic, as federal law requires, and read out the results. They then prepare a tabulation, and the President of the Senate announces who is elected.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/R/PDF/R48309/R48309.2.pdf" target="_blank" rel="noopener">CRS Report R48309</a> (2024)'
    },
    'certificates-of-election': {
        title: 'Certificates of Election',
        tags: ['OPENING DAY', 'ISSUED BY THE STATE'],
        body: `A certificate of election is issued by the authorized state official, and a Member-elect presents it to the House as their credentials. It is evidence of the regularity and results of the election.

On the first day of a new Congress, the Clerk reports that the certificates have been received. The Members-elect whose credentials the Clerk holds then record their presence by electronic device, which establishes that a quorum is present.

The House generally accepts the certificate. A Member-elect who presents credentials is generally sworn in at the start of the Congress, even if the election has been challenged, and the House decides any challenge afterward.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/RL/PDF/RL30725/RL30725.37.pdf" target="_blank" rel="noopener">CRS Report RL30725</a> (2026) and <a href="https://www.congress.gov/crs_external_products/RL/PDF/RL33780/RL33780.12.pdf" target="_blank" rel="noopener">CRS Report RL33780</a> (2016)'
    },
    'electoral-count': {
        title: 'Counting the Electoral Votes',
        tags: ['CERTIFIED BY THE STATES', 'NORMALLY 270 TO WIN'],
        body: `The joint session is often called "certifying" the presidential election. More precisely, it is where the electoral votes from each state are verified and counted. Certification of the electors' votes happens at the state level, as the Twelfth Amendment requires.

The tellers count only the votes of electors appointed under a certificate of ascertainment issued as federal law requires. They read each state's results and tabulate them, and the President of the Senate announces who is elected. The results are recorded in the House and Senate Journals.

A candidate needs a majority of the whole number of electors appointed, normally 270 of 538.

A written objection signed by one-fifth of the House and one-fifth of the Senate sends the chambers to debate and vote separately. A state's votes are left out only if a majority of both chambers agree.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/R/PDF/R48309/R48309.2.pdf" target="_blank" rel="noopener">CRS Report R48309</a> (2024)'
    },
    'new-session': {
        title: 'A New Session of Congress',
        tags: ['JANUARY 3', 'NOON', 'ONCE PER YEAR'],
        body: `The Constitution has Congress meet at least once a year, and the meeting begins at noon on January 3 unless a law sets a different day. That meeting is an annual session, and it begins when the chamber convenes.

Each Congress is elected for a two-year term, so it has two regular annual sessions, numbered in order.

In the first session, the House is normally convened by the Clerk of the previous House. It swears in its newly elected Members, establishes a quorum, adopts its rules, and elects its officers. Those actions are valid for the whole Congress, so in the second session the House is convened by its existing presiding officers and can go straight to business.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/R/PDF/R42977/R42977.13.pdf" target="_blank" rel="noopener">CRS Report R42977</a> (2016)'
    },
    'sine-die': {
        title: 'Adjournment Sine Die',
        tags: ['ENDS THE SESSION', '"WITHOUT DAY"'],
        body: `Sine die means "without day" in Latin. An adjournment sine die ends an annual session of the House, which adjourns without setting a day to meet again, and it does not meet again until the next session begins.

Neither chamber may adjourn for more than three days without the other's consent, so the House and Senate normally adopt an adjournment resolution, a concurrent resolution that lets each adjourn sine die. When a chamber stays in session until the moment the next session is to convene, the chair most often simply declares the adjournment.

Legislation keeps its status through a sine die adjournment that ends a first session, and is lost only when the last session of a Congress adjourns sine die.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/R/PDF/R42977/R42977.13.pdf" target="_blank" rel="noopener">CRS Report R42977</a> (2016)'
    },
    'legislative-day': {
        title: 'Legislative Day',
        tags: ['BEGINS WHEN THE HOUSE CONVENES', 'ENDS AT ADJOURNMENT'],
        body: `A legislative day begins when the House convenes and continues until it adjourns. It does not follow the calendar.

A session that runs past midnight is still one legislative day. If the House adjourns and reconvenes later on the same calendar day, that day holds two legislative days. A recess does not end a legislative day, even an overnight one: when the House reconvenes, the same legislative day continues.

When the House reconvenes after an adjournment, its daily order of business begins anew, and legislation that was pending at the adjournment becomes unfinished business.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/R/PDF/R42977/R42977.13.pdf" target="_blank" rel="noopener">CRS Report R42977</a> (2016)'
    },
    'committee-chair': {
        title: 'Chair of the Committee of the Whole',
        tags: ['APPOINTED BY THE SPEAKER', 'PRESIDES IN THE COMMITTEE'],
        body: `When the House resolves into the Committee of the Whole, the Speaker leaves the podium and designates a majority party colleague to preside as its chair.

The chair recognizes Members, maintains order and rules on points of order. Members address the chair as "Mr. Chairman" or "Madam Chairman" instead of "Mr. Speaker." A Member may appeal a ruling, and a majority vote in the Committee sustains it.`,
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/RS/PDF/RS20147/RS20147.8.pdf" target="_blank" rel="noopener">CRS Report RS20147</a> (2013), <a href="https://www.congress.gov/crs_external_products/RL/PDF/RL32200/RL32200.7.pdf" target="_blank" rel="noopener">CRS Report RL32200</a> (2023) and <a href="https://www.congress.gov/crs_external_products/RS/PDF/98-143/98-143.10.pdf" target="_blank" rel="noopener">CRS Report 98-143</a> (2014)'
    },
    'amendment-status': {
        title: 'Amendment Statuses',
        tags: ['RULES COMMITTEE', 'STRUCTURED RULES'],
        body: `Under a structured rule, an amendment can be offered on the House floor only if the special rule makes it in order. Members therefore submit their amendments to the Rules Committee, which decides which ones the rule will allow.

[[table]]`,
        table: {
            columns: ['Status', 'What it means'],
            rows: [
                ['Submitted', 'A Member has filed the amendment with the Rules Committee through its online form, by the deadline in the committee\'s announcement. A late filing is labeled as such on the committee\'s website.'],
                ['Made in Order', 'The special rule allows the amendment to be offered on the floor. The Rules Committee\'s report lists these amendments and the order they will be considered in.'],
                ['Withdrawn', 'The Member no longer wants the committee to consider the amendment. Only the person who filed it can withdraw it through the form.']
            ]
        },
        source: 'Summary generated by AI from <a href="https://www.congress.gov/crs_external_products/R/PDF/R47314/R47314.6.pdf" target="_blank" rel="noopener">CRS Report R47314</a> (2026)'
    },
    'dem-whip-notices': {
        // read each time the popup opens, so the name (lib/whip-label.js) is the one showing on the page
        get title() { return `${typeof whipWord === 'function' ? whipWord('name') : 'Dem Whip'} Notices`; },
        get tags() { return [globalThis.WhipLabel && globalThis.WhipLabel.current() === 'majority' ? 'DEMOCRATIC MAJORITY' : 'DEMOCRATIC MINORITY']; },
        get body() {
            const name = typeof whipWord === 'function' ? whipWord('name') : 'Democratic Whip';   // (the glossary builder reads this outside the page)
            return `This section republishes notices from the House ${name}'s office via DomeWatch for informational purposes only.

The Republican Whip's notices are not publicly available in a machine-readable format and are therefore not included.

Notice types:
<strong>FLOOR</strong>: real-time updates published during an active floor session, typically announcing upcoming votes, vote counts, or procedural moves.
<strong>DAILY</strong>: published each morning with the day's expected schedule and vote positions.
<strong>NIGHTLY</strong>: published in the evening with next-day guidance.
<strong>WEEKLY</strong>: the week-ahead schedule distributed to Democratic Members.`;
        },
        source: 'Source: <a href="https://domewatch.us" target="_blank" rel="noopener">DomeWatch</a>'
    }
};

// The popup engine is lib/info-popup.js, shared with the Senate board; this board's own entries are
// INFO_CONTENT above, and what is true of both chambers is lib/info-content.js.
InfoPopup.register(SharedInfoContent);
InfoPopup.register(INFO_CONTENT);
InfoPopup.reveal();
InfoPopup.fillInline();
wireCalendarCards();
setBillsManifest();
// The other sources each panel draws on besides the one its Source line names: "+ N" after the link, the list in its popover (SourcePop.also). Each says what it supplies.
if (globalThis.SourcePop) {
    const CG = 'https://www.congress.gov/', GI = 'https://www.govinfo.gov';
    SourcePop.also(document.getElementById('bills'), [
        { name: 'Clerk floor log', href: 'https://clerk.house.gov/FloorSummary', supplies: 'each bill\'s status line, and every bill under Also on the floor' },
        { name: 'Congress.gov', href: CG, supplies: 'sponsor, summary, committees, and text' },
        { name: 'DomeWatch', href: 'https://domewatch.us', get supplies() { return `the ${whipWord('name')} tag`; } },
        { name: 'White House OMB', href: 'https://www.whitehouse.gov/omb/statements-of-administration-policy/', supplies: 'the Statement of Administration Policy link' },
    ]);
    SourcePop.also(document.getElementById('discharge-petitions'), [
        { name: 'GovInfo', href: GI, supplies: 'Discharge Calendar standing and legislative days' },
        { name: 'Congress.gov', href: CG, supplies: 'a petition\'s latest action' },
    ]);
    SourcePop.also(document.getElementById('appropriations'), [
        { name: 'House Committee Repository', href: 'https://docs.house.gov/Committee/Calendar/ByDay.aspx', supplies: 'subcommittee and committee markups' },
        { name: 'GovInfo', href: GI, supplies: 'the funding date, extended programs, and package contents' },
    ]);
    SourcePop.also(document.getElementById('vote-series-panel'), [
        { name: 'Clerk roll call data', href: 'https://clerk.house.gov/Votes', supplies: 'each vote\'s result and absences' },
    ]);
}
setVotingDaysManifest();
setWhipManifest();

// Auto-switch mode based on latest proceeding
function autoSwitchModeFromProceedings(items) {
    if (window._modeLocked) return;
    if (!items || items.length === 0) return;

    // Only the REST poll (fetchFloorData) should exit vote mode.
    // Proceedings fire every 5s and must never knock us out of an active vote.
    const liveStatus = floorData.currentStatus?.value;
    const sseIsLive  = lastSseTallyAt > 0 && (Date.now() - lastSseTallyAt) < 90_000;
    const inVoteMode = document.body.classList.contains('vote-mode') ||
                       liveStatus === 'vote' || liveStatus === 'voting' || sseIsLive;
    if (inVoteMode) {
        window.setMode('vote');
        return;
    }

    // DomeWatch's own status is authoritative for recess/adjournment; proceedings
    // text matching below can be fooled by stale or ambiguous Clerk items (e.g. a
    // Committee-of-the-Whole item that scrolled past the recess marker in the feed
    // window). If DomeWatch already says recess/adjourned, trust it over text-sniffing.
    const domeStatusLower = (floorData.currentStatus?.text || floorData.currentStatus?.value || '').toLowerCase();
    if (domeStatusLower.includes('recess') || domeStatusLower.includes('adjourn')) {
        window.setMode('recess');
        return;
    }

    const latest = items[0].description.toLowerCase();

    // A mode asserted from the captions holds until the feed catches up.
    //
    // Without this the caption lead is worth nothing: the watcher reveals the
    // prayer section, and 5 seconds later this function runs with a `latest`
    // that still predates the prayer and switches straight back out of it. The
    // section only stayed visible once the Clerk published, which is the very
    // delay the captions exist to beat.
    //
    // Placed after the vote-mode guard above on purpose: an active vote always
    // wins over a caption assertion.
    const cm = window.__captionMode;
    // ...and lets go once the Clerk has reported the event, even if a newer entry has since taken its place at the top (a Member's notice posted right after the pledge left the board
    // on PLEDGE for the rest of the five minutes, because only the NEWEST entry was looked at).
    if (cm && cm.until > Date.now()) {
        const caughtUp = items.some(i => {
            const t = Number(i.timestamp) || Date.parse(i.pubDate) || 0;
            const d = (i.description || '').toLowerCase();
            return t >= (cm.at || 0) - 60_000 && cm.needles.some(n => d.includes(n));
        });
        if (!caughtUp && !cm.needles.some(n => latest.includes(n))) return;
        if (caughtUp) window.__captionMode = null;
    }

    // If the most recent proceeding is a recess or adjournment, stay in recess.
    if (latest.includes('adjourn') ||
        latest.includes('do now recess') ||
        latest.includes('stands in recess') ||
        latest.includes('house do now recess')) {
        window.setMode('recess');
        return;
    }

    // Appointment of Tellers; fires when it's the most-recent proceeding
    if (latest.startsWith('appointment of tellers')) {
        window.setMode('tellers');
        updateTellersSection(items);
        if (items[0].pubDate && elements.tellersTime) {
            elements.tellersTime.textContent = new Date(items[0].pubDate).toLocaleTimeString('en-US', {
                hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
            });
        }
        return;
    }

    // ── Staleness guards, shared by every mode below ──────────────────────────
    //
    // The Clerk's feed is append-only. A marker is posted when something STARTS and
    // nothing ever retracts it, so any mode picked by scanning the day's items for a
    // matching line stays on long after the thing ended. That is one bug, and it has
    // now been found in the speaker readout, the adjournment state and the mode
    // selector; these two guards are what the mode selector uses against it.
    const itemTime = i => i?.pubDate ? new Date(i.pubDate).getTime() : 0;

    // Nothing from before the most recent recess or adjournment is current.
    // items[0] is the newest; a recess at index N means only items[0..N-1] follow it.
    const recessIdx = items.findIndex(i => {
        const d = i.description.toLowerCase();
        return d.includes('do now recess') || d.includes('stands in recess') ||
               d.includes('house do now recess') || d.includes('adjourn');
    });
    const candidateItems = recessIdx > 0 ? items.slice(0, recessIdx) : items;

    // And an episodic or ceremonial period is over the moment legislative business
    // appears after it. This is what stopped that morning's One Minute Speeches
    // winning every gap between suspension bills. Special Orders still qualify,
    // because they come after the day's business rather than before it; which is
    // why this compares timestamps instead of assuming a fixed order of the day.
    const businessItem = candidateItems.find(i => {
        const d = i.description.toLowerCase();
        return /moved to suspend the rules/.test(d) ||
               /considered under suspension/.test(d) ||
               /\bon passage\b/.test(d) ||
               /on motion to suspend the rules/.test(d) ||
               /passed by (recorded vote|voice vote)/.test(d) ||
               /yeas and nays were demanded/.test(d) ||
               /postponed proceedings/.test(d) ||
               /committee of the whole/.test(d) ||
               /resolved itself into/.test(d) ||
               /providing for consideration/.test(d) ||
               d.startsWith('debate -');
    });
    const episodicStillOpen = item => !businessItem || itemTime(item) >= itemTime(businessItem);

    // Joint Session (highest priority; rare, significant)
    //
    // Find the newest JOINT SESSION item and THEN test it for dissolution. Folding
    // the test into the predicate, as this did, meant find() simply skipped the
    // "DISSOLVED" line and matched the "convened" one behind it; so the mode could
    // never turn off, and the page stayed in joint-session all evening after a State
    // of the Union ended. The Joint Meeting check below always had it the right way
    // round; these now agree.
    const jsLatest = candidateItems.find(i => /^JOINT SESSION\b/i.test(i.description.trim()));
    const jsItem = jsLatest && !/DISSOLVED/i.test(jsLatest.description) ? jsLatest : null;
    if (jsItem) {
        window.setMode('joint-session');
        updateJointSessionSection(items);
        if (jsItem.pubDate && elements.jointSessionTime) {
            elements.jointSessionTime.textContent = new Date(jsItem.pubDate).toLocaleTimeString('en-US', {
                hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
            });
        }
        return;
    }

    // Certification of Electoral Votes
    const certElectoralItem = candidateItems.find(i => /^CERTIFICATION OF ELECTORAL VOTES\b/i.test(i.description.trim()));
    if (certElectoralItem && episodicStillOpen(certElectoralItem)) {
        window.setMode('cert-electoral');
        updateCertElectoralSection(items);
        if (certElectoralItem.pubDate && elements.certElectoralTime) {
            elements.certElectoralTime.textContent = new Date(certElectoralItem.pubDate).toLocaleTimeString('en-US', {
                hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
            });
        }
        return;
    }

    // Certification of Election
    const certElectionItem = candidateItems.find(i => /^CERTIFICATION OF ELECTION\b/i.test(i.description.trim()));
    // The opening day of a Congress goes on from the certificates to the Speaker: the nominations, the tellers, the roll's result, the escort, the address, the oaths. None of those is "legislative
    // business", so the certificates card used to stay up through all of them (3 January 2025: from 12:49 PM until the first debate at 4:39) and showed "Certificates of election received" while the
    // House swore in its Speaker. Any of them, newer than the certificates, closes the card.
    const OPENING_DAY_LATER = /^(?:NOMINATIONS FOR OFFICE OF SPEAKER|APPOINTMENT OF TELLERS|Roll call \d+ - Election of the Speaker|COMMITTEE TO ESCORT THE SPEAKER|ADDRESS BY THE SPEAKER|ADMINISTRATION OF THE OATH|ANNOUNCEMENT OF LEADERSHIP POSTS)\b/i;
    const openingDayMovedOn = (item, alsoCert) => !!item && candidateItems.some(i => itemTime(i) > itemTime(item) &&
        (OPENING_DAY_LATER.test(i.description.trim()) || (alsoCert && /^CERTIFICATION OF ELECTION\b/i.test(i.description.trim()))));
    if (certElectionItem && episodicStillOpen(certElectionItem) && !openingDayMovedOn(certElectionItem)) {
        window.setMode('cert-election');
        updateCertElectionSection(items);
        if (certElectionItem.pubDate && elements.certElectionTime) {
            elements.certElectionTime.textContent = new Date(certElectionItem.pubDate).toLocaleTimeString('en-US', {
                hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
            });
        }
        return;
    }

    // New Session (20th Amendment)
    const newSessionItem = candidateItems.find(i => {
        const d = i.description.toLowerCase();
        return d.includes('20th amendment') && (d.includes('convened') || d.includes('new legislative day'));
    });
    // (the noon convening is over once the certificates, or anything after them, come: it used to stay up all afternoon, and, checked before the newer cards, kept the Speaker's oath off the page)
    if (newSessionItem && episodicStillOpen(newSessionItem) && !openingDayMovedOn(newSessionItem, true)) {
        window.setMode('new-session');
        updateNewSessionSection(items);
        if (newSessionItem.pubDate && elements.newSessionTime) {
            elements.newSessionTime.textContent = new Date(newSessionItem.pubDate).toLocaleTimeString('en-US', {
                hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
            });
        }
        return;
    }

    // Administration of the Oath of Office (bulk/ceremonial; distinct from individual oath)
    const adminOathItem = candidateItems.find(i => /^ADMINISTRATION OF THE OATH OF OFFICE\b/i.test(i.description.trim()));
    // The oath is a moment: once the House moves on (the caucuses name their leaders, a resolution is called up) the card goes, until the next oath (the officers') brings it back.
    const movedPastOath = !!adminOathItem && candidateItems.some(i => itemTime(i) > itemTime(adminOathItem) && (/^(?:NOMINATIONS FOR OFFICE OF SPEAKER|APPOINTMENT OF TELLERS|Roll call \d+ - Election of the Speaker|COMMITTEE TO ESCORT|ADDRESS BY THE SPEAKER|ANNOUNCEMENT OF LEADERSHIP POSTS|Considered as privileged matter)/i.test(i.description.trim())));
    if (adminOathItem && episodicStillOpen(adminOathItem) && !movedPastOath) {
        window.setMode('admin-oath');
        updateAdminOathSection(items);
        if (adminOathItem.pubDate && elements.adminOathTime) {
            elements.adminOathTime.textContent = new Date(adminOathItem.pubDate).toLocaleTimeString('en-US', {
                hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
            });
        }
        return;
    }

    // Sine Die
    if (latest.includes('sine die')) {
        window.setMode('sine-die');
        updateSineDieSection(items);
        return;
    }

    // Joint Meeting; find newest joint-meeting-related item; if it's dissolved, mode is off
    const jmLatest = candidateItems.find(i => /^JOINT MEETING\b/i.test(i.description.trim()));
    if (jmLatest && !/DISSOLVED/i.test(jmLatest.description)) {
        window.setMode('joint-meeting');
        updateJointMeetingSection(items);
        if (jmLatest.pubDate && elements.jointMeetingTime) {
            elements.jointMeetingTime.textContent = new Date(jmLatest.pubDate).toLocaleTimeString('en-US', {
                hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
            });
        }
        return;
    }

    // These modes are driven purely by the most-recent item. They must be checked
    // before the candidates block, which scans all history and would otherwise let
    // a stale morning-hour item win over a just-started prayer, pledge, etc.
    if (latest.startsWith('the house received a message from')) {
        window.setMode('message');
        return;
    }
    if (!isChaplainAppointment(latest) && (latest.includes('prayer') || latest.includes('chaplain'))) {
        window.setMode('prayer');
        return;
    }
    if (latest.includes('pledge') || latest.includes('allegiance')) {
        window.setMode('pledge');
        return;
    }
    if (latest.includes('moment of silence') || latest.includes('silence')) {
        window.setMode('silence');
        updateSilenceSection(items);
        return;
    }
    if (latest.includes('act as chairman of the committee') || latest.includes('act as chair of the committee')) {
        window.setMode('committee-chair');
        updateCommitteeChairSection(items);
        return;
    }
    if (latest.includes('speaker pro tempore') || latest.includes('pro tempore')) {
        window.setMode('speaker');
        return;
    }

    // For episodic modes (one-minute, special-order, morning-hour) vs persistent debate (COWH),
    // pick whichever has the most recent matching item; avoids stale morning speeches
    // overriding afternoon floor debate.
    // Find the most recent passage/vote outcome item; if it's newer than the debate item,
    // the bill has already passed and we should not re-enter debate mode for it.
    // IMPORTANT: this must only match the BILL's own final passage/failure, not routine
    // amendment outcomes; during Committee-of-the-Whole amendment debate (e.g. the NDAA's
    // ~300 amendments), every single one resolves with "On agreeing to the X amendment;
    // Agreed to by voice vote." every few minutes. The previous, broader patterns
    // ("on agreeing to the (resolution|amendment)", "agreed to by voice vote/without
    // objection") matched that routine text too, so the moment any amendment resolved,
    // this looked newer than the active debate item and cotwItem was wrongly excluded;
    // falling through to whatever episodic item (e.g. that morning's One Minute Speeches)
    // was still in the post-recess window, and the page would flicker to that mode
    // throughout the entire amendment marathon.
    const outcomeItem = candidateItems.find(i => {
        const d = i.description.toLowerCase();
        return /\bon passage\b/.test(d) ||
               /on motion to suspend the rules and (pass|agree)/i.test(d) ||
               /passed by (recorded vote|voice vote)/i.test(d);
    });

    const cotwItem = candidateItems.find(i => {
        const d = i.description.toLowerCase();
        if (d.includes('morning-hour debate') || d.includes('morning hour debate')) return false;
        const isDebate = d.includes('act as chairman of the committee') ||
               d.includes('committee of the whole') ||
               d.includes('resolved itself into the committee') ||
               d.startsWith('debate -') ||
               (d.includes('proceeded with') && d.includes('debate'));
        if (!isDebate) return false;
        // If a passage outcome is more recent than this debate item, the debate is over
        if (outcomeItem && itemTime(outcomeItem) >= itemTime(i)) return false;
        return true;
    });

    // A point of personal privilege interrupts whatever was happening; it is not
    // debate on a measure, which is what the page went on showing through Mr.
    // Massie's hour. Episodic like the others, so it is subject to the same rule:
    // over as soon as legislative business resumes after it.
    // Either kind of Rule IX privilege. They share the panel; whichever is newer
    // is the one being shown. See PRIVILEGE_KINDS.
    let ppItem = null, ppKind = null, ppIndex = -1;
    for (const kind of [PRIVILEGE_KINDS.personal, PRIVILEGE_KINDS.house]) {
        const hit = candidateItems.find(i => kind.match.test(i.description.trim()));
        if (!hit) continue;
        if (!ppItem || itemTime(hit) > itemTime(ppItem)) { ppItem = hit; ppKind = kind; }
    }
    if (ppItem) ppIndex = items.indexOf(ppItem);
    // Fill the panel whenever the day has one, not only when this mode wins.
    // Every other section updates unconditionally and this was the exception, so
    // the panel held its empty state until the moment it was on screen; and
    // lockMode('all'), which is how these get inspected, showed it blank next to
    // twenty-two populated ones.
    if (ppItem) updatePrivilegeSection(ppItem, ppKind, items, ppIndex);
    const noticeItem = candidateItems.find(i => /^NOTIFICATION\s+OF\s+INTENT\s+TO\s+OFFER\b/i.test(i.description.trim()));
    if (noticeItem) updatePrivilegeNoticeSection(noticeItem);

    const soItem = candidateItems.find(i => {
        const d = i.description.toLowerCase();
        return d.includes('special order speech') || d.includes('special orders');
    });

    const omItem = candidateItems.find(i => {
        const d = i.description.toLowerCase();
        return d.includes('one minute speech') || d.includes('one-minute speech');
    });

    const mhItem = candidateItems.find(i => {
        const d = i.description.toLowerCase();
        return d.includes('morning-hour debate') || d.includes('morning hour debate');
    });

    // Build candidate list sorted by most-recent timestamp; COWH wins ties
    const candidates = [];
    if (cotwItem) candidates.push({ mode: 'debate',        item: cotwItem, tiebreak: 1 });
    // Tiebreak 2: raised DURING business, so when its timestamp ties with the debate
    // it interrupted, the interruption is what the floor is actually doing.
    if (ppItem && episodicStillOpen(ppItem)) candidates.push({ mode: ppKind.mode, item: ppItem, tiebreak: 2 });
    if (noticeItem && episodicStillOpen(noticeItem)) candidates.push({ mode: 'privilege-notice', item: noticeItem, tiebreak: 2 });
    if (soItem && episodicStillOpen(soItem)) candidates.push({ mode: 'special-order', item: soItem, tiebreak: 0 });
    if (omItem && episodicStillOpen(omItem)) candidates.push({ mode: 'one-minute',    item: omItem, tiebreak: 0 });
    if (mhItem && episodicStillOpen(mhItem)) candidates.push({ mode: 'morning-hour',  item: mhItem, tiebreak: 0 });

    if (candidates.length > 0) {
        candidates.sort((a, b) => (itemTime(b.item) - itemTime(a.item)) || (b.tiebreak - a.tiebreak));
        const winner = candidates[0];
        if (winner.mode === 'privilege' || winner.mode === 'house-privilege' || winner.mode === 'privilege-notice') {
            window.setMode(winner.mode);
        } else if (winner.mode === 'debate') {
            window.setMode('debate');
            updateDebateSection(items);
        } else if (winner.mode === 'special-order') {
            window.setMode('special-order');
            if (soItem.pubDate && elements.specialOrderTime) {
                elements.specialOrderTime.textContent = new Date(soItem.pubDate).toLocaleTimeString('en-US', {
                    hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
                });
            }
            if (elements.specialOrderDescriptionLine) {
                elements.specialOrderDescriptionLine.textContent = decodeHtml(soItem.description);
            }
        } else if (winner.mode === 'one-minute') {
            window.setMode('one-minute');
            if (omItem.pubDate && elements.oneMinuteTime) {
                elements.oneMinuteTime.textContent = new Date(omItem.pubDate).toLocaleTimeString('en-US', {
                    hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
                });
            }
            if (elements.oneMinuteDescriptionLine) {
                elements.oneMinuteDescriptionLine.textContent = decodeHtml(omItem.description);
            }
        } else if (winner.mode === 'morning-hour') {
            window.setMode('morning-hour');
            if (mhItem.pubDate && elements.morningHourTime) {
                elements.morningHourTime.textContent = new Date(mhItem.pubDate).toLocaleTimeString('en-US', {
                    hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
                });
            }
        }
        return;
    }

    // Oath: only trigger if it's a recent proceeding (top 5), not an old one from earlier today
    const oathItem = items.slice(0, 5).find(i => /^OATH OF OFFICE\b/i.test(i.description.trim()));
    if (oathItem) {
        window.setMode('oath');
        return;
    }

    // Journal mode is NOT sticky. Only enter it when the journal approval is the
    // single most-recent proceeding (items[0]). Previously this scanned the entire
    // day with .some(), so a journal approval from hours ago became a catch-all that
    // overrode active business (votes, debate) whenever live status was unavailable.
    const latestDesc = items[0].description.toLowerCase();
    const latestIsJournal =
        latestDesc.includes('approval of the journal') ||
        latestDesc.includes('approved the journal') ||
        latestDesc.includes('announced approval of the journal');
    if (latestIsJournal) { window.setMode('journal'); return; }

    // Nothing above applies to the newest entry (a Member's notice, a message from the Senate that is not yet a mode, a routine action): the page goes back to its resting panel.
    // Without this the mode before it simply stayed: PLEDGE stood on screen through Mr. Massie's notice, an hour after the pledge was said.
    window.setMode('vote');
}

// Render the proceedings panel from an items array (no fetch; pure DOM update).
// Called both by updateProceedingsFeed (after REST fetch) and the SSE proceedings handler.
function proceedingsAgo(ms) {
    const diff = Math.floor((Date.now() - ms) / 60000);
    if (diff < 1) return 'just now';
    if (diff < 60) return `${diff}m ago`;
    if (diff < 360) return `${Math.floor(diff / 60)}h ago`;
    return '';
}

// Wrap bill number mentions in proceedings text with buttons that open the bill modal.
// Longer patterns must come first so H.J.Res. isn't partially matched as H. etc.
// The Clerk's entries carry their own links to a bill. linkifyBillNumbers then links the same number again, and a link inside a link is not HTML: the parser closes the outer
// one empty, so every bill number was preceded by a link with nothing in it (78 on one day), which a screen reader reads as "link" and a keyboard stops on. The Clerk's bill
// links give way to ours, which open the board's own modal or go to Congress.gov.
function unlinkClerkBills(html) {
    const t = document.createElement('template');
    t.innerHTML = html;
    t.content.querySelectorAll('a').forEach((a) => {
        if (a.getAttribute('rel') === 'bill' || /congress\.gov\/(?:\d+\/)?bill/i.test(a.getAttribute('href') || '')) a.replaceWith(a.textContent);
    });
    return t.innerHTML;
}

function linkifyBillNumbers(text) {
    // Clerk proceedings use "H. Res." (space after H.); allow optional spaces throughout
    return text.replace(
        /(H\.J\.\s*Res\.|H\.Con\.\s*Res\.|H\.\s*Res\.|H\.R\.|S\.J\.\s*Res\.|S\.Con\.\s*Res\.|S\.\s*Res\.|S\.)\s*(\d+)/g,
        (match, type, num) => {
            // Normalize type to canonical form (strip internal spaces) so the id is stable
            const canonicalType = type.replace(/\s+/g, '');
            const billId = `${canonicalType} ${num}`;
            // If this bill is on the floor, open the modal; otherwise link to Congress.gov
            const hasModal = billDataMap.has(billId) || (() => {
                const norm = normalizeBillIdForRules(billId);
                for (const k of billDataMap.keys()) {
                    if (normalizeBillIdForRules(k) === norm) return true;
                }
                return false;
            })();
            if (hasModal) {
                return `<button class="proc-bill-link" data-bill-id="${escapeHtml(billId)}">${escapeHtml(match)}</button>`;
            }
            const url = billIdToCongressUrl(billId);
            if (url) {
                return `<a class="proc-bill-link proc-bill-external" href="${escapeHtml(globalThis.BoardUtil.safeHref(url))}" target="_blank" rel="noopener">${escapeHtml(match)}</a>`;
            }
            return escapeHtml(match);
        }
    );
}

// The two upstream responses behind the Whip Notices link's popover (lib/source-pop.js), fetched when it is opened: DomeWatch's
// Firestore documents for the floor updates, and DomeWatch's data API for the daily, nightly and weekly notices. The Vote Series
// panel is read from the floor updates only, so its link opens just that response.
function setWhipManifest() {
    if (!globalThis.SourcePop) return;
    const manifest = (floorOnly) => ({
        title: 'DomeWatch\'s whip notices',
        load: async () => {
            const r = await fetch('https://api.evanhollander.org/house-floor/api/whip-source');
            const d = await r.json();
            if (!r.ok || d.error) throw new Error(d.error || ('HTTP ' + r.status));
            const part = (p, note) => ({
                request: p.method + ' ' + p.url,
                note,
                json: p.method === 'POST' ? { request: p.request, response: p.response } : p.response,
            });
            const floor = part(d.floor, 'Floor updates. The POST body is the query; the response is every document it returned.');
            if (floorOnly) return { parts: [floor], at: d.at };
            return {
                at: d.at,
                parts: [
                    floor,
                    part(d.notices, d.notices.omitted && d.notices.omitted.length
                        ? 'Daily, nightly and weekly notices. Fields the panel does not read are left out: ' + d.notices.omitted.join(', ') + '.' : 'Daily, nightly and weekly notices.'),
                ],
            };
        }
    });
    const notices = document.getElementById('whip-updates');
    if (notices) SourcePop.set(notices, manifest(false));
    const series = document.getElementById('vote-series-panel');
    if (series) SourcePop.set(series, manifest(true));
}

// The voting days calendar behind the House Calendar link's popover (lib/source-pop.js): the ICS's header and its entries for the
// days the grid is drawing now (so it follows the month navigation), as the House published them, fetched each time it is opened.
function setVotingDaysManifest() {
    if (!globalThis.SourcePop) return;
    const panel = document.getElementById('voting-calendar');
    if (!panel) return;
    SourcePop.set(panel, {
        title: 'The House voting days calendar',
        request: 'GET https://votingdays.house.gov/voting-days.ics',
        fresh: true,
        load: async () => {
            const { from, to } = VotingCalendar.visibleRange();
            const r = await fetch('https://api.evanhollander.org/house-floor/api/voting-days-source?from=' + from + '&to=' + to);
            const d = await r.json();
            if (!r.ok || d.error) throw new Error(d.error || ('HTTP ' + r.status));
            // Left out of each entry, as calendar-program bookkeeping that says nothing about the day: UID, SEQUENCE, DTSTAMP, CREATED,
            // TRANSP and the X-MICROSOFT lines. Date, summary, category and status stay.
            const bookkeeping = /^(UID|SEQUENCE|DTSTAMP|CREATED|TRANSP|X-MICROSOFT[\w-]*)\b/;
            const slim = (e) => e.split('\n').filter((l) => !bookkeeping.test(l)).join('\n');
            const lines = [d.header, '', ...(d.events || []).flatMap((e) => [slim(e), ''])];
            lines.push('END:VCALENDAR');
            lines.splice(1, 0, '# the calendar holds ' + d.total + ' entries; these are the ' + (d.events || []).length + ' for ' + from + ' to ' + to +
                ', the days the grid is showing. UID, SEQUENCE, DTSTAMP, CREATED, TRANSP and X-MICROSOFT lines are left out.');
            return { ics: lines.join('\n') };
        }
    });
}

// The DomeWatch response behind the vote panel's links (Happening Now, Threshold Analysis, Quorum Call; lib/source-pop.js): the latest
// /floor response the board received, whole. The Worker passes it on unchanged, whether it came by the live stream or the
// fallback poll. The board's API key goes with the request and is not shown.
function setDomeWatchManifest(data) {
    if (!globalThis.SourcePop || !data || data.error) return;
    const manifest = {
        title: 'DomeWatch\'s floor data',
        parts: [{
            request: 'GET https://data.domewatch.us/v1/floor',
            note: 'The latest response the board received, as sent. The request carries the board\'s API key.',
            json: data,
        }],
    };
    for (const el of [document.querySelector('.vote-display'), document.getElementById('threshold'), document.getElementById('quorum')]) {
        if (el) SourcePop.set(el, manifest);
    }
}

// The House Docs entry behind the Bills This Week link's popover (lib/source-pop.js): the feed's own entry for the week the
// panel shows, verbatim, with its escaped HTML body written out as the HTML it is. The feed is 38 MB and reaches back to 2020,
// so the popover asks the Worker for the one entry only when it is opened.
function setBillsManifest() {
    if (!globalThis.SourcePop) return;
    const panel = document.getElementById('bills');
    if (!panel) return;
    SourcePop.set(panel, {
        title: 'The House Docs entry for this week',
        request: 'GET https://docs.house.gov/BillsThisWeek-RSS.xml',
        load: async () => {
            const q = proceedingsDateOverride ? '?date=' + encodeURIComponent(proceedingsDateOverride) : '';
            const r = await fetch('https://api.evanhollander.org/house-floor/api/bills-source' + q);
            const d = await r.json();
            if (!r.ok || d.error || !d.entry) throw new Error(d.error || ('HTTP ' + r.status));
            const body = new DOMParser().parseFromString(d.entry, 'text/xml').querySelector('content');
            const raw = d.entry.replace(/(<content[^>]*>)[\s\S]*?(<\/content>)/, (m, open, close) => open + (body ? body.textContent : '') + close);
            // Left out, as presentation and tooling that say nothing about the bills: the width and colspan attributes, the
            // empty spacer rows between bills, and the xmlns:dt declaration the feed's XSLT puts on every element.
            const tidy = raw
                .replace(/\sxmlns(?::\w+)?="[^"]*"/g, (m) => (/xsltsl\.org\/date-time/.test(m) ? '' : m))
                .replace(/\s(?:width|colspan)="[^"]*"/g, '')
                .replace(/<tr>\s*<td>\s*<\/td>\s*<\/tr>/g, '');
            return { html: '<!-- the feed holds ' + Number(d.entries).toLocaleString('en-US') + ' entries, back to 2020; this is the one for the week shown. Width and colspan attributes, empty spacer rows and xmlns:dt declarations are left out. -->' + tidy, at: d.at };
        }
    });
}

// The Clerk's floor activity behind the Floor Proceedings link's popover (lib/source-pop.js): the entries the panel shows, with the Clerk's own columns (Date, Time, Activity) shaped as JSON, and the Clerk's URL for that day.
function setProceedingsManifest(items) {
    if (!globalThis.SourcePop) return;
    const panel = document.getElementById('proceedings');
    if (!panel || !items || !items.length) return;
    const day = proceedingsDateOverride
        ? eastern(new Date(proceedingsDateOverride), { year: 'numeric', month: '2-digit', day: '2-digit' })
        : (items[0].pubDate ? eastern(new Date(items[0].pubDate), { year: 'numeric', month: '2-digit', day: '2-digit' }) : '');
    SourcePop.set(panel, {
        title: 'The Clerk\'s floor activity',
        request: 'GET https://clerk.house.gov/FloorSummary/ViewFloorActions?date=' + day,
        json: items.map(clerkEntry),
        listKey: 'entries',
        noun: 'entry'
    });
}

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

let _debateLastBillId = null; // tracks which bill is shown so tab isn't reset on every poll
let _debateLastAmendmentKey = null; // tracks which amendment is being debated so the Amendments tab re-narrows when it changes
let _notifiedDebateBillId = null; // separate from _debateLastBillId; that one only updates when hasAmendments, this always does

// Update debate section with bill information
function updateDebateSection(items) {
    if (!elements.debateBillTitle || !items || items.length === 0) return;

    // ── 1. Find the best proceedings item ───────────────────────────────
    // Mirror autoSwitchModeFromProceedings: only look at post-recess items
    // so stale debate entries from before a recess can never match.
    const recessIdx = items.findIndex(i => {
        const d = i.description.toLowerCase();
        return d.includes('do now recess') || d.includes('stands in recess') ||
               d.includes('house do now recess') || d.includes('adjourn');
    });
    const recentItems = recessIdx > 0 ? items.slice(0, recessIdx) : items;

    const debateItem = recentItems.find(i => /^DEBATE\b/i.test(i.description));
    const fallbackItem = recentItems.find(i => {
        const d = i.description.toLowerCase();
        if (d.includes('morning-hour debate') || d.includes('morning hour debate')) return false;
        return d.includes('committee of the whole') || d.includes('consideration of') || d.includes('proceeded to');
    });
    const activeItem = debateItem || fallbackItem;

    // ── 2. Parse debate length and bill ID from "proceeded with X of debate on BILL" ─
    let debateLengthLabel = null;
    let foundBillId = null;

    if (activeItem) {
        const desc = activeItem.description;

        // Debate length: "proceeded with forty minutes of debate" / "one hour of debate"
        const timeMatch = desc.match(/proceeded with (.+?) of debate/i);
        if (timeMatch) {
            debateLengthLabel = parseDebateLength(timeMatch[1]);
        }

        // Bill ID at end of phrase: "on S. 1003" / "on H.R. 1234" / "on H. Res. 456"
        const onBillMatch = desc.match(/\bon\s+(H\.\s*(?:R\.|Res\.|J\.\s*Res\.|Con\.\s*Res\.)|S\.\s*(?:Res\.\s*|Con\.\s*Res\.\s*|J\.\s*Res\.\s*)?)\s*(\d+)/i);
        if (onBillMatch) {
            // Normalize: collapse internal spaces between letters and re-attach number
            const prefix = onBillMatch[1].replace(/\s+/g, '').replace(/([A-Z])\.\s*(?=[A-Z])/gi, '$1.') + ' ';
            foundBillId = prefix + onBillMatch[2];
        } else {
            // Fallback: first bill pattern in description; but skip a rule citation used
            // only as procedural authority ("Pursuant to the provisions of H. Res. NNNN, ").
            // Every Committee-of-the-Whole debate line opens with that citation, including
            // amendment-debate lines ("...proceeded with 10 minutes of debate on the Self
            // amendment No. 28."), which otherwise have no bill ID at all in the sentence;
            // so without stripping it, this always matched the RULE, not the actual subject.
            const descForFallback = desc.replace(/^DEBATE\s*-\s*Pursuant to the provisions of\s+H\.\s*Res\.\s*\d+,?\s*/i, '');
            const billPattern = /\b(H\.R\.|H\.\s*Res\.|H\.\s*J\.\s*Res\.|H\.\s*Con\.\s*Res\.|S\.(?:\s*Res\.|\s*Con\.\s*Res\.|\s*J\.\s*Res\.)?)\s*(\d+)/gi;
            const m = billPattern.exec(descForFallback);
            if (m) {
                foundBillId = m[1].replace(/\s+/g, '').replace(/([A-Z])\.\s*(?=[A-Z])/gi, '$1.') + ' ' + m[2];
            } else {
                // Amendment-only debate line: no bill ID anywhere in the sentence itself.
                // Find the bill actually pending in Committee of the Whole from the nearest
                // "Considered as unfinished business. H.R. NNNN" item; the House Clerk's
                // standard phrasing for the bill currently under active consideration.
                const unfinishedRe = /\bconsidered as unfinished business\b[\s\S]{0,20}?\b(H\.R\.|H\.\s*Res\.|H\.\s*J\.\s*Res\.|H\.\s*Con\.\s*Res\.|S\.(?:\s*Res\.|\s*Con\.\s*Res\.|\s*J\.\s*Res\.)?)\s*(\d+)/i;
                for (const item of recentItems) {
                    const um = (item.description || '').match(unfinishedRe);
                    if (um) {
                        foundBillId = um[1].replace(/\s+/g, '').replace(/([A-Z])\.\s*(?=[A-Z])/gi, '$1.') + ' ' + um[2];
                        break;
                    }
                }
            }
        }
    }

    // Debate-began notification; unconditional (unlike _debateLastBillId below, which
    // only updates when hasAmendments, since it exists purely to reset the tab switcher).
    if (foundBillId && foundBillId !== _notifiedDebateBillId) {
        _notifiedDebateBillId = foundBillId;
        const normFound = normalizeBillIdForRules(foundBillId);
        if ([...trackedBillIds].some(id => normalizeBillIdForRules(id) === normFound)) {
            notifyOnce(`debate-${normFound}`, `Debate began: ${foundBillId}`, '', foundBillId);
        }
    }

    // ── 2b. Detect individual-amendment debate ("...debate on the Self amendment
    // No. 28.") so the panel can auto-switch to Amendments and narrow to that exact
    // one, same as the amendment-vote indicators elsewhere already do via
    // amendmentsExactFilter. En bloc debate ("...amendment en bloc No. 2") isn't
    // handled here; resolving its underlying amendment numbers needs the
    // composition text from a separate proceedings item this function doesn't have
    // on hand, so it's left showing Bill Details as before (not a regression).
    let debateAmendmentNum = null;
    if (activeItem) {
        const desc = activeItem.description;
        if (!/\bamendment\s+en\s+bloc\b/i.test(desc)) {
            const amdtM = desc.match(/debate\s+on\s+the\s+.+?\s+amendment\s+No\.\s*(\d+)\b/i);
            if (amdtM) debateAmendmentNum = parseInt(amdtM[1], 10);
        }
    }

    // ── 3. Look up bill in billDataMap (try normalized variations) ────────
    let foundBill = null;
    if (foundBillId) {
        foundBill = billDataMap.get(foundBillId);
        if (!foundBill) {
            // Try normalizing both key and needle for comparison
            const normNeedle = foundBillId.replace(/([A-Z])\.\s+(?=[A-Z])/gi, '$1.').replace(/\s+/g, ' ').trim();
            for (const [key, val] of billDataMap) {
                const normKey = key.replace(/([A-Z])\.\s+(?=[A-Z])/gi, '$1.').replace(/\s+/g, ' ').trim();
                if (normKey === normNeedle) { foundBill = val; break; }
            }
        }
        // H.Res. rule resolutions are stored in billDataMap as "hres-XXXX" (not "H.Res. XXXX")
        if (!foundBill && /H\.?\s*Res\./i.test(foundBillId)) {
            const hresNum = foundBillId.match(/(\d+)/)?.[1];
            if (hresNum) foundBill = billDataMap.get(`hres-${hresNum}`);
        }
        // H.Res. with no billDataMap entry: look up the underlying bill from proceedings.
        // "DEBATE - ...on H. Res. 1140" → proceedings say it's "providing for consideration
        // of H.R. 5408" → show H.R. 5408's details (sponsor, summary, etc.) instead of blank.
        // IMPORTANT: only use proceedings items that mention THIS specific H.Res. number,
        // to avoid picking up entries from a different H.Res. debated earlier today.
        if (!foundBill && /H\.?\s*Res\./i.test(foundBillId)) {
            const hresNum = foundBillId.match(/(\d+)/)?.[1];
            const idPattern = /\b(H\.R\.|H\.\s*Res\.|S\.\s*(?:Res\.)?\s*|S\.)\s*(\d+)/gi;
            for (const item of recentItems) {
                const desc = item.description || '';
                if (!/provid(?:ing|es) for consideration of/i.test(desc)) continue;
                // Only use items that refer to THIS H.Res. (not another one from earlier)
                if (hresNum && !new RegExp(`\\bRes\\.\\s*${hresNum}\\b`).test(desc)) continue;
                for (const m of desc.matchAll(idPattern)) {
                    const normalized = m[1].replace(/\s+/g, '') + ' ' + m[2];
                    if (normalized === foundBillId) continue; // skip the H.Res. itself
                    const candidate = billDataMap.get(normalized)
                        || (/H\.?\s*Res\./i.test(normalized) && billDataMap.get(`hres-${normalized.match(/(\d+)/)?.[1]}`))
                        || null;
                    if (candidate) { foundBill = candidate; break; }
                }
                if (foundBill) break;
            }
        }
    }

    // Wider fallback: only run when there was no DEBATE/committee item at all.
    // If an activeItem was found but named no bill (e.g. "motion to discharge"),
    // scanning further would pull in stale bill references from old proceedings.
    if (!foundBill && !foundBillId && !activeItem) {
        const billPattern = /\b(H\.R\.|H\.Res\.|H\.J\.Res\.|H\.Con\.Res\.|S\.)\s*(\d+)/gi;
        for (const item of recentItems) {
            const desc = item.description || '';
            const descLower = desc.toLowerCase();
            if (!descLower.includes('committee of the whole') && !descLower.includes('consideration of') &&
                !descLower.includes('proceeded to') && !descLower.includes('debate')) continue;
            for (const m of desc.matchAll(billPattern)) {
                const raw = m[0].replace(/\s+/g, ' ').trim();
                if (billDataMap.has(raw)) { foundBill = billDataMap.get(raw); break; }
            }
            if (foundBill) break;
        }
    }

    // ── 4. Update debate length tag + timestamp ───────────────────────────
    if (elements.debateLengthTag && elements.debateLengthText) {
        if (debateLengthLabel) {
            elements.debateLengthText.textContent = debateLengthLabel;
            elements.debateLengthTag.style.display = '';
        } else {
            elements.debateLengthTag.style.display = 'none';
        }
    }
    if (elements.debateTime) {
        const pubDate = activeItem?.pubDate;
        if (pubDate) {
            elements.debateTime.textContent = new Date(pubDate).toLocaleTimeString('en-US', {
                hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
            });
        } else {
            elements.debateTime.textContent = '';
        }
    }

    // ── 5. Committee of the Whole indicator (shown in congress-info panel) ───
    if (elements.cotwIndicator) {
        const cotwIn  = items.findIndex(i => /resolved itself into the committee of the whole/i.test(i.description));
        const cotwOut = items.findIndex(i => /rose from the committee of the whole/i.test(i.description));
        const inSession = cotwIn >= 0 && (cotwOut < 0 || cotwIn < cotwOut);
        elements.cotwIndicator.style.display = inSession ? '' : 'none';
    }

    // ── 6. Special rule tag ───────────────────────────────────────────────
    const specialRule = foundBill ? ruleForBill(foundBill.id) : null;
    const fallbackDebateHres = (!specialRule && foundBill?.governingHres) ? foundBill.governingHres : null;
    if (elements.debateRuleTag) {
        if (specialRule) {
            elements.debateRuleTag.innerHTML = `<button class="bill-rule-tag" type="button" data-bill-id="hres-${specialRule.hresNum}">PURSUANT TO ${specialRule.hres}</button>`;
        } else if (fallbackDebateHres) {
            const hresNum = fallbackDebateHres.match(/(\d+)$/)?.[1];
            if (hresNum) {
                elements.debateRuleTag.innerHTML = `<button class="bill-rule-tag" type="button" data-bill-id="hres-${hresNum}">PURSUANT TO ${fallbackDebateHres}</button>`;
            } else {
                elements.debateRuleTag.innerHTML = `<span class="bill-rule-tag">PURSUANT TO ${fallbackDebateHres}</span>`;
            }
        } else {
            elements.debateRuleTag.innerHTML = '';
        }
    }

    // ── 6. Panel nav (Bill Details ↔ Amendments toggle) ──────────────────
    const rulesSlug = foundBill ? billIdToRulesSlug(foundBill.id) : null;
    const hasAmendments = rulesSlug && (foundBill?.procedure === 'rule' || foundBill?.isRule === true);
    // Header source follows the active panel: Bill Details → House Clerk;
    // Amendments → House Rules Committee (where amendments are filed).
    const setDebateSource = (panel) => {
        const a = elements.debateSourceLink;
        if (!a) return;
        if (panel === 'amendments' && rulesSlug) {
            a.href = `https://rules.house.gov/bill/${CURRENT_CONGRESS}/${rulesSlug}`;
            SourcePop.retext(a, 'House Rules Committee');
        } else {
            a.href = 'https://clerk.house.gov/FloorSummary';
            SourcePop.retext(a, 'Legislative Activity (House Clerk)');
        }
    };
    if (elements.debatePanelNav) {
        if (hasAmendments) {
            elements.debatePanelNav.style.display = 'flex';
            // Wire up nav buttons once (avoid stacking listeners)
            const navBtns = elements.debatePanelNav.querySelectorAll('.bill-panel-nav-btn');
            const billPanel = elements.debateBillPanel;
            const amendPanel = elements.debateAmendmentsPanel;
            navBtns.forEach(btn => {
                btn.onclick = () => {
                    navBtns.forEach(b => b.classList.remove('is-active'));
                    btn.classList.add('is-active');
                    if (btn.dataset.panel === 'bill') {
                        if (billPanel) billPanel.style.display = '';
                        if (amendPanel) amendPanel.style.display = 'none';
                        setDebateSource('bill');
                    } else {
                        if (billPanel) billPanel.style.display = 'none';
                        if (amendPanel) amendPanel.style.display = '';
                        loadAmendments(rulesSlug, 'debate-amendments-body', 'debate-amendments-count');
                        setDebateSource('amendments');
                    }
                };
            });
            // Reset to bill panel only when the bill changes (not on every 15s poll)
            if (foundBillId !== _debateLastBillId) {
                _debateLastBillId = foundBillId;
                _debateLastAmendmentKey = null; // force re-evaluation below for the new bill
                navBtns.forEach(b => b.classList.remove('is-active'));
                navBtns[0]?.classList.add('is-active');
                if (billPanel) billPanel.style.display = '';
                if (amendPanel) amendPanel.style.display = 'none';
                setDebateSource('bill');
            }
            // When debate moves onto a specific amendment (or a new one), auto-switch to
            // Amendments and narrow to it; same exact-match mechanism the amendment-vote
            // indicators elsewhere use (amendmentsExactFilter), so a user watching the
            // live feed sees the amendment currently being debated without having to
            // search for it themselves. Manual search input still overrides this (see the
            // global [data-amdt-search] input listener), and it re-triggers whenever
            // debateAmendmentNum changes to a different amendment.
            const amendmentKey = debateAmendmentNum != null ? `num-${debateAmendmentNum}` : null;
            if (amendmentKey && amendmentKey !== _debateLastAmendmentKey) {
                _debateLastAmendmentKey = amendmentKey;
                navBtns.forEach(b => b.classList.remove('is-active'));
                [...navBtns].find(b => b.dataset.panel !== 'bill')?.classList.add('is-active');
                if (billPanel) billPanel.style.display = 'none';
                if (amendPanel) amendPanel.style.display = '';
                amendmentsExactFilter = debateAmendmentNum;
                const searchInput = elements.debateAmendmentsPanel?.querySelector('[data-amdt-search]');
                if (searchInput) { searchInput.value = `#${debateAmendmentNum}`; searchInput._searchField?.refresh(); }
                loadAmendments(rulesSlug, 'debate-amendments-body', 'debate-amendments-count');
                setDebateSource('amendments');
            } else if (!amendmentKey) {
                _debateLastAmendmentKey = null; // no amendment currently debated; always re-trigger for the next one
            }
        } else {
            elements.debatePanelNav.style.display = 'none';
            setDebateSource('bill'); // no amendments tab → always Clerk
        }
    }

    // ── 6. Render bill details ────────────────────────────────────────────
    // Drawn by lib/debate-panel.js, which the Senate board shares.
    if (foundBill) {
        const sp = foundBill.sponsor;
        const all = [...(sp ? [sp] : []), ...(foundBill.cosponsors || [])];
        const tmp = document.createElement('div');
        tmp.innerHTML = foundBill.summary || ''; // decode entities (e.g. &nbsp;) before display as plain text
        DebatePanel.fill({
            id: foundBill.id || '',
            title: foundBill.title || '\u2014',
            sponsor: sp ? {
                id: sp.bioguideId || sp.bioguide || '',   // makes the card open the Member (and show its ghost hover)
                name: `${sp.firstName} ${sp.lastName}`,
                party: sp.party,
                loc: sp.state + (sp.district != null ? `-${String(sp.district).padStart(2, '0')}` : ''),
                photoUrl: buildBioguidePhotoUrl(sp.bioguideId),
                placeholder: MEMBER_PHOTO_PLACEHOLDER,
            } : null,
            support: {
                D: all.filter(m => m.party === 'D').length,
                R: all.filter(m => m.party === 'R').length,
                I: all.filter(m => m.party !== 'R' && m.party !== 'D').length,
                total: all.length,
                cosponsorCount: foundBill.cosponsors?.length || 0,
            },
            committees: foundBill.committees,
            report: foundBill.committeeReport,
            reportDate: foundBill.committeeReportDate,
            formatDate,
            summary: tmp.textContent,
            linkClass: foundBill.procedure === 'suspension' ? 'suspension' : 'rule',
            links: {
                text: foundBill.textVersionUrl || foundBill.textUrl || null,
                textLabel: foundBill.textVersionUrl ? foundBill.textVersionType : null,
                textTitle: foundBill.textVersionUrl ? textVersionTitle(foundBill) : null,
                report: foundBill.committeeReportUrl,
                cbo: foundBill.cboCostEstimateUrl,
                rule: foundBill.ruleUrl,
                ruleTitle: foundBill.ruleTitle,
                memo: foundBill.sapUrl,
                congress: billIdToCongressUrl(foundBill.id),
            },
            sourceApi: 'https://api.evanhollander.org/house-floor/api',
        });
    } else {
        // Bill not in billDataMap.
        // For H.Res. rule resolutions: extract the underlying bill IDs from the proceedings
        // and try to look up the primary underlying bill in billDataMap so the full rich
        // display (sponsor, summary, etc.) can show.  The H.Res. is just the procedural wrapper.
        // Build a descriptive title from proceedings for H.Res. rules
        let fallbackTitle = foundBillId ? '—' : '—';
        if (foundBillId && /H\.?\s*Res\./i.test(foundBillId)) {
            const hresNum = foundBillId.match(/(\d+)/)?.[1];
            for (const item of recentItems) {
                const desc = item.description || '';
                if (!/provid(?:ing|es) for consideration of/i.test(desc)) continue;
                // Only use items that refer to THIS H.Res. (not another one from earlier)
                if (hresNum && !new RegExp(`\\bRes\\.\\s*${hresNum}\\b`).test(desc)) continue;
                const idPattern = /\b(H\.R\.|H\.\s*Res\.|S\.\s*(?:Res\.)?\s*|S\.)\s*(\d+)/gi;
                const ids = [];
                for (const m of desc.matchAll(idPattern)) {
                    const normalized = m[1].replace(/\s+/g, '') + ' ' + m[2];
                    if (normalized === foundBillId) continue;
                    if (!ids.includes(normalized)) ids.push(normalized);
                }
                if (ids.length > 0) {
                    const listed = ids.length === 1
                        ? ids[0]
                        : ids.slice(0, -1).join(', ') + ', and ' + ids[ids.length - 1];
                    fallbackTitle = `Providing for consideration of ${listed}`;
                    break;
                }
            }
        }
        DebatePanel.bare({ id: foundBillId, title: fallbackTitle });
    }
}

// Update silence section with honoree information
function updateSilenceSection(items) {
    if (!elements.silenceTitle || !items || items.length === 0) return;

    const silenceItem = items.find(item =>
        /moment of silence/i.test(item.description) || /\bsilence\b/i.test(item.description)
    );

    if (!silenceItem) {
        elements.silenceTitle.textContent = 'Moment of Silence';
        if (elements.silenceDescription) elements.silenceDescription.textContent = '';
        if (elements.silenceTime) elements.silenceTime.textContent = '';
        return;
    }

    // Full proceedings text e.g.
    // "MOMENT OF SILENCE - The House observed a moment of silence in honor of the victims of..."
    const fullText = silenceItem.description.replace(/\s+/g, ' ').trim();

    // Strip the "MOMENT OF SILENCE - " prefix to get the body sentence
    const body = fullText.replace(/^MOMENT OF SILENCE\s*[-–]\s*/i, '').trim();

    // Extract a short title from the body ("in honor of X" / "for X" / "in memory of X")
    const honorMatch = body.match(/in (?:honor|memory|memoriam) of (.+?)(?:\.|,|$)/i)
                    || body.match(/for (?:the )?(.+?)(?:\.|,|$)/i);
    const shortTitle = honorMatch ? honorMatch[1].trim() : 'Moment of Silence';

    if (elements.silenceTitle) elements.silenceTitle.textContent = toTitleCase(shortTitle);
    if (elements.silenceDescription) elements.silenceDescription.textContent = body;

    if (elements.silenceTime && silenceItem.pubDate) {
        const date = new Date(silenceItem.pubDate);
        elements.silenceTime.textContent = date.toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
        });
    }
}

// The Clerk's entry that names a new Chaplain on opening day ("Chaplain of the House of Representatives - Pursuant to ... section 208(a) ... the Chair appointed ...") is the election of an officer, not a prayer.
function isChaplainAppointment(desc) { return /^chaplain of the house of representatives\s*-|section 208\(a\)|duties of the chaplain/i.test(String(desc || '').trim()); }

function updatePrayerSection(items) {
    if (!elements.prayerLeaderTitle || !items) return;
    if (items.length === 0 && !window.__captionLive?.('prayer')) return;   // nothing from the Clerk yet; the captions may have it first

    // Search for prayer-related proceedings
    const prayerItem = items.find(item => {
        const desc = item.description.toLowerCase();
        return !isChaplainAppointment(desc) && (desc.includes('prayer') || desc.includes('chaplain'));
    });

    if (!prayerItem) {
        const live = window.__captionLive?.('prayer');
        // The Clerk reads the name aloud, so during the caption lead it is
        // already in the text that just matched. Four real wordings, taken from
        // the caption tracks of 16 Sep, 8 Sep, 10 Sep and 3 Sep 2026:
        //
        //   THE PRAYER WILL BE OFFERED BY CHAPLAIN KIBBEN.
        //   THE PRAYER WILL BE OFFERED BY CHAPLAIN GIBBONS.
        //   ...BY THE GUEST CHAPLAIN, REVEREND JOHN KELLOGG. CHRIST CHURCH,...
        //   ...BY GUEST CHAPLAIN CANTOR DOCTOR JOEL GLUCK, UNITED BROTHERS...
        //
        // So: the comma after GUEST CHAPLAIN is optional, the affiliation that
        // follows is cut off by either a period or a comma, and the House
        // Chaplain is announced by surname alone. GIBBONS and KIBBEN are the
        // same person on different days -- the captioner's own drift -- so a
        // surname is only ever shown as spoken, never matched to a roster.
        const capText = live && typeof window.__liveCaptionText === 'function'
            ? window.__liveCaptionText() : '';
        const leader = CaptionPanels.prayerLeader(capText);
        const guest = leader && leader.guest ? leader : null, house = leader && !leader.guest ? leader : null;
        if (guest || house) {
            const spoken = spokenNameCase((guest || house).name);
            // A surname the Clerk has already published is the better rendering
            // of the same person: captions say KIBBEN, the Clerk says Margaret
            // Grun Kibben. Only an exact surname match upgrades, so a drifted
            // GIBBONS stays GIBBONS rather than being "corrected" onto someone.
            const surname = (n) => n.trim().split(/\s+/).pop().toLowerCase();
            const named = (house && _lastChaplainName &&
                           surname(_lastChaplainName) === surname(spoken))
                ? _lastChaplainName : spoken;
            elements.prayerLeaderTitle.textContent = guest ? 'Guest Chaplain' : CHAMBER.chaplainTitle;
            elements.prayerLeaderName.textContent = named;
            elements.prayerLeaderDescription.textContent = '';
            elements.prayerTime.textContent = window.__captionTime?.('prayer') || '';
            if (elements.prayerLeaderWebsite) {
                elements.prayerLeaderWebsite.href = guest
                    ? 'https://chaplain.house.gov/chaplaincy/guest_chaplains.html'
                    : 'https://chaplain.house.gov/chaplaincy/index.html';
                elements.prayerLeaderWebsite.textContent = 'https://chaplain.house.gov';
            }
            return;
        }
        elements.prayerLeaderTitle.textContent = live
            ? 'Prayer under way' : 'No Prayer Information';
        elements.prayerLeaderName.textContent = '--';
        elements.prayerLeaderDescription.textContent = live
            ? ''
            : 'No prayer information available in current proceedings.';
        elements.prayerTime.textContent = window.__captionTime?.('prayer') || '';
        if (elements.prayerLeaderWebsite) {
            elements.prayerLeaderWebsite.href = 'https://chaplain.house.gov/chaplaincy/index.html';
            elements.prayerLeaderWebsite.textContent = 'https://chaplain.house.gov';
        }
        return;
    }

    const description = prayerItem.description;
    const pubDate = prayerItem.pubDate;
    const normalizedDescription = description.replace(/\s+/g, ' ').trim();

    // Extract time from pubDate
    if (pubDate) {
        const date = new Date(pubDate);
        const timeStr = date.toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
            second: '2-digit',
            timeZoneName: 'short'
        });
        elements.prayerTime.textContent = timeStr;
    }

    // Determine if it's the House Chaplain or a guest chaplain
    const isGuestChaplain = /guest|invited|offered by/i.test(normalizedDescription) &&
                           !/chaplain\s+margaret|house chaplain/i.test(normalizedDescription);

    const chaplainWebsite = isGuestChaplain
        ? 'https://chaplain.house.gov/chaplaincy/guest_chaplains.html'
        : 'https://chaplain.house.gov/chaplaincy/index.html';

    // Extract chaplain name - handle both house chaplain and guest prayer formats
    let chaplainName = 'Unknown Chaplain';
    const guestMatch = normalizedDescription.match(/(?:today'?s\s+prayer\s+was\s+)?offered\s+by\s+([^,]+)(?:,|$)/i);
    if (guestMatch) {
        chaplainName = guestMatch[1].trim();
    }

    const nameMatch = normalizedDescription.match(/chaplain\s+([^.]+)\./i);
    if (nameMatch) {
        chaplainName = nameMatch[1].trim();
    } else if (!guestMatch) {
        // Fallback to other patterns
        const fallbackMatch = normalizedDescription.match(/(?:by|led\s*by|offered\s*by):?\s*(.+?)(?:\n|,|\.|$)/i);
        if (fallbackMatch) {
            chaplainName = fallbackMatch[1].trim();
        }
    }

    // Remove trailing period if present
    chaplainName = chaplainName.replace(/\.$/, '').trim();

    // Keep the House Chaplain name in sync for the info popup (not guests)
    if (!isGuestChaplain) _lastChaplainName = chaplainName;
    InfoPopup.inline(document.getElementById('prayer-ai-body'), 'prayer', document.getElementById('prayer-ai-source'));   // names the Chaplain

    // Extract additional information - try to get meaningful description
    let additionalInfo = '';
    
    // Try to extract text between the name and the end, skipping common patterns
    const afterNameMatch = normalizedDescription.match(new RegExp(chaplainName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*,\\s*(.+)', 'i'));
    if (afterNameMatch && afterNameMatch[1]) {
        additionalInfo = afterNameMatch[1].trim();
        // Remove common prefixes like "Today's", "The", etc.
        additionalInfo = additionalInfo.replace(/^(Today's|The|A)\s+/i, '');
        // Limit length
        if (additionalInfo.length > 150) {
            additionalInfo = additionalInfo.substring(0, 150) + '...';
        }
    }

    // Update prayer section elements
    elements.prayerLeaderTitle.textContent = isGuestChaplain ? 'Guest Chaplain' : CHAMBER.chaplainTitle;
    elements.prayerLeaderName.textContent = chaplainName;
    elements.prayerLeaderDescription.textContent = additionalInfo || (isGuestChaplain ? 'Leading the House in prayer.' : 'The Chaplain intercedes for Members and asks for blessings on them as they labor to make decisions for the good of the nation.');
    if (elements.prayerLeaderWebsite) {
        elements.prayerLeaderWebsite.href = chaplainWebsite;
        elements.prayerLeaderWebsite.textContent = 'https://chaplain.house.gov';
    }

    // Handle image display
    if (isGuestChaplain) {
        elements.prayerImage.style.display = 'none';
        elements.prayerImage.removeAttribute('src');
        delete elements.prayerImage.dataset.photo;
        elements.prayerImagePlaceholder.style.display = 'flex';
    } else {
        // For House Chaplain, look up photo via Wikipedia using the name from proceedings.
        // Placeholder shows while loading; fades to photo on success; stays on failure.
        elements.prayerImage.alt = `${chaplainName}, House Chaplain`;

        // Same guard as everywhere else: this runs on every poll, and the cached
        // branch below re-applied the same URL each time, so the chaplain's
        // photograph faded out and back on a loop. setMemberPhoto keeps the
        // placeholder in step on failure, which this had to do by hand.
        const applyChaplainPhoto = (url) => {
            setMemberPhoto(elements.prayerImage, url, `${chaplainName}, House Chaplain`,
                elements.prayerImagePlaceholder);
        };

        if (_chaplainPhotoCache?.name === chaplainName) {
            applyChaplainPhoto(_chaplainPhotoCache.url);
        } else {
            elements.prayerImagePlaceholder.style.display = 'flex';
            elements.prayerImage.style.display = 'none';
            (async () => {
                try {
                    const q = encodeURIComponent(chaplainName + ' chaplain');
                    const searchRes = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}&srlimit=1&format=json&origin=*`);
                    if (!searchRes.ok) throw new Error('search failed');
                    const searchData = await searchRes.json();
                    const pageId = searchData?.query?.search?.[0]?.pageid;
                    if (!pageId) throw new Error('no article');

                    const imgRes = await fetch(`https://en.wikipedia.org/w/api.php?action=query&pageids=${pageId}&prop=pageimages&pithumbsize=400&format=json&origin=*`);
                    if (!imgRes.ok) throw new Error('image fetch failed');
                    const imgData = await imgRes.json();
                    const thumbUrl = imgData?.query?.pages?.[pageId]?.thumbnail?.source;
                    if (!thumbUrl) throw new Error('no image');

                    _chaplainPhotoCache = { name: chaplainName, url: thumbUrl };
                    if (elements.prayerImage) applyChaplainPhoto(thumbUrl);
                } catch (_e) {
                    // Photo is optional; placeholder already showing
                }
            })();
        }
    }
}

// Update pledge section with pledge leader information
function updatePledgeSection(items) {
    if (!elements.pledgeLeaderTitle || !items) return;
    if (items.length === 0 && !window.__captionLive?.('pledge')) return;   // nothing from the Clerk yet; the captions may have it first

    // Search for pledge-related proceedings
    const pledgeItem = items.find(item => {
        const desc = item.description.toLowerCase();
        return desc.includes('pledge') || desc.includes('allegiance');
    });

    if (!pledgeItem) {
        const live = window.__captionLive?.('pledge');
        // The Chair names the leader aloud, in one of two forms (15 Sep, 16 Sep, 8 Sep 2026):
        //   THE PLEDGE OF ALLEGIANCE WILL BE LED BY THE GENTLEMAN FROM SOUTH CAROLINA, MR. WILSON.
        //   THE CHAIR WILL LEAD THE HOUSE IN THE PLEDGE OF ALLEGIANCE.
        // The first is turned into the Clerk's own form ("Mr. Wilson of South Carolina") so it resolves the same way.
        const capText = live && typeof window.__liveCaptionText === 'function' ? window.__liveCaptionText() : '';
        const leader = CaptionPanels.pledgeLeader(capText);
        const led = leader && !leader.chair ? leader : null;
        if (led) {
            const named = `${spokenNameCase(led.honorific)}. ${spokenNameCase(led.surname)} of ${spokenNameCase(led.state)}`;
            elements.pledgeLeaderTitle.textContent = 'Pledge Leader';
            elements.pledgeLeaderName.textContent = named.replace(/ of .*$/, '');
            elements.pledgeTime.textContent = window.__captionTime?.('pledge') || '';
            fetchMemberPhotoFromClerkData(named);
            return;
        }
        if (leader && leader.chair) {
            elements.pledgeLeaderTitle.textContent = 'Pledge Leader';
            elements.pledgeLeaderName.textContent = 'The Chair';
            elements.pledgePartyTag.textContent = '';
            elements.pledgeLeaderDetails.textContent = '';
            elements.pledgeLeaderAdditional.textContent = '';
            elements.pledgeTime.textContent = window.__captionTime?.('pledge') || '';
            return;
        }
        elements.pledgeLeaderTitle.textContent = live
            ? 'Pledge under way' : 'No Pledge Information';
        elements.pledgeLeaderName.textContent = '--';
        elements.pledgePartyTag.textContent = '';
        elements.pledgeLeaderDetails.textContent = '';
        elements.pledgeLeaderAdditional.textContent = '';
        elements.pledgeTime.textContent = window.__captionTime?.('pledge') || '';
        return;
    }

    const description = pledgeItem.description;
    const pubDate = pledgeItem.pubDate;

    // Extract time from pubDate
    if (pubDate) {
        const date = new Date(pubDate);
        const timeStr = date.toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
            second: '2-digit',
            timeZoneName: 'short'
        });
        elements.pledgeTime.textContent = timeStr;
    }

    // Extract who is leading the pledge
    const designatedMatch = description.match(/designated\s+(.+?)\s+to\s+lead/i);
    const chairLedMatch = /the\s+chair\s+led/i.test(description);

    if (designatedMatch) {
        let leaderName = designatedMatch[1].trim();
        leaderName = leaderName.replace(/^(?:the\s+honorable|honorable|Mr\.|Ms\.|Mrs\.|Dr\.)\s+/i, '').trim();
        elements.pledgeLeaderTitle.textContent = 'Pledge Leader';
        elements.pledgeLeaderName.textContent = leaderName;
        fetchMemberPhotoFromClerkData(leaderName);
    } else if (chairLedMatch) {
        // "The Chair led"; resolve who the Chair is
        const proTemporeItem = items.find(item => {
            const d = item.description.toLowerCase();
            return d.includes('speaker pro tempore') || d.includes('designated the honorable');
        });

        if (proTemporeItem) {
            // Use the designated Speaker Pro Tempore
            const proMatch = proTemporeItem.description.match(
                /designated\s+the\s+Honorable\s+(.+?)\s+to\s+act/i
            ) || proTemporeItem.description.match(/designated\s+(.+?)\s+to\s+act/i);
            const proName = proMatch ? proMatch[1].trim() : null;
            if (proName) {
                elements.pledgeLeaderTitle.textContent = 'Pledge Leader';
                elements.pledgeLeaderName.textContent = proName;
                fetchMemberPhotoFromClerkData(proName);
                return;
            }
        }

        // No pro tempore; fall back to the elected Speaker
        elements.pledgeLeaderTitle.textContent = 'Pledge Leader';
        elements.pledgeLeaderName.textContent = 'Resolving Speaker...';
        fetchSpeakerAsChair();
    } else {
        const fallbackMatch = description.match(/(?:by|led\s*by):\s*(.+?)(?:\n|,|\.|$)/i);
        if (fallbackMatch) {
            let leaderName = fallbackMatch[1].trim().replace(/^(?:Mr\.|Ms\.|Mrs\.|Dr\.)\s+/i, '');
            elements.pledgeLeaderTitle.textContent = 'Pledge Leader';
            elements.pledgeLeaderName.textContent = leaderName;
            fetchMemberPhotoFromClerkData(leaderName);
        }
    }
}

async function updateJournalSection(items) {
    if (!elements.journalChairTitle) return;

    const journalItem = items.find(item =>
        item.description.toLowerCase().includes('approval of the journal') ||
        item.description.toLowerCase().includes('approved the journal')
    );

    if (journalItem?.pubDate) {
        const d = new Date(journalItem.pubDate);
        elements.journalTime.textContent = d.toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
        });
    }

    // Find last session date and display it
    fetchLastSessionDate();

    // Determine the Chair: pro tempore if present, else Speaker
    const proTemporeItem = items.find(item => {
        const d = item.description.toLowerCase();
        return d.includes('speaker pro tempore') || d.includes('designated the honorable');
    });

    if (proTemporeItem) {
        const proMatch = proTemporeItem.description.match(
            /designated\s+the\s+Honorable\s+(.+?)\s+to\s+act/i
        ) || proTemporeItem.description.match(/designated\s+(.+?)\s+to\s+act/i);
        const proName = proMatch ? proMatch[1].trim() : null;
        if (proName) {
            elements.journalChairTitle.textContent = 'Speaker Pro Tempore';
            elements.journalChairName.textContent = proName;
            fetchJournalChairInfo(proName);
            return;
        }
    }

    // No pro tempore; use the Speaker
    elements.journalChairTitle.textContent = CHAMBER.presidingTitle;
    elements.journalChairName.textContent = 'Resolving...';
    fetchJournalSpeakerInfo();
}

async function fetchLastSessionDate() {
    if (!elements.journalLastSessionDate) return;
    try {
        const before = proceedingsDateOverride || (() => {
            const t = new Date();
            return `${String(t.getMonth()+1).padStart(2,'0')}/${String(t.getDate()).padStart(2,'0')}/${t.getFullYear()}`;
        })();
        const res = await fetch(`https://api.evanhollander.org/house-floor/api/last-session-date?before=${encodeURIComponent(before)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const { date } = await res.json();
        if (date) {
            const d = new Date(date + 'T12:00:00');
            elements.journalLastSessionDate.textContent = fmtDateLong(d);
        }
    } catch (e) {
        console.error('fetchLastSessionDate failed:', e);
    }
}

async function fetchJournalChairInfo(name) {
    try {
        const resolved = await resolveClerkMember(name);
        if (resolved.candidates) {
            // Several members fit and the Clerk's text does not say which.
            if (elements.journalChairName) elements.journalChairName.textContent = name.replace(/^the\s+honorable\s+/i, '').trim();
            if (elements.journalPartyTag) elements.journalPartyTag.textContent = '';
            if (elements.journalChairDetails) elements.journalChairDetails.textContent = ambiguousStates(resolved.candidates);
            if (elements.journalChairAdditional) elements.journalChairAdditional.textContent = AMBIGUOUS_NOTE;
            if (elements.journalImage) { elements.journalImage.removeAttribute('src'); delete elements.journalImage.dataset.photo; elements.journalImage.style.opacity = '0'; }
            setMemberProfileLink(elements.journalChairWebsite, null);
            return;
        }
        if (resolved.match) populateJournalChair(resolved.match);
    } catch (e) {
        console.error('fetchJournalChairInfo failed:', e);
    }
}

async function fetchJournalSpeakerInfo() {
    try {
        const res = await fetch('https://api.evanhollander.org/house-floor/api/leadership');
        const data = await res.json();
        if (data.error) throw new Error(data.error);
        if (elements.journalChairName) elements.journalChairName.textContent = data.name;
        const xml = await getMemberXml();
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(xml, 'text/xml');
        const members = xmlDoc.querySelectorAll('member');
        for (const m of members) {
            if (m.querySelector('bioguideID')?.textContent.trim() === data.bioguideId) {
                populateJournalChair(memberMatchFromElement(m), data.bioguideId);
                break;
            }
        }
    } catch (e) {
        console.error('fetchJournalSpeakerInfo failed:', e);
        if (elements.journalChairName) elements.journalChairName.textContent = CHAMBER.presidingTitle;
    }
}

function populateJournalChair(match, bioguideIdOverride) {
    const bioguideId = bioguideIdOverride || match.bioguideId || '';
    const { firstName, lastName, party, state, district, town } = match;

    if (elements.journalChairName) elements.journalChairName.textContent = `${firstName} ${lastName}`;
    if (elements.journalPartyTag) {
        elements.journalPartyTag.textContent = party;
        elements.journalPartyTag.className = 'journal-party-tag ' +
            (party === 'R' ? 'republican' : party === 'D' ? 'democrat' : 'independent');
    }
    if (elements.journalChairDetails) elements.journalChairDetails.textContent = `${state}-${normalizeDistrict(district)}`;
    if (elements.journalChairAdditional) elements.journalChairAdditional.textContent = town ? `from ${town}, ${state}` : '';

    if (bioguideId) {
        const photoUrl = buildBioguidePhotoUrl(bioguideId);
        const profileUrl = buildCongressProfileUrl(bioguideId);
        setMemberPhoto(elements.journalImage, photoUrl, `${firstName} ${lastName}`);
        setMemberProfileLink(elements.journalChairWebsite, profileUrl);
    }
}

async function fetchSpeakerAsChair() {
    try {
        const response = await fetch('https://api.evanhollander.org/house-floor/api/leadership');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (data.error) throw new Error(data.error);

        const { bioguideId, name } = data;
        if (elements.pledgeLeaderName) elements.pledgeLeaderName.textContent = name;

        // Fetch member details from member-data XML for party/district/etc
        const xml = await getMemberXml();
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(xml, 'text/xml');
        const members = xmlDoc.querySelectorAll('member');
        let match = null;
        for (const m of members) {
            if (m.querySelector('bioguideID')?.textContent.trim() === bioguideId) {
                match = m; break;
            }
        }

        if (match) {
            const party = match.querySelector('party')?.textContent.trim() || '';
            const state = match.querySelector('state')?.getAttribute('postal-code') || '';
            const district = match.querySelector('district')?.textContent.trim() || '';
            const town = match.querySelector('townname')?.textContent.trim() || '';
            if (elements.pledgePartyTag) {
                elements.pledgePartyTag.textContent = party;
                elements.pledgePartyTag.className = 'pledge-party-tag ' +
                    (party === 'R' ? 'republican' : party === 'D' ? 'democrat' : 'independent');
            }
            if (elements.pledgeLeaderDetails) elements.pledgeLeaderDetails.textContent = `${state}-${normalizeDistrict(district)}`;
            if (elements.pledgeLeaderAdditional) elements.pledgeLeaderAdditional.textContent = town ? `from ${town}, ${state}` : '';
        }

        // Photo from BioGuide
        const photoUrl = buildBioguidePhotoUrl(bioguideId);
        setMemberPhoto(elements.pledgeImage, photoUrl, name || CHAMBER.presidingTitle);
        const profileUrl = buildCongressProfileUrl(bioguideId);
        setMemberProfileLink(elements.pledgeLeaderWebsite, profileUrl);
    } catch (error) {
        console.error('fetchSpeakerAsChair failed:', error);
        if (elements.pledgeLeaderName) elements.pledgeLeaderName.textContent = CHAMBER.presidingTitle;
    }
}

async function fetchSpeakerMemberInfo(leaderName) {
    try {
        const normalizedName = leaderName.replace(/\s+/g, ' ').trim();
        if (!normalizedName) return;

        const resolved = await resolveClerkMember(normalizedName);
        if (resolved.candidates) {
            elements.speakerMemberName.textContent = normalizedName;
            elements.speakerMemberDetails.textContent = ambiguousStates(resolved.candidates);
            elements.speakerMemberAdditional.textContent = AMBIGUOUS_NOTE;
            elements.speakerPartyTag.textContent = '';
            setMemberProfileLink(elements.speakerMemberWebsite, null);
            if (elements.speakerImage) {
                elements.speakerImage.removeAttribute('src');
                delete elements.speakerImage.dataset.photo;
                elements.speakerImage.style.opacity = '0';
            }
            return;
        }
        const match = resolved.match;
        if (!match || !match.bioguideId) return;

        elements.speakerMemberName.textContent = match.fullName;
        elements.speakerMemberDetails.textContent = `${match.state}-${normalizeDistrict(match.district)}`;
        elements.speakerPartyTag.textContent = match.party || '';
        elements.speakerPartyTag.className = 'pledge-party-tag';
        if (match.party === 'R') elements.speakerPartyTag.classList.add('republican');
        else if (match.party === 'D') elements.speakerPartyTag.classList.add('democrat');
        else elements.speakerPartyTag.classList.add('independent');
        elements.speakerMemberAdditional.textContent = match.town ? `from ${match.town}, ${match.state}` : '';
        const websiteUrl = buildCongressProfileUrl(match.bioguideId);
        setMemberProfileLink(elements.speakerMemberWebsite, websiteUrl);
const photoUrl = buildBioguidePhotoUrl(match.bioguideId);
        setMemberPhoto(elements.speakerImage, photoUrl, match.fullName || 'Speaker Pro Tempore');
    } catch (error) {
        console.error('Failed to resolve speaker pro tempore member:', error);
    }
}

function updateSpeakerSection(items) {
    if (!elements.speakerMemberTitle || !items) return;
    if (items.length === 0 && !window.__captionLive?.('speaker')) return;   // nothing from the Clerk yet; the captions may have it first

    const speakerItem = items.find(item => {
        const desc = item.description.toLowerCase();
        return desc.includes('speaker pro tempore') || desc.includes('speaker designated');
    });

    if (!speakerItem) {
        // Captions revealed this section ahead of the feed. Saying there is no
        // information would be false: it has been announced on the floor, the
        // Clerk simply has not published it yet.
        // The Clerk READS THE NAME ALOUD -- "I hereby appoint the Honorable
        // <name> to act as Speaker pro tempore" -- so during the caption lead
        // the name is already in the text we matched on. Saying "no
        // information" while holding the name would be a worse answer than the
        // feed's, not an earlier one. Same extraction the published path uses
        // below; captions arrive upper-case, so the name is normalised for
        // display and for the roster lookup.
        const capLive = window.__captionLive?.('speaker');
        const capText = capLive && typeof window.__liveCaptionText === 'function'
            ? window.__liveCaptionText() : '';
        const capName = CaptionPanels.speakerProTem(capText);
        if (capName) {
            const named = spokenNameCase(capName);
            elements.speakerMemberTitle.textContent = 'Speaker Pro Tempore';
            elements.speakerMemberName.textContent = named;
            elements.speakerPartyTag.textContent = '';
            elements.speakerTime.textContent = window.__captionTime?.('speaker') || '';
            fetchSpeakerMemberInfo(named);
            return;
        }
        elements.speakerMemberTitle.textContent = capLive
            ? 'Speaker Pro Tempore' : 'No Speaker Pro Tempore Information';
        elements.speakerMemberName.textContent = '--';
        elements.speakerPartyTag.textContent = '';
        elements.speakerMemberDetails.textContent = '';
        elements.speakerMemberAdditional.textContent = '';
        elements.speakerMemberDescription.textContent = '';
        elements.speakerTime.textContent = window.__captionTime?.('speaker') || '';
        return;
    }

    const description = speakerItem.description;
    const pubDate = speakerItem.pubDate;

    if (pubDate) {
        const date = new Date(pubDate);
        const timeStr = date.toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
            second: '2-digit',
            timeZoneName: 'short'
        });
        elements.speakerTime.textContent = timeStr;
    }

    let leaderName = 'Unknown Speaker';
    const match = description.match(/designated\s+the\s+Honorable\s+(.+?)\s+to\s+act\s+as\s+Speaker pro tempore/i)
        || description.match(/designated\s+(.+?)\s+to\s+act\s+as\s+Speaker pro tempore/i)
        || description.match(/honorable\s+(.+?)\s+to\s+act\s+as\s+Speaker pro tempore/i);
    if (match) {
        leaderName = match[1].trim();
    }

    elements.speakerMemberTitle.textContent = 'Speaker Pro Tempore';
    elements.speakerMemberName.textContent = leaderName;

    fetchSpeakerMemberInfo(leaderName);
}

// The two kinds of privilege under Rule IX. They share a panel because they share
// the only thing that is hard to work out—which member rose—and the Clerk
// writes that identically for both: "Mr. Massie rose to..." and "Mr. Green (TX)
// rose to...". What differs is not just wording, which is why this is a
// descriptor rather than a find-and-replace:
//
//   personal; clause 1(b), about the member's own reputation or conduct. The
//     Chair recognises them, usually for an hour, and that is the whole of it.
//     No measure, no vote, nothing to dispose of.
//
//   house; clause 1(a), about the rights of the House itself, and it arrives
//     WITH a resolution: "rose to a question of the privileges of the House and
//     offered the resolution", then "Considered as privileged matter. H. Res.
//     1486", then a vote on tabling or agreeing to it. This is how censure and
//     impeachment reach the floor; H. Res. 1486 on 2026-09-15 was an
//     impeachment resolution, tabled 232-147.
//
// So the House kind has a resolution row the personal kind never fills.
const PRIVILEGE_KINDS = {
    personal: {
        mode: 'privilege',
        help: 'personal-privilege',
        tag: 'POINT OF PERSONAL PRIVILEGE',
        match: /^POINT\s+OF\s+PERSONAL\s+PRIVILEGE\b/i,
        empty: 'A Member has risen to a point of personal privilege.',
        pills: ['Interrupts pending business'],
    },
    house: {
        mode: 'house-privilege',
        help: 'privileges-of-the-house',
        tag: 'QUESTION OF THE PRIVILEGES OF THE HOUSE',
        match: /^QUESTION\s+OF\s+THE\s+PRIVILEGES\s+OF\s+THE\s+HOUSE\b/i,
        empty: 'A Member has risen to a question of the privileges of the House.',
        pills: ['Privileged resolution', 'Takes precedence over pending business'],
    },
};

// The resolution a question of the privileges of the House was offered on, and
// what became of it. Both live in LATER items than the one that announces it;
// "Considered as privileged matter. H. Res. 1486; <title>" and then a motion to
// table or a vote on agreeing to it. The feed is newest-first, so later in time
// is earlier in the array.
function findPrivilegeResolution(items, i) {
    const out = { id: null, url: null, title: null, outcome: null };
    for (let j = i - 1; j >= 0 && j >= i - 12; j--) {
        const d = decodeHtml(items[j].description || '');
        if (!out.id && /privileged matter/i.test(d)) {
            const link = d.match(/href="(https?:\/\/www\.congress\.gov\/bill\/[^"]+)"/i);
            const label = d.match(/>\s*(H\.\s?(?:J\.\s?)?(?:Con\.\s?)?Res\.\s*\d+)\s*</i);
            const title = d.match(/—\s*"?<b>(.*?)<\/b>/i) || d.match(/—\s*"([^"]{8,200})"/);
            if (link) out.url = link[1];
            if (label) out.id = label[1].replace(/\s+/g, ' ').trim();
            if (title) out.title = title[1].replace(/<[^>]+>/g, '').trim();
        }
        // Tabling kills it; agreeing to it adopts it. Either ends the question.
        if (!out.outcome) {
            const tally = d.match(/(\d[\d,]*)\s*[-–‒]\s*(\d[\d,]*)/);
            const n = tally ? `${tally[1].replace(/,/g, '')}-${tally[2].replace(/,/g, '')}` : null;
            if (/on motion to table/i.test(d) && /agreed to/i.test(d)) out.outcome = n ? `Tabled ${n}` : 'Tabled';
            else if (/on agreeing to the resolution/i.test(d) && /agreed to/i.test(d)) out.outcome = n ? `Agreed to ${n}` : 'Agreed to';
            else if (/on agreeing to the resolution/i.test(d) && /(failed|not agreed to|rejected)/i.test(d)) out.outcome = n ? `Rejected ${n}` : 'Rejected';
        }
        if (out.id && out.outcome) break;
    }
    return out;
}

// "POINT OF PERSONAL PRIVILEGE - Mr. Massie rose to a point of personal privilege.
// The Chair announced that it was made aware of the basis ... and recognized Mr.
// Massie to proceed for one hour on his point of personal privilege."
//
// The Clerk names the member outright here, which the captions never do; the
// chair recognises them as the gentleman from their state, one of however many.
// So this is the one mode where the section can show a face without inferring it
// from the speech.
// A Member's notice that they will offer a privileged resolution: the Clerk's "NOTIFICATION OF INTENT TO OFFER RESOLUTION - Mr. Massie notified the House
// of his intent to offer a privileged resolution ...". Its own panel and its own wording; the Member is named in the sentence, so the card is drawn as the
// privilege panel's is.
function updatePrivilegeNoticeSection(item) {
    if (!item || !elements.privilegeNoticeSection) return;
    if (item.pubDate && elements.privilegeNoticeTime) {
        elements.privilegeNoticeTime.textContent = new Date(item.pubDate).toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
        });
    }
    const desc = decodeHtml(item.description).replace(/<[^>]+>/g, '').replace(/^NOTIFICATION OF INTENT (?:TO|OF) OFFER[A-Z ]*?\s*[-–—]\s*/i, '').trim();
    // the Clerk's sentence names the rule it rests on ("pursuant to clause 2(a)(1) of rule IX"): that citation opens the rule (lib/rule-modal.js)
    if (elements.privilegeNoticeDescription) elements.privilegeNoticeDescription.innerHTML = globalThis.RuleModal ? globalThis.RuleModal.linkify(escapeHtml(desc)) : escapeHtml(desc);
    const who = desc.match(/^(?:Mr|Mrs|Ms|Miss|Dr)\.?\s+(.+?)\s+notified\b/i);
    const raw = who ? who[1].trim() : '';
    const paren = raw.match(/^(.*?)\s*\(([A-Z]{2})\)$/);
    const ofState = raw.match(/^(.*?)\s+of\s+(.+)$/i);
    const surname = (paren ? paren[1] : ofState ? ofState[1] : raw).trim();
    const stateName = paren ? (POSTAL_TO_STATE_NAME[paren[2]] || '') : ofState ? ofState[2].trim() : '';
    if (raw && elements.privilegeNoticeMemberName) elements.privilegeNoticeMemberName.textContent = raw;
    if (elements.privilegeNoticeCard) elements.privilegeNoticeCard.hidden = !raw;
    if (surname) fetchPrivilegeMemberInfo(surname, stateName, 'privilegeNotice');
}

function updatePrivilegeSection(ppItem, kind, items, index) {
    if (!ppItem) return;
    const k = kind || PRIVILEGE_KINDS.personal;

    if (elements.privilegeTagText) elements.privilegeTagText.textContent = k.tag;
    // The (?) explains whichever kind this is, and is drawn once that explanation exists (or in ?fixtures).
    // The explanation of whichever kind this is sits in the panel itself, under the Clerk's words.
    InfoPopup.inline(document.getElementById('privilege-ai-body'), k.help, document.getElementById('privilege-ai-source'));
    if (elements.privilegeSection) elements.privilegeSection.classList.toggle('is-house', k.mode === 'house-privilege');
    if (elements.privilegePills) {
        elements.privilegePills.innerHTML = k.pills
            .map((t) => `<span class="privilege-pill">${escapeHtml(t)}</span>`).join('');
    }

    if (ppItem.pubDate && elements.privilegeTime) {
        elements.privilegeTime.textContent = new Date(ppItem.pubDate).toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
        });
    }

    const desc = decodeHtml(ppItem.description)
        .replace(/^(?:POINT OF PERSONAL PRIVILEGE|QUESTION OF THE PRIVILEGES OF THE HOUSE)\s*[-–—]\s*/i, '')
        .replace(/<[^>]+>/g, '')
        .trim();
    if (elements.privilegeDescription) elements.privilegeDescription.textContent = desc;

    // The Chair sets the time when it recognises; one hour here, but it is stated
    // in the text rather than fixed, so read it instead of asserting it.
    const forTime = desc.match(/to\s+proceed\s+for\s+([^.,]+?)\s+on\s+(?:his|her|their)\s+point/i);
    if (forTime && elements.privilegePills) {
        elements.privilegePills.insertAdjacentHTML('afterbegin',
            `<span class="privilege-pill">Recognized for ${escapeHtml(forTime[1].trim())}</span>`);
    }

    // Only the House kind has a resolution, and only when the Clerk has posted it.
    const res = (k.mode === 'house-privilege' && items) ? findPrivilegeResolution(items, index) : null;
    if (elements.privilegeResolution) {
        const show = !!(res && res.id);
        elements.privilegeResolution.hidden = !show;
        if (show) {
            elements.privilegeResolutionId.textContent = res.id;
            elements.privilegeResolutionId.href = res.url || '#';
            elements.privilegeResolutionTitle.textContent = res.title || '';
            elements.privilegeResolutionTitle.hidden = !res.title;
            elements.privilegeResolutionOutcome.textContent = res.outcome || '';
            elements.privilegeResolutionOutcome.hidden = !res.outcome;
        }
    }

    // Surname, plus the "of <State>" the Clerk adds when the surname alone would
    // be ambiguous ("Mr. Scott of Virginia rose...").
    const who = desc.match(/^(?:Mr|Mrs|Ms|Miss|Dr)\.?\s+(.+?)\s+rose\b/i);
    const raw = who ? who[1].trim() : '';
    // Two spellings of the same thing: "Mr. Scott of Virginia" and "Mr. Green (TX)".
    // The Clerk uses the parenthesis on the privileges-of-the-House heading.
    const paren = raw.match(/^(.*?)\s*\(([A-Z]{2})\)$/);
    const ofState = raw.match(/^(.*?)\s+of\s+(.+)$/i);
    const surname = (paren ? paren[1] : ofState ? ofState[1] : raw).trim();
    const stateName = paren ? (POSTAL_TO_STATE_NAME[paren[2]] || '')
        : ofState ? ofState[2].trim() : '';

    // The Clerk's own wording stands until the roster lookup confirms a single
    // member; it never gets replaced by a guess.
    // Reveal the card only once the Clerk's sentence has actually yielded a name.
    // Before that the panel is one true sentence, not a silhouette and two dashes.
    if (raw && elements.privilegeMemberName) elements.privilegeMemberName.textContent = raw;
    if (elements.privilegeCard) elements.privilegeCard.hidden = !raw;
    if (surname) fetchPrivilegeMemberInfo(surname, stateName);
}

// The member card of the privilege panel ('privilege') or of the notice panel ('privilegeNotice'), by the prefix of their `elements` keys.
const privilegeCard = (prefix) => ({ name: elements[`${prefix}MemberName`], details: elements[`${prefix}MemberDetails`], party: elements[`${prefix}PartyTag`], additional: elements[`${prefix}MemberAdditional`], website: elements[`${prefix}MemberWebsite`], image: elements[`${prefix}Image`] });

async function fetchPrivilegeMemberInfo(surname, stateName, prefix = 'privilege') {
    const t = privilegeCard(prefix);
    try {
        const state = stateName ? (STATE_NAME_TO_ABBR[stateName] || '') : '';
        const xmlDoc = parseMemberDataXml(await getMemberDataXml());

        // Exact surname only, and only if it lands on exactly one member. A
        // near-match would put the wrong person's face on the screen, which is
        // worse than showing no face at all; so ambiguity leaves the card blank
        // rather than picking a favourite.
        const hits = [];
        for (const member of xmlDoc.querySelectorAll('member')) {
            const lastNameEl = member.querySelector('lastname');
            const firstNameEl = member.querySelector('firstname');
            const bioguideEl = member.querySelector('bioguideID');
            if (!lastNameEl || !firstNameEl || !bioguideEl) continue;
            if (lastNameEl.textContent.trim().toLowerCase() !== surname.toLowerCase()) continue;

            const stateEl = member.querySelector('state');
            const memberState = stateEl ? (stateEl.getAttribute('postal-code') || '').toUpperCase() : '';
            if (state && memberState !== state) continue;

            const partyEl = member.querySelector('party');
            const districtEl = member.querySelector('district');
            const townEl = member.querySelector('townname');
            hits.push({
                fullName: `${firstNameEl.textContent.trim()} ${lastNameEl.textContent.trim()}`,
                bioguideId: bioguideEl.textContent.trim(),
                party: partyEl ? partyEl.textContent.trim() : '',
                district: districtEl ? districtEl.textContent.trim() : '',
                state: memberState,
                town: townEl ? townEl.textContent.trim() : ''
            });
        }

        if (hits.length !== 1) return;
        const m = hits[0];

        if (t.name) t.name.textContent = m.fullName;
        if (t.details) {
            t.details.textContent = `${m.state}-${normalizeDistrict(m.district)}`;
        }
        if (t.party) {
            t.party.textContent = m.party || '';
            t.party.className = 'privilege-party-tag';
            if (m.party === 'R') t.party.classList.add('republican');
            else if (m.party === 'D') t.party.classList.add('democrat');
            else t.party.classList.add('independent');
        }
        if (t.additional) {
            t.additional.textContent = m.town ? `from ${m.town}, ${m.state}` : '';
        }
        setMemberProfileLink(t.website, buildCongressProfileUrl(m.bioguideId));
        if (t.website) t.website.hidden = false;

        setMemberPhoto(t.image, buildBioguidePhotoUrl(m.bioguideId), m.fullName);
    } catch (e) {
        console.error('fetchPrivilegeMemberInfo error:', e);
    }
}

function updateCommitteeChairSection(items) {
    if (!elements.committeeChairMemberTitle || !items || items.length === 0) return;

    const chairItem = items.find(i => {
        const d = i.description.toLowerCase();
        return d.includes('act as chairman of the committee') || d.includes('act as chair of the committee');
    });

    if (!chairItem) return;

    if (chairItem.pubDate && elements.committeeChairTime) {
        elements.committeeChairTime.textContent = new Date(chairItem.pubDate).toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
        });
    }

    const nameMatch = chairItem.description.match(/designated\s+the\s+Honorable\s+(.+?)\s+to\s+act\s+as\s+Chair(?:man)?\s+of\s+the\s+Committee/i)
        || chairItem.description.match(/Honorable\s+(.+?)\s+to\s+act\s+as\s+Chair(?:man)?\s+of\s+the\s+Committee/i);
    const memberName = nameMatch ? nameMatch[1].trim() : null;

    if (memberName) {
        elements.committeeChairMemberName.textContent = memberName;
        fetchCommitteeChairMemberInfo(memberName);
    }
}

async function fetchCommitteeChairMemberInfo(leaderName) {
    try {
        const normalizedName = leaderName.replace(/\s+/g, ' ').trim();
        if (!normalizedName) return;

        const resolved = await resolveClerkMember(normalizedName);
        if (resolved.candidates) {
            elements.committeeChairMemberName.textContent = normalizedName;
            elements.committeeChairMemberDetails.textContent = ambiguousStates(resolved.candidates);
            elements.committeeChairMemberAdditional.textContent = AMBIGUOUS_NOTE;
            if (elements.committeeChairPartyTag) elements.committeeChairPartyTag.textContent = '';
            setMemberProfileLink(elements.committeeChairMemberWebsite, null);
            if (elements.committeeChairImage) {
                elements.committeeChairImage.removeAttribute('src');
                delete elements.committeeChairImage.dataset.photo;
                elements.committeeChairImage.style.opacity = '0';
            }
            return;
        }
        const bestMatch = resolved.match;
        if (!bestMatch) return;

        elements.committeeChairMemberName.textContent = bestMatch.fullName;
        elements.committeeChairMemberDetails.textContent = `${bestMatch.state}-${normalizeDistrict(bestMatch.district)}`;
        if (elements.committeeChairPartyTag) {
            elements.committeeChairPartyTag.textContent = bestMatch.party || '';
            elements.committeeChairPartyTag.className = 'committee-chair-party-tag';
            if (bestMatch.party === 'R') elements.committeeChairPartyTag.classList.add('republican');
            else if (bestMatch.party === 'D') elements.committeeChairPartyTag.classList.add('democrat');
            else elements.committeeChairPartyTag.classList.add('independent');
        }
        elements.committeeChairMemberAdditional.textContent = bestMatch.town ? `from ${bestMatch.town}, ${bestMatch.state}` : '';
        setMemberProfileLink(elements.committeeChairMemberWebsite, buildCongressProfileUrl(bestMatch.bioguideId));
        const photoUrl = buildBioguidePhotoUrl(bestMatch.bioguideId);
        setMemberPhoto(elements.committeeChairImage, photoUrl, bestMatch.fullName || 'Committee Chair');
    } catch (e) {
        console.error('fetchCommitteeChairMemberInfo error:', e);
    }
}

const ORDINAL_TO_NUM = {
    first:1,second:2,third:3,fourth:4,fifth:5,sixth:6,seventh:7,eighth:8,ninth:9,tenth:10,
    eleventh:11,twelfth:12,thirteenth:13,fourteenth:14,fifteenth:15,sixteenth:16,
    seventeenth:17,eighteenth:18,nineteenth:19,twentieth:20,
    'twenty-first':21,'twenty-second':22,'twenty-third':23,'twenty-fourth':24,'twenty-fifth':25,
    'twenty-sixth':26,'twenty-seventh':27,'twenty-eighth':28,'twenty-ninth':29,'thirtieth':30,
    'thirty-first':31,'thirty-second':32,'thirty-third':33,'thirty-fourth':34,'thirty-fifth':35,
    'thirty-sixth':36,'thirty-seventh':37,'thirty-eighth':38,'thirty-ninth':39,'fortieth':40,
    'forty-first':41,'forty-second':42,'forty-third':43,'forty-fourth':44,'forty-fifth':45,
    'forty-sixth':46,'forty-seventh':47,'forty-eighth':48,'forty-ninth':49,'fiftieth':50,
    'fifty-first':51,'fifty-second':52,'fifty-third':53,
};

const STATE_NAME_TO_ABBR = {
    'Alabama':'AL','Alaska':'AK','Arizona':'AZ','Arkansas':'AR','California':'CA',
    'Colorado':'CO','Connecticut':'CT','Delaware':'DE','Florida':'FL','Georgia':'GA',
    'Hawaii':'HI','Idaho':'ID','Illinois':'IL','Indiana':'IN','Iowa':'IA','Kansas':'KS',
    'Kentucky':'KY','Louisiana':'LA','Maine':'ME','Maryland':'MD','Massachusetts':'MA',
    'Michigan':'MI','Minnesota':'MN','Mississippi':'MS','Missouri':'MO','Montana':'MT',
    'Nebraska':'NE','Nevada':'NV','New Hampshire':'NH','New Jersey':'NJ','New Mexico':'NM',
    'New York':'NY','North Carolina':'NC','North Dakota':'ND','Ohio':'OH','Oklahoma':'OK',
    'Oregon':'OR','Pennsylvania':'PA','Rhode Island':'RI','South Carolina':'SC',
    'South Dakota':'SD','Tennessee':'TN','Texas':'TX','Utah':'UT','Vermont':'VT',
    'Virginia':'VA','Washington':'WA','West Virginia':'WV','Wisconsin':'WI','Wyoming':'WY',
    'District of Columbia':'DC','Puerto Rico':'PR','Guam':'GU','Virgin Islands':'VI',
    'American Samoa':'AS','Northern Mariana Islands':'MP',
};

// "Mr. Green (TX)"; the Clerk abbreviates on the privileges-of-the-House
// heading where it writes "of Virginia" elsewhere. Inverted from the table above
// so the two can never disagree.
const POSTAL_TO_STATE_NAME = Object.fromEntries(
    Object.entries(STATE_NAME_TO_ABBR).map(([name, postal]) => [postal, name.toUpperCase()]));

function normalizeDistrict(district) {
    if (!district) return '';
    if (/^at\s+large$/i.test(district.trim())) return 'AL';
    const num = district.trim().replace(/^(\d+)(?:st|nd|rd|th)$/i, '$1');
    return /^\d+$/.test(num) ? num.padStart(2, '0') : num;
}

function formatOathDistrict(districtText) {
    // "Eleventh District, State of New Jersey" → "NJ-11"
    // "At Large District, State of Wyoming" → "WY-AL"
    const stateMatch = districtText.match(/State\s+of\s+(.+)$/i);
    const stateAbbr = stateMatch ? (STATE_NAME_TO_ABBR[stateMatch[1].trim()] || stateMatch[1].trim()) : '';

    const ordinalMatch = districtText.match(/^([\w-]+)\s+District/i);
    let districtNum = '';
    if (ordinalMatch) {
        const word = ordinalMatch[1].toLowerCase();
        if (word === 'at' || word === 'at large') {
            districtNum = 'AL';
        } else {
            const n = ORDINAL_TO_NUM[word] ? String(ORDINAL_TO_NUM[word]) : ordinalMatch[1];
            districtNum = /^\d+$/.test(n) ? n.padStart(2, '0') : n;
        }
    }

    return stateAbbr && districtNum ? `${stateAbbr}-${districtNum}` : districtText;
}

// Update oath section with member information
function updateOathSection(items) {
    if (!elements.oathMemberTitle || !items || items.length === 0) return;

    const oathItem = items.find(i => /^OATH OF OFFICE\b/i.test(i.description.trim()));
    if (!oathItem) return;

    const description = oathItem.description;

    if (oathItem.pubDate && elements.oathTime) {
        elements.oathTime.textContent = new Date(oathItem.pubDate).toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
        });
    }

    // "OATH OF OFFICE - Representative-elect Jane Smith, Eleventh District, State of New Jersey, presented herself..."
    const afterDash = description.replace(/^OATH\s+OF\s+OFFICE\s*[-–]\s*/i, '').trim();

    const singleMatch = afterDash.match(/^(?:Representative|Delegate|Resident\s+Commissioner)-elect\s+([^,]+),/i);
    let memberName = '';
    let districtFormatted = '';
    let oathStateName = '';

    if (singleMatch) {
        memberName = singleMatch[1].trim();
        const afterName = afterDash.slice(singleMatch[0].length);
        const districtMatch = afterName.match(/^([^,]+(?:,\s*State\s+of\s+[^,]+)?)(?:,\s*presented|,\s*[a-z]|$)/i);
        if (districtMatch) {
            districtFormatted = formatOathDistrict(districtMatch[1].trim());
            oathStateName = (districtMatch[1].match(/State\s+of\s+([A-Za-z ]+)/i) || [])[1] || '';
        }
    }

    elements.oathMemberTitle.textContent = 'Representative-elect';
    elements.oathMemberName.textContent = memberName || '--';
    elements.oathMemberDescription.textContent = districtFormatted || '';

    if (elements.oathImage) {
        elements.oathImage.style.display = 'block';
        elements.oathImage.style.opacity = '0';
        elements.oathImage.removeAttribute('src');
        delete elements.oathImage.dataset.photo;
    }
    if (memberName) {
        (async () => {
            try {
                // The name and the state the Clerk gave. A new member is often not
                // the only one of their surname, and the surname alone used to
                // take the first of them.
                const resolved = await resolveClerkMember(oathStateName ? `${memberName} of ${oathStateName.trim()}` : memberName);
                if (resolved.match && elements.oathImage) {
                    setMemberPhoto(elements.oathImage, buildBioguidePhotoUrl(resolved.match.bioguideId), memberName);
                }
            } catch (_e) { /* photo is optional */ }
        })();
    }
}

// Update message section
function updateMessageSection(items) {
    if (!elements.messageFromLine || !items || items.length === 0) return;

    const msgItem = items.find(i =>
        i.description.toLowerCase().startsWith('the house received a message from')
    );
    if (!msgItem) return;

    const raw = msgItem.description;
    const firstPeriod = raw.indexOf('.');
    const fromLine = firstPeriod > -1 ? raw.slice(0, firstPeriod + 1) : raw;
    const body = firstPeriod > -1 ? raw.slice(firstPeriod + 1).trim() : '';

    elements.messageFromLine.textContent = decodeHtml(fromLine);
    elements.messageBody.textContent = decodeHtml(body);

    if (msgItem.pubDate && elements.messageTime) {
        elements.messageTime.textContent = new Date(msgItem.pubDate).toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
        });
    }
}

// Update cert-election section
function updateCertElectionSection(items) {
    const item = items.find(i => /^CERTIFICATION OF ELECTION\b/i.test(i.description.trim()));
    if (!item) return;
    if (elements.certElectionText) {
        elements.certElectionText.textContent = decodeHtml(item.description);
    }
}

// Update cert-electoral section
// The Clerk logs the count twice: "CERTIFICATION OF ELECTORAL VOTES - Beginning with the state of Alabama, the
// tellers proceeded with announcing the results..." when it starts, and "At the conclusion of counting the
// Electoral ballots, the Vice President reported ... the votes would be recorded as follows: ..." when it ends
// (prefixed with the label in 2021, bare in 2025). Until the second is there the count is in progress, so the
// badge says so and is amber; once it is there, the totals replace the opening line and the badge is green.
const ELECTORAL_CONCLUDED_RE = /\bat the conclusion of counting the electoral ballots\b/i;
function updateCertElectoralSection(items) {
    const item = items.find(i => /^CERTIFICATION OF ELECTORAL VOTES\b/i.test(i.description.trim()));
    if (!item) return;
    const newer = items.slice(0, items.indexOf(item) + 1);
    const done = newer.find(i => ELECTORAL_CONCLUDED_RE.test(i.description));
    if (elements.certElectoralText) {
        elements.certElectoralText.textContent = decodeHtml((done || item).description);
    }
    const badge = document.getElementById('cert-electoral-badge');
    const label = document.getElementById('cert-electoral-label');
    if (badge) badge.classList.toggle('is-counting', !done);
    if (label) label.textContent = done ? 'ELECTORAL VOTES CERTIFIED' : 'ELECTORAL VOTES BEING COUNTED';
}

// Update sine die section
function updateSineDieSection(items) {
    if (!items || items.length === 0) return;
    const latest = items[0].description;
    if (elements.sineDieDescriptionLine) {
        elements.sineDieDescriptionLine.textContent = decodeHtml(latest) || 'The House stands adjourned sine die.';
    }
    if (items[0].pubDate && elements.sineDieTime) {
        elements.sineDieTime.textContent = new Date(items[0].pubDate).toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
        });
    }
}

// Update new session section
function updateNewSessionSection(items) {
    const item = items.find(i => {
        const d = i.description.toLowerCase();
        return d.includes('20th amendment') && (d.includes('convened') || d.includes('new legislative day'));
    });
    if (!item) return;
    if (elements.newSessionDescriptionLine) {
        elements.newSessionDescriptionLine.textContent = decodeHtml(item.description);
    }
}

// Update admin oath section
function updateAdminOathSection(items) {
    const item = items.find(i => /^ADMINISTRATION OF THE OATH OF OFFICE\b/i.test(i.description.trim()));
    if (!item) return;

    const afterDash = item.description.replace(/^ADMINISTRATION OF THE OATH OF OFFICE\s*[-–]\s*/i, '').trim();
    const lower = afterDash.toLowerCase();

    let administeredBy = 'The Speaker';
    let recipients = afterDash.replace(/\.$/, '').trim();

    if (lower.includes('dean of the house')) {
        administeredBy = CHAMBER.dean;
        recipients = 'Speaker-elect';
    } else if (lower.includes('members-elect')) {
        administeredBy = 'The Speaker';
        // Try to extract congress number e.g. "119th Congress"
        const congressMatch = afterDash.match(/(\d+(?:st|nd|rd|th)\s+Congress)/i);
        recipients = congressMatch ? `Members-elect of the ${congressMatch[1]}` : 'Members-elect';
    } else if (lower.includes('officers')) {
        administeredBy = 'The Speaker';
        recipients = CHAMBER.officers;
    } else {
        administeredBy = 'The Speaker';
        const periodIdx = afterDash.indexOf('.');
        recipients = (periodIdx > -1 ? afterDash.slice(0, periodIdx) : afterDash).trim();
    }

    if (elements.adminOathAdministeredBy) elements.adminOathAdministeredBy.textContent = administeredBy;
    if (elements.adminOathRecipients) elements.adminOathRecipients.textContent = recipients;
}

// Update joint session section
function updateJointSessionSection(items) {
    const item = items.find(i => /^JOINT SESSION\b/i.test(i.description.trim()));
    if (!item) return;

    // Strip label prefix: "JOINT SESSION CALLED TO ORDER - " or "JOINT SESSION - "
    const stripped = decodeHtml(item.description.replace(/^JOINT SESSION\s*(?:CALLED TO ORDER\s*)?[-–]\s*/i, '').trim());

    if (elements.jointSessionDescriptionLine) {
        elements.jointSessionDescriptionLine.textContent = stripped || 'The House and Senate have convened in Joint Session.';
    }

    if (elements.jointSessionPresidingLine) {
        if (stripped.toLowerCase().includes('vice president')) {
            elements.jointSessionPresidingLine.textContent = 'Presided over by the Vice President';
        } else {
            elements.jointSessionPresidingLine.textContent = '';
        }
    }
}

// Update joint meeting section
function updateJointMeetingSection(items) {
    const item = items.find(i => /^JOINT MEETING\b/i.test(i.description.trim()) && !/DISSOLVED/i.test(i.description));
    if (!item) return;
    const stripped = decodeHtml(item.description.replace(/^JOINT MEETING\s*[-–]\s*/i, '').trim());
    if (elements.jointMeetingDescriptionLine) {
        elements.jointMeetingDescriptionLine.textContent = stripped || 'The House convened in Joint Meeting with the Senate.';
    }
}

// Update tellers section
function updateTellersSection(items) {
    const item = findTellersProceeding(items);
    if (!item || !elements.tellersDescription || !elements.tellersList) return;

    const stripped = decodeHtml(item.description.replace(/^APPOINTMENT OF TELLERS\s*[-–]\s*/i, '').trim());
    elements.tellersDescription.textContent = stripped;

    // Two different appointments share this label: the tellers for the Speaker election (Members-elect, on
    // opening day) and for the electoral count; each has its own explanation, picked from the Clerk's words.
    const helpKey = /election for speaker|election of (?:the )?speaker/i.test(stripped) ? 'tellers-speaker'
        : /electoral votes/i.test(stripped) ? 'tellers-electoral' : null;
    if (helpKey) InfoPopup.inline(document.getElementById('tellers-ai-body'), helpKey, document.getElementById('tellers-ai-source'));

    const names = extractTellerNames(stripped);
    elements.tellersList.innerHTML = '';
    names.forEach(name => {
        const card = document.createElement('div');
        card.className = 'teller-card';
        card.innerHTML = `
            <div class="teller-photo-wrap">
                <div class="teller-photo-placeholder">${MEMBER_PHOTO_PLACEHOLDER}</div>
                <img class="teller-photo" alt="${escapeHtml(name)}" />
            </div>
            <div class="teller-meta">
                <div class="teller-name">${escapeHtml(name)}</div>
                <div class="teller-details">
                    <span class="speaker-party-tag teller-party-tag">--</span>
                    <span class="teller-state">--</span>
                </div>
                <div class="teller-meta-line">Matching teller record…</div>
                <a class="teller-link" href="#" target="_blank" rel="noopener">--</a>
            </div>
        `;
        elements.tellersList.appendChild(card);
        fetchTellerInfo(name, card);
    });
}

function findTellersProceeding(items) {
    if (!items || !items.length) return null;
    return items.find(i => /^APPOINTMENT OF TELLERS\b/i.test(i.description.trim())) || null;
}

// the names in the entry (lib/floor-speaker.js: four tellers, a state in parentheses, "A and B")
function extractTellerNames(text) {
    return HouseFloorSpeaker.tellerNames(text);
}

async function fetchTellerInfo(nameStr, cardEl) {
    try {
        const resolved = await resolveClerkMember(nameStr);
        if (resolved.candidates) {
            // Two members fit and the Clerk's text does not say which: the name as
            // given and the states it could be, with no face, party or link.
            if (cardEl) {
                cardEl.querySelector('.teller-name').textContent = nameStr.replace(/\s+/g, ' ').trim();
                const partyTag = cardEl.querySelector('.teller-party-tag');
                partyTag.textContent = '';
                partyTag.className = 'speaker-party-tag teller-party-tag';
                cardEl.querySelector('.teller-state').textContent = ambiguousStates(resolved.candidates);
                cardEl.querySelector('.teller-meta-line').textContent = AMBIGUOUS_NOTE;
                setMemberProfileLink(cardEl.querySelector('.teller-link'), null);
            }
            return;
        }
        const bestMatch = resolved.match;

        if (!bestMatch) return;

        const partyClass = bestMatch.party === 'R' ? 'republican' : bestMatch.party === 'D' ? 'democrat' : 'independent';
        const district = normalizeDistrict(bestMatch.district);
        const photoUrl = bestMatch.bioguideId ? buildBioguidePhotoUrl(bestMatch.bioguideId) : '';
        const profileUrl = bestMatch.bioguideId ? buildCongressProfileUrl(bestMatch.bioguideId) : '#';
        const town = bestMatch.town ? `from ${bestMatch.town}, ${bestMatch.state}` : '';

        if (cardEl) {
            cardEl.querySelector('.teller-name').textContent = bestMatch.fullName;
            const partyTag = cardEl.querySelector('.teller-party-tag');
            partyTag.textContent = bestMatch.party || '?';
            partyTag.className = `speaker-party-tag teller-party-tag ${partyClass}`;
            cardEl.querySelector('.teller-state').textContent = `${bestMatch.state}${district ? '-' + district : ''}`;
            cardEl.querySelector('.teller-meta-line').textContent = town || CHAMBER.teller;
            setMemberProfileLink(cardEl.querySelector('.teller-link'), profileUrl);

            const img = cardEl.querySelector('.teller-photo');
            if (img && photoUrl) setMemberPhoto(img, photoUrl, bestMatch.fullName);
            const placeholder = cardEl.querySelector('.teller-photo-placeholder');
            if (placeholder && photoUrl) placeholder.style.display = 'none';
        }

    } catch (e) {
        console.error('fetchTellerInfo error:', e);
    }
}

function showTellersEmptyState(message) {
    if (!elements.tellersDescription || !elements.tellersList) return;
    elements.tellersDescription.textContent = message;
    setIfChanged(elements.tellersList, '<div class="teller-card"><div class="teller-meta"><div class="teller-name">No tellers listed</div><div class="teller-meta-line">This proceedings set does not include an appointment of tellers entry.</div></div></div>');
}

// Fetch member data from House Clerk and get photo
async function fetchMemberPhotoFromClerkData(leaderName) {
    try {
        const resolved = await resolveClerkMember(leaderName);

        if (resolved.candidates) {
            elements.pledgeLeaderName.textContent = leaderName;
            setMemberProfileLink(elements.pledgeLeaderWebsite, null);
            showPledgePlaceholder();   // clears party, details and the face
            elements.pledgeLeaderDetails.textContent = ambiguousStates(resolved.candidates);
            elements.pledgeLeaderAdditional.textContent = AMBIGUOUS_NOTE;
            return;
        }

        const bestMatch = resolved.match || null;

        if (bestMatch && bestMatch.bioguideId) {
            // Update the display with member information
            elements.pledgeLeaderName.textContent = bestMatch.fullName;
            elements.pledgeLeaderDetails.textContent = `${bestMatch.state}-${normalizeDistrict(bestMatch.district)}`;
            
            // Set party tag
            elements.pledgePartyTag.textContent = bestMatch.party;
            elements.pledgePartyTag.className = 'pledge-party-tag';
            if (bestMatch.party === 'R') {
                elements.pledgePartyTag.classList.add('republican');
            } else if (bestMatch.party === 'D') {
                elements.pledgePartyTag.classList.add('democrat');
            } else {
                elements.pledgePartyTag.classList.add('independent');
            }
            
            // Show additional interesting info
            let additionalInfo = [];
            if (bestMatch.town) {
                additionalInfo.push(`from ${bestMatch.town}, ${bestMatch.state}`);
            }
            elements.pledgeLeaderAdditional.textContent = additionalInfo.length > 0 ? additionalInfo.join(' • ') : '';
            if (elements.pledgeLeaderWebsite) {
                const websiteUrl = bestMatch.website || buildCongressProfileUrl(bestMatch.bioguideId);
                setMemberProfileLink(elements.pledgeLeaderWebsite, websiteUrl);
            }
            
            // The Clerk of the House's photo path (a senator's falls back to the Biographical Directory: lib/actions.js).
            // The photo endpoint is organized by the first letter of the BioGuide ID.
            const photoUrl = buildBioguidePhotoUrl(bestMatch.bioguideId);
            setMemberPhoto(elements.pledgeImage, photoUrl, bestMatch.fullName || CHAMBER.presidingTitle);
            return;
        }

        // Fallback to placeholder if no match found or photo doesn't exist
        elements.pledgePartyTag.textContent = '';
        elements.pledgeTime.textContent = '';
        elements.pledgeLeaderDetails.textContent = '';
        elements.pledgeLeaderAdditional.textContent = '';
        setMemberProfileLink(elements.pledgeLeaderWebsite, null);
        showPledgePlaceholder();

    } catch (error) {
        console.error('Error fetching member photo from clerk data:', error);
        elements.pledgePartyTag.textContent = '';
        elements.pledgeTime.textContent = '';
        elements.pledgeLeaderDetails.textContent = '';
        elements.pledgeLeaderAdditional.textContent = '';
        setMemberProfileLink(elements.pledgeLeaderWebsite, null);
        showPledgePlaceholder();
    }
}

// ── Member XML cache (shared by all callers, 1-hour TTL, in-flight dedup) ──────
let memberDataXmlCache    = null;
let memberDataXmlCacheAt  = 0;
let memberDataXmlInflight = null;
const MEMBER_XML_TTL_MS   = 60 * 60 * 1000; // 1 hour

async function getMemberDataXml() {
    const now = Date.now();
    if (memberDataXmlCache && (now - memberDataXmlCacheAt) < MEMBER_XML_TTL_MS) {
        return memberDataXmlCache;
    }
    if (memberDataXmlInflight) return memberDataXmlInflight;
    memberDataXmlInflight = fetch(MEMBER_DATA_CONFIG.workerUrl)
        .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
        .then(data => {
            if (!data?.xmlData) throw new Error('No xmlData in response');
            memberDataXmlCache   = data.xmlData;
            memberDataXmlCacheAt = Date.now();
            return memberDataXmlCache;
        })
        .finally(() => { memberDataXmlInflight = null; });
    return memberDataXmlInflight;
}

const getMemberXml = getMemberDataXml; // alias used throughout

// One member, from the way the Clerk's proceedings text names one.
//
// Everything on the board that names a member out of a sentence ("designated Mr.
// Smith of NE to lead", "the Honorable Ms. Dean of PA to act") goes through here.
// It used to be eight copies of "highest name similarity wins, first on a tie",
// which for two members called Smith meant whichever came first in the Clerk's
// file: the wrong face and party on the panel. The match itself is
// HouseFloorSpeaker.resolveNamed (lib/floor-speaker.js), which narrows by state,
// first name and honorific and reports a tie as a tie.
//
// Returns { match }, { candidates } or {}:
//   match       one member, in the shape the panels already read
//   candidates  several fit and the text does not say which (never guess)
//   (empty)     nobody fits
let _clerkXml = null, _clerkRoster = null, _clerkDoc = null;

function memberMatchFromElement(member) {
    const text = (sel) => { const n = member.querySelector(sel); return n ? n.textContent.trim() : ''; };
    const websiteElement = member.querySelector('website') || member.querySelector('member-website') || member.querySelector('home-page');
    const stateElement = member.querySelector('state');
    return {
        lastName: text('lastname'),
        firstName: text('firstname'),
        fullName: [text('firstname'), text('middlename'), text('lastname')].filter(Boolean).join(' '),
        bioguideId: text('bioguideID'),
        party: text('party'),
        district: text('district'),
        state: stateElement ? stateElement.getAttribute('postal-code') : '',
        town: text('townname'),
        website: websiteElement ? websiteElement.textContent.trim() : '',
    };
}

async function resolveClerkMember(text) {
    const xml = await getMemberXml();
    if (_clerkXml !== xml) {
        _clerkRoster = globalThis.HouseFloorSpeaker.buildRoster(xml);
        _clerkDoc = new DOMParser().parseFromString(xml, 'text/xml');
        _clerkXml = xml;
    }
    const res = globalThis.HouseFloorSpeaker.resolveNamed(text, _clerkRoster);
    if (res.candidates) return { candidates: res.candidates };
    if (!res.member) return {};
    for (const el of _clerkDoc.querySelectorAll('member')) {
        if (el.querySelector('bioguideID')?.textContent.trim() === res.member.bioguideId) {
            return { match: memberMatchFromElement(el) };
        }
    }
    return {};
}

// What a panel shows when several members fit and the text does not say which: what
// the Clerk said and the states it could be, with no face, party or link. Naming
// one would be a guess presented as a fact.
const ambiguousStates = (candidates) => candidates.map((c) => c.postal).sort().join(' or ');
const AMBIGUOUS_NOTE = 'The Clerk did not say which member';

// The Congress banner ("One Hundred Nineteenth Congress - Session 1"). The Clerk's member file gives the CURRENT Congress and session, which is wrong for a day replayed in the Time Machine (3 January
// 2025 said Session 2; a day of 2023 would have said the 119th): there the replayed day's own record says which. The shim calls this when the day has loaded.
let bannerFromMemberFile = null;
function applyCongressBanner() {
    const el = elements.congressInfo && elements.congressInfo.querySelector('.congress-text');
    if (!el) return;
    const day = window.__replay && window.__replay.day;
    if (day && day.congress && day.session) { el.textContent = `${BoardUtil.congressName(day.congress)} • Session ${day.session}`; return; }
    // By the clock, not the Clerk's member file: that file changes when the Clerk publishes it, which is not necessarily at noon on 3 January.
    const now = CongressClock.now();
    el.textContent = `${BoardUtil.congressName(now.congress)} • Session ${now.session}`;
}
window.applyCongressBanner = applyCongressBanner;

function parseMemberDataXml(xmlText) {
    const parser = new DOMParser();
    return parser.parseFromString(xmlText, 'text/xml');
}

function findBestMemberMatchByName(xmlDoc, lastName, state) {
    const members = xmlDoc.querySelectorAll('member');
    let bestMatch = null;
    let bestScore = 0;
    let tied = false;

    for (const member of members) {
        const stateElement = member.querySelector('state');
        const memberState = stateElement ? stateElement.getAttribute('postal-code') : '';
        if (memberState.toUpperCase() !== state.toUpperCase()) continue;

        const lastNameElement = member.querySelector('lastname');
        const firstNameElement = member.querySelector('firstname');
        const bioguideElement = member.querySelector('bioguideID');
        const partyElement = member.querySelector('party');
        const districtElement = member.querySelector('district');
        const townElement = member.querySelector('townname');

        if (!lastNameElement || !firstNameElement || !bioguideElement) continue;

        const memberLastName = lastNameElement.textContent.trim();
        const memberFirstName = firstNameElement.textContent.trim();
        const bioguideId = bioguideElement.textContent.trim();

        // Skip vacant seats (empty name/bioguide in MemberData XML)
        if (!memberLastName || !bioguideId) continue;
        const party = partyElement ? partyElement.textContent.trim() : '';
        const district = districtElement ? districtElement.textContent.trim() : '';
        const town = townElement ? townElement.textContent.trim() : '';
        const score = calculateNameSimilarity(lastName, memberLastName);

        if (score >= NAME_MATCH_MIN && score === bestScore && bestMatch && bestMatch.bioguideId !== bioguideId) {
            tied = true;
        }
        if (score > bestScore && score >= NAME_MATCH_MIN) {
            bestScore = score;
            tied = false;
            bestMatch = {
                lastName: memberLastName,
                firstName: memberFirstName,
                fullName: `${memberFirstName} ${memberLastName}`,
                bioguideId,
                party,
                district,
                state: memberState,
                town
            };
        }
    }

    // Two members of one state who match equally (Garcia and Garcia of California,
    // Gonzalez and Gonzalez of Texas) are a tie, and a tie is not a match: the
    // first in the Clerk's file used to win, which put the wrong member's face on
    // the row. No match leaves the Clerk's own name and no photo.
    return tied ? null : bestMatch;
}

function buildBioguidePhotoUrl(bioguideId) {
    if (!bioguideId) return '';
    return `https://clerk.house.gov/images/members/${bioguideId}.jpg`;
}

function buildCongressProfileUrl(bioguideId) {
    if (!bioguideId) return '#';
    return `https://clerk.house.gov/members/${bioguideId}`;
}

function formatAbsenteePartyTag(party) {
    if (party === 'rep') {
        return '<span class="pledge-party-tag republican">R</span>';
    }
    if (party === 'dem') {
        return '<span class="pledge-party-tag democrat">D</span>';
    }
    return '<span class="pledge-party-tag independent">I</span>';
}

function normalizeAbsenteeRollName(name) {
    if (!name) return '';
    return name
        .replace(/\s*\([A-Z]{2}\)\s*$/i, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function parseAbsenteeRollName(name) {
    const normalized = normalizeAbsenteeRollName(name);

    // House Clerk roll call XML uses "LastName, FirstName" format.
    // Split on comma first so we don't accidentally extract the first name.
    const commaIdx = normalized.indexOf(',');
    if (commaIdx > 0) {
        return {
            rawName: normalized,
            lastName: normalized.slice(0, commaIdx).trim(),
            state: ''
        };
    }

    const match = normalized.match(/^(.+?)\s*\(([A-Z]{2})\)$/i);
    if (match) {
        return {
            rawName: normalized,
            lastName: match[1].trim(),
            state: match[2].toUpperCase()
        };
    }

    const lastToken = normalized.split(/\s+/).pop() || normalized;
    return {
        rawName: normalized,
        lastName: lastToken,
        state: ''
    };
}

// Calculate similarity between two names using Sørensen–Dice coefficient on bigrams.
// This correctly penalises mismatched characters, unlike the prior character-presence
// approach which scored "Doe" highly against "Rodriguez" (d, o, e all appear).
// Minimum similarity for treating a Clerk-supplied name as a given member.
//
// calculateNameSimilarity returns 1.0 for an exact match and 0.85 for
// containment, which is what carries the Clerk's "Smith (TX)" and
// "McMorris Rodgers" forms. Everything below that is bigram overlap between two
// different people, and the threshold used to be 0.3: "Boehner" scored 0.364
// against "Turner" -- every other Ohio Republican scored 0.14 or less -- so the
// absentee panel printed a sitting member's name and photograph beside someone
// else's absence. Four call sites shared that number. Falling back to the
// Clerk's own spelling is the better failure.
const NAME_MATCH_MIN = 0.85;

function calculateNameSimilarity(name1, name2) {
    const n1 = name1.toLowerCase().trim();
    const n2 = name2.toLowerCase().trim();

    if (!n1 || !n2) return 0;
    if (n1 === n2) return 1.0;
    if (n1.includes(n2) || n2.includes(n1)) return 0.85;

    // Build bigram frequency maps
    const bigrams = s => {
        const map = new Map();
        for (let i = 0; i < s.length - 1; i++) {
            const bg = s.slice(i, i + 2);
            map.set(bg, (map.get(bg) || 0) + 1);
        }
        return map;
    };

    const b1 = bigrams(n1);
    const b2 = bigrams(n2);

    let intersection = 0;
    for (const [bg, count] of b1) {
        intersection += Math.min(count, b2.get(bg) || 0);
    }

    const total = (n1.length - 1) + (n2.length - 1);
    return total <= 0 ? 0 : (2 * intersection) / total;
}

function showPledgePlaceholder() {
    elements.pledgeImage.style.display = 'block';
    elements.pledgeImage.style.opacity = '0';
    elements.pledgeImage.removeAttribute('src');
    delete elements.pledgeImage.dataset.photo;   // forget who was there, see setMemberPhoto
    elements.pledgePartyTag.textContent = '';
    elements.pledgeTime.textContent = '';
    elements.pledgeLeaderDetails.textContent = '';
    elements.pledgeLeaderAdditional.textContent = '';
}

function decodeHtml(text) {
    return text
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#x27;/g, "'")
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

// Sanitize HTML from external sources (Firestore whip notices, etc.)
// Allows a safe allow-list of tags/attributes; strips everything else.
function sanitizeHtml(dirty) {
    if (!dirty) return '';
    const ALLOWED_TAGS = new Set(['P','BR','STRONG','EM','B','I','UL','OL','LI',
        'A','H1','H2','H3','H4','H5','H6','BLOCKQUOTE','CODE','PRE','SPAN','DIV']);
    const ALLOWED_ATTRS = { A: ['href'] };

    const doc = new DOMParser().parseFromString(dirty, 'text/html');

    function cleanNode(node) {
        if (node.nodeType === Node.TEXT_NODE) return node.cloneNode();
        if (node.nodeType !== Node.ELEMENT_NODE) return null;
        if (!ALLOWED_TAGS.has(node.tagName)) {
            // Strip the tag but keep its children
            const frag = document.createDocumentFragment();
            node.childNodes.forEach(c => { const n = cleanNode(c); if (n) frag.appendChild(n); });
            return frag;
        }
        const el = document.createElement(node.tagName.toLowerCase());
        (ALLOWED_ATTRS[node.tagName] || []).forEach(attr => {
            if (!node.hasAttribute(attr)) return;
            const val = node.getAttribute(attr);
            const href = attr === 'href' ? globalThis.BoardUtil.safeHref(val) : val;   // http, https, mailto and relative only: a scheme is read the way a browser reads it
            if (!href) return;
            el.setAttribute(attr, href);
        });
        if (node.tagName === 'A') {
            el.setAttribute('rel', 'noopener noreferrer');
            el.setAttribute('target', '_blank');
        }
        node.childNodes.forEach(c => { const n = cleanNode(c); if (n) el.appendChild(n); });
        return el;
    }

    const tmp = document.createElement('div');
    doc.body.childNodes.forEach(c => { const n = cleanNode(c); if (n) tmp.appendChild(n); });
    return tmp.innerHTML;
}


// House Makeup Functions
async function fetchHouseMakeup(preData = null) {
    try {
        let jsonData;
        if (preData) {
            jsonData = preData;
        } else {
            const response = await fetch(MEMBER_DATA_CONFIG.workerUrl);
            if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            jsonData = await response.json();
        }
        if (jsonData.error) {
            throw new Error(jsonData.error);
        }
        
        const xmlText = jsonData.xmlData || '';
        
        // Initialize counts to 0 - will be populated by XML parsing
        let repCount = 0;
        let demCount = 0;
        let indCount = 0;
        
        // Parse XML to extract party breakdown and vacancies
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(xmlText, 'text/xml');
        
        // Extract title info for Congress and Majority control
        const titleInfo = xmlDoc.querySelector('title-info');
        if (titleInfo) {
            currentCongress = titleInfo.querySelector('congress-num')?.textContent || currentCongress;
            currentSession = titleInfo.querySelector('session')?.textContent || currentSession;
            controllingParty = titleInfo.querySelector('majority')?.textContent || controllingParty;
            
            // Update Congress info display
            applyCongressBanner();
        }

        // Extract last updated date from publish-date attribute
        const publishDate = xmlDoc.querySelector('MemberData')?.getAttribute('publish-date');
        if (publishDate) {
            lastUpdatedDate = publishDate;
        }
        
        // Extract current vacancies (members with predecessor info but no current member name)
        vacancies = [];
        const members = xmlDoc.querySelectorAll('member');
        
        members.forEach(member => {
            const namelist = member.querySelector('namelist');
            const predecessorInfo = member.querySelector('predecessor-info');
            const districtInfo = member.querySelector('district')?.textContent || '';
            
            // Check if this is a voting seat (not a Delegate or Resident Commissioner)
            // Delegates and Resident Commissioners are non-voting members and don't count towards the "Whole Number"
            const isVotingMember = !districtInfo.includes('Delegate') && !districtInfo.includes('Resident Commissioner');
            
            // Check if this is a vacancy (no current member name but has predecessor)
            if (!namelist?.textContent.trim() && predecessorInfo) {
                const predOfficialName = predecessorInfo.querySelector('pred-official-name')?.textContent;
                const predVacateDate = predecessorInfo.querySelector('pred-vacate-date')?.textContent;
                const cause = predecessorInfo.getAttribute('cause');
                const footnote = predecessorInfo.querySelector('pred-footnote')?.textContent;
                
                // Get state abbreviation and district number
                const stateAbbrev = member.querySelector('statedata')?.getAttribute('postal-code') || 
                                   member.querySelector('state')?.getAttribute('postal-code') || '';
                const districtNum = (member.querySelector('district')?.textContent?.replace(/[^0-9]/g, '') || '').padStart(2, '0').replace(/^0+$/, '');
                const formattedDistrict = stateAbbrev && districtNum ? `${stateAbbrev}-${districtNum}` : districtInfo;
                
                // Only count as vacancy if predecessor info has valid vacate date and cause
                if (predOfficialName && predVacateDate && cause) {
                    let causeText = '';
                    if (cause === 'R') causeText = 'Resignation';
                    else if (cause === 'D') causeText = 'Death';
                    else if (cause === 'E') causeText = 'Expulsion';
                    else causeText = 'Unknown';
                    
                    vacancies.push({
                        member: predOfficialName,
                        reason: causeText,
                        date: predVacateDate,
                        district: formattedDistrict,
                        footnote: footnote || ''
                    });
                }
            } else if (namelist?.textContent.trim() && isVotingMember) {
                // Count current voting members by party
                const party = member.querySelector('party')?.textContent?.trim();
                if (party === 'R') repCount++;
                else if (party === 'D') demCount++;
                else if (party === 'I' || party === 'ID') indCount++;
            }
        });
        
        // Sort vacancies chronologically by vacate date (oldest first)
        vacancies.sort((a, b) => {
            const dateA = new Date(a.date);
            const dateB = new Date(b.date);
            return dateA - dateB; // Oldest first
        });
        
        setBalanceManifest(xmlDoc, { R: repCount, D: demCount, I: indCount });

        houseMakeup = {
            republicans: repCount,
            democrats: demCount,
            independents: indCount,
            total: repCount + demCount + indCount // The "Whole Number" of the House
        };
        
        updatePartyBreakdownDisplay();

        // The aisle position depends on the party split, which is not known when
        // the grid is first built at page load; rebuild it now that it is.
        if (elements.floorArch) {
            renderArchSeats();
            updateFloorGrid();
        }
        
    } catch (error) {
        console.error('Error fetching house makeup:', error);
        if (houseMakeup) {
            updatePartyBreakdownDisplay();
        }
    }
}

// The Clerk's roster as the Balance of Power link's popover shows it (lib/source-pop.js): the roster's date, its title-info,
// the entry for each vacant seat as the Clerk wrote it, and one Member as an example of what the party counts are read from.
// The roster has 441 entries and over half a megabyte of committee assignments, so it is an excerpt, and says how it was cut.
function setBalanceManifest(xmlDoc, counts) {
    if (!globalThis.SourcePop || !xmlDoc) return;
    const panel = document.getElementById('party-breakdown');
    if (!panel) return;
    const headerLink = panel.querySelector('.panel-header');   // only the header's source: the leadership block has its own
    const X = SourcePop.xml;
    const root = xmlDoc.querySelector('MemberData');
    if (!root) return;
    const lines = ['<MemberData' + X.attrs(root) + '>'];
    const title = root.querySelector('title-info');
    if (title) X.emit(title, 1, lines);
    const all = [...xmlDoc.querySelectorAll('members > member')];
    lines.push('  <members>');
    lines.push(X.note(2, all.length + ' <member> entries. The panel counts R ' + counts.R + ', D ' + counts.D + ', I ' + counts.I +
        ' by each voting Member\'s <party>. Shown: one Member, then each vacant seat.'));
    const sample = all.find((m) => m.querySelector('namelist')?.textContent.trim());
    if (sample) {
        lines.push('    <member>');
        for (const tag of ['statedistrict']) { const e = sample.querySelector(tag); if (e) X.emit(e, 3, lines); }
        lines.push('      <member-info>');
        for (const tag of ['namelist', 'party', 'caucus']) { const e = sample.querySelector('member-info > ' + tag); if (e) X.emit(e, 4, lines); }
        lines.push(X.note(4, 'more fields: name parts, office, phone, elected-date, sworn-date'));
        lines.push('      </member-info>');
        lines.push(X.note(3, 'committee-assignments omitted'));
        lines.push('    </member>');
    }
    for (const m of all) {
        if (m.querySelector('namelist')?.textContent.trim() || !m.querySelector('predecessor-info')) continue;
        lines.push('    <member>');
        const sd = m.querySelector('statedistrict'); if (sd) X.emit(sd, 3, lines);
        lines.push('      <member-info/>');
        X.emit(m.querySelector('predecessor-info'), 3, lines);
        lines.push('    </member>');
    }
    lines.push('  </members>', '</MemberData>');
    SourcePop.set(headerLink, {
        title: 'The Clerk\'s roster',
        request: 'GET https://clerk.house.gov/xml/lists/MemberData.xml',
        xml: lines.join('\n')
    });
}

// The panel itself is lib/party-balance.js, shared with the Senate board. What is here is only what
// the House knows: its counts and vacancies come out of the Clerk's MemberData XML, and a vacancy is
// worded with the former Member's name, cause and date.
function updatePartyBreakdownDisplay() {
    if (!houseMakeup) return;

    // Rows only when there are vacancies; with none, the shared module writes "All 435 seats filled".
    const vacancyHtml = vacancies.length > 0
        ? vacancies.map(vacancy => {
            const tagClass = vacancy.reason === 'Death' ? 'tag-death' : 'tag-resignation';
            const tagText = vacancy.reason === 'Death' ? 'DECEASED' : 'RESIGNED';
            return `
                    <div class="vacancy-item">
                        <span class="vacancy-tag ${tagClass}">${tagText}</span>
                        <span class="vacancy-district">${vacancy.district}</span>
                        <span class="vacancy-member">${vacancy.member}</span>
                        <span class="vacancy-date">${formatDate(vacancy.date)}</span>
                    </div>
                `;
        }).join('')
        : undefined;

    PartyBalance.render({
        counts: { R: houseMakeup.republicans, D: houseMakeup.democrats, I: houseMakeup.independents },
        total: houseMakeup.total,
        // Derived from live Clerk data (members + vacancies) so the bar stays correct if the House
        // ever expands; falls back to the constitutional constant.
        seats: (houseMakeup.total + vacancies.length) || HOUSE_TOTAL_MEMBERS,
        control: controllingParty,
        vacancyCount: vacancies.length,
        vacancyHtml,
        // The Clerk dates the roster; the clock is only a fallback.
        stamp: lastUpdatedDate
            ? formatDate(lastUpdatedDate)
            : new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }),
    });
    globalThis.__boardControl = controllingParty;   // the Speaker's party (lib/leadership.js)
    globalThis.__leadership?.render();
}

// Proceedings bill number links → open bill modal (or congress.gov for external).
// Delegated at the document so it survives the feed re-rendering.
document.addEventListener('click', e => {
    const billLink = e.target.closest('.proc-bill-link');
    if (!billLink) return;
    if (billLink.classList.contains('proc-bill-external')) return; // let <a> navigate naturally
    e.preventDefault();
    const billId = billLink.dataset.billId;
    if (billId) openBillModal(billId);
});

// Bluesky Functions


// The weather readout is lib/weather.js, shared with the Senate board.

// The Capitol camera behind the weather readout: lib/capcam.js, shared with the
// Senate board.
function initWeatherPanel() {
    CapCam.init(elements.weatherPanel, elements.capcamVideo);
}

// Console API: setDate('mm/dd/yyyy') / clearDate()
window.setDate = function(dateStr) {
    const normalized = dateStr.replace(/-/g, '/');
    if (!/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(normalized)) {
        return 'Invalid date format. Use mm/dd/yyyy, eg: setDate("05/17/2026")';
    }
    proceedingsDateOverride = normalized;
    billsFullyEnriched = false; // force full re-enrichment for the new date
    updateProceedingsFeed();
    fetchBillsThisWeek();
    return `Proceedings date set to ${normalized}; refreshing...`;
};
window.clearDate = function() {
    proceedingsDateOverride = null;
    billsFullyEnriched = false; // force full re-enrichment on return to live
    updateProceedingsFeed();
    fetchBillsThisWeek();
    return 'Date override cleared; back to live feed';
};

// Global mode switch function for console access
window.setMode = function(mode) {
    const validModes = ['vote', 'recess', 'debate', 'prayer', 'silence', 'oath', 'speaker', 'pledge', 'journal', 'morning-hour', 'one-minute', 'special-order', 'joint-meeting', 'tellers', 'message', 'cert-election', 'cert-electoral', 'sine-die', 'new-session', 'admin-oath', 'joint-session', 'committee-chair', 'privilege', 'house-privilege', 'privilege-notice'];
    if (!validModes.includes(mode)) {
        console.error(`Invalid mode: ${mode}. Valid modes are: ${validModes.join(', ')}`);
        return;
    }

    updateModeClasses(mode);
    if (mode === 'tellers' && proceedingsData.length) {
        updateTellersSection(proceedingsData);
    }
    // Every panel's link gets its entry, not just the showing one: `?mode=all` shows them all, and a panel that comes
    // up between two updates should not wait for the next one. The active mode goes last, since the two privilege
    // modes share a panel and the one that is showing is the one that should win.
    for (const m of Object.keys(SOURCE_ENTRY)) if (m !== mode) updateSourceManifest(m);
    updateSourceManifest(mode);
};

// The Clerk's entry behind a mode panel, for the panel's "Source: Legislative Activity (House Clerk)" link
// (lib/source-pop.js): the link opens a small manifest with the entry as the Clerk wrote it and when it was
// posted, and the link to the Clerk inside it. Each mode names the entry that puts it up by its own wording;
// a mode with no entry found keeps a plain link. Only the panel showing is given one.
const SOURCE_ENTRY = {
    'prayer': [/prayer|chaplain/i, 'prayer-section'],
    'silence': [/moment of silence/i, 'silence-section'],
    'oath': [/oath/i, 'oath-section'],
    'speaker': [/speaker pro tempore/i, 'speaker-section'],
    'pledge': [/pledge|allegiance/i, 'pledge-section'],
    'journal': [/journal/i, 'journal-section'],
    'message': [/^the house received a message/i, 'message-section'],
    'one-minute': [/one.minute/i, 'one-minute-section'],
    'special-order': [/special order/i, 'special-order-section'],
    'morning-hour': [/morning.hour/i, 'morning-hour-section'],
    'tellers': [/^appointment of tellers/i, 'tellers-section'],
    'cert-election': [/^certification of election\b/i, 'cert-election-section'],
    'cert-electoral': [/^certification of electoral votes\b/i, 'cert-electoral-section'],
    'new-session': [/20th amendment/i, 'new-session-section'],
    'admin-oath': [/^administration of the oath/i, 'admin-oath-section'],
    'sine-die': [/sine die/i, 'sine-die-section'],
    'joint-session': [/^joint session\b/i, 'joint-session-section'],
    'joint-meeting': [/^joint meeting\b/i, 'joint-meeting-section'],
    'committee-chair': [/act as chair/i, 'committee-chair-section'],
    'privilege': [/^point of personal privilege/i, 'privilege-section'],
    'house-privilege': [/^question of the privileges of the house/i, 'privilege-section'],
    'privilege-notice': [/^notification of intent (?:to|of) offer/i, 'privilege-notice-section']
};
function updateSourceManifest(mode) {
    if (!globalThis.SourcePop) return;
    const spec = SOURCE_ENTRY[mode];
    if (!spec) return;
    const section = document.getElementById(spec[1]);
    if (!section) return;
    if (window.__captionLive?.(mode)) return;   // the captions' own manifest is up (see the morning-business block)
    const list = proceedingsData || [];
    const at = list.findIndex((i) => spec[0].test((i.description || '').replace(/<[^>]+>/g, '').trim()));
    if (at < 0) { SourcePop.set(section, null); return; }
    // The entry with the Clerk's own columns (Date, Time, Activity: the Floor Activity table), shaped as JSON, and the
    // Clerk's URL for that day, which holds the same entry. The other entries of that day are only counted.
    const et = (d, o) => d.toLocaleString('en-US', { timeZone: 'America/New_York', ...o });
    const when = list[at].pubDate ? new Date(list[at].pubDate) : null;
    const day = (i) => (i.pubDate ? et(new Date(i.pubDate), { year: 'numeric', month: '2-digit', day: '2-digit' }) : null);
    const date = when ? day(list[at]) : null;
    const sameDay = date ? list.map((x, k) => (day(x) === date ? k : -1)).filter((k) => k >= 0) : [at];
    const entry = {};
    if (date) entry.date = date;
    if (when) entry.time = et(when, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    entry.activity = decodeHtml(String(list[at].description).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    SourcePop.set(section, {
        title: 'The Clerk\'s entry for this panel',
        request: 'GET https://clerk.house.gov/FloorSummary/ViewFloorActions?date=' + (date || ''),
        json: entry,
        listKey: 'entries',
        noun: 'entry',
        before: sameDay.filter((k) => k < at).length,
        after: sameDay.filter((k) => k > at).length
    });
}
// A Clerk floor-activity item as the Clerk's own columns, in Eastern time.
const eastern = (d, o) => d.toLocaleString('en-US', { timeZone: 'America/New_York', ...o });
function clerkEntry(i) {
    const e = {};
    if (i.pubDate) {
        const d = new Date(i.pubDate);
        e.date = eastern(d, { year: 'numeric', month: '2-digit', day: '2-digit' });
        e.time = eastern(d, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
    e.activity = decodeHtml(String(i.description || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    return e;
}

// Console helpers for testing; freeze/unfreeze the auto-switch without
// touching setMode itself (so manual setMode('prayer') etc. still work).
//   lockMode()          → disable auto-switch, print current mode
//   lockMode('prayer')  → disable auto-switch AND switch to that mode
//   lockMode('all')     → show every panel at once (debug layout review)
//   unlockMode()        → re-enable auto-switch
window._modeLocked = false;
window.lockMode = function(mode) {
    window._modeLocked = true;
    if (mode === 'all') {
        updateModeClasses('all');
    } else if (mode) {
        window.setMode(mode);
    }
    console.info(`%c[mode] AUTO-SWITCH LOCKED${mode ? ' → ' + mode : ''}; call unlockMode() to restore`, 'color:#f59e0b;font-weight:bold');
};
window.unlockMode = function() {
    window._modeLocked = false;
    console.info('%c[mode] Auto-switch restored', 'color:#22c55e;font-weight:bold');
};

// Initialize mode (no toggle; mode is driven by DomeWatch)
function initModeToggle() {
    updateModeClasses('vote');
}

function updateModeClasses(mode) {
    // Remove all mode classes (including all-mode debug class)
    document.body.classList.remove('recess-mode', 'debate-mode', 'prayer-mode', 'silence-mode', 'oath-mode', 'speaker-mode', 'pledge-mode', 'journal-mode', 'morning-hour-mode', 'one-minute-mode', 'special-order-mode', 'joint-meeting-mode', 'tellers-mode', 'message-mode', 'cert-election-mode', 'cert-electoral-mode', 'sine-die-mode', 'new-session-mode', 'admin-oath-mode', 'joint-session-mode', 'committee-chair-mode', 'privilege-mode', 'house-privilege-mode', 'privilege-notice-mode', 'all-mode');

    // Special: show every panel simultaneously (lockMode('all') debug helper).
    // all-mode CSS (last in stylesheet) overrides the !important vote-display
    // hiding that each individual mode class applies.
    if (mode === 'all') {
        document.body.classList.add('all-mode', 'debate-mode', 'prayer-mode', 'silence-mode', 'oath-mode', 'speaker-mode', 'pledge-mode', 'journal-mode', 'morning-hour-mode', 'one-minute-mode', 'special-order-mode', 'joint-meeting-mode', 'tellers-mode', 'message-mode', 'cert-election-mode', 'cert-electoral-mode', 'sine-die-mode', 'new-session-mode', 'admin-oath-mode', 'joint-session-mode', 'committee-chair-mode', 'privilege-mode', 'house-privilege-mode', 'privilege-notice-mode');
        return;
    }

    // Add appropriate class based on mode
    if (mode === 'recess') {
        document.body.classList.add('recess-mode');
    } else if (mode === 'debate') {
        document.body.classList.add('debate-mode');
    } else if (mode === 'prayer') {
        document.body.classList.add('prayer-mode');
    } else if (mode === 'silence') {
        document.body.classList.add('silence-mode');
    } else if (mode === 'oath') {
        document.body.classList.add('oath-mode');
    } else if (mode === 'speaker') {
        document.body.classList.add('speaker-mode');
    } else if (mode === 'pledge') {
        document.body.classList.add('pledge-mode');
    } else if (mode === 'journal') {
        document.body.classList.add('journal-mode');
    } else if (mode === 'morning-hour') {
        document.body.classList.add('morning-hour-mode');
    } else if (mode === 'one-minute') {
        document.body.classList.add('one-minute-mode');
    } else if (mode === 'special-order') {
        document.body.classList.add('special-order-mode');
    } else if (mode === 'joint-meeting') {
        document.body.classList.add('joint-meeting-mode');
    } else if (mode === 'privilege' || mode === 'house-privilege' || mode === 'privilege-notice') {
        document.body.classList.add(mode + '-mode');
    } else if (mode === 'tellers') {
        document.body.classList.add('tellers-mode');
    } else if (mode === 'message') {
        document.body.classList.add('message-mode');
    } else if (mode === 'cert-election') {
        document.body.classList.add('cert-election-mode');
    } else if (mode === 'cert-electoral') {
        document.body.classList.add('cert-electoral-mode');
    } else if (mode === 'sine-die') {
        document.body.classList.add('sine-die-mode');
    } else if (mode === 'new-session') {
        document.body.classList.add('new-session-mode');
    } else if (mode === 'admin-oath') {
        document.body.classList.add('admin-oath-mode');
    } else if (mode === 'joint-session') {
        document.body.classList.add('joint-session-mode');
    } else if (mode === 'committee-chair') {
        document.body.classList.add('committee-chair-mode');
    }
}

// Initialize
// The House Calendar's front page for today (GPO, via the Worker): the legislative day, when the House
// meets, morning-hour debate, and any postponed votes. The agreed orders are in the line's tooltip in full.
// A day with no calendar (the House is not sitting) hides the line; a failure hides it too and says so in
// the console, since a stale legislative day would be worse than none.
// The House Calendar's front page for today (GPO, via the Worker): the legislative day, when the House
// meets, morning-hour debate, the day's agreed orders and the standing rules (special-order speeches,
// morning-hour debate). A day with no calendar (the House is not sitting) hides all of it; a failure hides
// it too and says so in the console, since a stale legislative day would be worse than none.
let _calendar = null;

// Each calendar card shows a clamped blurb with a plus button; the button opens the rest and becomes a
// minus. A card whose text fits has no button (`.is-short`). Measured against the clamp, and again when the
// card's size changes: a card inside a mode panel is not laid out until that mode is on screen.
function wireCalendarCards() {
    for (const card of document.querySelectorAll('.calendar-card')) {
        const body = card.querySelector('.calendar-card-body');
        const btn = card.querySelector('.calendar-card-toggle');
        if (!body || !btn || card._wired) continue;
        card._wired = true;
        const measure = () => {
            if (card._busy || card.classList.contains('is-open') || !body.clientHeight) return;
            card.classList.toggle('is-short', body.scrollHeight <= body.clientHeight + 1);
        };
        // Opening animates max-height from the clamp to the text's own height, then releases it to `none`
        // so the card follows later changes; closing sets the height back from `none` first (a transition
        // cannot start from `none`), then lets the CSS clamp take over.
        btn.addEventListener('click', () => {
            const open = !card.classList.contains('is-open');
            btn.setAttribute('aria-expanded', String(open));
            btn.setAttribute('aria-label', open ? 'Show less' : 'Show all');
            clearTimeout(card._settle);
            card._busy = true;   // the observer must not measure a card that is mid-transition
            if (open) {
                card.classList.add('is-open');
                body.style.maxHeight = `${body.scrollHeight}px`;
                // transitionend does not fire under reduced motion, so a timer releases it either way
                card._settle = setTimeout(() => { body.style.maxHeight = 'none'; card._busy = false; }, 360);
            } else {
                body.style.maxHeight = `${body.scrollHeight}px`;
                void body.offsetHeight;                 // commit that height before changing it
                card.classList.remove('is-open');
                body.style.maxHeight = '';
                card._settle = setTimeout(() => { card._busy = false; measure(); }, 360);
            }
        });
        if (window.ResizeObserver) new ResizeObserver(measure).observe(body);
        card._measure = measure;
    }
}

// "(Agreed to Jan. 6, 2026.)" at the end of a standing order: the date becomes a link to that day in the Time Machine (/?replay=YYYYMMDD). Only a past date, and only when it reads as a date.
function linkAgreedDate(escapedText) {
    const months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    return escapedText.replace(/(Agreed to )([A-Z][a-z]{2,8})\.? (\d{1,2}), (\d{4})/g, (whole, lead, mon, day, year) => {
        const m = months[mon.slice(0, 3).toLowerCase()];
        if (!m) return whole;
        const iso = `${year}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const d = new Date(`${iso}T12:00:00`);
        if (Number.isNaN(d.getTime()) || d.getMonth() + 1 !== m || iso >= new Date().toISOString().slice(0, 10)) return whole;
        const shown = whole.slice(lead.length);
        return `${lead}<a class="calendar-card-date" href="?replay=${iso.replace(/-/g, '')}" title="Open this day in the Time Machine">${shown}</a>`;
    });
}

function renderHouseCalendar() {
    const line = document.getElementById('calendar-line');
    const card = document.getElementById('calendar-orders');
    if (!line) return;
    const c = _calendar && _calendar.calendar;
    if (!c) {
        line.hidden = true;
        if (card) card.hidden = true;
        for (const id of ['special-order-policy', 'morning-hour-policy']) { const n = document.getElementById(id); if (n) n.hidden = true; }
        return;
    }
    const parts = [`Legislative Day ${c.legislativeDay}`];
    if (c.meetsAt) {
        const met = Convening.hasMet(_calendar.date, c.meetsAt);
        parts.push(`${met ? 'met' : 'meets'} at ${Convening.format(c.meetsAt)}${c.morningHour ? ' for morning-hour debate' : ''}`);
    }
    if ((c.orders || []).some((o) => o.kind === 'postponed-vote')) parts.push('postponed votes');
    // The (?) hangs off the right edge of the words (absolute), so it does not move them off centre.
    const dayHelp = (InfoPopup.has('legislative-day') || inFixtures())
        ? helpButtonHtml('legislative-day', 'About legislative days', 'calendar-line-help is-quiet') : '';
    setIfChanged(line, `<span class="calendar-line-text">${escapeHtml(parts.join(' \u00b7 '))}${dayHelp}</span>`);
    line.hidden = false;

    // In the card header, outside the clamped text, so the fade never hides it.
    const source = _calendar.source
        ? `Source: <a class="ext" href="${escapeHtml(globalThis.BoardUtil.safeHref(_calendar.source))}" target="_blank" rel="noopener">House Calendar (GPO)</a>` : '';
    const setSource = (n) => { const s = n && n.querySelector('.calendar-card-source'); if (s) setIfChanged(s, source); };
    // The orders agreed for today. Shown on every sitting day the Calendar could be read: a clamped blurb
    // that opens, as the policy cards do. `orders: null` means the page had a shape this could not read,
    // which is not the same as none, and hides the card. Only what the Calendar lists is shown: an hour of
    // meeting can be set by something it does not list (the Speaker's adjournment announcement), so the
    // standing daily hours are not quoted as if they explained it.
    if (card) {
        const orders = c.orders;
        if (orders === null || orders === undefined) {
            card.hidden = true;
        } else {
            // The Calendar does not separate the day's agreed orders from the standing special-order rules: both sit under its one "Special Orders" heading. So the card lists all of it, in the Calendar's
            // order and under its own labels; the standing ones carry a small tag. The daily hours of meeting are the standing rule only: the hour the House meets can be set by something the Calendar does not
            // list (the Speaker's adjournment announcement), so that item says so, and the line above the card stays the day's hour.
            const items = [
                ...orders.map((o) => ({ label: o.label, paras: [o.text] })),
                ...(c.standing || []).map((s) => ({
                    label: s.label, paras: s.paragraphs || [], tag: 'Standing order',
                    note: s.kind === 'hour-of-meeting' ? 'This is the standing rule. The hour the House actually meets can be set by a later order or the Speaker\u2019s adjournment announcement, so the hour above is the one to go by.' : '',
                })),
            ];
            setIfChanged(card.querySelector('.calendar-card-body'), items.length
                ? items.map((o) => `<div class="calendar-card-item"><div class="calendar-card-label">${escapeHtml(o.label)}${o.tag ? `<span class="sr-fact">${escapeHtml(o.tag)}</span>` : ''}</div>${o.paras.map((p) => `<p>${linkAgreedDate(escapeHtml(p))}</p>`).join('')}${o.note ? `<p class="calendar-card-note">${escapeHtml(o.note)}</p>` : ''}</div>`).join('')
                : '<p class="calendar-card-empty">The Calendar lists no orders for this day.</p>');
            setSource(card);
            const count = card.querySelector('.calendar-card-count');
            if (count) count.textContent = items.length ? String(items.length) : '';
            card.hidden = false;
            if (card._measure) card._measure();
        }
    }

    // The standing rules, in the House's words, in the panel they govern.
    const standing = c.standing || [];
    for (const [id, kind] of [['special-order-policy', 'special-order-speeches'], ['morning-hour-policy', 'morning-hour']]) {
        const node = document.getElementById(id);
        if (!node) continue;
        const e = standing.find((s) => s.kind === kind);
        if (!e) { node.hidden = true; continue; }
        setIfChanged(node.querySelector('.calendar-card-body'), e.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join(''));
        setSource(node);
        node.hidden = false;
        if (node._measure) node._measure();
    }
}

async function loadHouseCalendar() {
    if (!document.getElementById('calendar-line')) return;
    try {
        const day = new URLSearchParams(location.search).get('calendar');   // ?calendar=YYYY-MM-DD shows another day's Calendar (to look at a day with orders)
        const r = await fetch('https://api.evanhollander.org/house-floor/api/house-calendar' + (/^\d{4}-\d{2}-\d{2}$/.test(day || '') ? `?date=${day}` : ''));
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        _calendar = await r.json();
    } catch (e) {
        _calendar = null;
        console.error('House calendar unavailable:', e);
    }
    wireCalendarCards();
    renderHouseCalendar();
}

function init() {
    loadTrackedBillsFromStorage();
    updateAlertsButtonUI();

    const footerYear = document.getElementById('footer-year');
    if (footerYear) footerYear.textContent = new Date().getFullYear();

    // Version indicator; read from the ?v= cache-buster on the app.js script tag.
    // This value is hardcoded in the HTML file that Pages serves, so it reflects
    // the actual deployed build rather than the latest git commit.
    const deployVersion = document.querySelector('script[src^="app.js"]')
        ?.src?.match(/[?&]v=([^&]+)/)?.[1] ?? '—';
    const cdBuild = document.getElementById('cd-build');
    if (cdBuild) cdBuild.textContent = deployVersion;

    updateTimestamp();
    setInterval(updateTimestamp, 1000);
    setInterval(updateNextSessionCountdown, 1000);
    updateTodayDate();
    setInterval(updateTodayDate, 60000); // Update date every minute
    loadHouseCalendar();
    setInterval(renderHouseCalendar, 30 * 1000);   // "meets at" becomes "met at" when the hour passes
    setInterval(loadHouseCalendar, 20 * 60 * 1000);   // published once a sitting day; a new day is picked up
    
    
    // bills, rules, whip, roll-log, casualty-list all delivered via SSE from the DO.
    // fetchBillsThisWeek() only called here for date overrides (setDate/clearDate).
    fetchVotingDays();
    fetchFloorData();
    Weather.init({ temp: elements.weatherTemp, condition: elements.weatherCondition });

    // Whip notices filter button; toggle dropdown open/closed
    const whipFilterBtn = document.getElementById('whip-filter-btn');
    if (whipFilterBtn) {
        whipFilterBtn.addEventListener('click', e => {
            e.stopPropagation();
            const dropdown = document.getElementById('whip-filter-dropdown');
            if (!dropdown) return;
            if (!dropdown.hidden) {
                // Close; keep button active only if a filter is still selected
                closeDrawer(dropdown);
                whipFilterBtn.classList.toggle('active', whipNoticeFilter !== null);
            } else {
                renderWhipFilterDropdown();   // fills the chips and clears [hidden]
                openDrawer(dropdown);
                // Button is active while dropdown is open (or filter selected)
                whipFilterBtn.classList.add('active');
            }
        });
    }
    // Delegate: filter chips in dropdown + inline type badges on items
    // Dropdown only opens/closes via the filter button; no outside-click close.
    document.addEventListener('click', e => {
        const chip = e.target.closest('[data-filter-type]');
        if (!chip) return;
        setWhipFilter(chip.dataset.filterType);
    });

    // Airport delays need the name lookup; start both in parallel, delays waits on names
    // Hand the module this board's panel element and helpers before first use.
    globalThis.BoardAnimations.init(elements);
    globalThis.AirportDelays.init({
        listEl: elements.airportDelaysList,
        escapeHtml,
        setIfChanged,
    });
    fetchAirportNames().then(() => fetchAirportDelays());
    
    // Start SSE streaming for real-time updates (with polling fallback)
    startSSEStreaming();

    // Client-side SSE staleness watchdog.
    // During an active roll call vote DomeWatch sends vote.tally every ~1s.
    // If we're in vote mode but haven't received a tally tick for 45s, the
    // SSE connection has gone zombie (open but silent). Force a reconnect.
    setInterval(() => {
        const inVote = floorData?.currentStatus?.value === 'vote' ||
                       floorData?.currentStatus?.value === 'voting';
        if (inVote && lastSseTallyAt > 0 && (Date.now() - lastSseTallyAt) > 45000) {
            if (sseConnection) { sseConnection.close(); sseConnection = null; }
            isStreaming = false;
            lastSseReconnectAt = Date.now(); // reset to avoid a tight reconnect loop (NOT lastSseTallyAt; that would falsely extend sseIsLive)
            startSSEStreaming();
        }
    }, 15000);

    // Floor state is now pushed via event: floor from the DO every 5s.
    // This fallback only fires when the SSE stream hasn't delivered a floor event
    // in the last 15s (e.g. DO restarting, SSE reconnecting after a drop).
    setInterval(() => {
        const floorSseRecent = lastFloorSseAt > 0 && (Date.now() - lastFloorSseAt) < 15_000;
        if (!floorSseRecent) fetchFloorData(true);
    }, 10000);
    // bills, tweets, bluesky, airportdelays, housemakeup are all pushed via SSE from the DO;
    // no browser polling needed; the DO fetches once for all connected users.
    // Initialize
    initWeatherPanel();
    
    // Initialize floor grid
    initFloorGrid();
    
    // Initialize mode toggle
    initModeToggle();

    // Initialize SVG analog clocks (tick marks)
    initAnalogClocks();
    
    // The fade along the bottom edge of the three scrolling feeds (lib/scroll-fade.js), the same one
    // the Senate board's lists have. Each of these rebuilds with innerHTML on every update, and
    // the module watches for that itself, so nothing here has to ask again after a render.
    for (const id of ['whip-updates-feed', 'proceedings-feed', 'tweets-feed']) {
        ScrollFade.watch(document.getElementById(id));
    }

    // Fetch initial data
    updateProceedingsFeed();
    fetchHouseMakeup();
    Reporters.init({
        api: 'https://api.evanhollander.org/house-floor/api/tweets',
        cards: [
            { handle: '@JakeSherman',    name: 'Jake Sherman' },
            { handle: '@ChadPergram',    name: 'Chad Pergram' },
            { handle: '@ringwiss',       name: 'Ringwiss' },
            { handle: '@MacFarlaneNews', name: 'Scott MacFarlane' },
            { handle: '@AndrewSolender', name: 'Andrew Solender' },
            { handle: '@mkraju',         name: 'Manu Raju' },
        ],
    });

    // Amendment search input; live filter
    document.addEventListener('input', e => {
        if (!e.target.closest('[data-amdt-search]')) return;
        amendmentsSearchQuery = e.target.value.trim();
        amendmentsExactFilter = null; // manual typing overrides any deep-link narrowing
        _reRenderAllAmendmentBodies();
    });

    // Amendment sort + filter + dot + member; global delegation (spans modal + debate panels)
    const _reRenderAllAmendmentBodies = () => {
        document.querySelectorAll('[data-amendments-slug]').forEach(bodyEl => {
            const cached = _amendmentsDataCache.get(bodyEl.dataset.amendmentsSlug);
            if (cached) renderAmendmentsTable(cached, bodyEl);
        });
    };
    document.addEventListener('click', e => {
        // Sort buttons
        const amdtSortBtn = e.target.closest('.amdt-sort-btn');
        if (amdtSortBtn) {
            amendmentsSortMode = amdtSortBtn.dataset.sort;
            document.querySelectorAll('.amdt-sort-btn').forEach(b =>
                b.classList.toggle('active', b.dataset.sort === amendmentsSortMode));
            _reRenderAllAmendmentBodies();
            return;
        }
        // Party filter buttons (All / D / R / Bipartisan)
        const amdtFilterBtn = e.target.closest('.amdt-filter-btn');
        if (amdtFilterBtn) {
            amendmentsPartyFilter = Segmented.next('filter', amendmentsPartyFilter, amdtFilterBtn.dataset.filter);   // the option on again goes back to All
            if (amendmentsPartyFilter === 'all') amendmentsMemberFilter = null; // "All" resets member filter too
            document.querySelectorAll('.amdt-filter-btn').forEach(b =>
                b.classList.toggle('active', b.dataset.filter === amendmentsPartyFilter));
            _reRenderAllAmendmentBodies();
            return;
        }
        // Party dot click; toggle that party filter
        const dotBtn = e.target.closest('[data-filter-party]');
        if (dotBtn) {
            const party = dotBtn.dataset.filterParty;
            amendmentsPartyFilter = amendmentsPartyFilter === party ? 'all' : party;
            document.querySelectorAll('.amdt-filter-btn').forEach(b =>
                b.classList.toggle('active', b.dataset.filter === amendmentsPartyFilter));
            _reRenderAllAmendmentBodies();
            return;
        }
        // Member name click; toggle member filter
        const memberBtn = e.target.closest('.amdt-member-btn');
        if (memberBtn) {
            const name = memberBtn.dataset.memberName;
            amendmentsMemberFilter = amendmentsMemberFilter === name ? null : name;
            _reRenderAllAmendmentBodies();
        }
    });

    // Bill card click → modal; sort button click → re-sort
    const openAmdtCard = amdtCard => {
        const num = amdtCard.dataset.amdtNum != null ? parseInt(amdtCard.dataset.amdtNum, 10) : null;
        const enBlocNums = amdtCard.dataset.amdtEnblocNums ? amdtCard.dataset.amdtEnblocNums.split(',').map(Number) : null;
        openBillModalToAmendments(amdtCard.dataset.billId, num, enBlocNums);
    };
    const billsSection = document.querySelector('.bills-section');
    if (billsSection) {
        billsSection.addEventListener('click', e => {
            const alertsBtn = e.target.closest('#bills-alerts-btn');
            if (alertsBtn) { toggleNotificationsEnabled(); return; }
            if (e.target.closest('#bills-committee-btn')) { billsCommitteeOpen = !billsCommitteeOpen; paintBillsCommitteeDrawer(); return; }   // before the sort buttons: it is drawn like one, and is not one
            const committeeOpt = e.target.closest('.bills-committee-opt');
            if (committeeOpt) { const k = committeeOpt.dataset.committee; billsCommitteeKey = billsCommitteeKey === k ? null : k; animateBillsReorder(updateBillsDisplay); return; }
            if (e.target.closest('.bills-committee-clear')) { billsCommitteeKey = null; animateBillsReorder(updateBillsDisplay); return; }
            const trackFilterBtn = e.target.closest('.bills-tracked-filter-btn');
            if (trackFilterBtn) { billsTrackedFilterOn = !billsTrackedFilterOn; animateBillsReorder(updateBillsDisplay); return; }
            const sortBtn = e.target.closest('.bills-sort-btn');
            if (sortBtn && !sortBtn.classList.contains('amdt-sort-btn')) { billsSortMode = sortBtn.dataset.sort; animateBillsReorder(updateBillsDisplay); return; }
            const trackBtn = e.target.closest('.bill-track-btn');
            if (trackBtn) { toggleBillTracked(trackBtn.dataset.billId); return; }
            const amdtCard = e.target.closest('.amdt-vote-card');
            if (amdtCard) { openAmdtCard(amdtCard); return; }
            if (e.target.closest('.info-btn')) return;   // a (?) on a chip opens its explanation, not the bill
            const card = e.target.closest('[data-bill-id]');
            if (card) openBillModal(card.dataset.billId);
        });
        billsSection.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') {
                if (e.target.closest('.info-btn')) return;
                const amdtCard = e.target.closest('.amdt-vote-card');
                if (amdtCard) { e.preventDefault(); openAmdtCard(amdtCard); return; }
                const card = e.target.closest('[data-bill-id]');
                if (card) { e.preventDefault(); openBillModal(card.dataset.billId); }
            }
        });
    }

    // MISSING MEMBERS: the panel, its party filter and its rows are lib/missing-members.js,
    // shared with the Senate board. This only maps the Clerk's roll call into rows.
    absenteePanel();
}

// Made on first use, so it does not matter whether the listeners or the first roll
// call arrive first.
function absenteePanel() {
    if (!_absenteePanel) {
        _absenteePanel = MissingMembers.init({
            panel: document.querySelector('.absentee-panel'),
            list: elements.absenteeList,
            placeholder: MEMBER_PHOTO_PLACEHOLDER,
        });
    }
    return _absenteePanel;
}

// Play a panel's closing animation, then actually hide it.
//
// [hidden] is display:none, so setting it is instantaneous and there is nothing
// to ease. This adds a class the CSS animates out, waits for that animation, and
// only then hides. The timeout is not belt-and-braces: animations do not run in
// a hidden tab, so animationend would never fire there and the panel would stay
// open until the tab was looked at again.
// Animations live in lib/animations.js so the Senate board moves the same way.
// Each one carries a reason not to do the obvious thing; see that file.
const { hideAfterAnimation, openDrawer, closeDrawer, animateBillsReorder } = globalThis.BoardAnimations;

// ── Committee Live Feeds ─────────────────────────────────────────────────────


// Helper function to get source name from URL


// Clock faces live in lib/clocks.js so the Senate board draws identical ones.
// Reimplementing the tick geometry there would have let the two faces drift
// with nothing to catch it.
const { initAnalogClocks, updateAnalogClock, getTimeParts } = globalThis.BoardClocks;

// The header clocks (readouts and faces): lib/clocks.js, shared with the Senate board.
function updateTimestamp() {
    BoardClocks.tick({
        local: elements.localTime, dc: elements.dcTime, utc: elements.utcTime,
        localAnalog: elements.localAnalog, dcAnalog: elements.dcAnalog, utcAnalog: elements.utcAnalog,
    });
}

// Floor Grid Configuration
const HOUSE_TOTAL_MEMBERS = 435;

// Returns the current "Whole Number" of the House; members sworn in, excluding vacancies.
// houseMakeup.total is populated by fetchHouseMakeup(); falls back to HOUSE_TOTAL_MEMBERS minus
// any vacancies we've already parsed.
function getWholeNumber() {
    return houseMakeup?.total || (HOUSE_TOTAL_MEMBERS - vacancies.length);
}

// Votes needed to pass, based on the current Whole Number.
// Simple majority: floor(n/2)+1. Suspension of rules: ceil(n*2/3).
function getVotesNeeded(isSuspension = false) {
    const n = getWholeNumber();
    return isSuspension ? Math.ceil(n * 2 / 3) : Math.floor(n / 2) + 1;
}
const US_CHAMBER_LAYOUT = {
    rows: [25, 31, 37, 43, 49, 55, 61, 67, 67],
    // side===-1 uses angles 30-85° (cos>0, screen RIGHT) → democrats
    // side=== 1 uses angles 95-149° (cos<0, screen LEFT)  → republicans
    leftParty: 'democrat',
    rightParty: 'republican'
};

function initFloorGrid() {
    renderArchSeats();
    updateFloorGrid();

    if ('ResizeObserver' in window && elements.floorArch) {
        floorGridResizeObserver = new ResizeObserver(() => {
            renderArchSeats();
            updateFloorGrid();
        });
        floorGridResizeObserver.observe(elements.floorArch);
    }
}

// The line the seats stand on, shared by the seats and by the drawn arcs behind them: the arcs used to take 96% of the height while the seats kept a band clear for the
// REPUBLICANS / DEMOCRATS labels, which agree on a wide screen (about 7px apart) and drift about 10px apart in the shorter phone map.
function archFloorY(container, height) {
    const archLabel = container.querySelector('.arch-label');
    const labelBand = (archLabel ? archLabel.offsetHeight : 12) + 6;
    return Math.max(height - labelBand, height * 0.80);
}

function renderArchSeats() {
    if (!elements.floorArch) return;

    const container = elements.floorArch;
    container.querySelectorAll('.seat, .chamber-rings-svg').forEach(el => el.remove());

    const w = container.offsetWidth || 720;
    const h = container.offsetHeight || 280;
    const nRows = US_CHAMBER_LAYOUT.rows.length;
    const cx = w / 2;
    const floorY = archFloorY(container, h);
    const innerR = w * 0.16, outerR = w * 0.47;
    const aisleHalfW = 21; // half of 42px center-aisle

    // Draw SVG arc guides using the same math as the dots
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    svg.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:0;overflow:visible;';
    svg.classList.add('chamber-rings-svg');

    for (let rowIdx = 0; rowIdx < nRows; rowIdx++) {
        const rp = rowIdx / (nRows - 1);
        const R = innerR + (outerR - innerR) * rp;
        const opacity = 0.18 - rowIdx * 0.008;
        // Per-row gap angle so center gap is exactly aisleHalfW pixels at every row radius
        const gapAngle = R > aisleHalfW ? Math.acos(aisleHalfW / R) : Math.PI / 2;

        // Two arc segments per row; one per side of center aisle
        for (const [aStart, aEnd] of [[0, gapAngle], [Math.PI - gapAngle, Math.PI]]) {
            const segSteps = Math.max(3, Math.round(40 * (aEnd - aStart) / (Math.PI / 2)));
            let d = '';
            for (let s = 0; s <= segSteps; s++) {
                const angle = aStart + (aEnd - aStart) * (s / segSteps);
                const px = cx + R * Math.cos(angle);
                const py = floorY - R * Math.sin(angle);
                d += (s === 0 ? 'M' : 'L') + `${px.toFixed(1)} ${py.toFixed(1)} `;
            }
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', d);
            path.setAttribute('fill', 'none');
            path.setAttribute('stroke', `rgba(139,148,158,${opacity.toFixed(3)})`);
            path.setAttribute('stroke-width', '1');
            svg.appendChild(path);
        }
    }

    // Insert SVG before labels
    const firstLabel = container.querySelector('.arch-label, .dais-label');
    container.insertBefore(svg, firstLabel || container.firstChild);

    const seats = createUsChamberLayout(container, US_CHAMBER_LAYOUT);
    seats.forEach(seatData => {
        const seat = document.createElement('div');
        seat.className = 'seat';
        seat.dataset.party = seatData.party;
        seat.dataset.row = seatData.row;
        seat.dataset.seatOrder = seatData.order;
        seat.style.left = `${seatData.x}%`;
        seat.style.top = `${seatData.y}%`;
        container.appendChild(seat);
    });
}

function createUsChamberLayout(container, config) {
    const width = container.offsetWidth || 720;
    const height = container.offsetHeight || 280;
    const centerX = width / 2;

    // Reserve a clear band at the bottom for the REPUBLICANS / DEMOCRATS labels.
    // The arc used to end at 96% of the height, which ran the outermost seats of
    // every row straight through the label text -- four of them overlapped it
    // outright. Measured from the label so it still fits when the mobile rules
    // shrink the type.
    const floorY = archFloorY(container, height);
    const innerR = width * 0.16, outerR = width * 0.47;
    const aisleHalfW = 21;
    const seats = [];

    // Where the aisle falls. The rows were split at count/2, which is not an even
    // map at all: the odd seat in each odd row always went to the same side,
    // giving a fixed 222 Democrat / 213 Republican chamber. Against the current
    // 218 Republicans that is five members with nowhere to sit, and
    // fillPartySeats clamps to seats.length -- so those votes were silently
    // dropped from the map. Follow the real numbers, falling back to an even
    // split until the Clerk's member data has loaded.
    const demMembers = houseMakeup?.democrats || 0;
    const repMembers = houseMakeup?.republicans || 0;
    const demShare = (demMembers + repMembers) > 0
        ? demMembers / (demMembers + repMembers)
        : 0.5;

    // Round cumulatively rather than per row: rounding each row on its own
    // accumulates error and the side totals drift off the real counts.
    let seatsSoFar = 0, demSoFar = 0;
    // Captured from the middle row and handed to the drawn aisle below, so the
    // graphic follows the divide instead of staying at 50%.
    let aisleMidAngle = Math.PI / 2;

    config.rows.forEach((count, rowIdx) => {
        const rowProgress = rowIdx / (config.rows.length - 1);
        const demCount = Math.max(0, Math.min(count,
            Math.round((seatsSoFar + count) * demShare) - demSoFar));
        const repCount = count - demCount;
        seatsSoFar += count;
        demSoFar += demCount;
        const R = innerR + (outerR - innerR) * rowProgress;
        // gapAngle ensures center gap = exactly aisleHalfW*2 pixels at this row's radius
        const gapAngle = R > aisleHalfW ? Math.acos(aisleHalfW / R) : Math.PI / 2;

        // Each side used to get exactly gapAngle of arc whatever its seat count, so
        // a 280-member party occupied the same 224px as a 155-member one and only
        // got denser. Split the usable arc by share instead: the blocks are now
        // proportional and the divide slides to wherever the parties actually
        // part, the way a parliament diagram reads. The aisle keeps its width --
        // PI - 2*gapAngle either way -- it just stops being pinned to the middle.
        const demSpan = 2 * gapAngle * demShare;
        const repSpan = 2 * gapAngle - demSpan;
        if (rowIdx === Math.floor(config.rows.length / 2)) aisleMidAngle = (demSpan + Math.PI - repSpan) / 2;

        for (let i = 0; i < count; i++) {
            const side = i < demCount ? -1 : 1;
            const sideIndex = side === -1 ? i : i - demCount;
            const sideCount = side === -1 ? demCount : repCount;
            const sideProgress = sideCount > 1 ? sideIndex / (sideCount - 1) : 0;
            // side===-1: Democrat, screen RIGHT, angle 0 (right edge, floor) → gapAngle (right of aisle)
            // side=== 1: Republican, screen LEFT, angle PI-gapAngle (left of aisle) → PI (left edge, floor)
            const angle = side === -1
                ? demSpan * sideProgress
                : (Math.PI - repSpan) + repSpan * sideProgress;
            const x = centerX + R * Math.cos(angle);
            const y = floorY - R * Math.sin(angle);
            
            seats.push({
                party: side === 1 ? config.rightParty : config.leftParty,
                row: rowIdx + 1,
                order: (rowProgress * 1000) + sideProgress,
                x: (x / width) * 100,
                y: (y / height) * 100
            });
        }
    });

    // Point the drawn aisle at the divide. It is anchored at the arc's centre and
    // rotated to the dividing angle, so it stays a radius of the same chamber
    // rather than a vertical band that happens to line up only at a 50/50 split.
    const aisleEl = container.querySelector('.center-aisle');
    if (aisleEl) {
        const deg = (Math.PI / 2 - aisleMidAngle) * 180 / Math.PI;
        aisleEl.style.left = `${(centerX / width) * 100}%`;
        aisleEl.style.bottom = `${height - floorY}px`;
        aisleEl.style.transformOrigin = 'bottom center';
        aisleEl.style.transform = `translateX(-50%) rotate(${deg.toFixed(2)}deg)`;
    }

    return seats.slice(0, HOUSE_TOTAL_MEMBERS);
}

let _absenteeInFlight = false;
let _absenteeDebounceTimer = null;
async function updateAbsenteeTracking() {
    // Fetch immediately so the section paints as soon as the page loads.
    if (_absenteeInFlight) return;
    _absenteeInFlight = true;
    try {
        await _doAbsenteeTracking();
    } finally {
        _absenteeInFlight = false;
    }
}

async function _doAbsenteeTracking() {
    try {
        if (!elements.absenteeList) return;

        try {
            const indexResponse = await fetch(CONGRESS_INDEX_CONFIG.workerUrl);
            if (!indexResponse.ok) throw new Error(`HTTP ${indexResponse.status}`);
            const jsonData = await indexResponse.json();

            const rollNumber = jsonData.latestRollNumber;

            const rollResponse = await fetch(`${CONGRESS_INDEX_CONFIG.workerUrl}/roll/${rollNumber}${jsonData.year ? `?year=${jsonData.year}` : ''}`);
            if (!rollResponse.ok) throw new Error(`roll ${rollNumber}: HTTP ${rollResponse.status}`);   // never read an error as a roll where nobody was missing
            const rollXml = await rollResponse.text();
            
            const parser = new DOMParser();
            const xmlDoc = parser.parseFromString(rollXml, 'text/xml');
            if (!xmlDoc.querySelector('recorded-vote')) throw new Error(`roll ${rollNumber}: no recorded votes`);
            
            const absentees = [];
            const recordedVotes = xmlDoc.querySelectorAll('recorded-vote');
            
            recordedVotes.forEach(recordedVote => {
                const vote = recordedVote.querySelector('vote')?.textContent;
                if (vote === 'Not Voting') {
                    const legislator = recordedVote.querySelector('legislator');
                    const name = legislator?.textContent || '';
                    const party = legislator?.getAttribute('party') || '';
                    const state = legislator?.getAttribute('state') || '';
                    
                    const trimmedName = name.trim();
                    if (!trimmedName) return; // vacant seat; skip
                    absentees.push({
                        name: trimmedName,
                        party: party === 'R' ? 'rep' : party === 'D' ? 'dem' : 'ind',
                        state: state.trim(),
                        voteType: vote
                    });
                }
            });

            setAbsenteeManifest(xmlDoc, rollNumber);

            const rollDate = xmlDoc.querySelector('action-date')?.textContent?.trim() || '';
            const rollTime = xmlDoc.querySelector('action-time')?.textContent?.trim() || '';
            await updateAbsenteeUI(absentees, rollNumber, rollDate, rollTime);

        } catch (error) {
            console.error('Absentee tracking fetch failed:', error);
        }

    } catch (error) {
        console.error('Absentee tracking error:', error);
        setIfChanged(elements.absenteeList, '<div class="absentee-member">ERROR</div>');
    }
}

// The roll call behind the Missing Members link's popover (lib/source-pop.js): the Clerk's roll XML, cut to its metadata,
// its overall totals, and the recorded votes marked Not Voting, which are the rows the panel lists. Said in a comment, since
// a full roll is 435 entries.
function setAbsenteeManifest(xmlDoc, rollNumber) {
    if (!globalThis.SourcePop) return;
    const panel = document.getElementById('absentee');
    if (!panel) return;
    const X = SourcePop.xml;
    const meta = xmlDoc.querySelector('vote-metadata');
    if (!meta) return;
    const year = (xmlDoc.querySelector('action-date')?.textContent || '').split('-')[2] || String(new Date().getFullYear());
    const lines = ['<rollcall-vote>', '  <vote-metadata>'];
    for (const c of meta.children) {
        if (c.tagName === 'vote-totals') continue;
        X.emit(c, 2, lines);
    }
    const byVote = meta.querySelector('vote-totals > totals-by-vote');
    lines.push('    <vote-totals>');
    lines.push(X.note(3, 'totals by party omitted'));
    if (byVote) X.emit(byVote, 3, lines);
    lines.push('    </vote-totals>', '  </vote-metadata>', '  <vote-data>');
    const all = [...xmlDoc.querySelectorAll('vote-data > recorded-vote')];
    const away = all.filter((r) => r.querySelector('vote')?.textContent === 'Not Voting' && r.querySelector('legislator')?.textContent.trim());
    lines.push(X.note(2, all.length + ' <recorded-vote> entries. The panel lists the ' + away.length + ' marked Not Voting:'));
    for (const r of away) X.emit(r, 2, lines);
    lines.push('  </vote-data>', '</rollcall-vote>');
    SourcePop.set(panel, {
        title: 'The Clerk\'s roll call',
        request: 'GET https://clerk.house.gov/evs/' + year + '/roll' + String(rollNumber).padStart(3, '0') + '.xml',
        xml: lines.join('\n')
    });
}

// Update absentee UI with data from roll call
async function updateAbsenteeUI(absentees, rollNumber, rollDate, rollTime) {
    if (!elements.absenteeList || !absenteePanel()) return;

    // The roll line, "Roll 314 • 16 September 2026 7:05 PM".
    let dateTimeStr = '';
    if (rollDate) {
        // rollDate format from Clerk XML: "15-May-2026"
        const parts = rollDate.split('-');
        if (parts.length === 3) {
            // parts[0]=day, parts[1]=month name, parts[2]=year
            const monthIdx = MONTH_NAMES.findIndex(m => m.toLowerCase().startsWith(parts[1].toLowerCase().slice(0, 3)));
            const mon = monthIdx >= 0 ? MONTH_NAMES[monthIdx].slice(0, 3) : parts[1];
            dateTimeStr = `${parseInt(parts[0])} ${mon} ${parts[2]}`;
        } else {
            dateTimeStr = formatDate(rollDate);
        }
    }
    if (rollTime) dateTimeStr += ` ${rollTime}`;
    const info = `Roll ${rollNumber}${dateTimeStr ? ' • ' + dateTimeStr : ''}`;

    // Names, districts and photos come from the member XML. If it will not load the
    // rows still render, from the roll call's own names.
    let xmlDoc = null;
    if (absentees.length > 0) {
        try {
            xmlDoc = parseMemberDataXml(await getMemberDataXml());
        } catch (error) {
            console.error('Failed to load member XML for absentees:', error);
        }
    }

    const members = absentees.map((absentee) => {
        const parsedName = parseAbsenteeRollName(absentee.name);
        const match = xmlDoc ? findBestMemberMatchByName(xmlDoc, parsedName.lastName || parsedName.rawName, absentee.state || parsedName.state) : null;
        const nd = match ? normalizeDistrict(match.district) : '';
        return {
            party: absentee.party,
            name: match ? match.fullName : (parsedName.rawName || 'Unknown'),
            state: match ? (nd ? `${match.state}-${nd}` : match.state) : absentee.state,
            id: match && match.bioguideId ? match.bioguideId : '',
            photoUrl: match && match.bioguideId ? buildBioguidePhotoUrl(match.bioguideId) : '',
            badge: getCasualtyStatus(match),
        };
    });
    // The rows go up at once with the streaks last known; the streaks (from the Members record, fetched and brought up to date) are drawn when they arrive, and only if a streak or the order has changed.
    // The order is the roll call's (alphabetical by surname) or longest streak first; the rows slide to their new places (lib/list-sync.js), and a refresh that changes nothing touches nothing.
    _absenteeData = { members, info };
    const stamp = ++_absenteeStamp;
    const keyRow = document.getElementById('absentee-streak-key'); if (keyRow) keyRow.hidden = !members.length;   // the key and the sort are there whenever there is a list
    paintAbsentees();
    if (globalThis.Members && Members.streaks && members.length) {
        Members.streaks().then((map) => {
            _absenteeStreaks = map;
            if (stamp === _absenteeStamp) paintAbsentees();
        }).catch(() => {});
    }
}
let _absenteeData = null;
let _absenteeSort = 'name';   // 'name' | 'streak'
let _absenteeSig = '';
function paintAbsentees() {
    if (!_absenteeData) return;
    const { members, info } = _absenteeData;
    let rows = members.map((m) => ({ ...m, streak: (_absenteeStreaks && m.id && _absenteeStreaks.get(m.id)) || 0 }));
    if (_absenteeSort === 'streak' && _absenteeStreaks) rows = rows.map((m, i) => [m, i]).sort((x, y) => (y[0].streak - x[0].streak) || (x[1] - y[1])).map((x) => x[0]);
    const sig = rows.map((m) => `${m.id}:${m.streak}`).join(',') + '|' + info;
    if (sig === _absenteeSig) return;
    _absenteeSig = sig;
    absenteePanel().render({ members: rows, info, emptyText: 'All Members voted', who: 'Members' });
}
document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-absentee-sort]');
    if (!b || b.dataset.absenteeSort === _absenteeSort) return;
    _absenteeSort = b.dataset.absenteeSort;
    document.querySelectorAll('[data-absentee-sort]').forEach((x) => x.classList.toggle('active', x === b));
    paintAbsentees();
});
let _absenteeStreaks = null;
let _absenteeStamp = 0;

// Update API Status Indicator
function updateApiStatus() {
    // API status indicator removed
}

// Update UI
function updateUI() {
    updateApiStatus();
    updateFloorDisplay();
    updatePartyBreakdown();
    updateThresholdAnalysis();
    updateQuorumStatus();
    updateAbsenteeTracking();
    updateFloorGrid();
    fetchBillsThisWeek();
    updateTodayDate();
    // Ensure session status is updated after other logic
    setTimeout(() => {
        fetchVotingDays();
    }, 1000);
}

// The (?) beside a vote's question and on a motion-to-recommit chip. The board's vote title names the question
// ("H R 4795 - On Motion to Recommit"); a (?) is drawn for the questions that have an explanation, and only once
// that explanation exists (or in ?fixtures, so the placement can be reviewed first).
const QUESTION_HELP = [
    [/motion to recommit/i, 'motion-to-recommit'],
    [/previous question/i, 'previous-question'],
    [/motion to suspend the rules/i, 'under-suspension'],
    // The Clerk records a quorum call as vote-type QUORUM; the one in all of 2025 was roll 1, "Call by States", on 3 January.
    [/quorum|call by states|call of the house/i, 'quorum'],
];
const inFixtures = () => new URLSearchParams(location.search).has('fixtures');
function questionHelpKey(question) {
    const hit = QUESTION_HELP.find(([re]) => re.test(String(question || '')));
    return hit && (InfoPopup.has(hit[1]) || inFixtures()) ? hit[1] : null;
}
const VOTE_TL_INFO_TIP = "Final tallies are sourced from the House Clerk's proceedings. They may differ from the absences, which are sourced from DomeWatch and can sometimes be wrong if a Member votes at the same time as the vote closes.";
function voteTlInfoHtml() {
    return `<span class="whip-info-tip vote-tl-info" tabindex="0" role="img" aria-label="Where these counts come from" data-tooltip="${escapeHtml(VOTE_TL_INFO_TIP)}">?</span>`;
}
// The red ! between the result count and the absence count, drawn only when the two sources disagree.
function voteTlWarnHtml(mismatch = 0) {
    if (!(mismatch > 0)) return '';
    const warn = escapeHtml("Final tallies are sourced from the House Clerk's proceedings. They differ from the absences, which are sourced from DomeWatch and are wrong here because a Member voted at the same time as the vote closed.");
    return `<span class="whip-info-tip vote-tl-warn" tabindex="0" role="img" aria-label="Absence count is off" data-tooltip="${warn}">!</span>`;
}
// How many more votes the Clerk counted than DomeWatch had when this vote closed (0 when they agree or the Clerk's count isn't in yet).
function getVoteTlMismatch(billId, status, action = null) {
    if (!billId || (status !== 'passed' && status !== 'failed')) return 0;
    const billNorm = normalizeBillIdForRules(billId);
    const activeRoll = getActiveRollNumber();
    for (const entry of rollLog) {
        if (activeRoll && String(entry.roll) === activeRoll) continue;
        if (extractBillNormFromText(entry.question) !== billNorm && extractBillNormFromText(entry.bill) !== billNorm) continue;
        if (!questionMatchesAction(entry.question || '', action)) continue;
        if (entry.tallySource !== 'clerk-proceedings' || !entry.dwTotals) return 0;
        const clerk = (entry.totals?.yeas || 0) + (entry.totals?.nays || 0);
        const dw = (entry.dwTotals.yeas || 0) + (entry.dwTotals.nays || 0);
        return clerk > dw ? clerk - dw : 0;
    }
    return 0;
}
function helpButtonHtml(key, label, cls = '') {
    return `<button type="button" class="info-btn ${cls}" data-info="${key}" aria-label="${escapeHtml(label)}">?</button>`;
}

function updateVoteTypeTag(question) {
    const tag = document.getElementById('vote-type-tag');
    if (!tag) return;
    if (!question) { tag.textContent = ''; tag.className = 'vote-type-tag'; return; }
    let label, cls;
    if      (/suspend/i.test(question))                               { label = 'SUSPENSION · 2/3'; cls = 'amber'; }
    else if (/on passage/i.test(question))                            { label = 'PASSAGE';           cls = 'green'; }
    else if (/motion to recommit/i.test(question))                    { label = 'RECOMMIT';          cls = 'red';   }
    else if (/motion to table/i.test(question))                       { label = 'TABLE';             cls = 'muted'; }
    else if (/previous question/i.test(question))                     { label = 'PREV QUESTION';     cls = 'muted'; }
    else if (/conference report/i.test(question))                     { label = 'CONFERENCE';        cls = 'blue';  }
    else if (/on (the |agreeing to the )?amendment/i.test(question))  { label = 'AMENDMENT';         cls = 'blue';  }
    else if (/on agreeing/i.test(question))                           { label = 'RESOLUTION';        cls = 'blue';  }
    else if (/quorum/i.test(question))                                { label = 'QUORUM CALL';       cls = 'muted'; }
    else                                                               { label = '';                  cls = '';      }
    tag.textContent = label;
    tag.className = 'vote-type-tag' + (cls ? ` vtt-${cls}` : '');
}

// The threshold the question needs, always shown beside the kind of question: a simple majority of the whole House, or two thirds for a suspension of the rules.
function updateVoteThresholdPill(question) {
    const pill = document.getElementById('vote-threshold-pill');
    if (!pill) return;
    const suspension = /suspend/i.test(question || '');
    const needed = getVotesNeeded(suspension);
    pill.textContent = needed > 0 ? `${suspension ? '2/3' : '1/2'} needed` : '';   // of those voting
}

function updateThresholdAnalysis() {
    if (!state.data || !state.data.vote) return;

    const vote = state.data.vote;
    const totalCast = vote.yeas + vote.nays + vote.present;
    const wholeNumber = totalCast + (vote.not_voting || 0);
    const votesRemaining = Math.max(wholeNumber - totalCast, 0);
    const yeasNeeded = Math.max(vote.votesNeeded - vote.yeas, 0);
    const maxPossibleYeas = vote.yeas + votesRemaining;
    const naysToBlock = vote.yeas >= vote.votesNeeded
        ? 0
        : Math.max(maxPossibleYeas - vote.votesNeeded + 1, 0);

    let stateText = 'IN PLAY';
    let stateClass = 'in-play';

    if (vote.yeas >= vote.votesNeeded) {
        stateText = 'PASS LOCKED';
        stateClass = 'locked-pass';
    } else if (maxPossibleYeas < vote.votesNeeded) {
        stateText = 'FAIL LOCKED';
        stateClass = 'locked-fail';
    }

    elements.thresholdState.classList.remove('in-play', 'locked-pass', 'locked-fail');
    elements.thresholdState.classList.add(stateClass);
    elements.thresholdState.textContent = stateText;
    elements.votesRemaining.textContent = votesRemaining;
    elements.yeasNeeded.textContent = yeasNeeded;
    elements.naysToBlock.textContent = naysToBlock;
    elements.maxPossibleYeas.textContent = maxPossibleYeas;

    // Position threshold marker hairline on the progress bar
    const marker = document.getElementById('vote-threshold-marker');
    if (marker) {
        if (wholeNumber > 0) {
            const pct = Math.min((vote.votesNeeded / wholeNumber) * 100, 99);
            marker.style.left = `${pct.toFixed(2)}%`;
            marker.style.display = '';
        } else {
            marker.style.display = 'none';
        }
    }
}

function updateFloorGrid() {
    if (!state.data?.vote) return;

    const vote = state.data.vote;
    const seats = Array.from(elements.floorArch.querySelectorAll('.seat'));

    // Sort each party's seats by row then position (inner → outer, aisle → edge)
    const sortSeats = arr => arr.sort((a, b) => {
        const dr = Number(a.dataset.row) - Number(b.dataset.row);
        return dr !== 0 ? dr : Number(a.dataset.seatOrder) - Number(b.dataset.seatOrder);
    });

    const repSeats = sortSeats(seats.filter(s => s.dataset.party === 'republican'));
    const demSeats = sortSeats(seats.filter(s => s.dataset.party === 'democrat'));

    seats.forEach(s => s.classList.remove('yea', 'nay', 'present', 'not-voting', 'vacant'));

    // Mark vacant seats: last N seats on each side, proportional to layout size
    const vacCount = vacancies.length;
    if (vacCount > 0) {
        const totalGridSeats = repSeats.length + demSeats.length;
        const vacRep = Math.round(vacCount * repSeats.length / totalGridSeats);
        const vacDem = vacCount - vacRep;
        if (vacRep > 0) repSeats.slice(-vacRep).forEach(s => s.classList.add('vacant'));
        if (vacDem > 0) demSeats.slice(-vacDem).forEach(s => s.classList.add('vacant'));
    }

    // Use per-party breakdown when available, fall back to proportional distribution
    if (vote.rep && vote.dem && (vote.rep.yeas + vote.rep.nays + vote.rep.present + vote.dem.yeas + vote.dem.nays + vote.dem.present) > 0) {
        fillPartySeats(repSeats, [
            { status: 'yea',     count: vote.rep.yeas },
            { status: 'nay',     count: vote.rep.nays },
            { status: 'present', count: vote.rep.present },
        ]);
        fillPartySeats(demSeats, [
            { status: 'yea',     count: vote.dem.yeas },
            { status: 'nay',     count: vote.dem.nays },
            { status: 'present', count: vote.dem.present },
        ]);
    } else {
        // No party breakdown; distribute totals proportionally across both sides
        const total = vote.yeas + vote.nays + vote.present;
        if (total === 0) return;
        const allSeats = [...repSeats, ...demSeats];
        fillPartySeats(allSeats, [
            { status: 'yea',     count: vote.yeas },
            { status: 'nay',     count: vote.nays },
            { status: 'present', count: vote.present },
        ]);
    }
}

function fillPartySeats(seats, statuses) {
    let cursor = 0;
    statuses.forEach(({ status, count }) => {
        const n = Math.max(parseInt(count) || 0, 0);
        const end = Math.min(cursor + n, seats.length);
        for (let i = cursor; i < end; i++) seats[i].classList.add(status);
        cursor = end;
    });
}

// Set the quorum bar fill. The fill is a left-anchored rounded pill whose width
// is numerator/denominator; its gradient is sized to the full track width so the
// gradient appears "revealed" by the fill rather than compressed (5 of 435 votes
// shows just the red→orange start, with a rounded right cap).
function setQuorumFill(numerator, denominator) {
    const el = elements.quorumFill;
    if (!el) return;
    const frac = denominator > 0 ? Math.min(Math.max(numerator / denominator, 0), 1) : 0;
    el.style.width = `${frac * 100}%`;
    // Gradient image width = track width = fill width / frac → background-size %
    el.style.backgroundSize = frac > 0 ? `${100 / frac}% 100%` : '100% 100%';
}

// Update Quorum Status
async function updateQuorumStatus() {
    // If a live vote is in progress, use DomeWatch data directly; the Clerk's XML file
    // is often unavailable (404) while a vote is open, and the index is one roll behind.
    const isLiveVote = floorData.currentStatus?.value === 'vote' ||
                       floorData.currentStatus?.value === 'voting';
    if (isLiveVote && floorData.rollCall?.number && floorData.voteCounts) {
        const t          = floorData.voteCounts.totals || {};
        const iv         = v => Math.max(parseInt(v) || 0, 0);
        const yeas       = iv(t.yeas);
        const nays       = iv(t.nays);
        const present    = iv(t.present);
        const notVoting  = iv(t.not_voting);
        const totalVoted = yeas + nays + present;
        const wholeNumber = totalVoted + notVoting;
        const quorumRequired = Math.ceil(wholeNumber / 2);
        const quorumMet  = totalVoted >= quorumRequired;
        const rollNumber = floorData.rollCall.number;

        elements.membersPresent.textContent = totalVoted;
        if (elements.quorumSessionStatus) elements.quorumSessionStatus.textContent = wholeNumber;
        const quorumRequiredEl = document.querySelector('.quorum-metrics .metric-item:nth-child(2) .metric-value');
        if (quorumRequiredEl) quorumRequiredEl.textContent = quorumRequired;
        const quorumLabels = document.querySelector('.quorum-labels');
        if (quorumLabels) quorumLabels.innerHTML = `<span>0</span><span>${quorumRequired}</span><span>${wholeNumber}</span>`;

        if (!elements.quorumIndicator) return;
        const indicatorDot  = elements.quorumIndicator.querySelector('.indicator-dot');
        const indicatorText = elements.quorumIndicator.querySelector('.indicator-text');
        indicatorDot.classList.remove('quorum-not-met');
        if (quorumMet) {
            indicatorDot.classList.add('quorum-met');
            indicatorText.textContent = `ROLL CALL ${rollNumber} • Quorum Met`;
        } else if (totalVoted > 0) {
            indicatorDot.classList.add('quorum-not-met');
            indicatorText.textContent = `ROLL CALL ${rollNumber} • Quorum Not Met`;
        } else {
            indicatorText.textContent = 'INACTIVE';
        }
        setQuorumFill(totalVoted, wholeNumber);
        document.getElementById('quorum-progress-bar')?.setAttribute('aria-valuenow', totalVoted);
        return;
    }

    try {
        // Not in a live vote; fetch the most recent completed roll from the Clerk index
        const indexResponse = await fetch(CONGRESS_INDEX_CONFIG.workerUrl);
        if (!indexResponse.ok) throw new Error(`HTTP ${indexResponse.status}`);
        const jsonData = await indexResponse.json();

        const rollNumber = jsonData.latestRollNumber;
        const rollResponse = await fetch(`${CONGRESS_INDEX_CONFIG.workerUrl}/roll/${rollNumber}${jsonData.year ? `?year=${jsonData.year}` : ''}`);
        const rollXml = await rollResponse.text();
        
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(rollXml, 'text/xml');
        
        // Count total legislators and voting members from Clerk data
        const recordedVotes = xmlDoc.querySelectorAll('recorded-vote');
        const totalLegislators = recordedVotes.length;
        
        let yeas = 0, nays = 0, present = 0;
        recordedVotes.forEach(recordedVote => {
            const vote = recordedVote.querySelector('vote')?.textContent;
            if (vote === 'Yea') yeas++;
            else if (vote === 'Nay') nays++;
            else if (vote === 'Present') present++;
        });
        
        const totalVoted = yeas + nays + present;
        const quorumRequired = Math.ceil(totalLegislators / 2); // Majority of total legislators
        const quorumMet = totalVoted >= quorumRequired;
        
        // Update metrics
        elements.membersPresent.textContent = totalVoted;
        
        // Update quorum required display
        const quorumRequiredElement = document.querySelector('.quorum-metrics .metric-item:nth-child(2) .metric-value');
        if (quorumRequiredElement) {
            quorumRequiredElement.textContent = quorumRequired;
        }
        
        // Update quorum labels - show 0-215-430 scale
        const quorumLabels = document.querySelector('.quorum-labels');
        if (quorumLabels) {
            quorumLabels.innerHTML = `<span>0</span><span>${quorumRequired}</span><span>${totalLegislators}</span>`;
        }
        
        // Update session status metric to show Whole Number
        if (elements.quorumSessionStatus) {
            elements.quorumSessionStatus.textContent = totalLegislators;
        }
        
        // Update indicator
        const indicatorDot = elements.quorumIndicator.querySelector('.indicator-dot');
        const indicatorText = elements.quorumIndicator.querySelector('.indicator-text');
        
        indicatorDot.classList.remove('quorum-not-met');
        
        if (quorumMet) {
            indicatorDot.classList.add('quorum-met');
            indicatorText.textContent = `ROLL CALL ${rollNumber} • Quorum Met`;
        } else if (totalVoted > 0) {
            indicatorDot.classList.add('quorum-not-met');
            indicatorText.textContent = `ROLL CALL ${rollNumber} • Quorum Not Met`;
        } else {
            indicatorText.textContent = 'INACTIVE';
        }
        
        // Fill reveals the gradient left-to-right by the vote fraction.
        setQuorumFill(totalVoted, totalLegislators);
        document.getElementById('quorum-progress-bar')?.setAttribute('aria-valuenow', totalVoted);
        
    } catch (error) {
        console.error('Error updating quorum status:', error);
        // Fallback to original logic if Clerk data fails
        if (!state.data || !state.data.vote) return;
        
        const vote = state.data.vote;
        const totalVoted = vote.yeas + vote.nays + vote.present;
        const quorumRequired = getVotesNeeded(false);
        const quorumMet = totalVoted >= quorumRequired;
        
        elements.membersPresent.textContent = totalVoted;
        
        const indicatorDot = elements.quorumIndicator.querySelector('.indicator-dot');
        const indicatorText = elements.quorumIndicator.querySelector('.indicator-text');
        
        indicatorDot.classList.remove('quorum-not-met');
        
        if (quorumMet) {
            indicatorDot.classList.add('quorum-met');
            indicatorText.textContent = `ROLL CALL ${vote.rollCall} • Quorum Met`;
        } else if (totalVoted > 0) {
            indicatorDot.classList.add('quorum-not-met');
            indicatorText.textContent = `ROLL CALL ${vote.rollCall} • Quorum Not Met`;
        } else {
            indicatorText.textContent = 'INACTIVE';
        }
        
        // Fallback path: scale against the full chamber (435) so the fill,
        // gradient, and 0/218/435 labels all stay aligned.
        setQuorumFill(totalVoted, 435);
        document.getElementById('quorum-progress-bar')?.setAttribute('aria-valuenow', totalVoted);
    }
}

// Update Vote Display


// ── Morning business from the live captions ──────────────────────────────────
//
// The board takes these four events from the Clerk's proceedings feed, which
// publishes about 2.5 minutes after the fact (measured by dev/proceedings-lag.mjs
// against a live sitting). Prayer and pledge last 60-90 seconds, so by the time
// the feed reports them they are over: the board announces morning business in
// the past tense on every sitting day.
//
// The captions are already on the page, buffered by the PiP. They see these
// events about half a minute BEFORE the Clerk's own recorded action time, so
// roughly three minutes before the board currently learns of them.
//
// Validated over 29 sitting days in dev/caption-lead.mjs -- 15 full legislative
// days and 14 pro formas:
//
//   prayer           28 hit,  1 miss,  0 false positives
//   pledge           28 hit,  1 miss,  0 false positives
//   speaker pro tem  26 hit,  1 miss,  0 false positives
//   one-minute       15 hit,  0 miss,  0 false positives  (full days only)
//
// Journal approval is deliberately absent: 15/15 on full days but 0/14 on pro
// formas, whose caption tracks are too sparse to carry the Chair's formula --
// and a pro forma is almost entirely morning business, so it would fail exactly
// where it was needed. Moment of silence is absent too: it was the only event
// that ever produced a false positive.
//
// The asymmetry is what makes this safe. Every failure seen was a miss, never a
// fabrication, and a miss costs nothing: the section simply fills from the feed
// 2.5 minutes later, exactly as it does today. Captions only ever bring a
// section forward; they never assert anything the Clerk then contradicts.
(function initMorningBusinessFromCaptions() {
    // Anchored phrases, not keywords: "prayer" alone shows up in debate. These
    // are the same patterns dev/caption-lead.mjs was scored on.
    const EVENTS = CaptionPanels.EVENTS;

    // Showing the marker is not enough. Each of these sections lives in a
    // .mode-column that is display:none unless the body carries its mode class,
    // and that class is set by autoSwitchModeFromProceedings -- from the feed. So
    // a marker on its own is invisible until the Clerk publishes, and then hides
    // immediately because the Clerk has now reported. Net effect was a two-second
    // NOW flash at the moment the section appeared: worse than not shipping it.
    // A caption match has to reveal the section too.
    const revealSection = (ev) => {
        if (window._modeLocked) return;
        // Never interrupt a vote. Same test the proceedings switcher uses.
        const liveStatus = floorData.currentStatus?.value;
        const sseIsLive  = lastSseTallyAt > 0 && (Date.now() - lastSseTallyAt) < 90_000;
        if (document.body.classList.contains('vote-mode') ||
            liveStatus === 'vote' || liveStatus === 'voting' || sseIsLive) return;
        window.__captionMode = { needles: ev.needles, at: Date.now(), until: Date.now() + MAX_VISIBLE_MS };
        try { window.setMode(ev.mode); } catch (_) {}
        // Render immediately rather than waiting on the next proceedings poll.
        // The renderers read the caption text themselves for what the Clerk has
        // not published yet -- the Speaker pro tempore's name is read aloud, so
        // it is already in the text that just matched.
        try {
            const render = { speaker: typeof updateSpeakerSection === 'function' ? updateSpeakerSection : null,
                             prayer:  typeof updatePrayerSection  === 'function' ? updatePrayerSection  : null,
                             pledge:  typeof updatePledgeSection  === 'function' ? updatePledgeSection  : null }[ev.key];
            if (render) render(typeof proceedingsData !== 'undefined' && proceedingsData ? proceedingsData : []);   // before the Clerk has anything, the panel still has the captions to show
        } catch (_) {}
    };

    // A marker is shown for at most this long. On 15 Sep the prayer phrase
    // matched 13.9 minutes before the Clerk's time for it -- the words appearing
    // in unrelated speech -- so an early fire has to expire on its own rather
    // than sit there claiming the prayer is in progress.
    const MAX_VISIBLE_MS = 5 * 60 * 1000;
    const POLL_MS = 2000;

    const state = new Map();   // key -> { firedAt, time, live }: `live` while the captions are all the board has for it
    let day = '';

    // The time the captions gave the event, in the Clerk's own format, and the
    // source the panel names while that is all there is. The Clerk's entry
    // replaces both: its time differs from ours, so it reads as reported.
    const stamp = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
    const sourceLink = (key) => document.querySelector(`.${key}-source a`);
    const CLERK_SOURCE = { text: 'Legislative Activity (House Clerk)', href: 'https://clerk.house.gov/FloorSummary' };
    // The words the captions gave, as the source manifest every other panel has (lib/source-pop.js), so "Captions" can be opened and read.
    // It names the caption file the words are in (captions.vtt beside the stream's playlist) and the cue they sit in, as that file writes it.
    const cueOf = async (url, heard, phrase) => CaptionPanels.cueBlock(await (await fetch(url)).text(), heard, phrase);
    const showCaptionSource = (key, on, heard, at, phrase) => {
        const a = sourceLink(key);
        if (!a) return;
        const file = window.__captionsUrl || '';
        SourcePop.retext(a, on ? 'Captions' : CLERK_SOURCE.text);
        a.href = on ? (file || 'https://live.house.gov') : CLERK_SOURCE.href;
        const section = document.getElementById(`${key}-section`);
        if (!section || !globalThis.SourcePop) return;
        const manifest = (cue) => ({
            title: 'What the captions said',
            request: file ? `GET ${file}` : 'House floor video, caption track (CEA-608)',
            ...(cue ? { vtt: cue } : { json: { heardAt: at, text: heard } }),
        });
        SourcePop.set(section, on ? manifest(null) : null);
        if (on && file) cueOf(file, heard, phrase).then((cue) => { if (cue && state.get(key) && state.get(key).live) SourcePop.set(section, manifest(cue)); }).catch(() => {});
    };
    const clerkReported = (key) => {
        const t = document.getElementById(`${key}-time`);
        const seen = state.get(key);
        const text = t ? t.textContent.trim() : '';
        return !!text && !(seen && text === seen.time);
    };
    window.__captionTime = (key) => {
        const seen = state.get(key);
        return seen && seen.live ? seen.time : '';
    };

    function tick() {
        const today = new Date().toDateString();
        if (today !== day) { day = today; state.clear(); }

        const text = typeof window.__liveCaptionText === 'function' ? window.__liveCaptionText() : '';
        const now = Date.now();

        for (const ev of EVENTS) {
            const seen = state.get(ev.key);

            if (!seen && text && ev.re.test(text)) {
                // Already in the feed? Then there is nothing to be early about:
                // the Clerk has already timestamped it.
                if (clerkReported(ev.key)) { state.set(ev.key, { firedAt: now, live: false }); continue; }
                state.set(ev.key, { firedAt: now, time: stamp(now), live: true });
                const tm = document.getElementById(`${ev.key}-time`);
                if (tm) tm.textContent = stamp(now);
                const hit = ev.re.exec(text);
                const heard = text.slice(Math.max(0, hit.index - 80), hit.index + hit[0].length + 120).replace(/\s+/g, ' ').trim();
                showCaptionSource(ev.key, true, heard, stamp(now), hit[0]);
                revealSection(ev);
                continue;
            }
            if (seen && seen.live) {
                if (clerkReported(ev.key) || now - seen.firedAt > MAX_VISIBLE_MS) {
                    seen.live = false;
                    showCaptionSource(ev.key, false);
                    try { updateSourceManifest(ev.mode); } catch (_) {}   // the Clerk's entry takes the manifest back
                    const tm = document.getElementById(`${ev.key}-time`);
                    if (tm && tm.textContent.trim() === seen.time) tm.textContent = '';
                }
            }
        }
    }

    // The section renderers need this: while captions have revealed a section
    // and the feed has not caught up, they must not claim there is no
    // information. There is -- it just has not been published yet.
    window.__captionLive = (key) => {
        const seen = state.get(key);
        return !!(seen && seen.live);
    };

    setInterval(tick, POLL_MS);
    tick();
})();

// ── HLS PiP; always-on live feed, click to expand ───────────────────────────
// Moved to lib/floor-feed.js so the Senate board can use the same player when a
// Senate floor video source exists. Behaviour is unchanged; only the stream
// endpoint became an argument.
FloorFeed.init({ hlsUrl: 'https://api.evanhollander.org/house-floor/api/hls-url', ...(window.__replay ? window.__replay.floorFeedOpts : {}) });

// ── Current floor speaker ─────────────────────────────────────────────────────
// The House caption feed labels every turn "UNIDENTIFIED SPEAKER:" and the floor
// camera carries no chyron, so this name is always INFERRED from the
// parliamentary ritual in the caption text; see lib/floor-speaker.js for how,
// and why roughly a quarter of turns legitimately cannot be resolved at all.
//
// Two rules follow from that and neither is cosmetic:
//   1. A weak guess must LOOK weak. The resolver returns a confidence and the
//      most common failure is a manager yielding without the chair re-recognising,
//      which leaves the manager's name attached to somebody else's speech.
//   2. No guess must clear the line. Leaving the previous member's face up while
//      a live camera points at a different person is the one genuinely misleading
//      thing this panel could do.
(function initFloorSpeaker() {
    const row   = document.getElementById('pip-speaker');
    const photo = document.getElementById('pip-speaker-photo-wrap');
    const name  = document.getElementById('pip-speaker-name');
    const meta  = document.getElementById('pip-speaker-meta');
    if (!row || !photo || !name || !meta) return;

    // The Clerk rewrites the caption blob irregularly; 78s gaps were measured
    // live; and that delay is not ours to remove. Polling hard at least stops us
    // adding to it: the API answers a 304 from its own parse, so this is cheap.
    const POLL_MS = 8000;
    const CONFIDENT = 0.6;   // below this the resolver is carrying a stale attribution
    // Past this much UNWATCHED time, the member on camera has plausibly changed
    // without us having seen it, so the page says so instead of presenting a name
    // as current. See uncoveredSeconds(); this is not simply the age of the
    // server's text.
    const STALE_AFTER_S = 45;
    // How long a hand-off read off the live caption track stays authoritative.
    const LIVE_HANDOFF_TTL_MS = 3 * 60 * 1000;
    // A live track with no new cues for this long has stalled (paused video, ended
    // stream) and stops counting as coverage, however long it ran before.
    const LIVE_DEAD_AFTER_MS = 30000;
    // How far the sidecar's CONTENT trails the live caption track, on top of how
    // long ago the file was written. Measured against a real hand-off: the sidecar
    // named the previous speaker for 57 seconds after the video's own caption track
    // had carried the new recognition, while reporting itself freshly written.
    //
    // Counting only the write age let the row assert a name it could not know was
    // current; silently, because the shortfall looked small. On a page that has
    // just loaded, with the live track having watched almost nothing yet, the true
    // exposure is closer to two minutes.
    const SIDECAR_CONTENT_LAG_S = 60;
    let timer = null;
    let lastPhotoId;   // undefined = nothing rendered yet; null = deliberately blank

    const clear = () => { row.hidden = true; lastPhotoId = undefined; };

    const formatCaptionAge = (s) => (s < 90 ? `${s}s` : `${Math.round(s / 60)}m`);

    // How much of the recent past nothing was watching.
    //
    // The server's answer is current as of `captionAge` seconds ago, because the
    // Clerk rewrites captions.vtt only every 70-78s. But the video's own caption
    // track has been read continuously since the stream loaded, and a hand-off in
    // that window would have been caught. So the name is only really behind by the
    // part of the gap the live track was not there for; which after a minute or so
    // of watching is nothing at all.
    //
    // Reporting the raw age instead said "55s behind" while the live track was
    // wide awake and would have seen any change the moment it was spoken.
    function uncoveredSeconds(captionAge) {
        if (captionAge === null) return null;
        const meta = typeof window.__liveCaptionMeta === 'function' ? window.__liveCaptionMeta() : null;
        const watching = meta && meta.firstCueAt && (Date.now() - meta.lastCueAt) < LIVE_DEAD_AFTER_MS;
        const coverage = watching ? Math.round((Date.now() - meta.firstCueAt) / 1000) : 0;
        return Math.max(0, captionAge + SIDECAR_CONTENT_LAG_S - coverage);
    }

    // Server state, kept so the live path can resolve against it. The bindings are
    // the load-bearing part: a live "THE GENTLEMAN FROM ARKANSAS IS RECOGNIZED"
    // means nothing without knowing who controls Arkansas's time on this measure,
    // and the line that established that scrolled past hours ago.
    let serverData = null;
    let liveRoster = null;
    // The last hand-off seen on the live track: where it sat in the stream, and
    // when it was first seen there. Both are needed; the position identifies the
    // hand-off, the timestamp says whether it is newer than the server's snapshot.
    let liveHandoffAt = 0;
    // Which institutional mark the floor is currently in, and since when; see
    // markHasSettled() for why the row waits before believing it.
    let markKind = null;
    let markSince = 0;

    // The roster is needed client-side to fuzzy-match surnames out of live captions.
    // Fetched once; the Clerk publishes it monthly.
    async function ensureRoster() {
        if (liveRoster) return liveRoster;
        try {
            const r = await fetch('https://api.evanhollander.org/house-floor/api/member-data');
            const j = await r.json();
            const built = globalThis.HouseFloorSpeaker?.buildRoster(j.xmlData || '');
            if (built && built.length) liveRoster = built;
        } catch {}
        return liveRoster;
    }

    // Re-resolve from the video's own caption track whenever new text arrives.
    // Falls back silently: if the live tail holds no hand-off, or the roster has not
    // loaded, the server's slower answer stands rather than blanking the row.
    function tryLive() {
        const H = globalThis.HouseFloorSpeaker;
        if (!H || !liveRoster || !serverData || !serverData.available) return null;
        const text = typeof window.__liveCaptionText === 'function' ? window.__liveCaptionText() : '';
        if (!text) return null;
        const seed = {};
        for (const b of serverData.bindings || []) {
            const m = liveRoster.find((r) => r.bioguideId === b.bioguideId);
            if (m) seed[b.state] = m;
        }
        try { return H.resolveLiveFloor(text, liveRoster, seed); } catch { return null; }
    }

    function renderPhoto(bioguideId) {
        // Only rebuild the <img> when the member actually changes, so the fade-in
        // does not restart on every poll of the same speaker. The sentinel is
        // undefined rather than null because null is a real state; "show the
        // placeholder, no member"; and starting there made the first blanking a
        // no-op, leaving an empty grey square where the placeholder should be.
        if (bioguideId === lastPhotoId) return;
        lastPhotoId = bioguideId;
        if (row) { if (bioguideId) row.dataset.openMember = bioguideId; else delete row.dataset.openMember; }
        const url = bioguideId ? buildBioguidePhotoUrl(bioguideId) : '';
        photo.innerHTML = `<span class="pip-speaker-placeholder">${MEMBER_PHOTO_PLACEHOLDER}</span>` +
            (url ? `<img class="pip-speaker-photo" src="${url}" alt="" data-img="fade">` : '');
    }

    function render(data) {
        if (data) serverData = data;
        if (!serverData || !serverData.available) return clear();

        // The video's caption track is ahead of the sidecar the server parses, so a
        // hand-off found there supersedes the server's answer outright; including
        // its staleness, which no longer applies to a name read off the live stream.
        const live = tryLive();

        // How fresh the live track's latest floor-moving event is.
        //
        // This used to be worked out further down and only for a live result that
        // named a MEMBER, which left the other two branches testing `live` itself;
        // the clerk one preferring it whenever it was non-null, the chair one
        // requiring it to be null. Neither is a question about time, and `live` is
        // non-null almost continuously: the buffer is a rolling window of the last
        // few minutes of floor speech, and nearly any stretch of that contains
        // something that moves the floor. So "there is no live result at all" is a
        // condition that essentially never holds while the House is sitting, and
        // the Speaker's seal and the reading clerk's quill had never once appeared.
        //
        // The clerk and the chair hold the floor exactly as a member does; today's
        // timeline is 101 member turns, 93 chair, 6 clerk; so they get the member
        // rule: the live track wins while its last event is recent enough to still
        // be the latest one, and after that the server, which has had time to catch
        // up, takes it back.
        //
        // A live event wins for as long as it can be trusted to be the latest one,
        // and is not weighed against the server's timestamp at all. That comparison
        // was the bug behind the row running a minute and a half late: the sidecar's
        // Last-Modified is when the file was WRITTEN, not how current its contents
        // are. Caught live, it had been rewritten one second earlier and still named
        // the previous speaker while the video's own caption track had already
        // carried the next recognition, so treating a fresh write as fresher
        // knowledge handed every hand-off back to the slow source.
        //
        // The live track is strictly ahead of the sidecar—same words, sooner—so
        // an event seen there is never behind it. The only way it goes stale is if a
        // LATER event was missed, worded in some way the patterns do not cover yet,
        // which is a thing that keeps happening. So it expires, and the window is
        // shorter than the gap between one-minute speeches: a missed hand-off costs
        // a few minutes at worst rather than the rest of the session.
        let liveFresh = false;
        if (live && typeof live.fromEnd === 'number') {
            const cmeta = typeof window.__liveCaptionMeta === 'function' ? window.__liveCaptionMeta() : null;
            const pos = cmeta ? cmeta.totalChars - live.fromEnd : -1;
            liveHandoffAt = typeof window.__liveCaptionTimeAt === 'function'
                ? window.__liveCaptionTimeAt(pos) : 0;
            liveFresh = liveHandoffAt > 0 && (Date.now() - liveHandoffAt) < LIVE_HANDOFF_TTL_MS;
        }

        // The House rising beats everything, and is tested BEFORE the "nobody is
        // speaking" bail-out below. An adjourned House is precisely when there is no
        // current speaker, so bailing on that first threw this branch away every
        // time and left the row hidden instead of saying the House had risen.
        //
        // The live track carries the Speaker's declaration seconds after it is
        // spoken, while the broadcast API still claims the stream is live: hours
        // after tonight's gavel it still reported isLiveBroadcast "True" with an
        // empty endDate.
        const adjourned = (live && (live.basis === 'adjourned' || live.basis === 'recess'))
            ? live
            : (serverData.sessionState && serverData.sessionState !== 'in-session'
                ? { basis: serverData.sessionState, sessionUntil: serverData.sessionUntil }
                : null);
        // Nothing to say once the House has risen. The video is showing the Clerk's
        // own "not in session" slate, which states it and says when they return, so
        // a line repeating that is noise; the detection still matters, because
        // without it the last member of the night stays named over that slate.
        if (adjourned) return clear();

        if (!serverData.current) return clear();

        // The reading clerk announcing a measure. Their own mark replaces the
        // member photograph, and only while they are actually speaking, so it
        // identifies a voice rather than decorating the panel. Before this, clerk
        // turns were skipped entirely and the previous member kept the row through
        // the whole reading.
        // The presiding officer. The Speaker and the Chair
        // of the Committee of the Whole gets the generic silhouette, because that
        // role rotates among members all day and naming them would be a guess.
        const H = globalThis.HouseFloorSpeaker;
        // How much of the floor the server's snapshot has not accounted for. The
        // present-tense marks below need this to be small; the member name below
        // them does not, and reports its own lateness instead.
        const rawAge = typeof serverData.captionAgeSeconds === 'number' ? serverData.captionAgeSeconds : null;
        const uncovered = uncoveredSeconds(rawAge);
        const serverFresh = uncovered === null || uncovered <= STALE_AFTER_S;
        const role = H ? H.floorRole(live, liveFresh, serverData.current, serverFresh) : 'member';

        // Let an institutional mark settle before showing it. The chair speaks in
        // one-sentence bursts, so without this the Speaker's seal flashes on for
        // two seconds and off again; right every time, and unreadable. Holding
        // the row as it is means the member who actually has the floor stays put
        // through the chair's interjection, which is what a viewer expects.
        if (markKind !== role) { markKind = role; markSince = Date.now(); }
        if (H && !H.markHasSettled(role, markSince, Date.now())) return;

        if (role === 'chair') {
            row.classList.remove('is-uncertain', 'is-stale', 'is-unknown', 'is-clerk');
            row.classList.add('is-presiding');
            // Whichever source actually said so. The live track carries its own
            // reading of who is in the chair, and when it is the one being
            // believed, the server's is a minute or two out of date.
            const inCommittee = (live && live.basis === 'chair' && live.presiding)
                ? live.presiding === 'chair'
                : serverData.current.presiding === 'chair';
            name.textContent = inCommittee ? 'The Chair' : 'The Speaker';
            meta.textContent = inCommittee ? 'committee of the whole' : 'presiding';
            const want = inCommittee ? 'chair' : 'speaker';
            if (lastPhotoId !== want) {
                lastPhotoId = want;
                // a gavel for the Speaker and for the Chair of the Committee of the Whole alike (Font Awesome's "legal", via Wikimedia Commons, drawn in the text colour); the name and the line under it say which
                photo.innerHTML = `<span class="pip-speaker-gavel">${GAVEL_SVG}</span>`;
            }
            row.title = inCommittee
                ? 'the Chair of the Committee of the Whole is presiding'
                : 'the Speaker, or a Speaker pro tempore, is presiding';
            row.hidden = false;
            return;
        }
        row.classList.remove('is-presiding');

        if (role === 'clerk') {
            row.classList.remove('is-uncertain', 'is-stale', 'is-unknown');
            row.classList.add('is-clerk');
            name.textContent = CHAMBER.readingClerk;
            // What the chair actually asked for; they read titles, but also
            // designate resolutions, report amendments and call the roll. Falls back
            // to the generic only when the instruction could not be read.
            const clerkAction = (live && live.basis === 'clerk' ? live.clerkAction : serverData.current.clerkAction);
            meta.textContent = clerkAction || 'reading the measure';
            if (lastPhotoId !== 'clerk') { lastPhotoId = 'clerk'; photo.innerHTML = CLERK_QUILL; }
            row.title = 'the reading clerk is announcing the measure';
            row.hidden = false;
            return;
        }
        row.classList.remove('is-clerk');

        // A member named on the live track, while that naming is still the latest
        // thing the track has to say. See liveFresh above for why it expires.
        const useLive = liveFresh && !!(live && live.member);

        const cur = useLive
            ? { member: live.member, basis: live.basis, confidence: 0.9 }
            : serverData.current;
        const member = cur.member;
        const conf = typeof cur.confidence === 'number' ? cur.confidence : 0;

        const age = useLive ? 0 : uncovered;
        const stale = age !== null && age > STALE_AFTER_S;

        row.classList.toggle('is-uncertain', !!member && conf < CONFIDENT);
        row.classList.toggle('is-unknown', !member);
        row.classList.toggle('is-stale', stale);
        // Reveal before writing the name. The fitting check below measures the
        // rendered text, and a display:none element reports every width as 0, so
        // measuring first silently compared 0 > 0 and never shortened anything.
        row.hidden = false;

        if (member) {
            const party = (member.party || '').toUpperCase();
            const cls = party === 'R' ? 'r' : party === 'D' ? 'd' : 'i';
            // The surname is the half that identifies a member, and it is the half an
            // ellipsis eats first: "Mariannette Miller-M…" at the panel's 220px floor.
            // Drop the given name to an initial instead, and only when it does not fit.
            name.textContent = `${member.first || ''} ${member.last || ''}`.trim();
            if (member.first && member.last && name.scrollWidth > name.clientWidth) {
                name.textContent = `${member.first.trim().charAt(0)}. ${member.last}`;
            }
            meta.innerHTML = `<span class="pip-speaker-party-${cls}">${escapeHtml(party || '?')}-${escapeHtml(member.state || '')}</span>` +
                (conf < CONFIDENT ? ' · unconfirmed' : '') +
                (stale ? ` · up to ${formatCaptionAge(age)} behind` : '');
            renderPhoto(member.bioguideId);
        } else {
            // The chair recognised somebody without naming them. Say exactly that,
            // and show the state when the captions gave one; "one of 52 from
            // California" is still more than nothing.
            // Kept short on purpose: the PiP floors at 220px wide and
            // "Unidentified speaker" measured exactly to the pixel there, so any
            // font shift would have clipped it. The detail lives on the line below.
            name.textContent = 'Unidentified';
            meta.textContent = cur.candidateState
                ? `${cur.candidateState}${cur.candidates ? ` · 1 of ${cur.candidates}` : ''}`
                : 'not named aloud';
            renderPhoto(null);
        }

        row.title = [
            useLive ? 'from the live caption track in the video stream'
                : stale ? `up to ${formatCaptionAge(age)} of the floor has not been watched yet`
                : rawAge !== null ? `server text ${formatCaptionAge(rawAge)} old, covered since by the live caption track`
                : null,
            member ? `${member.first} ${member.last} (${member.party}-${member.state})` : 'Not identified in the captions',
            cur.basis ? `basis: ${cur.basis}` : null,
            typeof cur.confidence === 'number' ? `confidence: ${Math.round(cur.confidence * 100)}%` : null,
        ].filter(Boolean).join('\n');

        row.hidden = false;
    }

    function poll() {
        if (document.hidden) return schedule();
        ensureRoster();
        fetch('https://api.evanhollander.org/house-floor/api/floor-speaker?limit=1')
            .then(r => r.json())
            .then(render)
            .catch(() => { /* leave the last state; a blip should not blank the line */ })
            .finally(schedule);
    }

    // New caption text arrives every few hundred milliseconds. Re-rendering is
    // cheap and idempotent, and this is what makes the name change at the moment
    // the chair is heard to recognise somebody.
    window.__onLiveCaptionText = () => { if (serverData) render(null); };

    function schedule() {
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(poll, POLL_MS);
    }

    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
    poll();

    // The level meter is shared with the Senate board: lib/speaker-meter.js.
    SpeakerMeter.init(row);
})();

// ── Hash routing for Build Vote Recs modal ───────────────────────────────────
// Open modal if URL already has the hash on load; handle back/forward navigation.
window.addEventListener('popstate', () => {
    if (location.hash === '#build-vote-recs') {
        openVoteRecsModal();
    } else {
        closeVoteRecsModal();
    }
});

document.addEventListener('DOMContentLoaded', () => {
    if (location.hash === '#build-vote-recs') openVoteRecsModal();
});

// Start the application
document.addEventListener('DOMContentLoaded', init);

// ── Suggestion drawer ─────────────────────────────────────────────────────────
// Moved to lib/suggest-box.js so both boards get it. It wires itself on
// DOMContentLoaded and needs no call from here.

// Started last: loadCommitteeMeetings reads `eastern`, a const declared above, and a call before its line has run is a ReferenceError that stops the
// whole script (it did, the first time these were written higher up). The Clerk changes both through the day: a petition gains a signature, a meeting
// is added.
loadCommitteeMeetings();
PipelinePanel.mount({ base: 'https://api.evanhollander.org/house-floor/api', board: 'house' });
// The contents list at the left of the page (lib/toc.js), where there is room for it. The top item is the live floor, today's sitting or the last sitting day.
Toc.mount({
    items: [
        { id: '', label: 'Last sitting day' }, { id: 'proceedings', label: 'Floor proceedings' }, { id: 'vote-series-panel', label: 'Vote series' }, { id: 'whip-updates', label: `${whipWord('name')} notices` },
        { id: 'absentee', label: 'Missing members' }, { id: 'bills', label: 'Bills this week' }, { id: 'twitter', label: 'Reporters' }, { id: 'voting-calendar', label: 'House calendar' },
        { id: 'airport-delays', label: 'Airport delays' }, { id: 'party-breakdown', label: 'Balance of power' }, { id: 'committee-meetings', label: 'Committee meetings' },
        { id: 'discharge-petitions', label: 'Member-initiated action' }, { id: 'pipeline', label: 'Waiting for the floor' }, { id: 'appropriations', label: 'Appropriations' }, { id: 'data-sources', label: 'Sources' },
    ],
    topLabel: () => Toc.topLabel({
        live: !document.body.classList.contains('recess-mode'),
        todayLabel: document.getElementById('today-house')?.classList.contains('has-data') ? document.getElementById('today-house-label')?.textContent : '',
        session: document.getElementById('session-text')?.textContent,
    }),
});
paintBillsWeekLabels();   // the contents list has just been built; the bills may already be in
loadDischargePetitions();
loadPrivileged();
setInterval(() => { if (!document.hidden) loadPrivileged(); }, 90000);
globalThis.__leadership = Leadership.mount({ base: 'https://api.evanhollander.org/house-floor/api', board: 'house', photoUrlFor: buildBioguidePhotoUrl, getControl: () => globalThis.__boardControl, placeholder: MEMBER_PHOTO_PLACEHOLDER });
loadDischargeCalendar();
AppropsPanel.mount({ base: 'https://api.evanhollander.org/house-floor/api', votingDays: true });
SpeakerPanel.mount({ base: 'https://api.evanhollander.org/house-floor/api', placeholder: MEMBER_PHOTO_PLACEHOLDER });
OpeningDay.mount();
// the amendments search box of the debate panel (the modal's is mounted when it is built)
document.querySelectorAll('[data-amdt-search]').forEach(i => SearchField.mount(i, AMDT_SEARCH));
setInterval(loadCommitteeMeetings, 10 * 60 * 1000);
setInterval(loadDischargePetitions, 10 * 60 * 1000);
setInterval(loadDischargeCalendar, 15 * 60 * 1000);

// The Committees window (lib/committee-window.js): the directory of House committees and a window for each, opened from any committee chip. Everything in it comes from the Clerk's Member roster and meetings calendar.
if (globalThis.CommitteeWindow) CommitteeWindow.init({
    roster: async () => {
        const doc = parseMemberDataXml(await getMemberDataXml());
        const out = [];
        doc.querySelectorAll('member').forEach((el) => {
            const m = memberMatchFromElement(el);
            if (!m.bioguideId || m.state === 'XX') return;
            const dist = (el.querySelector('statedistrict')?.textContent.trim().match(/^[A-Z]{2}(\d\d)$/) || [])[1] || '';
            out.push({
                id: m.bioguideId, first: m.firstName, last: m.lastName, party: m.party, state: m.state, district: dist.replace(/^00$/, 'AL'),
                committees: [...el.querySelectorAll('committee-assignments > committee')].map((c) => ({ code: c.getAttribute('comcode'), rank: Number(c.getAttribute('rank')) || 0, lead: c.getAttribute('leadership') || '' })),
                subcommittees: [...el.querySelectorAll('committee-assignments > subcommittee')].map((c) => ({ code: c.getAttribute('subcomcode'), rank: Number(c.getAttribute('rank')) || 0, lead: c.getAttribute('leadership') || '' })),
            });
        });
        return out;
    },
    today: () => _committee,
    calendar: () => fetch('https://api.evanhollander.org/house-floor/api/calendar-committees').then((r) => (r.ok ? r.json() : null)),
    site: (code) => fetch('https://api.evanhollander.org/house-floor/api/committee-site?code=' + encodeURIComponent(code)).then((r) => (r.ok ? r.json() : null)),
    known: (date, events) => events.forEach((e) => _committeeExtra.set(e.id, { ...e, date })),   // the days after today, so a meeting there opens the meeting window too
    day: (date) => fetch('https://api.evanhollander.org/house-floor/api/committee-meetings?date=' + encodeURIComponent(date)).then((r) => (r.ok ? r.json() : null)),
    bills: () => [['Under a special rule', billsData.ruleBills], ['Under suspension', billsData.suspensionBills], ['May be considered', billsData.mayBeConsideredBills], ['Also on the floor', billsData.alsoOnFloorBills]].flatMap(([group, list]) => (list || []).map((b) => ({ ...b, group }))),
});

// The Members modal (lib/members.js): the Clerk's roster gives a Member's first name (the roll call files carry only a surname) and district. Former Members are not on it, so they show as their surname with the dates they served.
if (globalThis.Members) Members.init({
    meetings: () => (_committee && Array.isArray(_committee.events) ? { date: _committee.date, events: _committee.events } : null),
    floor: () => {   // this week's bills (the Bills This Week panel's), each with its sponsor: SPONSOR ONLY, no cosponsors
        if (!billsFullyEnriched) return null;   // the quick first pass carries no sponsors yet: say "loading", not "none"
        if (billsWeekAge() > 0) return [];   // the panel is showing an earlier week's schedule (none posted for this one yet): nothing is on the floor this week
        const groups = [['Under a special rule', billsData.ruleBills], ['Under suspension', billsData.suspensionBills], ['May be considered', billsData.mayBeConsideredBills], ['Also on the floor', billsData.alsoOnFloorBills]];
        const out = [];
        for (const [group, list] of groups) for (const b of list || []) if (b && b.id && b.sponsor && b.sponsor.bioguideId) out.push({ id: b.id, title: b.title || b.shortTitle || '', sponsorId: b.sponsor.bioguideId, status: b.status || '', group });
        return out;
    },
    recordRead: (slot) => globalThis.BillRecord && BillRecord.wire(slot, crecGranule, crecFast),
    record: crecIndex,   // each Member's latest remarks on the floor, from the Congressional Record
    profile: (id) => fetch(`https://api.evanhollander.org/house-floor/api/member-profile?id=${encodeURIComponent(id)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    snapshot: (congress) => fetch(`https://api.evanhollander.org/house-floor/api/member-stats?congress=${congress}`).then((r) => (r.ok ? r.json() : null)),   // the nightly snapshot
    rolls: (congress, after) => fetch(`https://api.evanhollander.org/house-floor/api/member-rolls?congress=${congress}&after=${encodeURIComponent(after || '')}`).then((r) => (r.ok ? r.json() : null)),   // the roll calls since the snapshot
    discharge: {   // the petitions the Discharge Petitions panel loaded, and each one's signers (the same endpoint as the panel's signer window)
        list: () => (_discharge && Array.isArray(_discharge.petitions) && _discharge.petitions.length ? _discharge.petitions : null),
        needed: 218,
        load: (() => { let p = null; return () => (p = p || fetch('https://api.evanhollander.org/house-floor/api/discharge-petitions').then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((d) => d.petitions || []).catch(() => { p = null; return null; })); })(),   // the petition list, when the page's own panel has not loaded it yet
        signers: (id) => fetch(`https://api.evanhollander.org/house-floor/api/discharge-petition?id=${encodeURIComponent(id)}`).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((d) => d.signers || []),
    },   // today's, as the Committee Meetings panel loaded them
    roster: async () => {
        const doc = parseMemberDataXml(await getMemberDataXml());
        const map = new Map();
        doc.querySelectorAll('member').forEach((el) => {
            const m = memberMatchFromElement(el);
            if (!m.bioguideId) return;
            const t = (sel) => { const n = el.querySelector(sel); return n ? n.textContent.trim() : ''; };
            const HOB = { CHOB: 'Cannon', LHOB: 'Longworth', RHOB: 'Rayburn' };
            const sworn = el.querySelector('sworn-date');
            const swornOn = sworn && /^\d{8}$/.test(sworn.getAttribute('date') || '') ? sworn.getAttribute('date') : '';
            map.set(m.bioguideId, {
                first: m.firstName, last: m.lastName, district: ((t('statedistrict').match(/^[A-Z]{2}(\d\d)$/) || [])[1] || '').replace(/^00$/, 'AL'),   // RI01 -> 01 (shown RI-01), AK00 -> AL
                official: t('official-name'), town: m.town,
                office: t('office-room') ? `${t('office-room')} ${HOB[t('office-building')] || t('office-building')}` : '',
                phone: t('phone'),
                committees: [...el.querySelectorAll('committee-assignments > committee')].map((c) => ({ code: c.getAttribute('comcode'), rank: Number(c.getAttribute('rank')) || 0, lead: c.getAttribute('leadership') || '' })),
                subcommittees: [...el.querySelectorAll('committee-assignments > subcommittee')].map((c) => ({ code: c.getAttribute('subcomcode'), rank: Number(c.getAttribute('rank')) || 0, lead: c.getAttribute('leadership') || '' })),
                sworn: swornOn ? new Date(+swornOn.slice(0, 4), +swornOn.slice(4, 6) - 1, +swornOn.slice(6)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '',
            });
        });
        return map;
    },
});

// When the whip's name changes on the page (lib/whip-label.js), redraw the words that script put in and are not marked for it: empty panels, the contents list.
if (globalThis.WhipLabel) {
    globalThis.WhipLabel.onChange(() => {
        const label = `${whipWord('name')} notices`;
        document.querySelectorAll('.toc-list a[href="#whip-updates"]').forEach((a) => { a.dataset.label = label; const sp = a.querySelector('span'); if (sp) sp.textContent = label; });
        if (!whipFloorItems.length) renderWhipNoticesFeed(whipFloorItems);
        try { if (!selectVoteSeries(whipFloorItems)) renderVoteTimeline(whipFloorItems); } catch { /* left as it is */ }
    });
}
