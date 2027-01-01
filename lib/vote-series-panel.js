// The VOTE SERIES timeline, moved out of app.js (no change to what it does): reading the notices, the series and their statuses, and drawing the timeline.
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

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
