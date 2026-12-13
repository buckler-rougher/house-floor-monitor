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
  ['Reporter search result', '.reporter-search-result', '<button type="button" class="reporter-search-result" style="display:block;width:100%;text-align:left;border:0;background:none;color:inherit;padding:6px 10px">Example Reporter, @example</button>'],
  ['REMOVED: calendar day (.cal-day)', '.cal-day', '<div style="display:grid;grid-template-columns:repeat(2,64px);gap:6px"><div class="cal-day cal-day-vote" style="padding:4px"><span class="cal-num">12</span></div><div class="cal-day cal-day-added" style="padding:4px"><span class="cal-num">13</span></div></div>'],
  ['REMOVED: calendar month card', '.voting-calendar-month', '<div class="voting-calendar-month" style="width:100%"><div style="padding:14px">December 2026</div></div>'],
];
const COLS = [['before', 'rest', 'Rest, before'], ['after', 'rest', 'Rest, after'], ['before', 'hover', 'Hover, before'], ['after', 'hover', 'Hover, after'], ['before', 'live', 'Interactive, before'], ['after', 'live', 'Interactive, after']];
async function main() {
  const [b, a] = await Promise.all(['hover-before.css', 'hover-after.css'].map((u) => fetch(u).then((r) => r.text())));
  const css = { before: b.replace(/:root\b/g, ':host'), after: a.replace(/:root\b/g, ':host') };
  const grid = document.getElementById('grid');
  for (const [c, , label] of COLS) { const h = document.createElement('div'); h.className = 'hd'; h.textContent = label; grid.appendChild(h); }
  for (const [name, target, html] of ITEMS) {
    const t = document.createElement('div'); t.className = 'nm'; t.textContent = name; grid.appendChild(t);
    for (const [ver, mode] of COLS.map((c) => c)) {
      const host = document.createElement('div'); host.className = 'cell'; grid.appendChild(host);
      const root = host.attachShadow({ mode: 'open' });
      let text = css[ver];
      if (mode === 'hover') text = text.replace(/:hover/g, '.fh');
      const st = document.createElement('style'); st.textContent = text + ':host{display:block;box-sizing:border-box;padding:16px;background:#0d1117;color:var(--text-primary,#e6edf3);font-family:var(--font-sans,sans-serif);font-size:13px}';
      root.appendChild(st);
      const box = document.createElement('div'); box.innerHTML = html; root.appendChild(box);
      if (mode === 'hover') box.querySelectorAll(target).forEach((e) => e.classList.add('fh'));
      if (mode === 'rest' || mode === 'hover') box.style.pointerEvents = 'none';
    }
  }
}
main();
