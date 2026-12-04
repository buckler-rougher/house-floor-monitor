// Downloads each Hinds' and Cannon's chapter (HTML) named in dev/precedents.json into ./old/ for dev/precedents-index-old.py:  node dev/precedents-fetch-old.mjs dev/precedents.json
import fs from 'node:fs';
const d = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
fs.mkdirSync('old', { recursive: true });
const jobs = [];
for (const s of d.sets) if (s.id === 'hinds' || s.id === 'cannon') for (const v of s.volumes) for (const g of v.granules) if (g.html) jobs.push([v.id, g.id]);
let i = 0, ok = 0, bad = 0;
async function worker() {
  while (i < jobs.length) {
    const [pkg, id] = jobs[i++];
    const f = `old/${id}.htm`;
    if (fs.existsSync(f) && fs.statSync(f).size > 500) { ok++; continue; }
    for (let t = 0; t < 3; t++) {
      try {
        const r = await fetch(`https://www.govinfo.gov/content/pkg/${pkg}/html/${id}.htm`, { headers: { 'user-agent': 'Mozilla/5.0' } });
        const ct = r.headers.get('content-type') || '';
        if (r.ok && /html/.test(ct)) { const b = await r.text(); if (b.includes('<pre>')) { fs.writeFileSync(f, b); ok++; break; } }
      } catch {}
      if (t === 2) bad++;
      await new Promise((r) => setTimeout(r, 800));
    }
  }
}
await Promise.all(Array.from({ length: 5 }, worker));
console.log('jobs', jobs.length, 'ok', ok, 'bad', bad);
