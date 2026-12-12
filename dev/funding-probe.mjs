// One-off probe: what do the live and staging APIs say about funding, and what does Congress.gov say straight from the source?
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const FD = require('../lib/funding-deadline.js');
const key = process.env.CONGRESS_API_KEY || '';
const get = async (u) => { try { const r = await fetch(u, { headers: { Accept: 'application/json' } }); const t = await r.text(); return { status: r.status, text: t }; } catch (e) { return { status: 0, text: String(e) }; } };
for (const [name, base] of [['LIVE', 'https://api.evanhollander.org'], ['STAGING', 'https://api-staging.evanhollander.org']]) {
  let r = await get(`${base}/api/appropriations`); if (r.status !== 200) { await new Promise((x) => setTimeout(x, 5000)); r = await get(`${base}/api/appropriations`); }
  let j = null; try { j = JSON.parse(r.text); } catch {}
  console.log(`== ${name} /api/appropriations status ${r.status}`);
  if (j) console.log(JSON.stringify({ funding: j.funding && { ...j.funding, expires: (j.funding.expires || []).length + ' programs' }, fundingChecked: j.fundingChecked, fundingYear: j.fundingYear, fiscalYear: j.fiscalYear, fundingError: j.discovery?.fundingError, fundingStale: j.discovery?.fundingStale, pendingError: j.discovery?.fundingPendingError }, null, 1));
  else console.log(r.text.slice(0, 300));
}
const laws = [];
for (let o = 0; o < 100; o += 25) { const r = await get(`https://api.congress.gov/v3/law/119?limit=25&offset=${o}&api_key=${key}`); let j = null; try { j = JSON.parse(r.text); } catch { console.log('law page', o, r.status, r.text.slice(0, 200)); break; } laws.push(...(j.bills || [])); if ((j.bills || []).length < 25) break; }
console.log('== newest laws by action date');
console.log(laws.filter((b) => /continuing/i.test(b.title)).map((b) => `${b.type} ${b.number} ${b.latestAction?.actionDate} ${b.laws?.map((l) => l.number)} ${b.title}`).join('\n'));
console.log('pick(2027):', JSON.stringify(FD.pick(laws, 2027) && { n: FD.pick(laws, 2027).number, t: FD.pick(laws, 2027).title }));
const since = '2026-12-05T00:00:00Z';
const rec = await get(`https://api.congress.gov/v3/bill/119?fromDateTime=${since}&sort=updateDate+desc&limit=50&api_key=${key}`);
let rj = null; try { rj = JSON.parse(rec.text); } catch { console.log('recent', rec.status, rec.text.slice(0, 200)); }
const cands = (rj?.bills || []).filter((b) => /continuing/i.test(b.title));
console.log('== recent continuing bills');
console.log(cands.map((b) => `${b.type} ${b.number} | ${b.latestAction?.actionDate} | ${b.latestAction?.text} | ${b.title}`).join('\n'));
console.log('pickPending:', JSON.stringify(FD.pickPending(rj?.bills, 2027, '2026-12-11')));
for (const b of cands.slice(0, 3)) {
  const ac = await get(`https://api.congress.gov/v3/bill/119/${b.type.toLowerCase()}/${b.number}/actions?limit=6&api_key=${key}`); try { console.log('actions:', JSON.parse(ac.text).actions.map((a) => a.actionDate + ' ' + a.text).join(' || ')); } catch { console.log('actions', ac.status); }
  const tv = await get(`https://api.congress.gov/v3/bill/119/${b.type.toLowerCase()}/${b.number}/text?limit=10&api_key=${key}`);
  let tj = null; try { tj = JSON.parse(tv.text); } catch {}
  const vers = (tj?.textVersions || []).map((v) => `${v.type}:${(v.formats || []).map((f) => f.type).join('/')}`);
  console.log(b.type, b.number, 'text versions:', vers.join(' | '));
  const enr = (tj?.textVersions || []).find((v) => /enrolled/i.test(v.type)) || (tj?.textVersions || []).find((v) => /engrossed amendment senate/i.test(v.type)) || (tj?.textVersions || [])[0];
  console.log(' using version', enr?.type, enr?.date);
  const url = ((enr?.formats || []).find((f) => /formatted text/i.test(f.type)) || {}).url;
  if (url) {
    const pkg = (url.match(/(BILLS-[A-Za-z0-9]+)\.htm$/) || [])[1];
    const t = await get(`https://www.govinfo.gov/content/pkg/${pkg}/html/${pkg}.htm`);
    console.log(' govinfo', t.status, 'parse ->', FD.parse(t.text), 'expires ->', JSON.stringify(FD.expires(t.text, FD.parse(t.text) || '')).slice(0, 300));
    const at = t.text.search(/shall be available until whichever/i); console.log(' sec106:', t.text.slice(at, at + 700).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
  }
}
