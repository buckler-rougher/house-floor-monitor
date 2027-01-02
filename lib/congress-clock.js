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

(function (root) {
  'use strict';
  const startYear = (n) => 2025 + 2 * (n - 119);
  const startMs = (n) => Date.UTC(startYear(n), 0, 3, 17);
  const congressAt = (ms) => {
    let y = new Date(ms).getUTCFullYear();
    if (y % 2 === 0) y -= 1;
    if (ms < Date.UTC(y, 0, 3, 17)) y -= 2;
    return 119 + (y - 2025) / 2;
  };
  const sessionAt = (ms) => (ms >= Date.UTC(startYear(congressAt(ms)) + 1, 0, 3, 17) ? 2 : 1);
  const startIso = (n) => `${startYear(n)}-01-03`;
  const ordinal = (n) => `${n}${[, 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th'}`;
  const now = (ms) => {
    const t = ms == null ? Date.now() : ms, congress = congressAt(t), session = sessionAt(t);
    return { congress, session, ordinal: ordinal(congress), banner: `${ordinal(congress)} Congress • Session ${session}` };
  };
  root.CongressClock = { congressAt, sessionAt, startMs, startIso, ordinal, now };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.CongressClock;
})(typeof globalThis !== 'undefined' ? globalThis : this);
