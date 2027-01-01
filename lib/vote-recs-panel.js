// The VOTE RECOMMENDATIONS window and the Whip recommendation tags, moved out of app.js (no change to what they do).
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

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
