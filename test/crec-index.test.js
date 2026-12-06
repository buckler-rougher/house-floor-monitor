#!/usr/bin/env node
//
// lib/crec-index.js: what the page shows from the Congressional Record. A day's MODS file becomes each Member's remarks, each bill's debate and its printed statements, and the Daily Digest.
// Floor (pagePrefix H) is told from Extensions of Remarks (E) and the Digest (D); a bill is the SUBJECT of a granule only if its headline, title, or first paragraph names it.

const assert = require('assert');
const CI = require('../lib/crec-index.js');

const granule = (id, prefix, title, members, bills, opts = {}) => `<relatedItem type="constituent" ID="id-${id}">
 <titleInfo><title>${title}</title></titleInfo>
 <identifier type="preferred citation">172 Cong. Rec. ${opts.cite || 'H1'}</identifier>
 ${members.map((m) => `<congMember bioGuideId="${m}" chamber="H" role="SPEAKING" state="MO"><name type="parsed">Mr. X</name></congMember>`).join('')}
 ${bills.map(([n, ctx]) => `<bill congress="119" context="${ctx}" number="${n}" type="HR"></bill>`).join('')}
 <extension><pagePrefix>${prefix}</pagePrefix><granuleDate>${opts.date || '2026-12-02'}</granuleDate><time from="${opts.at || '14:05:00'}" to="14:05:00"></time><searchTitle>X; Congressional Record Vol. 172, No. 182</searchTitle></extension>
</relatedItem>`;
const xml = (...g) => `<mods>${g.join('\n')}</mods>`;

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

const DAY = xml(
  granule('CREC-2026-12-02-pt1-PgH6480', 'H', 'RECOGNIZING DOBBIN HOUSE', ['J000302'], [['3514', 'OTHER']], { cite: 'H6480' }),
  granule('CREC-2026-12-02-pt1-PgH6489-2', 'H', 'IMPROVING SENIORS&apos; TIMELY ACCESS', ['S001195', 'D000617'], [['3514', 'HEADERLINE']], { cite: 'H6489' }),
  granule('CREC-2026-12-02-pt1-PgE1298', 'E', 'COST ESTIMATE OF H.R. 6502', ['W000798'], [['6502', 'TITLE'], ['6502', 'OTHER']], { cite: 'E1298' }),
  granule('CREC-2026-12-02-pt1-PgD1086', 'D', 'Daily Digest/House of Representatives', [], [], { cite: 'D1086' }),
  granule('CREC-2026-12-02-pt1-PgH6477-3', 'H', 'MORNING-HOUR DEBATE', [], [], { cite: 'H6477' }),
);

ok('the day is read: its number, the Digest, and the floor', () => {
  const d = CI.parseDay(DAY);
  assert.strictEqual(d.date, '2026-12-02');
  assert.deepStrictEqual([d.volume, d.issue], ['172', '182']);
  assert.deepStrictEqual(d.digest, [['Daily Digest/House of Representatives', 'CREC-2026-12-02-pt1-PgD1086']]);
  assert.strictEqual(d.floor.length, 3);
  assert.strictEqual(d.ext.length, 1);
  assert.strictEqual(d.floor[1].title, "IMPROVING SENIORS' TIMELY ACCESS", 'entities are undone');
  assert.strictEqual(d.floor[1].cite, 'H6489');
  assert.strictEqual(d.floor[1].at, '14:05');
});
ok('a bill named in passing is not the subject of the granule; one in its headline or title is', () => {
  const d = CI.parseDay(DAY);
  assert.deepStrictEqual(d.floor[0].subject, []);
  assert.deepStrictEqual(d.floor[0].bills, ['HR3514']);
  assert.deepStrictEqual(d.floor[1].subject, ['HR3514']);
  assert.deepStrictEqual(d.ext[0].subject, ['HR6502']);
});
ok('each Member gets their floor remarks, newest first; Extensions of Remarks are not "spoke on the floor"', () => {
  const idx = CI.addDay({}, CI.parseDay(DAY));
  assert.deepStrictEqual(idx.members.S001195, [['2026-12-02', 'CREC-2026-12-02-pt1-PgH6489-2', "IMPROVING SENIORS' TIMELY ACCESS", 'H6489']]);
  assert.ok(idx.members.J000302);
  assert.ok(!idx.members.W000798, 'a Member who only had remarks printed did not speak');
});
ok('each bill gets its debate (with who spoke) and its printed statements', () => {
  const idx = CI.addDay({}, CI.parseDay(DAY));
  assert.deepStrictEqual(idx.bills.HR3514.d[0].slice(1, 4), ['CREC-2026-12-02-pt1-PgH6489-2', "IMPROVING SENIORS' TIMELY ACCESS", 'H6489']);
  assert.deepStrictEqual(idx.bills.HR3514.d[0][4], ['S001195', 'D000617']);
  assert.strictEqual(idx.bills.HR6502.s[0][1], 'CREC-2026-12-02-pt1-PgE1298');
  assert.deepStrictEqual(idx.bills.HR6502.d, []);
});
ok('adding a day again replaces it, and the Member list is capped, newest first', () => {
  let idx = CI.addDay({}, CI.parseDay(DAY));
  idx = CI.addDay(idx, CI.parseDay(DAY));
  assert.strictEqual(idx.members.S001195.length, 1);
  assert.strictEqual(idx.bills.HR3514.d.length, 1);
  for (let i = 1; i <= 30; i++) {
    const date = `2026-11-${String(i).padStart(2, '0')}`;
    idx = CI.addDay(idx, CI.parseDay(xml(granule(`CREC-${date}-pt1-PgH${6000 + i}`, 'H', 'T' + i, ['S001195'], [], { date, cite: 'H' + (6000 + i) }))), { keep: 25 });
  }
  assert.strictEqual(idx.members.S001195.length, 25);
  assert.strictEqual(idx.members.S001195[0][0], '2026-12-02', 'newest first');
});
ok('the granule url is the Record\'s own HTML', () => {
  assert.strictEqual(CI.granuleUrl('2026-12-02', 'CREC-2026-12-02-pt1-PgH6489-2'), 'https://www.govinfo.gov/content/pkg/CREC-2026-12-02/html/CREC-2026-12-02-pt1-PgH6489-2.htm');
});
console.log(`\n${n} passed`);

// granuleText: the <pre> of GPO's page, cleaned; null when it is not the Record's page
{
  const CI2 = require('../lib/crec-index.js');
  const page = '<html><body><pre>[Congressional Record Volume 172, Number 1]\n[House]\n[Page H6484]\nFrom the Congressional Record Online\n  Mr. SMITH. A &amp; B &lt;ok&gt;.</pre></body></html>';
  const t = CI2.granuleText(page);
  console.log(t === 'Mr. SMITH. A & B <ok>.' ? 'ok  granuleText strips the header lines and markup' : 'FAIL granuleText: ' + JSON.stringify(t));
  if (t !== 'Mr. SMITH. A & B <ok>.') process.exitCode = 1;
  if (CI2.granuleText('<html><pre>nothing</pre></html>') !== null || CI2.granuleText('<html>no pre</html>') !== null) { console.log('FAIL granuleText accepted a page that is not the Record'); process.exitCode = 1; } else console.log('ok  granuleText refuses pages that are not the Record');
}
