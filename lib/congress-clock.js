// Which Congress and session it is, by the clock: one place, shared by the Worker, both boards and the dev scripts.
//
// A Congress begins at noon Eastern on 3 January of each odd year (20th Amendment), a Sunday or not. That is 17:00 UTC, as it is always EST on that date. Not midnight, not the local date,
// and not the Clerk's or Congress.gov's files, which are published when they are published (the 119th was still sitting at 3 AM on 03 January 2027). Everything that names a Congress in a
// URL, a cache key or a label asks here. The second session begins at noon on 3 January of the even year.
//
//   CongressClock.congressAt(ms)     the Congress number at that time (ms since the epoch)
//   CongressClock.sessionAt(ms)      1 or 2
//   CongressClock.startMs(n)         when the nth Congress begins, 17:00 UTC on 3 January of its first year
//   CongressClock.startIso(n)        that day, "2027-01-03"
//   CongressClock.ordinal(n)         "120th"
//   CongressClock.now()              { congress, session, ordinal, banner } for this moment ("120th Congress • Session 1")
//   CongressClock.setStarts({120: ms})   when the law (lib/convening-law.js) has appointed a different first moment for a Congress; the Worker finds it and /api/congress-clock serves it
//   CongressClock.nextChangeMs(ms)   the next moment the Congress will change, after ms (a page sets a timer to it)
//   CongressClock.load(url)          fetch the Worker's answer and apply it (returns a promise of the starts applied)
//   CongressClock.watch(url, fn)     load, then call fn(newNumber) at the moment the Congress changes (a page reloads there)

(function (root) {
  'use strict';
  // Congress n => the moment it begins, when a law has moved it from noon Eastern on 3 January (the Twentieth Amendment lets Congress do that, and has: 1995 to 2015 in seven of the ten odd years).
  let starts = {};
  const defaultYear = (n) => 2025 + 2 * (n - 119);
  const defaultMs = (n) => Date.UTC(defaultYear(n), 0, 3, 17);
  const startMs = (n) => (Number.isFinite(starts[n]) ? starts[n] : defaultMs(n));
  const congressAt = (ms) => {
    let y = new Date(ms).getUTCFullYear();
    if (y % 2 === 0) y -= 1;
    let n = 119 + (y - 2025) / 2;
    // the default start of n, or of the Congress either side, may have been moved: settle on the one whose start is at or before ms and whose successor's start is after it
    while (ms < startMs(n)) n -= 1;
    while (ms >= startMs(n + 1)) n += 1;
    return n;
  };
  // the second session begins at noon on 3 January of the even year (the adjournment resolution could move it; that is not read)
  const sessionAt = (ms) => { const n = congressAt(ms); return ms >= Math.max(startMs(n) + 1, Date.UTC(defaultYear(n) + 1, 0, 3, 17)) ? 2 : 1; };
  const startIso = (n) => new Date(startMs(n) - 5 * 3600e3).toISOString().slice(0, 10);   // the day in New York: January is always EST
  const ordinal = (n) => `${n}${[, 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th'}`;
  const now = (ms) => {
    const t = ms == null ? Date.now() : ms, congress = congressAt(t), session = sessionAt(t);
    return { congress, session, ordinal: ordinal(congress), banner: `${ordinal(congress)} Congress • Session ${session}` };
  };
  const setStarts = (map) => {
    starts = {};
    for (const [k, v] of Object.entries(map || {})) {
      const n = Number(k), ms = Number(v);
      // only a start that is plausible is taken: within two weeks either side of the default (a law has moved it by days, never by months)
      if (Number.isInteger(n) && n > 119 && Number.isFinite(ms) && Math.abs(ms - defaultMs(n)) <= 14 * 86400e3) starts[n] = ms;
    }
    return { ...starts };
  };
  // the next moment, after ms, at which the Congress (or the session) changes
  const nextChangeMs = (ms) => {
    const n = congressAt(ms);
    const cands = [startMs(n + 1), Date.UTC(defaultYear(n) + 1, 0, 3, 17)].filter((t) => t > ms);
    return Math.min(...cands);
  };
  const load = (url) => (typeof fetch === 'function'
    ? fetch(url).then((r) => (r.ok ? r.json() : null)).then((j) => setStarts(j && j.starts)).catch(() => ({ ...starts }))
    : Promise.resolve({ ...starts }));
  // For a page: ask the Worker (a law may have moved the day), and when the Congress changes, at the right moment, call onChange(new number). A page reloads there, so every link and label is the new Congress's.
  // The page's own Congress is the one it saw first; the timer is never longer than an hour, so a clock that was wrong (asleep, changed) is corrected within the hour.
  function watch(url, onChange) {
    if (typeof setTimeout !== 'function') return;
    const base = congressAt(Date.now());
    const check = () => { const c = congressAt(Date.now()); if (c !== base) onChange(c); else tick(); };
    const tick = () => setTimeout(() => load(url).then(check), Math.max(1000, Math.min(nextChangeMs(Date.now()) - Date.now() + 1000, 3600e3)));
    load(url).then(check);
  }
  root.CongressClock = { congressAt, sessionAt, startMs, startIso, ordinal, now, setStarts, nextChangeMs, load, watch };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.CongressClock;
})(typeof globalThis !== 'undefined' ? globalThis : this);
