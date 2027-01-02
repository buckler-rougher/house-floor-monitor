/**
 * A bill's own page, as HTML: /bill/<congress>/<type>/<number> (functions/bill/[[path]].js fills it into bill-template.html).
 *
 *   BillPage.render(record, { congress, type, number }) -> { title, description, canonical, html }   // record: one bill from dev/billstatus-full.mjs (every field of the BILLSTATUS file)
 *   BillPage.notFound({ congress, type, number })        -> { title, description, html }
 *   BillPage.parsePath('/bill/<congress>/hr/1')          -> { congress, type, number } | null
 *   BillPage.chunkOf(number)                               -> the fifty-number file a bill sits in (bill-<congress>-<type>-<chunk>.json.gz)
 *
 * What it reads from the record (names as GovInfo writes them): number, type, congress, originChamber, introducedDate, updateDate, constitutionalAuthorityStatementText, sponsors[], cosponsors[]
 * (sponsorshipDate, isOriginalCosponsor, sponsorshipWithdrawnDate), committees[] (subcommittees[], activities[]), actions[] (actionDate, actionTime, text, type, actionCode, sourceSystem,
 * committees[], recordedVotes[], calendarNumber), latestAction, laws[], amendments[], relatedBills[] (relationshipDetails[]), subjects (legislativeSubjects[], policyArea), policyArea, summaries[],
 * titles[], textVersions[] (formats[]), committeeReports[], cboCostEstimates[], notes[]. Anything else the file holds is listed at the foot under "Other fields", so a field GovInfo adds is never lost.
 *
 * No browser objects: the same file runs in the Pages function and in the tests. Display style: "HR 1234", "PL 119–25", "02 January 2027", times "1:30 PM" (lib/meridiem.js sets AM and PM in small caps).
 */
(function (root) {
  'use strict';

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
  const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  // type slug (the address) -> how the bill is written
  const TYPES = {
    hr: { cg: 'house-bill', label: 'HR', kind: 'House bill', chamber: 'House' }, hres: { cg: 'house-resolution', label: 'H Res', kind: 'House simple resolution', chamber: 'House' },
    hjres: { cg: 'house-joint-resolution', label: 'H J Res', kind: 'House joint resolution', chamber: 'House' }, hconres: { cg: 'house-concurrent-resolution', label: 'H Con Res', kind: 'House concurrent resolution', chamber: 'House' },
    s: { cg: 'senate-bill', label: 'S', kind: 'Senate bill', chamber: 'Senate' }, sres: { cg: 'senate-resolution', label: 'S Res', kind: 'Senate simple resolution', chamber: 'Senate' },
    sjres: { cg: 'senate-joint-resolution', label: 'S J Res', kind: 'Senate joint resolution', chamber: 'Senate' }, sconres: { cg: 'senate-concurrent-resolution', label: 'S Con Res', kind: 'Senate concurrent resolution', chamber: 'Senate' },
  };
  const ordinal = (n) => { const v = n % 100, s = ['th', 'st', 'nd', 'rd']; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };

  function parsePath(pathname) {
    const m = /^\/bill\/(\d{1,3})\/([a-z]+)\/(\d{1,5})(?:\/(text)(?:\/([a-z]{1,4}\d{0,2}))?)?\/?$/i.exec(String(pathname || ''));
    if (!m) return null;
    const type = m[2].toLowerCase();
    if (!TYPES[type]) return null;
    const ref = { congress: Number(m[1]), type, number: Number(m[3]) };
    if (m[4]) { ref.text = true; if (m[5]) ref.version = m[5].toLowerCase(); }
    return ref;
  }
  const CHUNK = 50;
  const chunkOf = (number) => Math.floor((Number(number) - 1) / CHUNK);
  const fileName = (congress, type, number) => `bill-${congress}-${type}-${chunkOf(number)}.json.gz`;
  const addr = (congress, type, number) => `/bill/${congress}/${type}/${number}`;
  const idText = (type, number) => `${(TYPES[type] || { label: type.toUpperCase() }).label} ${number}`;

  // "2027-01-03" or "2027-01-03T17:00:00Z" -> "03 January 2027"
  function dateText(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    return m ? `${m[3]} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : '';
  }
  // "15:30:00" -> "3:30 PM"
  function timeText(t) {
    const m = /^(\d{1,2}):(\d{2})/.exec(t || '');
    if (!m) return '';
    const h = Number(m[1]);
    return `${h % 12 || 12}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
  }
  const stamp = (d, t) => [dateText(d), timeText(t)].filter(Boolean).join(', ');
  const num = (n) => Number(n).toLocaleString('en-US');

  // CRS summaries and authority statements come as HTML (CDATA): only this small set of tags is kept, with no attributes, so nothing in a bulk file can run
  function cleanHtml(h) {
    let s = String(h || '');
    s = s.replace(/&nbsp;/g, ' ').replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
    s = s.replace(/<(\/?)(p|ul|ol|li|strong|b|em|i|br|h2|h3|h4|blockquote)\b[^>]*>/gi, (_, c, t) => `<${c}${t.toLowerCase()}>`);
    s = s.replace(/<(?!\/?(?:p|ul|ol|li|strong|b|em|i|br|h2|h3|h4|blockquote)>)[^>]*>/gi, '');
    s = s.replace(/&(?!(?:amp|lt|gt|quot|#\d+|#x[0-9a-f]+);)/gi, '&amp;');
    return s.replace(/<p>\s*<\/p>/g, '');
  }
  const plainText = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

  const PLACEHOLDER = '<svg viewBox="0 0 28 28" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg"><rect width="28" height="28" fill="#2a3a5c"/><circle cx="15.5" cy="11" r="5" fill="#9fb0c4"/><path d="M4.5 28C4.5 20 9.5 17 15.5 17C21.5 17 26.5 20 26.5 28Z" fill="#9fb0c4"/></svg>';
  // the newest text version's code (ih, eh, enr ...), from the package names in its urls
  function versionsFor(rec) {
    return arr(rec.textVersions).map((t) => { for (const f of arr(t.formats)) { const m = /BILLS-\d+[a-z]+\d+([a-z]+\d*)\.(?:htm|pdf|xml|txt)/i.exec(f.url || ''); if (m) return { code: m[1].toLowerCase(), date: t.date || '' }; } return null; }).filter(Boolean).sort((a, b) => String(b.date).localeCompare(String(a.date))).map((x) => x.code);
  }
  const party = (p) => (p === 'R' ? 'republican' : p === 'D' ? 'democrat' : 'independent');
  // the Members window is the House's: a senator's name is not a link to it
  const openable = (p) => p && p.bioguideId && !/^Sen\./.test(p.fullName || '') && (/^(Rep\.|Del\.|Resident)/.test(p.fullName || '') || p.district != null && p.district !== '');
  const pad2 = (d) => String(d).padStart(2, '0');
  // "Rep. Arrington, Jody C. [R-TX-19]" becomes "Jody Arrington": first and last name as the bill modal shows them
  const nameOf = (p) => {
    if (!p) return '';
    if (p.firstName && p.lastName) return `${p.firstName} ${p.lastName}`.replace(/\s+/g, ' ').trim();
    const full = String(p.fullName || '').replace(/\s*\[[^\]]*\]\s*$/, '').replace(/^(Rep\.|Sen\.|Del\.|Resident Commissioner)\s+/, '');
    const m = /^([^,]+),\s*(.+)$/.exec(full);
    return m ? `${m[2].replace(/\s+[A-Z]\.?$/, '')} ${m[1]}` : full;
  };
  const locOf = (p) => (p.state || '') + (p.district ? `-${pad2(p.district)}` : '');
  // a member the way the bill modal draws one: the name, a party letter tag, the state and district
  function person(p) {
    if (!p) return '';
    const name = nameOf(p), letter = p.party === 'R' ? 'R' : p.party === 'D' ? 'D' : 'I';
    return `<span class="bp-person"><span class="absentee-name">${esc(name)}</span> <span class="absentee-party-tag ${party(p.party)}">${letter}</span> <span class="absentee-state">${esc(locOf(p))}</span></span>`;
  }
  const personText = (p) => (p ? p.fullName || [p.firstName, p.lastName].filter(Boolean).join(' ') : '');

  // a section: a <details> so it works with no script; lib/bill-page.js eases it open and shut
  function section(id, title, count, body, open) {
    if (!body) return '';
    return `<details class="bp-section" id="${id}" data-toc="${esc(title)}"${open ? ' open' : ''}><summary><span class="bp-section-title">${esc(title)}</span>${count != null ? `<span class="bp-count">${esc(count)}</span>` : ''}</summary><div class="bp-section-body"><div class="bp-section-inner">${body}</div></div></details>`;
  }
  const pill = (text, cls) => `<span class="bp-pill${cls ? ' ' + cls : ''}">${esc(text)}</span>`;
  const link = (href, text) => `<a class="ext" href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`;

  const lawText = (l) => `${/private/i.test(l.type || '') ? 'Private Law' : 'PL'} ${String(l.number || '').replace('-', '–')}`;
  // The statement comes out of the Congressional Record with its line breaks gone ("...pursuantto the following:ArticleISection9Clause7[Page H2534]"): put the lines and spaces back
  function authority(raw) {
    let t = String(raw || '').replace(/&nbsp;/g, ' ').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
    const head = /^\[(Congressional Record[^\]]*)\](?:\[([^\]]*)\])?\s*(?:From the Congressional Record Online through the Government Publishing Office\s*\[www\.gpo\.gov\])?/i.exec(t);
    if (head) t = t.slice(head[0].length).trim();
    const page = /\[(Page [^\]]+)\]\s*$/.exec(t);
    if (page) t = t.slice(0, page.index).trim();
    t = t.replace(/pursuantto/gi, 'pursuant to').replace(/Article\s*([IVX]+)\s*Section\s*(\d+)\s*Clause\s*(\d+)/g, 'Article $1, Section $2, Clause $3').replace(/(Article|Section|Clause|Amendment)(?=[A-Z0-9])/g, '$1 ').replace(/([.:;])(?=[A-Z])/g, '$1 ');
    const by = /^(By [^:]+):\s*/.exec(t); let who = '';
    if (by) { who = by[1]; t = t.slice(by[0].length); }
    const num = /^((?:H|S)\.\s?(?:J\.|Con\.|)\s?(?:Res\.)?\s*\d+)\.\s*/.exec(t); let billNo = '';
    if (num) { billNo = num[1]; t = t.slice(num[0].length); }
    const src = head ? [head[1], head[2]].filter(Boolean).join(' · ') : '';
    return `<div class="bp-authority">${who || billNo ? `<div class="bp-authority-by">${esc([who, billNo].filter(Boolean).join(' · '))}</div>` : ''}<p>${esc(t)}</p>${page || src ? `<div class="bp-authority-src">${esc([src, page && page[1]].filter(Boolean).join(' · '))}${head ? ' · <a class="ext" href="https://www.gpo.gov" target="_blank" rel="noopener">Government Publishing Office</a>' : ''}</div>` : ''}</div>`;
  }

  // what kind of step an action is, for the Actions filter (the BILLSTATUS action types): a step can be more than one (a floor vote is both)
  const KIND_OF = { Floor: 'floor', Calendars: 'floor', Committee: 'committee', Discharge: 'committee', IntroReferral: 'intro', BecameLaw: 'law', President: 'law', Veto: 'law' };
  const KIND_LABEL = { floor: 'Floor', committee: 'Committee', intro: 'Introduced', votes: 'Votes', law: 'Law' };
  const kindsOf = (a) => { const k = []; for (const t of (a.types || [a.type])) if (KIND_OF[t] && !k.includes(KIND_OF[t])) k.push(KIND_OF[t]); if (arr(a.recordedVotes).length) k.push('votes'); return k.length ? k : ['other']; };

  // The big steps of a measure's path, read from its actions: done (with the date it was), the next one, and those still ahead. A bill and a joint resolution go to the President; a concurrent resolution does not (it is
  // agreed to by both chambers); a simple resolution is one chamber's own. "Resolving differences" appears only where one chamber amended the other's text.
  function stepsOf(rec, type, acts) {
    const oldest = acts.slice().reverse();
    const chamberOf = (t) => (/house/i.test(t) ? 'House' : /senate/i.test(t) ? 'Senate' : '');
    const origin = rec.originChamber || (/^h/.test(type) ? 'House' : 'Senate'), other = origin === 'House' ? 'Senate' : 'House';
    const passRe = /(?:^|\b)(?:passed\/agreed to in|agreed to in|passed|resolution agreed to in|on passage)[^.]*?\b(house|senate)\b|^(?:passed|agreed to) (house|senate)\b/i;
    const passedIn = (ch) => oldest.find((a) => { const t = String(a.text || ''); const m = passRe.exec(t); return m && chamberOf(m[1] || m[2]) === ch && !/^motion/i.test(t) && !/failed|not agreed/i.test(t); });
    const find = (re) => oldest.find((a) => re.test(String(a.text || '')));
    const simple = /res$/.test(type) && !/jres$|conres$/.test(type), concurrent = /conres$/.test(type);
    const intro = oldest.find((a) => /introduced/i.test(a.text || '')) || oldest[0];
    const rep = find(/reported|discharged|ordered to be reported|placed on .*calendar/i);
    const first = passedIn(origin), second = passedIn(other);
    const amended = find(/with an amendment|agreed to (?:the )?(?:house|senate) amendment|conference|motion to (?:concur|insist|disagree)/i);
    const pres = find(/presented to president|signed by president|became public law|vetoed/i) || (arr(rec.laws).length ? { actionDate: '' } : null);
    const law = arr(rec.laws).length ? { actionDate: (find(/became public law|signed by president/i) || {}).actionDate || '' } : find(/became public law|signed by president/i);
    const step = (label, a) => ({ label, done: !!a, date: a && a.actionDate ? a.actionDate : '' });
    const out = [step('Introduced', intro), step('Committee', rep || (first ? intro : null))];
    out.push(step(simple ? 'Agreed to' : `Passed ${origin}`, first));
    if (!simple) out.push(step(`Passed ${other}`, second));
    if (!simple && amended) out.push(step('Differences resolved', second && find(/agreed to (?:the )?(?:house|senate) amendment|concur|conference report agreed/i)));
    if (!simple && !concurrent) { out.push(step('President', pres)); out.push(step('Law', law)); }
    // a step that happened implies the ones before it (a bill the President signed was passed, even where the record words it oddly)
    let last = -1; out.forEach((x, i) => { if (x.done) last = i; });
    out.forEach((x, i) => { if (i < last) x.done = true; });
    let cur = -1; out.forEach((x, i) => { if (!x.done && cur < 0) cur = i; });
    out.forEach((x, i) => { x.state = x.done ? 'done' : i === cur ? 'current' : 'todo'; });
    return out;
  }

  function statusOf(rec) {
    const la = (rec.latestAction && rec.latestAction.text) || '';
    const laws = arr(rec.laws);
    if (laws.length) return { cls: 'passed', text: `Became law: ${lawText(laws[0])}` };
    if (/became public law|signed by president/i.test(la)) return { cls: 'passed', text: 'Became law' };
    if (/passed|agreed to/i.test(la)) return { cls: 'passed', text: 'Passed a chamber' };
    if (/failed|rejected|tabled/i.test(la)) return { cls: 'failed', text: 'Failed' };
    if (/reported|placed on .*calendar/i.test(la)) return { cls: 'scheduled', text: 'Reported' };
    return { cls: 'pending', text: /referred to/i.test(la) ? 'In committee' : 'Introduced' };
  }
  
  // The bill window's own answer (the Worker's /api/senate/bill: Congress.gov kept in KV, with the bulk record beneath it) laid over the GovInfo record, so the page and the modal say the same thing about a live bill. Congress.gov wins where it
  // speaks (the latest action, a newer summary); the bulk record fills what it lacks. Returns a copy, or the record itself when there is nothing to add.
  function applyLive(rec, live) {
    if (!live || typeof live !== 'object' || live.error || live.partial || !/congress\.gov/.test(String(live.source || ''))) return { rec, used: false };
    const out = Object.assign({}, rec);
    let used = false;
    const la = live.latestAction && live.latestAction.trim();
    if (la && live.latestActionDate && String((rec.latestAction && rec.latestAction.actionDate) || '') <= String(live.latestActionDate)) {
      if (!rec.latestAction || rec.latestAction.text !== la) { out.latestAction = { actionDate: live.latestActionDate, text: la }; used = true; }
    }
    const plain = (t) => String(t || '').replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    if (live.summary) {
      const have = arr(rec.summaries).map((x) => plain(x.text).slice(0, 80));
      if (!have.some((h) => h && plain(live.summary).startsWith(h.slice(0, 60)))) { out.summaries = [{ text: `<p>${esc(live.summary)}</p>`, actionDesc: 'Summary, as Congress.gov gives it', updateDate: new Date(live.builtAt || Date.now()).toISOString().slice(0, 10) }].concat(arr(rec.summaries)); used = true; }
    }
    if (!arr(rec.committees).length && arr(live.committees).length) { out.committees = live.committees.map((c) => ({ name: c.name, chamber: c.chamber, systemCode: c.systemCode })); used = true; }
    if (!arr(rec.sponsors).length && live.sponsor) { const [firstName, ...rest] = String(live.sponsor.name || '').split(' '); out.sponsors = [{ bioguideId: live.sponsor.bioguide, firstName, lastName: rest.join(' '), party: live.sponsor.party, state: live.sponsor.state, district: live.sponsor.district }]; used = true; }
    if (!rec.policyArea && live.policyArea) { out.policyArea = { name: live.policyArea }; used = true; }
    return used ? { rec: out, used } : { rec, used: false };
  }

  function render(rec, ref, opts) {
    const type = ref.type, info = TYPES[type] || { label: type.toUpperCase(), kind: 'Bill', chamber: '' };
    const id = idText(type, ref.number);
    const titles = arr(rec.titles);
    const official = (titles.find((t) => /official title/i.test(t.titleType || '') && /as introduced/i.test(t.titleType || '')) || titles.find((t) => /official title/i.test(t.titleType || '')) || {}).title;
    // the name a reader knows: the newest short title (enacted, then passed, reported, introduced), else the display title
    const rank = (t) => { const x = String(t.titleType || ''); if (/portions of this bill/i.test(x)) return 0; if (/popular title/i.test(x)) return 6; return /short title/i.test(x) ? (/enacted/i.test(x) ? 5 : /passed senate|engrossed in senate|passed house|engrossed in house/i.test(x) ? 4 : /reported|placed on|from /i.test(x) ? 3 : 2) : 0; };
    const shortT = titles.filter((t) => rank(t) && t.title).sort((a, b) => rank(b) - rank(a))[0];
    const short = (shortT && shortT.title) || (titles.find((t) => /display title/i.test(t.titleType || '')) || {}).title || rec.title || official || '';
    const title = short || official || id;
    const sponsor = arr(rec.sponsors)[0];
    const cos = arr(rec.cosponsors);
    const activeCos = cos.filter((c) => !c.sponsorshipWithdrawnDate);
    const tally = { R: 0, D: 0, I: 0 };
    for (const c of activeCos) tally[c.party === 'R' ? 'R' : c.party === 'D' ? 'D' : 'I']++;
    const policy = (rec.policyArea && rec.policyArea.name) || (rec.subjects && rec.subjects.policyArea && rec.subjects.policyArea.name) || '';
    const acts0 = arr(rec.actions).slice().sort((a, b) => `${b.actionDate || ''} ${b.actionTime || ''}`.localeCompare(`${a.actionDate || ''} ${a.actionTime || ''}`));
    // Congress.gov records one step once for each of the Library of Congress's action codes and each source: the same date, time and words come as several rows. They are one step here, with the types joined.
    const merged = new Map();
    for (const a of acts0) {
      const key = `${a.actionDate || ''}|${a.actionTime || ''}|${String(a.text || '').replace(/\s+/g, ' ').trim()}`;
      const m = merged.get(key);
      if (!m) { merged.set(key, Object.assign({}, a, { types: a.type ? [a.type] : [], recordedVotes: arr(a.recordedVotes).slice(), committees: arr(a.committees).slice(), calendarNumber: arr(a.calendarNumber).slice() })); continue; }
      if (a.type && !m.types.includes(a.type)) m.types.push(a.type);
      for (const v of arr(a.recordedVotes)) if (!m.recordedVotes.some((x) => x.rollNumber === v.rollNumber && x.chamber === v.chamber && x.url === v.url)) m.recordedVotes.push(v);
      for (const c of arr(a.committees)) if (!m.committees.some((x) => x.name === c.name)) m.committees.push(c);
      for (const c of arr(a.calendarNumber)) if (!m.calendarNumber.some((x) => JSON.stringify(x) === JSON.stringify(c))) m.calendarNumber.push(c);
    }
    const acts = [...merged.values()];
    const st = statusOf(rec);
    const la = rec.latestAction || {};
    const sums = arr(rec.summaries).slice().sort((a, b) => String(b.updateDate || '').localeCompare(String(a.updateDate || '')));
    const committees = arr(rec.committees);
    const votes = acts.flatMap((a) => arr(a.recordedVotes).map((v) => Object.assign({ on: a }, v)));
    const canonical = `https://house-floor.evanhollander.org${addr(ref.congress, type, ref.number)}`;

    // ── the head of the page ──
    // ── the top of the page: the bill modal's own pieces (lib/bill-sections.js, lib/committees.js), drawn here as the same markup so the same CSS styles them ──
    const byRequest = sponsor && sponsor.isByRequest === 'Y' ? ' <span class="bp-loc">by request</span>' : '';
    const cg = ` data-congress="${ref.congress}"`;
    const photoOf = (p) => p.bioguideId ? (/^Sen\./.test(p.fullName || '') ? `https://bioguide.congress.gov/photo/${p.bioguideId}.jpg` : `https://clerk.house.gov/images/members/${p.bioguideId}.jpg`) : '';
    const sponsorBlock = sponsor ? `<div class="bill-modal-section"><div class="bill-modal-section-label">SPONSOR</div><div class="absentee-member"${openable(sponsor) ? ` data-open-member="${esc(sponsor.bioguideId)}"${cg}` : ''} style="padding:0;border:none;"><div class="absentee-photo-wrap" style="width:36px;height:36px;border-radius:8px;flex-shrink:0;"><div class="absentee-photo-placeholder">${PLACEHOLDER}</div>${photoOf(sponsor) ? `<img class="absentee-photo" src="${esc(photoOf(sponsor))}" alt="${esc(nameOf(sponsor))}" data-img="fade">` : ''}</div><div class="absentee-meta">${person(sponsor).replace('<span class="bp-person">', '<span class="bp-person bp-inline">')}${byRequest}</div></div></div>` : '';
    const every = [sponsor].concat(activeCos).filter(Boolean), split = { D: 0, R: 0, I: 0 };
    for (const m of every) split[m.party === 'R' ? 'R' : m.party === 'D' ? 'D' : 'I']++;
    const pct = (n) => (n / every.length * 100).toFixed(1);
    const supportBlock = every.length ? `<div class="bill-modal-section"><div class="bill-modal-section-label">SUPPORT • ${activeCos.length ? `${activeCos.length} COSPONSOR${activeCos.length !== 1 ? 'S' : ''}` : 'NO COSPONSORS'}${cos.length > activeCos.length ? ` (${cos.length - activeCos.length} WITHDRAWN)` : ''}</div><div class="bill-modal-support-bar">${[['D', 'dem', 'Democrat'], ['R', 'rep', 'Republican'], ['I', 'ind', 'Independent']].map(([k, c, n]) => split[k] ? `<div class="bill-modal-support-fill ${c}" style="width:${pct(split[k])}%" title="${split[k]} ${n}${split[k] !== 1 ? 's' : ''}"></div>` : '').join('')}</div><div class="bill-modal-support-labels">${[['D', 'dem'], ['R', 'rep'], ['I', 'ind']].map(([k, c]) => split[k] ? `<span class="bill-modal-support-count ${c}">${split[k]}${k}</span>` : '').join('')}</div></div>` : '';
    const CB = root.CongressBills;
    const report = CB ? CB.pickCommitteeReport(acts) : null;
    const reportLink = CB ? CB.committeeReportLink((arr(rec.committeeReports)[0] || {}).citation) : { url: null };
    const chip = (c, extra) => root.Committees ? root.Committees.committeeChipHtml({ name: String(c.name || '').replace(/ Committee$/, ''), chamber: c.chamber, systemCode: c.systemCode }, extra || '').replace(/src="committees\//g, 'src="/committees/') : pill(c.name);
    const actOf = (a) => /^unknown$/i.test(a.name || '') ? (a.date ? esc(dateText(a.date)) : '') : `${esc(a.name)}${a.date ? `, ${esc(dateText(a.date))}` : ''}`;
    const committeeNote = (c) => [].concat(arr(c.activities).map(actOf).filter(Boolean), arr(c.subcommittees).map((sc) => `${esc(sc.name)}${arr(sc.activities).length ? `: ${arr(sc.activities).map(actOf).join('; ')}` : ''}`)).join(' · ');
    const reportInner = report && root.Committees ? root.Committees.reportChipHtml(report.text) : '';
    const committeeBlock = committees.length ? `<div class="bill-modal-section" id="committees"><div class="bill-modal-section-label">COMMITTEE${committees.length > 1 ? 'S' : ''}</div><div class="bill-modal-committee-row"><div class="bp-committees">${committees.map((c, i) => `<div class="bp-committee">${chip(c, i === 0 ? reportInner : '')}${committeeNote(c) ? `<div class="bp-committee-note">${committeeNote(c)}</div>` : ''}</div>`).join('')}</div>${report && report.date ? `<span class="bill-modal-date">${esc(dateText(report.date))}</span>` : ''}</div></div>` : '';
    const facts = [];
    const fact = (k, v) => { if (v) facts.push(`<div class="bp-fact"><dt>${esc(k)}</dt><dd>${v}</dd></div>`); };
    fact('Introduced', esc(dateText(rec.introducedDate)));
    fact('Origin', esc(rec.originChamber || info.chamber));
    fact('Law', arr(rec.laws).map((l) => esc(lawText(l))).join(', '));
    fact('Updated', esc(dateText(rec.updateDate)));
    const detailsBlock = facts.length ? `<div class="bill-modal-section"><div class="bill-modal-section-label">DETAILS</div><dl class="bp-facts">${facts.join('')}</dl></div>` : '';
    const sums0 = sums[0];
    const summaryBlock = `<div class="bill-modal-body bp-summary-block" id="summary"><div class="bill-modal-section-label">SUMMARY (AUTHORED BY CRS)</div>${sums0 ? `<div class="bp-summary-meta">${esc(sums0.actionDesc || 'Summary')}${sums0.actionDate ? `, ${esc(dateText(sums0.actionDate))}` : ''}${sums0.updateDate ? ` · updated ${esc(dateText(sums0.updateDate))}` : ''}</div><div class="bill-modal-summary-scroll"><div class="bill-modal-summary">${cleanHtml(sums0.text)}</div></div>` : '<p class="bill-modal-summary">The Congressional Research Service has not written a summary of this bill yet.</p>'}</div>`;
    const base = addr(ref.congress, type, ref.number);
    const newestText = versionsFor(rec)[0];
    const cbo0 = arr(rec.cboCostEstimates)[0];
    const xmlUrl = `https://www.govinfo.gov/bulkdata/BILLSTATUS/${ref.congress}/${type}/BILLSTATUS-${ref.congress}${type}${ref.number}.xml`;
    const L = (opts && opts.links) || {};
    const resources = [
      arr(rec.textVersions).length ? `<a class="bill-modal-link rule" href="${base}/text${newestText ? '/' + esc(newestText) : ''}">Read the Bill Text</a>` : '',
      reportLink.url ? `<a class="bill-modal-link ext rule" href="${esc(reportLink.url)}" target="_blank" rel="noopener" title="Committee Report">View Committee Report</a>` : '',
      L.sapUrl ? `<a class="bill-modal-link ext rule" href="${esc(L.sapUrl)}" target="_blank" rel="noopener">View White House Memo</a>` : '',
      cbo0 && cbo0.url ? `<a class="bill-modal-link ext rule" href="${esc(cbo0.url)}" target="_blank" rel="noopener">View CBO Cost Estimate</a>` : '',
      `<a class="bill-modal-link ext rule" href="https://www.congress.gov/bill/${ref.congress}${ordinal(ref.congress).replace(/^\d+/, '')}-congress/${info.cg}/${ref.number}" target="_blank" rel="noopener">View on Congress.gov</a>`,
      L.ruleUrl ? `<a class="bill-modal-link ext rule" href="${esc(L.ruleUrl)}" target="_blank" rel="noopener"${L.ruleTitle ? ` title="${esc(L.ruleTitle)}"` : ''}>View Federal Register Rule</a>` : '',
      `<a class="bill-modal-link ext rule" href="${xmlUrl}" target="_blank" rel="noopener">View from GPO</a>`,
      '<button class="bill-modal-link bill-copy-link" id="bill-copy-link" type="button" aria-label="Copy link to this bill"><svg class="bill-copy-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.31" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg><span class="bill-copy-text">Copy link</span></button>',
    ].join('');
    const foot = `<div class="bill-modal-foot">${la.text ? `<div class="bill-modal-section" style="margin-bottom:12px;"><div class="bill-modal-section-label">LATEST ACTION</div><div class="bill-modal-action bill-modal-action-row"><span class="bill-modal-action-text" title="${esc(la.text)}">${esc(la.text)}</span><span class="bill-modal-date">${esc(stamp(la.actionDate, la.actionTime))}</span></div></div>` : ''}<div class="bill-modal-section"><div class="bill-modal-section-label">RESOURCES</div><div class="bill-doc-links">${resources}</div></div></div>`;
    const head = `<div class="bp-top"><div class="bp-eyebrow">${esc(ordinal(ref.congress))} Congress · ${esc(info.kind)}</div><span class="bp-source">Source: <a class="ext" href="https://www.govinfo.gov/bulkdata/BILLSTATUS" target="_blank" rel="noopener">GovInfo</a>${opts && opts.live ? ' and <a class="ext" href="https://www.congress.gov" target="_blank" rel="noopener">Congress.gov</a>' : ''}${rec.updateDate ? `, updated ${esc(dateText(rec.updateDate))}` : ''}</span></div>
<div class="bp-card bp-overview" id="overview" data-toc="Overview"><div class="bill-modal-top"><div class="bill-modal-header"><span class="bill-modal-id">${esc(id)}</span>${policy ? `<span class="bill-modal-badge policy">${esc(policy)}</span>` : ''}<span class="bill-modal-badge ${st.cls}">${esc(st.text)}</span></div><h1 class="bill-modal-title">${esc(title)}</h1>${official && official !== title ? `<p class="bp-official">${esc(official)}</p>` : ''}</div><div class="bill-modal-sections">${sponsorBlock}${supportBlock}${committeeBlock}${detailsBlock}</div>${summaryBlock}${foot}</div>`;

    // ── sections ──
    const out = [];
    // earlier versions of the summary (the newest is in the card above)
    if (sums.length > 1) {
      const one = (x) => `<div class="bp-summary is-older"><div class="bp-summary-meta">${esc(x.actionDesc || 'Summary')}${x.actionDate ? `, ${esc(dateText(x.actionDate))}` : ''}${x.updateDate ? ` · updated ${esc(dateText(x.updateDate))}` : ''}</div>${cleanHtml(x.text)}</div>`;
      out.push(section('summaries', 'Earlier summaries', num(sums.length - 1), sums.slice(1).map(one).join(''), false));
    }

    // actions
    if (acts.length) {
      const rows = acts.map((a) => {
        const vs = arr(a.recordedVotes).map((v) => link(v.url || '#', `${v.chamber ? v.chamber + ' ' : ''}roll call ${v.rollNumber || ''}`.trim())).join(' ');
        const cm = arr(a.committees).map((c) => c.name).filter(Boolean);
        return `<li class="bp-action" data-key="${esc(`${a.actionDate || ''}-${a.actionTime || ''}-${esc(String(a.text || '').slice(0, 24))}`)}" data-kinds="${kindsOf(a).join(' ')}"><span class="bp-date">${esc(stamp(a.actionDate, a.actionTime))}</span><div class="bp-action-main"><span class="bp-action-text">${esc(a.text)}</span>${kindsOf(a).filter((k) => k !== 'other').map((k) => ` ${pill(KIND_LABEL[k] || k)}`).join('')}${arr(a.calendarNumber).map((c) => ` <span class="bp-loc">calendar ${esc(typeof c === 'string' ? c : [c.calendar, c.number].filter(Boolean).join(' no. '))}</span>`).join('')}${cm.length ? `<div class="bp-action-sub">${cm.map(esc).join(', ')}</div>` : ''}${vs ? `<div class="bp-action-sub">${vs}</div>` : ''}</div></li>`;
      }).join('');
      const present = Object.keys(KIND_LABEL).filter((k) => acts.some((a) => kindsOf(a).includes(k)));
      const bar = present.length > 1 ? `<div class="bills-sort-switcher bp-filter" data-action-filter><button type="button" class="bills-sort-btn active" data-filter="all">All</button>${present.map((k) => `<button type="button" class="bills-sort-btn" data-filter="${k}">${KIND_LABEL[k]}</button>`).join('')}</div>` : '';
      const steps = stepsOf(rec, type, acts);
      const track = `<ol class="bp-steps" aria-label="Progress">${steps.map((x) => `<li class="bp-step ${x.state}"><span class="bp-step-dot" aria-hidden="true"></span><span class="bp-step-label">${esc(x.label)}</span>${x.date ? `<span class="bp-step-date">${esc(dateText(x.date))}</span>` : ''}</li>`).join('')}</ol>`;
      out.push(section('actions', 'Actions', num(acts.length), `${track}${bar}<ol class="bp-actions" data-clamp>${rows}</ol>`, true));
    }
    if (votes.length) out.push(section('votes', 'Recorded votes', num(votes.length), `<ul class="bp-list">${votes.map((v) => `<li><span class="bp-date">${esc(dateText(v.date || v.on.actionDate))}</span> ${esc(v.chamber || '')} roll call ${esc(v.rollNumber || '')}${v.sessionNumber ? ` <span class="bp-loc">session ${esc(v.sessionNumber)}</span>` : ''} ${v.url ? link(v.url, 'Read the vote') : ''}<div class="bp-action-sub">${esc(v.on.text)}</div></li>`).join('')}</ul>`, false));

    // cosponsors: a table, everything left aligned but the date they joined
    if (cos.length) {
      const one = (c) => {
        const letter = c.party === 'R' ? 'R' : c.party === 'D' ? 'D' : 'I', orig = /^true$/i.test(c.isOriginalCosponsor || '');
        return `<li class="bp-cos${c.sponsorshipWithdrawnDate ? ' is-withdrawn' : ''}"${openable(c) ? ` data-open-member="${esc(c.bioguideId)}"${cg}` : ''}><div class="absentee-photo-wrap bp-cos-photo"><div class="absentee-photo-placeholder">${PLACEHOLDER}</div>${photoOf(c) ? `<img class="absentee-photo" src="${esc(photoOf(c))}" alt="" loading="lazy" data-img="fade">` : ''}</div><span class="bp-cos-who"><span class="bp-cos-name"><span class="absentee-name">${esc(nameOf(c))}</span>${orig ? ' <span class="bp-loc">Original</span>' : ''}</span><span class="bp-cos-id"><span class="absentee-party-tag ${party(c.party)}">${letter}</span> <span class="absentee-state">${esc(locOf(c))}</span></span></span><span class="bp-cos-date">${c.sponsorshipDate ? esc(dateText(c.sponsorshipDate)) : ''}${c.sponsorshipWithdrawnDate ? `<span class="bp-loc"> · withdrew ${esc(dateText(c.sponsorshipWithdrawnDate))}</span>` : ''}</span></li>`;
      };
      const rows = cos.slice().sort((a, b) => String(a.sponsorshipDate || '').localeCompare(String(b.sponsorshipDate || ''))).map(one).join('');
      out.push(section('cosponsors', 'Cosponsors', num(cos.length), `<div class="bp-cos-head"><span></span><span>Member</span><span class="bp-cos-date">Joined</span></div><ul class="bp-rows bp-cos-list">${rows}</ul>`, false));
    }

    // amendments
    const amdts = arr(rec.amendments);
    if (amdts.length) out.push(section('amendments', 'Amendments', num(amdts.length), `<ul class="bp-rows">${amdts.map((a) => { const la2 = a.latestAction || {}; const sp = arr(a.sponsors)[0]; const meta = [a.chamber, a.submittedDate && `submitted ${dateText(a.submittedDate)}`].filter(Boolean).join(' · '); return `<li class="bp-row"><span class="bp-committee-name">${esc([a.type, a.number].filter(Boolean).join(' '))}</span> ${meta ? `<span class="bp-loc">${esc(meta)}</span>` : ''}${sp ? ` ${person(sp)}` : ''}${a.description || a.purpose ? `<div class="bp-action-sub">${esc(a.purpose || a.description)}</div>` : ''}${la2.text ? `<span class="bp-row-meta">${esc(dateText(la2.actionDate))} ${esc(la2.text)}</span>` : ''}</li>`; }).join('')}</ul>`, false));

    // related bills
    const related = arr(rec.relatedBills);
    if (related.length) out.push(section('related', 'Related bills', num(related.length), `<ul class="bp-actions">${related.map((r) => { const t = String(r.type || '').toLowerCase().replace(/[^a-z]/g, ''); const ok = TYPES[t] && r.number; const rel = arr(r.relationshipDetails).map((d) => [d.type, d.identifiedBy && `identified by ${d.identifiedBy}`].filter(Boolean).join(' ')).join('; '); const lt = r.latestAction && r.latestAction.text; return `<li class="bp-action"><span class="bp-rel-id">${ok ? `<a href="${addr(r.congress || ref.congress, t, r.number)}">${esc(idText(t, r.number))}</a>` : esc(`${r.type || ''} ${r.number || ''}`)}${r.congress && Number(r.congress) !== Number(ref.congress) ? `<span class="bp-loc">${esc(ordinal(Number(r.congress)))} Congress</span>` : ''}</span><div class="bp-action-main">${r.title ? `<span class="bp-action-text">${esc(r.title)}</span>` : ''}${rel ? `<div class="bp-action-sub">${pill(rel)}</div>` : ''}${lt ? `<div class="bp-action-sub"><span class="bp-loc">${esc(dateText(r.latestAction.actionDate))}</span> ${esc(lt)}</div>` : ''}</div></li>`; }).join('')}</ul>`, false));

    // subjects
    const subjects = arr(rec.subjects && rec.subjects.legislativeSubjects);
    if (subjects.length || policy) out.push(section('subjects', 'Subjects', subjects.length ? num(subjects.length) : null, `${policy ? `<p class="bp-note">Policy area: ${pill(policy, 'policy')}</p>` : ''}<div class="bp-pills">${subjects.map((s) => pill(typeof s === 'string' ? s : s.name)).join(' ')}</div>`, false));

    // titles
    if (titles.length) out.push(section('titles', 'Titles', num(titles.length), `<ul class="bp-rows">${titles.map((t) => `<li class="bp-row"><span class="bp-loc">${esc([t.titleType, t.chamberName && `(${t.chamberName})`, t.billTextVersionName && `as ${t.billTextVersionName}`].filter(Boolean).join(' '))}</span><div>${esc(t.title)}</div></li>`).join('')}</ul>`, false));

    // text
    const texts = arr(rec.textVersions);
    const textCode = (t) => { for (const f of arr(t.formats)) { const m = /BILLS-\d+[a-z]+\d+([a-z]+\d*)\.(?:htm|pdf|xml|txt)/i.exec(f.url || ''); if (m) return m[1].toLowerCase(); } return ''; };
    const fmt = (f) => f.type || ({ xml: 'XML', pdf: 'PDF', htm: 'Formatted Text', txt: 'Plain Text' }[(/\.([a-z]+)$/i.exec(f.url || '') || [])[1]] || 'Text');
    const btn = (href, label, ext) => `<a class="bill-modal-link${ext ? ' ext' : ''} rule" href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${esc(label)}</a>`;
    if (texts.length) out.push(section('text', 'Text', num(texts.length), `<ul class="bp-rows">${texts.map((t) => `<li class="bp-row"><span class="bp-committee-name">${esc(t.type || 'Text')}</span> <span class="bp-loc">${esc(dateText(t.date))}</span><div class="bill-doc-links bp-text-links">${textCode(t) ? btn(`${addr(ref.congress, type, ref.number)}/text/${textCode(t)}`, 'Read on this site', false) : ''}${arr(t.formats).map((f) => btn(f.url, fmt(f), true)).join('')}</div></li>`).join('')}</ul>`, false));

    // reports, cost estimates, notes, law, authority
    const reports = arr(rec.committeeReports);
    if (reports.length) out.push(section('reports', 'Committee reports', num(reports.length), `<ul class="bp-rows">${reports.map((r) => `<li class="bp-row">${esc(r.citation || plainText(JSON.stringify(r)))}</li>`).join('')}</ul>`, false));
    const cbo = arr(rec.cboCostEstimates);
    if (cbo.length) out.push(section('cbo', 'CBO cost estimates', num(cbo.length), `<ul class="bp-rows">${cbo.map((c) => `<li class="bp-row">${c.url ? link(c.url, c.title || 'Cost estimate') : esc(c.title || '')} <span class="bp-loc">${esc(dateText(c.pubDate))}</span>${c.description ? `<div class="bp-action-sub">${esc(plainText(c.description))}</div>` : ''}</li>`).join('')}</ul>`, false));
    const notes = arr(rec.notes);
    if (notes.length) out.push(section('notes', 'Notes', num(notes.length), `<ul class="bp-rows">${notes.map((n) => `<li class="bp-row">${esc(typeof n === 'string' ? n : n.text || plainText(JSON.stringify(n)))}</li>`).join('')}</ul>`, false));
    if (rec.constitutionalAuthorityStatementText) out.push(section('authority', 'Constitutional authority statement', null, authority(rec.constitutionalAuthorityStatementText), false));

    // anything the file holds that nothing above read
    const KNOWN = new Set(['legislationUrl', 'number', 'type', 'congress', 'originChamber', 'originChamberCode', 'introducedDate', 'updateDate', 'constitutionalAuthorityStatementText', 'sponsors', 'cosponsors', 'committees', 'actions', 'latestAction', 'laws', 'amendments', 'relatedBills', 'subjects', 'policyArea', 'summaries', 'titles', 'title', 'textVersions', 'committeeReports', 'cboCostEstimates', 'notes']);
    const extra = Object.keys(rec).filter((k) => !KNOWN.has(k));
    if (extra.length) out.push(section('other', 'Other fields', num(extra.length), `<dl class="bp-facts">${extra.map((k) => `<div class="bp-fact"><dt>${esc(k)}</dt><dd>${esc(typeof rec[k] === 'string' ? rec[k] : JSON.stringify(rec[k]))}</dd></div>`).join('')}</dl>`, false));

    // a section with nothing in it still says so ("None"), rather than leaving the reader to wonder whether it is missing: the list is kept in its own order
    const WANT = [['summaries', 'Earlier summaries', 0], ['actions', 'Actions', 1], ['votes', 'Recorded votes', 1], ['cosponsors', 'Cosponsors', 1], ['amendments', 'Amendments', 1], ['related', 'Related bills', 1], ['subjects', 'Subjects', 1], ['titles', 'Titles', 1], ['text', 'Text', 1], ['reports', 'Committee reports', 1], ['cbo', 'CBO cost estimates', 1], ['notes', 'Notes', 1], ['authority', 'Constitutional authority statement', 1], ['other', 'Other fields', 0]];
    const byId = {};
    for (const h of out) { const m = /^<details class="bp-section" id="([^"]+)"/.exec(h); if (m) byId[m[1]] = h; }
    out.length = 0;
    for (const [sid, stitle, always] of WANT) { if (byId[sid]) out.push(byId[sid]); else if (always) out.push(section(sid, stitle, '0', '<p class="bp-empty">None</p>', false)); }
    const sourceLine = '';

    const blurb = [sponsor ? `Sponsor: ${personText(sponsor)}` : '', rec.introducedDate ? `Introduced ${dateText(rec.introducedDate)}` : '', la.text ? `Latest: ${la.text}` : '', sums[0] ? plainText(sums[0].text).replace(/^.*?—[^.]*\.\s*/, '') : ''].filter(Boolean).join('. ');
    const description = (blurb.length > 280 ? blurb.slice(0, 277).replace(/\s+\S*$/, '') + '…' : blurb) || `${id}, ${title}`;
    return { title: `${id}—${title}`.slice(0, 140), description, canonical, html: `<article class="bp">${head}<div class="bp-sections bp-card">${out.join('')}</div>${sourceLine}</article>` };
  }

  function notFound(ref) {
    const id = ref && TYPES[ref.type] ? idText(ref.type, ref.number) : 'That bill';
    return { title: 'Bill not found', description: 'No bill by that number in the data.', html: `<article class="bp"><div class="bp-top"><div class="bp-eyebrow">Not found</div></div><h1 class="bp-title">${esc(id)} is not in the data</h1><p class="bp-note">The bulk data has no bill by that number${ref && ref.congress ? ` in the ${esc(ordinal(ref.congress))} Congress` : ''}. It may not be introduced yet, or the number may be mistyped. <a href="/">Back to the board</a>.</p></article>` };
  }

  // the page that carries one version of the bill's text: its versions as pills, the downloads, and the text (lib/bill-text-render.js draws it)
  function renderText(rec, ref, t, versions, code) {
    const info = TYPES[ref.type] || { label: ref.type.toUpperCase() }, id = idText(ref.type, ref.number);
    const titles = arr(rec && rec.titles);
    const title = (titles.find((x) => /display title/i.test(x.titleType || '')) || {}).title || (rec && rec.title) || id;
    const cur = versions.find((v) => v.code === code) || { code, type: String(code).toUpperCase(), formats: [] };
    const pkg = `BILLS-${ref.congress}${ref.type}${ref.number}${code}`;
    const pills = versions.map((v) => `<a class="bp-pill bp-version${v.code === code ? ' is-current' : ''}" href="${addr(ref.congress, ref.type, ref.number)}/text/${esc(v.code)}"${v.code === code ? ' aria-current="page"' : ''}>${esc(v.type)}${v.date ? ` <span class="bp-loc">${esc(dateText(v.date))}</span>` : ''}</a>`).join(' ');
    const pageTitle = `${id}—${title}: ${cur.type}`.slice(0, 140);
    const html = `<article class="bp bt-page"><div class="bp-top"><div class="bp-eyebrow">${esc(ordinal(ref.congress))} Congress · ${esc(info.kind || '')} · Text</div><a class="bp-source ext" href="https://www.govinfo.gov/content/pkg/${esc(pkg)}/pdf/${esc(pkg)}.pdf" target="_blank" rel="noopener">PDF</a> <a class="bp-source ext" href="https://www.govinfo.gov/content/pkg/${esc(pkg)}/xml/${esc(pkg)}.xml" target="_blank" rel="noopener">XML</a></div>
<h1 class="bp-title"><a class="bp-id" href="${addr(ref.congress, ref.type, ref.number)}">${esc(id)}</a>—${esc(title)}</h1>
<p class="bp-official">${esc(cur.type)}${cur.date ? `, ${esc(dateText(cur.date))}` : ''}. <a href="${addr(ref.congress, ref.type, ref.number)}">Back to the bill page</a></p>
<div class="bp-versions">${pills}</div>
<div class="bt" id="bt-text" data-toc="The text">${t ? t.html : '<p class="bp-note">The text of this version could not be read just now. The PDF link above has it.</p>'}</div></article>`;
    return { title: pageTitle, description: `The text of ${id}, ${title}, as ${cur.type}.`, canonical: `https://house-floor.evanhollander.org${addr(ref.congress, ref.type, ref.number)}/text/${code}`, html };
  }

  const api = { applyLive, renderText, render, notFound, parsePath, chunkOf, fileName, addr, idText, dateText, timeText, cleanHtml, TYPES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BillPage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
