// The VOTE TYPE tag, the THRESHOLD analysis, the floor grid fill and the QUORUM status, moved out of app.js (no change to what they do).
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

function updateVoteTypeTag(question) {
    const tag = document.getElementById('vote-type-tag');
    if (!tag) return;
    if (!question) { tag.textContent = ''; tag.className = 'vote-type-tag'; return; }
    let label, cls;
    if      (/suspend/i.test(question))                               { label = 'SUSPENSION · 2/3'; cls = 'amber'; }
    else if (/on passage/i.test(question))                            { label = 'PASSAGE';           cls = 'green'; }
    else if (/motion to recommit/i.test(question))                    { label = 'RECOMMIT';          cls = 'red';   }
    else if (/motion to table/i.test(question))                       { label = 'TABLE';             cls = 'muted'; }
    else if (/previous question/i.test(question))                     { label = 'PREV QUESTION';     cls = 'muted'; }
    else if (/conference report/i.test(question))                     { label = 'CONFERENCE';        cls = 'blue';  }
    else if (/on (the |agreeing to the )?amendment/i.test(question))  { label = 'AMENDMENT';         cls = 'blue';  }
    else if (/on agreeing/i.test(question))                           { label = 'RESOLUTION';        cls = 'blue';  }
    else if (/quorum/i.test(question))                                { label = 'QUORUM CALL';       cls = 'muted'; }
    else                                                               { label = '';                  cls = '';      }
    tag.textContent = label;
    tag.className = 'vote-type-tag' + (cls ? ` vtt-${cls}` : '');
}

// The threshold the question needs, always shown beside the kind of question: a simple majority of the whole House, or two thirds for a suspension of the rules.
function updateVoteThresholdPill(question) {
    const pill = document.getElementById('vote-threshold-pill');
    if (!pill) return;
    const suspension = /suspend/i.test(question || '');
    const needed = getVotesNeeded(suspension);
    pill.textContent = needed > 0 ? `${suspension ? '2/3' : '1/2'} needed` : '';   // of those voting
}

function updateThresholdAnalysis() {
    if (!state.data || !state.data.vote) return;

    const vote = state.data.vote;
    const totalCast = vote.yeas + vote.nays + vote.present;
    const wholeNumber = totalCast + (vote.not_voting || 0);
    const votesRemaining = Math.max(wholeNumber - totalCast, 0);
    const yeasNeeded = Math.max(vote.votesNeeded - vote.yeas, 0);
    const maxPossibleYeas = vote.yeas + votesRemaining;
    const naysToBlock = vote.yeas >= vote.votesNeeded
        ? 0
        : Math.max(maxPossibleYeas - vote.votesNeeded + 1, 0);

    let stateText = 'IN PLAY';
    let stateClass = 'in-play';

    if (vote.yeas >= vote.votesNeeded) {
        stateText = 'PASS LOCKED';
        stateClass = 'locked-pass';
    } else if (maxPossibleYeas < vote.votesNeeded) {
        stateText = 'FAIL LOCKED';
        stateClass = 'locked-fail';
    }

    elements.thresholdState.classList.remove('in-play', 'locked-pass', 'locked-fail');
    elements.thresholdState.classList.add(stateClass);
    elements.thresholdState.textContent = stateText;
    elements.votesRemaining.textContent = votesRemaining;
    elements.yeasNeeded.textContent = yeasNeeded;
    elements.naysToBlock.textContent = naysToBlock;
    elements.maxPossibleYeas.textContent = maxPossibleYeas;

    // Position threshold marker hairline on the progress bar
    const marker = document.getElementById('vote-threshold-marker');
    if (marker) {
        if (wholeNumber > 0) {
            const pct = Math.min((vote.votesNeeded / wholeNumber) * 100, 99);
            marker.style.left = `${pct.toFixed(2)}%`;
            marker.style.display = '';
        } else {
            marker.style.display = 'none';
        }
    }
}

function updateFloorGrid() {
    if (!state.data?.vote) return;

    const vote = state.data.vote;
    const seats = Array.from(elements.floorArch.querySelectorAll('.seat'));

    // Sort each party's seats by row then position (inner → outer, aisle → edge)
    const sortSeats = arr => arr.sort((a, b) => {
        const dr = Number(a.dataset.row) - Number(b.dataset.row);
        return dr !== 0 ? dr : Number(a.dataset.seatOrder) - Number(b.dataset.seatOrder);
    });

    const repSeats = sortSeats(seats.filter(s => s.dataset.party === 'republican'));
    const demSeats = sortSeats(seats.filter(s => s.dataset.party === 'democrat'));

    seats.forEach(s => s.classList.remove('yea', 'nay', 'present', 'not-voting', 'vacant'));

    // Mark vacant seats: last N seats on each side, proportional to layout size
    const vacCount = vacancies.length;
    if (vacCount > 0) {
        const totalGridSeats = repSeats.length + demSeats.length;
        const vacRep = Math.round(vacCount * repSeats.length / totalGridSeats);
        const vacDem = vacCount - vacRep;
        if (vacRep > 0) repSeats.slice(-vacRep).forEach(s => s.classList.add('vacant'));
        if (vacDem > 0) demSeats.slice(-vacDem).forEach(s => s.classList.add('vacant'));
    }

    // Use per-party breakdown when available, fall back to proportional distribution
    if (vote.rep && vote.dem && (vote.rep.yeas + vote.rep.nays + vote.rep.present + vote.dem.yeas + vote.dem.nays + vote.dem.present) > 0) {
        fillPartySeats(repSeats, [
            { status: 'yea',     count: vote.rep.yeas },
            { status: 'nay',     count: vote.rep.nays },
            { status: 'present', count: vote.rep.present },
        ]);
        fillPartySeats(demSeats, [
            { status: 'yea',     count: vote.dem.yeas },
            { status: 'nay',     count: vote.dem.nays },
            { status: 'present', count: vote.dem.present },
        ]);
    } else {
        // No party breakdown; distribute totals proportionally across both sides
        const total = vote.yeas + vote.nays + vote.present;
        if (total === 0) return;
        const allSeats = [...repSeats, ...demSeats];
        fillPartySeats(allSeats, [
            { status: 'yea',     count: vote.yeas },
            { status: 'nay',     count: vote.nays },
            { status: 'present', count: vote.present },
        ]);
    }
}

function fillPartySeats(seats, statuses) {
    let cursor = 0;
    statuses.forEach(({ status, count }) => {
        const n = Math.max(parseInt(count) || 0, 0);
        const end = Math.min(cursor + n, seats.length);
        for (let i = cursor; i < end; i++) seats[i].classList.add(status);
        cursor = end;
    });
}

// Set the quorum bar fill. The fill is a left-anchored rounded pill whose width
// is numerator/denominator; its gradient is sized to the full track width so the
// gradient appears "revealed" by the fill rather than compressed (5 of 435 votes
// shows just the red→orange start, with a rounded right cap).
function setQuorumFill(numerator, denominator) {
    const el = elements.quorumFill;
    if (!el) return;
    const frac = denominator > 0 ? Math.min(Math.max(numerator / denominator, 0), 1) : 0;
    el.style.width = `${frac * 100}%`;
    // Gradient image width = track width = fill width / frac → background-size %
    el.style.backgroundSize = frac > 0 ? `${100 / frac}% 100%` : '100% 100%';
}

// Update Quorum Status
async function updateQuorumStatus() {
    // If a live vote is in progress, use DomeWatch data directly; the Clerk's XML file
    // is often unavailable (404) while a vote is open, and the index is one roll behind.
    const isLiveVote = floorData.currentStatus?.value === 'vote' ||
                       floorData.currentStatus?.value === 'voting';
    if (isLiveVote && floorData.rollCall?.number && floorData.voteCounts) {
        const t          = floorData.voteCounts.totals || {};
        const iv         = v => Math.max(parseInt(v) || 0, 0);
        const yeas       = iv(t.yeas);
        const nays       = iv(t.nays);
        const present    = iv(t.present);
        const notVoting  = iv(t.not_voting);
        const totalVoted = yeas + nays + present;
        const wholeNumber = totalVoted + notVoting;
        const quorumRequired = Math.ceil(wholeNumber / 2);
        const quorumMet  = totalVoted >= quorumRequired;
        const rollNumber = floorData.rollCall.number;

        elements.membersPresent.textContent = totalVoted;
        if (elements.quorumSessionStatus) elements.quorumSessionStatus.textContent = wholeNumber;
        const quorumRequiredEl = document.querySelector('.quorum-metrics .metric-item:nth-child(2) .metric-value');
        if (quorumRequiredEl) quorumRequiredEl.textContent = quorumRequired;
        const quorumLabels = document.querySelector('.quorum-labels');
        if (quorumLabels) quorumLabels.innerHTML = `<span>0</span><span>${quorumRequired}</span><span>${wholeNumber}</span>`;

        if (!elements.quorumIndicator) return;
        const indicatorDot  = elements.quorumIndicator.querySelector('.indicator-dot');
        const indicatorText = elements.quorumIndicator.querySelector('.indicator-text');
        indicatorDot.classList.remove('quorum-not-met');
        if (quorumMet) {
            indicatorDot.classList.add('quorum-met');
            indicatorText.textContent = `ROLL CALL ${rollNumber} • Quorum Met`;
        } else if (totalVoted > 0) {
            indicatorDot.classList.add('quorum-not-met');
            indicatorText.textContent = `ROLL CALL ${rollNumber} • Quorum Not Met`;
        } else {
            indicatorText.textContent = 'INACTIVE';
        }
        setQuorumFill(totalVoted, wholeNumber);
        document.getElementById('quorum-progress-bar')?.setAttribute('aria-valuenow', totalVoted);
        return;
    }

    try {
        // Not in a live vote; fetch the most recent completed roll from the Clerk index
        const indexResponse = await fetch(CONGRESS_INDEX_CONFIG.workerUrl);
        if (!indexResponse.ok) throw new Error(`HTTP ${indexResponse.status}`);
        const jsonData = await indexResponse.json();

        const rollNumber = jsonData.latestRollNumber;
        const rollResponse = await fetch(`${CONGRESS_INDEX_CONFIG.workerUrl}/roll/${rollNumber}${jsonData.year ? `?year=${jsonData.year}` : ''}`);
        const rollXml = await rollResponse.text();
        
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(rollXml, 'text/xml');
        
        // Count total legislators and voting members from Clerk data
        const recordedVotes = xmlDoc.querySelectorAll('recorded-vote');
        const totalLegislators = recordedVotes.length;
        
        let yeas = 0, nays = 0, present = 0;
        recordedVotes.forEach(recordedVote => {
            const vote = recordedVote.querySelector('vote')?.textContent;
            if (vote === 'Yea') yeas++;
            else if (vote === 'Nay') nays++;
            else if (vote === 'Present') present++;
        });
        
        const totalVoted = yeas + nays + present;
        const quorumRequired = Math.ceil(totalLegislators / 2); // Majority of total legislators
        const quorumMet = totalVoted >= quorumRequired;
        
        // Update metrics
        elements.membersPresent.textContent = totalVoted;
        
        // Update quorum required display
        const quorumRequiredElement = document.querySelector('.quorum-metrics .metric-item:nth-child(2) .metric-value');
        if (quorumRequiredElement) {
            quorumRequiredElement.textContent = quorumRequired;
        }
        
        // Update quorum labels - show 0-215-430 scale
        const quorumLabels = document.querySelector('.quorum-labels');
        if (quorumLabels) {
            quorumLabels.innerHTML = `<span>0</span><span>${quorumRequired}</span><span>${totalLegislators}</span>`;
        }
        
        // Update session status metric to show Whole Number
        if (elements.quorumSessionStatus) {
            elements.quorumSessionStatus.textContent = totalLegislators;
        }
        
        // Update indicator
        const indicatorDot = elements.quorumIndicator.querySelector('.indicator-dot');
        const indicatorText = elements.quorumIndicator.querySelector('.indicator-text');
        
        indicatorDot.classList.remove('quorum-not-met');
        
        if (quorumMet) {
            indicatorDot.classList.add('quorum-met');
            indicatorText.textContent = `ROLL CALL ${rollNumber} • Quorum Met`;
        } else if (totalVoted > 0) {
            indicatorDot.classList.add('quorum-not-met');
            indicatorText.textContent = `ROLL CALL ${rollNumber} • Quorum Not Met`;
        } else {
            indicatorText.textContent = 'INACTIVE';
        }
        
        // Fill reveals the gradient left-to-right by the vote fraction.
        setQuorumFill(totalVoted, totalLegislators);
        document.getElementById('quorum-progress-bar')?.setAttribute('aria-valuenow', totalVoted);
        
    } catch (error) {
        console.error('Error updating quorum status:', error);
        // Fallback to original logic if Clerk data fails
        if (!state.data || !state.data.vote) return;
        
        const vote = state.data.vote;
        const totalVoted = vote.yeas + vote.nays + vote.present;
        const quorumRequired = getVotesNeeded(false);
        const quorumMet = totalVoted >= quorumRequired;
        
        elements.membersPresent.textContent = totalVoted;
        
        const indicatorDot = elements.quorumIndicator.querySelector('.indicator-dot');
        const indicatorText = elements.quorumIndicator.querySelector('.indicator-text');
        
        indicatorDot.classList.remove('quorum-not-met');
        
        if (quorumMet) {
            indicatorDot.classList.add('quorum-met');
            indicatorText.textContent = `ROLL CALL ${vote.rollCall} • Quorum Met`;
        } else if (totalVoted > 0) {
            indicatorDot.classList.add('quorum-not-met');
            indicatorText.textContent = `ROLL CALL ${vote.rollCall} • Quorum Not Met`;
        } else {
            indicatorText.textContent = 'INACTIVE';
        }
        
        // Fallback path: scale against the full chamber (435) so the fill,
        // gradient, and 0/218/435 labels all stay aligned.
        setQuorumFill(totalVoted, 435);
        document.getElementById('quorum-progress-bar')?.setAttribute('aria-valuenow', totalVoted);
    }
}

// Update Vote Display
