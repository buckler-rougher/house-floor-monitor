// How long the government is funded: the date in the continuing resolution the current fiscal year runs on.
//
//   FundingDeadline.parse(text)        the text of a continuing resolution (tags removed or not) -> 'YYYY-MM-DD' | null
//   FundingDeadline.pick(laws, fy)     /law/<congress> bills -> the newest "Continuing Appropriations" law for fiscal year `fy`, or null
//   FundingDeadline.expires(text, iso) the programs the resolution extends to that same date: the headings of its sections that name the date, in order
//   FundingDeadline.days(iso, today)   whole days from `today` (YYYY-MM-DD) to the date
//   FundingDeadline.status(o)          what the band says: { kind: 'cr', left } | { kind: 'full', left, through, fiscalYear } | { kind: 'lapse', since, days, why } | null (see below)
//   FundingDeadline.fiscalYear(today)  the fiscal year running on `today` (YYYY-MM-DD): it starts 1 October, so 10 October 2026 is FY2027
//
// Every continuing resolution carries the same section 106: funds "shall be available until whichever of the following first occurs: (1) the enactment of an
// appropriation for the project, (2) the enactment of the applicable appropriations Act without a provision for it, (3) <date>". The date is the last item. That is
// the only date read, never the first "through" or any other date in a text that is mostly extensions (the 2027 resolution names December 11, 2026 forty times,
// in unrelated programs, and in one section that has nothing to do with funding). A text without that clause gives null and the board shows nothing.

(function (root) {
  const MONTHS = { January: 1, February: 2, March: 3, April: 4, May: 5, June: 6, July: 7, August: 8, September: 9, October: 10, November: 11, December: 12 };

  function parse(text) {
    const t = String(text || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ');
    // A later resolution may not restate section 106: it amends the earlier one ("by striking the date specified in section 106(3) and inserting ``March 19, 2027''"). Read that too.
    const am = /striking the date specified in section 106\(3\)[^.;]{0,120}?inserting\s*(?:``|`|'|"|\u201c|\u2018)*\s*([A-Z][a-z]+)\s+(\d{1,2}),\s*(\d{4})/.exec(t);
    if (am && MONTHS[am[1]]) return `${am[3]}-${String(MONTHS[am[1]]).padStart(2, '0')}-${am[2].padStart(2, '0')}`;
    const at = t.search(/shall be available until whichever of the following first occurs/i);
    if (at < 0) return null;
    // the items run to the next section; the date is the one that is only a date
    const rest = t.slice(at, at + 1500).split(/\bSec(?:tion)?\.\s*\d+/i)[0];
    const m = [...rest.matchAll(/\(\d+\)\s*([A-Z][a-z]+)\s+(\d{1,2}),\s*(\d{4})\s*\./g)].pop();
    if (!m || !MONTHS[m[1]]) return null;
    return `${m[3]}-${String(MONTHS[m[1]]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }

  function pick(laws, fy) {
    const fyRe = new RegExp(`\\b${fy}\\b`);
    const found = (laws || []).filter((b) => /continuing appropriations/i.test(b.title || '') && fyRe.test(b.title || '') && (b.laws || []).length);
    found.sort((a, b) => String(((b.latestAction || {}).actionDate) || '').localeCompare(String(((a.latestAction || {}).actionDate) || '')));
    return found[0] || null;
  }

  // A continuing resolution that has become law but is not in the law list yet: from the recently updated bills, the newest one for the year whose latest action says it was signed
  // or became law. `after` (YYYY-MM-DD) is the date already known: a bill acted on before it cannot be the newer one.
  function pickPending(bills, fy, after) {
    const fyRe = new RegExp(`\\b${fy}\\b`);
    const found = (bills || []).filter((b) => /continuing appropriations/i.test(b.title || '') && fyRe.test(b.title || '')
      && /became public law|signed by (the )?president|presented to president/i.test((b.latestAction || {}).text || '')
      && (!after || String((b.latestAction || {}).actionDate || '') >= after));
    found.sort((a, b) => String(((b.latestAction || {}).actionDate) || '').localeCompare(String(((a.latestAction || {}).actionDate) || '')));
    return found[0] || null;
  }

  // Congress.gov's page for a bill, from the type and number the law list gives ('HR', '6500'). Null for a type it does not know.
  const BILL_PATH = { HR: 'house-bill', HJRES: 'house-joint-resolution', S: 'senate-bill', SJRES: 'senate-joint-resolution' };
  function billUrl(type, number, congress) {
    const path = BILL_PATH[String(type || '').toUpperCase().replace(/[^A-Z]/g, '')];
    return path && /^\d+$/.test(String(number)) && Number(congress) > 0 ? `https://www.congress.gov/bill/${congress}th-congress/${path}/${number}` : null;
  }

  // The date set by hand on /admin against the one the lookup read from a law. The hand date stands only while it is the later one; a law that runs past it has overtaken it. -> the funding to show.
  function withHand(auto, hand, fallback) {
    if (!hand || !hand.through) return auto || null;
    if (auto && auto.through && !auto.stale && auto.through > hand.through) return auto;
    const f = auto || fallback || {};
    return { ...f, through: hand.through, expires: undefined, hand: true };
  }

  // Congress.gov's page for a bill, from the type and number the law list gives ('HR', '6500'). Null for a type it does not know.
  const BILL_PATH = { HR: 'house-bill', HJRES: 'house-joint-resolution', S: 'senate-bill', SJRES: 'senate-joint-resolution' };
  function billUrl(type, number, congress) {
    const path = BILL_PATH[String(type || '').toUpperCase().replace(/[^A-Z]/g, '')];
    return path && /^\d+$/.test(String(number)) && Number(congress) > 0 ? `https://www.congress.gov/bill/${congress}th-congress/${path}/${number}` : null;
  }

  const fiscalYear = (today) => Number(String(today).slice(0, 4)) + (Number(String(today).slice(5, 7)) >= 10 ? 1 : 0);

  // WHAT THE BAND SAYS. `o`: funding (the Worker's answer: { through, fiscalYear, ... } or null), checked (the Worker read the law list and found no resolution for
  // the year, so null means "none", not "could not read"), fundingYear (the fiscal year running today), listYear (the panel's list), today (YYYY-MM-DD), unfunded (how many
  // of the list's twelve bills are not enacted, packages counted). A resolution still in date is "cr". All twelve bills enacted is "full": funded to the end of the fiscal year, 30 September, whatever resolution came before. A lapse is asserted only with its evidence: either the resolution's
  // date has passed (the lapse began the day after it) or the year has begun and no resolution or enacted bill was found for it (it began 1 October), AND some of the list's
  // bills are not enacted, AND it is not older than MAX_LAPSE days, AND the list is the year funding is about (otherwise `unfunded` counts another year's bills). Anything else is null: the board says nothing
  // rather than guess. It clears by itself: a newer resolution has a later date, and enacting the bills (a package counts) takes `unfunded` to 0.
  // WHAT ELSE EXPIRES WITH IT. A continuing resolution carries extensions of programs and authorities whose own law would lapse, each in a section with a capitalized heading
  // ("SEC. 2011. CYBERSECURITY INFORMATION SHARING ACT OF 2015.") that names the new date in its first lines. A section that names the date and has such a heading is one of them;
  // a section with no heading (the general provisions) or without the date is not. Housekeeping headings are left out. -> the headings, as printed, each once. Read from the
  // 2027 resolution (P.L. 119-103): 31 sections, of which 28 are programs; other resolutions' headings are not yet checked.
  const SKIP = /^(DEFINITIONS?|REFERENCES?|TABLE OF CONTENTS|SHORT TITLE|EFFECTIVE DATES?|APPLICABILITY|SEVERABILITY|TECHNICAL (?:CORRECTIONS?|AMENDMENTS?)|EXPLANATORY STATEMENT|STATEMENT OF APPROPRIATIONS)\b/;
  function expires(text, iso) {
    const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso || '');
    if (!m) return [];
    const long = `${Object.keys(MONTHS).find((k) => MONTHS[k] === Number(m[2]))} ${Number(m[3])}, ${m[1]}`;
    const t = String(text || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ');
    const out = [];
    for (const part of t.split(/(?=\bSEC\.\s*\d+\.\s+[A-Z])/)) {
      const h = /^SEC\.\s*\d+\.\s+([A-Z][A-Z0-9 ,'&;\-\(\)]{3,140}?)\.\s/.exec(part);
      if (!h || SKIP.test(h[1]) || !part.slice(0, 2500).includes(long)) continue;
      if (!out.includes(h[1])) out.push(h[1]);
    }
    return out;
  }

  // A lapse older than MAX_LAPSE days is not asserted: the longest ever was 43 days, so past that the likelier story is that the board missed the law that ended it.
  const MAX_LAPSE = 120;
  function status(o) {
    const { funding: f, checked, fundingYear, listYear, today, unfunded } = o || {};
    // every one of the twelve enacted (an omnibus, minibuses, or both): the year is funded to its end, 30 September, which is the next deadline; the resolution, if
    // there was one, no longer matters. Needs to be the year the list is about, and a year the board knows the end of.
    const fy = Number((f && f.fiscalYear) || fundingYear);
    if (unfunded === 0 && fy && Number(listYear) === fy) {
      const through = `${fy}-09-30`;
      const left = days(through, today);
      return left >= 0 ? { kind: 'full', left, through, fiscalYear: fy } : null;
    }
    if (f && f.through) {
      const left = days(f.through, today);
      if (left >= 0) return { kind: 'cr', left };
      if (!(unfunded > 0) || Number(listYear) !== Number(f.fiscalYear || fundingYear) || -left > MAX_LAPSE) return null;
      const since = new Date(Date.parse(f.through + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
      return { kind: 'lapse', since, days: -left, why: 'ended' };
    }
    if (checked && fundingYear && unfunded > 0 && Number(listYear) === Number(fundingYear)) {
      const start = `${fundingYear - 1}-10-01`;
      const d = days(today, start);
      if (d >= 0 && d < MAX_LAPSE) return { kind: 'lapse', since: start, days: d + 1, why: 'none' };
    }
    return null;
  }

  // The resolution's date never changes once enacted, so a lookup that fails (Congress.gov slow, the law list cut off, GovInfo down) must not make the band vanish: it falls back to
  // the last funding the Worker read from a law's own text and stored. No date is written in code. Only a lookup that FAILED falls back; one that read the list and found nothing is
  // trusted. A stored read never beats a live one, except that the later of the two wins when the live list still names an older resolution.
  function keep(live, checked, kept, fy) {
    const k = kept && kept.through && Number(kept.fiscalYear) === Number(fy) ? kept : null;
    if (live && live.through) return k && k.through > live.through ? { funding: { ...k, stale: true }, stale: true } : { funding: live, stale: false };
    if (checked) return { funding: null, stale: false };
    return k ? { funding: { ...k, stale: true }, stale: true } : { funding: null, stale: false };
  }

  const days = (iso, today) => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);

  // The days the schedule has the chamber voting, from today (only if `includeToday`, i.e. the day's votes are still to come) through `through`, both ends counted. `items` are the calendar's
  // { date, type } (a day appears once however many entries it has; a cancelled day is not a voting day). Null when there is no schedule to count: an empty list says nothing.
  function votingDaysLeft(items, today, through, includeToday) {
    if (!Array.isArray(items) || !items.length || !through) return null;
    const have = new Set();
    for (const it of items) {
      if (!it || !it.date || it.type === 'cancelled') continue;
      if (it.date > through || it.date < today || (it.date === today && !includeToday)) continue;
      have.add(it.date);
    }
    for (const it of items) if (it && it.type === 'cancelled') have.delete(it.date);
    return have.size;
  }

  root.FundingDeadline = { parse, pick, days, fiscalYear, status, expires, votingDaysLeft, keep, pickPending, withHand, billUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.FundingDeadline;
})(typeof globalThis !== 'undefined' ? globalThis : this);
