// The CURRENT FLOOR SPEAKER card of the House board, moved out of app.js (no change to what it does).
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

// ── Current floor speaker ─────────────────────────────────────────────────────
// The House caption feed labels every turn "UNIDENTIFIED SPEAKER:" and the floor
// camera carries no chyron, so this name is always INFERRED from the
// parliamentary ritual in the caption text; see lib/floor-speaker.js for how,
// and why roughly a quarter of turns legitimately cannot be resolved at all.
//
// Two rules follow from that and neither is cosmetic:
//   1. A weak guess must LOOK weak. The resolver returns a confidence and the
//      most common failure is a manager yielding without the chair re-recognising,
//      which leaves the manager's name attached to somebody else's speech.
//   2. No guess must clear the line. Leaving the previous member's face up while
//      a live camera points at a different person is the one genuinely misleading
//      thing this panel could do.
(function initFloorSpeaker() {
    const row   = document.getElementById('pip-speaker');
    const photo = document.getElementById('pip-speaker-photo-wrap');
    const name  = document.getElementById('pip-speaker-name');
    const meta  = document.getElementById('pip-speaker-meta');
    if (!row || !photo || !name || !meta) return;

    // The Clerk rewrites the caption blob irregularly; 78s gaps were measured
    // live; and that delay is not ours to remove. Polling hard at least stops us
    // adding to it: the API answers a 304 from its own parse, so this is cheap.
    const POLL_MS = 8000;
    const CONFIDENT = 0.6;   // below this the resolver is carrying a stale attribution
    // Past this much UNWATCHED time, the member on camera has plausibly changed
    // without us having seen it, so the page says so instead of presenting a name
    // as current. See uncoveredSeconds(); this is not simply the age of the
    // server's text.
    const STALE_AFTER_S = 45;
    // How long a hand-off read off the live caption track stays authoritative.
    const LIVE_HANDOFF_TTL_MS = 3 * 60 * 1000;
    // A live track with no new cues for this long has stalled (paused video, ended
    // stream) and stops counting as coverage, however long it ran before.
    const LIVE_DEAD_AFTER_MS = 30000;
    // How far the sidecar's CONTENT trails the live caption track, on top of how
    // long ago the file was written. Measured against a real hand-off: the sidecar
    // named the previous speaker for 57 seconds after the video's own caption track
    // had carried the new recognition, while reporting itself freshly written.
    //
    // Counting only the write age let the row assert a name it could not know was
    // current; silently, because the shortfall looked small. On a page that has
    // just loaded, with the live track having watched almost nothing yet, the true
    // exposure is closer to two minutes.
    const SIDECAR_CONTENT_LAG_S = 60;
    let timer = null;
    let lastPhotoId;   // undefined = nothing rendered yet; null = deliberately blank

    const clear = () => { row.hidden = true; lastPhotoId = undefined; };

    const formatCaptionAge = (s) => (s < 90 ? `${s}s` : `${Math.round(s / 60)}m`);

    // How much of the recent past nothing was watching.
    //
    // The server's answer is current as of `captionAge` seconds ago, because the
    // Clerk rewrites captions.vtt only every 70-78s. But the video's own caption
    // track has been read continuously since the stream loaded, and a hand-off in
    // that window would have been caught. So the name is only really behind by the
    // part of the gap the live track was not there for; which after a minute or so
    // of watching is nothing at all.
    //
    // Reporting the raw age instead said "55s behind" while the live track was
    // wide awake and would have seen any change the moment it was spoken.
    function uncoveredSeconds(captionAge) {
        if (captionAge === null) return null;
        const meta = typeof window.__liveCaptionMeta === 'function' ? window.__liveCaptionMeta() : null;
        const watching = meta && meta.firstCueAt && (Date.now() - meta.lastCueAt) < LIVE_DEAD_AFTER_MS;
        const coverage = watching ? Math.round((Date.now() - meta.firstCueAt) / 1000) : 0;
        return Math.max(0, captionAge + SIDECAR_CONTENT_LAG_S - coverage);
    }

    // Server state, kept so the live path can resolve against it. The bindings are
    // the load-bearing part: a live "THE GENTLEMAN FROM ARKANSAS IS RECOGNIZED"
    // means nothing without knowing who controls Arkansas's time on this measure,
    // and the line that established that scrolled past hours ago.
    let serverData = null;
    let liveRoster = null;
    // The last hand-off seen on the live track: where it sat in the stream, and
    // when it was first seen there. Both are needed; the position identifies the
    // hand-off, the timestamp says whether it is newer than the server's snapshot.
    let liveHandoffAt = 0;
    // Which institutional mark the floor is currently in, and since when; see
    // markHasSettled() for why the row waits before believing it.
    let markKind = null;
    let markSince = 0;

    // The roster is needed client-side to fuzzy-match surnames out of live captions.
    // Fetched once; the Clerk publishes it monthly.
    async function ensureRoster() {
        if (liveRoster) return liveRoster;
        try {
            const r = await fetch('https://api.evanhollander.org/house-floor/api/member-data');
            const j = await r.json();
            const built = globalThis.HouseFloorSpeaker?.buildRoster(j.xmlData || '');
            if (built && built.length) liveRoster = built;
        } catch {}
        return liveRoster;
    }

    // Re-resolve from the video's own caption track whenever new text arrives.
    // Falls back silently: if the live tail holds no hand-off, or the roster has not
    // loaded, the server's slower answer stands rather than blanking the row.
    function tryLive() {
        const H = globalThis.HouseFloorSpeaker;
        if (!H || !liveRoster || !serverData || !serverData.available) return null;
        const text = typeof window.__liveCaptionText === 'function' ? window.__liveCaptionText() : '';
        if (!text) return null;
        const seed = {};
        for (const b of serverData.bindings || []) {
            const m = liveRoster.find((r) => r.bioguideId === b.bioguideId);
            if (m) seed[b.state] = m;
        }
        try { return H.resolveLiveFloor(text, liveRoster, seed); } catch { return null; }
    }

    function renderPhoto(bioguideId) {
        // Only rebuild the <img> when the member actually changes, so the fade-in
        // does not restart on every poll of the same speaker. The sentinel is
        // undefined rather than null because null is a real state; "show the
        // placeholder, no member"; and starting there made the first blanking a
        // no-op, leaving an empty grey square where the placeholder should be.
        if (bioguideId === lastPhotoId) return;
        lastPhotoId = bioguideId;
        if (row) { if (bioguideId) row.dataset.openMember = bioguideId; else delete row.dataset.openMember; }
        const url = bioguideId ? buildBioguidePhotoUrl(bioguideId) : '';
        photo.innerHTML = `<span class="pip-speaker-placeholder">${MEMBER_PHOTO_PLACEHOLDER}</span>` +
            (url ? `<img class="pip-speaker-photo" src="${url}" alt="" data-img="fade">` : '');
    }

    function render(data) {
        if (data) serverData = data;
        if (!serverData || !serverData.available) return clear();

        // The video's caption track is ahead of the sidecar the server parses, so a
        // hand-off found there supersedes the server's answer outright; including
        // its staleness, which no longer applies to a name read off the live stream.
        const live = tryLive();

        // How fresh the live track's latest floor-moving event is.
        //
        // This used to be worked out further down and only for a live result that
        // named a MEMBER, which left the other two branches testing `live` itself;
        // the clerk one preferring it whenever it was non-null, the chair one
        // requiring it to be null. Neither is a question about time, and `live` is
        // non-null almost continuously: the buffer is a rolling window of the last
        // few minutes of floor speech, and nearly any stretch of that contains
        // something that moves the floor. So "there is no live result at all" is a
        // condition that essentially never holds while the House is sitting, and
        // the Speaker's seal and the reading clerk's quill had never once appeared.
        //
        // The clerk and the chair hold the floor exactly as a member does; today's
        // timeline is 101 member turns, 93 chair, 6 clerk; so they get the member
        // rule: the live track wins while its last event is recent enough to still
        // be the latest one, and after that the server, which has had time to catch
        // up, takes it back.
        //
        // A live event wins for as long as it can be trusted to be the latest one,
        // and is not weighed against the server's timestamp at all. That comparison
        // was the bug behind the row running a minute and a half late: the sidecar's
        // Last-Modified is when the file was WRITTEN, not how current its contents
        // are. Caught live, it had been rewritten one second earlier and still named
        // the previous speaker while the video's own caption track had already
        // carried the next recognition, so treating a fresh write as fresher
        // knowledge handed every hand-off back to the slow source.
        //
        // The live track is strictly ahead of the sidecar—same words, sooner—so
        // an event seen there is never behind it. The only way it goes stale is if a
        // LATER event was missed, worded in some way the patterns do not cover yet,
        // which is a thing that keeps happening. So it expires, and the window is
        // shorter than the gap between one-minute speeches: a missed hand-off costs
        // a few minutes at worst rather than the rest of the session.
        let liveFresh = false;
        if (live && typeof live.fromEnd === 'number') {
            const cmeta = typeof window.__liveCaptionMeta === 'function' ? window.__liveCaptionMeta() : null;
            const pos = cmeta ? cmeta.totalChars - live.fromEnd : -1;
            liveHandoffAt = typeof window.__liveCaptionTimeAt === 'function'
                ? window.__liveCaptionTimeAt(pos) : 0;
            liveFresh = liveHandoffAt > 0 && (Date.now() - liveHandoffAt) < LIVE_HANDOFF_TTL_MS;
        }

        // The House rising beats everything, and is tested BEFORE the "nobody is
        // speaking" bail-out below. An adjourned House is precisely when there is no
        // current speaker, so bailing on that first threw this branch away every
        // time and left the row hidden instead of saying the House had risen.
        //
        // The live track carries the Speaker's declaration seconds after it is
        // spoken, while the broadcast API still claims the stream is live: hours
        // after tonight's gavel it still reported isLiveBroadcast "True" with an
        // empty endDate.
        const adjourned = (live && (live.basis === 'adjourned' || live.basis === 'recess'))
            ? live
            : (serverData.sessionState && serverData.sessionState !== 'in-session'
                ? { basis: serverData.sessionState, sessionUntil: serverData.sessionUntil }
                : null);
        // Nothing to say once the House has risen. The video is showing the Clerk's
        // own "not in session" slate, which states it and says when they return, so
        // a line repeating that is noise; the detection still matters, because
        // without it the last member of the night stays named over that slate.
        if (adjourned) return clear();

        if (!serverData.current) return clear();

        // The reading clerk announcing a measure. Their own mark replaces the
        // member photograph, and only while they are actually speaking, so it
        // identifies a voice rather than decorating the panel. Before this, clerk
        // turns were skipped entirely and the previous member kept the row through
        // the whole reading.
        // The presiding officer. The Speaker and the Chair
        // of the Committee of the Whole gets the generic silhouette, because that
        // role rotates among members all day and naming them would be a guess.
        const H = globalThis.HouseFloorSpeaker;
        // How much of the floor the server's snapshot has not accounted for. The
        // present-tense marks below need this to be small; the member name below
        // them does not, and reports its own lateness instead.
        const rawAge = typeof serverData.captionAgeSeconds === 'number' ? serverData.captionAgeSeconds : null;
        const uncovered = uncoveredSeconds(rawAge);
        const serverFresh = uncovered === null || uncovered <= STALE_AFTER_S;
        const role = H ? H.floorRole(live, liveFresh, serverData.current, serverFresh) : 'member';

        // Let an institutional mark settle before showing it. The chair speaks in
        // one-sentence bursts, so without this the Speaker's seal flashes on for
        // two seconds and off again; right every time, and unreadable. Holding
        // the row as it is means the member who actually has the floor stays put
        // through the chair's interjection, which is what a viewer expects.
        if (markKind !== role) { markKind = role; markSince = Date.now(); }
        if (H && !H.markHasSettled(role, markSince, Date.now())) return;

        if (role === 'chair') {
            row.classList.remove('is-uncertain', 'is-stale', 'is-unknown', 'is-clerk');
            row.classList.add('is-presiding');
            // Whichever source actually said so. The live track carries its own
            // reading of who is in the chair, and when it is the one being
            // believed, the server's is a minute or two out of date.
            const inCommittee = (live && live.basis === 'chair' && live.presiding)
                ? live.presiding === 'chair'
                : serverData.current.presiding === 'chair';
            name.textContent = inCommittee ? 'The Chair' : 'The Speaker';
            meta.textContent = inCommittee ? 'committee of the whole' : 'presiding';
            const want = inCommittee ? 'chair' : 'speaker';
            if (lastPhotoId !== want) {
                lastPhotoId = want;
                // a gavel for the Speaker and for the Chair of the Committee of the Whole alike (Font Awesome's "legal", via Wikimedia Commons, drawn in the text colour); the name and the line under it say which
                photo.innerHTML = `<span class="pip-speaker-gavel">${GAVEL_SVG}</span>`;
            }
            row.title = inCommittee
                ? 'the Chair of the Committee of the Whole is presiding'
                : 'the Speaker, or a Speaker pro tempore, is presiding';
            row.hidden = false;
            return;
        }
        row.classList.remove('is-presiding');

        if (role === 'clerk') {
            row.classList.remove('is-uncertain', 'is-stale', 'is-unknown');
            row.classList.add('is-clerk');
            name.textContent = CHAMBER.readingClerk;
            // What the chair actually asked for; they read titles, but also
            // designate resolutions, report amendments and call the roll. Falls back
            // to the generic only when the instruction could not be read.
            const clerkAction = (live && live.basis === 'clerk' ? live.clerkAction : serverData.current.clerkAction);
            meta.textContent = clerkAction || 'reading the measure';
            if (lastPhotoId !== 'clerk') { lastPhotoId = 'clerk'; photo.innerHTML = CLERK_QUILL; }
            row.title = 'the reading clerk is announcing the measure';
            row.hidden = false;
            return;
        }
        row.classList.remove('is-clerk');

        // A member named on the live track, while that naming is still the latest
        // thing the track has to say. See liveFresh above for why it expires.
        const useLive = liveFresh && !!(live && live.member);

        const cur = useLive
            ? { member: live.member, basis: live.basis, confidence: 0.9 }
            : serverData.current;
        const member = cur.member;
        const conf = typeof cur.confidence === 'number' ? cur.confidence : 0;

        const age = useLive ? 0 : uncovered;
        const stale = age !== null && age > STALE_AFTER_S;

        row.classList.toggle('is-uncertain', !!member && conf < CONFIDENT);
        row.classList.toggle('is-unknown', !member);
        row.classList.toggle('is-stale', stale);
        // Reveal before writing the name. The fitting check below measures the
        // rendered text, and a display:none element reports every width as 0, so
        // measuring first silently compared 0 > 0 and never shortened anything.
        row.hidden = false;

        if (member) {
            const party = (member.party || '').toUpperCase();
            const cls = party === 'R' ? 'r' : party === 'D' ? 'd' : 'i';
            // The surname is the half that identifies a member, and it is the half an
            // ellipsis eats first: "Mariannette Miller-M…" at the panel's 220px floor.
            // Drop the given name to an initial instead, and only when it does not fit.
            name.textContent = `${member.first || ''} ${member.last || ''}`.trim();
            if (member.first && member.last && name.scrollWidth > name.clientWidth) {
                name.textContent = `${member.first.trim().charAt(0)}. ${member.last}`;
            }
            meta.innerHTML = `<span class="pip-speaker-party-${cls}">${escapeHtml(party || '?')}-${escapeHtml(member.state || '')}</span>` +
                (conf < CONFIDENT ? ' · unconfirmed' : '') +
                (stale ? ` · up to ${formatCaptionAge(age)} behind` : '');
            renderPhoto(member.bioguideId);
        } else {
            // The chair recognised somebody without naming them. Say exactly that,
            // and show the state when the captions gave one; "one of 52 from
            // California" is still more than nothing.
            // Kept short on purpose: the PiP floors at 220px wide and
            // "Unidentified speaker" measured exactly to the pixel there, so any
            // font shift would have clipped it. The detail lives on the line below.
            name.textContent = 'Unidentified';
            meta.textContent = cur.candidateState
                ? `${cur.candidateState}${cur.candidates ? ` · 1 of ${cur.candidates}` : ''}`
                : 'not named aloud';
            renderPhoto(null);
        }

        row.title = [
            useLive ? 'from the live caption track in the video stream'
                : stale ? `up to ${formatCaptionAge(age)} of the floor has not been watched yet`
                : rawAge !== null ? `server text ${formatCaptionAge(rawAge)} old, covered since by the live caption track`
                : null,
            member ? `${member.first} ${member.last} (${member.party}-${member.state})` : 'Not identified in the captions',
            cur.basis ? `basis: ${cur.basis}` : null,
            typeof cur.confidence === 'number' ? `confidence: ${Math.round(cur.confidence * 100)}%` : null,
        ].filter(Boolean).join('\n');

        row.hidden = false;
    }

    function poll() {
        if (document.hidden) return schedule();
        ensureRoster();
        fetch('https://api.evanhollander.org/house-floor/api/floor-speaker?limit=1')
            .then(r => r.json())
            .then(render)
            .catch(() => { /* leave the last state; a blip should not blank the line */ })
            .finally(schedule);
    }

    // New caption text arrives every few hundred milliseconds. Re-rendering is
    // cheap and idempotent, and this is what makes the name change at the moment
    // the chair is heard to recognise somebody.
    window.__onLiveCaptionText = () => { if (serverData) render(null); };

    function schedule() {
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(poll, POLL_MS);
    }

    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
    poll();

    // The level meter is shared with the Senate board: lib/speaker-meter.js.
    SpeakerMeter.init(row);
})();
