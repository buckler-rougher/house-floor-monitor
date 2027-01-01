// The DEBATE section of the Happening Now panel, moved out of app.js (no change to what it does).
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

let _debateLastBillId = null; // tracks which bill is shown so tab isn't reset on every poll
let _debateLastAmendmentKey = null; // tracks which amendment is being debated so the Amendments tab re-narrows when it changes
let _notifiedDebateBillId = null; // separate from _debateLastBillId; that one only updates when hasAmendments, this always does

// Update debate section with bill information
function updateDebateSection(items) {
    if (!elements.debateBillTitle || !items || items.length === 0) return;

    // ── 1. Find the best proceedings item ───────────────────────────────
    // Mirror autoSwitchModeFromProceedings: only look at post-recess items
    // so stale debate entries from before a recess can never match.
    const recessIdx = items.findIndex(i => {
        const d = i.description.toLowerCase();
        return d.includes('do now recess') || d.includes('stands in recess') ||
               d.includes('house do now recess') || d.includes('adjourn');
    });
    const recentItems = recessIdx > 0 ? items.slice(0, recessIdx) : items;

    const debateItem = recentItems.find(i => /^DEBATE\b/i.test(i.description));
    const fallbackItem = recentItems.find(i => {
        const d = i.description.toLowerCase();
        if (d.includes('morning-hour debate') || d.includes('morning hour debate')) return false;
        return d.includes('committee of the whole') || d.includes('consideration of') || d.includes('proceeded to');
    });
    const activeItem = debateItem || fallbackItem;

    // ── 2. Parse debate length and bill ID from "proceeded with X of debate on BILL" ─
    let debateLengthLabel = null;
    let foundBillId = null;

    if (activeItem) {
        const desc = activeItem.description;

        // Debate length: "proceeded with forty minutes of debate" / "one hour of debate"
        const timeMatch = desc.match(/proceeded with (.+?) of debate/i);
        if (timeMatch) {
            debateLengthLabel = parseDebateLength(timeMatch[1]);
        }

        // Bill ID at end of phrase: "on S. 1003" / "on H.R. 1234" / "on H. Res. 456"
        const onBillMatch = desc.match(/\bon\s+(H\.\s*(?:R\.|Res\.|J\.\s*Res\.|Con\.\s*Res\.)|S\.\s*(?:Res\.\s*|Con\.\s*Res\.\s*|J\.\s*Res\.\s*)?)\s*(\d+)/i);
        if (onBillMatch) {
            // Normalize: collapse internal spaces between letters and re-attach number
            const prefix = onBillMatch[1].replace(/\s+/g, '').replace(/([A-Z])\.\s*(?=[A-Z])/gi, '$1.') + ' ';
            foundBillId = prefix + onBillMatch[2];
        } else {
            // Fallback: first bill pattern in description; but skip a rule citation used
            // only as procedural authority ("Pursuant to the provisions of H. Res. NNNN, ").
            // Every Committee-of-the-Whole debate line opens with that citation, including
            // amendment-debate lines ("...proceeded with 10 minutes of debate on the Self
            // amendment No. 28."), which otherwise have no bill ID at all in the sentence;
            // so without stripping it, this always matched the RULE, not the actual subject.
            const descForFallback = desc.replace(/^DEBATE\s*-\s*Pursuant to the provisions of\s+H\.\s*Res\.\s*\d+,?\s*/i, '');
            const billPattern = /\b(H\.R\.|H\.\s*Res\.|H\.\s*J\.\s*Res\.|H\.\s*Con\.\s*Res\.|S\.(?:\s*Res\.|\s*Con\.\s*Res\.|\s*J\.\s*Res\.)?)\s*(\d+)/gi;
            const m = billPattern.exec(descForFallback);
            if (m) {
                foundBillId = m[1].replace(/\s+/g, '').replace(/([A-Z])\.\s*(?=[A-Z])/gi, '$1.') + ' ' + m[2];
            } else {
                // Amendment-only debate line: no bill ID anywhere in the sentence itself.
                // Find the bill actually pending in Committee of the Whole from the nearest
                // "Considered as unfinished business. H.R. NNNN" item; the House Clerk's
                // standard phrasing for the bill currently under active consideration.
                const unfinishedRe = /\bconsidered as unfinished business\b[\s\S]{0,20}?\b(H\.R\.|H\.\s*Res\.|H\.\s*J\.\s*Res\.|H\.\s*Con\.\s*Res\.|S\.(?:\s*Res\.|\s*Con\.\s*Res\.|\s*J\.\s*Res\.)?)\s*(\d+)/i;
                for (const item of recentItems) {
                    const um = (item.description || '').match(unfinishedRe);
                    if (um) {
                        foundBillId = um[1].replace(/\s+/g, '').replace(/([A-Z])\.\s*(?=[A-Z])/gi, '$1.') + ' ' + um[2];
                        break;
                    }
                }
            }
        }
    }

    // Debate-began notification; unconditional (unlike _debateLastBillId below, which
    // only updates when hasAmendments, since it exists purely to reset the tab switcher).
    if (foundBillId && foundBillId !== _notifiedDebateBillId) {
        _notifiedDebateBillId = foundBillId;
        const normFound = normalizeBillIdForRules(foundBillId);
        if ([...trackedBillIds].some(id => normalizeBillIdForRules(id) === normFound)) {
            notifyOnce(`debate-${normFound}`, `Debate began: ${foundBillId}`, '', foundBillId);
        }
    }

    // ── 2b. Detect individual-amendment debate ("...debate on the Self amendment
    // No. 28.") so the panel can auto-switch to Amendments and narrow to that exact
    // one, same as the amendment-vote indicators elsewhere already do via
    // amendmentsExactFilter. En bloc debate ("...amendment en bloc No. 2") isn't
    // handled here; resolving its underlying amendment numbers needs the
    // composition text from a separate proceedings item this function doesn't have
    // on hand, so it's left showing Bill Details as before (not a regression).
    let debateAmendmentNum = null;
    if (activeItem) {
        const desc = activeItem.description;
        if (!/\bamendment\s+en\s+bloc\b/i.test(desc)) {
            const amdtM = desc.match(/debate\s+on\s+the\s+.+?\s+amendment\s+No\.\s*(\d+)\b/i);
            if (amdtM) debateAmendmentNum = parseInt(amdtM[1], 10);
        }
    }

    // ── 3. Look up bill in billDataMap (try normalized variations) ────────
    let foundBill = null;
    if (foundBillId) {
        foundBill = billDataMap.get(foundBillId);
        if (!foundBill) {
            // Try normalizing both key and needle for comparison
            const normNeedle = foundBillId.replace(/([A-Z])\.\s+(?=[A-Z])/gi, '$1.').replace(/\s+/g, ' ').trim();
            for (const [key, val] of billDataMap) {
                const normKey = key.replace(/([A-Z])\.\s+(?=[A-Z])/gi, '$1.').replace(/\s+/g, ' ').trim();
                if (normKey === normNeedle) { foundBill = val; break; }
            }
        }
        // H.Res. rule resolutions are stored in billDataMap as "hres-XXXX" (not "H.Res. XXXX")
        if (!foundBill && /H\.?\s*Res\./i.test(foundBillId)) {
            const hresNum = foundBillId.match(/(\d+)/)?.[1];
            if (hresNum) foundBill = billDataMap.get(`hres-${hresNum}`);
        }
        // H.Res. with no billDataMap entry: look up the underlying bill from proceedings.
        // "DEBATE - ...on H. Res. 1140" → proceedings say it's "providing for consideration
        // of H.R. 5408" → show H.R. 5408's details (sponsor, summary, etc.) instead of blank.
        // IMPORTANT: only use proceedings items that mention THIS specific H.Res. number,
        // to avoid picking up entries from a different H.Res. debated earlier today.
        if (!foundBill && /H\.?\s*Res\./i.test(foundBillId)) {
            const hresNum = foundBillId.match(/(\d+)/)?.[1];
            const idPattern = /\b(H\.R\.|H\.\s*Res\.|S\.\s*(?:Res\.)?\s*|S\.)\s*(\d+)/gi;
            for (const item of recentItems) {
                const desc = item.description || '';
                if (!/provid(?:ing|es) for consideration of/i.test(desc)) continue;
                // Only use items that refer to THIS H.Res. (not another one from earlier)
                if (hresNum && !new RegExp(`\\bRes\\.\\s*${hresNum}\\b`).test(desc)) continue;
                for (const m of desc.matchAll(idPattern)) {
                    const normalized = m[1].replace(/\s+/g, '') + ' ' + m[2];
                    if (normalized === foundBillId) continue; // skip the H.Res. itself
                    const candidate = billDataMap.get(normalized)
                        || (/H\.?\s*Res\./i.test(normalized) && billDataMap.get(`hres-${normalized.match(/(\d+)/)?.[1]}`))
                        || null;
                    if (candidate) { foundBill = candidate; break; }
                }
                if (foundBill) break;
            }
        }
    }

    // Wider fallback: only run when there was no DEBATE/committee item at all.
    // If an activeItem was found but named no bill (e.g. "motion to discharge"),
    // scanning further would pull in stale bill references from old proceedings.
    if (!foundBill && !foundBillId && !activeItem) {
        const billPattern = /\b(H\.R\.|H\.Res\.|H\.J\.Res\.|H\.Con\.Res\.|S\.)\s*(\d+)/gi;
        for (const item of recentItems) {
            const desc = item.description || '';
            const descLower = desc.toLowerCase();
            if (!descLower.includes('committee of the whole') && !descLower.includes('consideration of') &&
                !descLower.includes('proceeded to') && !descLower.includes('debate')) continue;
            for (const m of desc.matchAll(billPattern)) {
                const raw = m[0].replace(/\s+/g, ' ').trim();
                if (billDataMap.has(raw)) { foundBill = billDataMap.get(raw); break; }
            }
            if (foundBill) break;
        }
    }

    // ── 4. Update debate length tag + timestamp ───────────────────────────
    if (elements.debateLengthTag && elements.debateLengthText) {
        if (debateLengthLabel) {
            elements.debateLengthText.textContent = debateLengthLabel;
            elements.debateLengthTag.style.display = '';
        } else {
            elements.debateLengthTag.style.display = 'none';
        }
    }
    if (elements.debateTime) {
        const pubDate = activeItem?.pubDate;
        if (pubDate) {
            elements.debateTime.textContent = new Date(pubDate).toLocaleTimeString('en-US', {
                hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
            });
        } else {
            elements.debateTime.textContent = '';
        }
    }

    // ── 5. Committee of the Whole indicator (shown in congress-info panel) ───
    if (elements.cotwIndicator) {
        const cotwIn  = items.findIndex(i => /resolved itself into the committee of the whole/i.test(i.description));
        const cotwOut = items.findIndex(i => /rose from the committee of the whole/i.test(i.description));
        const inSession = cotwIn >= 0 && (cotwOut < 0 || cotwIn < cotwOut);
        elements.cotwIndicator.style.display = inSession ? '' : 'none';
    }

    // ── 6. Special rule tag ───────────────────────────────────────────────
    const specialRule = foundBill ? ruleForBill(foundBill.id) : null;
    const fallbackDebateHres = (!specialRule && foundBill?.governingHres) ? foundBill.governingHres : null;
    if (elements.debateRuleTag) {
        if (specialRule) {
            elements.debateRuleTag.innerHTML = `<button class="bill-rule-tag" type="button" data-bill-id="hres-${specialRule.hresNum}">PURSUANT TO ${specialRule.hres}</button>`;
        } else if (fallbackDebateHres) {
            const hresNum = fallbackDebateHres.match(/(\d+)$/)?.[1];
            if (hresNum) {
                elements.debateRuleTag.innerHTML = `<button class="bill-rule-tag" type="button" data-bill-id="hres-${hresNum}">PURSUANT TO ${fallbackDebateHres}</button>`;
            } else {
                elements.debateRuleTag.innerHTML = `<span class="bill-rule-tag">PURSUANT TO ${fallbackDebateHres}</span>`;
            }
        } else {
            elements.debateRuleTag.innerHTML = '';
        }
    }

    // ── 6. Panel nav (Bill Details ↔ Amendments toggle) ──────────────────
    const rulesSlug = foundBill ? billIdToRulesSlug(foundBill.id) : null;
    const hasAmendments = rulesSlug && (foundBill?.procedure === 'rule' || foundBill?.isRule === true);
    // Header source follows the active panel: Bill Details → House Clerk;
    // Amendments → House Rules Committee (where amendments are filed).
    const setDebateSource = (panel) => {
        const a = elements.debateSourceLink;
        if (!a) return;
        if (panel === 'amendments' && rulesSlug) {
            a.href = `https://rules.house.gov/bill/${currentCongress || 119}/${rulesSlug}`;
            SourcePop.retext(a, 'House Rules Committee');
        } else {
            a.href = 'https://clerk.house.gov/FloorSummary';
            SourcePop.retext(a, 'Legislative Activity (House Clerk)');
        }
    };
    if (elements.debatePanelNav) {
        if (hasAmendments) {
            elements.debatePanelNav.style.display = 'flex';
            // Wire up nav buttons once (avoid stacking listeners)
            const navBtns = elements.debatePanelNav.querySelectorAll('.bill-panel-nav-btn');
            const billPanel = elements.debateBillPanel;
            const amendPanel = elements.debateAmendmentsPanel;
            navBtns.forEach(btn => {
                btn.onclick = () => {
                    navBtns.forEach(b => b.classList.remove('is-active'));
                    btn.classList.add('is-active');
                    if (btn.dataset.panel === 'bill') {
                        if (billPanel) billPanel.style.display = '';
                        if (amendPanel) amendPanel.style.display = 'none';
                        setDebateSource('bill');
                    } else {
                        if (billPanel) billPanel.style.display = 'none';
                        if (amendPanel) amendPanel.style.display = '';
                        loadAmendments(rulesSlug, 'debate-amendments-body', 'debate-amendments-count');
                        setDebateSource('amendments');
                    }
                };
            });
            // Reset to bill panel only when the bill changes (not on every 15s poll)
            if (foundBillId !== _debateLastBillId) {
                _debateLastBillId = foundBillId;
                _debateLastAmendmentKey = null; // force re-evaluation below for the new bill
                navBtns.forEach(b => b.classList.remove('is-active'));
                navBtns[0]?.classList.add('is-active');
                if (billPanel) billPanel.style.display = '';
                if (amendPanel) amendPanel.style.display = 'none';
                setDebateSource('bill');
            }
            // When debate moves onto a specific amendment (or a new one), auto-switch to
            // Amendments and narrow to it; same exact-match mechanism the amendment-vote
            // indicators elsewhere use (amendmentsExactFilter), so a user watching the
            // live feed sees the amendment currently being debated without having to
            // search for it themselves. Manual search input still overrides this (see the
            // global [data-amdt-search] input listener), and it re-triggers whenever
            // debateAmendmentNum changes to a different amendment.
            const amendmentKey = debateAmendmentNum != null ? `num-${debateAmendmentNum}` : null;
            if (amendmentKey && amendmentKey !== _debateLastAmendmentKey) {
                _debateLastAmendmentKey = amendmentKey;
                navBtns.forEach(b => b.classList.remove('is-active'));
                [...navBtns].find(b => b.dataset.panel !== 'bill')?.classList.add('is-active');
                if (billPanel) billPanel.style.display = 'none';
                if (amendPanel) amendPanel.style.display = '';
                amendmentsExactFilter = debateAmendmentNum;
                const searchInput = elements.debateAmendmentsPanel?.querySelector('[data-amdt-search]');
                if (searchInput) { searchInput.value = `#${debateAmendmentNum}`; searchInput._searchField?.refresh(); }
                loadAmendments(rulesSlug, 'debate-amendments-body', 'debate-amendments-count');
                setDebateSource('amendments');
            } else if (!amendmentKey) {
                _debateLastAmendmentKey = null; // no amendment currently debated; always re-trigger for the next one
            }
        } else {
            elements.debatePanelNav.style.display = 'none';
            setDebateSource('bill'); // no amendments tab → always Clerk
        }
    }

    // ── 6. Render bill details ────────────────────────────────────────────
    // Drawn by lib/debate-panel.js, which the Senate board shares.
    if (foundBill) {
        const sp = foundBill.sponsor;
        const all = [...(sp ? [sp] : []), ...(foundBill.cosponsors || [])];
        const tmp = document.createElement('div');
        tmp.innerHTML = foundBill.summary || ''; // decode entities (e.g. &nbsp;) before display as plain text
        DebatePanel.fill({
            id: foundBill.id || '',
            title: foundBill.title || '\u2014',
            sponsor: sp ? {
                id: sp.bioguideId || sp.bioguide || '',   // makes the card open the Member (and show its ghost hover)
                name: `${sp.firstName} ${sp.lastName}`,
                party: sp.party,
                loc: sp.state + (sp.district != null ? `-${String(sp.district).padStart(2, '0')}` : ''),
                photoUrl: buildBioguidePhotoUrl(sp.bioguideId),
                placeholder: MEMBER_PHOTO_PLACEHOLDER,
            } : null,
            support: {
                D: all.filter(m => m.party === 'D').length,
                R: all.filter(m => m.party === 'R').length,
                I: all.filter(m => m.party !== 'R' && m.party !== 'D').length,
                total: all.length,
                cosponsorCount: foundBill.cosponsors?.length || 0,
            },
            committees: foundBill.committees,
            report: foundBill.committeeReport,
            reportDate: foundBill.committeeReportDate,
            formatDate,
            summary: tmp.textContent,
            linkClass: foundBill.procedure === 'suspension' ? 'suspension' : 'rule',
            links: {
                text: foundBill.textVersionUrl || foundBill.textUrl || null,
                textLabel: foundBill.textVersionUrl ? foundBill.textVersionType : null,
                textTitle: foundBill.textVersionUrl ? textVersionTitle(foundBill) : null,
                report: foundBill.committeeReportUrl,
                cbo: foundBill.cboCostEstimateUrl,
                rule: foundBill.ruleUrl,
                ruleTitle: foundBill.ruleTitle,
                memo: foundBill.sapUrl,
                congress: billIdToCongressUrl(foundBill.id),
            },
            sourceApi: 'https://api.evanhollander.org/house-floor/api',
        });
    } else {
        // Bill not in billDataMap.
        // For H.Res. rule resolutions: extract the underlying bill IDs from the proceedings
        // and try to look up the primary underlying bill in billDataMap so the full rich
        // display (sponsor, summary, etc.) can show.  The H.Res. is just the procedural wrapper.
        // Build a descriptive title from proceedings for H.Res. rules
        let fallbackTitle = foundBillId ? '—' : '—';
        if (foundBillId && /H\.?\s*Res\./i.test(foundBillId)) {
            const hresNum = foundBillId.match(/(\d+)/)?.[1];
            for (const item of recentItems) {
                const desc = item.description || '';
                if (!/provid(?:ing|es) for consideration of/i.test(desc)) continue;
                // Only use items that refer to THIS H.Res. (not another one from earlier)
                if (hresNum && !new RegExp(`\\bRes\\.\\s*${hresNum}\\b`).test(desc)) continue;
                const idPattern = /\b(H\.R\.|H\.\s*Res\.|S\.\s*(?:Res\.)?\s*|S\.)\s*(\d+)/gi;
                const ids = [];
                for (const m of desc.matchAll(idPattern)) {
                    const normalized = m[1].replace(/\s+/g, '') + ' ' + m[2];
                    if (normalized === foundBillId) continue;
                    if (!ids.includes(normalized)) ids.push(normalized);
                }
                if (ids.length > 0) {
                    const listed = ids.length === 1
                        ? ids[0]
                        : ids.slice(0, -1).join(', ') + ', and ' + ids[ids.length - 1];
                    fallbackTitle = `Providing for consideration of ${listed}`;
                    break;
                }
            }
        }
        DebatePanel.bare({ id: foundBillId, title: fallbackTitle });
    }
}
