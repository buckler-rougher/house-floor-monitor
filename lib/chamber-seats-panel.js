// The CHAMBER seating chart (the arch of seats), moved out of app.js (no change to what it does).
// A plain script loaded before app.js; its names are globals, as they were when they sat in app.js. Started from the end of app.js.

const US_CHAMBER_LAYOUT = {
    rows: [25, 31, 37, 43, 49, 55, 61, 67, 67],
    // side===-1 uses angles 30-85° (cos>0, screen RIGHT) → democrats
    // side=== 1 uses angles 95-149° (cos<0, screen LEFT)  → republicans
    leftParty: 'democrat',
    rightParty: 'republican'
};

function initFloorGrid() {
    renderArchSeats();
    updateFloorGrid();

    if ('ResizeObserver' in window && elements.floorArch) {
        floorGridResizeObserver = new ResizeObserver(() => {
            renderArchSeats();
            updateFloorGrid();
        });
        floorGridResizeObserver.observe(elements.floorArch);
    }
}

// The line the seats stand on, shared by the seats and by the drawn arcs behind them: the arcs used to take 96% of the height while the seats kept a band clear for the
// REPUBLICANS / DEMOCRATS labels, which agree on a wide screen (about 7px apart) and drift about 10px apart in the shorter phone map.
function archFloorY(container, height) {
    const archLabel = container.querySelector('.arch-label');
    const labelBand = (archLabel ? archLabel.offsetHeight : 12) + 6;
    return Math.max(height - labelBand, height * 0.80);
}

function renderArchSeats() {
    if (!elements.floorArch) return;

    const container = elements.floorArch;
    container.querySelectorAll('.seat, .chamber-rings-svg').forEach(el => el.remove());

    const w = container.offsetWidth || 720;
    const h = container.offsetHeight || 280;
    const nRows = US_CHAMBER_LAYOUT.rows.length;
    const cx = w / 2;
    const floorY = archFloorY(container, h);
    const innerR = w * 0.16, outerR = w * 0.47;
    const aisleHalfW = 21; // half of 42px center-aisle

    // Draw SVG arc guides using the same math as the dots
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    svg.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:0;overflow:visible;';
    svg.classList.add('chamber-rings-svg');

    for (let rowIdx = 0; rowIdx < nRows; rowIdx++) {
        const rp = rowIdx / (nRows - 1);
        const R = innerR + (outerR - innerR) * rp;
        const opacity = 0.18 - rowIdx * 0.008;
        // Per-row gap angle so center gap is exactly aisleHalfW pixels at every row radius
        const gapAngle = R > aisleHalfW ? Math.acos(aisleHalfW / R) : Math.PI / 2;

        // Two arc segments per row; one per side of center aisle
        for (const [aStart, aEnd] of [[0, gapAngle], [Math.PI - gapAngle, Math.PI]]) {
            const segSteps = Math.max(3, Math.round(40 * (aEnd - aStart) / (Math.PI / 2)));
            let d = '';
            for (let s = 0; s <= segSteps; s++) {
                const angle = aStart + (aEnd - aStart) * (s / segSteps);
                const px = cx + R * Math.cos(angle);
                const py = floorY - R * Math.sin(angle);
                d += (s === 0 ? 'M' : 'L') + `${px.toFixed(1)} ${py.toFixed(1)} `;
            }
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', d);
            path.setAttribute('fill', 'none');
            path.setAttribute('stroke', `rgba(139,148,158,${opacity.toFixed(3)})`);
            path.setAttribute('stroke-width', '1');
            svg.appendChild(path);
        }
    }

    // Insert SVG before labels
    const firstLabel = container.querySelector('.arch-label, .dais-label');
    container.insertBefore(svg, firstLabel || container.firstChild);

    const seats = createUsChamberLayout(container, US_CHAMBER_LAYOUT);
    seats.forEach(seatData => {
        const seat = document.createElement('div');
        seat.className = 'seat';
        seat.dataset.party = seatData.party;
        seat.dataset.row = seatData.row;
        seat.dataset.seatOrder = seatData.order;
        seat.style.left = `${seatData.x}%`;
        seat.style.top = `${seatData.y}%`;
        container.appendChild(seat);
    });
}

function createUsChamberLayout(container, config) {
    const width = container.offsetWidth || 720;
    const height = container.offsetHeight || 280;
    const centerX = width / 2;

    // Reserve a clear band at the bottom for the REPUBLICANS / DEMOCRATS labels.
    // The arc used to end at 96% of the height, which ran the outermost seats of
    // every row straight through the label text -- four of them overlapped it
    // outright. Measured from the label so it still fits when the mobile rules
    // shrink the type.
    const floorY = archFloorY(container, height);
    const innerR = width * 0.16, outerR = width * 0.47;
    const aisleHalfW = 21;
    const seats = [];

    // Where the aisle falls. The rows were split at count/2, which is not an even
    // map at all: the odd seat in each odd row always went to the same side,
    // giving a fixed 222 Democrat / 213 Republican chamber. Against the current
    // 218 Republicans that is five members with nowhere to sit, and
    // fillPartySeats clamps to seats.length -- so those votes were silently
    // dropped from the map. Follow the real numbers, falling back to an even
    // split until the Clerk's member data has loaded.
    const demMembers = houseMakeup?.democrats || 0;
    const repMembers = houseMakeup?.republicans || 0;
    const demShare = (demMembers + repMembers) > 0
        ? demMembers / (demMembers + repMembers)
        : 0.5;

    // Round cumulatively rather than per row: rounding each row on its own
    // accumulates error and the side totals drift off the real counts.
    let seatsSoFar = 0, demSoFar = 0;
    // Captured from the middle row and handed to the drawn aisle below, so the
    // graphic follows the divide instead of staying at 50%.
    let aisleMidAngle = Math.PI / 2;

    config.rows.forEach((count, rowIdx) => {
        const rowProgress = rowIdx / (config.rows.length - 1);
        const demCount = Math.max(0, Math.min(count,
            Math.round((seatsSoFar + count) * demShare) - demSoFar));
        const repCount = count - demCount;
        seatsSoFar += count;
        demSoFar += demCount;
        const R = innerR + (outerR - innerR) * rowProgress;
        // gapAngle ensures center gap = exactly aisleHalfW*2 pixels at this row's radius
        const gapAngle = R > aisleHalfW ? Math.acos(aisleHalfW / R) : Math.PI / 2;

        // Each side used to get exactly gapAngle of arc whatever its seat count, so
        // a 280-member party occupied the same 224px as a 155-member one and only
        // got denser. Split the usable arc by share instead: the blocks are now
        // proportional and the divide slides to wherever the parties actually
        // part, the way a parliament diagram reads. The aisle keeps its width --
        // PI - 2*gapAngle either way -- it just stops being pinned to the middle.
        const demSpan = 2 * gapAngle * demShare;
        const repSpan = 2 * gapAngle - demSpan;
        if (rowIdx === Math.floor(config.rows.length / 2)) aisleMidAngle = (demSpan + Math.PI - repSpan) / 2;

        for (let i = 0; i < count; i++) {
            const side = i < demCount ? -1 : 1;
            const sideIndex = side === -1 ? i : i - demCount;
            const sideCount = side === -1 ? demCount : repCount;
            const sideProgress = sideCount > 1 ? sideIndex / (sideCount - 1) : 0;
            // side===-1: Democrat, screen RIGHT, angle 0 (right edge, floor) → gapAngle (right of aisle)
            // side=== 1: Republican, screen LEFT, angle PI-gapAngle (left of aisle) → PI (left edge, floor)
            const angle = side === -1
                ? demSpan * sideProgress
                : (Math.PI - repSpan) + repSpan * sideProgress;
            const x = centerX + R * Math.cos(angle);
            const y = floorY - R * Math.sin(angle);
            
            seats.push({
                party: side === 1 ? config.rightParty : config.leftParty,
                row: rowIdx + 1,
                order: (rowProgress * 1000) + sideProgress,
                x: (x / width) * 100,
                y: (y / height) * 100
            });
        }
    });

    // Point the drawn aisle at the divide. It is anchored at the arc's centre and
    // rotated to the dividing angle, so it stays a radius of the same chamber
    // rather than a vertical band that happens to line up only at a 50/50 split.
    const aisleEl = container.querySelector('.center-aisle');
    if (aisleEl) {
        const deg = (Math.PI / 2 - aisleMidAngle) * 180 / Math.PI;
        aisleEl.style.left = `${(centerX / width) * 100}%`;
        aisleEl.style.bottom = `${height - floorY}px`;
        aisleEl.style.transformOrigin = 'bottom center';
        aisleEl.style.transform = `translateX(-50%) rotate(${deg.toFixed(2)}deg)`;
    }

    return seats.slice(0, HOUSE_TOTAL_MEMBERS);
}

let _absenteeInFlight = false;
let _absenteeDebounceTimer = null;
