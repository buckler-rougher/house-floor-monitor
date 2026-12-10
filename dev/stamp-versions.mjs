#!/usr/bin/env node
//
// Stamp every local script and stylesheet a page loads with a version taken from its own content:  <script src="app.js?v=3f9a1c07de">.
//
// WHY THIS EXISTS (10 December 2026): the ?v= was a hand-typed date. Three fixes to the Vote Series panel (PRs 107 to 109) were merged and deployed, but index.html still said
// app.js?v=20261209b, so every browser that had the old app.js kept using it and the reader saw no change. Nobody had been told to bump it, and nothing failed when it was forgotten.
// With a content hash the version CANNOT be forgotten: change the file and the stamp is wrong, test/asset-versions.test.mjs fails, and `node dev/stamp-versions.mjs` (run by dev/ship.sh) fixes it.
//
//   node dev/stamp-versions.mjs           rewrite the stamps in the pages and in the page generators (dev/*-page.mjs)
//   node dev/stamp-versions.mjs --check   change nothing; exit 1 and list what is stale
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Only real <script src> and <link href> tags. The few `document.write('<scr' + 'ipt src=...')` lines (fixture and replay modes, dev only) are left alone: stamping them would change an
// inline script, whose CSP hash would then need regenerating.
const REF = /(<(?:script|link)\b[^>]*?\b)(src|href)=(["'])((?!https?:|\/\/)[^"'?#]+\.(?:js|css))\?v=([^"']*)\3/g;

export const hashOf = (file) => createHash('sha256').update(readFileSync(join(root, file))).digest('hex').slice(0, 10);

// the files whose text holds asset references: the pages, and the scripts that generate pages
export const referrers = () => [
  ...readdirSync(root).filter((f) => f.endsWith('.html')),
  ...readdirSync(join(root, 'dev')).filter((f) => /-page\.mjs$/.test(f)).map((f) => `dev/${f}`),
];

// [{ file, ref, found, want }] for every versioned local reference (want is null if the file does not exist)
export function audit() {
  const out = [];
  for (const file of referrers()) {
    const text = readFileSync(join(root, file), 'utf8');
    for (const m of text.matchAll(REF)) {
      const ref = m[4].replace(/^\//, '');
      out.push({ file, ref, found: m[5], want: existsSync(join(root, ref)) ? hashOf(ref) : null });
    }
  }
  return out;
}

export function stamp() {
  let changed = 0;
  for (const file of referrers()) {
    const p = join(root, file);
    const text = readFileSync(p, 'utf8');
    const next = text.replace(REF, (whole, pre, attr, q, ref, v) => {
      const f = ref.replace(/^\//, '');
      if (!existsSync(join(root, f))) return whole;
      return `${pre}${attr}=${q}${ref}?v=${hashOf(f)}${q}`;
    });
    if (next !== text) { writeFileSync(p, next); changed++; }
  }
  return changed;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const stale = audit().filter((a) => a.want !== a.found);
    for (const a of stale) console.error(`${a.file}: ${a.ref}?v=${a.found}  should be ?v=${a.want}`);
    process.exit(stale.length ? 1 : 0);
  }
  console.log(`stamped ${stamp()} file(s)`);
}
