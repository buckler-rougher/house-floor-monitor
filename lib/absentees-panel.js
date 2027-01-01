// The ABSENTEES tracking and list, moved out of app.js (no change to what it does).
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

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
