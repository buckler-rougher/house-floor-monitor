// WHIP LABEL: what the board calls the whip whose notices it republishes (DomeWatch). Until the new Congress convenes it is the "Democratic Whip"; from 12 noon EST on 03 January 2027 it is the "Majority Leader".
// The switch happens on the page without a reload: the Worker's /api/whip-label answers the setting AND the server's own clock, the page works out how far its clock is off, and a timer fires at the exact moment (the page also asks again every minute, and when the tab comes back).
// The setting is kept on /admin (Whip label): Automatic (the date above), or forced to the old wording (the kill switch) or to the new one. A switch time typed there replaces the date, so the change can be tried on staging.
(function (root) {
  'use strict';
  const API = 'https://api.evanhollander.org/house-floor/api/whip-label';
  const SWITCH_AT = '2027-01-03T17:00:00Z';   // 12 noon EST
  const LABELS = {
    // after the switch the wording is the Majority Leader or the Majority Whip, as chosen on /admin (`title`; the Majority Leader unless set)
    leader:     { name: 'Majority Leader', short: 'Majority Leader', upper: 'MAJORITY LEADER', upperShort: 'MAJORITY LEADER' },
    whip:       { name: 'Majority Whip',   short: 'Majority Whip',   upper: 'MAJORITY WHIP',   upperShort: 'MAJORITY WHIP' },
    democratic: { name: 'Democratic Whip', short: 'Dem Whip', upper: 'DEMOCRATIC WHIP', upperShort: 'DEM WHIP' },
  };
  const MODES = ['auto', 'democratic', 'majority'];

  // Which wording is right at `nowMs` for a setting { mode, switchAt }. An unreadable setting means Automatic.
  function resolve(setting, nowMs) {
    const s = setting || {};
    if (s.mode === 'democratic') return 'democratic';
    if (s.mode === 'majority') return 'majority';
    const at = Date.parse(s.switchAt || SWITCH_AT);
    return nowMs >= (Number.isNaN(at) ? Date.parse(SWITCH_AT) : at) ? 'majority' : 'democratic';
  }
  // the entry of LABELS for a resolved state: 'majority' means whichever title /admin chose
  const keyOf = (w, setting) => (w === 'majority' ? (setting && setting.title === 'whip' ? 'whip' : 'leader') : w);
  const fill = (tpl, w, setting) => String(tpl).replace(/\{(name|short|upper|upperShort)\}/g, (_, k) => LABELS[keyOf(w, setting)][k]);

  const st = { setting: { mode: 'auto', switchAt: null, title: 'leader' }, offset: 0, which: null, timer: null, subs: [] };
  const now = () => Date.now() + st.offset;
  const current = () => st.which || resolve(st.setting, now());
  const get = (k) => LABELS[keyOf(current(), st.setting)][k];

  // Fill the page's static labels. data-whip="name|short|upper|upperShort" sets the text; data-whip-tpl="...{name}..." with data-whip-to="textContent|<attribute>" fills a sentence.
  function apply(scope) {
    if (typeof document === 'undefined') return;
    const w = current();
    (scope || document).querySelectorAll('[data-whip],[data-whip-tpl]').forEach((e) => {
      const text = e.dataset.whipTpl ? fill(e.dataset.whipTpl, w, st.setting) : LABELS[keyOf(w, st.setting)][e.dataset.whip];
      if (text == null) return;
      const to = e.dataset.whipTo || 'textContent';
      if (to === 'textContent') { if (e.textContent !== text) e.textContent = text; } else if (e.getAttribute(to) !== text) e.setAttribute(to, text);
    });
  }
  function refresh() {
    const w = resolve(st.setting, now()), k = keyOf(w, st.setting);
    if (w !== st.which || k !== st.key) { st.which = w; st.key = k; apply(); st.subs.forEach((f) => { try { f(w); } catch { /* one listener's trouble stays its own */ } }); }
    // a timer for the exact moment, when it is near (the minute poll covers the rest)
    clearTimeout(st.timer);
    if (st.setting.mode === 'auto') {
      const at = Date.parse(st.setting.switchAt || SWITCH_AT), wait = at - now();
      if (wait > 0 && wait < 3600e3) st.timer = setTimeout(refresh, wait + 20);
    }
  }
  function set(setting, serverNow, sentAt, gotAt) {
    if (setting && MODES.includes(setting.mode)) st.setting = { mode: setting.mode, switchAt: setting.switchAt || null, title: setting.title === 'whip' ? 'whip' : 'leader' };
    // the page's clock against the server's: the answer was made about halfway through the round trip
    if (Number.isFinite(serverNow) && Number.isFinite(sentAt) && Number.isFinite(gotAt)) st.offset = serverNow - (sentAt + gotAt) / 2;
    refresh();
  }
  async function load() {
    const sent = Date.now();
    try {
      const r = await fetch(API, { cache: 'no-store' });
      const j = r.ok ? await r.json() : null;
      if (j && j.mode) set(j, Number(j.now), sent, Date.now());
    } catch { /* keep what is shown; the clock still flips it on the date */ }
  }
  function init() {
    if (/^\/admin/.test(location.pathname)) return;
    apply(); refresh(); load();
    setInterval(load, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); load(); } });
  }
  root.WhipLabel = { resolve, fill, LABELS, SWITCH_AT, get, current, keyOf, apply, set, onChange: (f) => st.subs.push(f), _state: st };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.WhipLabel;
  if (typeof document !== 'undefined' && typeof location !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
