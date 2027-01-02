// Is either chamber meeting today? Prints "true" or "false". Used by .github/workflows/pipeline-data.yml to refresh more often on session days.
// Nothing is typed in: the House Calendar is printed (a GovInfo package CCAL-<congress>hcal-<date>) for a day the House meets, and the Senate's floor schedule file names the day it is for. Any doubt answers true (a refresh costs nothing).
import './../lib/congress-clock.js';
const now = new Date();
const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);   // yyyy-mm-dd, New York's today
const congress = globalThis.CongressClock.congressAt(Date.now());
const UA = { headers: { 'User-Agent': 'house-floor-monitor session check' }, signal: AbortSignal.timeout(20_000) };
async function house() {
  const pkg = `CCAL-${congress}hcal-${ymd}`;
  const r = await fetch(`https://www.govinfo.gov/content/pkg/${pkg}/html/${pkg}-pt0.htm`, { ...UA, method: 'GET' });
  if (r.status >= 500) return true;
  return r.ok && /html/i.test(r.headers.get('Content-Type') || '');
}
async function senate() {
  const r = await fetch('https://www.senate.gov/legislative/schedule/floor_schedule.xml', UA);
  if (!r.ok) return true;
  const text = await r.text();
  const [y, m, d] = ymd.split('-').map(Number);
  const mon = ['January','February','March','April','May','June','July','August','September','October','November','December'][m - 1];
  return new RegExp(`${mon}\\s+0?${d},?\\s+${y}|${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}/${y}|${ymd}`, 'i').test(text);
}
const [h, s] = await Promise.all([house().catch(() => true), senate().catch(() => true)]);
console.log(h || s ? 'true' : 'false');
