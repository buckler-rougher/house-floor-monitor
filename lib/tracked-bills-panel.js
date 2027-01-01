// TRACKED BILLS, their alerts (notifications) and the MOTION TO RECOMMIT outcomes, moved out of app.js (no change to what they do).
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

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
