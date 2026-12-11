// A notice on a panel, set on the admin page (/admin): text under the panel's heading, as long as it needs. Kept in one KV key as { 'house:bills': { text, from?, to?, at } }, keyed by the site and the panel's id in the page.
// `from` and `to` are optional days (YYYY-MM-DD, Eastern, both inclusive): before `from` or after `to` the notice is not shown.
export const MAX_TEXT = 5000;   // not a limit anyone will meet: the box grows with the text, and this only keeps the one KV value from growing without end
export const KEY_RE = /^(house|senate):[a-z0-9-]{1,40}$/;

// One change from the admin page, checked: { key, text, from, to, at } to set it, { key, clear: true } to drop it, or { error }.
export function cleanPanelNotice(body, todayISO) {
  const b = body || {};
  const key = String(b.key || '');
  if (!KEY_RE.test(key)) return { error: 'that is not a panel' };
  if (b.action === 'clear') return { key, clear: true };
  if (b.action !== 'set') return { error: 'action must be set or clear' };
  const text = String(b.text || '').replace(/[<>]/g, '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) return { error: 'a notice needs some text' };
  if (text.length > MAX_TEXT) return { error: `a notice is ${MAX_TEXT} characters at most` };
  const day = (v) => { const s = String(v == null ? '' : v).trim(); return !s ? null : /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T12:00:00Z')) ? s : undefined; };
  const from = day(b.from), to = day(b.to);
  if (from === undefined || to === undefined) return { error: 'a start or end date must be YYYY-MM-DD, or blank' };
  if (from && to && to < from) return { error: 'the end date is before the start date' };
  return { key, text, from, to, at: todayISO };
}
