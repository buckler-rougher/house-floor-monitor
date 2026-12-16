// The committee marks kept by hand on the admin page (/admin), in one KV key: the monogram, color and logo of a committee, and the names it used to go by.
//   key      the committee's name as lib/committees.js's committeeKey() reduces it ("education and workforce"); what a bill's committee is matched on
//   name     the name as shown on the admin page (the site shows the name Congress.gov gives)
//   names    other names to match, so a renamed committee keeps its mark ("education and workforce" while Congress.gov still says it)
//   chamber  'House', 'Senate', or '' for either (both chambers have a Judiciary)
//   abbr     the monogram, one to three letters
//   color    #rrggbb
//   logo     null, or the ten-character hash of the image the Worker saved (GET /api/committee-logo/<id>?v=<hash>)
// A saved entry takes the place of the built-in mark for the same committee. `cleanMarks` checks a whole list and returns { entries } or { error }; it is the only way anything gets into the key.
export const CHAMBERS = ['', 'House', 'Senate'];

const plain = (s, n) => String(s || '').replace(/[<>"]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
// the id a logo is kept under, and served at
export const logoId = (key, chamber) => `${String(key).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50)}${chamber ? '-' + chamber.toLowerCase() : ''}`;

export function cleanMarks(list) {
  if (!Array.isArray(list)) return { error: 'send a list of marks' };
  if (list.length > 150) return { error: 'one hundred and fifty marks at most' };
  const out = [], seen = new Set();
  for (const raw of list) {
    const e = raw || {};
    const key = plain(e.key, 100).toLowerCase();
    const name = plain(e.name, 100);
    const chamber = CHAMBERS.includes(e.chamber) ? e.chamber : null;
    const abbr = plain(e.abbr, 3).toUpperCase();
    const color = String(e.color || '').toLowerCase();
    if (!key || !name) return { error: 'every mark needs a committee name' };
    if (chamber === null) return { error: `"${name}": the chamber must be House, Senate, or either` };
    if (!/^[A-Z0-9&]{1,3}$/.test(abbr)) return { error: `"${name}": the monogram is one to three letters` };
    if (!/^#[0-9a-f]{6}$/.test(color)) return { error: `"${name}": the color must look like #1d4ed8` };
    const names = [...new Set((Array.isArray(e.names) ? e.names : []).map((n) => plain(n, 100).toLowerCase()).filter((n) => n && n !== key))].slice(0, 8);
    const logo = e.logo == null || e.logo === '' ? null : String(e.logo);
    if (logo !== null && !/^[0-9a-f]{10}$/.test(logo)) return { error: `"${name}": the logo is not one this site saved` };
    const id = logoId(key, chamber);
    if (seen.has(id)) return { error: `"${name}" is listed twice` };
    seen.add(id);
    out.push({ id, key, name, chamber, abbr, color, names, logo });
  }
  return { entries: out };
}
