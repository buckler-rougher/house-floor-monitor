// The "What's new" list as kept by hand on the admin page (/admin), in one KV key. Each entry: { id, date, title, text, boards, days }.
//   date    YYYY-MM-DD: the day it appears (an entry dated in the future is held back until then)
//   days    how many legislative days after its date the banner and dot show at the top of the page; null means 5. The entry itself stays in the list.
//   boards  'house', 'senate', or both
//   link    optional: { href, label }, a page of this site ("/house-rules-redline") or an https address, with the words to show for it (40 characters at most)
// `cleanEntries` checks a whole list from the admin page and returns { entries } or { error }; it is the only way anything gets into the key.
export const BOARDS = ['house', 'senate'];

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export function cleanEntries(list) {
  if (!Array.isArray(list)) return { error: 'send a list of entries' };
  if (list.length > 60) return { error: 'sixty entries at most' };
  const out = [], seen = new Set();
  for (const raw of list) {
    const e = raw || {};
    const title = String(e.title || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
    const text = String(e.text || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
    const date = String(e.date || '');
    const boards = BOARDS.filter((b) => Array.isArray(e.boards) && e.boards.includes(b));
    if (!title || title.length > 80) return { error: 'every entry needs a title of 80 characters or fewer' };
    if (!text || text.length > 240) return { error: `"${title}": the text must be 1 to 240 characters` };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + 'T12:00:00Z'))) return { error: `"${title}": the date must be YYYY-MM-DD` };
    if (!boards.length) return { error: `"${title}": pick House, Senate, or both` };
    let days = null;
    if (e.days !== null && e.days !== undefined && e.days !== '') {
      days = Number(e.days);
      if (!Number.isInteger(days) || days < 1 || days > 365) return { error: `"${title}": days must be a whole number from 1 to 365, or blank` };
    }
    let link = null;
    if (e.link && (e.link.href || e.link.label)) {
      const href = String((e.link && e.link.href) || '').trim(), label = String((e.link && e.link.label) || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
      if (!/^(?:\/[A-Za-z0-9\-_./]*(?:[?#][A-Za-z0-9\-_./=&%]*)?|https:\/\/[^\s<>"'`]+)$/.test(href) || href.startsWith('//')) return { error: `"${title}": the link must be a page of this site (starting with /) or an https address` };
      if (!label || label.length > 40) return { error: `"${title}": a link needs words to show, 40 characters or fewer` };
      link = { href, label };
    }
    let id = String(e.id || '').replace(/[^a-z0-9-]/gi, '').slice(0, 80) || `${date}-${slug(title)}`;
    while (seen.has(id)) id += '-2';
    seen.add(id);
    out.push(link ? { id, date, title, text, boards, days, link } : { id, date, title, text, boards, days });
  }
  out.sort((a, b) => b.date.localeCompare(a.date));   // newest first, as the list reads
  return { entries: out };
}
