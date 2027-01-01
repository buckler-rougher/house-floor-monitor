// AMENDMENT VOTES (the outcomes of the amendments a bill has had votes on), moved out of app.js (no change to what it does).
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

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
