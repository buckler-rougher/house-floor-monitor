// The whip label setting, as /admin may save it (see lib/whip-label.js): { mode, switchAt } in one KV key.
//   mode      'auto' (the switch date), 'democratic' (the old wording, forced: the kill switch) or 'majority' (the new wording, forced)
//   title     'leader' (Majority Leader, the default) or 'whip' (Majority Whip): the name shown once the majority wording applies
//   switchAt  optional moment (ISO, with a zone) that replaces 12 noon EST on 03 January 2027, so the change can be tried on staging; only used when mode is 'auto'
export const MODES = ['auto', 'democratic', 'majority'];
export const TITLES = ['leader', 'whip'];
export const DEFAULT_SETTING = { mode: 'auto', switchAt: null, title: 'leader' };

// What is kept for a saved or missing value: anything unreadable is the default, so a bad key can never leave the board without a name.
export function readSetting(raw) {
  let v = raw;
  if (typeof raw === 'string') { try { v = JSON.parse(raw); } catch { v = null; } }
  if (!v || typeof v !== 'object' || !MODES.includes(v.mode)) return { ...DEFAULT_SETTING };
  const at = typeof v.switchAt === 'string' && !Number.isNaN(Date.parse(v.switchAt)) ? v.switchAt : null;
  return { mode: v.mode, switchAt: at, title: v.title === 'whip' ? 'whip' : 'leader' };
}

// One change from the admin page, checked: { mode, switchAt, at } or { error }.
export function cleanWhipLabel(body, nowISO) {
  const b = body || {};
  if (!MODES.includes(b.mode)) return { error: 'mode must be auto, democratic, or majority' };
  let switchAt = null;
  if (b.switchAt != null && String(b.switchAt).trim() !== '') {
    const s = String(b.switchAt).trim();
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(s) || Number.isNaN(Date.parse(s))) return { error: 'the switch time must be a date and time with a zone, like 2027-01-03T12:00:00-05:00' };
    switchAt = new Date(s).toISOString();
  }
  const title = b.title == null ? 'leader' : b.title;
  if (!TITLES.includes(title)) return { error: 'title must be leader or whip' };
  return { mode: b.mode, switchAt, title, at: nowISO };
}
