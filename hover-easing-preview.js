// Staging-only preview: every element whose hover changed, drawn six ways with the OLD stylesheet (before) and the NEW one (after): at rest, held in its hover state, and live (hover it yourself).
const ITEMS = [
  ['Members row (.mem-row)', '.mem-row', '<button type="button" class="mem-row dem"><span style="width:34px;height:34px;border-radius:50%;background:#30363d;display:block"></span><span class="mem-who"><b>Ocasio-Cortez, Alexandria</b></span><span>98%</span><span>1%</span><span>0%</span><span>1%</span></button>', 'width:100%'],
  ['Amendments table row', 'tr', '<table class="amendments-table" style="width:100%"><tbody><tr><td style="padding:10px 12px">Amendment 12 to HR 1234, offered by Rep. Example</td></tr></tbody></table>'],
  ['Info popup table row', 'tr', '<table class="info-popup-table" style="width:100%"><tbody><tr><td style="padding:10px 12px">Chapter 4, Section 2: Privileged resolutions</td></tr></tbody></table>'],
  ['Time Machine: previous month (.tm-nav-btn)', '.tm-nav-btn', '<button type="button" class="tm-nav-btn" aria-label="Previous month"><span style="font-size:16px">‹</span></button>'],
  ['Time Machine: Leave (.tm-leave)', '.tm-leave', '<button type="button" class="tm-leave">Leave</button>'],
  ['Time Machine: Go (.tm-go)', '.tm-go', '<button type="button" class="tm-go">Go</button>'],
  ['Time Machine: agenda row (.tm-ag-row)', '.tm-ag-row', '<button type="button" class="tm-ag-row"><span class="tm-ag-time">1:30 PM</span><span class="tm-ag-body">Debate on HR 1234</span></button>'],
  ['Senate: Back to ballot (.se-back)', '.se-back', '<div style="display:flex"><button type="button" class="se-back">Back to ballot 3</button></div>'],
  ['Balance of Power bars (.progress-fill)', '.progress-fill.yeas, .progress-fill.nays', '<div style="display:flex;height:26px;background:#21262d;border-radius:6px;width:100%"><div class="progress-fill yeas" style="width:50%"></div><div class="progress-fill present" style="width:6%"></div><div class="progress-fill nays" style="width:44%"></div></div>'],
  ['Vote record button (.vrec-vote-btn)', '.vrec-vote-btn', '<button type="button" class="vrec-vote-btn">Yea</button>'],
  ['Reporter search result', '.reporter-search-result', '<button type="button" class="reporter-search-result" style="display:block;width:100%;text-align:left">Example Reporter, @example</button>'],
  ['Leadership card (.lead-card)', '.lead-card', '<div class="has-members" style="width:100%"><div class="lead-card" data-open-member="x" style="padding:10px"><span class="lead-name">Speaker of the House</span></div></div>'],
  ['Missing Members row (.absentee-member)', '.absentee-member', '<div class="has-members" style="width:100%"><div id="absentee-list"><div class="absentee-member" data-open-member="x"><span class="absentee-name">Rep. Example (D-ST)</span></div></div></div>'],
  ['Bill card: passed', '.bill-card', '<div style="width:100%"><button type="button" class="bill-card" data-status="passed"><span class="bill-status"></span><span style="flex:1">HR 1234—Example Act</span><span class="bill-chevron">›</span></button></div>'],
  ['Bill card: failed', '.bill-card', '<div style="width:100%"><button type="button" class="bill-card" data-status="failed"><span class="bill-status"></span><span style="flex:1">HR 2345—Another Act</span><span class="bill-chevron">›</span></button></div>'],
  ['Bill card: roll call', '.bill-card', '<div style="width:100%"><button type="button" class="bill-card" data-status="roll-call"><span class="bill-status"></span><span style="flex:1">HR 3456—Third Act</span><span class="bill-chevron">›</span></button></div>'],
  ['Bill card: scheduled', '.bill-card', '<div style="width:100%"><button type="button" class="bill-card" data-status="scheduled"><span class="bill-status"></span><span style="flex:1">HR 4567—Fourth Act</span><span class="bill-chevron">›</span></button></div>'],
  ['Committee card', '.committee-card', '<div style="width:100%"><button type="button" class="committee-card"><span class="committee-room">2118 RHOB</span><span class="committee-what">Rules Committee</span></button></div>'],
  ['Airport delay', '.airport-delay-item-link', '<div style="width:100%"><a href="#" class="airport-delay-item-link"><div class="airport-delay-item"><div class="airport-info-col"><span class="airport-info">DCA · Ronald Reagan National Airport</span><span class="airport-item-sub">No delay reported</span></div><span class="airport-status normal">No delays</span></div></a></div>'],
  ['Members window: subcommittee header (.cw-sub-head)', '.cw-sub-head', '<div style="width:100%"><button type="button" class="cw-sub-head"><span class="cw-sub-name"><b>Subcommittee on Example</b></span></button></div>'],
  ['Whip schedule toggle', '.whip-sched-toggle', '<button type="button" class="whip-sched-toggle">Show original text</button>'],
  ['Member card: votes most like theirs (.mem-like)', '.mem-like', '<div class="mem-likes" style="grid-template-columns:1fr"><button type="button" class="mem-like"><span class="mem-photo" style="width:34px;height:34px"></span><span><b>Michael K. Simpson</b><i>R-ID</i></span><em>99%</em></button></div>'],
  ['Members: Show more (.mem-more)', '.mem-more', '<button type="button" class="mem-more">Show 12 more</button>'],
  ['Members: Back (.mem-back)', '.mem-back', '<button type="button" class="mem-back"><span>‹ All Members</span></button>'],
  ['REMOVED: calendar day (.cal-day)', '.cal-day', '<div style="display:grid;grid-template-columns:repeat(2,64px);gap:6px"><div class="cal-day cal-day-vote" style="padding:4px"><span class="cal-num">12</span></div><div class="cal-day cal-day-added" style="padding:4px"><span class="cal-num">13</span></div></div>'],
  ['REMOVED: calendar month card', '.voting-calendar-month', '<div class="voting-calendar-month" style="width:100%"><div style="padding:14px">December 2026</div></div>'],
];
const BTN_ITEMS = [
  ['Clamp: round + (.clamp-toggle)', '.clamp-toggle', '<div class="clamp" style="position:relative;height:44px;width:100%"><button type="button" class="clamp-toggle" aria-label="Show more"><span style="font-size:14px;line-height:1">+</span></button></div>'],
  ['Clamp: Show more pill (.clamp-toggle.has-count)', '.clamp-toggle', '<div class="clamp" style="position:relative;height:44px;width:100%"><button type="button" class="clamp-toggle has-count"><span>+</span><span class="clamp-count">12 more</span></button></div>'],
  ['Bill number chip (.bill-open)', '.bill-open', '<p style="margin:0">See <button type="button" class="bill-open">HR 1234</button> for text</p>'],
  ['Bill link in proceedings (.proc-bill-link)', '.proc-bill-link', '<p style="margin:0">Considered <button type="button" class="proc-bill-link">HR 1234</button></p>'],
  ['Member name chip (.mem-link)', '.mem-link', '<p style="margin:0">Sponsor <button type="button" class="mem-link">Rep. Example</button></p>'],
  ['Member bill chip (.mem-bill)', '.mem-bill', '<p style="margin:0">Sponsored <button type="button" class="mem-bill">HR 2345</button></p>'],
  ['Rule cite chip (.rule-cite)', '.rule-cite', '<p style="margin:0">Under <button type="button" class="rule-cite">Rule XXII</button></p>'],
  ['Bill window: document link (.bill-doc-link)', '.bill-doc-link', '<a href="#" class="bill-doc-link">Text of HR 1234</a>'],
  ['Bill window link: rule', '.bill-modal-link', '<div class="bill-link-group" style="display:flex"><a href="#" class="bill-modal-link rule">H Res 1</a></div>'],
  ['Bill window link: suspension', '.bill-modal-link', '<div class="bill-link-group" style="display:flex"><a href="#" class="bill-modal-link suspension">Suspension</a></div>'],
  ['Bill window link: may be considered', '.bill-modal-link', '<div class="bill-link-group" style="display:flex"><a href="#" class="bill-modal-link maybe">May be considered</a></div>'],
  ['Bill window link: Senate', '.bill-modal-link', '<div class="bill-link-group" style="display:flex"><a href="#" class="bill-modal-link senate">Senate</a></div>'],
  ['Show petition (.dp-toggle)', '.dp-toggle', '<button type="button" class="dp-toggle">Show petition</button>'],
  ['Show signers (.dp-signers-btn)', '.dp-signers-btn', '<button type="button" class="dp-signers-btn">Show signers</button>'],
  ['PDF button (.amdt-pdf-btn)', '.amdt-pdf-btn', '<a href="#" class="amdt-pdf-btn">PDF</a>'],
  ['Copy link (.bill-copy-link)', '.bill-copy-link', '<button type="button" class="bill-copy-link bill-modal-link" style="font-family:inherit">Copy link</button>'],
];
const COLS = [['before', 'rest', 'Rest, before'], ['after', 'rest', 'Rest, after'], ['before', 'hover', 'Hover, before'], ['after', 'hover', 'Hover, after'], ['before', 'live', 'Interactive, before'], ['after', 'live', 'Interactive, after']];
async function main() {
  const load = async (f1, f2) => { const [b, a] = await Promise.all([f1, f2].map((u) => fetch(u).then((r) => r.text()))); return { before: b.replace(/:root\b/g, ':host'), after: a.replace(/:root\b/g, ':host') }; };
  const cssA = await load('hover-before.css', 'hover-after.css'), cssB = await load('hover-before-btn.css', 'hover-after-btn.css');
  const grid = document.getElementById('grid');
  for (const [c, , label] of COLS) { const h = document.createElement('div'); h.className = 'hd'; h.textContent = label; grid.appendChild(h); }
  for (const [group, name, target, html] of [...ITEMS.map((i) => [cssA, ...i]), ...BTN_ITEMS.map((i) => [cssB, ...i])]) {
    const t = document.createElement('div'); t.className = 'nm'; t.textContent = name; grid.appendChild(t);
    for (const [ver, mode] of COLS.map((c) => c)) {
      const host = document.createElement('div'); host.className = 'cell'; grid.appendChild(host);
      const root = host.attachShadow({ mode: 'open' });
      let text = group[ver];
      if (mode === 'hover') text = text.replace(/:hover/g, '.fh');
      const st = document.createElement('style'); st.textContent = text + ':host{display:block;box-sizing:border-box;padding:16px;background:#0d1117;color:var(--text-primary,#e6edf3);font-family:var(--font-sans,sans-serif);font-size:13px}';
      root.appendChild(st);
      const box = document.createElement('div'); box.innerHTML = html; root.appendChild(box);
      if (mode === 'hover') box.querySelectorAll(target).forEach((e) => e.classList.add('fh'));
      if (mode === 'rest' || mode === 'hover') box.style.pointerEvents = 'none';
    }
  }
}
function metrics() {
  const cells = [...document.querySelectorAll('#grid .cell')], names = [...document.querySelectorAll('#grid .nm')].map((e) => e.textContent);
  const rgb = (v) => v.replace(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+) \/ ([\d.]+)\)/, (m, r, g, b, a) => `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`);
  let h = '<h2>Measured on the hover cells (computed styles, After stylesheet)</h2><table id="m"><tr><th>Element</th><th>Corner radius</th><th>Fill</th><th>Hairline / border</th><th>Padding</th><th>Height</th></tr>';
  names.forEach((n, i) => {
    const el = cells[i * 6 + 3].shadowRoot.querySelector('.fh'); if (!el) return;
    const mel = el.querySelector('.airport-delay-item') || el; const c = getComputedStyle(mel), r = mel.getBoundingClientRect();
    const line = c.boxShadow !== 'none' ? rgb(c.boxShadow).replace(/ 0px 0px 0px 1px inset/, ' inset 1px') : (c.borderTopWidth !== '0px' ? c.borderTopWidth + ' ' + rgb(c.borderTopColor) : 'none');
    h += `<tr><td>${n}</td><td>${c.borderRadius}</td><td>${rgb(c.backgroundColor)}</td><td>${line}</td><td>${c.padding}</td><td>${Math.round(r.height)}px</td></tr>`;
  });
  const t = document.createElement('div'); t.innerHTML = h + '</table>'; document.body.appendChild(t);
}
main().then(() => setTimeout(metrics, 300));
