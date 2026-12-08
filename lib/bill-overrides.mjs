// A bill on the weekly schedule that the owner hides, or whose status the owner sets, on the admin page (/admin). Kept in one KV key as { 'HR1234': { hidden: true } | { status: 'passed' }, ... },
// keyed by the bill's normalized id (BillId.normalizeBillId: capitals, no periods or spaces). Applied by the page (app.js `applyHandBillOverrides`) to the bills it draws.
export const STATUSES = ['passed', 'failed', 'postponed'];

// One change from the admin page, checked: { id, hidden, status } to set it, { id, clear: true } to drop it, or { error }.
export function cleanBillOverride(body, normalize) {
  const b = body || {};
  const id = normalize(b.id);
  if (!/^(HR|HRES|HJRES|HCONRES|S|SRES|SJRES|SCONRES)\d{1,5}$/.test(id)) return { error: 'that is not a bill number (try H.R. 1234)' };
  if (b.action === 'clear') return { id, clear: true };
  if (b.action !== 'set') return { error: 'action must be set or clear' };
  if (b.hidden === true) return { id, hidden: true };
  if (STATUSES.includes(b.status)) return { id, status: b.status };
  return { error: 'choose hide, passed, failed, or postponed' };
}
