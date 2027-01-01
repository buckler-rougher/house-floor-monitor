// The JOURNAL section of the Happening Now panel, moved out of app.js (no change to what it does).
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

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
