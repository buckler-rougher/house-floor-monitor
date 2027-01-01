// The PARTY BALANCE panel, moved out of app.js (no change to what it does): the House makeup and the party breakdown.
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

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
            bannerFromMemberFile = { text: titleInfo.querySelector('congress-text')?.textContent || `${currentCongress}th Congress`, session: currentSession };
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
