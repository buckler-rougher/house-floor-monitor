// A notice on a panel, set on the admin page (/admin): one line under the panel's heading. Kept in one KV key as { 'house:bills': { text, at }, 'senate:nominations': { ... } }, keyed by the site and the panel's id in the page.
export const KEY_RE = /^(house|senate):[a-z0-9-]{1,40}$/;

// One change from the admin page, checked: { key, text, at } to set it, { key, clear: true } to drop it, or { error }.
export function cleanPanelNotice(body, todayISO) {
  const b = body || {};
  const key = String(b.key || '');
  if (!KEY_RE.test(key)) return { error: 'that is not a panel' };
  if (b.action === 'clear') return { key, clear: true };
  if (b.action !== 'set') return { error: 'action must be set or clear' };
  const text = String(b.text || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  if (!text) return { error: 'a notice needs some text' };
  if (text.length > 240) return { error: 'a notice is 240 characters at most' };
  return { key, text, at: todayISO };
}
