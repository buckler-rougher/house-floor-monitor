#!/usr/bin/env node
//
// A bill's own page (/bill/<congress>/<type>/<number>): the bulk file is read whole (dev/billstatus-full.mjs), written into fifty-number gzip chunks (dev/build-pipeline-data.mjs --bills-out), and drawn as HTML
// (lib/bill-page-render.js) by the Pages function (functions/bill/[[path]].js). No network.
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { parseFull, indexRow, bestTitle } from '../dev/billstatus-full.mjs';
const require = createRequire(import.meta.url);
await import('../functions/_board-util-shim.js');
await import('../lib/committees.js');
await import('../lib/congress-bills.js');
const BP = require('../lib/bill-page-render.js');
const BI = require('../lib/bills-index-render.js');
const BT = require('../lib/bill-text-render.js');
let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const xml = fs.readFileSync(new URL('./bill-pages/BILLSTATUS-119hr500.xml', import.meta.url), 'utf8');

await ok('the whole file is kept: lists are arrays, nested lists stay nested, counters and duplicated blocks are dropped, unknown fields survive', () => {
  const r = parseFull(xml);
  assert.strictEqual(r.type, 'HR'); assert.strictEqual(r.number, '500');
  assert.strictEqual(r.cosponsors.length, 2); assert.strictEqual(r.cosponsors[1].sponsorshipWithdrawnDate, '2026-02-01');
  assert.strictEqual(r.committees[0].subcommittees[0].activities[0].name, 'Referred to');
  assert.strictEqual(r.committees[0].activities.length, 2);
  assert.strictEqual(r.actions.length, 3); assert.strictEqual(r.actions[0].recordedVotes[0].rollNumber, '9');
  assert.strictEqual(r.actions[1].calendarNumber[0].number, '12');
  assert.strictEqual(r.laws[0].number, '119-25'); assert.strictEqual(r.amendments.length, 1); assert.strictEqual(r.relatedBills[0].relationshipDetails[0].type, 'Identical bill');
  assert.strictEqual(r.subjects.legislativeSubjects.length, 2); assert.strictEqual(r.summaries.length, 1); assert.strictEqual(r.titles.length, 3); assert.strictEqual(r.textVersions[0].formats.length, 2);
  assert.strictEqual(r.committeeReports[0].citation, 'H. Rept. 119-200'); assert.strictEqual(r.cboCostEstimates[0].description, 'As ordered reported & amended.'); assert.strictEqual(r.notes[0].text, 'Some note here.');
  assert.strictEqual(r.someNewField, 'kept anyway');
  assert.ok(!/actionTypeCounts|dublinCore|updateDateIncludingText/.test(JSON.stringify(r)));
  assert.strictEqual(parseFull('<x/>'), null);
});

await ok('the build writes gzip chunks by fifty numbers, the same bytes on a second run', () => {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-src-')), out = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-out-')), out2 = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-out-')), bills = path.join(out, 'b'), bills2 = path.join(out2, 'b');
  fs.writeFileSync(path.join(src, 'BILLSTATUS-119hr500.xml'), xml);
  execFileSync('node', ['dev/build-pipeline-data.mjs', '--congress', '119', '--from-dir', src, '--out', out, '--bills-out', bills], { stdio: 'pipe' });
  execFileSync('node', ['dev/build-pipeline-data.mjs', '--congress', '119', '--from-dir', src, '--out', out2, '--bills-out', bills2], { stdio: 'pipe' });
  const f = `bill-119-hr-${BP.chunkOf(500)}.json.gz`;
  assert.deepStrictEqual(fs.readdirSync(bills), [f, 'bill-index-119.json.gz']);
  assert.ok(fs.readFileSync(path.join(bills, f)).equals(fs.readFileSync(path.join(bills2, f))));
  assert.strictEqual(JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(bills, f))))['500'].sponsors[0].lastName, 'Able');
  assert.strictEqual(BP.fileName(119, 'hr', 500), f);
});

await ok('the address: type and number are read, junk is not', () => {
  assert.deepStrictEqual(BP.parsePath('/bill/119/hr/500'), { congress: 119, type: 'hr', number: 500 });
  assert.deepStrictEqual(BP.parsePath('/bill/119/SJRES/3/'), { congress: 119, type: 'sjres', number: 3 });
  for (const bad of ['/bill/119/xx/1', '/bill/119/hr/', '/bill/119/hr/1/2', '/bill/x/hr/1', '/bill']) assert.strictEqual(BP.parsePath(bad), null, bad);
});

await ok('no asset in the bill pages\' template is a relative path (they are served from deep addresses like /bill/119/hr/1/text)', () => {
  const t = fs.readFileSync(new URL('../bill-template.html', import.meta.url), 'utf8');
  const bad = [...t.matchAll(/\b(?:src|href)="([^"]*)"/g)].map((m) => m[1]).filter((u) => u && !/^(\/|https?:|#|\{\{|mailto:|data:)/.test(u));
  assert.deepStrictEqual(bad, []);
  const r = BP.render(parseFull(xml), { congress: 119, type: 'hr', number: 500 }).html;
  assert.deepStrictEqual([...r.matchAll(/\b(?:src|href)="(?!\/|https?:|#|mailto:|data:)([^"]*)"/g)].map((m) => m[1]), []);
  assert.ok(!/src\s*=\s*'(?!\/)[a-z-]+\.svg'/.test(fs.readFileSync(new URL('../lib/site-footer.js', import.meta.url), 'utf8')), 'the footer script swaps in a root-relative logo');
});

await ok('the page carries every section, in the site\'s style of writing, and nothing from the file can run', () => {
  const r = BP.render(parseFull(xml), { congress: 119, type: 'hr', number: 500 });
  const h = r.html;
  assert.ok(h.includes('>HR 500</span>') && h.includes('<h1 class="bill-modal-title">Big Act') && r.title.startsWith('HR 500—Big Act'), 'the modal\'s header; HR 500—Title with no spaces around the dash in the page title');
  assert.ok(h.includes('PL 119–25'), 'public law with an en dash');
  assert.ok(h.includes('02 January 2026') && h.includes('3:30 PM'), 'dd MMMM yyyy with a leading zero; 12-hour times');
  for (const id of ['summary', 'actions', 'votes', 'cosponsors', 'committees', 'amendments', 'related', 'subjects', 'titles', 'text', 'reports', 'cbo', 'notes', 'authority', 'other']) assert.ok(h.includes(`id="${id}"`), id);
  assert.ok(h.includes('withdrew 01 February 2026') && h.includes('Original'), 'cosponsor dates and withdrawals');
  assert.ok(h.includes('href="/bill/119/s/77"'), 'a related bill is a link to its own page');
  assert.ok(h.includes('roll call 9') && h.includes('calendar H00 no. 12') && !h.includes('code 8000'), 'action codes are not shown');
  assert.ok(h.includes('someNewField'), 'a field nothing reads is still listed');
  assert.ok(!/<script|onclick|alert\(1\)/i.test(h), 'no markup from the file runs');
  assert.ok(h.includes('<em>thing</em>'), 'the summary keeps its emphasis');
  assert.ok(h.includes('119th-congress/house-bill/500'));
  const rows = (h.match(/<li class="bp-action"[^>]*>/g) || []).filter((x) => /data-kinds/.test(x));
  assert.ok(rows.length > 0 && rows.every((x) => /data-key=/.test(x)), 'every action row has a data-key (lib/clamp-list.js counts only rows that have one: without it nothing is clamped)');
  assert.strictEqual(r.canonical, 'https://house-floor.evanhollander.org/bill/119/hr/500');
  assert.ok(r.description.length <= 280 && /Sponsor: Rep\. Able/.test(r.description));
  // the first and the last action are in the right order (newest first)
  assert.ok(h.indexOf('Passed/agreed to in House: On passage Passed by the Yeas and Nays: 220 - 205 (Roll') < h.indexOf('Referred to the House Committee'));
});

await ok('a live bill: the bill window\'s Congress.gov answer is laid over the bulk record (and changes nothing when there is none)', () => {
  const rec = parseFull(xml);
  assert.strictEqual(BP.applyLive(rec, null).used, false);
  assert.strictEqual(BP.applyLive(rec, { source: 'bulk', latestAction: 'x', latestActionDate: '2030-01-01' }).used, false, 'a bulk-only answer is the same data');
  assert.strictEqual(BP.applyLive(rec, { source: 'bulk+congress.gov', partial: true, latestAction: 'x', latestActionDate: '2030-01-01' }).used, false, 'a partial answer is not laid over');
  const o = BP.applyLive(rec, { source: 'bulk+congress.gov', latestAction: 'Became Public Law No: 1.', latestActionDate: '2030-01-01', summary: 'A wholly new summary of the bill text.', builtAt: Date.parse('2030-01-02') });
  assert.ok(o.used && o.rec.latestAction.text === 'Became Public Law No: 1.' && o.rec.summaries.length === rec.summaries.length + 1);
  const h = BP.render(o.rec, { congress: 119, type: 'hr', number: 500 }, { live: true }).html;
  assert.ok(h.includes('Became Public Law No: 1.') && h.includes('>Congress.gov</a>'), 'the page says so');
  assert.ok(rec.latestAction.text !== 'Became Public Law No: 1.', 'the record itself is not changed');
});

await ok('the big steps across the top of Actions come from the actions: done, next, ahead; a simple resolution has no second chamber or President', () => {
  const steps = (r, type) => [...BP.render(r, { congress: 119, type, number: 5 }).html.matchAll(/bp-step (done|current|todo)"><span[^>]*><\/span><span class="bp-step-label">([^<]*)/g)].map((m) => `${m[2]}:${m[1]}`).join(' ');
  const a = (d, text, type) => ({ actionDate: d, text, type });
  assert.strictEqual(steps({ type: 'HRES', number: '5', originChamber: 'House', actions: [a('2025-01-02', 'Introduced in House', 'IntroReferral'), a('2025-01-03', 'Agreed to in House: On agreeing to the resolution Agreed to by the Yeas and Nays: 220 - 205', 'Floor')] }, 'hres'), 'Introduced:done Committee:done Agreed to:done');
  assert.strictEqual(steps({ type: 'HR', number: '5', originChamber: 'House', actions: [a('2025-01-02', 'Introduced in House', 'IntroReferral'), a('2025-01-03', 'Reported by the Committee on Rules', 'Committee'), a('2025-01-04', 'Passed/agreed to in House: On passage Passed by the Yeas and Nays: 220 - 205', 'Floor')] }, 'hr'), 'Introduced:done Committee:done Passed House:done Passed Senate:current President:todo Law:todo');
  assert.strictEqual(steps({ type: 'HCONRES', number: '5', originChamber: 'House', actions: [a('2025-01-02', 'Introduced in House', 'IntroReferral')] }, 'hconres'), 'Introduced:done Committee:current Passed House:todo Passed Senate:todo');
});

await ok('one step recorded under several action codes is one row, with its types joined and no codes or source labels', () => {
  const dup = (type, code) => ({ actionDate: '2025-07-04', text: 'Became Public Law No: 119-21.', type, actionCode: code, sourceSystem: { name: 'Library of Congress' } });
  const r = BP.render({ type: 'HR', number: '1', originChamber: 'House', laws: [{ type: 'Public Law', number: '119-21' }], actions: [dup('President', 'E40000'), dup('BecameLaw', '36000'), { actionDate: '2025-07-04', text: 'Signed by President.', type: 'President', actionCode: 'E30000' }, { actionDate: '2025-07-04', text: 'Signed by President.', type: 'BecameLaw', actionCode: '36000' }] }, { congress: 119, type: 'hr', number: 1 }).html;
  assert.strictEqual((r.match(/<li class="bp-action"/g) || []).length, 2, 'four records, two steps');
  assert.ok(!/E40000|36000|Library of Congress/.test(r.slice(r.indexOf('id="actions"'))), 'no codes or source labels');
  assert.ok(r.includes('data-kinds="law"'));
});

await ok('a bill with almost nothing in it still draws, and an unknown bill gets a plain not-found page', () => {
  const r = BP.render({ type: 'S', number: '9', congress: '119', title: 'Tiny Act' }, { congress: 119, type: 's', number: 9 });
  assert.ok(r.html.includes('>S 9</span>') && r.html.includes('bill-modal-title">Tiny Act') && r.html.includes('not written a summary'));
  for (const id of ['actions', 'votes', 'cosponsors', 'amendments', 'related', 'subjects', 'titles', 'text', 'reports', 'cbo', 'notes', 'authority']) assert.ok(r.html.includes(`id="${id}"`), `${id} is shown even when empty`);
  assert.ok(r.html.includes('bp-empty">None'), 'an empty section says None');
  assert.ok(r.html.includes('id="bill-copy-link"') && r.html.includes('View from GPO'), 'the modal\'s Copy link button and the GPO button');
  assert.ok(!/congress\.gov\/member/.test(r.html), 'members open the Members window, not Congress.gov');
  const nf = BP.notFound({ congress: 119, type: 'hr', number: 99999 });
  assert.ok(nf.html.includes('HR 99999 is not in the data'));
});

await ok('the bill text is drawn from GovInfo\'s XML: enum and header lead the first words, nesting kept, quoted amendments as quotes, cross-references as words, escaped', () => {
  const t = BT.render(fs.readFileSync(new URL('./bill-pages/BILLS-119hr500ih.xml', import.meta.url), 'utf8'));
  assert.strictEqual(t.head.legisNum, 'H. R. 500'); assert.strictEqual(t.head.officialTitle, 'To do a thing for many people.'); assert.strictEqual(t.sections, 2, 'a section inside a quoted amendment is not this bill\'s');
  assert.deepStrictEqual(t.toc.map((x) => x.label), ['Sec. 1. Short title', 'Sec. 2. Thing'], 'the contents list the bill\'s own sections, not the quoted ones');
  assert.strictEqual(t.side, 2); assert.ok(/id="[^"]+" data-toc="Sec\. 2\. Thing"/.test(t.html), 'the side list\'s entries are marked where they stand');
  assert.strictEqual(BT.sideToc([{ depth: 0, label: 'A', id: 'a' }, { depth: 1, label: 'T1', id: 't1' }, { depth: 1, label: 'T2', id: 't2' }]).length, 3);
  assert.strictEqual(BT.sideToc(Array.from({ length: 80 }, (_, i) => ({ depth: 4, label: 's' + i, id: 's' + i }))).length, 80, 'eighty sections and nothing above them: the sections are the list');
  assert.strictEqual(BT.sideToc([{ depth: 4, label: 'only', id: 'o' }]).length, 1, 'one section is still listed');
  assert.strictEqual(BT.sideToc([]).length, 0);
  assert.ok(BP.renderText({}, { congress: 119, type: 'hr', number: 5 }, { html: '<p>Resolved.</p>', toc: [], side: 0 }, [], 'ih').html.includes('id="bt-text" data-toc="The text"'), 'a text with no sections at all still has its list');
  assert.ok(t.html.includes('<p class="bt-p bt-heading"><span class="bt-enum">1.</span> <span class="bt-header">Short title</span></p><p class="bt-p">This Act may be cited as the'));
  assert.ok(t.html.includes('<span class="bt-short">Big Act</span>'));
  assert.ok(/<div class="bt-subsection"[^>]*><p class="bt-p"><span class="bt-enum">\(a\)<\/span> <span class="bt-header">In general<\/span> The Secretary/.test(t.html));
  assert.ok(t.html.includes('section 1395 of title 42, United States Code') && t.html.includes('the thing</span> &amp; <em>more</em>:'));
  assert.ok(t.html.includes('<blockquote class="bt-quoted">') && t.html.includes('New words.'));
  assert.ok(!/dc:title|119 HR 500 IH/.test(t.html), 'the metadata block is not text');
  assert.strictEqual(BT.render('<html></html>'), null);
});

await ok('versions come from the text versions\' package names, newest first', () => {
  const v = BT.versionsOf({ textVersions: [{ type: 'Introduced in House', date: '2026-01-02T05:00:00Z', formats: [{ type: 'PDF', url: 'https://www.congress.gov/119/bills/hr500/BILLS-119hr500ih.pdf' }] }, { type: 'Reported in House', date: '2026-02-12T05:00:00Z', formats: [{ url: 'https://www.congress.gov/119/bills/hr500/BILLS-119hr500rh.htm' }] }] });
  assert.deepStrictEqual(v.map((x) => x.code), ['rh', 'ih']);
  assert.strictEqual(BT.xmlUrl(BT.packageName(119, 'hr', 500, 'ih')), 'https://www.govinfo.gov/content/pkg/BILLS-119hr500ih/xml/BILLS-119hr500ih.xml');
});

await ok('the index: one row per bill, found by number, words, sponsor and subject, filtered, sorted, paged, and drawn', () => {
  const rec = parseFull(xml);
  const row = indexRow(rec);
  assert.deepStrictEqual(row.slice(0, 8), ['hr', 500, 'Big Act', 'Ann Able', 'R', 'TX', 'Health', '2026-01-02']);
  assert.strictEqual(row[10], 'law');
  assert.strictEqual(bestTitle(rec), 'Big Act');
  const rows = [row, ['s', 9, 'Tiny Act', 'Sam Small', 'D', 'NY', 'Taxation', '2026-02-01', '2026-02-03', 'Read twice.', 'active'], ['hr', 7, 'Other Act', '', '', '', '', '2025-02-01', '2026-03-03', 'Referred.', 'active']];
  const P = (o) => BI.paramsOf(new URLSearchParams(o));
  assert.strictEqual(BI.run(rows, P({ q: 'hr500' })).total, 1);
  assert.strictEqual(BI.run(rows, P({ q: 'small' })).items[0][1], 9);
  assert.strictEqual(BI.run(rows, P({ q: 'taxation' })).total, 1);
  assert.strictEqual(BI.run(rows, P({ type: 'hr' })).total, 2);
  assert.strictEqual(BI.run(rows, P({ status: 'law' })).items[0][1], 500);
  assert.strictEqual(BI.run(rows, P({})).items[0][1], 7, 'newest action first');
  assert.deepStrictEqual(BI.exactBill('H.R. 1234'), { type: 'hr', number: 1234 }); assert.deepStrictEqual(BI.exactBill('sjres 5'), { type: 'sjres', number: 5 }); assert.strictEqual(BI.exactBill('health care'), null);
  const many = Array.from({ length: 95 }, (_, i) => ['hr', i + 1, `Act ${i + 1}`, '', '', '', '', '', '', '', 'active']);
  const r2 = BI.run(many, P({ sort: 'number', page: '3' }));
  assert.strictEqual(r2.pages, 3); assert.strictEqual(r2.items.length, 15); assert.strictEqual(r2.items[0][1], 81);
  const h = BI.render(r2, P({ sort: 'number', page: '3' }), { congress: 119 }).html;
  assert.ok(h.includes('href="/bill/119/hr/81"') && h.includes('Page 3 of 3') && h.includes('rel="prev"') && !h.includes('rel="next"'));
  assert.ok(h.includes('HR 81</span>—Act 81') && h.includes('95 measures'));
  assert.ok(BI.render(BI.run(rows, P({ q: '<script>' })), P({ q: '<script>' }), { congress: 119 }).html.includes('No bill matches') && !BI.render(BI.run(rows, P({ q: '<script>' })), P({ q: '<script>' }), { congress: 119 }).html.includes('<script>'));
});

await ok('the search reads plain English: Congress, kind, status, sponsor, party, and subject', () => {
  const Q = (q) => BI.parseQuery(q, 120);
  assert.deepStrictEqual([Q('bills from 119 about health').congress, Q('bills from 119 about health').types, Q('bills from 119 about health').topic], [119, ['hr', 's'], 'health']);
  assert.deepStrictEqual([Q('resolutions from john smith').sponsor, Q('resolutions from john smith').types.length], ['john smith', 4]);
  assert.strictEqual(Q('laws about taxes').status, 'law');
  assert.deepStrictEqual([Q('Senate bills by Republicans').types, Q('Senate bills by Republicans').party], [['s'], 'R']);
  assert.strictEqual(Q('House resolutions sponsored by Rep. Pingree').sponsor, 'pingree');
  assert.deepStrictEqual([Q('republican health bills that passed').party, Q('republican health bills that passed').free, Q('republican health bills that passed').status], ['R', 'health', 'passed']);
  assert.strictEqual(Q('democratic resolutions').party, 'D'); assert.strictEqual(Q('dem health bills').party, 'D'); assert.strictEqual(Q('bills from dems').party, 'D'); assert.strictEqual(Q('repub energy bills').party, 'R');
  assert.deepStrictEqual([Q('senate republican').types.join(), Q('senate republican').party, Q('senate republican').free], ['s,sres,sjres,sconres', 'R', '']);
  assert.deepStrictEqual([Q('house').types.length, Q('senate bill').types], [4, ['s']]);
  assert.strictEqual(Q('veterans').free, 'veterans');
  assert.strictEqual(Q('hr 5 from 15').congress, 0, 'a number that is not a Congress is left alone');
  assert.deepStrictEqual([Q('war powers passed 119').congress, Q('war powers passed 119').free, Q('war powers passed 119').status], [119, 'war powers', 'passed']);
  assert.strictEqual(Q('hr 119').congress, 0); assert.strictEqual(Q('section 108 war powers').congress, 0); assert.strictEqual(Q('119 veterans').congress, 119);
  const rows = [['hr', 1, 'Health Act', 'John Smith', 'D', 'NY', 'Health', '2025-01-01', '2025-02-01', 'x', 'active'], ['hres', 2, 'Honoring veterans', 'John Smith', 'D', 'NY', 'Armed Forces', '2025-01-01', '2025-02-02', 'x', 'passed'], ['s', 3, 'Health care costs', 'Jane Doe', 'R', 'TX', 'Health', '2025-01-01', '2025-02-03', 'x', 'law']];
  const R = (q) => BI.run(rows, BI.paramsOf(new URLSearchParams({ q })), 120).items.map((r) => r[1]).sort();
  assert.deepStrictEqual(R('resolutions from john smith'), [2]);
  assert.deepStrictEqual(R('bills about health'), [1, 3]);
  assert.deepStrictEqual(R('laws about health'), [3]);
  assert.deepStrictEqual(R('bills from republicans'), [3]);
  assert.deepStrictEqual(R('from Smith'), [1, 2]);
  assert.deepStrictEqual(R('health zebra'), [1, 3], 'no measure has both words: the closest, not an empty page');
  assert.deepStrictEqual(R('laws about honoring veterans'), [2], 'no law fits, so the status is left out rather than an empty page');
  const z = BI.run(rows, BI.paramsOf(new URLSearchParams({ q: 'health zebra' })), 120); assert.strictEqual(z.showing, 'health');
  const zh = BI.render(z, BI.paramsOf(new URLSearchParams({ q: 'health zebra' })), { congress: 119 }).html; assert.ok(zh.includes('Showing results for “<b>health</b>”') && zh.includes('Search instead for “<a class="bx-strict" href="/bills?q=health%20zebra&amp;strict=1">health zebra</a>”'), zh.match(/bx-showing[^<]*<b>[^]*?<\/p>/));
  assert.strictEqual(BI.run(rows, BI.paramsOf(new URLSearchParams({ q: 'health zebra', strict: '1' })), 120).total, 0, 'searching instead means exactly what was typed');
  assert.deepStrictEqual(R('zebra'), [], 'one word that matches nothing is still nothing');
});

await ok('the build writes the index beside the chunks, in number order', () => {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'bx-src-')), out = fs.mkdtempSync(path.join(os.tmpdir(), 'bx-out-')), bills = path.join(out, 'b');
  fs.writeFileSync(path.join(src, 'BILLSTATUS-119hr500.xml'), xml);
  execFileSync('node', ['dev/build-pipeline-data.mjs', '--congress', '119', '--from-dir', src, '--out', out, '--bills-out', bills], { stdio: 'pipe' });
  const rows = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(bills, 'bill-index-119.json.gz'))));
  assert.strictEqual(rows.length, 1); assert.strictEqual(rows[0][2], 'Big Act');
});

await ok('the name a reader knows: the popular title first, a portion\'s short title never', () => {
  const rec = { type: 'HR', number: '1', titles: [{ titleType: 'Display Title', title: 'An act to provide' }, { titleType: 'Short Titles as Enacted for portions of this bill', title: 'FEHB Protection Act' }, { titleType: 'Popular Titles', title: 'One Big Beautiful Bill Act' }, { titleType: 'Short Title(s) as Passed House', title: 'Passed House Name' }] };
  assert.strictEqual(bestTitle(rec), 'One Big Beautiful Bill Act');
  assert.ok(BP.render(rec, { congress: 119, type: 'hr', number: 1 }).html.includes('bill-modal-title">One Big Beautiful Bill Act'));
  rec.titles.splice(2, 1);
  assert.strictEqual(bestTitle(rec), 'Passed House Name');
  assert.ok(BP.render(rec, { congress: 119, type: 'hr', number: 1 }).html.includes('bill-modal-title">Passed House Name'));
});

console.log(`${n} bill page checks passed`);
