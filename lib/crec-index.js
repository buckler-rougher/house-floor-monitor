/**
 * The Congressional Record as something the site can SHOW, not only grade against (lib/crec.js grades the caption-derived speaker names; this reads the same file for the page).
 *
 * GPO publishes the Record the morning after a sitting, one MODS file per day (https://www.govinfo.gov/metadata/pkg/CREC-YYYY-MM-DD/mods.xml, 1 to 3 MB), made of granules: one per
 * speech, one per bill's debate, one per Extension of Remarks, and a few for the Daily Digest. Each carries its title, its citation ("172 Cong. Rec. H6489"), the people it names by
 * bioguide id, and the bills it names. Too heavy to parse in a Worker (10 ms of CPU), so .github/workflows/crec.yml reads them nightly (dev/refresh-crec.mjs) and publishes a small index
 * the page loads: what each Member said on the floor lately, and each day's Daily Digest.
 *
 * Only pagePrefix H is the floor. E pages are Extensions of Remarks (text a Member SUBMITS for printing, never said in the room) and D pages are the Daily Digest.
 *
 *   CrecIndex.parseDay(modsXml)                -> { date, volume, issue, digest: [[title, granuleId]], floor: [{ id, title, cite, at, who: [bioguideId], bills: ['HR3514'] }] }
 *   CrecIndex.addDay(index, day, { keep })     -> index, with the day added: index.days[date] = { vol, no, digest }, index.members[id] = [[date, granuleId, title, cite], ...] newest first
 *   CrecIndex.granuleText(html)                -> the printed text of a granule's HTML page (null when it is not the Record's)
 *   CrecIndex.granuleUrl(date, id)             -> the Record's own text of that granule (HTML, a <pre> of the printed page)
 */
(function (root) {
  'use strict';

  const unentity = (s) => String(s || '').replace(/&apos;|&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const one = (re, s) => { const m = re.exec(s); return m ? m[1] : ''; };

  function parseDay(modsXml) {
    const out = { date: '', volume: '', issue: '', digest: [], floor: [], ext: [] };
    if (typeof modsXml !== 'string') return out;
    const chunks = modsXml.split(/(?=<relatedItem type="constituent")/);
    for (let i = 1; i < chunks.length; i++) {
      const b = chunks[i];
      const id = one(/ID="id-(CREC-[^"]+)"/, b);
      if (!id) continue;
      const prefix = one(/<pagePrefix>([^<]*)<\/pagePrefix>/, b);
      const title = unentity(one(/<title>([^<]*)<\/title>/, b)).trim();
      if (!out.date) out.date = one(/<granuleDate>([^<]*)<\/granuleDate>/, b);
      if (!out.volume) { const m = /Congressional Record Vol\. (\d+), No\. (\d+)/.exec(b); if (m) { out.volume = m[1]; out.issue = m[2]; } }
      if (prefix === 'D') { out.digest.push([title, id]); continue; }
      if (prefix !== 'H' && prefix !== 'E') continue;
      const who = [], seen = new Set();
      const memRe = /<congMember\s([^>]*)>/g;
      let m;
      while ((m = memRe.exec(b)) !== null) {
        const bio = one(/bioGuideId="([^"]+)"/, m[1]);
        if (bio && /role="SPEAKING"/.test(m[1]) && !seen.has(bio)) { seen.add(bio); who.push(bio); }
      }
      const bills = [], seenB = new Set(), subject = [];
      const billRe = /<bill\s([^>]*)\/?>/g;
      while ((m = billRe.exec(b)) !== null) {
        const n = one(/number="(\d+)"/, m[1]), t = one(/type="([A-Z]+)"/, m[1]);
        if (!n || !t) continue;
        if (!seenB.has(t + n)) { seenB.add(t + n); bills.push(t + n); }
        // a bill the granule is ABOUT (its headline, title, or first paragraph names it), not one it mentions in passing
        if (/context="(?:HEADERLINE|FIRSTPARAGRAPH|TITLE)"/.test(m[1]) && !subject.includes(t + n)) subject.push(t + n);
      }
      const g = {
        id, title, who, bills, subject,
        cite: unentity(one(/<identifier type="preferred citation">([^<]*)<\/identifier>/, b)).replace(/^\d+\s+Cong\.\s+Rec\.\s+/, ''),
        at: one(/<time from="(\d\d:\d\d)/, b),
      };
      (prefix === 'E' ? out.ext : out.floor).push(g);
    }
    return out;
  }

  // Granule ids carry their page: ...-PgH6489-2 is page H6489, second item. Newest page first inside a day.
  const pageOrder = (id) => { const m = /PgH(\d+)(?:-(\d+))?/.exec(id || ''); return m ? [+m[1], m[2] ? +m[2] : 1] : [0, 0]; };

  function addDay(index, day, opts) {
    const keep = (opts && opts.keep) || 25;
    if (!day || !day.date) return index;
    index.days = index.days || {}; index.members = index.members || {}; index.bills = index.bills || {};
    index.days[day.date] = { vol: day.volume, no: day.issue, digest: day.digest };
    // each bill's own debate (d) and the statements Members had printed about it (s): [date, granuleId, title, cite, [bioguideId]]
    for (const k of Object.keys(index.bills)) {
      for (const f of ['d', 's']) index.bills[k][f] = (index.bills[k][f] || []).filter((r) => r[0] !== day.date);
      if (!index.bills[k].d.length && !index.bills[k].s.length) delete index.bills[k];
    }
    const forBills = (list, f) => { for (const g of list) for (const k of g.subject || []) { const e = (index.bills[k] = index.bills[k] || { d: [], s: [] }); e[f].push([day.date, g.id, g.title, g.cite, g.who]); } };
    forBills(day.floor, 'd'); forBills(day.ext || [], 's');
    // a day is added once: whatever an earlier run said about it is dropped first
    for (const id of Object.keys(index.members)) index.members[id] = index.members[id].filter((r) => r[0] !== day.date);
    const speeches = day.floor.filter((g) => g.who.length).slice().sort((a, b) => { const x = pageOrder(a.id), y = pageOrder(b.id); return (y[0] - x[0]) || (y[1] - x[1]); });
    for (const g of speeches) for (const who of g.who) (index.members[who] = index.members[who] || []).push([day.date, g.id, g.title, g.cite]);
    for (const id of Object.keys(index.members)) {
      index.members[id].sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));   // stable: the page order inside a day is kept
      index.members[id] = index.members[id].slice(0, keep);
      if (!index.members[id].length) delete index.members[id];
    }
    return index;
  }

  const CAPS = new Set(['US', 'U.S.', 'SNAP', 'FEMA', 'ICE', 'DC', 'D.C.', 'NATO', 'GOP', 'IRS', 'FBI', 'CBO', 'HHS', 'VA', 'TSA', 'NASA', 'STEM', 'AI', 'NDAA', 'DHS', 'DOD', 'EPA', 'FDA', 'CDC', 'NIH', 'USDA', 'CHIPS', 'PFAS', 'COVID-19', 'II', 'III', 'IV']);
  const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with', 'from', 'over']);
  // The Record prints its headings in capitals: title case, keeping acronyms, bill numbers, and the like as they were
  function title(t) {
    return String(t || '').toLowerCase().split(/(\s+)/).map((w, i) => {
      if (!w.trim()) return w;
      const up = w.replace(/[^A-Za-z0-9.-]/g, '').toUpperCase();
      if (CAPS.has(up) || /\d/.test(w) || /\./.test(w)) return w.toUpperCase();
      if (i > 0 && SMALL.has(w)) return w;
      return w.replace(/^([^a-z]*)([a-z])/, (_, a, b) => a + b.toUpperCase()).replace(/-([a-z])/g, (_, c) => '-' + c.toUpperCase()).replace(/\bMc([a-z])/, (_, c) => 'Mc' + c.toUpperCase());
    }).join('');
  }

  const granuleUrl = (date, id) => `https://www.govinfo.gov/content/pkg/CREC-${date}/html/${id}.htm`;

  // The printed page inside GPO's HTML for one granule: the <pre>, without markup or the header lines. null when what came back is not the Record's page (GPO answers a missing package with a 200 and an HTML error page).
  function granuleText(html) {
    const pre = /<pre>([\s\S]*?)<\/pre>/.exec(String(html || ''));
    if (!pre || !/Congressional Record/.test(html)) return null;
    return pre[1].replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/^\s*\[Congressional Record[^\n]*\n(?:\[[^\n]*\n)*/, '').replace(/^From the Congressional Record Online[^\n]*\n/m, '').trim();
  }

  const api = { parseDay, addDay, granuleUrl, title, granuleText };
  root.CrecIndex = api;   // always: the Worker imports this file for its side effect, as it does lib/bill-id.js
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
