// The committee filter of Bills This Week: which committees the week's bills are in, how many bills each has, and whether one bill is in a given committee.
//
//   CommitteeFilter.options(bills)        -> [{ key, committee, count }], the committees in play, the most bills first (ties by name). A bill counts once for a committee however many times it is listed.
//   CommitteeFilter.matches(bill, key)    -> true if the bill is in that committee (key is Committees.committeeKey of its name, so "Committee on the Judiciary" and "Judiciary" are one)
//   CommitteeFilter.without(bills)        -> how many of the bills have no committee listed yet (their details arrive from Congress.gov after the schedule does)
//
// Needs lib/committees.js (Committees.committeeKey). A committee is a { name, chamber, systemCode } or, in bills cached before the chamber was kept, a plain name.
(function (root) {
  'use strict';
  const nameOf = (c) => (typeof c === 'string' ? c : (c && c.name) || '');
  const keysOf = (bill) => [...new Set(((bill && bill.committees) || []).map((c) => root.Committees.committeeKey(nameOf(c))).filter(Boolean))];

  function options(bills) {
    const found = new Map();   // key -> { key, committee, ids }
    const seen = new Set();
    for (const bill of bills || []) {
      if (!bill || seen.has(bill.id)) continue;
      seen.add(bill.id);
      for (const c of (bill.committees || [])) {
        const key = root.Committees.committeeKey(nameOf(c));
        if (!key) continue;
        if (!found.has(key)) found.set(key, { key, committee: c, ids: new Set() });
        found.get(key).ids.add(bill.id);
      }
    }
    return [...found.values()]
      .map((o) => ({ key: o.key, committee: o.committee, count: o.ids.size }))
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  }
  const matches = (bill, key) => keysOf(bill).includes(key);
  const without = (bills) => { const seen = new Set(); let n = 0; for (const b of bills || []) { if (!b || seen.has(b.id)) continue; seen.add(b.id); if (!keysOf(b).length) n++; } return n; };

  root.CommitteeFilter = { options, matches, without };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.CommitteeFilter;
})(typeof globalThis !== 'undefined' ? globalThis : this);
