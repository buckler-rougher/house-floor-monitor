#!/usr/bin/env node
// PRECEDENTS OF THE HOUSE: reads the GPO's precedents of the House (Hinds', Cannon's, Deschler's and Deschler-Brown, and the 2017 series) from govinfo into dev/precedents.json, which dev/precedents-page.mjs turns
// into precedents.html.
//
//   GOVINFO_API_KEY=$(op read "op://Claude/GovInfo API/password") node dev/precedents-fetch.mjs
//
// The key is an api.data.gov key (the 1Password item "GovInfo API" in the Claude vault); it is read from the environment, sent as a header, and never written anywhere. govinfo files each volume as a package
// (GPO-HPREC-...) and each chapter, part, and section as a granule whose id carries its place: "...-V10-11-1" is a chapter, "...-1-2" a part under it, "...-1-2-1" a section under that. This keeps the titles and the
// ids, nothing else; the text stays at govinfo, which serves every granule as HTML and PDF. Hinds' (volumes 1 to 5) and Cannon's (6 to 11) share one numbering, so there is no volume 12 to find and Hinds' 6 to 8 do not exist.
//
// Whether a granule has text of its own is asked of govinfo (a part such as "A. General Principles" usually is only a heading, and its HTML address redirects to an error page), so `html` is true only where the file is really served.
//
// Shape: { source: { title, url, fetched }, sets: [{ id, name, volumes: [{ id, title, dateIssued, pdf, granules: [{ id, title, depth, html }] }] }] }
import fs from 'node:fs';
import path from 'node:path';
const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const KEY = process.env.GOVINFO_API_KEY;
if (!KEY) throw new Error('set GOVINFO_API_KEY (see the top of this file)');
const API = 'https://api.govinfo.gov';

const SETS = [
  { id: 'hinds', name: "Hinds' Precedents (1907)", ids: ['GPO-HPREC-HINDS-V1', 'GPO-HPREC-HINDS-V2', 'GPO-HPREC-HINDS-V3', 'GPO-HPREC-HINDS-V4', 'GPO-HPREC-HINDS-V5'] },
  { id: 'cannon', name: "Cannon's Precedents (1936)", ids: ['GPO-HPREC-CANNONS-V6', 'GPO-HPREC-CANNONS-V7', 'GPO-HPREC-CANNONS-V8', 'GPO-HPREC-CANNONS-V9', 'GPO-HPREC-CANNONS-V10', 'GPO-HPREC-CANNONS-V11'] },
  { id: 'deschler', name: "Deschler's and Deschler-Brown Precedents (1977 to 2013)", ids: [...Array.from({ length: 9 }, (_, k) => `GPO-HPREC-DESCHLERS-V${k + 1}`), 'GPO-HPREC-DESCHLERS-V10-11', 'GPO-HPREC-DESCHLERS-V12-13', ...Array.from({ length: 5 }, (_, k) => `GPO-HPREC-DESCHLERS-V${k + 14}`)] },
  { id: 'precedents', name: 'Precedents of the U.S. House of Representatives (2017 series)', ids: ['GPO-HPREC-PRECEDENTS-V1', 'GPO-HPREC-PRECEDENTS-V2', 'GPO-HPREC-PRECEDENTS-V3'] },
];

async function get(p) {
  for (let t = 0; t < 4; t++) {
    const res = await fetch(API + p, { headers: { 'x-api-key': KEY, accept: 'application/json' } });
    if (res.ok) return res.json();
    if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 2000 * (t + 1))); continue; }
    throw new Error(`${p}: HTTP ${res.status}`);
  }
  throw new Error(`${p}: gave up`);
}

const sets = [];
for (const set of SETS) {
  const volumes = [];
  for (const id of set.ids) {
    const sum = await get(`/packages/${id}/summary`);
    const granules = []; let mark = '*';
    for (;;) {
      const page = await get(`/packages/${id}/granules?offsetMark=${encodeURIComponent(mark)}&pageSize=1000`);
      for (const g of page.granules) granules.push({ id: g.granuleId, title: String(g.title).replace(/\s+/g, ' ').trim(), depth: g.granuleId.slice(id.length + 1).split('-').length });
      if (!page.nextPage || !page.offsetMark || !page.granules.length) break;
      mark = page.offsetMark;
    }
    volumes.push({ id, title: sum.title, dateIssued: sum.dateIssued, pdf: `https://www.govinfo.gov/content/pkg/${id}/pdf/${id}.pdf`, granules });
    console.log(`${id}: ${granules.length} granules`);
  }
  sets.push({ id: set.id, name: set.name, volumes });
}
// which granules have an HTML file: a HEAD request each, eight at a time; a redirect (govinfo's error page) or anything but 200 means no
const all = sets.flatMap((s) => s.volumes.flatMap((v) => v.granules.map((g) => ({ pkg: v.id, g }))));
let next = 0;
async function worker() {
  while (next < all.length) {
    const { pkg, g } = all[next++];
    for (let t = 0; t < 4; t++) {
      try {
        const res = await fetch(`https://www.govinfo.gov/content/pkg/${pkg}/html/${g.id}.htm`, { method: 'HEAD', redirect: 'manual' });
        if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 2000 * (t + 1))); continue; }
        g.html = res.status === 200 && /text\/html/.test(res.headers.get('content-type') || '');
        break;
      } catch { await new Promise((r) => setTimeout(r, 1500)); }
    }
    if (g.html === undefined) throw new Error(`could not tell whether ${g.id} has HTML`);
  }
}
await Promise.all(Array.from({ length: 8 }, worker));
const out = { source: { title: 'Precedents of the U.S. House of Representatives (GPO govinfo)', url: 'https://www.govinfo.gov/collection/precedents-of-the-house', fetched: new Date().toISOString().slice(0, 10) }, sets };
fs.writeFileSync(path.join(root, 'dev/precedents.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`${sets.reduce((n, s) => n + s.volumes.length, 0)} volumes, ${sets.reduce((n, s) => n + s.volumes.reduce((m, v) => m + v.granules.length, 0), 0)} granules -> dev/precedents.json`);
