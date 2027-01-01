// The COMMITTEE CHAIR section of the Happening Now panel, moved out of app.js (no change to what it does).
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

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
