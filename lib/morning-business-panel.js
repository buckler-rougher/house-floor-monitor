// MORNING BUSINESS read from the live captions, moved out of app.js (no change to what it does).
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

// ── Morning business from the live captions ──────────────────────────────────
//
// The board takes these four events from the Clerk's proceedings feed, which
// publishes about 2.5 minutes after the fact (measured by dev/proceedings-lag.mjs
// against a live sitting). Prayer and pledge last 60-90 seconds, so by the time
// the feed reports them they are over: the board announces morning business in
// the past tense on every sitting day.
//
// The captions are already on the page, buffered by the PiP. They see these
// events about half a minute BEFORE the Clerk's own recorded action time, so
// roughly three minutes before the board currently learns of them.
//
// Validated over 29 sitting days in dev/caption-lead.mjs -- 15 full legislative
// days and 14 pro formas:
//
//   prayer           28 hit,  1 miss,  0 false positives
//   pledge           28 hit,  1 miss,  0 false positives
//   speaker pro tem  26 hit,  1 miss,  0 false positives
//   one-minute       15 hit,  0 miss,  0 false positives  (full days only)
//
// Journal approval is deliberately absent: 15/15 on full days but 0/14 on pro
// formas, whose caption tracks are too sparse to carry the Chair's formula --
// and a pro forma is almost entirely morning business, so it would fail exactly
// where it was needed. Moment of silence is absent too: it was the only event
// that ever produced a false positive.
//
// The asymmetry is what makes this safe. Every failure seen was a miss, never a
// fabrication, and a miss costs nothing: the section simply fills from the feed
// 2.5 minutes later, exactly as it does today. Captions only ever bring a
// section forward; they never assert anything the Clerk then contradicts.
(function initMorningBusinessFromCaptions() {
    // Anchored phrases, not keywords: "prayer" alone shows up in debate. These
    // are the same patterns dev/caption-lead.mjs was scored on.
    const EVENTS = CaptionPanels.EVENTS;

    // Showing the marker is not enough. Each of these sections lives in a
    // .mode-column that is display:none unless the body carries its mode class,
    // and that class is set by autoSwitchModeFromProceedings -- from the feed. So
    // a marker on its own is invisible until the Clerk publishes, and then hides
    // immediately because the Clerk has now reported. Net effect was a two-second
    // NOW flash at the moment the section appeared: worse than not shipping it.
    // A caption match has to reveal the section too.
    const revealSection = (ev) => {
        if (window._modeLocked) return;
        // Never interrupt a vote. Same test the proceedings switcher uses.
        const liveStatus = floorData.currentStatus?.value;
        const sseIsLive  = lastSseTallyAt > 0 && (Date.now() - lastSseTallyAt) < 90_000;
        if (document.body.classList.contains('vote-mode') ||
            liveStatus === 'vote' || liveStatus === 'voting' || sseIsLive) return;
        window.__captionMode = { needles: ev.needles, at: Date.now(), until: Date.now() + MAX_VISIBLE_MS };
        try { window.setMode(ev.mode); } catch (_) {}
        // Render immediately rather than waiting on the next proceedings poll.
        // The renderers read the caption text themselves for what the Clerk has
        // not published yet -- the Speaker pro tempore's name is read aloud, so
        // it is already in the text that just matched.
        try {
            const render = { speaker: typeof updateSpeakerSection === 'function' ? updateSpeakerSection : null,
                             prayer:  typeof updatePrayerSection  === 'function' ? updatePrayerSection  : null,
                             pledge:  typeof updatePledgeSection  === 'function' ? updatePledgeSection  : null }[ev.key];
            if (render) render(typeof proceedingsData !== 'undefined' && proceedingsData ? proceedingsData : []);   // before the Clerk has anything, the panel still has the captions to show
        } catch (_) {}
    };

    // A marker is shown for at most this long. On 15 Sep the prayer phrase
    // matched 13.9 minutes before the Clerk's time for it -- the words appearing
    // in unrelated speech -- so an early fire has to expire on its own rather
    // than sit there claiming the prayer is in progress.
    const MAX_VISIBLE_MS = 5 * 60 * 1000;
    const POLL_MS = 2000;

    const state = new Map();   // key -> { firedAt, time, live }: `live` while the captions are all the board has for it
    let day = '';

    // The time the captions gave the event, in the Clerk's own format, and the
    // source the panel names while that is all there is. The Clerk's entry
    // replaces both: its time differs from ours, so it reads as reported.
    const stamp = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
    const sourceLink = (key) => document.querySelector(`.${key}-source a`);
    const CLERK_SOURCE = { text: 'Legislative Activity (House Clerk)', href: 'https://clerk.house.gov/FloorSummary' };
    // The words the captions gave, as the source manifest every other panel has (lib/source-pop.js), so "Captions" can be opened and read.
    // It names the caption file the words are in (captions.vtt beside the stream's playlist) and the cue they sit in, as that file writes it.
    const cueOf = async (url, heard, phrase) => CaptionPanels.cueBlock(await (await fetch(url)).text(), heard, phrase);
    const showCaptionSource = (key, on, heard, at, phrase) => {
        const a = sourceLink(key);
        if (!a) return;
        const file = window.__captionsUrl || '';
        SourcePop.retext(a, on ? 'Captions' : CLERK_SOURCE.text);
        a.href = on ? (file || 'https://live.house.gov') : CLERK_SOURCE.href;
        const section = document.getElementById(`${key}-section`);
        if (!section || !globalThis.SourcePop) return;
        const manifest = (cue) => ({
            title: 'What the captions said',
            request: file ? `GET ${file}` : 'House floor video, caption track (CEA-608)',
            ...(cue ? { vtt: cue } : { json: { heardAt: at, text: heard } }),
        });
        SourcePop.set(section, on ? manifest(null) : null);
        if (on && file) cueOf(file, heard, phrase).then((cue) => { if (cue && state.get(key) && state.get(key).live) SourcePop.set(section, manifest(cue)); }).catch(() => {});
    };
    const clerkReported = (key) => {
        const t = document.getElementById(`${key}-time`);
        const seen = state.get(key);
        const text = t ? t.textContent.trim() : '';
        return !!text && !(seen && text === seen.time);
    };
    window.__captionTime = (key) => {
        const seen = state.get(key);
        return seen && seen.live ? seen.time : '';
    };

    function tick() {
        const today = new Date().toDateString();
        if (today !== day) { day = today; state.clear(); }

        const text = typeof window.__liveCaptionText === 'function' ? window.__liveCaptionText() : '';
        const now = Date.now();

        for (const ev of EVENTS) {
            const seen = state.get(ev.key);

            if (!seen && text && ev.re.test(text)) {
                // Already in the feed? Then there is nothing to be early about:
                // the Clerk has already timestamped it.
                if (clerkReported(ev.key)) { state.set(ev.key, { firedAt: now, live: false }); continue; }
                state.set(ev.key, { firedAt: now, time: stamp(now), live: true });
                const tm = document.getElementById(`${ev.key}-time`);
                if (tm) tm.textContent = stamp(now);
                const hit = ev.re.exec(text);
                const heard = text.slice(Math.max(0, hit.index - 80), hit.index + hit[0].length + 120).replace(/\s+/g, ' ').trim();
                showCaptionSource(ev.key, true, heard, stamp(now), hit[0]);
                revealSection(ev);
                continue;
            }
            if (seen && seen.live) {
                if (clerkReported(ev.key) || now - seen.firedAt > MAX_VISIBLE_MS) {
                    seen.live = false;
                    showCaptionSource(ev.key, false);
                    try { updateSourceManifest(ev.mode); } catch (_) {}   // the Clerk's entry takes the manifest back
                    const tm = document.getElementById(`${ev.key}-time`);
                    if (tm && tm.textContent.trim() === seen.time) tm.textContent = '';
                }
            }
        }
    }

    // The section renderers need this: while captions have revealed a section
    // and the feed has not caught up, they must not claim there is no
    // information. There is -- it just has not been published yet.
    window.__captionLive = (key) => {
        const seen = state.get(key);
        return !!(seen && seen.live);
    };

    setInterval(tick, POLL_MS);
    tick();
})();
