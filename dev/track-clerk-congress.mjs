// Records when the Clerk, the Senate and Congress.gov start calling it the 120th Congress, one line per change, with the time WE saw it.
//
// WHY: the boards follow the clock (lib/congress-clock.js), not these files, because nobody knew when the files change. On 03 January 2025 the Clerk's "House at a Glance" page still said 118th
// Congress more than six and a half hours after noon. This runs through 03 to 05 January 2027 so the lag is known next time.
//
//   node dev/track-clerk-congress.mjs [minutes] [seconds between looks]      (default 340 minutes, 20 seconds)
//
// Sources: the Clerk's member file (congress-num, congress-text, session, publish-date, and the HTTP Last-Modified, ETag and size), the Senate's senators file and floor schedule (the
// Congress named in them), and Congress.gov's current Congress when CONGRESS_API_KEY is set. Output goes to stdout and clerk-congress.log. A line is written when something about a source changes
// (and at the start), so a quiet file writes almost nothing. The key is never printed.
import { appendFileSync } from 'node:fs';

const minutes = Number(process.argv[2] || 340), every = Number(process.argv[3] || 20) * 1000;
const deadline = Date.now() + minutes * 60_000;
const LOG = 'clerk-congress.log';
const UA = 'Mozilla/5.0 (compatible; HouseMonitor/1.0; +https://house-floor.evanhollander.org)';
const KEY = process.env.CONGRESS_API_KEY || '';
const out = (o) => { const line = JSON.stringify({ at: new Date().toISOString(), ...o }); console.log(line); appendFileSync(LOG, line + '\n'); };
const tag = (x, name) => ((x.match(new RegExp(`<${name}[^>]*>([^<]*)</${name}>`)) || [])[1] || '').trim();

async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: AbortSignal.timeout(20_000), redirect: 'follow' });
  return { status: r.status, text: await r.text(), lm: r.headers.get('last-modified'), etag: r.headers.get('etag') };
}
const SOURCES = {
  'clerk-member-file': async () => {
    const r = await get('https://clerk.house.gov/xml/lists/MemberData.xml');
    const head = r.text;   // the title-info block may come before or after the member list
    return { status: r.status, congress: tag(head, 'congress-num'), text: tag(head, 'congress-text'), session: tag(head, 'session'), published: (head.match(/publish-date="([^"]*)"/) || [])[1] || tag(head, 'publish-date'), lastModified: r.lm, etag: r.etag, bytes: r.text.length };
  },
  'senate-senators-file': async () => {
    const r = await get('https://www.senate.gov/general/contact_information/senators_cfm.xml');
    return { status: r.status, congress: tag(r.text, 'congress'), updated: tag(r.text, 'last_updated'), lastModified: r.lm, etag: r.etag, bytes: r.text.length };
  },
  'senate-floor-schedule': async () => {
    const r = await get('https://www.senate.gov/legislative/schedule/floor_schedule.xml');
    const root = (r.text.match(/<CongressSessionDayConvenings[^>]*>/) || [''])[0];
    return { status: r.status, root, lastModified: r.lm, etag: r.etag };
  },
};
if (KEY) SOURCES['congress-gov-current'] = async () => {
  const r = await get(`https://api.congress.gov/v3/congress/current?format=json&api_key=${KEY}`);
  let c = null; try { c = JSON.parse(r.text).congress; } catch { /* not JSON */ }
  return { status: r.status, name: c && c.name, start: c && c.startYear, end: c && c.endYear, sessions: c && (c.sessions || []).map((s) => `${s.number}:${s.startDate || ''}-${s.endDate || ''}`) };
};

const last = {};
out({ event: 'start', sources: Object.keys(SOURCES), minutes, everySeconds: every / 1000 });
while (Date.now() < deadline) {
  await Promise.all(Object.entries(SOURCES).map(async ([name, f]) => {
    let v; try { v = await f(); } catch (e) { v = { error: String(e.message || e).slice(0, 80) }; }
    const sig = JSON.stringify(v);
    if (sig !== last[name]) { last[name] = sig; out({ event: 'change', source: name, ...v }); }
  }));
  await new Promise((r) => setTimeout(r, every));
}
out({ event: 'end' });
