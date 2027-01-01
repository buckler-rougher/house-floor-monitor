// The SPEAKER PRO TEMPORE and PRIVILEGE sections of the Happening Now panel, moved out of app.js (no change to what they do).
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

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
