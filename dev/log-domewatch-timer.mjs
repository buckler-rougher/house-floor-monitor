// Records DomeWatch's vote clock as it arrives, one line per change, with the time WE received it.
//
// WHY: the vote card's OPENED time came from `timer.timestamp`, and on 8 December 2026 a live vote showed OPENED 09:50 AM at 6:42 PM.
// DomeWatch keeps no history for a vote that was not archived, so the only way to learn what that timestamp means is to record it
// during a vote and read it afterwards. A line is: our receive time, the event name, the roll call, and the timer object as sent.
//
//   DOMEWATCH_API_KEY=... node dev/log-domewatch-timer.mjs [minutes]     (default 345: a GitHub job may run six hours)
//
// The key is read from the environment and never printed. Output goes to stdout and to domewatch-timer.log.
import { appendFileSync } from 'node:fs';

const key = process.env.DOMEWATCH_API_KEY;
if (!key) { console.error('DOMEWATCH_API_KEY is not set'); process.exit(2); }
const minutes = Number(process.argv[2] || 345);
const deadline = Date.now() + minutes * 60_000;
const URL_ = 'https://data.domewatch.us/v1/stream/votes/current';
const LOG = 'domewatch-timer.log';

const out = (line) => { console.log(line); appendFileSync(LOG, line + '\n'); };
let last = '';

function handle(event, raw) {
  let d; try { d = JSON.parse(raw); } catch { return; }
  const v = d.vote || d;
  const timer = v.timer ?? d.timer ?? null;
  // the tally too (9 December 2026 onward): a vote closed 211-211 on the page and 212-211 in the end, and the only way to learn whether DomeWatch ever showed the 212 (and when, against the clock) is to record it
  const counts = v.counts ?? d.votes?.counts ?? d.counts ?? null;
  const t = counts?.totals;
  const tally = t ? { yea: t.yeas, nay: t.nays, pres: t.present, nv: t.not_voting, D: counts.blue ? [counts.blue.yeas, counts.blue.nays, counts.blue.not_voting] : null, R: counts.red ? [counts.red.yeas, counts.red.nays, counts.red.not_voting] : null } : null;
  if (!timer && !tally) return;
  const rc = v.roll_call || d.roll_call || {};
  const status = d.now?.value ?? v.now?.value ?? null;
  const line = JSON.stringify({ at: new Date().toISOString(), event, roll: rc.number ?? null, question: String(rc.question || '').slice(0, 70), status, tally, timer });
  const body = line.replace(/^\{"at":"[^"]*",/, '');   // drop our own stamp to compare
  if (body === last) return;
  last = body;
  out(line);
}

let backoff = 2000;
while (Date.now() < deadline) {
  try {
    out(JSON.stringify({ at: new Date().toISOString(), connecting: true }));
    const ctl = new AbortController();
    const stop = setTimeout(() => ctl.abort(), Math.max(1000, deadline - Date.now()));
    const res = await fetch(URL_, { headers: { 'X-API-Key': key, Accept: 'text/event-stream', 'Cache-Control': 'no-cache' }, signal: ctl.signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    backoff = 2000;
    const dec = new TextDecoder();
    let buf = '';
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        let event = 'message'; const data = [];
        for (const l of block.split('\n')) {
          if (l.startsWith('event:')) event = l.slice(6).trim();
          else if (l.startsWith('data:')) data.push(l.slice(5).trim());
        }
        if (data.length) handle(event, data.join('\n'));
      }
    }
    clearTimeout(stop);
  } catch (e) {
    if (Date.now() >= deadline) break;
    out(JSON.stringify({ at: new Date().toISOString(), error: String(e.message || e).replace(key, '***') }));
  }
  await new Promise((r) => setTimeout(r, backoff));
  backoff = Math.min(backoff * 2, 60_000);
}
out(JSON.stringify({ at: new Date().toISOString(), done: true }));
