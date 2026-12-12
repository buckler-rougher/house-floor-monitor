import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const FD = require('../lib/funding-deadline.js');
const key = process.env.CONGRESS_API_KEY || '';
const get = async (u) => { try { const r = await fetch(u, { headers: { Accept: 'application/json' } }); return { status: r.status, text: await r.text() }; } catch (e) { return { status: 0, text: String(e) }; } };
const live = await get('https://api.evanhollander.org/api/appropriations'); console.log('LIVE status', live.status, live.text.slice(0, 120));
const live2 = await get('https://api.evanhollander.org/'); console.log('LIVE root status', live2.status, live2.text.slice(0, 120));
const tv = JSON.parse((await get(`https://api.congress.gov/v3/bill/119/hr/1520/text?limit=10&api_key=${key}`)).text);
for (const v of tv.textVersions) {
  const f = (v.formats || []).find((x) => /formatted text/i.test(x.type));
  console.log('VERSION', v.type, v.date, f && f.url);
  if (!f) continue;
  const t = await get(f.url);
  const plain = t.text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  console.log(' status', t.status, 'len', plain.length, 'parse', FD.parse(t.text));
  for (const m of plain.matchAll(/March 19, 2027/g)) { console.log('  ...', plain.slice(Math.max(0, m.index - 260), m.index + 60)); break; }
  const at = plain.search(/whichever of the following first occurs/i); if (at >= 0) console.log('  sec106 ->', plain.slice(at - 120, at + 500));
}
