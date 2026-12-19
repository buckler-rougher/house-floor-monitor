// dev/staging.sh must never overwrite another thread's work on staging (11 Dec 2026: two threads' pushes were wiped by `git push --force`).
// Builds a throwaway bare "origin" and checks: two branches both land, a race is retried, a clash is refused without touching staging, and list names each branch.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

// A git hook (pre-push) runs with GIT_DIR and friends set; inherited, they point every git call below at the real repo instead of the throwaway one.
for (const k of Object.keys(process.env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|PREFIX|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|NAMESPACE)$/.test(k)) delete process.env[k];

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'staging-'));
// Run from a git hook or a linked worktree, the caller's GIT_DIR, GIT_INDEX_FILE, and GIT_WORK_TREE are in the environment, and every git command here would act on the caller's own repository
// (it committed this test's "base" file into a checkout and failed the pre-push hook). Leave them out.
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|PREFIX|OBJECT_DIRECTORY|NAMESPACE)$/.test(k)));
const sh = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...clean, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
const origin = join(tmp, 'origin.git');
sh(tmp, 'init', '-q', '--bare', '-b', 'main', origin);
function clone(name) { const d = join(tmp, name); sh(tmp, 'clone', '-q', origin, d); mkdirSync(join(d, 'dev'), { recursive: true }); cpSync(join(root, 'dev/staging.sh'), join(d, 'dev/staging.sh')); return d; }
const a = clone('a');
writeFileSync(join(a, 'f1.txt'), 'one\n'); writeFileSync(join(a, 'f2.txt'), 'two\n'); writeFileSync(join(a, 'shared.txt'), 'base\n');
sh(a, 'add', '-A'); sh(a, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'base'); sh(a, 'push', '-q', 'origin', 'main');
const env = { ...clean, STAGING_REMOTE: 'origin', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', HOME: tmp };
const run = (cwd, ...args) => new Promise((res) => { const p = spawn('bash', ['dev/staging.sh', ...args], { cwd, env }); let o = ''; p.stdout.on('data', d => o += d); p.stderr.on('data', d => o += d); p.on('close', c => res({ code: c, out: o })); });
function feature(name, file, text) { const d = clone(name); sh(d, 'checkout', '-q', '-b', `claude/${name}`); writeFileSync(join(d, file), text); sh(d, 'add', '-A'); sh(d, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', `work ${name}`); return d; }

const x = feature('x', 'f1.txt', 'x\n'), y = feature('y', 'f2.txt', 'y\n'), z = feature('z', 'shared.txt', 'z\n'), w = feature('w', 'shared.txt', 'w\n');
// two threads add at the same moment: both must survive
const [rx, ry] = await Promise.all([run(x, 'add'), run(y, 'add')]);
assert.equal(rx.code, 0, rx.out); assert.equal(ry.code, 0, ry.out);
const chk = clone('chk'); sh(chk, 'checkout', '-q', 'staging');
const files = sh(chk, 'ls-files'); assert.match(files, /f1\.txt/); assert.equal(sh(chk, 'show', 'HEAD:f1.txt'), 'x\n'); assert.equal(sh(chk, 'show', 'HEAD:f2.txt'), 'y\n');
// a clash with what is already on staging is refused and staging is left alone
assert.equal((await run(z, 'add')).code, 0);
const before = sh(a, 'ls-remote', 'origin', 'staging');
const clash = await run(w, 'add'); assert.equal(clash.code, 3, clash.out); assert.match(clash.out, /shared\.txt/);
assert.equal(sh(a, 'ls-remote', 'origin', 'staging'), before);
// adding the same branch again changes nothing; list names every branch
assert.equal((await run(x, 'add')).code, 0); assert.equal(sh(a, 'ls-remote', 'origin', 'staging'), before);
const l = await run(a, 'list'); for (const n of ['claude/x', 'claude/y', 'claude/z']) assert.match(l.out, new RegExp(n)); assert.doesNotMatch(l.out, /claude\/w/);
// removing one branch keeps the rest
assert.equal((await run(a, 'remove', 'claude/y')).code, 0);
const l2 = await run(a, 'list'); assert.doesNotMatch(l2.out, /claude\/y/); assert.match(l2.out, /claude\/x/); assert.match(l2.out, /claude\/z/);
console.log('staging-script.test.mjs ok');
