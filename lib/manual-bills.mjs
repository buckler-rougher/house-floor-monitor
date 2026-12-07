// Measures on the House's schedule that the Majority Leader's weekly schedule does not list, added by hand (the Whip can name one the schedule leaves out).
//
// Add a line, merge it, and the next Bills This Week answer carries it (a minute or two after the deploy). Each entry belongs to ONE week, so it cannot linger: `week` is that
// week's Monday, `section` is 'rule' (considered pursuant to a rule), 'suspension', or 'may' (may be considered), `id` is the bill as the schedule would print it, and `title` is
// the official title. A measure the schedule does list is left as the schedule has it, so an entry that the Leader's site later catches up with does no harm.
//
//   { week: '2026-12-07', section: 'rule', id: 'S. 4668', title: 'Protect College Sports Act of 2026' },

export const MANUAL_BILLS = [
  { week: '2026-12-07', section: 'rule', id: 'S. 4668', title: 'Protect College Sports Act of 2026' },
];

// The schedule rows (the markup the Leader's page uses) for one week's and section's entries, minus any measure already listed. Fed to the same reader as the real rows, so a
// measure added by hand gets its status from the Clerk and its summary, sponsor, and committees from Congress.gov exactly as a listed one does.
export function manualRows(list, week, section, alreadyListed) {
  const plain = (s) => String(s || '').replace(/[<>]/g, '').trim();
  return (list || [])
    .filter((m) => m && m.week === week && m.section === section && plain(m.id) && plain(m.title) && !alreadyListed(plain(m.id)))
    .map((m) => `<tr class="floorItem"><td class="legisNum">${plain(m.id)}</td><td class="floorText">${plain(m.title)}</td></tr>`)
    .join('');
}
