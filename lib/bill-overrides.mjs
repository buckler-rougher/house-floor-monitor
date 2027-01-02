// What the owner sets about a bill on the admin page (/admin), kept in one KV key as { 'HR1234': { hidden, status, place, title, rec, at }, ... }, keyed by the bill's normalized id
// (BillId.normalizeBillId: capitals, no periods or spaces).
//   hidden  the bill is left out of Bills This Week and out of Waiting for the floor
//   status  passed, failed, or postponed, on Bills This Week (a status and hidden replace each other)
//   place   where Waiting for the floor lists it: 'house:calendar', 'house:from', 'senate:calendar', 'senate:from', or 'off' (listed nowhere); the Worker applies it to the answer it gives
//   title   the title shown, in place of the one the sources give (Bills This Week and Waiting for the floor)
//   rec     the bill as Congress.gov shows it when `place` was set ({ t, n, ti, d, a }), so a bill the panel does not hold can still be placed
export const STATUSES = ['passed', 'failed', 'postponed'];
export const PLACES = ['house:calendar', 'house:from', 'senate:calendar', 'senate:from', 'off'];
export const FIELDS = ['hidden', 'status', 'place', 'title'];

// One change from the admin page, checked: { id, ...fields } to set them, { id, clear: true } to drop the whole entry, { id, clear: true, field } to drop one field, or { error }.
export function cleanBillOverride(body, normalize) {
  const b = body || {};
  const id = normalize(b.id);
  if (!/^(HR|HRES|HJRES|HCONRES|S|SRES|SJRES|SCONRES)\d{1,5}$/.test(id)) return { error: 'that is not a bill number (try H.R. 1234)' };
  if (b.action === 'clear') {
    if (b.field == null) return { id, clear: true };
    if (!FIELDS.includes(b.field)) return { error: 'field must be hidden, status, place, or title' };
    return { id, clear: true, field: b.field };
  }
  if (b.action !== 'set') return { error: 'action must be set or clear' };
  const out = { id };
  if (b.hidden === true) out.hidden = true;
  if (b.status != null) { if (!STATUSES.includes(b.status)) return { error: 'status must be passed, failed, or postponed' }; out.status = b.status; }
  if (b.place != null) { if (!PLACES.includes(b.place)) return { error: 'that is not a place on Waiting for the floor' }; out.place = b.place; }
  if (b.title != null) {
    const t = String(b.title).replace(/\s+/g, ' ').trim();
    if (!t) return { error: 'a title cannot be empty (clear it to go back to the sources’ title)' };
    out.title = t.slice(0, 160);
  }
  if (out.hidden && out.status) return { error: 'a bill is hidden or given a status, not both' };
  if (Object.keys(out).length === 1) return { error: 'choose hide, a status, a place, or a title' };
  return out;
}

// The entry after a change: hidden and status replace each other; place and title stand on their own. `rec` rides along with a place.
export function applyBillChange(entry, c, today, rec) {
  const e = { ...(entry || {}) };
  if (c.clear) { if (c.field) { delete e[c.field]; if (c.field === 'place') delete e.rec; } else return null; }
  else {
    if (c.hidden) { e.hidden = true; delete e.status; }
    if (c.status) { e.status = c.status; delete e.hidden; }
    if (c.place) { e.place = c.place; if (rec) e.rec = rec; else if (c.place === 'off') delete e.rec; }
    if (c.title) e.title = c.title;
    e.at = today;
  }
  return FIELDS.some((f) => e[f]) ? e : null;
}

// Waiting for the floor with the hand changes applied. `cols` is { calendar: [...], from: [...] } for `board`; each item { id: 'H.R. 12', ti, d, a, cal, tag }. Returns new columns.
export function applyPipelineOverrides(cols, board, map, normalize) {
  if (!map || !Object.keys(map).length) return cols;
  const out = { calendar: [], from: [] };
  const seen = new Set();
  for (const col of ['calendar', 'from']) {
    for (const b of cols[col] || []) {
      const k = normalize(b.id); seen.add(k);
      const o = map[k] || {};
      if (o.hidden) continue;
      if (o.place) { if (o.place === 'off' || o.place.split(':')[0] !== board) continue; out[o.place.split(':')[1]].push(withTitle(b, o)); continue; }
      out[col].push(withTitle(b, o));
    }
  }
  const NAMES = { HR: 'H.R.', S: 'S.', HJRES: 'H.J.Res.', SJRES: 'S.J.Res.' };
  for (const [k, o] of Object.entries(map)) {
    if (seen.has(k) || o.hidden || !o.place || o.place === 'off' || o.place.split(':')[0] !== board || !o.rec) continue;
    const [, col] = o.place.split(':');
    const house = o.rec.t === 'HR' || o.rec.t === 'HJRES';
    out[col].push(withTitle({ id: `${NAMES[o.rec.t] || o.rec.t} ${o.rec.n}`, ti: String(o.rec.ti || '').slice(0, 160), d: o.rec.d || null, a: String(o.rec.a || '').slice(0, 120), cal: null,
      tag: col === 'from' ? (house === (board === 'house') ? null : (house ? 'house-bill' : 'senate-bill')) : null, byHand: true }, o));
  }
  return out;
}
const withTitle = (b, o) => (o.title ? { ...b, ti: o.title } : b);

// The entries that still apply: bill numbers start over with each Congress, so a bill hidden, placed or retitled (`at`, the day it was set) before this Congress began was another bill's.
// `began` is the Congress's first day, "2027-01-03". An entry with no date is kept.
export function currentOnly(map, began) {
  return Object.fromEntries(Object.entries(map || {}).filter(([, e]) => !(e && typeof e.at === 'string' && e.at < began)));
}
