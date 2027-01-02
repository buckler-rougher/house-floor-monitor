// EVERYTHING a BILLSTATUS file holds about a bill, for the bill pages (lib/bill-page-render.js, functions/bill/[[path]].js).
//
//   parseFull(xml) -> { congress, type, number, ... } | null
//
// WHY A GENERIC READER: the bulk files (https://www.govinfo.gov/bulkdata/BILLSTATUS) grow fields from time to time, and the page is meant to carry all of them ("everything should be there"). So the XML is
// turned into plain JSON as it is, element names kept (camelCase, as GovInfo writes them), and only three things are decided here:
//   * a list is always an array: <item> children, and the repeated <summary>, <amendment>, <recordedVote>, <committeeReport>, <cboCostEstimate>, <note>, <law>, <calendarNumber> elements;
//   * an element with no children is its text (CDATA kept raw: the CRS summary is HTML, cleaned by the page), empty ones are dropped;
//   * a few derived or bookkeeping blocks are not kept (actionTypeCounts, actionByCounts, dublinCore, version): they can be worked out from what is kept, and they are a third of a big bill's bytes.
// What the page reads is listed at the top of lib/bill-page-render.js. A chunk file is { "<number>": record }, fifty numbers to a file, gzipped (see dev/build-pipeline-data.mjs writeFullChunks).

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos));/gi, (_, d, h, n) => (n ? ENT[n.toLowerCase()] : String.fromCodePoint(d ? +d : parseInt(h, 16))));

// always arrays, whatever their length in this file
const LISTS = new Set(['item', 'summary', 'amendment', 'recordedVote', 'committeeReport', 'cboCostEstimate', 'note', 'law', 'calendarNumber', 'legislativeSubject']);
const SKIP = new Set(['actionTypeCounts', 'actionByCounts', 'dublinCore', 'version', 'updateDateIncludingText']);

// XML -> a tree of { name, children[] | text }. No attributes are read (BILLSTATUS uses none that matter). A tolerant scanner, not a validator.
function tree(xml) {
  const root = { name: '#root', kids: [] }, stack = [root];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w:.-]*)[^>]*?(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text = (top.text || '') + m[1];
    else if (m[5] !== undefined) { if (m[5].trim()) top.text = (top.text || '') + decode(m[5]); }
    else if (m[3]) {
      if (m[2]) { if (stack.length > 1) stack.pop(); }
      else { const el = { name: m[3], kids: [] }; top.kids.push(el); if (!m[4]) stack.push(el); }
    }
  }
  return root;
}

function plain(el) {
  if (!el.kids.length) { const t = (el.text || '').trim(); return t || undefined; }
  const out = {}, listed = {};
  for (const k of el.kids) {
    if (SKIP.has(k.name)) continue;
    const v = plain(k);
    if (v === undefined) continue;
    if (LISTS.has(k.name)) (listed[k.name] ||= []).push(v);
    else out[k.name] = v;
  }
  // <foo><item>..</item><item>..</item></foo> is just the array; <foo><summary>..</summary></foo> likewise
  const keys = Object.keys(listed);
  if (keys.length === 1 && !Object.keys(out).length) return listed[keys[0]];
  for (const k of keys) out[k] = listed[k];
  return Object.keys(out).length ? out : undefined;
}

export function parseFull(xml) {
  const src = String(xml || '');
  if (!/<bill>/.test(src)) return null;
  const root = tree(src);
  const find = (el, name) => el.kids.find((k) => k.name === name);
  const bs = find(root, 'billStatus') || root;
  const bill = find(bs, 'bill');
  if (!bill) return null;
  const rec = plain(bill);
  if (!rec || !rec.type || !/^\d+$/.test(String(rec.number || ''))) return null;
  rec.type = String(rec.type).toUpperCase();
  // the lists the page loops over are arrays even when the file has none
  for (const k of ['actions', 'cosponsors', 'committees', 'sponsors', 'titles', 'summaries', 'textVersions', 'amendments', 'relatedBills', 'laws', 'committeeReports', 'cboCostEstimates', 'notes']) {
    if (rec[k] !== undefined && !Array.isArray(rec[k])) {
      const o = rec[k];
      // an object holding a list plus counters (cosponsors: { count, item[] } in some versions): the list is kept under `list`, the rest beside it
      const listKey = Object.keys(o).find((x) => Array.isArray(o[x]));
      rec[k] = listKey ? o[listKey] : [o];
    }
  }
  if (rec.subjects && rec.subjects.legislativeSubjects) rec.subjects.legislativeSubjects = [].concat(rec.subjects.legislativeSubjects);
  return rec;
}

// the people who hold the seat of a name: "Rep. Smith, Jane [D-TX-3]" the way fullName comes, or built from the parts
export const personName = (p) => (p && (p.fullName || [p.firstName, p.lastName].filter(Boolean).join(' '))) || '';

// ── the row a bill has in the index (/bills): [type, number, title, sponsorName, party, state, policyArea, introduced, latestDate, latestText, status] ─────────────────────────────────
// title: the name a reader knows (the newest short title, else the display title); the SAME choice lib/bill-page-render.js makes for a bill's own page (test/bill-pages.test.mjs holds them equal).
// status: 'law' | 'passed' | 'failed' | 'active'.
const arrOf = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
export function bestTitle(rec) {
  const titles = arrOf(rec.titles);
  const rank = (t) => { const x = String(t.titleType || ''); if (/portions of this bill/i.test(x)) return 0; if (/popular title/i.test(x)) return 6; return /short title/i.test(x) ? (/enacted/i.test(x) ? 5 : /passed senate|engrossed in senate|passed house|engrossed in house/i.test(x) ? 4 : /reported|placed on|from /i.test(x) ? 3 : 2) : 0; };
  const shortT = titles.filter((t) => rank(t) && t.title).sort((a, b) => rank(b) - rank(a))[0];
  const official = (titles.find((t) => /official title/i.test(t.titleType || '') && /as introduced/i.test(t.titleType || '')) || titles.find((t) => /official title/i.test(t.titleType || '')) || {}).title;
  return (shortT && shortT.title) || (titles.find((t) => /display title/i.test(t.titleType || '')) || {}).title || rec.title || official || '';
}
export function statusOfRecord(rec) {
  const la = (rec.latestAction && rec.latestAction.text) || '';
  if (arrOf(rec.laws).length || /became (public|private) law|signed by president/i.test(la)) return 'law';
  if (/passed|agreed to/i.test(la)) return 'passed';
  if (/failed|rejected|tabled/i.test(la)) return 'failed';
  return 'active';
}
export function indexRow(rec) {
  const sp = arrOf(rec.sponsors)[0] || {}, la = rec.latestAction || {};
  const clip = (t) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > 140 ? t.slice(0, 137).replace(/\s+\S*$/, '') + '…' : t; };
  return [String(rec.type).toLowerCase(), Number(rec.number), bestTitle(rec), [sp.firstName, sp.lastName].filter(Boolean).join(' '), sp.party || '', sp.state || '', (rec.policyArea && rec.policyArea.name) || '', rec.introducedDate || '', la.actionDate || '', clip(la.text), statusOfRecord(rec)];
}
