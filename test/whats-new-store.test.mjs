// lib/whats-new-store.mjs and the days rule in lib/whats-new.js: what the admin page may save, and when an entry disappears.
import assert from 'assert';
import { createRequire } from 'module';
import { cleanEntries } from '../lib/whats-new-store.mjs';
const W = createRequire(import.meta.url)('../lib/whats-new.js');
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const base = { title: 'A thing', text: 'It does a thing.', date: '2026-12-08', boards: ['house'] };

ok('a good entry is kept, with an id and null days', () => {
  const { entries } = cleanEntries([base]);
  assert.deepStrictEqual(entries, [{ id: '2026-12-08-a-thing', date: '2026-12-08', title: 'A thing', text: 'It does a thing.', boards: ['house'], days: null }]);
});
ok('a link is a page of this site or an https address, with words to show', () => {
  const good = cleanEntries([{ ...base, link: { href: '/house-rules-redline', label: 'See the redline' } }]).entries[0];
  assert.deepStrictEqual(good.link, { href: '/house-rules-redline', label: 'See the redline' });
  assert.strictEqual(cleanEntries([{ ...base, link: { href: 'https://example.org/a?b=1', label: 'Read it' } }]).entries[0].link.href, 'https://example.org/a?b=1');
  assert.strictEqual(cleanEntries([{ ...base, link: { href: '', label: '' } }]).entries[0].link, undefined);
  for (const bad of [{ href: 'javascript:alert(1)', label: 'x' }, { href: '//evil.example', label: 'x' }, { href: 'http://example.org', label: 'x' }, { href: '/ok', label: '' }, { href: '/ok', label: 'y'.repeat(41) }, { href: '', label: 'only words' }]) assert(cleanEntries([{ ...base, link: bad }]).error, JSON.stringify(bad));
});
ok('days are a whole number from 1 to 365, or blank', () => {
  assert.strictEqual(cleanEntries([{ ...base, days: '5' }]).entries[0].days, 5);
  assert.strictEqual(cleanEntries([{ ...base, days: '' }]).entries[0].days, null);
  for (const d of [0, 1.5, 400, 'x']) assert(cleanEntries([{ ...base, days: d }]).error, String(d));
});
ok('title, text, date, and site are required and bounded', () => {
  assert(cleanEntries([{ ...base, title: '' }]).error);
  assert(cleanEntries([{ ...base, text: 'x'.repeat(241) }]).error);
  assert(cleanEntries([{ ...base, date: '12/8/2026' }]).error);
  assert(cleanEntries([{ ...base, boards: [] }]).error);
  assert(cleanEntries('nope').error);
});
ok('angle brackets are dropped, the list is newest first, and a repeated id is made unique', () => {
  const r = cleanEntries([{ ...base, title: 'Old', date: '2026-01-01' }, { ...base, title: '<b>New</b>' }, { ...base, title: 'Old', date: '2026-01-01' }]).entries;
  assert.deepStrictEqual(r.map((e) => e.title), ['bNew/b', 'Old', 'Old']);
  assert.strictEqual(new Set(r.map((e) => e.id)).size, 3);
});
ok('the banner and dot window follows the entry\'s days (5 when blank)', () => {
  const E = [{ id: 'x', date: '2026-12-08', title: 'X', text: 'x', boards: ['house'], days: 2 }];
  const a = { board: 'house', seen: 'old', dismissed: null, now: Date.parse('2026-12-09T15:00:00Z'), entries: E };
  assert(W.decide({ ...a, sessionsSince: 2 }).showBanner && !W.decide({ ...a, sessionsSince: 3 }).showBanner);
  const D = [{ ...E[0], days: null }];
  assert(W.decide({ ...a, entries: D, sessionsSince: 5 }).showBanner && !W.decide({ ...a, entries: D, sessionsSince: 6 }).showBanner);
});
console.log(`\n${n} passed`);
