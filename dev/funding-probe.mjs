import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const FD = require('../lib/funding-deadline.js');
const key = process.env.CONGRESS_API_KEY || '';
const get = async (u) => { const r = await fetch(u, { headers: { Accept: 'application/json' } }).catch((e) => ({ status: 0, text: async () => String(e) })); return { status: r.status, text: await r.text() }; };
const laws = [];
for (let o = 0; o < 100; o += 25) { const r = await get(`https://api.congress.gov/v3/law/119?limit=25&offset=${o}&api_key=${key}`); const j = JSON.parse(r.text); laws.push(...(j.bills || [])); if ((j.bills || []).length < 25) break; }
console.log('LAWS', laws.filter((b) => /continuing/i.test(b.title)).map((b) => `${b.type} ${b.number} ${b.latestAction?.actionDate} ${b.laws?.map((l) => l.number)}`).join(' ; '));
const cr = FD.pick(laws, 2027); console.log('PICK', cr && cr.number, cr && cr.type, JSON.stringify(cr && cr.laws));
const b = (await get(`https://api.congress.gov/v3/bill/119/hr/1520?api_key=${key}`)).text; try { console.log('HR1520', JSON.stringify(JSON.parse(b).bill.latestAction), JSON.stringify(JSON.parse(b).bill.laws)); } catch { console.log('HR1520 raw', b.slice(0, 200)); }
const tv = JSON.parse((await get(`https://api.congress.gov/v3/bill/119/hr/1520/text?limit=10&api_key=${key}`)).text);
for (const v of tv.textVersions) console.log('TV', v.type, v.date, (v.formats || []).map((f) => f.url).join(' '));
const enr = tv.textVersions.find((v) => /enrolled/i.test(v.type));
if (enr) { const f = enr.formats.find((x) => /formatted text/i.test(x.type)); const pkg = (f.url.match(/(BILLS-[A-Za-z0-9]+)\.htm$/) || [])[1]; const t = await get(`https://www.govinfo.gov/content/pkg/${pkg}/html/${pkg}.htm`); console.log('ENR govinfo', t.status, 'parse', FD.parse(t.text), t.text.length); const p = t.text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); const i = p.search(/section 106/i); console.log('ENR sec106', i, p.slice(i - 100, i + 260)); }
