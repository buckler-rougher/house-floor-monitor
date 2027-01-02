// What the redline page (house-rules-redline.html) calls the resolution it shows: a draft, a resolution the House has not yet agreed to, one it agreed to, or one it rejected. The Worker (/api/rules-redline-status)
// finds the 120th Congress's rules resolution on Congress.gov, reads its latest action, and, once there is a text, compares it with the draft the redline was made from; this file is the part that is
// pure, so it can be tested: telling which resolution it is, reading its action, comparing texts, and the page's words for each state. The page keeps the wording it was built with (a draft) until the
// Worker answers, and whenever the lookup fails or says nothing useful.
(function (root) {
  'use strict';

  const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9$]/g, '');
  const TITLE = squash('Adopting the Rules of the House of Representatives for the One Hundred Twentieth Congress');

  // the 120th Congress's rules resolution among a list of its House simple resolutions (Congress.gov's /bill/120/hres)
  function findResolution(list) {
    const hit = (list || []).filter((b) => b && squash(b.title).startsWith(TITLE));
    hit.sort((a, b) => Number(a.number) - Number(b.number));
    return hit[0] || null;   // the lowest number: H.Res. 5 is the one the House takes up on opening day, and a later one would be a different resolution
  }

  // the resolution's actions (Congress.gov's /bill/120/hres/N/actions, as [{ actionDate, text }]) into { state, date }: 'agreed', 'failed' or 'introduced'. The LAST action is usually "Motion to reconsider laid
  // on the table" after the vote, so the vote is looked for in all of them; anything not recognized reads as 'introduced' (the safe reading: not yet the House's rules).
  function classify(actions) {
    const list = (actions || []).map((a) => ({ text: String((a && a.text) || ''), date: (a && a.actionDate) || '' }));
    const agreed = list.find((a) => /on agreeing to the resolution\b.*\bagreed to\b|\bagreed to (by|in) (the )?(yeas and nays|voice vote|unanimous consent|house)|resolution agreed to in house|passed\/agreed to in house/i.test(a.text) && !/\bnot agreed to\b|\bfailed\b/i.test(a.text) && !/motion to reconsider|motion to table/i.test(a.text));
    if (agreed) return { state: 'agreed', date: agreed.date };
    const failed = list.find((a) => /on agreeing to the resolution\b.*\b(failed|not agreed to|rejected)\b|resolution (rejected|failed)|\bmotion to table\b.*\bagreed to\b/i.test(a.text));
    if (failed) return { state: 'failed', date: failed.date };
    return { state: 'introduced', date: '' };
  }

  // does a text look like the draft? every quoted passage of the draft's section 2 is in it, and it is about as long
  function compare(text, draft) {
    const s = squash(text);
    if (s.length < 1000 || !draft || !draft.passages || !draft.passages.length) return null;   // no text to compare: unknown
    const found = draft.passages.filter((p) => s.includes(p)).length;
    const ratio = s.length / draft.draftLen;
    return { found, total: draft.passages.length, ratio, same: found === draft.passages.length && ratio > 0.93 && ratio < 1.07 };
  }

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const dateText = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? `${m[3]} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : ''; };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // The page's words for a status { state, number, date, url, same }. `draftDate` is the draft's date, ISO. Returns { eyebrow, pill, lede, meta, source } (lede is HTML).
  function wording(st, draftDate) {
    const s = st || { state: 'draft' };
    const num = s.number ? `H.Res. ${esc(s.number)}` : 'the resolution';
    const link = s.url ? ` <a href="${esc(s.url)}" target="_blank" rel="noopener">Read it on Congress.gov</a>.` : '';
    const drafted = dateText(draftDate);
    if (s.state === 'introduced') return {
      eyebrow: '119th Congress to 120th Congress resolution', pill: '120th draft', meta: `Draft dated <b>${esc(drafted)}</b>`, source: 'Draft resolution (House Democrats)',
      lede: `<p>The 120th Congress's rules resolution has been introduced as ${num}${s.date ? ` (${esc(dateText(s.date))})` : ''}; the House has not yet agreed to it. The changes below are from the draft dated ${esc(drafted)}${s.same === false ? ', and the introduced text differs from that draft, so they may not match it' : s.same === true ? ', and the introduced text appears to match it' : ''}. Section 2 amends the standing rules; those changes are shown against the 119th Congress's rules, word for word from the draft. The draft's separate orders (sections 3 to 5) are not rules text and are not shown.${link}</p>` };
    if (s.state === 'agreed' && s.same === true) return {
      eyebrow: '119th Congress to 120th Congress', pill: '120th rules', meta: `Agreed to <b>${esc(dateText(s.date))}</b>`, source: 'Draft resolution (House Democrats)',
      lede: `<p>The House agreed to ${num} on ${esc(dateText(s.date))}. Its text appears to match the draft this redline was made from (dated ${esc(drafted)}), so the changes below are the changes to the rules for the 120th Congress. Section 2 amends the standing rules; the draft's separate orders (sections 3 to 5) are not rules text and are not shown.${link}</p>` };
    if (s.state === 'agreed') return {
      eyebrow: '119th Congress to 120th Congress draft', pill: '120th draft', meta: `Draft dated <b>${esc(drafted)}</b>`, source: 'Draft resolution (House Democrats)',
      lede: `<p><b>This page shows the draft, not the rules the House adopted.</b> The House agreed to ${num} on ${esc(dateText(s.date))}, and ${s.same === false ? 'its text differs from' : 'its text could not be compared with'} the draft dated ${esc(drafted)} that this redline was made from. Use the adopted text for the rules themselves.${link}</p>` };
    if (s.state === 'failed') return {
      eyebrow: '119th Congress to 120th Congress draft', pill: '120th draft', meta: `Draft dated <b>${esc(drafted)}</b>`, source: 'Draft resolution (House Democrats)',
      lede: `<p><b>The House did not agree to ${num}.</b> The changes below are from the draft dated ${esc(drafted)}; they are not in effect.${link}</p>` };
    return null;   // 'draft': the page as built
  }

  // in the browser: ask the Worker, and re-word the page. Any failure leaves the page as built.
  function run(doc) {
    const page = doc.querySelector('.rl-page'); if (!page || typeof fetch !== 'function') return;
    const draftDate = page.dataset.draftDate || '';
    fetch('https://api.evanhollander.org/house-floor/api/rules-redline-status', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((st) => {
      const w = wording(st, draftDate); if (!w) return;
      const set = (sel, html) => { const e = doc.querySelector(sel); if (e && html != null) e.innerHTML = html; };
      set('[data-rl="eyebrow"]', esc(w.eyebrow)); set('[data-rl="meta"]', w.meta); set('[data-rl="lede"]', w.lede); set('[data-rl="source"]', esc(w.source));
      const pill = doc.querySelector('[data-rl="pill"]'); if (pill) pill.textContent = w.pill;
      page.dataset.status = st.state + (st.same === true ? '-same' : st.same === false ? '-differs' : '');
    }).catch(() => {});
  }
  if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => run(document)); else run(document); }

  const api = { squash, findResolution, classify, compare, wording, dateText };
  root.RulesRedlineStatus = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
