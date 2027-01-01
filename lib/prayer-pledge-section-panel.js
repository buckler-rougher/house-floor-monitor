// The SILENCE, PRAYER and PLEDGE sections of the Happening Now panel, moved out of app.js (no change to what they do).
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

// Update silence section with honoree information
function updateSilenceSection(items) {
    if (!elements.silenceTitle || !items || items.length === 0) return;

    const silenceItem = items.find(item =>
        /moment of silence/i.test(item.description) || /\bsilence\b/i.test(item.description)
    );

    if (!silenceItem) {
        elements.silenceTitle.textContent = 'Moment of Silence';
        if (elements.silenceDescription) elements.silenceDescription.textContent = '';
        if (elements.silenceTime) elements.silenceTime.textContent = '';
        return;
    }

    // Full proceedings text e.g.
    // "MOMENT OF SILENCE - The House observed a moment of silence in honor of the victims of..."
    const fullText = silenceItem.description.replace(/\s+/g, ' ').trim();

    // Strip the "MOMENT OF SILENCE - " prefix to get the body sentence
    const body = fullText.replace(/^MOMENT OF SILENCE\s*[-–]\s*/i, '').trim();

    // Extract a short title from the body ("in honor of X" / "for X" / "in memory of X")
    const honorMatch = body.match(/in (?:honor|memory|memoriam) of (.+?)(?:\.|,|$)/i)
                    || body.match(/for (?:the )?(.+?)(?:\.|,|$)/i);
    const shortTitle = honorMatch ? honorMatch[1].trim() : 'Moment of Silence';

    if (elements.silenceTitle) elements.silenceTitle.textContent = toTitleCase(shortTitle);
    if (elements.silenceDescription) elements.silenceDescription.textContent = body;

    if (elements.silenceTime && silenceItem.pubDate) {
        const date = new Date(silenceItem.pubDate);
        elements.silenceTime.textContent = date.toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
        });
    }
}

// The Clerk's entry that names a new Chaplain on opening day ("Chaplain of the House of Representatives - Pursuant to ... section 208(a) ... the Chair appointed ...") is the election of an officer, not a prayer.
function isChaplainAppointment(desc) { return /^chaplain of the house of representatives\s*-|section 208\(a\)|duties of the chaplain/i.test(String(desc || '').trim()); }

function updatePrayerSection(items) {
    if (!elements.prayerLeaderTitle || !items) return;
    if (items.length === 0 && !window.__captionLive?.('prayer')) return;   // nothing from the Clerk yet; the captions may have it first

    // Search for prayer-related proceedings
    const prayerItem = items.find(item => {
        const desc = item.description.toLowerCase();
        return !isChaplainAppointment(desc) && (desc.includes('prayer') || desc.includes('chaplain'));
    });

    if (!prayerItem) {
        const live = window.__captionLive?.('prayer');
        // The Clerk reads the name aloud, so during the caption lead it is
        // already in the text that just matched. Four real wordings, taken from
        // the caption tracks of 16 Sep, 8 Sep, 10 Sep and 3 Sep 2026:
        //
        //   THE PRAYER WILL BE OFFERED BY CHAPLAIN KIBBEN.
        //   THE PRAYER WILL BE OFFERED BY CHAPLAIN GIBBONS.
        //   ...BY THE GUEST CHAPLAIN, REVEREND JOHN KELLOGG. CHRIST CHURCH,...
        //   ...BY GUEST CHAPLAIN CANTOR DOCTOR JOEL GLUCK, UNITED BROTHERS...
        //
        // So: the comma after GUEST CHAPLAIN is optional, the affiliation that
        // follows is cut off by either a period or a comma, and the House
        // Chaplain is announced by surname alone. GIBBONS and KIBBEN are the
        // same person on different days -- the captioner's own drift -- so a
        // surname is only ever shown as spoken, never matched to a roster.
        const capText = live && typeof window.__liveCaptionText === 'function'
            ? window.__liveCaptionText() : '';
        const leader = CaptionPanels.prayerLeader(capText);
        const guest = leader && leader.guest ? leader : null, house = leader && !leader.guest ? leader : null;
        if (guest || house) {
            const spoken = spokenNameCase((guest || house).name);
            // A surname the Clerk has already published is the better rendering
            // of the same person: captions say KIBBEN, the Clerk says Margaret
            // Grun Kibben. Only an exact surname match upgrades, so a drifted
            // GIBBONS stays GIBBONS rather than being "corrected" onto someone.
            const surname = (n) => n.trim().split(/\s+/).pop().toLowerCase();
            const named = (house && _lastChaplainName &&
                           surname(_lastChaplainName) === surname(spoken))
                ? _lastChaplainName : spoken;
            elements.prayerLeaderTitle.textContent = guest ? 'Guest Chaplain' : CHAMBER.chaplainTitle;
            elements.prayerLeaderName.textContent = named;
            elements.prayerLeaderDescription.textContent = '';
            elements.prayerTime.textContent = window.__captionTime?.('prayer') || '';
            if (elements.prayerLeaderWebsite) {
                elements.prayerLeaderWebsite.href = guest
                    ? 'https://chaplain.house.gov/chaplaincy/guest_chaplains.html'
                    : 'https://chaplain.house.gov/chaplaincy/index.html';
                elements.prayerLeaderWebsite.textContent = 'https://chaplain.house.gov';
            }
            return;
        }
        elements.prayerLeaderTitle.textContent = live
            ? 'Prayer under way' : 'No Prayer Information';
        elements.prayerLeaderName.textContent = '--';
        elements.prayerLeaderDescription.textContent = live
            ? ''
            : 'No prayer information available in current proceedings.';
        elements.prayerTime.textContent = window.__captionTime?.('prayer') || '';
        if (elements.prayerLeaderWebsite) {
            elements.prayerLeaderWebsite.href = 'https://chaplain.house.gov/chaplaincy/index.html';
            elements.prayerLeaderWebsite.textContent = 'https://chaplain.house.gov';
        }
        return;
    }

    const description = prayerItem.description;
    const pubDate = prayerItem.pubDate;
    const normalizedDescription = description.replace(/\s+/g, ' ').trim();

    // Extract time from pubDate
    if (pubDate) {
        const date = new Date(pubDate);
        const timeStr = date.toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
            second: '2-digit',
            timeZoneName: 'short'
        });
        elements.prayerTime.textContent = timeStr;
    }

    // Determine if it's the House Chaplain or a guest chaplain
    const isGuestChaplain = /guest|invited|offered by/i.test(normalizedDescription) &&
                           !/chaplain\s+margaret|house chaplain/i.test(normalizedDescription);

    const chaplainWebsite = isGuestChaplain
        ? 'https://chaplain.house.gov/chaplaincy/guest_chaplains.html'
        : 'https://chaplain.house.gov/chaplaincy/index.html';

    // Extract chaplain name - handle both house chaplain and guest prayer formats
    let chaplainName = 'Unknown Chaplain';
    const guestMatch = normalizedDescription.match(/(?:today'?s\s+prayer\s+was\s+)?offered\s+by\s+([^,]+)(?:,|$)/i);
    if (guestMatch) {
        chaplainName = guestMatch[1].trim();
    }

    const nameMatch = normalizedDescription.match(/chaplain\s+([^.]+)\./i);
    if (nameMatch) {
        chaplainName = nameMatch[1].trim();
    } else if (!guestMatch) {
        // Fallback to other patterns
        const fallbackMatch = normalizedDescription.match(/(?:by|led\s*by|offered\s*by):?\s*(.+?)(?:\n|,|\.|$)/i);
        if (fallbackMatch) {
            chaplainName = fallbackMatch[1].trim();
        }
    }

    // Remove trailing period if present
    chaplainName = chaplainName.replace(/\.$/, '').trim();

    // Keep the House Chaplain name in sync for the info popup (not guests)
    if (!isGuestChaplain) _lastChaplainName = chaplainName;
    InfoPopup.inline(document.getElementById('prayer-ai-body'), 'prayer', document.getElementById('prayer-ai-source'));   // names the Chaplain

    // Extract additional information - try to get meaningful description
    let additionalInfo = '';
    
    // Try to extract text between the name and the end, skipping common patterns
    const afterNameMatch = normalizedDescription.match(new RegExp(chaplainName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*,\\s*(.+)', 'i'));
    if (afterNameMatch && afterNameMatch[1]) {
        additionalInfo = afterNameMatch[1].trim();
        // Remove common prefixes like "Today's", "The", etc.
        additionalInfo = additionalInfo.replace(/^(Today's|The|A)\s+/i, '');
        // Limit length
        if (additionalInfo.length > 150) {
            additionalInfo = additionalInfo.substring(0, 150) + '...';
        }
    }

    // Update prayer section elements
    elements.prayerLeaderTitle.textContent = isGuestChaplain ? 'Guest Chaplain' : CHAMBER.chaplainTitle;
    elements.prayerLeaderName.textContent = chaplainName;
    elements.prayerLeaderDescription.textContent = additionalInfo || (isGuestChaplain ? 'Leading the House in prayer.' : 'The Chaplain intercedes for Members and asks for blessings on them as they labor to make decisions for the good of the nation.');
    if (elements.prayerLeaderWebsite) {
        elements.prayerLeaderWebsite.href = chaplainWebsite;
        elements.prayerLeaderWebsite.textContent = 'https://chaplain.house.gov';
    }

    // Handle image display
    if (isGuestChaplain) {
        elements.prayerImage.style.display = 'none';
        elements.prayerImage.removeAttribute('src');
        delete elements.prayerImage.dataset.photo;
        elements.prayerImagePlaceholder.style.display = 'flex';
    } else {
        // For House Chaplain, look up photo via Wikipedia using the name from proceedings.
        // Placeholder shows while loading; fades to photo on success; stays on failure.
        elements.prayerImage.alt = `${chaplainName}, House Chaplain`;

        // Same guard as everywhere else: this runs on every poll, and the cached
        // branch below re-applied the same URL each time, so the chaplain's
        // photograph faded out and back on a loop. setMemberPhoto keeps the
        // placeholder in step on failure, which this had to do by hand.
        const applyChaplainPhoto = (url) => {
            setMemberPhoto(elements.prayerImage, url, `${chaplainName}, House Chaplain`,
                elements.prayerImagePlaceholder);
        };

        if (_chaplainPhotoCache?.name === chaplainName) {
            applyChaplainPhoto(_chaplainPhotoCache.url);
        } else {
            elements.prayerImagePlaceholder.style.display = 'flex';
            elements.prayerImage.style.display = 'none';
            (async () => {
                try {
                    const q = encodeURIComponent(chaplainName + ' chaplain');
                    const searchRes = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}&srlimit=1&format=json&origin=*`);
                    if (!searchRes.ok) throw new Error('search failed');
                    const searchData = await searchRes.json();
                    const pageId = searchData?.query?.search?.[0]?.pageid;
                    if (!pageId) throw new Error('no article');

                    const imgRes = await fetch(`https://en.wikipedia.org/w/api.php?action=query&pageids=${pageId}&prop=pageimages&pithumbsize=400&format=json&origin=*`);
                    if (!imgRes.ok) throw new Error('image fetch failed');
                    const imgData = await imgRes.json();
                    const thumbUrl = imgData?.query?.pages?.[pageId]?.thumbnail?.source;
                    if (!thumbUrl) throw new Error('no image');

                    _chaplainPhotoCache = { name: chaplainName, url: thumbUrl };
                    if (elements.prayerImage) applyChaplainPhoto(thumbUrl);
                } catch (_e) {
                    // Photo is optional; placeholder already showing
                }
            })();
        }
    }
}

// Update pledge section with pledge leader information
function updatePledgeSection(items) {
    if (!elements.pledgeLeaderTitle || !items) return;
    if (items.length === 0 && !window.__captionLive?.('pledge')) return;   // nothing from the Clerk yet; the captions may have it first

    // Search for pledge-related proceedings
    const pledgeItem = items.find(item => {
        const desc = item.description.toLowerCase();
        return desc.includes('pledge') || desc.includes('allegiance');
    });

    if (!pledgeItem) {
        const live = window.__captionLive?.('pledge');
        // The Chair names the leader aloud, in one of two forms (15 Sep, 16 Sep, 8 Sep 2026):
        //   THE PLEDGE OF ALLEGIANCE WILL BE LED BY THE GENTLEMAN FROM SOUTH CAROLINA, MR. WILSON.
        //   THE CHAIR WILL LEAD THE HOUSE IN THE PLEDGE OF ALLEGIANCE.
        // The first is turned into the Clerk's own form ("Mr. Wilson of South Carolina") so it resolves the same way.
        const capText = live && typeof window.__liveCaptionText === 'function' ? window.__liveCaptionText() : '';
        const leader = CaptionPanels.pledgeLeader(capText);
        const led = leader && !leader.chair ? leader : null;
        if (led) {
            const named = `${spokenNameCase(led.honorific)}. ${spokenNameCase(led.surname)} of ${spokenNameCase(led.state)}`;
            elements.pledgeLeaderTitle.textContent = 'Pledge Leader';
            elements.pledgeLeaderName.textContent = named.replace(/ of .*$/, '');
            elements.pledgeTime.textContent = window.__captionTime?.('pledge') || '';
            fetchMemberPhotoFromClerkData(named);
            return;
        }
        if (leader && leader.chair) {
            elements.pledgeLeaderTitle.textContent = 'Pledge Leader';
            elements.pledgeLeaderName.textContent = 'The Chair';
            elements.pledgePartyTag.textContent = '';
            elements.pledgeLeaderDetails.textContent = '';
            elements.pledgeLeaderAdditional.textContent = '';
            elements.pledgeTime.textContent = window.__captionTime?.('pledge') || '';
            return;
        }
        elements.pledgeLeaderTitle.textContent = live
            ? 'Pledge under way' : 'No Pledge Information';
        elements.pledgeLeaderName.textContent = '--';
        elements.pledgePartyTag.textContent = '';
        elements.pledgeLeaderDetails.textContent = '';
        elements.pledgeLeaderAdditional.textContent = '';
        elements.pledgeTime.textContent = window.__captionTime?.('pledge') || '';
        return;
    }

    const description = pledgeItem.description;
    const pubDate = pledgeItem.pubDate;

    // Extract time from pubDate
    if (pubDate) {
        const date = new Date(pubDate);
        const timeStr = date.toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
            second: '2-digit',
            timeZoneName: 'short'
        });
        elements.pledgeTime.textContent = timeStr;
    }

    // Extract who is leading the pledge
    const designatedMatch = description.match(/designated\s+(.+?)\s+to\s+lead/i);
    const chairLedMatch = /the\s+chair\s+led/i.test(description);

    if (designatedMatch) {
        let leaderName = designatedMatch[1].trim();
        leaderName = leaderName.replace(/^(?:the\s+honorable|honorable|Mr\.|Ms\.|Mrs\.|Dr\.)\s+/i, '').trim();
        elements.pledgeLeaderTitle.textContent = 'Pledge Leader';
        elements.pledgeLeaderName.textContent = leaderName;
        fetchMemberPhotoFromClerkData(leaderName);
    } else if (chairLedMatch) {
        // "The Chair led"; resolve who the Chair is
        const proTemporeItem = items.find(item => {
            const d = item.description.toLowerCase();
            return d.includes('speaker pro tempore') || d.includes('designated the honorable');
        });

        if (proTemporeItem) {
            // Use the designated Speaker Pro Tempore
            const proMatch = proTemporeItem.description.match(
                /designated\s+the\s+Honorable\s+(.+?)\s+to\s+act/i
            ) || proTemporeItem.description.match(/designated\s+(.+?)\s+to\s+act/i);
            const proName = proMatch ? proMatch[1].trim() : null;
            if (proName) {
                elements.pledgeLeaderTitle.textContent = 'Pledge Leader';
                elements.pledgeLeaderName.textContent = proName;
                fetchMemberPhotoFromClerkData(proName);
                return;
            }
        }

        // No pro tempore; fall back to the elected Speaker
        elements.pledgeLeaderTitle.textContent = 'Pledge Leader';
        elements.pledgeLeaderName.textContent = 'Resolving Speaker...';
        fetchSpeakerAsChair();
    } else {
        const fallbackMatch = description.match(/(?:by|led\s*by):\s*(.+?)(?:\n|,|\.|$)/i);
        if (fallbackMatch) {
            let leaderName = fallbackMatch[1].trim().replace(/^(?:Mr\.|Ms\.|Mrs\.|Dr\.)\s+/i, '');
            elements.pledgeLeaderTitle.textContent = 'Pledge Leader';
            elements.pledgeLeaderName.textContent = leaderName;
            fetchMemberPhotoFromClerkData(leaderName);
        }
    }
}
