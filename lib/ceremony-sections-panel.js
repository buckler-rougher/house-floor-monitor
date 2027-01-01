// The CEREMONY sections of the Happening Now panel, moved out of app.js (no change to what they do): the oath, messages, electoral count, sine die, joint session and meeting, and tellers.
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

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
