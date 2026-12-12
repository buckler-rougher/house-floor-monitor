// The twelve regular appropriations bills of a fiscal year and how far each has got.
//
//   Appropriations.discover(items)      -> { fiscalYear, bills: [{ short, name, number }] } | null   from Congress.gov's committee-bills entries
//   Appropriations.itemsOf(json)        -> the entries, however the answer is wrapped
//   Appropriations.FALLBACK_YEAR, Appropriations.FALLBACK   the FY2027 twelve, when discovery finds nothing
//   Appropriations.stage(actions, laws, committeeReports) -> { stage: 0..5, reported, rule, housePassed, receivedSenate, senatePassed, law, milestones }
//   Appropriations.STAGES                ['Not started', 'Subcommittee', 'Committee', 'Passed House', 'Passed Senate', 'Law']
//   Appropriations.cleanOverride(body) / applyOverrides(bills, overrides)   a stage set by hand on the admin page (/admin), and the bills with those applied
//   Appropriations.cleanAttach(body) / applyAttached(bills, attached, congress)   a bill attached by hand to a subcommittee (the admin page), and the list with those swapped in
//   Appropriations.isMarkup(title), shortNames(title), markupKind(committee)   a meeting on a regular appropriations bill, and which bills it names
//
// THE LIST is found, not written: the House Appropriations Committee's bills are listed by Congress.gov (/committee/house/hsap00/bills), and the regular
// ones are told by their titles ("... Appropriations Act, 2027", or "Making appropriations for ... for the fiscal year ending September 30, 2027"), not
// the supplemental, continuing or rescission bills that come to the same committee. `discover` picks the newest fiscal year that has at least SET_MIN of its
// bills, so FY2028 takes over when its bills start appearing (the House committee reports them in the spring) and until then the panel stays on FY2027, which
// is still being enacted. FALLBACK is the FY2027 twelve, from CBO's "Report on the Status of Discretionary Appropriation Legislation, Fiscal Year 2027, U.S.
// House of Representatives" (as of 25 June 2026), used only when discovery returns nothing. A bill's progress is read from its own Congress.gov record, so
// a House bill whose text is enacted through another vehicle (a minibus, an omnibus) is handled by `divisions` below and the Worker's /api/appropriations-packages, not by its own record.
//
// The stage is the furthest of: reported by the committee, passed the House, passed the Senate, became law. Congress.gov actions: "Reported (Amended) by the
// Committee on Appropriations. H. Rept. 119-xxx." (type Committee), "Passed/agreed to in House: On passage Passed by the Yeas and Nays ..." and
// "Passed Senate with an amendment ..." (type Floor), "Became Public Law No: 119-xx." A rule's adoption ("Rule H. Res. 1377 passed House") is not passage.

(function (root) {
  const SET_MIN = 6;
  const FALLBACK_YEAR = 2027;
  const FALLBACK = [
    { short: 'Agriculture', name: 'Agriculture, Rural Development, Food and Drug Administration', number: 8646 },
    { short: 'Military Construction, VA', name: 'Military Construction, Veterans Affairs', number: 8469 },
    { short: 'Commerce, Justice, Science', name: 'Commerce, Justice, Science', number: 8845 },
    { short: 'Defense', name: 'Defense', number: 9495 },
    { short: 'Energy and Water', name: 'Energy and Water Development', number: 9022 },
    { short: 'Financial Services', name: 'Financial Services and General Government', number: 8495 },
    { short: 'Homeland Security', name: 'Homeland Security', number: 9310 },
    { short: 'Interior, Environment', name: 'Interior, Environment', number: 9171 },
    { short: 'Legislative Branch', name: 'Legislative Branch', number: 9010 },
    { short: 'Labor, HHS, Education', name: 'Labor, Health and Human Services, Education', number: 9260 },
    { short: 'State, National Security', name: 'National Security, Department of State', number: 8595 },
    { short: 'Transportation, HUD', name: 'Transportation, Housing and Urban Development', number: 9170 },
  ];
  const STAGES = ['Not started', 'Subcommittee', 'Committee', 'Passed House', 'Passed Senate', 'Law'];

  // The subcommittee a bill belongs to, as a short name, from its title (the full title is kept for the tooltip). Order matters: "Commerce, Justice, Science" before
  // "Justice", "Military Construction" before "Veterans".
  const SHORT = [
    [/military construction/i, 'Military Construction, VA'], [/commerce, justice, science/i, 'Commerce, Justice, Science'], [/agriculture/i, 'Agriculture'],
    [/energy and water/i, 'Energy and Water'], [/financial services/i, 'Financial Services'], [/homeland security/i, 'Homeland Security'],
    [/interior/i, 'Interior, Environment'], [/legislative branch/i, 'Legislative Branch'], [/labor, health|health and human services/i, 'Labor, HHS, Education'],
    [/national security, department of state|department of state|state, foreign operations/i, 'State, National Security'],
    [/transportation.*housing/i, 'Transportation, HUD'], [/\bdefense\b/i, 'Defense'],
  ];
  // the order the committee and CRS's Appropriations Status Table list them in
  const ORDER = ['Agriculture', 'Commerce, Justice, Science', 'Defense', 'Energy and Water', 'Financial Services', 'Homeland Security', 'Interior, Environment', 'Legislative Branch', 'Labor, HHS, Education', 'Military Construction, VA', 'State, National Security', 'Transportation, HUD'];
  const shortName = (title) => { const m = SHORT.find(([re]) => re.test(title)); return m ? m[1] : null; };
  const fiscalYearOf = (title) => { const m = String(title || '').match(/appropriations act, (\d{4})|fiscal year ending september 30, (\d{4})/i); return m ? Number(m[1] || m[2]) : null; };
  const isRegular = (title) => fiscalYearOf(title) !== null && !/supplemental|continuing|rescission|disaster|emergency|extension/i.test(title) && shortName(title) !== null;

  // Congress.gov's committee-bills answer, however it is wrapped: the first list of objects that have a type and a number.
  function itemsOf(json) {
    const seen = [json];
    while (seen.length) {
      const x = seen.shift();
      if (Array.isArray(x)) { if (x.length && x.every((i) => i && typeof i === 'object' && 'number' in i && 'type' in i)) return x; seen.push(...x); }
      else if (x && typeof x === 'object') seen.push(...Object.values(x));
    }
    return [];
  }

  // items: committee-bills entries { congress, type, number, title, updateDate }. The newest fiscal year with at least SET_MIN subcommittees (else the one
  // with the most), one bill per subcommittee (the most recently updated), in the order of the subcommittees above.
  function discover(items) {
    const byYear = {};
    for (const i of items || []) {
      if (String(i.type).toUpperCase() !== 'HR' || !isRegular(i.title)) continue;
      const fy = fiscalYearOf(i.title), s = shortName(i.title);
      const cur = (byYear[fy] = byYear[fy] || {})[s];
      if (!cur || String(i.updateDate || '') > String(cur.updateDate || '')) byYear[fy][s] = i;
    }
    const years = Object.keys(byYear).map(Number).sort((a, b) => b - a);
    if (!years.length) return null;
    const full = years.find((y) => Object.keys(byYear[y]).length >= SET_MIN);
    const fy = full || years.sort((a, b) => Object.keys(byYear[b]).length - Object.keys(byYear[a]).length || b - a)[0];
    const order = ORDER;
    const bills = Object.entries(byYear[fy]).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
      .map(([short, i]) => ({ short, congress: Number(i.congress) || null, name: String(i.title).replace(/ and Related Agencies Appropriations Act, \d{4}\.?$/i, '').replace(/ Appropriations Act, \d{4}\.?$/i, ''), number: Number(i.number) }));
    return { fiscalYear: fy, bills };
  }

  const NS = '\u2013';   // en dash in a tally
  const tally = (text) => { const m = String(text).match(/(\d+)\s*-\s*(\d+)/); const roll = String(text).match(/Roll no\.?\s*(\d+)/i); return /voice vote|without objection|unanimous consent/i.test(text) ? 'voice vote' : m ? `${m[1]}${NS}${m[2]}${roll ? ` (roll ${roll[1]})` : ''}` : ''; };
  const reportUrl = (cite) => { const m = String(cite || '').match(/^(H|S)\.\s*Rept\.\s*(\d+)-(\d+)$/i); return m ? `https://www.congress.gov/${m[2]}/crpt/${m[1].toLowerCase()}rpt${m[3]}/CRPT-${m[2]}${m[1].toLowerCase()}rpt${m[3]}.pdf` : null; };

  // Where a bill stands, from its Congress.gov actions: the stage (0 not started, 1 subcommittee, 2 committee, 3 passed the House, 4 passed the Senate, 5 law; the
  // actions can only show 2 and up, the subcommittee's markup is read from the House committee repository, see the Worker) and the milestones the actions
  // record, each { key, label, date, detail, url }, in the order they happen. The committee's report counts as committee approval: these bills are introduced
  // as original measures when reported, so their history begins there.
  function stage(actions, laws, committeeReports) {
    const found = {};
    const detail = {};
    for (const a of [...(actions || [])].reverse()) {   // oldest first, so the first of each kind is the first time it happened
      const text = String(a.text || '').trim();
      const t = text.toLowerCase();
      const date = a.actionDate || null;
      if (!found.reported && a.type === 'Committee' && (/^reported\b/i.test(text) || /reported an original measure/i.test(text))) {
        found.reported = date; detail.report = (text.match(/H\. ?Rept\. ?\d+-\d+/) || [null])[0];
      }
      if (a.type === 'Floor') {
        const ruleReport = /^H1L/i.test(a.actionCode || '') || /^rules committee resolution/i.test(text);
        const rule = ruleReport || /^rule\s+h\.?\s*res\./i.test(text);
        const failed = t.includes('failed') || t.includes('not agreed to') || t.includes('not passed');
        if (!found.rule && ruleReport) { found.rule = date; detail.rule = (text.match(/H\. ?Res\. ?\d+/) || [null])[0]; }
        if (!found.housePassed && !rule && !failed && (/^passed\/agreed to in house/i.test(text) || /passed house|on passage passed|considered and passed|agreed to by/i.test(text))) { found.housePassed = date; detail.house = tally(text); }
        if (!found.senatePassed && !failed && /^passed senate|^passed\/agreed to in senate|^senate agreed to/i.test(text)) { found.senatePassed = date; detail.senate = tally(text); }
      }
      if (!found.received && /^received in the senate/i.test(text)) found.received = date;
      if (!found.law && /^became public law/i.test(text)) { found.law = date; detail.law = (text.match(/\d+-\d+/) || [null])[0]; }
      if (!found.calendared && /^placed on the (union|house) calendar/i.test(text)) found.calendared = date;
    }
    // reported: the committee's report is on the record, or the bill was placed on a calendar (which is what reporting does)
    if (!found.reported && (committeeReports || []).length) found.reported = found.calendared || (actions && actions[0] && actions[0].actionDate) || null;
    if (!found.reported && found.calendared) found.reported = found.calendared;
    if (!found.law && (laws || []).length) { found.law = (laws[0] && laws[0].date) || 'law'; detail.law = (laws[0] && laws[0].number) || null; }
    const out = { reported: found.reported || null, rule: found.rule || null, housePassed: found.housePassed || null, receivedSenate: found.received || null, senatePassed: found.senatePassed || null, law: found.law || null };
    out.stage = out.law ? 5 : out.senatePassed ? 4 : out.housePassed ? 3 : out.reported ? 2 : 0;
    const when = (d) => (d && /^\d{4}-\d\d-\d\d/.test(d) ? d.slice(0, 10) : null);
    out.milestones = [
      out.reported && { key: 'reported', label: 'Reported by the committee', date: when(out.reported), detail: detail.report || null, url: reportUrl(detail.report) },
      out.rule && { key: 'rule', label: 'Rule reported', date: when(out.rule), detail: detail.rule || null, url: null },
      out.housePassed && { key: 'house', label: 'Passed the House', date: when(out.housePassed), detail: detail.house || null, url: null },
      out.receivedSenate && { key: 'received', label: 'Received in the Senate', date: when(out.receivedSenate), detail: null, url: null },
      out.senatePassed && { key: 'senate', label: 'Passed the Senate', date: when(out.senatePassed), detail: detail.senate || null, url: null },
      out.law && { key: 'law', label: 'Became law', date: when(out.law), detail: detail.law ? `Public Law ${String(detail.law).replace(/^(\d+)-(?=\d)/, "$1\u2013")}` : null, url: null },
    ].filter(Boolean);
    return out;
  }

  // The subcommittees a markup's title names: one, or several when the committee marks up two bills in one meeting ("... Bill, Fiscal Year 2027 ... Bill").
  function shortNames(title) {
    const parts = String(title || '').split(/Fiscal Year \d{4}|\bBill,|\band the\b/i);
    return [...new Set(parts.map(shortName).filter(Boolean))];
  }
  // A meeting on a regular appropriations bill, by its title alone ("Fiscal Year 2027 Defense Bill"): the repository's day table is unreliable about which committee
  // a meeting belongs to (a rescheduled one carries another's name), so the committee is read from the meeting's own page. A hearing on the budget request has no "Bill".
  const isMarkup = (title) => /Fiscal Year \d{4}/.test(title || '') && /\bBill\b/.test(title || '') && shortNames(title).length > 0;
  const markupKind = (committee) => (/^Subcommittee/i.test(String(committee || '').trim()) ? 'subcommittee' : 'full');

  // PACKAGES (minibus, omnibus): a regular bill's text is often enacted inside another bill, whose text is laid out in divisions headed
  // "DIVISION B--COMMERCE, JUSTICE, SCIENCE, AND RELATED AGENCIES APPROPRIATIONS ACT, 2026". Those headings are the same in every package checked (eleven enacted ones,
  // 116th to 119th Congress, fiscal years 2019 to 2026), so they say which subcommittees' bills a package carries; Congress.gov's own "related bills" over-claim (the
  // Homeland-only P.L. 119-86 lists nine) and are not used. `text` is the bill's text as govinfo prints it, tags and all; only the capitalized heading is read, not a
  // mention of an Act in the body. Only headings of `fy`'s acts count. -> the short names of the bills carried, each once.
  function divisions(text, fy) {
    const out = new Set();
    const RE = /DIVISION\s+[A-Z]{1,2}\s*[-\u2013\u2014]{1,3}\s*((?:(?!DIVISION)[^<]){6,260}?APPROPRIATIONS\s+ACT,\s*(\d{4}))/g;   // govinfo wraps a long heading over lines, so newlines are allowed; another DIVISION or a tag is not
    for (const m of String(text || '').matchAll(RE)) {
      if (Number(m[2]) !== Number(fy)) continue;
      const sn = shortName(m[1].replace(/\s+/g, ' '));
      if (sn) out.add(sn);
    }
    return [...out];
  }
  // Could this bill be a package? Its title names no single subcommittee or several, or says continuing / consolidated / extensions (a bill with one subcommittee's name
  // and nothing else is a regular bill, ours or the Senate's).
  const packageLike = (title) => {
    const t = String(title || '');
    if (!/appropriations/i.test(t)) return false;
    const n = SHORT.filter(([re]) => re.test(t)).length;
    return n !== 1 || /continuing|consolidated|extensions?\b/i.test(t);
  };

  // STAGES SET BY HAND (the admin page). The owner can say where a bill stands when Congress.gov is late or wrong: { 'H.R. 8646': { stage: 3, at: '2026-12-08' } }, stage 1 to 5
  // (Subcommittee to Law; "auto" is the absence of an entry). The panel takes the hand-set stage over everything it works out itself, and says so. `auto` keeps the stage the
  // actions showed, so the admin page can say what the automatic reading is.
  const BILL_ID = /^H\.R\. \d{1,5}$/;
  function cleanOverride(body) {
    const b = body || {};
    const id = String(b.id || '').replace(/\s+/g, ' ').trim().replace(/^HR\.? ?(\d)/i, 'H.R. $1').replace(/^H\.R\.(\d)/i, 'H.R. $1');
    if (!BILL_ID.test(id)) return { error: 'that is not an appropriations bill number (H.R. 1234)' };
    if (b.action === 'clear') return { id, clear: true };
    if (b.action !== 'set') return { error: 'action must be set or clear' };
    const stage = Number(b.stage);
    if (!Number.isInteger(stage) || stage < 1 || stage > 5) return { error: 'stage must be 1 (Subcommittee) to 5 (Law)' };
    return { id, stage };
  }
  function applyOverrides(bills, overrides) {
    const o = overrides && typeof overrides === 'object' ? overrides : {};
    return (bills || []).map((b) => {
      const mine = o[b.id];
      if (!mine || !Number.isInteger(mine.stage) || mine.stage < 1 || mine.stage > 5) return { ...b, override: null };
      return { ...b, auto: b.stage, stage: mine.stage, override: { stage: mine.stage, at: mine.at || null } };
    });
  }

  // A BILL ATTACHED BY HAND TO A SUBCOMMITTEE (the admin page): { 'Defense': { number: 9495 } }. It takes the place of the bill the board found for that subcommittee (or fills the place when it
  // found none), and the panel follows it like any other. Clearing it leaves the board's own pick.
  function cleanAttach(body) {
    const b = body || {};
    const short = String(b.short || '');
    if (!ORDER.includes(short)) return { error: 'that is not one of the twelve subcommittees' };
    if (b.action === 'unattach') return { short, clear: true };
    if (b.action !== 'attach') return { error: 'action must be attach or unattach' };
    const m = /^(?:h\.?\s*r\.?)?\s*(\d{1,5})$/i.exec(String(b.id || '').trim());
    const number = m ? Number(m[1]) : 0;
    if (!number) return { error: 'that is not a House bill number (try H.R. 9495)' };
    return { short, number };
  }
  function applyAttached(bills, attached, congress) {
    const a = attached && typeof attached === 'object' ? attached : {};
    const out = (bills || []).map((b) => (a[b.short] && Number.isInteger(a[b.short].number) ? { short: b.short, congress, name: b.name, number: a[b.short].number, attached: true } : b));
    for (const [short, v] of Object.entries(a)) {
      if (ORDER.includes(short) && v && Number.isInteger(v.number) && !out.some((b) => b.short === short)) out.push({ short, congress, name: short, number: v.number, attached: true });
    }
    return out.sort((x, y) => ORDER.indexOf(x.short) - ORDER.indexOf(y.short));
  }

  root.Appropriations = { SET_MIN, FALLBACK_YEAR, FALLBACK, STAGES, shortName, shortNames, isMarkup, markupKind, fiscalYearOf, isRegular, itemsOf, discover, stage, divisions, packageLike, cleanOverride, applyOverrides, cleanAttach, applyAttached };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Appropriations;
})(typeof globalThis !== 'undefined' ? globalThis : this);
