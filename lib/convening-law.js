// When a new Congress convenes, read off the law that says so, not assumed.
//
// The Twentieth Amendment has a Congress begin at noon on 3 January "unless they shall by law appoint a different day". They have, for seven of the ten odd years from 1995 to 2015, each by a joint
// resolution enacted in the fall before, titled "Appointing the day for the convening of the first session of the One Hundred Fourteenth Congress" (H.J.Res. 129, PL 113–201) and reading
// "the first regular session of the One Hundred Fourteenth Congress shall begin at noon on Tuesday, January 6, 2015." The same form was read in PL 104–296 (7 January 1997), PL 110–430 (6 January 2009)
// and PL 111–289 (5 January 2011). Recent Congresses have kept 3 January, so no such law is expected; if one is enacted, this finds it.
//
//   ConveningLaw.isTitle(title)        is this the title of such a resolution
//   ConveningLaw.congressOf(title)     which Congress it convenes (120 from "One Hundred Twentieth"), or null
//   ConveningLaw.parse(text)           { congress, ms, iso } from the law's text, or null. The time is Eastern and January is EST; "noon", "12 noon", "12 o'clock meridian", "11:30 a.m." and "1:00 p.m." are read.

(function (root) {
  'use strict';
  const ONES = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19 };
  const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50 };
  const TENTHS = { twentieth: 20, thirtieth: 30, fortieth: 40, fiftieth: 50 };
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const TITLE = /appointing the day for the convening of the first session of the one hundred\s+(?:and\s+)?([a-z-]+(?:[ -][a-z]+)?)\s+congress/i;

  const isTitle = (t) => TITLE.test(String(t || ''));
  // "Fourteenth" -> 114, "Twentieth" -> 120, "Twenty-First" -> 121, "Tenth" -> 110
  function congressOf(text) {
    const m = TITLE.exec(String(text || '')) || /one hundred\s+(?:and\s+)?([a-z-]+(?:[ -][a-z]+)?)\s+congress/i.exec(String(text || ''));
    if (!m) return null;
    const w = m[1].toLowerCase().replace(/-/g, ' ').trim().split(/\s+/);
    let n = null;
    if (w.length === 1) n = ONES[w[0]] || TENTHS[w[0]] || null;
    else if (w.length === 2 && TENS[w[0]] && ONES[w[1]] && ONES[w[1]] < 10) n = TENS[w[0]] + ONES[w[1]];
    return n ? 100 + n : null;
  }
  function timeOf(s) {
    const t = String(s || '').toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
    if (/^(?:12 )?noon$|^12 o'?clock meridian$|^12 o'?clock noon$/.test(t)) return { h: 12, m: 0 };
    const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/.exec(t);
    if (!m) return null;
    let h = Number(m[1]) % 12; if (m[3] === 'pm') h += 12;
    return { h, m: Number(m[2] || 0) };
  }
  function parse(text) {
    const t = String(text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    const re = /session of the One Hundred\s+(?:and\s+)?([A-Za-z-]+(?: [A-Za-z]+)?)\s+Congress\s+shall\s+(?:begin|convene)\s+at\s+(noon|12 noon|12 o.clock meridian|\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?)\s+on\s+(?:(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday),\s+)?([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})/i;
    const m = re.exec(t);
    if (!m) return null;
    const congress = congressOf('One Hundred ' + m[1] + ' Congress');
    const tm = timeOf(m[2]);
    const mon = MONTHS.indexOf(m[3].toLowerCase());
    const day = Number(m[4]), year = Number(m[5]);
    if (!congress || !tm || mon < 0 || day < 1 || day > 31) return null;
    const ms = Date.UTC(year, mon, day, tm.h + (mon < 2 || mon > 9 ? 5 : 4), tm.m);   // Eastern: EST in winter months, EDT in summer
    const iso = new Date(ms - 5 * 3600e3).toISOString().slice(0, 10);
    return { congress, ms, iso };
  }
  root.ConveningLaw = { isTitle, congressOf, parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ConveningLaw;
})(typeof globalThis !== 'undefined' ? globalThis : this);
