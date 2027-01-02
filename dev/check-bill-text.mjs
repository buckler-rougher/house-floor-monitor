#!/usr/bin/env node
// Try the bill-text reader on real GovInfo XML: node dev/check-bill-text.mjs BILLS-119hr1enr BILLS-119s1is ...
// Prints, for each package, the time to draw it, the size, the sections found, and every element name in the file with its count (to spot one the reader does not know).
import { createRequire } from 'node:module';
const BT = createRequire(import.meta.url)('../lib/bill-text-render.js');
for (const pkg of process.argv.slice(2)) {
  const r = await fetch(BT.xmlUrl(pkg), { headers: { 'User-Agent': 'house-floor-monitor bill text check (github.com/buckler-rougher/house-floor-monitor)' } });
  if (!r.ok) { console.log(pkg, 'HTTP', r.status); continue; }
  const xml = await r.text();
  const t0 = performance.now(), out = BT.render(xml), ms = Math.round(performance.now() - t0);
  const names = {}; for (const m of xml.matchAll(/<([A-Za-z][\w:.-]*)[\s>\/]/g)) names[m[1]] = (names[m[1]] || 0) + 1;
  console.log(`${pkg}: xml ${Math.round(xml.length / 1024)} KB, drawn in ${ms} ms, html ${out ? Math.round(out.html.length / 1024) : 0} KB, sections ${out ? out.sections : 'none'}, legis-num "${out && out.head.legisNum}"`);
  console.log('  elements: ' + Object.entries(names).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' '));
  if (out) console.log(`  contents: ${out.toc.length} entries, ${out.side} in the side list; side: ${[...out.html.matchAll(/data-toc="([^"]*)"/g)].slice(0, 6).map((m) => m[1]).join(' | ')}; first: ${out.toc.slice(0, 4).map((x) => x.label).join(' | ')}; last: ${out.toc.slice(-1).map((x) => x.label)}`);
  if (out) console.log('  start: ' + out.html.slice(0, 600).replace(/\n/g, ' '));
}
