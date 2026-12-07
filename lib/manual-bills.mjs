// Measures on the House's schedule that the Majority Leader's weekly schedule does not list, added by hand (the Whip can name one the schedule leaves out).
//
// They are added on the admin page (/admin), which calls the Worker's /api/admin/schedule-additions, and kept in KV. Each entry belongs to ONE week, so it cannot linger:
// `week` is that week's Monday, `section` is 'rule' (considered pursuant to a rule), 'suspension', or 'may' (may be considered), `id` is the bill as the schedule prints it, and
// `title` is the official title (left blank when adding, it is looked up from Congress.gov). A measure the schedule does list is left as the schedule has it, so an entry that the Leader's site later catches up with does no harm.

export const SECTIONS = ['rule', 'suspension', 'may'];

// One entry from the admin page, checked: { entry } or { error }. `parseBillId` is the shared reader (lib/bill-id.js), passed in so this file stands alone.
export function cleanAddition(body, parseBillId) {
  const b = body || {};
  const section = String(b.section || '');
  const week = String(b.week || '');
  const title = String(b.title || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  const raw = String(b.id || '').trim();
  const parsed = raw && parseBillId(raw);
  if (!SECTIONS.includes(section)) return { error: 'section must be rule, suspension, or may' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || new Date(week + 'T00:00:00Z').getUTCDay() !== 1) return { error: 'week must be a Monday, as YYYY-MM-DD' };
  const squash = (s) => s.replace(/[\s.]/g, '').toLowerCase();
  if (!parsed || squash(parsed.display) !== squash(raw)) return { error: 'that is not a bill number (try H.R. 1234 or S. 4668)' };
  if (title.length > 300) return { error: 'a title is 300 characters at most' };   // blank is allowed here: the Worker looks it up from the bill number
  return { entry: { week, section, id: parsed.display, title } };
}

// The list with `entry` added (or replaced, for the same week, section, and bill), and entries for weeks long past dropped so the list stays small.
export function withAddition(list, entry, todayISO) {
  const cutoff = new Date(new Date(todayISO + 'T00:00:00Z').getTime() - 21 * 86400_000).toISOString().slice(0, 10);
  return [...(list || []).filter((m) => m && m.week >= cutoff && !(m.week === entry.week && m.section === entry.section && m.id === entry.id)), entry];
}

export function withoutAddition(list, entry) {
  return (list || []).filter((m) => m && !(m.week === entry.week && m.section === entry.section && m.id === entry.id));
}

// The schedule rows (the markup the Leader's page uses) for one week's and section's entries, minus any measure already listed. Fed to the same reader as the real rows, so a
// measure added by hand gets its status from the Clerk and its summary, sponsor, and committees from Congress.gov exactly as a listed one does.
export function manualRows(list, week, section, alreadyListed) {
  const plain = (s) => String(s || '').replace(/[<>]/g, '').trim();
  return (list || [])
    .filter((m) => m && m.week === week && m.section === section && plain(m.id) && plain(m.title) && !alreadyListed(plain(m.id)))
    .map((m) => `<tr class="floorItem"><td class="legisNum">${plain(m.id)}</td><td class="floorText">${plain(m.title)}</td></tr>`)
    .join('');
}
