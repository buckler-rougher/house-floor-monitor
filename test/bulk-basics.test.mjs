#!/usr/bin/env node
//
// A bill's card is filled from GovInfo's bulk data when Congress.gov cannot be asked (basicsEnrichment in worker.js): the build (dev/build-pipeline-data.mjs parseBasics) keeps sponsor, cosponsors,
// committees, policy area, text version, the newest CRS summary and the floor and committee actions; the Worker turns that into the same shape the Congress.gov enrichment gives. No network.
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { mock } from 'node:test';
import { parseBasics } from '../dev/build-pipeline-data.mjs';
import { basicsEnrichment } from '../worker.js';
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-20T17:00:00Z') });   // the bills are the 119th Congress's

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

const xml = `<billStatus><bill><number>500</number><updateDate>2026-03-02T10:00:00Z</updateDate><type>HR</type><title>Big Act</title>
<sponsors><item><bioguideId>A000001</bioguideId><fullName>Rep. A</fullName><firstName>Ann</firstName><lastName>Able</lastName><party>R</party><state>TX</state><district>3</district></item></sponsors>
<cosponsors><item><bioguideId>B000002</bioguideId><firstName>Bob</firstName><lastName>Baker</lastName><party>D</party><state>CA</state><district>5</district><sponsorshipDate>2026-01-01</sponsorshipDate></item></cosponsors>
<committees><item><systemCode>hsif00</systemCode><name>Energy and Commerce Committee</name><chamber>House</chamber><type>Standing</type><subcommittees><item><systemCode>hsif14</systemCode><name>Health Subcommittee</name><activities><item><name>Referred to</name><date>2026-01-03</date></item></activities></item></subcommittees><activities><item><name>Referred to</name><date>2026-01-02</date></item></activities></item></committees>
<policyArea><name>Health</name></policyArea><subjects><policyArea><name>Other</name></policyArea></subjects>
<summaries><summary><versionCode>00</versionCode><actionDate>2026-02-01</actionDate><updateDate>2026-02-02T00:00:00Z</updateDate><text><![CDATA[<p><strong>H.R. 500 — Big Act</strong></p><p>This bill does a thing for many people.</p>]]></text></summary></summaries>
<textVersions><item><type>Introduced in House</type><date>2026-01-01T05:00:00Z</date><formats><item><type>Formatted Text</type><url>https://www.congress.gov/119/bills/hr500/BILLS-119hr500ih.htm</url></item></formats></item><item><type>Reported in House</type><date>2026-02-12T05:00:00Z</date><formats><item><type>Formatted Text</type><url>https://www.congress.gov/119/bills/hr500/BILLS-119hr500rh.htm</url></item></formats></item></textVersions>
<latestAction><actionDate>2026-03-02</actionDate><text>Passed/agreed to in House: On passage Passed by the Yeas and Nays: 220 - 205.</text></latestAction>
<actions><item><actionDate>2026-03-02</actionDate><text>Passed/agreed to in House: On passage Passed by the Yeas and Nays: 220 - 205 (Roll no. 9).</text><type>Floor</type><actionCode>8000</actionCode><sourceSystem><code>2</code><name>House floor actions</name></sourceSystem></item><item><actionDate>2026-02-10</actionDate><text>Ordered to be Reported (Amended) by the Yeas and Nays: 30 - 20.</text><type>Committee</type><committees><item><systemCode>hsif00</systemCode></item></committees></item><item><actionDate>2026-01-02</actionDate><text>Referred to the House Committee on Energy and Commerce.</text><type>IntroReferral</type></item></actions></bill></billStatus>`;

await ok('the build keeps the basics a card needs, people as short arrays, and only the floor and committee-report actions', () => {
  const b = parseBasics(xml);
  assert.deepStrictEqual(b.sp, ['A000001', 'Ann', 'Able', 'R', 'TX', '3']);
  assert.strictEqual(b.co.length, 1);
  assert.deepStrictEqual(b.cm, [{ n: 'Energy and Commerce Committee', c: 'House', s: 'hsif00', a: ['Referred to'] }]);
  assert.strictEqual(b.pa, 'Health');
  assert.strictEqual(b.tv.length, 2);
  assert.deepStrictEqual(b.ac.map((a) => a.ty), ['Floor', 'Committee']);
});

// the build writes the chunk files; the Worker reads one from the release
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'basics-')), src = fs.mkdtempSync(path.join(os.tmpdir(), 'basicsrc-'));
fs.writeFileSync(path.join(src, 'BILLSTATUS-119hr500.xml'), xml);
const { execFileSync } = await import('node:child_process');
execFileSync('node', ['dev/build-pipeline-data.mjs', '--congress', '119', '--from-dir', src, '--out', out], { stdio: 'pipe' });
globalThis.fetch = async (u) => {
  const m = String(u).match(/releases\/download\/pipeline-data\/(basics-119-hr-\d+\.json)$/);
  return m && fs.existsSync(path.join(out, m[1])) ? new Response(fs.readFileSync(path.join(out, m[1]), 'utf8'), { status: 200 }) : new Response('', { status: 404 });
};

await ok('the Worker turns a bill\'s basics into the enrichment shape: status from the floor action, the committee report, sponsor, cosponsors, committees, newest text, the summary without its citation', async () => {
  const e = await basicsEnrichment('H.R. 500');
  assert.strictEqual(e.congressStatus.status, 'passed');
  assert.ok(e.congressStatus.committeeReport && /Ordered to be Reported/i.test(e.congressStatus.committeeReport.text || '') || e.congressStatus.committeeReport);
  assert.strictEqual(e.meta.sponsor.lastName, 'Able');
  assert.strictEqual(e.meta.cosponsors[0].party, 'D');
  assert.strictEqual(e.meta.committees[0].name, 'Energy and Commerce Committee');
  assert.strictEqual(e.meta.policyArea, 'Health');
  assert.strictEqual(e.meta.textVersionUrl, 'https://www.congress.gov/119/bills/hr500/BILLS-119hr500rh.pdf', 'the newest version, as Congress.gov gives it (its PDF first)');
  assert.strictEqual(e.summary, 'Big Act This bill does a thing for many people.');
  assert.strictEqual(e.title, 'Big Act');
});

await ok('each committee keeps what it did with the bill, so the committee that reported it can be told from the ones it was only referred to', () => {
  const two = xml.replace('</committees>', '<item><systemCode>hswm00</systemCode><name>Ways and Means Committee</name><chamber>House</chamber><activities><item><name>Reported by</name><date>2026-02-11</date></item></activities></item></committees>');
  assert.deepStrictEqual(parseBasics(two).cm.map((c) => [c.n, c.a]), [['Energy and Commerce Committee', ['Referred to']], ['Ways and Means Committee', ['Reported by']]]);
});

await ok('a bill the bulk data does not have gives nothing, not an error', async () => {
  assert.strictEqual(await basicsEnrichment('H.R. 9999'), null);
});

console.log(`\n${n} passed`);
