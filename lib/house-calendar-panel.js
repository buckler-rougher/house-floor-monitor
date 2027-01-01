// The HOUSE CALENDAR panel, moved out of app.js (no change to what it does): the front page of the Calendar for the day, and its cards.
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

// The House Calendar's front page for today (GPO, via the Worker): the legislative day, when the House
// meets, morning-hour debate, and any postponed votes. The agreed orders are in the line's tooltip in full.
// A day with no calendar (the House is not sitting) hides the line; a failure hides it too and says so in
// the console, since a stale legislative day would be worse than none.
// The House Calendar's front page for today (GPO, via the Worker): the legislative day, when the House
// meets, morning-hour debate, the day's agreed orders and the standing rules (special-order speeches,
// morning-hour debate). A day with no calendar (the House is not sitting) hides all of it; a failure hides
// it too and says so in the console, since a stale legislative day would be worse than none.
let _calendar = null;

// Each calendar card shows a clamped blurb with a plus button; the button opens the rest and becomes a
// minus. A card whose text fits has no button (`.is-short`). Measured against the clamp, and again when the
// card's size changes: a card inside a mode panel is not laid out until that mode is on screen.
function wireCalendarCards() {
    for (const card of document.querySelectorAll('.calendar-card')) {
        const body = card.querySelector('.calendar-card-body');
        const btn = card.querySelector('.calendar-card-toggle');
        if (!body || !btn || card._wired) continue;
        card._wired = true;
        const measure = () => {
            if (card._busy || card.classList.contains('is-open') || !body.clientHeight) return;
            card.classList.toggle('is-short', body.scrollHeight <= body.clientHeight + 1);
        };
        // Opening animates max-height from the clamp to the text's own height, then releases it to `none`
        // so the card follows later changes; closing sets the height back from `none` first (a transition
        // cannot start from `none`), then lets the CSS clamp take over.
        btn.addEventListener('click', () => {
            const open = !card.classList.contains('is-open');
            btn.setAttribute('aria-expanded', String(open));
            btn.setAttribute('aria-label', open ? 'Show less' : 'Show all');
            clearTimeout(card._settle);
            card._busy = true;   // the observer must not measure a card that is mid-transition
            if (open) {
                card.classList.add('is-open');
                body.style.maxHeight = `${body.scrollHeight}px`;
                // transitionend does not fire under reduced motion, so a timer releases it either way
                card._settle = setTimeout(() => { body.style.maxHeight = 'none'; card._busy = false; }, 360);
            } else {
                body.style.maxHeight = `${body.scrollHeight}px`;
                void body.offsetHeight;                 // commit that height before changing it
                card.classList.remove('is-open');
                body.style.maxHeight = '';
                card._settle = setTimeout(() => { card._busy = false; measure(); }, 360);
            }
        });
        if (window.ResizeObserver) new ResizeObserver(measure).observe(body);
        card._measure = measure;
    }
}

// "(Agreed to Jan. 6, 2026.)" at the end of a standing order: the date becomes a link to that day in the Time Machine (/?replay=YYYYMMDD). Only a past date, and only when it reads as a date.
function linkAgreedDate(escapedText) {
    const months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    return escapedText.replace(/(Agreed to )([A-Z][a-z]{2,8})\.? (\d{1,2}), (\d{4})/g, (whole, lead, mon, day, year) => {
        const m = months[mon.slice(0, 3).toLowerCase()];
        if (!m) return whole;
        const iso = `${year}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const d = new Date(`${iso}T12:00:00`);
        if (Number.isNaN(d.getTime()) || d.getMonth() + 1 !== m || iso >= new Date().toISOString().slice(0, 10)) return whole;
        const shown = whole.slice(lead.length);
        return `${lead}<a class="calendar-card-date" href="?replay=${iso.replace(/-/g, '')}" title="Open this day in the Time Machine">${shown}</a>`;
    });
}

function renderHouseCalendar() {
    const line = document.getElementById('calendar-line');
    const card = document.getElementById('calendar-orders');
    if (!line) return;
    const c = _calendar && _calendar.calendar;
    if (!c) {
        line.hidden = true;
        if (card) card.hidden = true;
        for (const id of ['special-order-policy', 'morning-hour-policy']) { const n = document.getElementById(id); if (n) n.hidden = true; }
        return;
    }
    const parts = [`Legislative Day ${c.legislativeDay}`];
    if (c.meetsAt) {
        const met = Convening.hasMet(_calendar.date, c.meetsAt);
        parts.push(`${met ? 'met' : 'meets'} at ${Convening.format(c.meetsAt)}${c.morningHour ? ' for morning-hour debate' : ''}`);
    }
    if ((c.orders || []).some((o) => o.kind === 'postponed-vote')) parts.push('postponed votes');
    // The (?) hangs off the right edge of the words (absolute), so it does not move them off centre.
    const dayHelp = (InfoPopup.has('legislative-day') || inFixtures())
        ? helpButtonHtml('legislative-day', 'About legislative days', 'calendar-line-help is-quiet') : '';
    setIfChanged(line, `<span class="calendar-line-text">${escapeHtml(parts.join(' \u00b7 '))}${dayHelp}</span>`);
    line.hidden = false;

    // In the card header, outside the clamped text, so the fade never hides it.
    const source = _calendar.source
        ? `Source: <a class="ext" href="${escapeHtml(globalThis.BoardUtil.safeHref(_calendar.source))}" target="_blank" rel="noopener">House Calendar (GPO)</a>` : '';
    const setSource = (n) => { const s = n && n.querySelector('.calendar-card-source'); if (s) setIfChanged(s, source); };
    // The orders agreed for today. Shown on every sitting day the Calendar could be read: a clamped blurb
    // that opens, as the policy cards do. `orders: null` means the page had a shape this could not read,
    // which is not the same as none, and hides the card. Only what the Calendar lists is shown: an hour of
    // meeting can be set by something it does not list (the Speaker's adjournment announcement), so the
    // standing daily hours are not quoted as if they explained it.
    if (card) {
        const orders = c.orders;
        if (orders === null || orders === undefined) {
            card.hidden = true;
        } else {
            // The Calendar does not separate the day's agreed orders from the standing special-order rules: both sit under its one "Special Orders" heading. So the card lists all of it, in the Calendar's
            // order and under its own labels; the standing ones carry a small tag. The daily hours of meeting are the standing rule only: the hour the House meets can be set by something the Calendar does not
            // list (the Speaker's adjournment announcement), so that item says so, and the line above the card stays the day's hour.
            const items = [
                ...orders.map((o) => ({ label: o.label, paras: [o.text] })),
                ...(c.standing || []).map((s) => ({
                    label: s.label, paras: s.paragraphs || [], tag: 'Standing order',
                    note: s.kind === 'hour-of-meeting' ? 'This is the standing rule. The hour the House actually meets can be set by a later order or the Speaker\u2019s adjournment announcement, so the hour above is the one to go by.' : '',
                })),
            ];
            setIfChanged(card.querySelector('.calendar-card-body'), items.length
                ? items.map((o) => `<div class="calendar-card-item"><div class="calendar-card-label">${escapeHtml(o.label)}${o.tag ? `<span class="sr-fact">${escapeHtml(o.tag)}</span>` : ''}</div>${o.paras.map((p) => `<p>${linkAgreedDate(escapeHtml(p))}</p>`).join('')}${o.note ? `<p class="calendar-card-note">${escapeHtml(o.note)}</p>` : ''}</div>`).join('')
                : '<p class="calendar-card-empty">The Calendar lists no orders for this day.</p>');
            setSource(card);
            const count = card.querySelector('.calendar-card-count');
            if (count) count.textContent = items.length ? String(items.length) : '';
            card.hidden = false;
            if (card._measure) card._measure();
        }
    }

    // The standing rules, in the House's words, in the panel they govern.
    const standing = c.standing || [];
    for (const [id, kind] of [['special-order-policy', 'special-order-speeches'], ['morning-hour-policy', 'morning-hour']]) {
        const node = document.getElementById(id);
        if (!node) continue;
        const e = standing.find((s) => s.kind === kind);
        if (!e) { node.hidden = true; continue; }
        setIfChanged(node.querySelector('.calendar-card-body'), e.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join(''));
        setSource(node);
        node.hidden = false;
        if (node._measure) node._measure();
    }
}

async function loadHouseCalendar() {
    if (!document.getElementById('calendar-line')) return;
    try {
        const day = new URLSearchParams(location.search).get('calendar');   // ?calendar=YYYY-MM-DD shows another day's Calendar (to look at a day with orders)
        const r = await fetch('https://api.evanhollander.org/house-floor/api/house-calendar' + (/^\d{4}-\d{2}-\d{2}$/.test(day || '') ? `?date=${day}` : ''));
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        _calendar = await r.json();
    } catch (e) {
        _calendar = null;
        console.error('House calendar unavailable:', e);
    }
    wireCalendarCards();
    renderHouseCalendar();
}
