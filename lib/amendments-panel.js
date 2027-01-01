// The AMENDMENTS table of the bill window, moved out of app.js (no change to what it does): the sponsor and party reading, the sort, search and filters, and loading a bill's amendments.
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

// ── Amendment rendering helpers (module-level so sort re-render can call them) ──

const _amendmentsDataCache = new Map(); // slug → { amendments, xmlDoc }

function amendmentStatusClass(s) {
    const l = (s || '').toLowerCase();
    if (l.includes('made in order') || l.includes('adopted')) return 'adopted';
    if (l.includes('not') || l.includes('failed') || l.includes('withdrawn')) return 'failed';
    return 'submitted';
}
const _amdtPartyClass = p => {
    const l = (p || '').toLowerCase();
    if (l === 'r' || l.startsWith('rep')) return 'rep';
    if (l === 'd' || l.startsWith('dem')) return 'dem';
    return 'ind';
};
const _amdtPartyLetter = p => _amdtPartyClass(p) === 'rep' ? 'R' : _amdtPartyClass(p) === 'dem' ? 'D' : 'I';
const _amdtParseSponsorTokens = str =>
    str.split(/,\s*(?=[A-Z])/).map(t => {
        const m = t.trim().match(/^(.+?)\s*\(([A-Z]{2})\)$/);
        return m ? { raw: t.trim(), lastName: m[1].trim(), state: m[2] } : { raw: t.trim(), lastName: null, state: null };
    }).filter(t => t.raw);
const _amdtCleanDistrict = d => {
    if (!d) return d;
    const stripped = d.replace(/\b(\d+)(?:st|nd|rd|th)\b/gi, '$1').trim();
    return /^\d+$/.test(stripped) ? stripped.padStart(2, '0') : stripped;
};

// Pre-compute enriched sponsors + bipartisan flag once after fetch,
// so renderAmendmentsTable never needs xmlDoc at render time.
function enrichAmendments(amendments, xmlDoc) {
    return amendments.map(a => {
        const tokens = _amdtParseSponsorTokens(a.sponsors || '');
        const enrichedSponsors = tokens.map(t => {
            const match = (xmlDoc && t.lastName && t.state)
                ? findBestMemberMatchByName(xmlDoc, t.lastName, t.state) : null;
            const party = match ? _amdtPartyClass(match.party) : _amdtPartyClass(a.party);
            const dist = match?.district && match.district !== '0' ? _amdtCleanDistrict(match.district) : '';
            return {
                name: match ? match.fullName : t.raw,
                party,
                letter: party === 'rep' ? 'R' : party === 'dem' ? 'D' : 'I',
                photoUrl: match ? buildBioguidePhotoUrl(match.bioguideId) : null,
                profileUrl: match ? buildCongressProfileUrl(match.bioguideId) : null,
                distLabel: match ? `${match.state}${dist ? '-' + dist : ''}` : (t.state || ''),
            };
        });
        const parties = new Set([...enrichedSponsors.map(s => s.party), _amdtPartyClass(a.party)]);
        const isBipartisan = parties.has('rep') && parties.has('dem');
        return {
            ...a,
            _enrichedSponsors: enrichedSponsors,
            _isBipartisan: isBipartisan,
            _dotParty: isBipartisan ? 'bipartisan' : _amdtPartyClass(a.party),
        };
    });
}

function sortAmendmentsForDisplay(amendments) {
    const indexed = amendments.map((a, i) => ({ ...a, _origIdx: i }));
    if (amendmentsSortMode === 'status') {
        return indexed.sort((a, b) => {
            const sa = AMENDMENT_STATUS_SORT_ORDER[amendmentStatusClass(a.status)] ?? 1;
            const sb = AMENDMENT_STATUS_SORT_ORDER[amendmentStatusClass(b.status)] ?? 1;
            if (sa !== sb) return sa - sb;
            return a._origIdx - b._origIdx;
        });
    }
    return indexed.sort((a, b) => a._origIdx - b._origIdx); // 'listed'
}

function renderAmendmentsTable({ amendments }, body) {
    // the search box above this table rotates through examples out of THESE amendments
    body.parentElement?.querySelectorAll('[data-amdt-search]').forEach(i => i._searchField?.setExamples(amendmentExamples(amendments)));
    let display = sortAmendmentsForDisplay(amendments);

    // Deep-link narrowing (from an amendment-vote indicator); exact match on
    // amendment number(s), takes priority over the other filters below.
    if (amendmentsExactFilter != null) {
        const targets = (Array.isArray(amendmentsExactFilter) ? amendmentsExactFilter : [amendmentsExactFilter]).map(Number);
        display = display.filter(a => targets.includes(Number(a.num)));
    }

    // Party filter
    if (amendmentsPartyFilter === 'bipartisan') {
        display = display.filter(a => a._isBipartisan);
    } else if (amendmentsPartyFilter !== 'all') {
        display = display.filter(a => a._dotParty === amendmentsPartyFilter);
    }

    // Member filter (show only amendments that include this sponsor)
    if (amendmentsMemberFilter) {
        display = display.filter(a =>
            a._enrichedSponsors?.some(s => s.name === amendmentsMemberFilter));
    }

    // Text search; matches amendment #, sponsor names, summary
    if (amendmentsSearchQuery) {
        const q = amendmentsSearchQuery.toLowerCase();
        display = display.filter(a =>
            String(a.num).includes(q) ||
            (a.summary || '').toLowerCase().includes(q) ||
            (a._enrichedSponsors || []).some(s => s.name.toLowerCase().includes(q)));
    }

    const renderSponsors = (a) => {
        const dotParty = a._dotParty || _amdtPartyClass(a.party);
        const chips = (a._enrichedSponsors || []).map(s => {
            const isActive = amendmentsMemberFilter === s.name;
            const safeAttr = s.name.replace(/"/g, '&quot;');
            const imgHtml = s.photoUrl ? `<img class="amdt-sponsor-photo" src="${s.photoUrl}" alt="" data-img="fade">` : '';
            const wrapHtml = `<div class="amdt-sponsor-photo-wrap"><div class="amdt-sponsor-photo-placeholder">${MEMBER_PHOTO_PLACEHOLDER}</div>${imgHtml}</div>`;
            const photoHtml = s.profileUrl
                ? `<a href="${escapeHtml(globalThis.BoardUtil.safeHref(s.profileUrl))}" target="_blank" rel="noopener" class="amdt-sponsor-photo-link">${wrapHtml}</a>`
                : wrapHtml;
            return `<div class="amdt-sponsor-chip">
                ${photoHtml}
                <span class="amdt-sponsor-name">
                    <button class="amdt-member-btn${isActive ? ' active' : ''}" type="button" data-member-name="${safeAttr}" title="Filter to ${s.name}'s amendments">${s.name}
</button>
                    <span class="amdt-sponsor-party-tag ${s.party}">${s.letter}</span>
                    ${s.distLabel ? `<span class="amdt-sponsor-dist"> ${s.distLabel}</span>` : ''}
                </span>
            </div>`;
        });
        // The dot leads the cell on purpose: it is the AMENDMENT's party (and the
        // row's filter), not the sponsor's. The letter badge inside each chip is
        // the member's. Two different facts, so the cell reads
        // dot > photo > name > party, and the chip itself still matches every
        // other member chip on the board.
        return `<button class="amdt-party ${dotParty}" type="button" data-filter-party="${dotParty}" title="Filter by party" aria-label="Filter by ${dotParty}"></button>
                <div class="amdt-sponsor-list">${chips.join('')}</div>`;
    };

    body.innerHTML = display.length ? `
        <table class="amendments-table">
            <thead><tr><th>#</th><th>Sponsor(s)</th><th>Summary</th><th>Status ${helpButtonHtml('amendment-status', 'About amendment statuses', 'is-quiet')}</th><th></th></tr></thead>
            <tbody>${display.map(a => `
                <tr>
                    <td class="amdt-num">${escapeHtml(String(a.num ?? ''))}</td>
                    <td class="amdt-sponsors">${renderSponsors(a)}</td>
                    <td class="amdt-summary">${escapeHtml(a.summary ?? '')}</td>
                    <td><span class="amdt-status-badge ${amendmentStatusClass(a.status)}">${escapeHtml(a.status ?? '')}</span></td>
                    <td class="amdt-pdf-cell">${a.pdfUrl ? `<a href="${escapeHtml(globalThis.BoardUtil.safeHref(a.pdfUrl))}" class="amdt-pdf-btn" target="_blank" rel="noopener" title="Open amendment PDF"><span class="gi gi-out" aria-hidden="true"></span></a>` : ''}</td>
                </tr>`).join('')}
            </tbody>
        </table>` : '<div class="bill-amendments-empty">No amendments match this filter.</div>';
}

async function loadAmendments(slug, bodyId = 'amendments-body', countId = 'amendments-count') {
    const body = document.getElementById(bodyId);
    const countEl = document.getElementById(countId);
    if (!body) return;
    try {
        let cached = _amendmentsDataCache.get(slug);
        if (!cached) {
            const congress = currentCongress || 119;
            const [resp, xmlText] = await Promise.all([
                fetch(`https://api.evanhollander.org/house-floor/api/amendments?bill=${encodeURIComponent(slug)}&congress=${congress}`),
                getMemberDataXml().catch(() => null)
            ]);
            const data = await resp.json();
            const xmlDoc = xmlText ? parseMemberDataXml(xmlText) : null;
            cached = { amendments: enrichAmendments(data.amendments || [], xmlDoc) };
            _amendmentsDataCache.set(slug, cached);
        }
        if (!cached.amendments.length) {
            body.innerHTML = '<div class="bill-amendments-empty">No amendments submitted.</div>';
            return;
        }
        if (countEl) countEl.textContent = `${cached.amendments.length} submitted`;
        body.dataset.amendmentsSlug = slug;
        renderAmendmentsTable(cached, body);
        // Sync sort + filter buttons to current mode
        document.querySelectorAll('.amdt-sort-btn').forEach(btn =>
            btn.classList.toggle('active', btn.dataset.sort === amendmentsSortMode));
        document.querySelectorAll('.amdt-filter-btn').forEach(btn =>
            btn.classList.toggle('active', btn.dataset.filter === amendmentsPartyFilter));
    } catch (e) {
        body.innerHTML = `<div class="bill-amendments-empty">${SourceError.text('amendments', 'congress')}</div>`;
    }
}
