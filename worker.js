// Cloudflare Worker for RSS Feed Processing
// Handles CORS, caching, and XML parsing server-side

// Shared with app.js; see lib/bill-id.js for why bill ids must never be
// compared as raw strings. Side-effect import: the file assigns globalThis.BillId.
import './lib/bill-id.js';
// Which Congress and session it is, by the clock (noon Eastern on 3 January): lib/congress-clock.js, shared with both boards.
import './lib/congress-clock.js';
import './lib/rules-redline-status.js';
import './lib/rules-redline-passages.js';
// When a law appoints a different day for a new Congress to convene (it has, 1995 to 2015): lib/convening-law.js, read by refreshConvening() below.
import './lib/convening-law.js';
import './lib/crec-index.js';
// Measures added to the weekly schedule by hand (the admin page): see lib/manual-bills.mjs.
import { manualRows, cleanAddition, withAddition, withoutAddition } from './lib/manual-bills.mjs';
// The What's new list, kept by hand on the admin page: see lib/whats-new-store.mjs.
import { cleanEntries as cleanWhatsNew } from './lib/whats-new-store.mjs';
// Committee marks (monogram, color, logo, other names) kept by hand on the admin page: see lib/committee-marks-store.mjs.
import { cleanMarks as cleanCommitteeMarks, logoId as committeeLogoId } from './lib/committee-marks-store.mjs';
// Bills hidden, or given a status, by hand on the admin page: see lib/bill-overrides.mjs.
import { cleanBillOverride, applyBillChange, applyPipelineOverrides, currentOnly } from './lib/bill-overrides.mjs';
// A line under a panel's heading, set by hand on the admin page: see lib/panel-notices-store.mjs.
import { cleanPanelNotice } from './lib/panel-notices-store.mjs';
// What the whip is called (Democratic Whip, then Majority Leader), with a kill switch on the admin page: see lib/whip-label.js.
import { readSetting, cleanWhipLabel } from './lib/whip-label-store.mjs';
// Who is speaking on the floor, derived from the Clerk's captions; see
// lib/floor-speaker.js for why the caption labels themselves are useless.
import './lib/floor-speaker.js';
// What a row of the Clerk's floor actions means; see lib/floor-status.js for the
// two different wordings the Chair uses to postpone a vote, only one of which this
// file used to recognise. Side-effect import: assigns globalThis.FloorStatus.
import './lib/floor-status.js';
// What the Senate clerk is doing -- a quorum call or a roll call vote -- read off
// the caption text. The same module runs in the browser. Side-effect import:
// assigns globalThis.SenateCall.
import './lib/senate-call.js';
import './lib/senate-modes.js';
import './lib/senate-agenda.js';
import './lib/memory-kv.js';
import './lib/faa-delays.js';
import './lib/clerk-votes.js';
import './lib/member-rolls.js';
import './lib/committee-meetings.js';
import './lib/senate-committees.js';
import './lib/senate-treaties.js';
import './lib/senate-amendments.js';
import './lib/pipeline.js';
import './lib/funding-deadline.js';
import './lib/discharge-petitions.js';
import './lib/discharge-calendar.js';
import './lib/privileged-notices.js';
import './lib/cra-rule.js';
import './lib/appropriations.js';
import './lib/leadership.js';
import './lib/replay.js';
import './lib/congress-bills.js';
import './lib/house-calendar.js';
import './lib/special-rule.js';
import './lib/house-rule-clauses.js';
import './lib/special-rule-model.js';
// Senate seniority, read off Wikipedia's ranked table (see lib/senate-seniority.js
// for why Wikipedia and how it is refused when it does not parse cleanly).
import './lib/senate-seniority.js';
// The Senate's desk assignments (who sits where). See lib/senate-desks.js.
import './lib/senate-desks.js';
// Reading one field out of an XML block, in the four ways the handlers need. See lib/xml-fields.js.
import './lib/xml-fields.js';

// ── Shared fetch and XML helpers ─────────────────────────────────────────────
//
// These were written out inside the handlers, five copies of `pick` and five of `get`, and
// they are NOT all the same: the XML field readers differ in whether they tolerate attributes
// on the opening tag, strip CDATA markers, strip inner tags, or only trim. A single reader
// with those as options, and a name for each combination in use, keeps the differences
// visible instead of buried in five near-identical lambdas.

// What the Worker calls itself to senate.gov, congress.gov and the like. (A shorter string
// without the site URL is used for a few other hosts and is deliberately left as it was.)
const BOT_UA = 'Mozilla/5.0 (compatible; HouseMonitor/1.0; +https://house-floor.evanhollander.org)';
const BOT_HEADERS = { 'User-Agent': BOT_UA };

const { xmlField, xmlText, xmlPlain, xmlRaw, xmlNomination } = globalThis.XmlFields;   // lib/xml-fields.js

// Fetch a source and return its text. `xml` refuses a response that is not XML: senate.gov
// answers 200 with its own HTML page for a path that does not exist, so a status alone
// proves nothing about what came back.
async function fetchSource(url, label, { xml = false, timeout = 20_000 } = {}) {
  const r = await fetch(url, { headers: BOT_HEADERS, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`${label}: HTTP ${r.status}`);
  if (xml) {
    const ct = r.headers.get('Content-Type') || '';
    if (!/xml/i.test(ct)) throw new Error(`${label}: expected XML, got ${ct}`);
  }
  return r.text();
}

const ALLOWED_ORIGINS = new Set([
  'https://house-floor.evanhollander.org',
  'https://senate-floor.evanhollander.org',
  'https://monitor-a6i.pages.dev',
  // the owner's staging sites (lib/api-base.js sends them to the staging Worker; allowed here too so a staging page pointed at this one still reads)
  'https://house-floor-staging.evanhollander.org',
  'https://senate-floor-staging.evanhollander.org',
]);
// Module-level CORS headers; used by all route handler functions.
// Never mutated (was a race condition when it was `let` + assigned per-request).
// handleRequest() shadows this with a per-request copy built by corsForRequest()
// so the correct origin is echoed back for allowed origins.
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': 'https://house-floor.evanhollander.org',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'X-Content-Type-Options': 'nosniff',
};

// Answers keyed by something the visitor chooses (a date, an id) go in the colo's cache, not in KV: KV's free tier allows 1,000 writes a day, shared with the whole board, so a
// visitor asking for a thousand different dates would use them all. The Cache API has no such cap. kvCache only reads with get(key) and writes with put(key, text, { expirationTtl }).
function edgeKv() {
  const store = typeof caches !== 'undefined' ? caches.default : null;
  const req = (k) => new Request(`https://edge-kv.invalid/${encodeURIComponent(k)}`);
  return {
    async get(k) { if (!store) return null; const hit = await store.match(req(k)); return hit ? await hit.text() : null; },
    async put(k, v, o = {}) { if (store) await store.put(req(k), new Response(v, { headers: { 'Cache-Control': `public, max-age=${o.expirationTtl || 3600}` } })); },
    async delete() {},
  };
}
const edgeEnv = (env) => ({ ...env, HLS_CACHE: edgeKv() });
// The years a visitor may ask about (the House's video archive begins in 2019); a date outside them is a 400, not another answer to fetch and keep.
const boardYearOk = (y) => Number(y) >= 2019 && Number(y) <= new Date().getUTCFullYear() + 1;
const boardDateOk = (s) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s || ''); return !!m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31 && boardYearOk(m[3]); };
const badRequest = (error) => new Response(JSON.stringify({ error }), { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
// Alias kept for DO code that references CORS_HEADERS_DEFAULT explicitly.
const CORS_HEADERS_DEFAULT = CORS_HEADERS;

// Compares two strings without leaking, through how long the comparison takes,
// how many leading characters matched; which would let a token be recovered a
// byte at a time.
function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Gate for the endpoints that write to KV or fan out to the Clerk.
//
// Fails closed: with ADMIN_TOKEN unset this returns false, so forgetting to set
// the binding takes the endpoint offline rather than leaving it open. The token
// goes in a header, never the query string, so it stays out of request logs and
// browser history.
function adminAuthorized(request, env) {
  const expected = env?.ADMIN_TOKEN;
  if (!expected) return false;
  const presented = /^Bearer\s+(.+)$/i.exec(request?.headers?.get('Authorization') || '');
  return presented ? timingSafeEqual(presented[1], expected) : false;
}

// 404 rather than 403, so an unauthenticated caller learns nothing about which
// admin routes exist.
function notFound(request) {
  return new Response('Not found', { status: 404, headers: corsForRequest(request) });
}

// Returns per-request CORS headers that echo back the caller's origin when
// it's an allowed origin (e.g. monitor-a6i.pages.dev preview domain).
function corsForRequest(request) {
  const origin = request?.headers?.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'https://house-floor.evanhollander.org',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

// ── In-memory cache ──────────────────────────────────────────────────────────
// A Worker isolate handles many concurrent requests from the same Cloudflare PoP.
// Without this, every request calls KV.get(); at 100k reads/day free tier that
// adds up fast for hot endpoints (domewatch-floor 10s TTL, proceedings-live 15s).
// This layer collapses N reads/TTL-window down to 1 KV read per isolate.
const _mem = new Map(); // key → { v: string, exp: number }
function _mGet(k) {
  const e = _mem.get(k);
  if (!e) return null;
  if (Date.now() > e.exp) { _mem.delete(k); return null; }
  return e.v;
}
function _mSet(k, v, ttlMs) {
  _mem.set(k, { v, exp: Date.now() + ttlMs });
  // Evict expired entries when map grows large
  if (_mem.size > 300) { const n = Date.now(); for (const [k2, e] of _mem) if (n > e.exp) _mem.delete(k2); }
}

// ─── NEWS SETTINGS (easy to tune) ────────────────────────────────────────────
// Max age for ALL news feed items (Politico, Hill, Roll Call, journalists). Hours.
const NEWS_MAX_AGE_HOURS = 48;

// Nitter instances to try for Twitter-based journalist feeds (tried in order).
// CF Workers IPs are sometimes blocked; update this list if feeds stop working.
// RSS URL format: https://{instance}/{twitterHandle}/rss
// Measured 19 Sep 2026: every instance in the previous list was gone (502, or
// no connection at all), and the panel had been serving four-day-old posts.
//
// Instances rate-limit intermittently rather than failing outright; the same
// host answers 403, 403, then 200; so the loop below retrying matters more
// than which host is first.
//
// twiiit.com is a round-robin redirector to whichever instances are alive. On
// its own it is unreliable (3 of 10 requests returned a usable feed) but it
// reaches hosts we do not know about, so it goes last and appears several
// times: each request lands on a different backend, so the repeats are
// independent retries, not duplicates. When the named hosts below die, this is
// what keeps the panel working without a code change.
const NITTER_INSTANCES = [
  'nitter.kareem.one',       // the list feed, current to the minute, 5 Dec 2026 (jaydenha.uk 403s and meowing.monster is down since late Nov)
  'twiiit.com',
  'twiiit.com',
  'twiiit.com',
];

const FLOOR_REPORTERS_LIST_ID = '1593329859010301953';

// Journalist feeds.
//   twitter:    Twitter handle; fetched via Nitter RSS (NITTER_INSTANCES list above)
//   blueskyDid: Bluesky DID  ; fetched via bskyrss.com
// Set a field to null to skip that source for a journalist.
// To find a Bluesky DID: https://bsky.social/xrpc/com.atproto.identity.resolveHandle?handle=HANDLE.bsky.social
const JOURNALIST_FEEDS = [
  { label: 'JAKE SHERMAN', twitter: 'JakeSherman', blueskyDid: null },
  { label: 'MANU RAJU',    twitter: 'mkraju',      blueskyDid: null },
  { label: 'JAMIE DUPREE', twitter: null,           blueskyDid: 'did:plc:haw3ukxfc5ppinj2rhd5gcoa' },
];
// ─────────────────────────────────────────────────────────────────────────────

const RSS_FEEDS = {
  proceedings: 'https://clerk.house.gov/Home/Feed',
  bills: 'https://docs.house.gov/BillsThisWeek-RSS.xml',
  votingDays: 'https://votingdays.house.gov/voting-days.ics',
  memberData: 'https://clerk.house.gov/xml/lists/MemberData.xml',
};

// DomeWatch API configuration
const DOMEWATCH_CONFIG = {
  baseUrl: 'https://data.domewatch.us/v1'
};
// Auto-advances on Jan 3 of each odd year. 119th started Jan 3, 2025; 120th starts Jan 3, 2027.
// MUST be recomputed per request: on Cloudflare Workers the clock is frozen at the Unix
// epoch (1970) during module-global initialization, so evaluating this at load time yields
// the wrong Congress (91) and every Congress.gov call 404s. handleRequest() reassigns
// CURRENT_CONGRESS on each request, where Date reflects real (request-time) wall-clock.
function congressAt(ms) { return globalThis.CongressClock.congressAt(ms); }
function computeCurrentCongress() { return congressAt(Date.now()); }
let CURRENT_CONGRESS = computeCurrentCongress();
// Physical KV storage lifetime for all cached entries.
// Entries never auto-expire so we always have a previous value to compare against.
// Freshness is controlled by the ttlSeconds parameter inside kvCache, not by this TTL.
const KV_STORAGE_TTL = 30 * 24 * 3600; // 30 days
const KV_AT_STAMP = /^\{"at":\d+,/;
const KV_RELATIVE_TIME = /"relativeTime":"[^"]*"/g;   // "12m", "3h": it changes every minute and the page works the time out from pubDate itself, so it is not a change in the data
const KV_STAMP_REWRITE_MS = 3 * 3600_000;
// Writes `text` to KV only if it says something new. KV's free tier allows 1,000 writes a day; two callers wrote every few minutes on a stamp that changes each time (the bills build, a bill's
// raw Congress.gov responses), about 50 a day each, so they spent the allowance. `stored(raw)` pulls { body, at } out of what is already kept ({ body: <text>, at: <ms> }, or null to write).
async function kvPutIfChanged(env, key, text, put, stored) {
  if (!env?.HLS_CACHE) return false;
  try {
    const prev = stored(await env.HLS_CACHE.get(key));
    const plain = (x) => x.replace(KV_AT_STAMP, '{').replace(KV_RELATIVE_TIME, '"relativeTime":""').replace(/"lastUpdated":"[^"]*"/g, '"lastUpdated":""');   // lastUpdated is the bills build's own clock
    if (prev && prev.body !== null && plain(prev.body) === plain(text) && Date.now() - prev.at < KV_STAMP_REWRITE_MS) return false;
  } catch { /* unreadable: write it */ }
  await put();
  return true;
}
const PART_RETRY_MS = 90_000;           // a section of a bill that is still being read is not asked for again within this
const _partTried = new Map();           // `${bag key}|${path}` -> when it was last started
// A source that takes longer than this to answer, while a saved copy exists, no longer holds the reader up: the saved copy goes out (marked stale) and the refresh finishes behind it.
// Congress.gov slowed to 9 to 23 seconds a call on 7 November, and the appropriations panel waited out all of it, every time, before showing a copy that was fine.
const KV_SLOW_ORIGIN_MS = 4000;
let _lastUrlKept = null;   // the live-stream address last written to (or found in) KV by this isolate
// Resolved per-request from env secrets (set via `wrangler secret put`)
let _congressApiKey = '';
let _domewatchApiKey = '';

// Hydrate the module globals from env and recompute the Congress number.
//
// These are module globals, so they are per-ISOLATE, not per-request; and the
// Durable Object runs in its own isolate that never goes through handleRequest().
// Any entry point that can be the first thing to run in an isolate MUST call this
// before touching Congress.gov or DomeWatch, or it runs with an empty API key and
// the epoch-clock Congress number (91), and every upstream call 403s/404s.
function initRuntimeGlobals(env) {
  _cgEnv = env || null;
  _congressApiKey  = env?.CONGRESS_API_KEY  || '';
  _domewatchApiKey = env?.DOMEWATCH_API_KEY || '';
  // Recompute with the live clock; the module-load value is wrong on Workers
  // (frozen epoch clock during global init) and a DO isolate can outlive a Jan 3 rollover.
  CURRENT_CONGRESS = computeCurrentCongress();
  void refreshConvening(env);   // a Durable Object isolate never goes through handleRequest: it learns of a moved convening day here (the next call uses it)
}

// ── Congress.gov quota ──────────────────────────────────────────────────────────────────────────────────────────
// Every Congress.gov request goes through cgFetch. It does three things:
//   1. reads the quota headers the API sends (x-ratelimit-limit, x-ratelimit-remaining: 5,000 an hour per key) and keeps the latest, with a count of what this isolate sent in the last hour;
//   2. stops sending when the API says 429: the pause doubles from two minutes up to ten on each further 429, and a success resets it. A paused call answers a 429 of its own (header x-cg-paused), which
//      every caller already treats as "try again later" and does not cache;
//   3. below CG_RESERVE requests left, stops the BACKGROUND calls (bill lists, laws, treaties, committees: nothing a reader is waiting on) and keeps the rest, so an opened bill still loads.
// What it saw is kept in KV (`congress-quota-v1`) at most every ten minutes, and at once when a pause begins or ends, so /admin can show it from any isolate.
// Each isolate counts and pauses for itself; the Durable Object that rebuilds the bills is where nearly all the calls come from.
// Says which Worker code is running (shown in /admin under Congress.gov quota, and by /api/health): bump it with a change someone has to be able to tell is live.
const WORKER_BUILD = 'bulk-details-18';
// Where the time goes: each step that can be slow adds its duration here (count, total, slowest, latest), by name. /admin shows the slowest kinds; the Durable Object, which does most of the work, saves
// them with the quota reading, so the page sees its steps and not only its own.
const _tim = new Map();
function timeNote(name, ms) {
  const t = _tim.get(name) || { n: 0, total: 0, max: 0, last: 0, at: 0 };
  t.n++; t.total += ms; t.last = ms; t.at = Date.now(); if (ms > t.max) t.max = ms;
  _tim.set(name, t);
}
async function timed(name, fn) { const t0 = performance.now(); try { return await fn(); } finally { timeNote(name, performance.now() - t0); } }
const timingRows = () => [..._tim].map(([name, t]) => ({ name, n: t.n, avg: Math.round(t.total / t.n), max: Math.round(t.max), last: Math.round(t.last), at: t.at })).sort((a, b) => b.avg * b.n - a.avg * a.n).slice(0, 14);
// the kind of Congress.gov call, for the timings: a list, a bill's record, or one part of it
const cgKind = (u) => { const p = String(u).replace(/^https:\/\/api\.congress\.gov\/v3\//, '').split('?')[0].split('/'); return 'congress.gov ' + (p[0] === 'bill' && p.length >= 4 ? 'bill' + (p[4] ? ' ' + p[4] : '') : p[0] + (p.length <= 3 ? ' list' : '')); };
const CG_RESERVE = 250;
const CG_QUOTA_KEY = 'congress-quota-v1';
const CG_SAVE_EVERY_MS = 10 * 60_000;
let _cgEnv = null;
const _cgq = { limit: null, remaining: null, at: 0, sent: [], limited: 0, last429: 0, pausedUntil: 0, strikes: 0, skipped: 0, saved: 0, savedPause: false };
// a call that lists or sweeps (no one is waiting on it); a single bill, its parts, a member or an amendment is not
const cgIsBackground = (u) => /^(bill\/\d+(\/[a-z]+)?$|law\/|treaty\/|committee\/|committee-meeting\/)/.test(String(u).replace(/^https:\/\/api\.congress\.gov\/v3\//, '').split('?')[0]);
function cgSnapshot(now = Date.now()) {
  _cgq.sent = _cgq.sent.filter((t) => now - t < 3600e3);
  return {
    limit: _cgq.limit, remaining: _cgq.remaining, at: _cgq.at || null,
    sentLastHour: _cgq.sent.length, skippedPaused: _cgq.skipped, last429: _cgq.last429 || null,
    pausedUntil: _cgq.pausedUntil > now ? _cgq.pausedUntil : null, reserve: CG_RESERVE, savedAt: now, timings: timingRows(),
  };
}
async function cgPersist(force) {
  const now = Date.now();
  const paused = _cgq.pausedUntil > now;
  if (!_cgEnv?.HLS_CACHE || (!force && paused === _cgq.savedPause && now - _cgq.saved < CG_SAVE_EVERY_MS)) return;
  _cgq.saved = now; _cgq.savedPause = paused;
  try { await _cgEnv.HLS_CACHE.put(CG_QUOTA_KEY, JSON.stringify(cgSnapshot(now)), { expirationTtl: 24 * 3600 }); } catch { /* the next call tries again */ }
}
async function cgFetch(url, init) {
  const now = Date.now();
  const u = String(url);
  const lowQuota = _cgq.remaining !== null && _cgq.remaining < CG_RESERVE && now - _cgq.at < 10 * 60_000;
  if (_cgq.pausedUntil > now || (lowQuota && cgIsBackground(u))) {
    _cgq.skipped++;
    return new Response(JSON.stringify({ error: 'Congress.gov calls are paused to protect the hourly quota.' }), { status: 429, headers: { 'Content-Type': 'application/json', 'x-cg-paused': '1' } });
  }
  _cgq.sent.push(now);
  const t0 = performance.now();
  const r = await fetch(url, init);
  timeNote(cgKind(u), performance.now() - t0);
  const h = r && r.headers && typeof r.headers.get === 'function' ? r.headers : null;
  const rem = h ? parseInt(h.get('x-ratelimit-remaining'), 10) : NaN, lim = h ? parseInt(h.get('x-ratelimit-limit'), 10) : NaN;
  if (Number.isFinite(rem)) { _cgq.remaining = rem; _cgq.at = Date.now(); }
  if (Number.isFinite(lim)) _cgq.limit = lim;
  if (r && r.status === 429) {
    _cgq.limited++; _cgq.last429 = Date.now();
    // the 429s of calls that were already in the air when the first came back do not lengthen the pause: only one that arrives after the pause has ended does
    if (_cgq.pausedUntil <= Date.now()) {
      _cgq.strikes = Math.min(_cgq.strikes + 1, 5);
      _cgq.pausedUntil = Date.now() + Math.min(10, 2 ** _cgq.strikes) * 60_000;
      console.warn(`[congress] 429: calls paused until ${new Date(_cgq.pausedUntil).toISOString()} (remaining ${_cgq.remaining})`);
      cgPersist(true);
    }
  } else if (r && r.ok) _cgq.strikes = 0;
  cgPersist(false);
  return r;
}
// Too little quota to spend on enriching bills one by one: paused after a 429, or fewer than CG_BULK_BELOW requests left. The boards then fill each bill's basics from the bulk snapshot (below).
const CG_BULK_BELOW = 1000;
function cgConstrained() {
  const now = Date.now();
  return _cgq.pausedUntil > now || (_cgq.remaining !== null && _cgq.remaining < CG_BULK_BELOW && now - _cgq.at < 10 * 60_000);
}
// WHICH BILLS ARE LIVE. Only a bill on the floor right now (on the House schedule the Worker last built, or among the Senate's pending measures) is asked of Congress.gov: its status moves by the minute. Every
// other bill is served entirely from the bulk records, with no Congress.gov request at all (the bill window, the cards). The two lists are kept in one small KV entry, written when a build or a Senate
// schedule read learns a different list, read here (memory, a minute) by the bill window.
const LIVE_KEY = 'live-bills-v1';
const liveKey = (id) => { const p = billIdToCongressType(String(id || '')); return p ? `${p.type}-${Number(p.number)}` : null; };
async function noteLiveBills(env, side, ids) {
  try {
    // staging has no KV in the stream object: its list is kept in the shared staging store, so the Worker reads what the stream object wrote
    if (!env?.HLS_CACHE && env?.STAGING === '1' && env.DOMEWATCH_STREAM_COORDINATOR) env = { ...env, HLS_CACHE: stagingKv(env) };
    if (!env?.HLS_CACHE) return;
    const keys = [...new Set((ids || []).map(liveKey).filter(Boolean))].sort();
    let cur = {}; try { cur = JSON.parse((await env.HLS_CACHE.get(LIVE_KEY)) || '{}') || {}; } catch { cur = {}; }
    if (JSON.stringify(cur[side] || []) === JSON.stringify(keys)) return;
    cur[side] = keys; cur.at = Date.now();
    _mSet(LIVE_KEY, JSON.stringify(cur), 60_000);
    await env.HLS_CACHE.put(LIVE_KEY, JSON.stringify(cur), { expirationTtl: 14 * 24 * 3600 });
  } catch { /* the bill window then treats every bill as live, as it always did */ }
}
// true when the bill is live, or when nothing is known (no list yet): never guess a bill is quiet
async function isLiveBill(env, type, number) {
  return Promise.race([isLiveBillNow(env, type, number), new Promise((res) => setTimeout(() => res(true), 1500))]);   // never waits long for the list: no answer means live
}
async function isLiveBillNow(env, type, number) {
  try {
    let raw = _mGet(LIVE_KEY);
    if (raw === 'none') { if (fastNow()) return true; raw = null; }   // looked for a moment ago and there is no list: not looked for again (every look is a subrequest)
    if (!env?.HLS_CACHE && env?.STAGING === '1' && env.DOMEWATCH_STREAM_COORDINATOR) env = { ...env, HLS_CACHE: stagingKv(env) };
    if (!raw && env?.HLS_CACHE) { raw = await env.HLS_CACHE.get(LIVE_KEY); _mSet(LIVE_KEY, raw || (fastNow() ? 'none' : ''), 60_000); }
    if (!raw) return true;
    const cur = JSON.parse(raw);
    if (!Array.isArray(cur.house) && !Array.isArray(cur.senate)) return true;
    const k = `${type}-${Number(number)}`;
    return (cur.house || []).includes(k) || (cur.senate || []).includes(k);
  } catch { return true; }
}
// A bill's basics from GovInfo's BILLSTATUS (dev/build-pipeline-data.mjs writes basics-<congress>-<type>-<k>.json, fifty bill numbers a file, to the `pipeline-data` release): sponsor, cosponsors, committees, policy
// area, text version, the newest CRS summary and the floor and committee actions the status is read from. Used when Congress.gov cannot be asked (cgConstrained) or did not answer, so a card is never left blank;
// Congress.gov refines it on a later rebuild, since a bill filled this way is not kept. A file is held in memory two hours, and a missing one five minutes.
// THE FAST-PATH SWITCH (/admin, KV `fast-path-v1`, default off): turns on the edge-cached bulk files, the left-out-when-finished live list and the page's kept last answer. Off is the
// behavior that ran before them. A read is remembered for a minute (each one is a subrequest), so a flip reaches every instance within a minute; any trouble reading it means off.
const FAST_KEY = 'fast-path-v1';
async function fastPathOn(env) {
  try {
    const held = _mGet(FAST_KEY);
    if (held) return held === '1';
    let kv = env?.HLS_CACHE;
    if (!kv && env?.STAGING === '1' && env.DOMEWATCH_STREAM_COORDINATOR) kv = stagingKv(env);
    const on = !!kv && (await kv.get(FAST_KEY)) === '1';
    _mSet(FAST_KEY, on ? '1' : '0', 60_000);
    return on;
  } catch { return false; }
}
const fastNow = () => _mGet(FAST_KEY) === '1';   // the last read, for code with no env to hand

// Reads ahead, with the fast path on, the bulk files behind the bills a Waiting-for-the-floor answer lists, so the click on one finds its file at Cloudflare's edge. It never changes what the panel
// answers: it is not awaited, a failure is counted and swallowed, and it asks for at most PREFETCH_MAX files (50 bills each) per answer, whichever bills are listed. It is not part of the bills rebuild.
const PREFETCH_MAX = 8;
const _prefetch = { runs: 0, files: 0, errors: 0 };
async function prefetchBulkFiles(ids) {
  try {
    _prefetch.runs++;
    const seen = new Set(), pick = [];
    for (const id of ids) {
      const p = billIdToCongressType(id);
      if (!p) continue;
      const k = `${p.type}-${Math.floor((Number(p.number) - 1) / 50)}`;
      if (seen.has(k)) continue;
      seen.add(k); pick.push(id);
      if (pick.length >= PREFETCH_MAX) break;
    }
    await Promise.all(pick.map(async (id) => { try { _prefetch.files++; await readBulkBasics(id); } catch { _prefetch.errors++; } }));
  } catch { _prefetch.errors++; }
}

async function readBulkBasics(billId) {
  const parsed = billIdToCongressType(billId);
  if (!parsed) return null;
  const k = Math.floor((Number(parsed.number) - 1) / 50);
  const key = `bulk-basics-${CURRENT_CONGRESS}-${parsed.type}-${k}`;
  let held = _mGet(key);
  if (!held) {
    try {
      held = await timed('bulk basics file read', async () => { const r = await fetch(`https://github.com/buckler-rougher/house-floor-monitor/releases/download/pipeline-data/basics-${CURRENT_CONGRESS}-${parsed.type}-${k}.json`, { redirect: 'follow', signal: AbortSignal.timeout(8000), ...(fastNow() ? { cf: { cacheEverything: true, cacheTtl: 900 } } : {}) }); return r.ok ? await r.text() : 'none'; });   // kept at Cloudflare's edge, so a cold isolate does not wait on GitHub
    } catch { held = 'none'; }
    _mSet(key, held, held === 'none' ? 5 * 60_000 : 2 * 3600_000);
  }
  if (held === 'none') return null;
  try { return JSON.parse(held)[String(Number(parsed.number))] || null; } catch { return null; }
}
async function basicsEnrichment(billId) {
  const r = await readBulkBasics(billId);
  if (!r) return null;
  const who = (p) => p && p[0] ? { bioguideId: p[0], firstName: p[1], lastName: p[2], party: p[3], state: p[4], district: p[5] ?? null } : null;
  const actions = (r.ac || []).map((a) => ({ actionDate: a.d, text: a.x, type: a.ty, actionCode: a.c }));
  let floorStatus = null;
  for (const a of actions) { if (a.type === 'Floor') floorStatus = congressFloorStatus(a); if (floorStatus) break; }
  const tv = latestTextVersion({ textVersions: (r.tv || []).slice().sort((a, b) => String(b.d || '').localeCompare(String(a.d || ''))).map((v) => ({ date: v.d, type: v.t, formats: (v.f || []).map((f) => ({ type: f.t, url: f.u })) })) });
  const summary = r.su ? r.su.replace(/^(?:H\.R\.|S\.|H\.Res\.|S\.Res\.|H\.Con\.Res\.|S\.Con\.Res\.|H\.J\.Res\.|S\.J\.Res\.)\s*\d+(?:\s*\([^)]*\))?\s*[—–\-:]\s*/i, '') : null;
  const meta = {
    sponsor: who(r.sp) || undefined,
    cosponsors: (r.co || []).map(who).filter(Boolean), cosponsorsComplete: true,
    committees: (r.cm || []).map((c) => ({ name: c.n, chamber: c.c || null, systemCode: c.s || null })).slice(0, 3),
    policyArea: r.pa || null,
    textVersionUrl: tv.url, textVersionType: tv.type, textVersionDate: tv.date,
  };
  return { title: r.ti || null, congressStatus: { ...floorStatus, committeeReport: pickCommitteeReport(actions) }, summary: summary && summary.length > 20 ? summary : null, meta: meta.sponsor || meta.cosponsors.length || meta.committees.length ? meta : null };
}
// What the bulk data looks like to this Worker right now, for /api/health and /admin: when the snapshot the GitHub job published was made, and whether the live-bills list (which bills are on the floor) exists
async function dataStatus(env) {
  const out = { fastPath: await fastPathOn(env), prefetch: { ..._prefetch }, billsBuild: await readBillsBuild(env), snapshotAt: null, snapshotAgeMinutes: null, liveList: { present: false, house: 0, senate: 0, at: null } };
  try { const b = await readPipelineBulk(env); if (b && b.at) { out.snapshotAt = b.at; out.snapshotAgeMinutes = Math.round((Date.now() - Date.parse(b.at)) / 60000); } } catch { /* unknown */ }
  try {
    let raw = _mGet(LIVE_KEY);
    if (!raw && env?.HLS_CACHE) raw = await env.HLS_CACHE.get(LIVE_KEY);
    const cur = raw ? JSON.parse(raw) : null;
    if (cur) out.liveList = { present: true, house: (cur.house || []).length, senate: (cur.senate || []).length, at: cur.at ? new Date(cur.at).toISOString() : null };
  } catch { /* unknown */ }
  return out;
}
async function handleAdminCongressQuota(request, env) {
  if (!scheduleAuthorized(request, env) && env?.STAGING !== '1') return notFound(request);
  const headers = { ...corsForRequest(request), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  let kept = null;
  try { kept = JSON.parse((env?.HLS_CACHE && await env.HLS_CACHE.get(CG_QUOTA_KEY)) || 'null'); } catch { kept = null; }
  const here = cgSnapshot();
  // the newer reading wins: the one this isolate took, or the one the Durable Object saved
  const best = here.at && (!kept || !kept.at || here.at >= kept.at) ? here : (kept || here);
  // `timings` are the Durable Object's (saved with the quota reading: it does the bills rebuild), `timingsHere` this instance's own, which are the routes a page asked for
  return new Response(JSON.stringify({ build: WORKER_BUILD, data: await dataStatus(env), keyPresent: !!env?.CONGRESS_API_KEY, staging: env?.STAGING === '1', ...best, timings: (kept && kept.timings) || [], timingsHere: here.timings, now: Date.now() }), { status: 200, headers });
}

// The one stream object everyone connects to. It is long-lived and keeps the code it STARTED with while it has connections, so a deploy that changes what it builds (the bills payload) can leave it
// on the old code for as long as a tab stays open (17 November 2026: debateAt was in the plain bills route and missing from the stream, minutes after the deploy). Bump the suffix with such a
// deploy: the Worker then starts a fresh instance on the new code, new connections go to it, and the old one fades as its tabs reconnect. Its state is only caches, so nothing is lost.
const STREAM_COORDINATOR_OBJECT = 'domewatch-stream-coordinator-g3';
const STREAM_FALLBACK_KEY = '__domewatch_stream_fallback__';

function decodeHtmlEntities(str) {
  return str
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'");
}

function sseResponseInit() {
  return {
    headers: {
      ...CORS_HEADERS_DEFAULT,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Source-Of-Truth': 'durable-object'
    }
  };
}

async function getStreamCoordinator(env) {
  const id = env.DOMEWATCH_STREAM_COORDINATOR.idFromName(STREAM_COORDINATOR_OBJECT);
  return env.DOMEWATCH_STREAM_COORDINATOR.get(id);
}

async function fetchRSSFeed(url, timeoutMs = 8000) {
  try {
    // Append timestamp to bust CDN caches (clerk.house.gov ignores Cache-Control headers)
    const bustUrl = url.includes('?') ? `${url}&_=${Date.now()}` : `${url}?_=${Date.now()}`;
    const response = await fetch(bustUrl, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
        'Accept': 'application/rss+xml, application/xml, text/xml, */*',
        'Cache-Control': 'no-cache, no-store',
        'Pragma': 'no-cache',
      },
      cf: { cacheTtl: 0, cacheEverything: false },
    });

    if (!response.ok) {
      // What the source said when it refused, so a 403 can be told apart (a bot wall, an address block, a changed path) from the status line alone: the first 160 characters of the body, plain text, and the server that answered.
      let said = '';
      try { said = (await response.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160); } catch { /* no body */ }
      const server = response.headers.get('server') || '';
      console.warn('[source]', response.status, server, said);   // the source's own words go to the log, not to the visitor
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    return await response.text();
  } catch (error) {
    throw new Error(`Failed to fetch feed: ${error.message}`);
  }
}

function parseRSSFeed(xmlText, feedType = 'proceedings') {
  try {
    // Parse XML using regex (DOMParser not available in Cloudflare Workers)
    // Handle both RSS (<item>) and Atom (<entry>) formats
    let itemMatches = xmlText.match(/<item[^>]*>[\s\S]*?<\/item>/g);
    let isAtom = false;
    
    if (!itemMatches || itemMatches.length === 0) {
      // Try Atom format
      itemMatches = xmlText.match(/<entry[^>]*>[\s\S]*?<\/entry>/g);
      isAtom = true;
    }
    
    if (!itemMatches || itemMatches.length === 0) {
      return { items: [], error: 'No items found in feed' };
    }

    const parsedItems = itemMatches.map(itemXml => {
      // Extract title
      const titleMatch = itemXml.match(/<title[^>]*>([\s\S]*?)<\/title>/);
      let title = titleMatch ? titleMatch[1].replace(/<!\[CDATA\[(.*?)\]\]>/g, '$1').trim() : '';

      // Extract description (handle both <description> and <content>)
      let descMatch = itemXml.match(/<description[^>]*>([\s\S]*?)<\/description>/);
      if (!descMatch) {
        descMatch = itemXml.match(/<content[^>]*>([\s\S]*?)<\/content>/);
      }
      const description = descMatch ? descMatch[1].replace(/<!\[CDATA\[(.*?)\]\]>/g, '$1').trim() : '';

      // bskyrss Atom feeds: <title> is empty, actual post text is in <content type="html">
      // as HTML-entity-encoded HTML. Fall back to content when title is empty.
      if (!title && description) {
        // Decode HTML entities, then strip tags to get plain text
        title = decodeHtmlEntities(description)
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .substring(0, 280); // cap at tweet-length for ticker
      }
      
      // Extract pubDate (handle both <pubDate> and <published>/<updated>)
      let pubDateMatch = itemXml.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/);
      if (!pubDateMatch) {
        pubDateMatch = itemXml.match(/<published[^>]*>([\s\S]*?)<\/published>/);
      }
      if (!pubDateMatch) {
        pubDateMatch = itemXml.match(/<updated[^>]*>([\s\S]*?)<\/updated>/);
      }
      const pubDate = pubDateMatch ? pubDateMatch[1].trim() : '';
      
      // Extract link (handle both <link> content and href attribute)
      let linkMatch = itemXml.match(/<link[^>]*>([\s\S]*?)<\/link>/);
      if (!linkMatch) {
        linkMatch = itemXml.match(/<link[^>]*href="([^"]*)"/);
      }
      const link = linkMatch ? (linkMatch[1] || linkMatch[0]).trim() : '';
      
      // Extract source name from feed type
      const getSourceName = (feedUrl) => {
        if (!feedUrl) return 'NEWS';
        const url = feedUrl.toLowerCase();
        if (url.includes('politico')) return 'POLITICO';
        if (url.includes('thehill')) return 'THE HILL';
        if (url.includes('rollcall')) return 'ROLL CALL';
        // Match journalist by twitter handle or bluesky DID embedded in the synthetic URL
        for (const jf of JOURNALIST_FEEDS) {
          if (jf.twitter && url.includes(`/${jf.twitter.toLowerCase()}`)) return jf.label;
          if (jf.blueskyDid && url.includes(jf.blueskyDid.toLowerCase())) return jf.label;
        }
        return 'NEWS';
      };
      
      // Calculate relative time
      let relativeTime = '';
      if (pubDate) {
        try {
          const itemDate = new Date(pubDate);
          const now = new Date();
          const diffMs = now - itemDate;
          const diffMins = Math.floor(diffMs / 60000);
          const diffHours = Math.floor(diffMs / 3600000);
          const diffDays = Math.floor(diffMs / 86400000);
          
          if (diffDays > 0) {
            relativeTime = `${diffDays}d ago`;
          } else if (diffHours > 0) {
            relativeTime = `${diffHours}h ago`;
          } else if (diffMins > 0) {
            relativeTime = `${diffMins}m ago`;
          } else {
            relativeTime = 'Just now';
          }
        } catch (error) {
          relativeTime = '';
        }
      }
      
      return {
        title: title.trim(),
        link: link.trim(),
        description: description.trim(),
        pubDate: pubDate.trim(),
        timestamp: pubDate ? new Date(pubDate).getTime() : Date.now(),
        relativeTime: relativeTime || 'Just now',
        source: getSourceName(feedType)
      };
    });
    
    return { items: parsedItems, error: null };
  } catch (error) {
    return { items: [], error: `Failed to parse RSS: ${error.message}` };
  }
}

function getTimeAgo(date) {
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  
  if (diffDays > 0) {
    return `${diffDays}d ago`;
  } else if (diffHours > 0) {
    return `${diffHours}h ago`;
  } else if (diffMins > 0) {
    return `${diffMins}m ago`;
  } else {
    return 'Just now';
  }
}

function parseViewFloorActionsHtml(html) {
  try {
    const items = [];
    // Each row has a hidden span with "MM/DD/YYYY HH:MM:SS" and an Activity td
    const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch;
    while ((rowMatch = rowRegex.exec(html)) !== null) {
      const row = rowMatch[1];
      // Extract hidden datetime span: <span style="display:none;">05/15/2026 11:41:57</span>
      const dtMatch = row.match(/<span[^>]*style="display:none;"[^>]*>([\d\/]+ [\d:]+)<\/span>/);
      if (!dtMatch) continue;
      const datetimeStr = dtMatch[1]; // "05/15/2026 11:41:57"
      // Extract Activity td (last td with actual text)
      const tds = [...row.matchAll(/<td[^>]*data-label="Activity"[^>]*>([\s\S]*?)<\/td>/gi)];
      if (!tds.length) continue;
      const tdContent = tds[0][1];
      // Prefer the hidden span which always has the full untruncated text
      const hiddenSpanMatch = tdContent.match(/<span[^>]*style="display:none;"[^>]*>([\s\S]*?)<\/span>/i);
      const description = hiddenSpanMatch
        ? hiddenSpanMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
        : tdContent.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (!description) continue;
      // Parse datetime: "05/15/2026 11:41:57" -> ISO
      const [datePart, timePart] = datetimeStr.split(' ');
      const [month, day, year] = datePart.split('/');
      // Eastern, whichever side of the clock change the day is on (this was a fixed -04:00, an hour wrong from November to March: the time machine reads old days)
      const pubMs = globalThis.Replay.etMs(`${year}-${month}-${day}T${timePart}`);
      const pubDate = new Date(Number.isNaN(pubMs) ? new Date(`${year}-${month}-${day}T${timePart}-04:00`).getTime() : pubMs).toISOString();
      // Extract time display from the nowrap span
      const timeMatch = row.match(/<span class="nowrap">([\d:]+ [AP]M)<\/span>/);
      const timeDisplay = timeMatch ? timeMatch[1] : timePart;
      items.push({
        title: description.substring(0, 100),
        link: '',
        description: description,
        pubDate,
        timestamp: new Date(pubDate).getTime(),
        relativeTime: timeDisplay,
        source: 'PROCEEDINGS'
      });
    }
    return { items, error: items.length === 0 ? 'No proceedings items found' : null };
  } catch (error) {
    return { items: [], error: `Failed to parse floor actions: ${error.message}` };
  }
}

async function handleProceedings(request, env) {
  try {
    const url = new URL(request.url);
    const date = url.searchParams.get('date'); // expected: mm/dd/yyyy

    if (date && !boardDateOk(date)) return badRequest('date must be MM/DD/YYYY, 2019 or later');
    if (date) {
      // Today's data accumulates throughout the session; past dates are immutable.
      // ttlSeconds controls how often we re-fetch from origin AND the KV freshness window.
      // Past dates: re-check every 2 hours; compare-and-write will always skip the write
      // since content never changes after the session ends.
      const todayEt = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
      const todayStr = `${(todayEt.getMonth()+1).toString().padStart(2,'0')}/${todayEt.getDate().toString().padStart(2,'0')}/${todayEt.getFullYear()}`;
      const isToday = date === todayStr;
      // in-memory TTL: 60s today (live data), 2hr past (immutable).
      // kvFreshTtl: 60s today; matches in-memory TTL so cold isolates always fetch fresh data
      //             (max staleness = 60s). Write-on-change means KV writes only happen when
      //             floor actions actually change during the session, so write count stays low.
      //             7200s past (re-check every 2hr; compare always skips write; data never changes).
      const dateTtl = isToday ? 15 : 2 * 3600;
      const dateKvFresh = isToday ? 15 : 2 * 3600;
      return kvCache(edgeEnv(env), `proceedings-date:${date}`, dateTtl, async () => {
        const encodedDate = encodeURIComponent(date);
        const actionsUrl = `https://clerk.house.gov/FloorSummary/ViewFloorActions?date=${encodedDate}`;
        const response = await fetch(actionsUrl, {
          signal: AbortSignal.timeout(10000),
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HouseMonitor/1.0)' }
        });
        if (!response.ok) throw new Error(`HTTP ${response.status} from ViewFloorActions`);
        const html = await response.text();
        const result = parseViewFloorActionsHtml(html);
        return new Response(JSON.stringify(result), {
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${dateTtl}` }
        });
      }, dateKvFresh);
    }

    // Live feed; in-memory 15s only; skip KV (kvTtl=0) to avoid 288 writes/day
    return kvCache(env, 'proceedings-live', 5, async () => {
      const xmlText = await fetchRSSFeed(RSS_FEEDS.proceedings, 10000);
      const result = parseRSSFeed(xmlText, 'proceedings');
      return new Response(JSON.stringify(result), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=15' }
      });
    }, 0);
  } catch (error) {
    return new Response(JSON.stringify({ items: [], error: `Failed to fetch proceedings: ${error.message}` }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
  }
}

function parseTweetDescription(html, instance) {
  if (!html) return { tweetHtml: '', tweetImages: [], cardImage: null, quoteAuthor: null, quoteHtml: null, quoteUrl: null };

  const escaped = instance.replace(/\./g, '\\.');
  const rewriteUrl = url =>
    url.replace(new RegExp(`https?://${escaped}/`), 'https://twitter.com/').replace(/#m$/, '');

  // Split at <hr/>; everything before is the main tweet, after is quote tweet
  const [mainPart = '', quotePart = ''] = html.split(/<hr\s*\/?>/i);

  // Extract first <p> as tweet HTML
  const pMatch = mainPart.match(/<p>([\s\S]*?)<\/p>/i);
  let tweetHtml = pMatch ? pMatch[1] : mainPart.replace(/<(?!br)[^>]+>/g, '').trim();

  // Rewrite hrefs, add target=_blank, strip title attrs
  tweetHtml = tweetHtml
    .replace(/href="([^"]+)"/g, (_, h) => `href="${rewriteUrl(h)}"`)
    .replace(/<a /g, '<a target="_blank" rel="noopener" ')
    .replace(/ title="[^"]*"/g, '')
    .replace(/<br\s*\/?>/gi, '<br>');

  // Collect images from full description
  const tweetImages = [], cardImageArr = [];
  for (const [, src] of html.matchAll(/<img\s+src="([^"]+)"/g)) {
    const absolute = src.startsWith('http') ? src : `https://${instance}${src}`;
    const proxied = `https://api.evanhollander.org/house-floor/api/img-proxy?v=2&url=${encodeURIComponent(absolute)}`;
    if (src.includes('card_img')) { if (!cardImageArr.length) cardImageArr.push(proxied); }
    else if (src.includes('/pic/')) tweetImages.push(proxied);
  }

  // Extract quote tweet from blockquote in quotePart
  let quoteAuthor = null, quoteHtml = null, quoteUrl = null;
  const bqMatch = quotePart.match(/<blockquote>([\s\S]*?)<\/blockquote>/i);
  if (bqMatch) {
    const bqInner = bqMatch[1];
    const authorM = bqInner.match(/<b>([^<]+)<\/b>/);
    quoteAuthor = authorM ? authorM[1].trim() : null;
    const qpM = bqInner.match(/<p>([\s\S]*?)<\/p>/i);
    if (qpM) {
      quoteHtml = qpM[1]
        .replace(/href="([^"]+)"/g, (_, h) => `href="${rewriteUrl(h)}"`)
        .replace(/<a /g, '<a target="_blank" rel="noopener" ')
        .replace(/ title="[^"]*"/g, '')
        .replace(/<br\s*\/?>/gi, '<br>');
    }
    // Extract the URL of the quoted tweet from the main tweet body;
    // nitter appends a link to the quoted status at the end of mainPart before <hr/>
    const allStatusLinks = [...mainPart.matchAll(/href="([^"]*\/status\/[^"#]+)"/gi)];
    if (allStatusLinks.length) { const q = rewriteUrl(allStatusLinks[allStatusLinks.length - 1][1]); quoteUrl = /^https:\/\/twitter\.com\/\w{1,15}\/status\/\d+$/.test(q) ? q : null; }
  }

  return { tweetHtml, tweetImages, cardImage: cardImageArr[0] || null, quoteAuthor, quoteHtml, quoteUrl };
}


// A Nitter instance can stay up long after it stops ingesting: nitter.perennialte.ch
// answered 200 with 81 well-formed items for four days, every one of them frozen at
// 15 Sep 2026. Structural checks all passed, the fetch never failed, and kvCache
// wrote the dead feed to KV as fresh -- so the panel showed four-day-old posts with
// no indication anything was wrong. Liveness is not freshness; test the dates.
//
// Returns the age in ms of the newest item, or Infinity if no date can be read.
function feedAgeMs(xml) {
  const dates = [...xml.matchAll(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/gi)]
    .map(m => Date.parse(m[1].trim()))
    .filter(t => Number.isFinite(t));
  if (!dates.length) return Infinity;
  return Date.now() - Math.max(...dates);
}

// Reporters on this list post through recesses and weekends, so a feed whose newest
// item predates this is stalled rather than quiet. Generous on purpose: rejecting a
// merely quiet feed costs more than accepting one that is a few hours behind.
const MAX_FEED_AGE_MS = 48 * 60 * 60 * 1000;

// True when the body is a usable, currently-updating RSS feed.
function usableFeed(xml) {
  if (!xml || xml.includes('RSS feed is disabled') || xml.includes('Error |') || !xml.includes('<item>')) return false;
  return feedAgeMs(xml) <= MAX_FEED_AGE_MS;
}

// Nitter instances are tried in order and the first that answers with a usable, current feed
// wins. `path` is what follows the instance name: a list is `i/lists/<id>`, a profile is the
// handle.
async function fetchNitterFeed(path) {
  for (const instance of NITTER_INSTANCES) {
    try {
      const xml = await fetchRSSFeed(`https://${instance}/${path}/rss`, 6000);
      if (!usableFeed(xml)) continue;
      return { rawXml: xml, usedInstance: instance };
    } catch (_) { continue; }
  }
  return null;
}

// Non-ok on purpose: a 200 with an empty array is indistinguishable from "the reporters have
// not posted", and for the list it would let kvCache overwrite the last good feed with
// nothing. Failing here makes kvCache serve the previous body instead, and tells the client
// the feed is unavailable.
function tweetFeedUnavailable() {
  return new Response(
    JSON.stringify({ tweets: [], error: 'upstream-unavailable', source: 'nitter' }),
    { status: 503, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

// One Nitter RSS feed, as the posts the board draws. The list and a single profile are the
// same feed in the same shape, so one parser serves both; they differ only in what to call a
// post whose link does not name its author (`fallbackHandle`, given the dc:creator).
function parseTweetFeed(rawXml, usedInstance, fallbackHandle) {
  const getTag = (tag, xml) => {
    const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`));
    return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() : '';
  };

  return (rawXml.match(/<item[^>]*>[\s\S]*?<\/item>/g) || []).slice(0, 30).map((itemXml) => {
    const creator = getTag('dc:creator', itemXml);
    let title = getTag('title', itemXml);
    const description = getTag('description', itemXml);
    const rawLink = getTag('link', itemXml).replace(/^https?:\/\/[^/]+\//, 'https://twitter.com/').replace(/#m$/, '');
    // a feed is someone else's: a tweet's link is a tweet's link, or it is nothing (it goes into an href)
    const link = /^https:\/\/twitter\.com\/\w{1,15}\/status\/\d+$/.test(rawLink) ? rawLink : '';
    const pubDate = getTag('pubDate', itemXml);

    // RT and reply detection
    let isRT = false, rtBy = null, isReply = false, replyTo = null;
    const rtM = title.match(/^RT by (@\w+):\s*/);
    if (rtM) { isRT = true; rtBy = rtM[1]; title = title.slice(rtM[0].length); }
    const replyM = title.match(/^R to (@\w+):\s*/);
    if (replyM) { isReply = true; replyTo = replyM[1]; title = title.slice(replyM[0].length); }

    // Handle from the link, else whatever the caller says a nameless post is
    const hM = link.match(/twitter\.com\/(\w{1,15})\/status\/\d+/);
    const fallback = String(fallbackHandle(creator) || '');
    const handle = hM ? `@${hM[1]}` : (/^@\w{1,15}$/.test(fallback) ? fallback : '');   // it goes into an href and an img src on the board

    let relativeTime = '';
    try {
      const diff = Math.floor((Date.now() - new Date(pubDate).getTime()) / 60000);
      relativeTime = diff < 1 ? 'now' : diff < 60 ? `${diff}m` : diff < 1440 ? `${Math.floor(diff / 60)}h` : `${Math.floor(diff / 1440)}d`;
    } catch (_) {}

    const { tweetHtml, tweetImages, cardImage, quoteAuthor, quoteHtml, quoteUrl } = parseTweetDescription(description, usedInstance);
    return { handle, relativeTime, pubDate, link, isRT, rtBy, isReply, replyTo, title, html: tweetHtml, images: tweetImages, cardImage, quoteAuthor, quoteHtml, quoteUrl };
  });
}

async function handleTweets(env) {
  return kvCache(env, 'tweets-feed-v3', 120, async () => {
    const feed = await fetchNitterFeed(`i/lists/${FLOOR_REPORTERS_LIST_ID}`);
    if (!feed) return tweetFeedUnavailable();
    const tweets = parseTweetFeed(feed.rawXml, feed.usedInstance, (creator) => creator || '');
    return new Response(JSON.stringify({ tweets }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=120' }
    });
  }, 300);
}

// A single user's Nitter profile feed, in the same shape as the list.
async function handleUserTweets(handle) {
  const feed = await fetchNitterFeed(handle);
  if (!feed) return tweetFeedUnavailable();
  const tweets = parseTweetFeed(feed.rawXml, feed.usedInstance, () => `@${handle}`);
  return new Response(JSON.stringify({ tweets }), {
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' }
  });
}

async function handleImageProxy(request) {
  const url = new URL(request.url);
  const imageUrl = url.searchParams.get('url');
  if (!imageUrl) return new Response('Missing url', { status: 400, headers: CORS_HEADERS });

  // Nitter /pic/ URLs encode the Twitter CDN path directly.
  // e.g. http://nitter.x/pic/media%2FXXX.jpg → https://pbs.twimg.com/media/XXX.jpg
  // Fetch from pbs.twimg.com directly to bypass Cloudflare bot protection on nitter.
  let fetchUrl;
  const picMatch = imageUrl.match(/\/pic\/(.+)$/);
  if (picMatch) {
    let path;
    try { path = decodeURIComponent(picMatch[1]); } catch (_) { return new Response('Bad request', { status: 400, headers: CORS_HEADERS }); }
    // only the places Twitter keeps pictures: this is a picture proxy, not a way to read any path on its host
    if (!/^(media|card_img|tweet_video_thumb|amplify_video_thumb|ext_tw_video_thumb|profile_images)\/[\w./%~:=?&@-]*$/.test(path) || path.includes('..')) return new Response('Forbidden', { status: 403, headers: CORS_HEADERS });
    fetchUrl = `https://pbs.twimg.com/${path}`;
  } else {
    // Fallback: only allow known nitter hostnames
    let allowed = false;
    try { const p = new URL(imageUrl); allowed = NITTER_INSTANCES.some(i => p.hostname === i); } catch (_) {}
    if (!allowed) return new Response('Forbidden', { status: 403, headers: CORS_HEADERS });
    fetchUrl = imageUrl;
  }

  try {
    const resp = await fetch(fetchUrl, { signal: AbortSignal.timeout(8000) });
    const type = resp.headers.get('content-type') || '';
    // an upstream error or a page that is not a picture is not passed on as one (it used to go out as a 200 and be kept for a day)
    // raster pictures only: an SVG can carry script, and it would run as this origin
    if (!resp.ok || !/^image\/(jpe?g|png|gif|webp|avif)\b/i.test(type)) return new Response('Failed', { status: 502, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } });
    return new Response(resp.body, {
      headers: { ...CORS_HEADERS, 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=86400' }
    });
  } catch (e) { return new Response('Failed', { status: 502, headers: CORS_HEADERS }); }
}




// Helper function to get current week range through Friday
const W_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function wFmtDate(d) {
    return `${String(d.getDate()).padStart(2, '0')} ${W_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function getWeekRange(date) {
    const today = new Date(date);
    const day = today.getDay();

    let startOfWeek = new Date(today);
    if (day === 0) startOfWeek.setDate(today.getDate() - 6);
    else if (day === 6) startOfWeek.setDate(today.getDate() - 5);
    else startOfWeek.setDate(today.getDate() - (day - 1));

    const friday = new Date(startOfWeek);
    friday.setDate(startOfWeek.getDate() + 4);

    // "18 May – 22 May 2026"
    const startStr = `${String(startOfWeek.getDate()).padStart(2, '0')} ${W_MONTHS[startOfWeek.getMonth()]}`;
    const endStr = `${String(friday.getDate()).padStart(2, '0')} ${W_MONTHS[friday.getMonth()]} ${friday.getFullYear()}`;
    return `${startStr} – ${endStr}`;
}

function getWeekRangeForDate(date) {
    const current = new Date(date);
    const day = current.getUTCDay();
    // Normalize to UTC midnight so getTime() comparisons work across entries
    const start = new Date(Date.UTC(
        current.getUTCFullYear(), current.getUTCMonth(), current.getUTCDate()
    ));
    if (day === 0) {
        start.setUTCDate(start.getUTCDate() - 6);
    } else {
        start.setUTCDate(start.getUTCDate() - (day - 1));
    }
    const end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 4);
    return { start, end };
}

// WHICH WEEK'S SCHEDULE THE BILLS PANEL SHOWS (the House posts "Text of Bills to Be Considered the Week of ..." days ahead and updates it). A weekend belongs to the coming week, so
// on Saturday the next Monday's schedule is the one that matters. And when the House posted nothing for this week (a district work period) but has posted the next one, that is the
// one to show: before this, a recess week with next week's schedule already out answered with an empty panel. `feedWeekStarts` are the Mondays (ms) the feed has schedules for; `live`
// is false for a past date asked for by the time machine, which keeps the plain calendar week. Returns the Monday (UTC midnight); the callers fall back to the week before it.
function pickBillsWeekStart(referenceDate, feedWeekStarts, live) {
  const ref = new Date(referenceDate);
  if (live) {
    const dow = ref.getUTCDay();
    if (dow === 6) ref.setUTCDate(ref.getUTCDate() + 2);
    else if (dow === 0) ref.setUTCDate(ref.getUTCDate() + 1);
  }
  const start = getWeekRangeForDate(ref).start;
  if (!live) return start;
  const next = new Date(start);
  next.setUTCDate(next.getUTCDate() + 7);
  const has = (t) => (feedWeekStarts || []).includes(t);
  return !has(start.getTime()) && has(next.getTime()) ? next : start;
}
// Measures the Clerk's floor log shows the House taking up that the Majority Leader's schedule never listed (see the call in handleBills). `titles` and `statuses` are what
// extractBillStatusesFromProceedings read from the week's days; `onSchedule` is every card the schedule produced. Exported for test/off-schedule.test.mjs.
function offScheduleBills(onSchedule, titles, statuses, dates = {}, moments = {}) {
  const key = (id) => String(id || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  // the Clerk's text arrives with its dash and apostrophes as numeric entities (&#x2014;), which the row reader leaves as they are
  const unentity = (s) => String(s || '').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const have = new Set(onSchedule.map((b) => key(b.id)));
  const out = [];
  for (const [id, raw] of Object.entries(titles)) {
    if (have.has(key(id))) continue;
    const text = unentity(raw);
    // taken up on the floor, not merely named: a "Considered ..." row, a debate, or a resumed consideration
    if (!/\bConsider(?:ed|ation)\b[^.]{0,40}\b(?:as|under|from|initiated|resumed)|proceeded with[^.]{0,40}debate|resumed consideration/i.test(text) && !statuses[id]) continue;
    const q = text.match(/[\u2014\u2013-]\s*"\s*([^"]+?)\s*"/);
    const title = q ? q[1].replace(/\s+([.,;:)])/g, '$1').replace(/\(\s+/g, '(').replace(/\s+/g, ' ').trim() : '';
    const st = statuses[id];
    out.push({
      id: id.replace(/^H\.Res\./i, 'H. Res. ').replace(/\s+/g, ' ').trim(),
      title,
      isRule: false,
      description: '',
      status: st ? st.status : 'scheduled',
      latestAction: st ? st.statusText : 'Considered on the floor',
      latestActionDate: dates[id] || null,
      debateAt: (moments[id] && moments[id].debateAt) || null,
      considered: true,
      offSchedule: true,
      actionSource: 'proceedings',
      actionSourceUrl: st ? (st.sourceUrl || null) : null,
    });
  }
  return out;
}

export { congressAt, pickBillsWeekStart, extractBillStatusesFromProceedings, offScheduleBills, congressFloorStatus, congressStatusIsThisWeek, proceedingsSignature, basicsEnrichment, cgConstrained };

// ── Proceedings → Bill Status ────────────────────────────────────────────────
// Convert a Congress.gov bill URL to our canonical bill ID string.
// e.g. ".../house-bill/5317" → "H.R. 5317"
const CONGRESS_URL_PREFIX = {
  'house-bill':                  'H.R.',
  'senate-bill':                 'S.',
  'house-concurrent-resolution': 'H.Con.Res.',
  'house-joint-resolution':      'H.J.Res.',
  'house-resolution':            'H.Res.',   // actual Congress.gov URL segment
  'house-simple-resolution':     'H.Res.',   // alias, just in case
  'senate-concurrent-resolution':'S.Con.Res.',
  'senate-joint-resolution':     'S.J.Res.',
  'senate-resolution':           'S.Res.',   // actual Congress.gov URL segment
  'senate-simple-resolution':    'S.Res.',   // alias, just in case
  // Short prefixes used in Congress.gov URLs (e.g., /119/HR/7401)
  'hr':                          'H.R.',
  's':                           'S.',
  'hconres':                     'H.Con.Res.',
  'hjres':                       'H.J.Res.',
  'hres':                        'H.Res.',
  'sconres':                     'S.Con.Res.',
  'sjres':                       'S.J.Res.',
  'sres':                        'S.Res.',
};
function congressUrlToBillId(url) {
  const m = url.match(/congress\.gov\/bill\/[^/]+\/([^/?#]+)\/(\d+)/i);
  if (!m) return null;
  const prefix = CONGRESS_URL_PREFIX[m[1].toLowerCase()];
  return prefix ? `${prefix} ${m[2]}` : null;
}

// Fetch House floor actions for every session day this week (Monday through today, ET).
// Checking the full week prevents bills passed earlier in the week from losing their
// status on later page loads when Congress.gov lags or the KV cache hasn't warmed yet.
// Returns { "H.R. 5317": { status: "passed", statusText: "Passed 405-0" }, ... }
// Later days win over earlier days (spread order: oldest first, today last).
// `scheduleWeekStart` (a Monday, as a Date) is the week of the schedule being served. When that is an EARLIER week than this one (the Majority Leader has posted nothing for the new week, so the
// last schedule is served, as in Thanksgiving week), that week's days are read instead, or its voice votes and roll calls would be missed and its bills would read "Scheduled" for good.
async function fetchProceedingsBillStatuses(scheduleWeekStart) {
  try {
    const now = new Date();
    const etOffset = (now.getUTCMonth() >= 2 && now.getUTCMonth() <= 10) ? -4 : -5;
    const etNow = new Date(now.getTime() + etOffset * 3600000);

    const fmtClerk = (d) => {
      const mm   = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd   = String(d.getUTCDate()).padStart(2, '0');
      const yyyy = d.getUTCFullYear();
      return `${mm}/${dd}/${yyyy}`;
    };

    // Build list of dates from Monday through today (ET), skipping weekends.
    const dow = etNow.getUTCDay(); // 0=Sun … 6=Sat
    const daysFromMon = dow === 0 ? 6 : dow === 6 ? 5 : dow - 1;
    const dates = [];
    const thisMonday = new Date(Date.UTC(etNow.getUTCFullYear(), etNow.getUTCMonth(), etNow.getUTCDate() - daysFromMon));
    if (scheduleWeekStart instanceof Date && !Number.isNaN(scheduleWeekStart.getTime()) && scheduleWeekStart.getTime() < thisMonday.getTime()) {
      for (let i = 0; i < 5; i++) dates.push(new Date(Date.UTC(scheduleWeekStart.getUTCFullYear(), scheduleWeekStart.getUTCMonth(), scheduleWeekStart.getUTCDate() + i)));   // Monday to Friday of the schedule's week
    } else if (scheduleWeekStart instanceof Date && !Number.isNaN(scheduleWeekStart.getTime()) && scheduleWeekStart.getTime() > thisMonday.getTime()) {
      // the week served has not begun (a weekend serves the coming week): nothing has been taken up in it, and last week's floor log is not its log
    } else {
      for (let i = daysFromMon; i >= 0; i--) {
        const d = new Date(etNow);
        d.setUTCDate(etNow.getUTCDate() - i);
        const wd = d.getUTCDay();
        if (wd !== 0 && wd !== 6) dates.push(d); // skip Sat/Sun
      }
    }

    const responses = await Promise.all(
      dates.map(d =>
        fetch(`https://clerk.house.gov/FloorSummary/ViewFloorActions?date=${encodeURIComponent(fmtClerk(d))}`,
          { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HouseMonitor/1.0)' } })
          .then(r => ({ d, r }))
          .catch(() => ({ d, r: null }))
      )
    );

    // Merge oldest→newest so today's data takes precedence.
    let merged = {};
    let mergedTitles = {};
    let mergedMoments = {};
    let mergedDates = {};   // the last day each measure is named, as YYYY-MM-DD (the card's date for a measure the schedule does not list)
    for (const { d, r } of responses) {
      if (!r?.ok) continue;
      const url = `https://clerk.house.gov/FloorSummary/ViewFloorActions?date=${encodeURIComponent(fmtClerk(d))}`;
      const { statuses, titles, moments } = extractBillStatusesFromProceedings(await r.text(), url);
      merged = { ...merged, ...statuses };
      mergedMoments = { ...mergedMoments, ...moments };   // oldest day first, so a debate resumed on a later day is the later one
      mergedTitles = { ...mergedTitles, ...titles };
      const iso = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
      for (const id of Object.keys(titles)) mergedDates[id] = iso;
    }
    return { statuses: merged, titles: mergedTitles, dates: mergedDates, moments: mergedMoments };
  } catch { return { statuses: {}, titles: {}, dates: {}, moments: {} }; }
}

// Wording of an outcome line and how specific it is; both live in
// lib/floor-status.js beside the row predicates that decide what a row means.
const formatVoteDetail = (d) => globalThis.FloorStatus.formatVoteDetail(d);
const statusTextDetail = (t) => globalThis.FloorStatus.statusTextDetail(t);

function extractBillStatusesFromProceedings(html, sourceUrl = null) {
  const statuses = {};
  // Text seen alongside each bill link, keyed by bill id. Used to resolve
  // schedule entries the Whip published before the resolution was numbered
  // (see resolveUnnumberedResolutions).
  const titles = {};

  // Parse each activity row: extract plain-text description + any Congress.gov bill link
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const rows = [];
  let rowMatch;
  while ((rowMatch = rowRegex.exec(html)) !== null) {
    const row = rowMatch[1];
    const tdMatch = row.match(/<td[^>]*data-label="Activity"[^>]*>([\s\S]*?)<\/td>/i);
    if (!tdMatch) continue;
    const tdContent = tdMatch[1];

    // Extract Congress.gov bill link (rel="bill"); this is how we identify which bill
    const billLinkMatch = tdContent.match(/href="(https?:\/\/www\.congress\.gov\/bill\/[^"]+)"/i);
    const billId = billLinkMatch ? congressUrlToBillId(billLinkMatch[1]) : null;

    // Extract description (prefer hidden span which has full untruncated text)
    const hiddenSpan = tdContent.match(/<span[^>]*style="display:none;"[^>]*>([\s\S]*?)<\/span>/i);
    const raw = hiddenSpan ? hiddenSpan[1] : tdContent;
    const description = decodeHtmlEntities(raw).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

    // The row's own time: a hidden span in the Time cell reads "11/17/2026 16:33:52", Eastern. It is the time of the ACTION (the House Docs list's update time, which the card used to show, is
    // when the Majority Leader's schedule was last edited: 17 November 2026 the card gave H.R. 8483's vote request as 5:24 PM, an hour and nine minutes after the Clerk logged it at 4:33 PM).
    const tm = row.match(/data-label="Time"[^>]*>\s*<span[^>]*display:\s*none[^>]*>\s*(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}:\d{2}:\d{2})\s*<\/span>/i);
    const atMs = tm && globalThis.Replay ? globalThis.Replay.etMs(`${tm[3]}-${tm[1]}-${tm[2]}T${tm[4]}`) : NaN;
    const at = Number.isNaN(atMs) ? null : new Date(atMs).toISOString();

    rows.push({ billId, description, at });
    if (billId) titles[billId] = ((titles[billId] || '') + ' ' + description).trim();
  }

  // Rows are in reverse-chronological order.
  // Pattern for suspension votes (typical):
  //   [i-1] "Motion to reconsider laid on the table..."
  //   [i]   "On motion to suspend the rules and pass... Agreed to by Yeas and Nays: 405-0"  ← outcome, NO bill link
  //   [i+1] "Considered as unfinished business. <bill link>"  ← HAS bill link
  // So for each outcome row, look up to 3 rows away for the associated bill link.

  // Returns true if a row description is itself an outcome (postponed or passage
  // motion). Used to bound the bill-link search so we don't cross into another
  // outcome's territory and grab the wrong bill.
  const isOutcomeRow = (desc) => globalThis.FloorStatus.isOutcomeRow(desc);

  // Extract a bill ID mentioned inline in plain text (e.g. "H.R. 1234" in the
  // postponed description). Used as a fallback before searching nearby rows.
  const inlineBillId = (desc) => {
    const m = desc.match(/\b(H\.R\.|S\.|H\.Res\.|H\.J\.Res\.|H\.Con\.Res\.|S\.Res\.|S\.J\.Res\.|S\.Con\.Res\.)\s*(\d+)/i);
    return m ? `${m[1].replace(/\s+/g, '')} ${m[2]}` : null;
  };

  // Search for the associated bill link within a window around row i, stopping
  // early if another outcome row is encountered (to avoid cross-contamination).
  const findBillId = (i, fwdLimit, bwdLimit) => {
    if (rows[i].billId) return rows[i].billId;
    for (let j = 1; j <= fwdLimit; j++) {
      const r = rows[i + j];
      if (!r) break;
      if (j > 1 && isOutcomeRow(r.description)) break;
      if (r.billId) return r.billId;
    }
    for (let j = 1; j <= bwdLimit; j++) {
      const r = rows[i - j];
      if (!r) break;
      if (isOutcomeRow(r.description)) break;
      if (r.billId) return r.billId;
    }
    return null;
  };

  // The vote that finally disposes of postponed Senate amendments is written as a
  // bare line; "On motion that the House agree to the Senate amendments Agreed to
  // by the Yeas and Nays: 262 - 159 (Roll no. 308)"; with no bill link, no bill
  // number, and none of the "Considered as unfinished business. <bill>" rows that
  // let findBillId resolve a suspension. The only row that names the measure is the
  // postponement this vote resolves, and the question ("agreeing to the Senate
  // amendments") can belong to just one measure on a given day. H.R. 5334 passed
  // 262-159 and sat on "Recorded vote requested; postponed" all week for want of
  // this pairing.
  const isSenateAmendmentQuestion = (desc) => globalThis.FloorStatus.isSenateAmendmentQuestion(desc);
  let _deferredSenateAmendment;
  const deferredSenateAmendmentBill = () => {
    if (_deferredSenateAmendment !== undefined) return _deferredSenateAmendment;
    const ids = new Set();
    for (const r of rows) {
      if (!isSenateAmendmentQuestion(r.description)) continue;
      if (!globalThis.FloorStatus.isPostponement(r.description)) continue;
      const id = r.billId || inlineBillId(r.description);
      if (id) ids.add(id);
    }
    // Two measures postponed on Senate amendments the same day would make the
    // pairing a guess; leave those to the ordinary search rather than guess.
    _deferredSenateAmendment = ids.size === 1 ? [...ids][0] : null;
    return _deferredSenateAmendment;
  };

  for (let i = 0; i < rows.length; i++) {
    const { description } = rows[i];

    // Recorded vote requested and deferred to a later vote series. The Clerk
    // posts these as "POSTPONED PROCEEDINGS - ... further proceedings on <bill>
    // were postponed." The bill link may be in this row or nearby. Maps to the
    // "roll-call" (VOTE REQUESTED) status, which outranks 'scheduled' but must
    // never displace the vote that later resolved it; see the guard below.
    // The Speaker's standing notice at the top of the day; "votes on suspensions,
    // if ordered, will be postponed"; sounds exactly like this and is not it. It
    // names no measure and concerns votes not yet ordered.
    const isPostponed = globalThis.FloorStatus.isPostponement(description) &&
      !globalThis.FloorStatus.isBlanketSuspensionNotice(description);
    if (isPostponed) {
      // Prefer inline bill ID from description text; fall back to nearby rows.
      const pid = rows[i].billId || inlineBillId(description) || findBillId(i, 6, 3);
      if (pid) {
        // Rows run newest-first, so any passage or failure this loop has already
        // recorded happened AFTER this postponement; it is the deferred vote
        // finally being taken. Overwriting it unconditionally is what made four
        // measures that had passed on the floor read "Recorded vote requested;
        // postponed" for the rest of the week; on suspensions the same bug was
        // hidden by the KV ratchet's already-persisted terminal status.
        const existing = statuses[pid];
        if (!existing || !TERMINAL_STATUSES.has(existing.status)) {
          statuses[pid] = { status: 'roll-call', statusText: 'Recorded vote requested; postponed', sourceUrl, at: rows[i].at };
        }
      }
      continue;
    }

    // Only process rows that are actual bill passage/failure motions
    // Tabling reads backwards from everything else here: agreeing to the motion
    // kills the measure. Handled before the passage branch so that "Agreed to"
    // cannot be read as passage; it would have reported a buried resolution as
    // having passed the House.
    if (globalThis.FloorStatus.isTablingMotion(description)) {
      const agreed = /(agreed to)\b/i.test(description) && !/not agreed to|failed/i.test(description);
      const tid = findBillId(i, 6, 3);
      if (tid && agreed) {
        const detail = formatVoteDetail(description);
        const prev = statuses[tid];
        if (!prev || prev.status !== 'passed') {
          statuses[tid] = {
            status: 'disposed',
            statusText: detail ? `Tabled ${detail}` : 'Tabled',
            sourceUrl,
            at: rows[i].at,
          };
        }
      }
      continue;
    }

    // Referral reads like tabling: agreeing to the motion ends the resolution's run on the floor without adopting it. Recorded as the terminal status 'disposed' (a grey dash on the
    // card), with the words saying what happened ("Referred (Roll Call 317): 211-204"). A referral that fails leaves the resolution where it was.
    if (globalThis.FloorStatus.isReferralMotion(description)) {
      const agreed = /(agreed to)\b/i.test(description) && !/not agreed to|failed/i.test(description);
      const rid = findBillId(i, 6, 0);   // forward only (the rows after it in the feed are the ones before it in time): the row BEFORE it in time can be another measure's
      if (rid && agreed) {
        const detail = formatVoteDetail(description);
        const prev = statuses[rid];
        if (!prev || prev.status !== 'passed') {
          statuses[rid] = { status: 'disposed', statusText: detail ? `Referred ${detail}` : 'Referred', sourceUrl, at: rows[i].at };
        }
      }
      continue;
    }

    if (!globalThis.FloorStatus.isPassageMotion(description)) continue;

    let status, statusText;
    if (/(agreed to|passed)\b/i.test(description) && !/not agreed to|failed/i.test(description)) {
      status = 'passed';
      const detail = formatVoteDetail(description);
      if (/voice vote|without objection/i.test(description)) {
        statusText = 'Passed (voice vote)';
      } else {
        statusText = detail ? `Passed ${detail}` : 'Passed';
      }
    } else if (/\b(failed|not agreed to)\b/i.test(description)) {
      status = 'failed';
      const detail = formatVoteDetail(description);
      statusText = detail ? `Failed ${detail}` : 'Failed';
    } else {
      continue;
    }

    // Find the bill ID for this passage motion. The bill-link row ("Considered
    // as unfinished business. H.R. ####") follows the passage in the reverse-
    // chronological feed, but intervening rows (motion to recommit, previous
    // question, etc.) can push it several rows down; so search forward up to 6
    // rows first, then a smaller backward window. Stop at outcome boundaries.
    let billId = findBillId(i, 6, 3);
    // A row that carries its own link needs no help; one that does not, and that
    // votes on Senate amendments, is the deferred question above.
    if (!rows[i].billId && isSenateAmendmentQuestion(description)) {
      billId = deferredSenateAmendmentBill() || billId;
    }

    if (billId && status) {
      const existing = statuses[billId];
      // "passed" and "failed" are final; don't downgrade
      if (!existing || existing.status !== 'passed') {
        statuses[billId] = { status, statusText, sourceUrl, at: rows[i].at };
      }
    }
  }

  // When each measure's debate began, from the Clerk's own row: "DEBATE - The House proceeded with forty minutes of debate on H.R. 9600." The earliest such row of the day (rows run newest first).
  // The bill modal links to this moment in the Time Machine, so a reader can watch the debate before a vote.
  const moments = {};
  for (const r of rows) {
    if (!r.billId || !r.at || !/^DEBATE\s*-\s*The House proceeded with/i.test(r.description)) continue;
    if (!moments[r.billId] || r.at < moments[r.billId].debateAt) moments[r.billId] = { debateAt: r.at };
  }
  return { statuses, titles, moments };
}
// ─────────────────────────────────────────────────────────────────────────────

// Map bill ID string to Congress.gov type slug
function billIdToCongressType(billId) {
  // Normalize spaces within type abbreviation: "H. Res." → "H.Res.", "H. Con. Res." → "H.Con.Res."
  const norm = billId.trim().replace(/([A-Z])\.\s+(?=[A-Z])/gi, '$1.');
  const m = norm.match(/^(H\.R\.|H\.Con\.Res\.|H\.J\.Res\.|H\.Res\.|S\.Con\.Res\.|S\.J\.Res\.|S\.Res\.|S\.)\s*(\d+)$/i);
  if (!m) {
    // the plain forms too: "s4080", "hr 1234", "hjres-5"
    const q = norm.match(/^(hr|hres|hjres|hconres|s|sres|sjres|sconres)[\s-]*(\d+)$/i);
    return q && Number(q[2]) >= 1 && Number(q[2]) <= 20000 ? { type: q[1].toLowerCase(), number: String(Number(q[2])) } : null;
  }
  const typeMap = {
    'h.r.': 'hr', 'h.con.res.': 'hconres', 'h.j.res.': 'hjres',
    'h.res.': 'hres', 's.': 's', 's.con.res.': 'sconres',
    's.j.res.': 'sjres', 's.res.': 'sres',
  };
  const slug = typeMap[m[1].toLowerCase()];
  return slug && Number(m[2]) >= 1 && Number(m[2]) <= 20000 ? { type: slug, number: String(Number(m[2])) } : null;   // a Congress holds well under 20,000 of a type
}

// GovInfo "link service" → redirects to the latest official version PDF of a bill
// (e.g. .../link/bills/119/hr/8646?link-type=pdf → BILLS-119hr8646rh.pdf). Used as a
// fallback when the schedule feed didn't carry a direct floor-text PDF for a bill.
function billIdToGovInfoPdf(billId) {
  const parsed = billIdToCongressType(billId);
  if (!parsed) return null;
  return `https://www.govinfo.gov/link/bills/${CURRENT_CONGRESS}/${parsed.type}/${parsed.number}?link-type=pdf`;
}

// The Congress.gov responses a bill was enriched from, kept as received for the bill modal's source popover
// (lib/source-pop.js), so opening it costs no Congress.gov request. Two keys per bill: `meta` (record, cosponsors, committees)
// and `summaries`, written by whatever fetched them, House or Senate. Stored as { parts: [{ request, json }] } with the API key
// scrubbed from every string; the request is as made, without the key. A bill enriched before this existed has none until it is
// next fetched, and the popover says so.
function billRawKey(billId, part) {
  const p = billIdToCongressType(billId || '');
  return p ? `bill-raw-v1:${CURRENT_CONGRESS}-${p.type}-${p.number}:${part}` : null;
}
async function saveBillRaw(env, billId, part, parts) {
  const key = billRawKey(billId, part);
  if (!key || !env?.HLS_CACHE || !parts.length || !_congressApiKey) return;
  try {
    const body = JSON.stringify({ at: Date.now(), parts }).split(_congressApiKey).join('');
    await kvPutIfChanged(env, key, body, () => env.HLS_CACHE.put(key, body, { expirationTtl: KV_STORAGE_TTL }),
      (raw) => { const at = raw && /^\{"at":(\d+),/.exec(raw); return at ? { body: raw, at: +at[1] } : null; });
  } catch { /* the popover just has less to show */ }
}

async function fetchCongressBillSummary(billId, env) {
  const parsed = billIdToCongressType(billId);
  if (!parsed) return null;
  try {
    // format=json is explicit; without it the API may return XML causing resp.json() to throw.
    // limit=5 so we can try all available summaries if the first has empty text.
    const shown = `https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/${parsed.type}/${parsed.number}/summaries?format=json&limit=5&sort=updateDate+desc`;
    const resp = await cgFetch(`${shown}&api_key=${_congressApiKey}`, {
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    // 429/5xx = transient failure → throw so the caller doesn't cache null
    if (resp.status === 429 || resp.status >= 500) throw new Error(`HTTP ${resp.status}`);
    if (!resp.ok) return null; // 404 etc. = genuinely no summary
    const data = await resp.json();
    await saveBillRaw(env, billId, 'summaries', [{ request: `GET ${shown}`, json: data }]);
    const summaries = data.summaries || [];
    // Try all returned summaries; pick the first one with non-empty text after stripping
    for (const s of summaries) {
      const raw = s.text || '';
      // Strip HTML tags then strip leading bill citation ("H.R. 1234—" or "H.R. 1234 (119th Congress)—")
      let text = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      text = text.replace(/^(?:H\.R\.|S\.|H\.Res\.|S\.Res\.|H\.Con\.Res\.|S\.Con\.Res\.|H\.J\.Res\.|S\.J\.Res\.)\s*\d+(?:\s*\([^)]*\))?\s*[—–\-:]\s*/i, '');
      if (text.length > 20) return text; // ignore stub entries shorter than a real sentence
    }
    return null;
  } catch (e) {
    // Re-throw transient errors so the enrichment cache skips storing null
    if (e.message?.startsWith('HTTP 4') || e.message?.startsWith('HTTP 5') || e.name === 'TimeoutError') throw e;
    return null;
  }
}

// Congress.gov pages the cosponsors list at 250 at most, and the support bar needs every cosponsor's party, so a bill with
// more is read page by page. Takes the first page as received; returns the pages after it, as { request, json }, each request as
// made (no key). Capped at four more pages (1,250 cosponsors), far past any bill.
async function moreCosponsorPages(base, first, get) {
  const out = [];
  let have = (first?.cosponsors || []).length;
  const total = first?.pagination?.count || 0;
  while (have < total && out.length < 4) {
    const path = `/cosponsors?limit=250&offset=${have}`;
    const json = await get(path);
    const got = (json?.cosponsors || []).length;
    if (!got) break;
    out.push({ request: `GET ${base}${path}`, json });
    have += got;
  }
  return out;
}

// The Federal Register rule a Congressional Review Act resolution would overturn (lib/cra-rule.js): { url, title, date, agency }, or null when the title is
// not a CRA resolution's or the Federal Register has no rule of that name. Throws when the Federal Register cannot be reached, so a caller does not keep a
// "no rule" it never learned. The Federal Register API needs no key.
async function fetchCraRule(billTitle) {
  const cra = globalThis.CraRule.parse(billTitle);
  if (!cra) return null;
  const r = await fetch(globalThis.CraRule.searchUrl(cra.ruleTitle), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (r.status === 429 || r.status >= 500) throw new Error(`federalregister.gov HTTP ${r.status}`);
  if (!r.ok) return null;
  return globalThis.CraRule.pick((await r.json())?.results, cra.agency, cra.ruleTitle);
}

// The newest CBO cost estimate on a Congress.gov bill record (`cboCostEstimates`), as { url, title }, or nulls. The estimate's description says which version of
// the bill it priced ("As ordered reported by the House Committee on ... on May 14, 2026"), which is what the link's tooltip shows.
function latestCboEstimate(bill) {
  const list = (bill?.cboCostEstimates || []).filter((e) => e && /^https:\/\/www\.cbo\.gov\//.test(e.url || ''));
  list.sort((a, b) => String(b.pubDate || '').localeCompare(String(a.pubDate || '')));
  const e = list[0];
  return { url: e ? e.url : null, title: e ? [e.title, String(e.description || '').replace(/\s+/g, ' ').trim()].filter(Boolean).join(' - ') : null };
}

// The newest text version on a Congress.gov /text answer: { type, date, url } (a PDF where there is one). The API lists newest first, and a version not yet
// dated (an enrolled bill) leads the list, so the first entry is the current text.
function latestTextVersion(data) {
  const v = (data?.textVersions || [])[0];
  if (!v) return { type: null, date: null, url: null };
  const f = (v.formats || []).find((x) => x.type === 'PDF') || (v.formats || []).find((x) => x.type === 'Formatted Text') || (v.formats || [])[0];
  return { type: v.type || null, date: v.date ? String(v.date).slice(0, 10) : null, url: f?.url || null };
}

async function fetchBillMeta(billId, env) {
  const parsed = billIdToCongressType(billId);
  if (!parsed) return null;
  const base = `https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/${parsed.type}/${parsed.number}`;
  const apiKey = `?api_key=${_congressApiKey}`;
  // Network errors propagate as thrown exceptions; callers use safeFetchMeta to avoid caching null for transient failures
  const [billResp, cosponsorsResp, committeesResp, textResp] = await Promise.all([
    cgFetch(`${base}${apiKey}`, { headers: { 'Accept': 'application/json' } }),
    cgFetch(`${base}/cosponsors${apiKey}&limit=250`, { headers: { 'Accept': 'application/json' } }),
    cgFetch(`${base}/committees${apiKey}&limit=5`, { headers: { 'Accept': 'application/json' } }),
    cgFetch(`${base}/text${apiKey}&limit=20`, { headers: { 'Accept': 'application/json' } }),
  ]);
  if ([billResp, cosponsorsResp, committeesResp, textResp].some(r => r.status === 429 || r.status >= 500)) {
    throw new Error(`Congress.gov fetchBillMeta transient error: ${billResp.status}`);
  }
  const result = {};
  const raw = [];   // the responses as received, for the source popover (see saveBillRaw)
  if (billResp.ok) {
    try {
      const data = await billResp.json();
      raw.push({ request: `GET ${base}`, json: data });
      const s = (data.bill?.sponsors || [])[0];
      if (s) result.sponsor = { bioguideId: s.bioguideId, firstName: s.firstName, lastName: s.lastName, party: s.party, state: s.state, district: s.district ?? null };

      // Committee report: a stable PDF URL from the citation. Always set committeeReportUrl (even null)
      // so the enrichment cache knows "no report" vs "not yet checked" and doesn't re-fetch on every
      // warm load.
      const link = committeeReportLink((data.bill?.committeeReports || [])[0]?.citation);
      result.committeeReportUrl = link.url;
      result.committeeReportCitation = link.citation;
      // a Congressional Review Act resolution: the rule it would overturn. A failed lookup leaves the key out, so enrichment asks again.
      try {
        const rule = await fetchCraRule(data.bill?.title);
        result.ruleUrl = rule ? rule.url : null;
        result.ruleTitle = rule ? `${rule.agency ? rule.agency + ', ' : ''}${rule.date}: ${rule.title}` : null;
      } catch { /* asked again next time */ }
      result.policyArea = data.bill?.policyArea?.name || null;   // Congress.gov's primary subject, the badge by the bill's number in the modal
      const cbo = latestCboEstimate(data.bill);
      result.cboCostEstimateUrl = cbo.url;
      result.cboCostEstimateTitle = cbo.title;
    } catch {}
  }
  if (cosponsorsResp.ok) {
    try {
      const data = await cosponsorsResp.json();
      raw.push({ request: `GET ${base}/cosponsors?limit=250`, json: data });
      const more = await moreCosponsorPages(base, data, async (path) => {
        const r = await cgFetch(`${base}${path}&api_key=${_congressApiKey}`, { headers: { 'Accept': 'application/json' } });
        if (r.status === 429 || r.status >= 500) throw new Error(`Congress.gov fetchBillMeta transient error: ${r.status}`);
        return r.ok ? r.json() : null;
      });
      raw.push(...more);
      const everyone = [data, ...more.map(p => p.json)].flatMap(d => d.cosponsors || []);
      result.cosponsors = everyone.map(c => ({ bioguideId: c.bioguideId, firstName: c.firstName, lastName: c.lastName, party: c.party, state: c.state, district: c.district ?? null }));
      // Marks the list as read in full. Entries cached while the request was limit=100 hold exactly 100 for a bill that
      // had more, and lack this mark, which is how enrichment knows to read them again (see needsMeta).
      result.cosponsorsComplete = everyone.length >= (data.pagination?.count || 0);
    } catch {}
  }
  // The current text version (introduced, reported, engrossed ...), so the link goes to the text the House has and says which it is. Always set, null when none.
  result.textVersionUrl = null; result.textVersionType = null; result.textVersionDate = null;
  if (textResp.ok) {
    try {
      const data = await textResp.json();
      raw.push({ request: `GET ${base}/text?limit=20`, json: data });
      const t = latestTextVersion(data);
      result.textVersionUrl = t.url; result.textVersionType = t.type; result.textVersionDate = t.date;
    } catch {}
  }
  if (committeesResp.ok) {
    try {
      const data = await committeesResp.json();
      raw.push({ request: `GET ${base}/committees?limit=5`, json: data });
      // Keep the chamber. Congress.gov sends it and we were throwing it away, which
      // makes six of the twenty committees that turn up here unidentifiable: both
      // chambers have a Judiciary, a Rules, an Agriculture, an Armed Services and a
      // Veterans' Affairs, and "Judiciary Committee" alone does not say which.
      // systemCode carries it too—hsju00 vs ssju00—so it is the reliable one.
      result.committees = (data.committees || [])
        .filter(c => c.name)
        .map(c => ({ name: c.name, chamber: c.chamber || null, systemCode: c.systemCode || null }))
        .slice(0, 3);
    } catch {}
  }
  await saveBillRaw(env, billId, 'meta', raw);
  return (result.sponsor || result.cosponsors?.length || result.committees?.length) ? result : null;
}

const { formatCommitteeReport, pickCommitteeReport, committeeReportLink } = globalThis.CongressBills;

// What one Congress.gov floor action says about the measure: passed, failed, or disposed of (tabled or referred), or null when it says nothing about the measure itself. Pure, so
// test/congress-floor-status.test.mjs can run it on the wording Congress.gov sends. A MOTION is not the measure: "On motion to refer Agreed to by the Yeas and Nays: 211 - 204 (Roll no. 317)"
// carries the words "agreed to by" and read as passage, so the Hegseth impeachment, which the House referred, showed as PASSED; a failed motion to table would have read as the resolution
// failing, and "On motion to discharge Agreed to" as passing the resolution it brings up. Agreeing to a motion to table or refer ends the resolution's run on the floor without adopting it
// (status 'disposed'); a motion to discharge, or one that failed, says nothing about the measure.
function congressFloorStatus(action) {
  const text = action.text || '';
  const t = text.toLowerCase();
  const code = action.actionCode || '';
  // Skip rule-adoption actions (e.g. "Rule H. Res. 1300 passed House.")
  if (/^H1L/i.test(code) || /^rule\s+h\.?\s*res\./i.test(text)) return null;
  const detail = formatVoteDetail(text);
  const agreed = /\bagreed to\b/i.test(text) && !/not agreed to|failed/i.test(text);
  if (globalThis.FloorStatus.isReferralMotion(text) || globalThis.FloorStatus.isTablingMotion(text)) {
    if (!agreed) return null;
    const word = globalThis.FloorStatus.isReferralMotion(text) ? 'Referred' : 'Tabled';
    return { status: 'disposed', statusText: detail ? `${word} ${detail}` : word, actionDate: action.actionDate, actionText: text };
  }
  if (/^\s*on\s+motion\s+to\s+discharge\b/i.test(text)) return null;
  // "suspend the rules and pass/agree" alone matches the MOTION text that Congress.gov logs when a bill is called up, NOT the outcome. Require an outcome word ("agreed to" or "passed")
  // to confirm the vote actually succeeded.
  const suspensionPassed = (t.includes('suspend the rules and pass') || t.includes('suspend the rules and agree'))
                         && (t.includes('agreed to') || t.includes('passed'));
  const isPassage = t.includes('passed house') || t.includes('agreed to by') ||
                    t.includes('on passage passed') || t.includes('considered and passed') ||
                    suspensionPassed;
  const isFailed = t.includes('failed') || t.includes('not agreed to') || t.includes('not passed');
  if (!isPassage && !isFailed) return null;
  // Same wording as the Clerk-proceedings path, from the same helper: a bill's status line should not change shape depending on which source happened to report it first.
  let statusText;
  if (isFailed) {
    statusText = detail ? `Failed ${detail}` : 'Failed';
  } else if (t.includes('voice vote') || t.includes('without objection') || t.includes('unanimous consent')) {
    statusText = 'Passed (voice vote)';
  } else {
    statusText = detail ? `Passed ${detail}` : 'Passed';
  }
  return { status: isFailed ? 'failed' : 'passed', statusText, actionDate: action.actionDate, actionText: text };
}

// A cheap fingerprint of the Clerk's floor log for a day: its length and the number of rows. The log only grows while the House sits, so a different fingerprint means something new happened
// (a vote ordered, a bill considered). The stream object checks this every minute and rebuilds the bills only when it moves: the full rebuild reads the House Docs feed and is kept to every ten minutes.
function proceedingsSignature(html) {
  const s = String(html || '');
  return `${s.length}:${(s.match(/<tr[\s>]/gi) || []).length}`;
}

// A floor outcome on Congress.gov counts for a bill on THIS week's schedule only if it happened this week. A bill scheduled again after it passed (the House passed H.R. 2400 by voice vote on
// 15 December 2025, the Senate amended it, and it was scheduled 13 November 2026 to take up the Senate's amendment) is not passed: that action is the earlier stage, and the card said
// "Passed (voice vote) 15 Dec 2025" before the House had met. A status with no date is taken as it is.
function congressStatusIsThisWeek(status, weekStartISO) {
  const d = status && status.actionDate;
  if (!d || !/^\d{4}-\d{2}-\d{2}/.test(String(d)) || !weekStartISO) return true;
  return String(d).slice(0, 10) >= weekStartISO;
}

async function fetchCongressBillStatus(billId) {
  const parsed = billIdToCongressType(billId);
  if (!parsed) return null;
  try {
    // limit=250 (the API maximum), not 20. Two things are wanted from this list: the most recent
    // floor action, which is at the top under updateDate+desc, and the committee's "Ordered to be
    // Reported", which is one of the oldest actions on the bill. Twenty was enough for a bill fresh
    // out of committee but not for one that has since collected a rule, amendments and several
    // floor days -- there the committee action falls off the end, and the bill silently shows no
    // committee vote and no Rice index despite having been reported.
    const url = `https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/${parsed.type}/${parsed.number}/actions?api_key=${_congressApiKey}&limit=250&sort=updateDate+desc`;
    const resp = await cgFetch(url, { headers: { 'Accept': 'application/json' } });
    if (!resp.ok) return null;
    const data = await resp.json();

    let floorStatus = null;

    for (const action of (data.actions || [])) {
      // Floor: passage / failure / set aside (see congressFloorStatus)
      if (!floorStatus && action.type === 'Floor') floorStatus = congressFloorStatus(action);
      if (floorStatus) break;
    }

    const committeeReport = pickCommitteeReport(data.actions);

    // Always return an object (even if both are null) as a sentinel that the API was checked.
    // null return is reserved for transient errors (don't cache).
    return { ...floorStatus, committeeReport };
  } catch {
    return null; // transient error; caller should not cache
  }
}

// Terminal statuses; once reached, never downgrade.
// 'disposed' is the House setting a measure aside without adopting it: tabled, or referred to committee (a privileged resolution is how that mostly happens).
const TERMINAL_STATUSES = new Set(['passed', 'failed', 'disposed']);
// Response header a producer sets to say "serve this, but do not persist it".
// Used for degraded payloads that would otherwise outlive the degradation.
const KV_NO_STORE_HEADER = 'x-kv-no-store';

const STATUS_RANK = { passed: 4, failed: 4, disposed: 4, postponed: 3, 'roll-call': 2, scheduled: 1 };

// ── Generic KV response cache ─────────────────────────────────────────────────
// kvCache(env, key, ttlSeconds, fn, kvTtl?)
//
// Caching layers:
//   1. In-memory (_mem Map); zero I/O, per-isolate, TTL = ttlSeconds
//   2. KV; shared across all PoPs, physical TTL = kvTtl (default KV_STORAGE_TTL = 30 days)
//   3. Origin fetch; only when both caches miss or are stale
//
// Write-on-change: KV entries are stored as { body, cachedAt } with a long physical TTL
// so the previous value is always available for comparison. After an origin fetch we only
// write to KV if the body actually changed; stable data (casualty list, leadership, member
// data, rules) may never write again after the first fetch.
//
// Pass kvFreshTtl=0 to skip KV entirely (in-memory only); for very hot or real-time paths.
//
// TWO separate TTL concepts:
//   ttlSeconds  ; in-memory freshness AND Cache-Control header. Fast path within one isolate.
//   kvFreshTtl  ; how long KV data is considered fresh before we re-fetch from origin.
//                  Often longer than ttlSeconds so cold isolates don't re-fetch too aggressively.
//                  Defaults to ttlSeconds when not specified.
//   Physical KV storage is always KV_STORAGE_TTL (30 days) so old values persist for comparison.
//   A producer can set the KV_NO_STORE_HEADER response header to opt a single
//   response out of the KV write (still served, still memoized in-isolate).
// Origin fetches in progress, keyed by cache key. See the single-flight note in
// kvCache below.
const _kvInflight = new Map();

// opts.ttlOf(body) -> seconds: how long THIS body stays fresh, when that depends on what it says (a bill that has not moved in a month can be kept a week, one that
// moved yesterday a few hours); never longer than ttlSeconds / kvFreshTtl. opts.browserSeconds: the Cache-Control max-age, when it should not be the whole ttl.
async function kvCache(env, key, ttlSeconds, fn, kvFreshTtl = ttlSeconds, opts = {}) {
  const ttlMs = ttlSeconds * 1000;
  const kvFreshMs = kvFreshTtl * 1000;
  const now = Date.now();
  const maxAge = opts.browserSeconds ?? ttlSeconds;
  const freshFor = (body, maxMs) => { try { const s = opts.ttlOf ? opts.ttlOf(body) : null; return s > 0 ? Math.min(maxMs, s * 1000) : maxMs; } catch { return maxMs; } };

  // 1. In-memory (zero I/O, shared within this isolate)
  const mem = _mGet(key);
  if (mem) return new Response(mem, { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${maxAge}` } });

  // 2. KV; skip if kvFreshTtl=0
  let prevBody = null, prevStoredAt = 0;
  if (kvFreshTtl > 0 && env?.HLS_CACHE) {
    try {
      const raw = await env.HLS_CACHE.get(key);
      if (raw !== null) {
        // Entries are stored as { body, cachedAt }. Legacy raw strings → treat as stale (age=Infinity).
        let body = raw, age = Infinity;
        try {
          const w = JSON.parse(raw);
          if (typeof w?.body === 'string' && typeof w?.cachedAt === 'number') {
            body = w.body;
            age = now - w.cachedAt;
          }
        } catch {}
        prevBody = body; // saved for post-fetch comparison
        prevStoredAt = age === Infinity ? 0 : now - age;
        const freshMs = freshFor(body, kvFreshMs);
        if (age < freshMs) {
          // Still fresh per KV freshness window; serve, warm in-memory
          _mSet(key, body, Math.min(ttlMs, freshMs - age));
          return new Response(body, { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${maxAge}` } });
        }
        // Stale by KV window; fall through to origin; prevBody held for comparison
      }
    } catch {}
  }

  // 3. Origin fetch, single-flight within this isolate.
  //
  // Requests that arrive together on an expired key would otherwise each run
  // fn(). For the bills payload that is one Congress.gov call per
  // terminal-status bill per pass, since needsStatusVerify re-checks every
  // passed/failed bill by design, and a handful of concurrent passes is enough
  // to exhaust the hourly quota. Sharing the in-flight fetch bounds a burst to
  // one pass per isolate.
  //
  // Isolates do not share this map, so this narrows the stampede rather than
  // removing it. Anything that must not be called N times at once needs its own
  // guard, not this one.
  const persist = async (resp) => {
    try {
      const body = await resp.clone().text();
      const noStore = resp.headers.get(KV_NO_STORE_HEADER) === '1';
      if (!noStore) _mSet(key, body, freshFor(body, ttlMs));   // a degraded answer is not kept in this isolate's memory either
      if (noStore) console.warn(`[house-floor] kvCache: not persisting degraded payload for key=${key}`);
      // Many answers lead with {"at": Date.now(), ...}. That stamp differs on every fetch, so each refresh looked like a change and
      // cost a KV write (the free tier allows 1,000 a day, and a board left open refreshed a dozen of these every few minutes).
      // A body that differs only by that stamp is the same data: it is rewritten only when the stored copy is hours old, so the stamp stays honest.
      const sameStamped = (x) => x.replace(KV_AT_STAMP, '{').replace(KV_RELATIVE_TIME, '"relativeTime":""');
      const sameData = prevBody !== null && sameStamped(body) === sameStamped(prevBody);
      if (!noStore && kvFreshTtl > 0 && env?.HLS_CACHE && body !== prevBody && (!sameData || now - prevStoredAt > KV_STAMP_REWRITE_MS)) {
        // Write only if content changed; stable data may never write again after first fetch
        console.log(`[KV-WRITE] key=${key} prevNull=${prevBody===null} bodyLen=${body.length}`);
        await env.HLS_CACHE.put(key, JSON.stringify({ body, cachedAt: now }), { expirationTtl: KV_STORAGE_TTL });
      }
    } catch {}
  };
  let response;
  try {
    // What is shared is a SNAPSHOT (status, headers, body text), and each caller builds its own Response from it. Sharing the Response itself failed under concurrent callers
    // ("This ReadableStream is currently locked to a reader"): the first caller's copy was already being streamed to its client when the second one tried to clone it.
    let inflight = _kvInflight.get(key);
    const joined = !!inflight;   // someone is already refreshing this key
    if (!inflight) {
      // (some callers' fn return a plain value, a JSON string, instead of a Response: that goes through as it is)
      inflight = (async () => { const r = await fn(); return r instanceof Response ? { status: r.status, headers: [...r.headers], body: await r.text() } : { value: r }; })();
      _kvInflight.set(key, inflight);
      inflight.then(() => _kvInflight.delete(key), () => _kvInflight.delete(key));
    }
    let snap;
    if (prevBody !== null) {
      // a saved copy exists: do not wait out a slow source for it
      const SLOW = Symbol('slow');
      const slowMs = joined ? 0 : (Number(env && env.KV_SLOW_MS) || KV_SLOW_ORIGIN_MS);   // a refresh already under way is not waited for a second time
      snap = await Promise.race([inflight, new Promise((r) => setTimeout(() => r(SLOW), slowMs))]);
      if (snap === SLOW) {
        if (joined) throw new Error('origin refreshing, serving the saved copy');
        const finish = inflight.then(async (sn) => {
          if (sn && !('value' in sn) && sn.status >= 200 && sn.status < 300) await persist(new Response(sn.body, { status: sn.status, headers: sn.headers }));
        }, () => {});
        if (_ctx && typeof _ctx.waitUntil === 'function') _ctx.waitUntil(finish);
        throw new Error(`origin slow (over ${slowMs} ms), serving the saved copy; refreshing behind it`);
      }
    } else {
      snap = await inflight;
    }
    response = 'value' in snap ? snap.value : new Response(snap.body, { status: snap.status, headers: snap.headers });
  } catch (e) {
    // A source that THROWS (senate.gov answering 403 to everything from 23 October) is a failed origin like one that answers with an error status: the last good body is served below
    // rather than the 500 that would otherwise reach the board. With nothing kept there is nothing to serve, so the error goes on as it always did.
    if (prevBody === null) throw e;
    console.warn(`[house-floor] kvCache: origin threw for key=${key}: ${e && e.message}`);
    response = new Response('{"error":"origin failed"}', { status: 502, headers: { 'Content-Type': 'application/json' } });
  }
  if (response.ok) {
    await persist(response);
    return response;
  }

  // Origin failed. If KV still holds a previous good body, serve THAT rather than
  // the failure: for a feed whose upstream can disappear (Nitter instances are
  // decommissioned constantly), yesterday's posts are far more useful than an
  // empty panel,
  // and an outage must never overwrite good data with nothing. Marked stale so
  // the client can say so instead of implying the feed is genuinely empty.
  if (prevBody !== null) {
    // Mark staleness in the BODY, not only in a header: this same response is
    // also pushed over SSE by the Durable Object, and an SSE frame carries no
    // headers; so a header-only flag would let stale posts arrive on the page
    // looking current. The header stays for plain REST callers.
    let body = prevBody;
    try {
      const parsed = JSON.parse(prevBody);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        body = JSON.stringify({ ...parsed, stale: true, staleAt: new Date().toISOString() });
      }
    } catch { /* not an object — serve verbatim */ }
    return new Response(body, {
      headers: {
        ...CORS_HEADERS, 'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=60',
        'X-Stale': '1',
      },
    });
  }
  return response;
}

// ── KV cache for per-bill Congress.gov enrichment (summary, sponsor, committees, status).
// Back on v3 deliberately. Two bumps (v4 for the wider actions window, v5 for
// the committee-report fallback) each invalidated all 78 bills at once, and the
// stampede outran Congress.gov's hourly quota: a failed fetch returns null so it
// is not cached, so every page load retried every uncached bill and kept the
// quota exhausted. Committee coverage fell 63/78 -> 13/78 -> 7/78 rather than
// recovering.
//
// The code improvements stand; they simply do not need a forced global refresh.
// Reading v3 restores the entries already written, and the better parsing
// applies to each bill as its 30-day entry expires. Do not bump this key to
// deploy a parsing change -- let it roll over, or refresh a single bill.
// Summaries and sponsors are permanent once published; status is covered by the proceedings ratchet.
// Physical KV TTL = KV_STORAGE_TTL (30 days). Write-on-change: only writes when enrichment data
// actually differs from what is already in KV (e.g. newly published CRS summary, updated status).
const BILL_ENRICH_TTL = 6 * 60 * 60; // in-memory freshness window (6 hours)
// How long before a part of a bill's enrichment is asked of Congress.gov AGAIN when the answer held cannot be expected to change within a rebuild: a CRS summary that is not written yet (it takes weeks), sponsor and
// committee data that came back empty, a passed or failed status (checked again only in case the first reading was wrong). Without this every rebuild (every ten minutes, and on every change in the Clerk's floor
// log) asked for all of them again, about one call per such bill, and dozens of rebuilds an hour made most of the key's 5,000. A failed ask is tried again in ENRICH_RETRY_MS, not at the next rebuild.
const ENRICH_RECHECK_MS = { summary: 6 * 3600e3, meta: 6 * 3600e3, status: 6 * 3600e3 };
const ENRICH_RETRY_MS = 10 * 60e3;

async function getCachedBillEnrichment(env, billId) {
  const key = `bill-enrich-v4:${CURRENT_CONGRESS}:${billId}`;
  const mem = _mGet(key);
  if (mem) return JSON.parse(mem);
  if (!env?.HLS_CACHE) return null;
  try {
    const raw = await env.HLS_CACHE.get(key);
    if (raw) { _mSet(key, raw, BILL_ENRICH_TTL * 1000); return JSON.parse(raw); }
    return null;
  } catch { return null; }
}

async function setCachedBillEnrichment(env, billId, data) {
  const key = `bill-enrich-v4:${CURRENT_CONGRESS}:${billId}`;
  // `checked` (when each part was last asked of Congress.gov, see ENRICH_RECHECK_MS) lives in memory only: KV would be written on every recheck for nothing a restart cannot rebuild
  const { checked, ...kept } = data;
  const body = JSON.stringify(kept);
  _mSet(key, JSON.stringify(data), BILL_ENRICH_TTL * 1000);
  if (!env?.HLS_CACHE) return;
  try {
    // Read before write; skip the KV write if data hasn't changed
    const existing = await env.HLS_CACHE.get(key);
    if (existing !== body) {
      console.log(`[KV-WRITE] key=${key} prevNull=${existing===null}`);
      await env.HLS_CACHE.put(key, body, { expirationTtl: KV_STORAGE_TTL });
    }
  } catch {}
}

// KV key for persisted bill statuses for a given week (ISO week start date).
function billStatusCacheKey(weekStartISO) {
  return `bill_statuses_${weekStartISO}`;
}

// Read the persisted status map for this week from KV.
async function loadCachedBillStatuses(env, weekStartISO) {
  const key = billStatusCacheKey(weekStartISO);
  const mem = _mGet(key);
  if (mem) return JSON.parse(mem);
  if (!env?.HLS_CACHE) return {};
  try {
    const raw = await env.HLS_CACHE.get(key);
    if (raw) { _mSet(key, raw, 5 * 60 * 1000); return JSON.parse(raw); } // 5-min mem TTL: status changes during votes
    return {};
  } catch { return {}; }
}

// Merge live bill statuses into the cache using the ratchet rule:
// terminal statuses (passed/failed) are never downgraded.
// Returns the updated cache map and whether anything changed.
function ratchetStatuses(cached, bills) {
  const updated = { ...cached };
  let changed = false;
  for (const bill of bills) {
    const prev = updated[bill.id];
    const prevRank = STATUS_RANK[prev?.status] ?? 0;
    const currRank = STATUS_RANK[bill.status] ?? 0;
    // Only ratchet statuses from proceedings/bluesky; those sources are ephemeral and the
    // status can vanish from the live feed once a bill falls off the schedule.
    // Congress.gov statuses are always re-fetchable from the API, so we never lock them in;
    // persisting a congress-sourced status would freeze incorrect data (e.g. false passage).
    if (bill.actionSource === 'congress') continue;
    // Equal rank still updates when the new line is more specific. The Clerk
    // occasionally posts an outcome row a refresh before the tally lands in it,
    // and without this the first terse reading ("Passed") is what the card shows
    // for the rest of the week.
    const refines = currRank === prevRank && currRank > 0 &&
      statusTextDetail(bill.latestAction) > statusTextDetail(prev?.statusText);
    if (!prev || currRank > prevRank || refines) {
      updated[bill.id] = {
        status: bill.status,
        statusText: bill.latestAction,
        actionSource: bill.actionSource,
        actionSourceUrl: bill.actionSourceUrl,
        latestActionDate: bill.latestActionDate,
      };
      changed = true;
    }
  }
  return { updated, changed };
}

// Write updated cache back to KV. TTL = Saturday 23:59 ET of the current week + 1 day buffer.
async function saveCachedBillStatuses(env, weekStartISO, statusMap) {
  const key = billStatusCacheKey(weekStartISO);
  const body = JSON.stringify(statusMap);
  _mSet(key, body, 5 * 60 * 1000); // keep in-memory copy fresh after write
  if (!env?.HLS_CACHE) return;
  try {
    // Expire Sunday night (8 days after Monday week start)
    console.log(`[KV-WRITE] key=${key}`);
    await env.HLS_CACHE.put(key, body, { expirationTtl: 8 * 24 * 3600 });
  } catch (_) {}
}

// ─────────────────────────────────────────────────────────
// Casualty List  (House Press Gallery – members not returning)
// ─────────────────────────────────────────────────────────
const CASUALTY_LIST_TTL = 60 * 60; // 1 hour

function formatCasualtyStatus(raw) {
  if (!raw) return 'Retiring';
  const up = raw.trim().toUpperCase();
  if (['D', 'R', 'I'].includes(up)) return 'Retiring';
  if (up.includes('SENATE')) return 'Running for Senate';
  if (up.includes('GOVERNOR')) return 'Running for Governor';
  if (up.includes('ATTORNEY GENERAL') || up.includes('ATTY')) return 'Running for Atty. General';
  if (up.includes('LOST') && up.includes('PRIMARY')) return 'Lost Primary';
  if (up.includes('LOST') && up.includes('ELECTION')) return 'Lost Election';
  if (up.includes('RESIGN')) return 'Resigned';
  if (up.includes('DIED') || up.includes('DECEASED')) return 'Deceased';
  return raw.trim().replace(/\b\w/g, c => c.toUpperCase());
}

function parseCasualtyListHtml(html) {
  // Press gallery table format (from actual HTML inspection):
  //   Regular casualty rows:   1 cell ; "LastName[, FirstName] (Party), ST[ (Status)]"
  //   Special election rows:   3 cells; "Departed Member | Election Date | Successor"
  //
  // The page has two logical sections:
  //   1. Members not returning (1 cell per row)
  //   2. Departed members + successors (3 cells per row; successor must be IGNORED)
  //
  // Parsing row-by-row lets us skip the Successor column, which was previously
  // causing successors like Fine and Patronis to be mis-tagged as "Retiring".

  // Pattern: LastName[, FirstName] (Party), StateAbbr[ (Status)]
  const nameRe = /^([A-Z][A-Za-z'\-]+)(?:,\s+([A-Za-z][A-Za-z.'"\s\-]*?))?\s*\([DRI]\),\s*[A-Z]{2}(?:\s+\(([^)]+)\))?/i;
  const members = {};

  function processCell(rawHtml) {
    const cell = rawHtml
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ').replace(/&[a-z#\d]+;/gi, '')
      .replace(/\s+/g, ' ').trim();
    const nm = nameRe.exec(cell);
    if (!nm) return;
    const lastName  = nm[1].trim().toUpperCase();
    const firstName = (nm[2] || '').trim().toUpperCase();
    const status = formatCasualtyStatus(nm[3] || null);
    if (firstName) members[`${firstName} ${lastName}`] = status;
    if (!members[lastName]) members[lastName] = status; // fallback for nickname mismatches
  }

  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let row;
  while ((row = trRe.exec(html)) !== null) {
    const cells = [];
    const cellRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    let c;
    while ((c = cellRe.exec(row[1])) !== null) cells.push(c[1]);

    if (cells.length === 1) {
      // Regular casualty list row; single member cell
      processCell(cells[0]);
    } else if (cells.length === 3) {
      // Two different 3-column layouts share this width:
      //   • Special election table: [Departed Member, Election Date, Successor]
      //   • Casualty list rows:      [spacer, Member, spacer]
      // Process col 0 (departed member) AND col 1 (member). Col 1 is the
      // election DATE in the special-election table, which never matches the
      // name regex, so it's harmless there. NEVER process col 2; that's the
      // successor (e.g. Fine, Patronis), which must not be tagged as departing.
      processCell(cells[0]);
      processCell(cells[1]);
    }
    // All other row widths (header colspan rows, etc.) are skipped
  }

  return members;
}

async function handleCasualtyList(env) {
  const debug = false;
  const now = Date.now();
  const ttlMs = CASUALTY_LIST_TTL * 1000;

  if (!debug) {
    // 1. In-memory
    const mem = _mGet('casualty-list-v4');
    if (mem) return new Response(mem, { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' } });

    // 2. KV; stored as { body, cachedAt } for compare-and-write support
    let prevBody = null;
    if (env?.HLS_CACHE) {
      try {
        const raw = await env.HLS_CACHE.get('casualty-list-v4');
        if (raw !== null) {
          let body = raw, age = Infinity;
          try {
            const w = JSON.parse(raw);
            if (typeof w?.body === 'string' && typeof w?.cachedAt === 'number') {
              body = w.body; age = now - w.cachedAt;
            }
          } catch {}
          prevBody = body;
          if (age < ttlMs) {
            _mSet('casualty-list-v4', body, ttlMs - age);
            return new Response(body, { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' } });
          }
          // Stale; fall through to origin fetch; prevBody held for comparison
        }
      } catch {}
    }

    // 3. Origin fetch; only write KV if content changed
    try {
      const resp = await fetch('https://pressgallery.house.gov/member-data/casualty-list', {
        headers: {
          'Accept': 'text/html,application/xhtml+xml,*/*',
          'User-Agent': 'Mozilla/5.0 (compatible)',
          'Accept-Encoding': 'identity',
        }
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const html = await resp.text();
      const members = parseCasualtyListHtml(html);
      if (Object.keys(members).length > 0) {
        const body = JSON.stringify(members);
        _mSet('casualty-list-v4', body, ttlMs);
        if (env?.HLS_CACHE && body !== prevBody) {
          // Only write if the list actually changed; changes maybe once a month
          console.log(`[KV-WRITE] key=casualty-list-v4 prevNull=${prevBody===null}`);
          try { await env.HLS_CACHE.put('casualty-list-v4', JSON.stringify({ body, cachedAt: now }), { expirationTtl: KV_STORAGE_TTL }); } catch {}
        }
        return new Response(body, { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' } });
      }
      return new Response(JSON.stringify(members), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' } });
    } catch {
      // Return empty object; UI degrades gracefully (no status badges shown)
      return new Response(JSON.stringify({}), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
    }
  }

  // debug=true path
  try {
    const resp = await fetch('https://pressgallery.house.gov/member-data/casualty-list', {
      headers: { 'Accept': 'text/html,application/xhtml+xml,*/*', 'User-Agent': 'Mozilla/5.0 (compatible)', 'Accept-Encoding': 'identity' }
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const html = await resp.text();
    return new Response(JSON.stringify({ raw: html.slice(0, 15000) }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  } catch {
    return new Response(JSON.stringify({}), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  }
}

// Cache bills responses in KV to avoid Worker CPU-time-limit 503s.
// Both the full fetch (XML parsing + Congress.gov enrichment) and the quick poll
// (XML parsing + proceedings HTML parsing) are expensive enough to exceed the
// free-tier 10ms CPU budget under concurrent load.
//   full (no quick, no date): 60s; enrichment runs at most once/min
//   quick=1: 30s; fresh enough for live vote-status badges
//   date=*: no cache; historical one-offs
// The House Docs feed's own entry for the week the Bills This Week panel shows, verbatim, for the panel's source link
// (the popover asks for it only when opened: the feed is 38 MB and goes back to 2020, so it is not sent with the bills).
// The entry is chosen as _fetchBills chooses it: the most recently updated one for the week of the date asked for, else for
// the week before.
async function handleBillsSource(request, env) {
  const dateParam = new URL(request.url).searchParams.get('date') || '';
  if (dateParam && !boardDateOk(dateParam)) return badRequest('date must be MM/DD/YYYY, 2019 or later');
  return kvCache(dateParam ? edgeEnv(env) : env, `bills-source-v1-${dateParam || 'now'}`, 600, async () => {
    try {
      const xml = await fetchRSSFeed(RSS_FEEDS.bills, 20000);
      const entries = xml.match(/<entry[^>]*>[\s\S]*?<\/entry>/g) || [];
      const parts = dateParam.match(/(\d+)\/(\d+)\/(\d+)/);
      const reference = parts ? new Date(Date.UTC(Number(parts[3]), Number(parts[1]) - 1, Number(parts[2]))) : new Date();
      const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
      const weekOf = (title, updated) => {
        const m = title.match(/week of\s+([A-Za-z]+)\s+(\d+),?\s*(\d{4})/i);
        const mon = m ? MONTHS[m[1].toLowerCase().slice(0, 3)] : undefined;
        const d = mon !== undefined ? new Date(Date.UTC(Number(m[3]), mon, Number(m[2]))) : new Date(updated);
        return getWeekRangeForDate(d).start.getTime();
      };
      const pick = (week) => entries
        .map((e) => ({ e, title: (e.match(/<title[^>]*>([^<]*)<\/title>/) || [])[1] || '', updated: (e.match(/<updated[^>]*>([^<]*)<\/updated>/) || [])[1] || '' }))
        .filter((x) => x.updated && !Number.isNaN(new Date(x.updated).getTime()) && x.e.includes('floorItems') && weekOf(x.title, x.updated) === week)
        .sort((a, b) => new Date(b.updated) - new Date(a.updated))[0];
      const feedWeeks = entries.filter((e) => e.includes('floorItems')).map((e) => weekOf((e.match(/<title[^>]*>([^<]*)<\/title>/) || [])[1] || '', (e.match(/<updated[^>]*>([^<]*)<\/updated>/) || [])[1] || ''));
      const thisWeek = pickBillsWeekStart(reference, feedWeeks, !dateParam).getTime();
      const chosen = pick(thisWeek) || pick(thisWeek - 7 * 86400000);
      if (!chosen) throw new Error('no entry for this week');
      return new Response(JSON.stringify({ at: Date.now(), url: RSS_FEEDS.bills, entries: entries.length, entry: chosen.e }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' },
      });
    } catch (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 502, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
  });
}

// The Congress.gov responses behind a bill modal's source link (lib/source-pop.js), as the API sent them: the bill's record,
// its cosponsors, committees and summaries. Read from what enrichment stored (saveBillRaw), never fetched: opening the
// popover makes no Congress.gov request. A bill with nothing stored yet answers 404.
async function handleBillSource(request, env) {
  const id = new URL(request.url).searchParams.get('id') || '';
  const fail = (status, error) => new Response(JSON.stringify({ error }), {
    status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
  if (!billIdToCongressType(id)) return fail(400, 'unrecognized measure id');
  const parts = [];
  let at = null;   // when it was fetched: the older of the two stored pieces
  for (const part of ['meta', 'summaries']) {
    const key = billRawKey(id, part);
    try {
      const raw = env?.HLS_CACHE ? await env.HLS_CACHE.get(key) : null;
      if (raw) {
        const stored = JSON.parse(raw);
        parts.push(...stored.parts);
        if (stored.at) at = at === null ? stored.at : Math.min(at, stored.at);
      }
    } catch { /* treated as not stored */ }
  }
  if (!parts.length) return fail(404, 'nothing stored for this bill yet');
  return new Response(JSON.stringify({ at, parts }), {
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
  });
}

// One measure can be listed twice, under a rule AND under suspension (the NDAA: the suspension vote failed and is being tried again). The Clerk keys its outcomes to the bill, so both
// entries read the same status; a recorded vote requested on it is the suspension's, because a rule's own vote is on the resolution, not the bill. The rule entry goes back to scheduled.
export function suspensionOwnsVoteRequest(ruleBills, suspensionBills) {
  for (const rb of ruleBills) {
    if (rb.status !== 'roll-call' || rb.actionSource !== 'proceedings') continue;
    if (!suspensionBills.some((sb) => globalThis.BillId.sameBill(sb.id, rb.id) && sb.status === 'roll-call')) continue;
    rb.status = 'scheduled';
    rb.latestAction = 'Scheduled for consideration';
    rb.considered = false;
    rb.actionSource = null;
    rb.actionSourceUrl = null;
  }
}

async function handleBills(request, env) {
  const url = new URL(request.url);
  const quick = url.searchParams.has('quick');
  const dateParam = url.searchParams.get('date');
  if (dateParam) {
    // a past week for the time machine: each one reads the whole 38 MB Atom feed, so it is checked and kept (an hour, in the colo's cache)
    if (!boardDateOk(dateParam)) return badRequest('date must be MM/DD/YYYY, 2019 or later');
    return kvCache(edgeEnv(env), `bills-date-v1-${dateParam}${quick ? '-quick' : ''}`, 3600, () => _fetchBills(request, env), 3600);
  }
  // v10: the same poisoning, a different cause. Bumping the per-bill enrichment
  // key twice invalidated all 78 bills at once and the stampede exhausted the
  // Congress.gov quota, so a payload was computed with almost no committee data
  // and cached here for an hour -- committee coverage sat at 7/78 and would not
  // move however many times the enrichment was fixed underneath it.
  //
  // Safe to recompute now only in the sense that the per-bill key is back on
  // v3, whose entries were never deleted, so this rebuild does not re-enrich
  // all 78 bills from scratch.
  //
  // It is NOT free of API calls, so do not read this as "bumping the bills key
  // is cheap". A rebuild still calls Congress.gov once per terminal-status bill
  // (needsStatusVerify re-verifies every passed/failed bill on purpose) and once
  // per cached entry that predates committeeReport. Late in a week that is
  // dozens of calls. Bump this key during session hours and you can reproduce
  // the exhaustion described above.
  //
  // v9: invalidate caches poisoned with un-enriched bills written by the Durable
  // Object isolate, which never initialised _congressApiKey / CURRENT_CONGRESS.
  //
  // v11 -> v12 (12 November 2026): a referred resolution had been cached as PASSED (Congress.gov's "agreed to by" on a motion to refer), and the answer carries the new
  // 'disposed' status and ALSO ON THE FLOOR. Cheap now: a small week (19 cards), so the rebuild is about twenty Congress.gov calls, not the stampede described above.
  const cacheKey = quick ? 'bills-weekly-quick-v14' : 'bills-weekly-v14';
  const ttl = quick ? 30 : 60;
  // in-memory TTL (30/60s) drives per-isolate freshness.
  // kvFreshTtl=3600s; re-check KV once per hour; write-on-change skips writes when unchanged.
  return kvCache(env, cacheKey, ttl, () => _fetchBills(request, env), 3600);
}

// The bills answer is cached under two keys by handleBills (full and quick). A build the stream object made from the source is written under the full key (and into this isolate's memory) so a
// reader of the plain route gets it too instead of a copy up to an hour old. The quick key is left to expire: its readers refetch every 30 seconds in memory and fall back to the full one.
async function storeBillsBuild(env, body) {
  // (with the fast path on, the list of live bills leaves out a bill already passed or failed: it is not on the floor any more)
  const _fast = await fastPathOn(env);
  try { const j = JSON.parse(body); const ids = []; for (const v of Object.values(j || {})) if (Array.isArray(v)) for (const b of v) if (b && typeof b.id === 'string' && (!_fast || !TERMINAL_STATUSES.has(b.congressStatus?.status))) ids.push(b.id); holdOpen(noteLiveBills(env, 'house', ids)); } catch { /* the list is only a hint */ }   // not waited for: it must never slow or stop a build
  try {
    _mSet('bills-weekly-v14', body, 60_000);
    await kvPutIfChanged(env, 'bills-weekly-v14', body, () => env.HLS_CACHE.put('bills-weekly-v14', JSON.stringify({ body, cachedAt: Date.now() }), { expirationTtl: KV_STORAGE_TTL }),
      (raw) => { try { const w = raw && JSON.parse(raw); return w && typeof w.body === 'string' ? { body: w.body, at: w.cachedAt } : null; } catch { return null; } });
  } catch { /* the stream still carries it */ }
}

async function _fetchBills(request, env) {
  try {
    const url = new URL(request.url);
    const dateParam = url.searchParams.get('date'); // e.g. "05/12/2026"
    // quick=1: skip slow Congress.gov enrichment; used for recurring status polls.
    // The client preserves summary/sponsor/committees from the initial full fetch.
    const quick = url.searchParams.has('quick');

    // Fetch House.gov bills schedule + today's proceedings in parallel.
    // Proceedings (House Clerk) is the authoritative source for the full vote
    // lifecycle—recorded vote requested/postponed → passed/failed—so the
    // partisan Bluesky/Dem Cloakroom feed is no longer used for bill status.
    // The proceedings come after the feed, since which week's days to read depends on which week's schedule is being served (see fetchProceedingsBillStatuses).
    const [billsXmlText, sapMapRaw] = await Promise.all([
      fetchRSSFeed(RSS_FEEDS.bills),
      fetchSapMap(env).catch(() => '{}'),
    ]);
    const sapMap = (() => { try { return JSON.parse(sapMapRaw); } catch { return {}; } })();
    let proceedingsStatuses = {}, proceedingsTitles = {}, proceedingsDates = {}, proceedingsMoments = {};   // filled once the week being served is known, below

    // Parse Atom feed entries
    const entryMatches = billsXmlText.match(/<entry[^>]*>[\s\S]*?<\/entry>/g);
    if (!entryMatches) {
      return new Response(JSON.stringify({
        ruleBills: [],
        suspensionBills: [],
        error: 'No entries found in bills feed'
      }), {
        status: 404,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/json'
        }
      });
    }

    // Use provided date or now; for date override find the week containing that date
    let referenceDate;
    if (dateParam) {
      const parts = dateParam.match(/(\d+)\/(\d+)\/(\d+)/);
      referenceDate = parts
        ? new Date(Date.UTC(Number(parts[3]), Number(parts[1]) - 1, Number(parts[2])))
        : new Date();
    } else {
      referenceDate = new Date();
    }
    // Parse "Week of Month Day, Year" from entry title to match by scheduled week,
    // not by publication date (House posts next week's schedule mid-current-week).
    const MONTHS = { jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11 };
    function parseTitleWeekStart(title) {
      const m = title.match(/week of\s+([A-Za-z]+)\s+(\d+),?\s*(\d{4})/i);
      if (!m) return null;
      const mon = MONTHS[m[1].toLowerCase().slice(0, 3)];
      if (mon === undefined) return null;
      const d = new Date(Date.UTC(Number(m[3]), mon, Number(m[2])));
      return getWeekRangeForDate(d).start;
    }

    const feedWeeks = [];
    for (const entryXml of entryMatches) {
      const w = parseTitleWeekStart((entryXml.match(/<title[^>]*>([^<]*)<\/title>/) || [])[1] || '');
      if (w) feedWeeks.push(w.getTime());
    }
    const currentWeekStart = pickBillsWeekStart(referenceDate, feedWeeks, !dateParam);
    const weekKey = currentWeekStart.toISOString().slice(0, 10); // "2026-05-18"

    // Load any statuses already confirmed this week (survives across requests/days)
    const cachedStatuses = await loadCachedBillStatuses(env, weekKey);

    const matchingEntries = [];
    const priorWeekStart = new Date(currentWeekStart);
    priorWeekStart.setUTCDate(priorWeekStart.getUTCDate() - 7);
    {
      // The schedule served is this week's if the feed has it, else the prior week's (see the fallback below): read the Clerk's floor log for the week actually served.
      const servedWeekStart = !dateParam && !feedWeeks.includes(currentWeekStart.getTime()) && feedWeeks.includes(priorWeekStart.getTime()) ? priorWeekStart : currentWeekStart;
      const proceedingsData = await fetchProceedingsBillStatuses(servedWeekStart);
      proceedingsStatuses = proceedingsData?.statuses || {};
      proceedingsTitles = proceedingsData?.titles || {};
      proceedingsDates = proceedingsData?.dates || {};
      proceedingsMoments = proceedingsData?.moments || {};
    }
    const priorEntries = [];

    for (const entryXml of entryMatches) {
      const titleMatch = entryXml.match(/<title[^>]*>([^<]*)<\/title>/);
      const updatedMatch = entryXml.match(/<updated[^>]*>([^<]*)<\/updated>/);
      const contentMatch = entryXml.match(/<content[^>]*>([\s\S]*?)<\/content>/);

      if (!titleMatch || !updatedMatch || !contentMatch) continue;

      const title = titleMatch[1];
      const updated = updatedMatch[1];
      const content = contentMatch[1];
      if (!content.includes('floorItems')) continue;

      const entryDate = new Date(updated);
      if (Number.isNaN(entryDate.getTime())) continue;

      // Match by title-derived week start (most reliable)
      const titleWeekStart = parseTitleWeekStart(title);
      const weekStart = titleWeekStart || getWeekRangeForDate(entryDate).start;

      const entry = { title, content, updated, entryDate };

      if (weekStart.getTime() === currentWeekStart.getTime()) {
        matchingEntries.push(entry);
      } else if (weekStart.getTime() === priorWeekStart.getTime()) {
        priorEntries.push(entry);
      }
    }

    // Use most-recently-updated entry for the target week; fall back to prior week
    const selectedEntry = matchingEntries.sort((a, b) => b.entryDate - a.entryDate)[0]
      || priorEntries.sort((a, b) => b.entryDate - a.entryDate)[0]
      || null;

    if (!selectedEntry) {
      return new Response(JSON.stringify({ 
        ruleBills: [],
        suspensionBills: [],
        weekDate: '',
        consideredBills: []
      }), {
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=300'
        }
      });
    }
    
    // Prefer the week stated in the entry title (e.g. "...the Week of May 18, 2026...")
    const titleWeekMatch = selectedEntry.title.match(/week of (.+?)(?:\s*[-–]|$)/i);
    let weekDate;
    if (titleWeekMatch) {
        const raw = titleWeekMatch[1].trim();
        const parsed = new Date(raw);
        weekDate = `Week of ${!isNaN(parsed) ? wFmtDate(parsed) : raw}`;
    } else {
        weekDate = getWeekRange(referenceDate);
    }
    const contentUpdatedAt = selectedEntry.updated;

    // Parse HTML content using regex
    let content = selectedEntry.content;
    
    // Decode HTML entities
    content = decodeHtmlEntities(content);
    
    const extractSection = (source, startPattern, endPattern) => {
      const start = source.search(startPattern);
      if (start === -1) return '';
      const end = endPattern ? source.slice(start + 1).search(endPattern) : -1;
      return end === -1 ? source.slice(start) : source.slice(start, start + 1 + end);
    };

    const ruleHeaderMatch = content.match(/Items that may be considered pursuant to a rule/i);
    const suspensionHeaderMatch = content.match(/Items that may be considered under suspension of the rules/i);
    const mayBeConsideredHeaderMatch = content.match(/Items that may be considered(?!\s+pursuant|\s+under\s+suspension)/i);

    // Sections delimit at the next sibling "Items that may be considered..." header.
    // Using the section phrase itself (not an h-tag) avoids early termination when the
    // House schedule includes sub-headers (e.g. <h3>H. Res. 630</h3>) inside a section.
    const nextSectionStart = /Items that may be considered/i;
    const ruleSection = extractSection(content, /Items that may be considered pursuant to a rule/i, nextSectionStart);
    const suspensionSection = extractSection(content, /Items that may be considered under suspension of the rules/i, nextSectionStart);
    const mayBeConsideredSection = extractSection(content, /Items that may be considered(?!\s+pursuant|\s+under\s+suspension)/i, nextSectionStart);

    // Extract the governing H.Res number from the rule section header, e.g.
    // "…pursuant to a rule (H. Res. 630, Agreed to 232-195)…"
    //
    // This must be anchored to the header's own parenthetical. The old pattern
    // scanned the WHOLE rule section for the first "H. Res. N", which is only
    // the rule when the header happens to carry one. When the schedule ships the
    // bare header (as in "Update 12" for the week of Aug 31 2026, where
    // ruleHeader is just "Items that may be considered pursuant to a rule"), the
    // first match in the body is instead one of the measures the rule provides
    // for; that week it picked H. Res. 1490, the socialism resolution, over the
    // actual rule H. Res. 1499. The tell was H. Res. 1490 being listed as its own
    // governing rule.
    let governingHres = null;
    const headerHres = ruleSection.match(/pursuant to a rule[^)\n]{0,80}?\(\s*H\.?\s*Res\.?\s*(\d+)/i);
    if (headerHres) governingHres = `H.Res. ${headerHres[1]}`;

    // Parse bills arrays for all three consideration types
    const ruleBills = [];
    const suspensionBills = [];
    const mayBeConsideredBills = [];

    const parseBillsFromSection = (sectionHtml, target) => {
      if (!sectionHtml) return;
      const isRule = target === ruleBills;
      const rows = sectionHtml.match(/<tr[^>]*class="floorItem"[^>]*>[\s\S]*?<\/tr>/g) || [];

      for (const row of rows) {
        const legisNumMatch = row.match(/<td[^>]*class="legisNum"[^>]*>([\s\S]*?)<\/td>/);
        const floorTextMatch = row.match(/<td[^>]*class="floorText"[^>]*>([\s\S]*?)<\/td>/);

        if (!legisNumMatch || !floorTextMatch) continue;

        // The schedule is inconsistent about the space before the number; most
        // rows read "H.R. 9436" but some arrive as "H.R.1869". Insert the space
        // so ids are uniform wherever they are displayed. Comparisons elsewhere
        // normalize anyway, so this is presentation only.
        const legisNum = legisNumMatch[1]
          .replace(/<[^>]*>/g, '')
          .replace(/^(H\.?\s*J\.?\s*Res\.?|H\.?\s*Con\.?\s*Res\.?|H\.?\s*Res\.?|H\.?\s*R\.?|S\.?\s*J\.?\s*Res\.?|S\.?\s*Con\.?\s*Res\.?|S\.?\s*Res\.?|S\.?)(\d)/i, '$1 $2')
          .trim();
        const floorText = floorTextMatch[1].replace(/<[^>]*>/g, '').trim();
        if (!legisNum || !floorText) continue;

        // Bill-text PDF: the schedule row links the exact document on the floor.
        // Prefer the docs.house.gov floor doc (often a Rules Committee Print; the precise
        // text being considered, incl. manager's amendments), then any .pdf in the row,
        // then fall back to GovInfo's latest official version. http→https for mixed content.
        const pdfHrefs = [...row.matchAll(/href="([^"]+\.pdf)"/gi)].map((mm) => mm[1].replace(/^http:/, 'https:'));
        const textUrl = pdfHrefs.find((h) => /docs\.house\.gov/i.test(h)) || pdfHrefs[0] || null;

        // Normalize bill ID for lookups: "H. Res. 1300" → "H.Res. 1300", "H. Con. Res. 86" → "H.Con.Res. 86"
        // The schedule XML is inconsistent with spacing inside type abbreviations and between type and number.
        // Ensure exactly one space between type and number to match proceedingsStatuses format.
        const normId = legisNum.replace(/([A-Z])\.\s+(?=[A-Z])/gi, '$1.').replace(/\s+/g, ' ').trim();

        // Default: bill is scheduled but not yet acted upon
        let billStatus = 'scheduled';
        let latestAction = 'Scheduled for consideration';
        let considered = false;
        let actionSource = null;
        let actionSourceUrl = null;

        // Proceedings (House Clerk); the authoritative source for the full vote
        // lifecycle: recorded vote requested/postponed (roll-call) → passed/failed.
        // A schedule row is not always a bare bill number. When the House takes up
        // what the Senate did to a measure, the Whip lists it as "Senate amendments
        // to H.R. 5334"; and the Clerk's floor actions key the outcome to the
        // measure itself, so the exact-string lookup missed and the row sat on
        // "Scheduled for consideration" through a 262-159 vote agreeing to them.
        //
        // parseBillId is the shared reader for exactly this: pull the identifier
        // out of whatever text surrounds it. Tried only after the exact key fails,
        // so a row that already names a bill plainly is unaffected.
        let actionAt = null;
        const parsedId = globalThis.BillId.parseBillId(normId);
        let proceedingsUpdate = proceedingsStatuses[normId];
        if (!proceedingsUpdate && parsedId && parsedId.display !== normId) proceedingsUpdate = proceedingsStatuses[parsedId.display];
        if (proceedingsUpdate) {
          billStatus = proceedingsUpdate.status;
          latestAction = proceedingsUpdate.statusText;
          considered = true;
          actionSource = 'proceedings';
          actionSourceUrl = proceedingsUpdate.sourceUrl || null;
          if (proceedingsUpdate.at) actionAt = new Date(proceedingsUpdate.at);   // the Clerk's time of the action, not the list's update time
        }

        target.push({
          id: legisNum,
          title: floorText,
          isRule,
          description: '',
          pubDate: new Date(contentUpdatedAt),
          status: billStatus,
          latestAction: latestAction,
          latestActionDate: actionAt || new Date(contentUpdatedAt),
          // when the debate began (the Clerk's log): the modal's "Watch the debate" link
          debateAt: (proceedingsMoments[normId] || (parsedId && proceedingsMoments[parsedId.display]) || {}).debateAt || null,
          considered,
          actionSource,
          actionSourceUrl,
          textUrl: textUrl || billIdToGovInfoPdf(legisNum),
          ...(isRule && governingHres ? { governingHres } : {}),
        });
      }
    };

    parseBillsFromSection(ruleSection, ruleBills);
    parseBillsFromSection(suspensionSection, suspensionBills);
    suspensionOwnsVoteRequest(ruleBills, suspensionBills);
    parseBillsFromSection(mayBeConsideredSection, mayBeConsideredBills);

    // Measures added by hand for this week (lib/manual-bills.mjs), read as if the schedule had listed them; one the schedule already lists is left as listed.
    {
      const additions = await loadScheduleAdditions(env);
      const week = (matchingEntries.length ? currentWeekStart : priorWeekStart).toISOString().slice(0, 10);
      const listed = (id) => [...ruleBills, ...suspensionBills, ...mayBeConsideredBills].some((b) => globalThis.BillId.sameBill(b.id, id));
      for (const [section, into] of [['rule', ruleBills], ['suspension', suspensionBills], ['may', mayBeConsideredBills]]) {
        const at = into.length;
        parseBillsFromSection(manualRows(additions, week, section, listed), into);
        for (let i = at; i < into.length; i++) into[i].addedByHand = true;
      }
    }

    // The Whip publishes the weekly schedule before some resolutions are
    // numbered, listing them by the committee report they accompany:
    //   "H. Res. ___ (H. Rept. 119-693)"
    // On the floor they become real resolutions (H. Res. 1504 / 1505 that week)
    // and the proceedings feed reports them under those numbers; so the status
    // is computed and then thrown away, and the row sits on "Scheduled for
    // consideration" forever even after the House agrees to it.
    //
    // Reconcile on the text of the measure, which survives the renumbering: the
    // schedule's "Report to accompany the Resolution recommending that …" and
    // the Clerk's "Resolution recommending that …" share everything after the
    // report boilerplate.
    const usedResolutionIds = new Set();
    const resolveUnnumberedResolutions = (bills) => {
      const normText = t => (t || '')
        .replace(/^\s*Report to accompany (?:the\s+)?/i, '')
        .toLowerCase()
        .replace(/[^a-z0-9 ]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const candidates = Object.entries(proceedingsTitles)
        .filter(([id]) => /^H\.?\s*Res\.?/i.test(id))
        .map(([id, text]) => [id, normText(text)]);

      for (const bill of bills) {
        if (!/_{2,}/.test(bill.id)) continue;            // only unnumbered placeholders
        const full = normText(bill.title);

        // Match on a prefix of the measure's text, shrinking until exactly one
        // resolution matches. Length matters more than it looks: these titles
        // read "resolution recommending that the house of representatives find
        // <NAME> in contempt of congress …", so the name; the only
        // distinguishing part; does not appear until about character 63. Too
        // short a prefix matches every contempt resolution equally and silently
        // collapses them onto whichever was seen first.
        let hit = null;
        // A title shorter than the shortest prefix ("Impeaching Peter Brian Hegseth, Secretary of Defense, for high crimes and misdemeanors." is 84 characters) is matched whole,
        // so it still needs exactly one resolution to contain it. Skipping it left the impeachment "may be considered" after the House had referred it.
        const lens = full.length >= 40 && full.length < 90 ? [full.length] : [150, 130, 110, 90];
        for (const len of lens) {
          if (full.length < len) continue;
          const needle = full.slice(0, len);
          const matches = candidates.filter(([id, text]) =>
            !usedResolutionIds.has(id) && text.includes(needle));
          if (matches.length === 1) { hit = matches[0][0]; break; }
          if (matches.length > 1) break;                 // ambiguous; leave it alone
        }
        if (!hit) continue;

        usedResolutionIds.add(hit);                      // never claim one twice
        bill.resolvedFrom = bill.id;                     // keep the report-number form
        bill.id = hit.replace(/^H\.Res\./i, 'H. Res. ').replace(/\s+/g, ' ').trim();
        const st = proceedingsStatuses[hit];
        if (st) {
          bill.status = st.status;
          bill.latestAction = st.statusText;
          bill.considered = true;
          bill.actionSource = 'proceedings';
          bill.actionSourceUrl = st.sourceUrl || null;
          if (st.at) bill.latestActionDate = new Date(st.at);
        }
        // The debate began under the number the Clerk gave it, which the placeholder did not know when its card was built: without this, "Watch the debate" was missing (H. Res. 1697, 14 December 2026).
        const mom = proceedingsMoments[hit];
        if (mom && mom.debateAt) bill.debateAt = mom.debateAt;
      }
    };
    resolveUnnumberedResolutions(ruleBills);
    resolveUnnumberedResolutions(suspensionBills);
    resolveUnnumberedResolutions(mayBeConsideredBills);

    // The schedule can list one piece of business twice: "Senate Amendment to H.R. 2290" and the resolution that concurs in it ("H. Res. ___", later numbered 1697). Once the resolution is
    // numbered and found on the floor, the Senate-amendment line is the same business and would sit on "Scheduled" for good, so it goes.
    for (const list of [ruleBills, suspensionBills, mayBeConsideredBills]) {
      const concurred = new Set();
      for (const b of list) {
        if (!b.resolvedFrom) continue;
        const m = /concurrence by the House in the Senate amendments? to (H\.?\s?R\.?|S\.?)\s*(\d+)/i.exec(b.title || '');
        if (m) concurred.add(`${m[1].replace(/[^A-Za-z]/g, '').toUpperCase()}${m[2]}`);
      }
      if (!concurred.size) continue;
      for (let i = list.length - 1; i >= 0; i--) {
        const m = /^(?:House Amendment to )?Senate Amendments? to (H\.?\s?R\.?|S\.?)\s*(\d+)$/i.exec((list[i].id || '').trim());
        if (m && !list[i].resolvedFrom && concurred.has(`${m[1].replace(/[^A-Za-z]/g, '').toUpperCase()}${m[2]}`)) list.splice(i, 1);
      }
    }

    // Fallback when the header carried no rule number: a special rule is the
    // resolution whose text opens "Providing for consideration of …". That is
    // the House's own fixed formula, so it identifies the rule far more reliably
    // than position in the document. The rule itself is listed outside the rule
    // section (the Whip files it under "may be considered"), so search every
    // bucket, and never let a measure end up governing itself.
    if (!governingHres) {
      const isRuleTitle = b => /^\s*Providing for consideration of\b/i.test(b.title || '');
      const ruleRes = [...mayBeConsideredBills, ...ruleBills, ...suspensionBills]
        .find(b => /^H\.?\s*Res\.?/i.test(b.id) && isRuleTitle(b));
      if (ruleRes) {
        const n = ruleRes.id.match(/(\d+)/);
        if (n) governingHres = `H.Res. ${n[1]}`;
      }
    }
    // Stamp it on the rule bills now that it is known (parseBillsFromSection ran
    // before the fallback could resolve it).
    for (const bill of ruleBills) {
      if (governingHres && bill.isRule) {
        const selfRef = BillId.sameBill(bill.id, governingHres);
        if (selfRef) delete bill.governingHres;
        else bill.governingHres = governingHres;
      }
    }

    // Second pass: enrich with Congress.gov floor actions + summaries + sponsor/cosponsors/committees.
    // Skipped on quick=1 requests; caller already has this data from the initial full fetch.
    // Results are cached in KV for 30 minutes so Congress.gov is only hit on cold cache,
    // not on every page load.
    const allBills = [...ruleBills, ...suspensionBills, ...mayBeConsideredBills];
    // The week the list is FOR: the current week's entry, or the prior week's when the current one is not out yet.
    const statusFloorISO = (matchingEntries.length ? currentWeekStart : priorWeekStart).toISOString().slice(0, 10);
    // A week that belongs to a LATER Congress than the one Congress.gov is being read for (the 120th's first week, listed before noon on 03 January 2027) is not enriched: "H.R. 1" would
    // otherwise resolve to the 119th's bill of that number (the One Big Beautiful Bill Act). Those bills show the schedule's own title until the new Congress begins.
    const weekCongress = congressAt(Date.parse(`${statusFloorISO}T12:00:00-05:00`));
    if (!quick && weekCongress === CURRENT_CONGRESS) await timed('bills enrichment (all cards)', () => Promise.all(allBills.map(async (bill) => {
      // Check KV cache first; avoids hitting Congress.gov on warm loads
      const enrichCached = await getCachedBillEnrichment(env, bill.id);
      let congressStatus, summary, meta;
      // Both safe wrappers return undefined on transient errors (429, 5xx, network) so callers
      // can distinguish "genuinely no data" (null) from "failed this time" (undefined).
      const safeFetchSummary = (id) => fetchCongressBillSummary(id, env).catch(() => undefined);
      const safeFetchMeta    = (id) => fetchBillMeta(id, env).catch(() => undefined);
      if (enrichCached) {
        congressStatus = enrichCached.congressStatus ?? null;
        // Retry summary/meta when null; Congress.gov may have published since last fetch.
        // Always re-verify a cached terminal status (passed/failed) from Congress.gov; the
        // original detection may have been a false positive (e.g. motion text misread as passage).
        // Also retry when the cached entry predates committeeReport support.
        const chk = { ...(enrichCached.checked || {}) };
        const nowMs = Date.now();
        const due = (part) => !chk[part] || nowMs - chk[part] >= ENRICH_RECHECK_MS[part];
        const lowQuota                = cgConstrained();   // nothing is asked of Congress.gov while there is too little quota: the bulk basics below fill the gaps
        const needsSummary            = !enrichCached.summary && due('summary') && !lowQuota;
        // Re-fetch meta when missing, or when the cached entry predates committeeReportUrl
        // support (key absent entirely; null means "checked, no report").
        // Also when the cosponsors list may have been cut at the old limit of 100 (exactly 100 and not marked complete): only
        // the few bills that large are read again, not every cached bill.
        const needsMeta               = (!enrichCached.meta || !('committeeReportUrl' in enrichCached.meta) || !('cboCostEstimateUrl' in enrichCached.meta) || !('textVersionUrl' in enrichCached.meta) || !('ruleUrl' in enrichCached.meta) || !('policyArea' in enrichCached.meta)
                                        || (enrichCached.meta.cosponsors?.length >= 100 && !enrichCached.meta.cosponsorsComplete)) && due('meta') && !lowQuota;
        const needsCommitteeReport    = !('committeeReport' in (enrichCached.congressStatus || {}));
        const needsStatusVerify       = TERMINAL_STATUSES.has(enrichCached.congressStatus?.status);
        const needsStatusRefresh      = (needsCommitteeReport || needsStatusVerify) && due('status') && !lowQuota;
        // The card is drawn from what is held; what is due to be asked again is asked behind the answer and kept for the next rebuild (a recheck is never worth holding the board for).
        if (needsSummary || needsMeta || needsStatusRefresh) {
          holdOpen((async () => {
            const [summaryResult, newMeta, freshStatus] = await Promise.all([
              needsSummary       ? safeFetchSummary(bill.id)        : Promise.resolve(enrichCached.summary),
              needsMeta          ? safeFetchMeta(bill.id)           : Promise.resolve(enrichCached.meta),
              needsStatusRefresh ? fetchCongressBillStatus(bill.id) : Promise.resolve(undefined),
            ]);
            // undefined = transient error (don't overwrite cache); null = confirmed no data
            const summaryToCache = summaryResult === undefined ? enrichCached.summary : summaryResult;
            const metaToCache    = newMeta      === undefined ? enrichCached.meta    : newMeta;
            // freshStatus != null: replace the full congressStatus (floor action + committeeReport) so a false-positive terminal status gets corrected with the live API result.
            const statusToCache  = freshStatus != null ? freshStatus : enrichCached.congressStatus;
            // what was asked is marked as asked now; an ask that failed (undefined, or a status of null) is tried again in ten minutes
            const mark = (asked, ok, part) => { if (asked) chk[part] = ok ? nowMs : nowMs - ENRICH_RECHECK_MS[part] + ENRICH_RETRY_MS; };
            mark(needsSummary, summaryResult !== undefined, 'summary'); mark(needsMeta, newMeta !== undefined, 'meta'); mark(needsStatusRefresh, freshStatus != null, 'status');
            await setCachedBillEnrichment(env, bill.id, { congressStatus: statusToCache, summary: summaryToCache, meta: metaToCache, checked: chk });
          })());
        }
        summary = enrichCached.summary;
        meta    = enrichCached.meta;

      } else {
        // The first read of a bill, and the keeping of it, as one piece that can finish after the answer has gone out. When the bulk data can already fill the card, the answer waits for it only ENRICH_WAIT_MS:
        // a cold Worker (staging keeps nothing between starts) used to hold the whole board until Congress.gov had answered for every bill, about six requests each.
        const early = await basicsEnrichment(bill.id).catch(() => null);
        // Too little quota to ask about a bill nobody has asked about yet, and the bulk data has it: nothing is sent and nothing is kept, so a later rebuild asks when there is quota. A bill the bulk data does not
        // have yet (new since its last refresh) is still asked for: a card must have details one way or the other.
        const skipAsk = cgConstrained() && !!early;
        const readIt = skipAsk ? Promise.resolve(null) : (async () => {
          const [st, sm, mt] = await Promise.all([fetchCongressBillStatus(bill.id), safeFetchSummary(bill.id), safeFetchMeta(bill.id)]);
          // fetchCongressBillStatus reserves null for a transient failure: a bill it actually checked comes back as an object, even when both fields inside are null. So null means the API was not reached,
          // and persisting it would record "no floor action" for a bill that may have passed. handleBills then serves that entry for an hour. Skip the write and let the next request retry all three.
          if (st !== null) {
            const t0 = Date.now(), retry = (ok, part) => ok ? t0 : t0 - ENRICH_RECHECK_MS[part] + ENRICH_RETRY_MS;
            await setCachedBillEnrichment(env, bill.id, {
              congressStatus: st,
              summary: sm !== undefined ? sm : null,
              meta:    mt !== undefined ? mt : null,
              checked: { summary: retry(sm !== undefined, 'summary'), meta: retry(mt !== undefined, 'meta'), status: t0 },
            });
          }
          return { st, sm, mt };
        })();
        let got;
        if (skipAsk) got = null;
        else if (early) { holdOpen(readIt); got = await Promise.race([readIt.catch(() => null), new Promise((r) => setTimeout(() => r(null), ENRICH_WAIT_MS))]); }
        else got = await readIt;
        if (got) {
          congressStatus = got.st;
          // undefined = transient error; not kept as null, so the next request retries
          summary = got.sm ?? null;
          meta    = got.mt ?? null;
        }
      }
      // whatever Congress.gov could not give (no quota, a failed ask, a summary it lacks) comes from GovInfo's bulk data when that has it, so a card is not left blank
      if (!congressStatus || !summary || !meta || !bill.title) {
        const fb = await basicsEnrichment(bill.id).catch(() => null);
        if (fb) {
          if (!congressStatus) congressStatus = fb.congressStatus;
          if (!summary) summary = fb.summary;
          if (!meta) meta = fb.meta;
          if (!bill.title && fb.title) bill.title = fb.title;
        }
      }
      if (congressStatus) {
        // Only apply floor-action fields when a floor action was actually found, and it happened this week (see congressStatusIsThisWeek)
        if (congressStatus.status && congressStatusIsThisWeek(congressStatus, statusFloorISO)) {
          bill.status = congressStatus.status;
          bill.latestAction = congressStatus.statusText;
          bill.considered = true;
          bill.actionSource = 'congress';
          bill.actionSourceUrl = null; // client builds the URL from billIdToCongressUrl()
          if (congressStatus.actionDate) {
            bill.latestActionDate = new Date(congressStatus.actionDate + 'T00:00:00Z');
          }
        }
        if (congressStatus.committeeReport) {
          bill.committeeReport     = congressStatus.committeeReport.text;
          bill.committeeReportDate = congressStatus.committeeReport.date;
        }
      }
      if (summary) {
        // Strip bill title if Congress.gov repeats it verbatim at the start of the summary
        let text = summary;
        const titleTrimmed = (bill.title || '').trim();
        if (titleTrimmed && text.startsWith(titleTrimmed)) {
          text = text.slice(titleTrimmed.length).replace(/^[\s.,:;—–\-]+/, '').trim();
        }
        bill.summary = text || summary;
      }
      if (meta) {
        if (meta.sponsor) bill.sponsor = meta.sponsor;
        if (meta.cosponsors) bill.cosponsors = meta.cosponsors;
        if (meta.committees) bill.committees = meta.committees;
        if (meta.committeeReportUrl) bill.committeeReportUrl = meta.committeeReportUrl;
        if (meta.committeeReportCitation) bill.committeeReportCitation = meta.committeeReportCitation;
        if (meta.ruleUrl) { bill.ruleUrl = meta.ruleUrl; bill.ruleTitle = meta.ruleTitle; }
        if (meta.policyArea) bill.policyArea = meta.policyArea;
        if (meta.textVersionUrl) { bill.textVersionUrl = meta.textVersionUrl; bill.textVersionType = meta.textVersionType; bill.textVersionDate = meta.textVersionDate; }
        if (meta.cboCostEstimateUrl) { bill.cboCostEstimateUrl = meta.cboCostEstimateUrl; bill.cboCostEstimateTitle = meta.cboCostEstimateTitle; }
      }
    })));

    // Apply the KV ratchet: restore any terminal statuses (passed/failed) from cache
    // that the live fetch missed (e.g. yesterday's voice votes, Congress.gov lag).
    // Skip congress-sourced entries; those are always re-verified from the live API,
    // so a stale/incorrect congress status in the ratchet must not override the fresh result.
    for (const bill of allBills) {
      const cached = cachedStatuses[bill.id];
      if (!cached || cached.actionSource === 'congress') continue;
      if ((STATUS_RANK[cached.status] ?? 0) > (STATUS_RANK[bill.status] ?? 0)) {
        bill.status = cached.status;
        bill.latestAction = cached.statusText ?? bill.latestAction;
        bill.considered = true;
        if (cached.actionSource) bill.actionSource = cached.actionSource;
        if (cached.actionSourceUrl) bill.actionSourceUrl = cached.actionSourceUrl;
        if (cached.latestActionDate) bill.latestActionDate = cached.latestActionDate;
      }
    }

    // Write back any newly reached terminal statuses so they persist for the week.
    const { updated: newCache, changed } = ratchetStatuses(cachedStatuses, allBills);
    if (changed) await saveCachedBillStatuses(env, weekKey, newCache);

    // Stamp SAP URL on each bill that has a matching Statement of Administration Policy.
    // sapMap keys are normalized bill IDs (same normId convention as parseBillsFromSection).
    for (const bill of allBills) {
      const normId = bill.id.replace(/([A-Z])\.\s+(?=[A-Z])/gi, '$1.');
      const sapUrl = sapMap[normId] || sapMap[bill.id];
      if (sapUrl) bill.sapUrl = sapUrl;
    }

    // ALSO ON THE FLOOR: measures the Clerk's floor log shows the House taking up that the Majority Leader's schedule never listed (a discharge rule and the bill it brings up, a bill
    // resumed as unfinished business, ...). The panel is built from the schedule, so without this they have no card at all (10 to 11 November 2026: H.Res. 1247, H.R. 2102 and H.R. 9237).
    // Everything here is the Clerk's own wording, the title from the quoted text of the "Considered ..." row and the status from the same reading as every other card; a measure with no
    // outcome row yet shows what the Clerk last said, and corrects itself when the Clerk posts the next row.
    const alsoOnFloorBills = offScheduleBills(allBills, proceedingsTitles, proceedingsStatuses, proceedingsDates, proceedingsMoments);

    return new Response(JSON.stringify({
      ruleBills: ruleBills,
      suspensionBills: suspensionBills,
      mayBeConsideredBills: mayBeConsideredBills,
      alsoOnFloorBills: alsoOnFloorBills,
      lastUpdated: new Date(),
      weekDate: weekDate,
      rawHeaders: {
        weekTitle: selectedEntry.title,
        updated: contentUpdatedAt,
        ruleHeader: ruleHeaderMatch ? ruleHeaderMatch[0] : '',
        ruleHres: governingHres || '',
        suspensionHeader: suspensionHeaderMatch ? suspensionHeaderMatch[0] : '',
        mayBeConsideredHeader: mayBeConsideredHeaderMatch ? mayBeConsideredHeaderMatch[0] : ''
      },
      consideredBills: [...ruleBills, ...suspensionBills, ...mayBeConsideredBills].filter(b => b.considered).map(b => b.id)
    }), {
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=30', // 30 seconds; bills update during active floor sessions
        // A full response built without an API key has no summaries, sponsors,
        // cosponsors or committees. It is still worth serving, but it must never
        // be written to the shared KV cache: one misconfigured isolate would
        // otherwise blank out every bill modal on the site for an hour.
        ...(!quick && !_congressApiKey ? { [KV_NO_STORE_HEADER]: '1' } : {})
      }
    });

  } catch (error) {
    return new Response(JSON.stringify({
      ruleBills: [],
      suspensionBills: [],
      error: `Failed to fetch bills: ${error.message}`
    }), {
      status: 500,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json', 'Cache-Control': 'no-store'
      }
    });
  }
}

// The voting days ICS, as the House Calendar panel's source link shows it (the popover asks for it only when opened): the
// calendar's header and the VEVENT entries for the days between `from` and `to` (YYYY-MM-DD), verbatim. The calendar covers a
// whole year, so the days the panel is drawing are the whole of what is shown and the rest is only counted.
async function handleVotingDaysSource(request) {
  const q = new URL(request.url).searchParams;
  const from = q.get('from') || '', to = q.get('to') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return new Response(JSON.stringify({ error: 'from and to must be YYYY-MM-DD' }), {
      status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }
  try {
    const ics = (await fetchRSSFeed(RSS_FEEDS.votingDays)).replace(/\r/g, '');
    const first = ics.indexOf('BEGIN:VEVENT');
    const header = (first > 0 ? ics.slice(0, first) : '').trim();
    const all = ics.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g) || [];
    const day = (e) => { const m = e.match(/DTSTART[^:\n]*:(\d{4})(\d{2})(\d{2})/); return m ? `${m[1]}-${m[2]}-${m[3]}` : ''; };
    const events = all.filter((e) => { const d = day(e); return d && d >= from && d <= to; });
    return new Response(JSON.stringify({ url: RSS_FEEDS.votingDays, header, total: all.length, events }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 502, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }
}

async function handleVotingDays(env) {
  try {
    const icsText = await fetchRSSFeed(RSS_FEEDS.votingDays);
    console.log('ICS text length:', icsText.length);
    console.log('ICS fetch successful, first 200 chars:', icsText.substring(0, 200));
    
    // Enhanced ICS parsing - extract dates and summaries
    const events = [];
    const lines = icsText.split('\n');
    let currentEvent = {};
    
    for (const line of lines) {
      const trimmedLine = line.trim();
      
      if (trimmedLine === 'BEGIN:VEVENT') {
        currentEvent = {};
      } else if (trimmedLine === 'END:VEVENT') {
        if (currentEvent.date) {
          events.push({
            date: currentEvent.date,
            summary: currentEvent.summary || 'Voting Day'
          });
          console.log('Found voting day:', currentEvent.date, 'summary:', currentEvent.summary);
        }
        currentEvent = {};
      } else if (trimmedLine.startsWith('DTSTART;VALUE=DATE:')) {
        const dateMatch = trimmedLine.match(/DTSTART;VALUE=DATE:(\d{8})/);
        if (dateMatch) {
          const dateStr = dateMatch[1];
          currentEvent.date = `${dateStr.substring(0, 4)}-${dateStr.substring(4, 6)}-${dateStr.substring(6, 8)}`;
        }
      } else if (trimmedLine.startsWith('SUMMARY:')) {
        currentEvent.summary = trimmedLine.substring(8).trim();
      }
    }
    
    console.log('Parsed voting days:', events);

    // Find the last date that had actual roll calls in KV; used by the client
    // to detect fly-in days even when scheduled vote days were cancelled.
    let lastActualVoteDate = null;
    if (env?.HLS_CACHE) {
      const etNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
      for (let i = 1; i <= 14; i++) {
        const d = new Date(etNow);
        d.setDate(d.getDate() - i);
        const key = `roll-log-${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
        const raw = await env.HLS_CACHE.get(key);
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (parsed.entries?.length > 0) {
              lastActualVoteDate = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
              break;
            }
          } catch {}
        }
      }
    }

    return new Response(JSON.stringify({
      votingDays: events.sort((a, b) => new Date(b.date) - new Date(a.date)).reverse(), // Sort by date, newest first
      lastActualVoteDate, // YYYY-MM-DD of last day with actual roll calls, or null
    }), {
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=3600' // 1 hour
      }
    });
  } catch (error) {
    return new Response(JSON.stringify({ 
      votingDays: [], 
      error: `Failed to fetch voting days: ${error.message}` 
    }), {
      status: 500,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json', 'Cache-Control': 'no-store'
      }
    });
  }
}

// The airport delays come from the FAA's own public Airport Status Web Service on its API gateway, NOT from nasstatus.faa.gov: that host answers this Worker "403 Access Denied" (seen from 19 November 2026,
// staging and production alike, while it answers every other client), and the project's rule is not to get around a refusal. The service carries the same ground stops, ground delays, arrival and
// departure delays and closures; lib/faa-delays.js writes them in the shape the panel has always read, so the panel is unchanged.
const FAA_DELAYS_URL = 'https://external-api.faa.gov/asws/api/airport/delays';
// The delay list says an airport has an arrival or departure delay but not which, nor its trend; the airport's own status says both ("Type": "Departure", "Trend": "Increasing"). Up to twelve airports are asked,
// together; one that cannot be read keeps its list entry, which the panel then skips (it shows arrivals for the Washington airports and departures for the rest, so it needs the type).
async function withArriveDepartTypes(json) {
  const items = (json && json.ArriveDepartDelays && json.ArriveDepartDelays.arriveDepart) || [];
  if (!items.length) return json;
  const codes = [...new Set(items.map((i) => i.airport))].filter((c) => /^[A-Z]{3,4}$/.test(c)).slice(0, 12);
  const got = Object.fromEntries(await Promise.all(codes.map(async (code) => {
    try { return [code, JSON.parse(await fetchSource(`https://external-api.faa.gov/asws/api/airport/status/${code}`, `FAA status ${code}`))]; } catch { return [code, null]; }
  })));
  const out = [];
  for (const it of items) {
    const typed = ((got[it.airport] && got[it.airport].Status) || []).filter((x) => x && (x.Type === 'Arrival' || x.Type === 'Departure'));
    if (!typed.length) { out.push(it); continue; }
    for (const x of typed) {
      if (out.some((o) => o.airport === it.airport && o.type === x.Type)) continue;
      out.push({ airport: it.airport, reason: x.Reason || it.reason, minTime: x.MinDelay || it.minTime, maxTime: x.MaxDelay || it.maxTime, type: x.Type, trend: x.Trend });
    }
  }
  return { ...json, ArriveDepartDelays: { ...json.ArriveDepartDelays, arriveDepart: out } };
}
async function handleAirportDelays() {
  try {
    const text = await fetchSource(FAA_DELAYS_URL, 'FAA airport status service');
    let json;
    try { json = JSON.parse(text); } catch { throw new Error('the FAA airport status service did not answer JSON'); }
    if (!json || typeof json !== 'object' || !json.status) throw new Error('not the FAA airport status answer');
    return new Response(JSON.stringify({ xmlData: globalThis.FaaDelays.toXml(await withArriveDepartTypes(json)) }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' }   // 5 minutes
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: `Failed to fetch airport delays: ${error.message}` }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
  }
}

async function handleMemberData(env) {
  return kvCache(env, 'member-data-xml', 3600, async () => {
    try {
      const xmlText = await fetchRSSFeed(RSS_FEEDS.memberData, 15000);
      return new Response(JSON.stringify({ xmlData: xmlText }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' }
      });
    } catch (error) {
      return new Response(JSON.stringify({ error: `Failed to fetch member data: ${error.message}` }), {
        status: 500,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }
  });
}

// ── Senate ───────────────────────────────────────────────────────────────────
//
// The Senate publishes completed roll calls as XML. Nothing here is live: the
// summary list carries a day and no time ("24-Sep"), and each vote's own file
// shows the lag -- vote 244 of 24 Sep is stamped 13:45 and was last modified at
// 15:05. Treat it as the record catching up.
//
// The Senate has no electronic voting, so a running tally does not exist to be
// published: members vote orally and the tally clerk marks a sheet. Anything
// that wants a live Senate vote count has to come from somewhere else, and
// whether that somewhere exists is what dev/senate-rollcall-probe.mjs measures.
function senateSession() {
  // Two sessions a Congress, one per calendar year, each beginning at noon on 3 January (lib/congress-clock.js).
  return globalThis.CongressClock.sessionAt(Date.now());
}

// The Senate roster, which is also the balance of power.
//
// 100 seats, fixed. Unlike the House there is no apportionment to track, so a
// vacancy is simply 100 minus the members the roster carries, and the roster is
// the only thing that has to be fetched.
//
// Control is NOT just "most seats". Both independents currently caucus with the
// Democrats, and the Vice President breaks ties, so a 50-48-2 Senate is run by
// whichever party the independents sit with and not by the larger bloc. The
// roster records a party and says nothing about caucusing, so this reports an
// outright majority when one exists and declines to guess when one does not.
// The Senate's own session-day record.
//
// floor_schedule.xml is one row per day the Senate actually convened, with the
// convene and adjourn times, what kind of adjournment it was, when it next
// convenes and whether that next sitting is a pro forma. That last flag matters:
// a pro forma day is gavel in, gavel out, and calling it "in session" would be
// true but useless.
//
// 2026_schedule.xml is the other half and the inverse: the tentative annual
// schedule lists the NON-legislative periods, the planned recesses. Together
// they cover what happened and what is planned. It is tentative by its own
// title, so it is reported as planned rather than as fact.
// Who missed the last roll call.
//
// The Senate's per-vote file carries all 100 members with a vote_cast of Yea,
// Nay or Not Voting, which is the whole panel. What it does not carry is a
// bioguide id -- only lis_member_id, an internal key like "S428" -- so the
// roster is joined in for photos.
//
// That join is on last name and state, not on any id. The chamber seating XML
// makes the case for why: its bioguide for Ossoff reads P000612, which is not
// his and not in the roster at all. Names and states have matched 100 of 100
// every time they have been checked; the ids have not.
// What is pending on the Senate floor: the Calendar of Business, General Orders.
//
// There is no Senate equivalent of docs.house.gov's BillsThisWeek. The Majority
// Leader announces the week aloud and it moves, and what passes by unanimous
// consent is cleared through the cloakrooms' hotline, which is internal to
// Senate offices and published nowhere. General Orders is the nearest published
// thing: every measure reported out of committee and awaiting floor action.
//
// It is a BACKLOG, not an agenda -- 528 measures as of this writing, some sitting
// since January -- so the board sorts by calendar number descending and shows the
// most recently placed. That is the live edge of it, and closest in spirit to
// what the House panel shows.
//
// govinfo publishes it per sitting day as CCAL-{congress}scal-{date}, part 6.
// The /content/pkg/ path needs no API key; only api.govinfo.gov does.
const GEN_ORDERS_ACT_COL = 47;   // where the "Reported or Placed on" column starts
const GEN_ORDERS_MEAS_COL = 21;  // where the title column starts

function parseGeneralOrders(html) {
  const TYPE = String.raw`[SH]\.\s?(?:J\.\s?Res\.|Con\.\s?Res\.|Res\.|R\.)?`;
  const text = html.replace(/<[^>]+>/g, '').replace(/\[\[Page[^\]]*\]\]/g, '');
  const out = [];
  // Records are separated by blank lines. The columns are fixed width and the
  // text wraps within them, so a record is several lines wide, not one.
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.split('\n').map((l) => l.replace(/\s+$/, ''))
      .filter((l) => l.trim() && !l.includes('____'));
    if (!lines.length) continue;
    const left = lines.map((l) => l.slice(0, GEN_ORDERS_ACT_COL));
    const right = lines.map((l) => l.slice(GEN_ORDERS_ACT_COL).trim());
    const m = left[0].match(new RegExp(String.raw`^\s*(\d{1,4})\s+(${TYPE})\s*(\d+)?\s*(.*)$`));
    if (!m) continue;
    const mtype = m[2].trim();
    let mnum = m[3];
    let body = left.slice(1);
    if (!mnum) {
      // A concurrent resolution wraps: "S. Con. Res." on the first line and its
      // number alone on the next. Five of the 528 do this, and dropping them
      // was the difference between 523 and a clean parse.
      for (let i = 0; i < body.length; i++) {
        const n = body[i].slice(0, GEN_ORDERS_MEAS_COL).match(/^\s*(\d+)\s*$/);
        if (!n) continue;
        mnum = n[1];
        body = [...body.slice(0, i),
                ' '.repeat(GEN_ORDERS_MEAS_COL) + body[i].slice(GEN_ORDERS_MEAS_COL),
                ...body.slice(i + 1)];
        break;
      }
    }
    if (!mnum) continue;
    out.push({
      order: Number(m[1]),
      measure: `${mtype} ${mnum}`.replace(/\s+/g, ' ').trim(),
      author: body.map((l) => l.slice(0, GEN_ORDERS_MEAS_COL).trim()).filter(Boolean).join(' ').trim(),
      title: [m[4].trim(), ...body.map((l) => l.slice(GEN_ORDERS_MEAS_COL).trim())].filter(Boolean).join(' ').trim(),
      action: right.filter(Boolean).join(' '),
    });
  }
  return out;
}

// Fill in what the printed calendar cannot hold.
//
// Its columns are 26 characters wide and the text wraps inside them, so the
// author arrives cut mid-word -- "Senator Tuberville and o" -- and the title is
// whatever fits. Congress.gov has the real sponsor, the full title and the
// latest action, which is usually newer than "placed on the calendar".
//
// Only the measures the board actually shows are looked up. At 24 per six-hour
// cache window that is nowhere near the 1,000/hour the free tier allows, and
// there is no reason to spend requests on the 500 rows nobody sees.
//
// A failed lookup keeps the calendar's own values rather than blanking the row:
// the printed calendar is the authority for what is pending, and Congress.gov
// is only decoration on top of it.
// What is actually on the Senate floor next.
//
// This is the answer to the question General Orders cannot answer. That is a
// 528-row backlog of everything reported out of committee; this is the agenda.
// The Senate itself publishes no such thing -- the Leader announces the day
// aloud -- but the Democratic Caucus writes it up each evening for the next
// sitting day, naming the measure, its calendar number and the vote times.
//
// PARTISAN SOURCE, LABELLED AS ONE. It is a caucus publication, not a Senate
// record, and the board says so on the panel the way it credits the Democratic
// Whip on the House side. The schedule it describes is the chamber's, and the
// cloakrooms agree about it, but the attribution belongs on screen.
//
// There is no feed: no RSS is advertised and the obvious paths 404, so the
// listing page is read and the newest post followed.
// Everything the Senate bill modal shows, in one call.
//
// Congress.gov splits a bill across several endpoints -- the record, its
// summaries, its cosponsors, its committees -- so the page would need four
// round trips and its own API key to build this. The Worker already has the
// key, so it does the fan-out and returns one object.
// Nominations pending on the Executive Calendar.
//
// The Senate spends a large share of its floor time on nominations and none of
// them are bills, so the measures feed misses them entirely. These are the two
// files the Senate publishes for it, civilian and non-civilian.
//
// Only records with a NUMERIC ExecutiveCalendarNumber are on the calendar. The
// non-civilian file carries 193 records but 166 of them read "DESK", meaning
// the nomination is on the Secretary's desk and has not reached the calendar
// yet; taking the file at face value would have shown seven times more than is
// actually pending, nearly all of it routine military promotions.
const NOM_BASE = 'https://www.senate.gov/legislative/LIS/nominations';
// Every file the Senate publishes, not just the calendar ones. A privileged
// nomination can reach the floor without sitting on the Executive Calendar, and
// withdrawn and returned ones explain why something that was pending is gone.
const NOMINATION_FEEDS = [
  { stage: 'calendar',   kind: 'civilian', file: 'NomCivilianPendingCalendar' },
  { stage: 'calendar',   kind: 'military', file: 'NomNonCivilianPendingCalendar' },
  { stage: 'privileged', kind: 'civilian', file: 'NomPrivileged' },
  { stage: 'committee',  kind: 'civilian', file: 'NomCivilianPendingCommittee' },
  { stage: 'committee',  kind: 'military', file: 'NomNonCivilianPendingCommittee' },
  { stage: 'confirmed',  kind: 'civilian', file: 'NomCivilianConfirmed' },
  { stage: 'confirmed',  kind: 'military', file: 'NomNonCivilianConfirmed' },
  { stage: 'withdrawn',  kind: 'civilian', file: 'NomWithdrawn' },
  { stage: 'failed',     kind: 'civilian', file: 'NomFailedOrReturned' },
];

async function handleSenateNominations(env) {
  return kvCache(env, `senate-nominations-${CURRENT_CONGRESS}-v6`, 3600, async () => {
    const UA = BOT_HEADERS;
    const pick = xmlNomination;

    const out = [];
    for (const feed of NOMINATION_FEEDS) {
      let xml;
      try {
        const r = await fetch(`${NOM_BASE}/${feed.file}.xml`, { headers: UA, signal: AbortSignal.timeout(25_000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        // senate.gov answers 200 with its own HTML for a path that does not exist.
        if (!/xml/i.test(r.headers.get('Content-Type') || '')) throw new Error('not XML');
        xml = await r.text();
      } catch (e) {
        console.warn(`[house-floor] nominations ${feed.kind}: ${e.message}`);
        continue;
      }
      for (const m of xml.matchAll(/<Nomination [^>]*>([\s\S]*?)<\/Nomination>/g)) {
        const b = m[1];
        const cal = pick(b, 'ExecutiveCalendarNumber');
        // Only the calendar stage requires a number. In committee a nomination
        // has none yet, and "DESK" means it sits on the Secretary's desk rather
        // than on the calendar -- 166 of the 193 non-civilian records say that.
        if (feed.stage === 'calendar' && !/^\d+$/.test(cal)) continue;
        out.push({
          stage: feed.stage,
          kind: feed.kind,
          calendarNo: /^\d+$/.test(cal) ? Number(cal) : null,
          pn: pick(b, 'NominationDisplayNumber'),
          description: pick(b, 'ReportingDescription'),
          organization: pick(b, 'Organization'),
          committee: pick(b, 'CommitteeFullName'),
          received: pick(b, 'ReceivedDate') || null,
          reported: pick(b, 'ReportingStageDate') || null,
        });
      }
    }
    if (!out.length) throw new Error('nominations: nothing pending parsed from either file');

    // Newest calendar number first, which is the end that moves.
    out.sort((a, b) => (b.calendarNo ?? -1) - (a.calendarNo ?? -1)
                   || String(b.reported).localeCompare(String(a.reported)));
    const by = (st) => out.filter((n) => n.stage === st);
    return new Response(JSON.stringify({
      congress: CURRENT_CONGRESS,
      total: out.length,
      counts: {
        calendar: by('calendar').length,
        privileged: by('privileged').length,
        committee: by('committee').length,
        confirmed: by('confirmed').length,
        withdrawn: by('withdrawn').length,
        failed: by('failed').length,
      },
      // The calendar stage is the one that can reach the floor, so it is sent
      // whole. The others are capped: "in committee" alone runs to hundreds and
      // the panel shows a window, not an archive.
      // All of them. Each section scrolls on its own, so a slice would have
      // meant a list that stops short of its own heading count.
      nominations: out,
    }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
    });
  });
}

// ── Procedural stages ────────────────────────────────────────────────────────
//
// A Senate measure does not get one vote, it gets a chain of them, and the roll
// call record names every link. S. 4668 over thirteen days:
//
//   235  15-Sep  On Cloture on the Motion to Proceed   Agreed to  74-24
//   236  17-Sep  On the Motion to Proceed              Agreed to  77-22
//   240  22-Sep  On the Cloture Motion S.Amdt. 6776    Agreed to  70-21
//   242  24-Sep  On the Amendment S.Amdt. 6776         Agreed to  77-23
//   243  24-Sep  On the Cloture Motion                 Agreed to  74-25
//
// Listed flat that is five unrelated rows. Grouped by measure it is one bill
// most of the way to passage, which is the thing worth showing.
//
// The stage names are stable and countable, so the buckets are derived from
// `question` rather than guessed: across this session, On the Cloture Motion 54,
// On the Nomination 52, On the Motion to Proceed 29, On Cloture on the Motion to
// Proceed 18, On the Motion to Discharge 15, On Passage of the Bill 6. Of 244
// votes, 234 classify; the other 10 are points of order, motions to table and
// motions to commit, which do not advance a measure and are kept as such.

// Classification order is not display order and must not be sorted.
// "On the Cloture Motion S.Amdt. 6776" matches three of these patterns, and
// only the first match is right.
const SENATE_VOTE_STAGES = [
  { key: 'discharge',    re: /^On the Motion to Discharge/i },
  { key: 'cloture-mtp',  re: /^On Cloture on the Motion to Proceed/i },
  { key: 'mtp',          re: /^On the Motion to Proceed/i },
  { key: 'cloture-amdt', re: /^On the Cloture Motion\s+\S*Amdt\./i },
  { key: 'cloture',      re: /^On the Cloture Motion/i },
  { key: 'amendment',    re: /Amdt\./i },
  { key: 'final',        re: /^On (?:Passage|the Nomination|the Concurrent Resolution|the Resolution|the Joint Resolution)/i },
];

// The chain a measure actually travels, in order, which is the order the board
// reads in reverse. Amendments are disposed of before cloture is invoked on the
// measure itself, which is the order the record shows (S. 4668: amendment at
// roll 242, cloture at 243), not the order the names suggest.
//
// Discharge is deliberately not on it. A motion to discharge carried twice in
// 15 attempts this session, and both times the measure died at the very next
// step: S.J.Res. 185 was discharged on 19 May and its motion to proceed was
// rejected on 24 June, S.J.Res. 98 was discharged on 8 January and lost a
// point of order on the 14th. Not one discharged measure has reached a final
// vote, so it is a stage that leads nowhere and does not deserve a column.
// The same goes for points of order, motions to table and motions to commit.
//
// They are still votes, so they still hang off a measure as chips. What they
// no longer do is decide which column it sits in.
const SENATE_STAGE_CHAIN = ['cloture-mtp', 'mtp', 'cloture-amdt', 'amendment', 'cloture', 'final'];

// Invoking cloture is the one thing that guarantees the next vote happens. That
// is what cloture is for: it ends debate and puts the vote it unlocked on a
// fixed clock. So a measure that has just carried one of these has cleared that
// step and is waiting at the next, and filing it under the cloture it already
// won would show it a column behind where it stands.
//
// Measured across this session, after a CARRIED vote the next on-chain vote was:
//
//   cloture       -> final       51 of 51    determined
//   cloture-amdt  -> amendment    3 of  3    determined
//   cloture-mtp   -> mtp          3 of  5    determined (the other two cleared
//                                            the motion to proceed by consent,
//                                            with no roll call to record)
//   mtp           -> cloture-amdt 3, amendment 3, cloture 2, final 2
//   amendment     -> amendment 4, cloture 2, final 1
//
// Only the three cloture rows are determined, and they are determined by the
// rule rather than by the record. The two substantive rows depend on whether
// anyone offers an amendment, so a measure that has carried its motion to
// proceed stays filed under the motion to proceed: the board does not know
// what comes next and will not guess.
//
// This is also what the two columns have been claiming all along. The right
// column is the cloture that unlocks the vote on its left, so clearing a cell
// on the right moves the measure to the cell on its left.
const SENATE_CLOTURE_UNLOCKS = { 'cloture-mtp': 'mtp', 'cloture-amdt': 'amendment', cloture: 'final' };

// How far back the board looks, counted in roll calls rather than days.
//
// Days do not survive a recess. Measured on 27 September, nothing at all had
// happened in the previous 45 days and then ten measures appeared at once,
// because the Senate was out for August: a 30-day window would have emptied
// the panel for six weeks and then overflowed it. Roll call numbers only
// advance when the Senate votes, so this shows the same amount of business
// whatever the calendar is doing. Fifty reaches back to mid-July from the end
// of September, which spans the recess and still only keeps 24 measures.
const SENATE_STAGE_WINDOW = 50;

function senateVoteStage(question) {
  for (const s of SENATE_VOTE_STAGES) if (s.re.test(question)) return s.key;
  return 'other';
}

// "Agreed to", "Confirmed", "Passed" and "Well Taken" carry; "Rejected" does
// not. Those five are the whole vocabulary of the result field this session.
function senateVoteCarried(result) {
  return /^(agreed to|confirmed|passed|well taken)$/i.test(String(result || '').trim());
}

// What the measure is, as opposed to what the motion was.
//
// Every title puts the motion first and the measure's own description after a
// semicolon: "Motion to Proceed to S. 4668; A bill to protect the name, image,
// and likeness rights...". An amendment vote is the exception -- its title
// describes the amendment ("Amdt. No. 6776; In the nature of a substitute") --
// so those are skipped unless nothing else is left. A confirmation has no
// semicolon at all and the whole remainder is the nominee and the post.
function senateVoteSubject(title) {
  const bare = String(title || '')
    .replace(/^(?:Motion to Invoke Cloture|Confirmation|Motion to Discharge|Motion to Table)\s*:?\s*/i, '')
    .trim();
  const semi = bare.indexOf(';');
  return (semi >= 0 ? bare.slice(semi + 1) : bare).trim();
}

function buildSenateStages(xml, congress, session) {
  const g = xmlPlain;

  const byMeasure = new Map();
  for (const m of xml.matchAll(/<vote>([\s\S]*?)<\/vote>/g)) {
    const b = m[1];
    const measure = g(b, 'issue');
    if (!measure) continue;
    const num = Number(g(b, 'vote_number'));
    const question = g(b, 'question');
    const result = g(b, 'result');
    const vote = {
      rollCall: num,
      date: g(b, 'vote_date'),
      question,
      result,
      carried: senateVoteCarried(result),
      yeas: Number(g(b, 'yeas')) || 0,
      nays: Number(g(b, 'nays')) || 0,
      stage: senateVoteStage(question),
      title: g(b, 'title'),
      url: `https://www.senate.gov/legislative/LIS/roll_call_votes/vote${congress}${session}/vote_${congress}_${session}_${String(num).padStart(5, '0')}.htm`,
    };
    if (!byMeasure.has(measure)) byMeasure.set(measure, []);
    byMeasure.get(measure).push(vote);
  }

  const measures = [];
  for (const [measure, votes] of byMeasure) {
    votes.sort((a, b) => a.rollCall - b.rollCall);   // chronological: the chain reads down

    // The bucket is where the measure stands now, which is the stage of its most
    // recent vote ON THE CHAIN, not the furthest stage it has ever reached. A
    // measure can go backwards: S. 1383 failed cloture on 21 March and was back
    // taking cloture on a fresh amendment on the 26th, so ranking by furthest
    // would have filed it under a stage it had already lost.
    //
    // Reading past the off-chain votes is what lets a discharge stop being a
    // column without the measure disappearing. S.J.Res. 185 was discharged and
    // then lost its motion to proceed, so it belongs under MOTION TO PROCEED
    // with the discharge hanging off it, which is both truer and more useful
    // than a DISCHARGED column it would have sat in forever.
    //
    // A measure with no on-chain vote at all never got out of the procedural
    // anteroom and is dropped. Fifteen did that this session, all of them war
    // powers or arms sale resolutions blocked at the door.
    //
    // It also means repeated attempts at one stage are one card, not many.
    // H.R. 7147 failed cloture on the motion to proceed seven times between
    // 12 February and 26 March: a failed cloture neither kills a measure nor
    // moves it, it accumulates attempts at the same stage, and the card shows
    // the seventh with the other six stacked above it.
    const onChain = votes.filter((v) => SENATE_STAGE_CHAIN.includes(v.stage));
    if (!onChain.length) continue;
    const head = onChain[onChain.length - 1];

    // A carried cloture advances the measure to the stage it unlocked, where it
    // waits with no vote of its own yet. S. 4668 invoked cloture on the measure
    // on 24 September and is down for passage on the 28th: it belongs under
    // PASSAGE AND CONFIRMATION as pending, not under CLOTURE ON THE MEASURE as
    // though the cloture vote were still the news.
    const unlocked = head.carried ? SENATE_CLOTURE_UNLOCKS[head.stage] : null;
    const stage = unlocked || head.stage;

    // The description comes from a vote about the measure, not about one of its
    // amendments, so those are only read when there is nothing else.
    let subject = '';
    for (const v of [...votes].reverse()) {
      if (v.stage === 'amendment' || v.stage === 'cloture-amdt') continue;
      subject = senateVoteSubject(v.title);
      if (subject) break;
    }
    if (!subject) for (const v of [...votes].reverse()) {
      subject = senateVoteSubject(v.title);
      if (subject) break;
    }

    measures.push({
      measure,
      subject,
      stage,
      // Three states, and the card draws each differently. `pending` has no
      // result of its own yet, so the vote that got it there becomes the top
      // chip instead of the card's own tally.
      status: unlocked ? 'pending' : head.carried ? 'passed' : 'failed',
      pending: Boolean(unlocked),
      latest: head,
      // Everything below the card, oldest first, which is the order it
      // happened. A pending card keeps its own last vote in here, because that
      // vote is finished business and the card is about what comes next.
      chain: unlocked ? votes : votes.filter((v) => v !== head),
      votes: votes.length,
      date: head.date,
      rollCall: head.rollCall,
    });
  }

  // Pending first, then newest. A bucket holds one measure that is waiting for
  // a vote and a run of others that already had theirs, and the waiting one is
  // the only thing on the card that has not happened yet. Sorting it purely by
  // roll call buried S. 4668, which is down for passage on Monday, under a
  // concurrent resolution that was rejected on Wednesday.
  measures.sort((a, b) => (b.pending - a.pending) || (b.rollCall - a.rollCall));
  const latest = measures.length ? measures[0].rollCall : 0;
  const cutoff = latest - SENATE_STAGE_WINDOW;
  const recent = measures.filter((m) => m.rollCall > cutoff);
  const stages = {};
  for (const key of SENATE_STAGE_CHAIN) stages[key] = recent.filter((m) => m.stage === key);
  return {
    stages,
    latest,
    // What the window actually reached back to, so the panel can say so rather
    // than silently showing a slice.
    since: recent.length ? recent[recent.length - 1].date : null,
    kept: recent.length,
    total: measures.length,
  };
}

// ── Senate floor proceedings ─────────────────────────────────────────────────
//
// The Senate's own narrative of a sitting day, which is the nearest thing it
// publishes to the Clerk's proceedings feed the House board reads. It is not a
// live feed and does not pretend to be: the page carries one day, the last one
// the Senate sat, and gains the next day's record after that day ends.
//
// Structure, as published: an <h2 class="headings"> for the date, then one per
// section -- The Journal, Certain Procedures Dispensed With, Transaction of
// Morning Business, Legislative Business, Adjournment. Inside Legislative
// Business each measure is a div.docnum naming it and its sponsor, followed by
// one or more div.status lines saying what happened to it.
//
// An amendment is also a div.docnum, nested in a div.amendment. Rather than
// track that nesting, they are told apart by where the link points:
// congress.gov /amendment/ against /bill/. Same answer, no brackets to count.

function senateProceedingsText(html) {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#8217;|&rsquo;/g, "'").replace(/&#8220;|&#8221;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/\s+/g, ' ')
    .trim();
}

// Where the record stops and the website starts.
//
// The last section is always Adjournment and its chunk runs to the end of the
// document, so it swallowed the whole page: "...until 3 p.m. on Monday,
// September 28, 2026. Bills, Acts, & Laws Nominations Treaties Votes Floor
// Proceedings ... Contact | Content Responsibility | Usage Policy ...".
//
// The page marks its own region with comments, which is the boundary to trust
// over any phrase in the prose. Two fallbacks behind it: the sidebar column
// that follows the region, and failing that the whole document, because a
// parser that returns the footer is better than one that returns nothing.
function senateProceedingsRegion(html) {
  const begin = html.search(/<!--\s*BEGIN MAIN\s*-->/i);
  const end = html.search(/<!--\s*END MAIN\s*-->/i);
  if (begin >= 0 && end > begin) return html.slice(begin, end);
  const side = html.search(/<div[^>]+id="secondary_col1"/i);
  if (side > 0) return html.slice(0, side);
  return html;
}

function parseSenateProceedings(html) {
  // The page's own style block sits between the h1 and the first heading and
  // would otherwise be swept into the opening narrative.
  const body = senateProceedingsRegion(html).replace(/<style[\s\S]*?<\/style>/gi, '');

  const heads = [...body.matchAll(/<h2 class="headings"[^>]*>([\s\S]*?)<\/h2>/gi)];
  if (!heads.length) throw new Error('floor activity: no headings found');

  const date = senateProceedingsText(heads[0][1]);
  const sections = [];

  for (let i = 1; i < heads.length; i++) {
    const heading = senateProceedingsText(heads[i][1]);
    const from = heads[i].index + heads[i][0].length;
    const to = i + 1 < heads.length ? heads[i + 1].index : body.length;
    const chunk = body.slice(from, to);

    // Legislative Business is the only section built out of measures. Every
    // other one is a paragraph.
    const measures = [];
    let measure = null, amendment = null;
    for (const m of chunk.matchAll(/<div class="(docnum|status)">([\s\S]*?)<\/div>/gi)) {
      const [kind, inner] = [m[1].toLowerCase(), m[2]];
      if (kind === 'status') {
        const text = senateProceedingsText(inner).replace(/^--\s*/, '');
        if (!text) continue;
        // The roll call number is a link, and it is the one thing here worth
        // keeping as a link rather than as words.
        const roll = inner.match(/roll_call_vote_cfm\.cfm\?[^"]*vote=0*(\d+)/i);
        const row = { text, rollCall: roll ? Number(roll[1]) : null };
        if (amendment) amendment.status.push(row);
        else if (measure) measure.status.push(row);
        continue;
      }
      const href = (inner.match(/href="([^"]+)"/i) || [])[1] || '';
      const bolds = [...inner.matchAll(/<b>([\s\S]*?)<\/b>/gi)].map((b) => senateProceedingsText(b[1]));
      const id = bolds[0] || '';
      const sponsor = (bolds[1] || '').replace(/^\(|\)$/g, '');
      // Everything after the last </b> is the description.
      const tail = inner.slice(inner.lastIndexOf('</b>') + 4);
      const title = senateProceedingsText(tail).replace(/^:\s*/, '');
      const row = { id, sponsor, title, url: href || null, status: [] };
      if (/\/amendment\//i.test(href)) {
        amendment = { ...row };
        if (measure) measure.amendments.push(amendment);
      } else {
        amendment = null;
        measure = { ...row, amendments: [] };
        measures.push(measure);
      }
    }

    if (measures.length) {
      sections.push({ heading, measures });
    } else {
      const text = senateProceedingsText(chunk);
      if (text) sections.push({ heading, text });
    }
  }

  // The opening narrative sits between the date heading and the first section
  // heading, with no heading of its own.
  const lead = senateProceedingsText(body.slice(heads[0].index + heads[0][0].length, heads[1] ? heads[1].index : body.length));
  if (lead) sections.unshift({ heading: null, text: lead });

  return { date, sections };
}

async function handleSenateProceedings(env) {
  // Five minutes, not the hour most of this board uses. The page is rewritten
  // as the day goes on, so this is the one Senate source where a short window
  // buys something: it is how the board shows a sitting day moving.
  return kvCache(env, 'senate-proceedings-v5', 300, async () => {
    const r = await fetch('https://www.senate.gov/legislative/LIS/floor_activity/floor_activity.htm',
      { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HouseMonitor/1.0; +https://house-floor.evanhollander.org)' },
        signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`floor activity: HTTP ${r.status}`);
    if (!/html/i.test(r.headers.get('Content-Type') || '')) throw new Error('floor activity: not HTML');
    const text = await r.text();
    const out = parseSenateProceedings(text);
    // The page itself, for the Recent Floor Activity link's popover: its opening, up to the fourth heading, verbatim (the
    // style block aside), and how much of it that leaves out.
    // The page itself, from its date heading (its head and navigation are not data) to the end of the main region.
    const region = senateProceedingsRegion(text).replace(/<style[\s\S]*?<\/style>/gi, '');
    const start = Math.max(0, region.search(/<h2 class="headings"/i));
    // Through the end of the day's content: whatever follows it (the footer, the page's scripts) is not what the panel is made of.
    const after = region.slice(start);
    const stop = after.search(/<div[^>]+id="secondary_col1"|<footer\b|<script\b|<!--\s*END MAIN/i);
    out.source = {
      url: 'https://www.senate.gov/legislative/LIS/floor_activity/floor_activity.htm',
      html: (stop > 0 ? after.slice(0, stop) : after).trim(),
    };
    return new Response(JSON.stringify(out), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
    });
  });
}

async function handleSenateStages(env) {
  // BUMP THIS WHENEVER THE PAYLOAD SHAPE CHANGES. See the floor-schedule
  // handler for what a stale key costs.
  return kvCache(env, `senate-stages-${CURRENT_CONGRESS}-v4`, 1800, async () => {
    const congress = CURRENT_CONGRESS, session = senateSession();
    const xmlKey = `senate-vote-menu-xml-${congress}-${session}-v1`;
    let xml, stale = false;
    try {
      const r = await fetch(`https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_${congress}_${session}.xml`,
        { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HouseMonitor/1.0; +https://house-floor.evanhollander.org)' },
          signal: AbortSignal.timeout(20_000) });
      if (!r.ok) throw new Error(`vote menu: HTTP ${r.status}`);
      // senate.gov answers a path that does not exist with 200 and its own HTML.
      if (!/xml/i.test(r.headers.get('Content-Type') || '')) throw new Error('vote menu: not XML');
      xml = await r.text();
      // kept, only when it changed, so a later refusal from senate.gov (HTTP 403 to every automated client from 23 October 2026) has something to build from
      try { if (env?.HLS_CACHE && (await env.HLS_CACHE.get(xmlKey)) !== xml) await env.HLS_CACHE.put(xmlKey, xml, { expirationTtl: KV_STORAGE_TTL }); } catch { /* not kept */ }
    } catch (e) {
      // the menu as last read; failing that, the vote list the votes route kept, which has every field the chains need except each measure's title
      let kept = null;
      try { kept = env?.HLS_CACHE ? await env.HLS_CACHE.get(xmlKey) : null; } catch { /* none */ }
      if (!kept) {
        try {
          const w = JSON.parse((env?.HLS_CACHE && await env.HLS_CACHE.get(`senate-votes-${congress}-${session}-v1`)) || 'null');
          const votes = JSON.parse((w && w.body) || 'null')?.votes;
          if (Array.isArray(votes) && votes.length) {
            const t = (tag, v) => `<${tag}>${String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</${tag}>`;
            kept = votes.map((v) => `<vote>${t('vote_number', v.number)}${t('vote_date', v.date)}${t('issue', v.issue)}${t('question', v.question)}${t('result', v.result)}${t('yeas', v.yeas)}${t('nays', v.nays)}${t('title', '')}</vote>`).join('');
          }
        } catch { /* none */ }
      }
      if (!kept) throw e;
      console.warn(`[house-floor] senate stages: vote menu unavailable (${e && e.message}); built from the last copy kept`);
      xml = kept; stale = true;
    }
    const built = buildSenateStages(xml, congress, session);
    const counts = {};
    for (const [k, v] of Object.entries(built.stages)) counts[k] = v.length;
    return new Response(JSON.stringify({ congress, session, counts, ...built, ...(stale ? { stale: true, staleAt: new Date().toISOString() } : {}) }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=1800' },
    });
  });
}

// A bill's modal answer is kept UNTIL CONGRESS.GOV SAYS THE BILL CHANGED, not for a set time. Most bills asked for here (a petition's, an appropriations bill,
// last year's) sit for months, so a clock would re-read them for nothing; a bill that moves is found by asking Congress.gov which bills changed since we last
// asked (`/bill/<congress>/<type>?fromDateTime=`, one request per type, a handful of entries), and the kept answers of exactly those are deleted so the next
// opening reads them again. Checked at most every ten minutes per isolate, with the time of the last check in KV (the first looks back a day), only for the types that
// are kept, and what is held in memory goes stale in ten minutes. A bill added to a Congress.gov record without its
// update date moving (a new text version) is caught by the month the answers are kept at most.
let _billSyncAt = 0;
const BILL_SYNC_TYPES = ['hr', 's', 'hres', 'hjres', 'sres', 'sjres', 'hconres', 'sconres'];
let _ctx = null;   // the request's execution context, so the check can finish after the answer is sent
async function syncBillChanges(env) {
  if (!env?.HLS_CACHE || typeof env.HLS_CACHE.list !== 'function' || !_congressApiKey) return;
  if (Date.now() - _billSyncAt < 10 * 60_000) return;
  _billSyncAt = Date.now();
  const checkpointKey = 'bill-changes-checkpoint-v1';
  try {
    const started = Date.now();
    // the kept answers first (one list, not a request each): with none there is nothing to find out, and only the types that are kept need asking about
    const kept = [];
    let cursor;
    do {
      const l = await env.HLS_CACHE.list({ prefix: `senate-bill-${CURRENT_CONGRESS}-`, cursor });
      for (const k of l.keys || []) { const m = k.name.match(/^senate-bill-\d+-([a-z]+)-(\d+)-v\d+$/); if (m) kept.push({ name: k.name, id: `${m[1]}-${m[2]}`, type: m[1] }); }
      cursor = l.list_complete ? undefined : l.cursor;
    } while (cursor);
    let since = null;
    try { since = JSON.parse((await env.HLS_CACHE.get(checkpointKey)) || 'null')?.checked || null; } catch { since = null; }
    since = since || new Date(started - 24 * 3600_000).toISOString().slice(0, 19) + 'Z';
    const changed = new Set();
    for (const type of [...new Set(kept.map((k) => k.type))].filter((t) => BILL_SYNC_TYPES.includes(t))) {
      let next = `https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/${type}?limit=250&sort=updateDate+asc&fromDateTime=${since}`;
      for (let page = 0; next && page < 3; page++) {
        const r = await cgFetch(`${next.replace(/[?&](format|api_key)=[^&]*/g, '')}&format=json&api_key=${_congressApiKey}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(9000) });
        if (!r.ok) throw new Error(`bill changes: ${type} HTTP ${r.status}`);
        const json = await r.json();
        for (const b of json.bills || []) changed.add(`${String(b.type).toLowerCase()}-${b.number}`);
        next = json.pagination?.next || null;
      }
      // more changed than three pages hold (the board was not asked for a long while): every kept answer of the type is treated as changed, not guessed at
      if (next) for (const k of kept) if (k.type === type) changed.add(k.id);
    }
    let deletes = 0;
    for (const k of kept) {
      if (changed.has(k.id) && deletes < 40) {
        await env.HLS_CACHE.delete(k.name); _mem.delete(k.name); deletes++;
        // and the sections kept beside the answer (bill-part-...), so the next opening reads the bill afresh
        try { await env.HLS_CACHE.delete(`bill-parts-${CURRENT_CONGRESS}-${k.id}`); } catch { /* aged out by itself */ }
      }
    }
    // two minutes of overlap, so a change that landed while we were asking is not missed
    await env.HLS_CACHE.put(checkpointKey, JSON.stringify({ checked: new Date(started - 120_000).toISOString().slice(0, 19) + 'Z' }), { expirationTtl: KV_STORAGE_TTL });
    if (deletes) console.log(`[house-floor] bill changes: ${deletes} kept answer(s) dropped (${changed.size} bills changed since ${since})`);
  } catch (e) { _billSyncAt = 0; console.warn(`[house-floor] bill changes: ${e.message}`); }
}

async function handleSenateBill(env, billId, congressParam) {
  // any Congress the API holds (the 93rd on), the current one when none is given; an earlier Congress's bill no longer moves, so it is never treated as live and is kept a day
  const cgNum = /^\d{2,3}$/.test(congressParam || '') && Number(congressParam) >= 93 && Number(congressParam) <= CURRENT_CONGRESS ? Number(congressParam) : CURRENT_CONGRESS;
  const older = cgNum !== CURRENT_CONGRESS;
  const parsed = billIdToCongressType(billId || '');
  if (!parsed) {
    return new Response(JSON.stringify({ error: 'unrecognized measure id' }), {
      status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }
  const { type, number } = parsed;
  // the check for changed bills runs beside the answer, not before it (it can take a few seconds; the answer in hand was right a few minutes ago)
  if (_ctx && typeof _ctx.waitUntil === 'function') _ctx.waitUntil(syncBillChanges(env)); else await syncBillChanges(env);
  // A day, not the House's hour.
  //
  // The House caches one week of floor business, where latestAction moves
  // during a vote and an hour-old record is genuinely wrong. PROCEDURAL STAGES
  // reaches back months, so most of what gets asked for here is a bill whose
  // last action was in July and will never change again. Everything the modal
  // actually draws -- sponsor, the cosponsor party split, committees, the CRS
  // summary -- is fixed at introduction.
  //
  // The one live measure is the pending one, and what it is doing next comes
  // from the caucus schedule on ON THE FLOOR, which refreshes every 30 minutes.
  // This endpoint is not where the board learns that.
  return kvCache(env, `senate-bill-${cgNum}-${type}-${number}-v9`, older ? 24 * 3600 : 600, async () => {
    const t0 = performance.now();
    const base = `https://api.congress.gov/v3/bill/${cgNum}/${type}/${number}`;
    // One retry: Congress.gov is sometimes slow from the edge (a request that timed out at nine seconds took one to two the next time).
    let recordMissing = false;   // Congress.gov says this measure does not exist in this Congress
    const callOnce = async (path, ms) => {
      const r = await cgFetch(`${base}${path}${path.includes('?') ? '&' : '?'}format=json&api_key=${_congressApiKey}`,
        { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
      // 429 and 5xx are transient; throwing keeps kvCache from storing a hole.
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      if (r.status === 404 && path === '') recordMissing = true;
      if (!r.ok) return null;
      return r.json();
    };
    const call = async (path) => { try { return await callOnce(path, 9000); } catch { return await callOnce(path, 14000); } };
    // Everything but the bill's own record is an enrichment: a section that could not be read leaves its section empty and the answer is not kept (so the next
    // opening reads it again), instead of failing the whole modal. Only the record itself is required.
    let degraded = false;
    const soft = (path) => call(path).catch(() => { degraded = true; return null; });

    // limit=250 because the support bar needs every cosponsor's party, not just
    // a count. The House modal splits the bar D/R/I and a count cannot do that.
    // /actions (limit=250, the maximum) for the committee's report: the action that orders a bill
    // reported is among the OLDEST on it, so a short page loses it for any bill that has since had
    // floor days. The White House memo is looked up in the list the House modal already uses; its
    // failure costs the link, not the bill.
    // Any call to Congress.gov can run long (measured 7 Nov 2026: the bill's own record and, for other bills, every one of the calls, at 20 to 40 seconds or never), and the
    // answer waits for the slowest. So every call gets one short try. One that fails carries on in the background and is kept, and the copy kept from an earlier answer stands
    // in; failing that its section is left empty and the answer is marked partial (served, not kept, so the next opening asks again and finds what has arrived by then).
    // All of a bill's sections are kept in ONE entry ({ path: { at, json } }), read once and written once per request that learned something: the free KV plan allows a thousand writes a day.
    const bagKey = `bill-parts-${cgNum}-${type}-${number}`;
    let bag = {};
    try { const raw = env?.HLS_CACHE ? await env.HLS_CACHE.get(bagKey) : null; if (raw) bag = JSON.parse(raw) || {}; } catch { bag = {}; }
    let bagChanged = false;
    const pending = [];   // the slow calls still running in the background
    const flushBag = () => { if (!bagChanged || !env?.HLS_CACHE) return Promise.resolve(); bagChanged = false; return env.HLS_CACHE.put(bagKey, JSON.stringify(bag), { expirationTtl: 14 * 24 * 3600 }).catch(() => {}); };
    // The kept copy first, whatever Congress.gov is doing: a section read before is on screen at once (a copy over six hours old is read again in the background). Only a section never
    // read waits, and only for one short try; if that fails it carries on in the background and is kept for the next opening.
    // A section already being read for this bill (a client asks again every few seconds while one is missing) is NOT asked for again for a while, and does not wait: it answers
    // from what is kept, or marks the answer partial at once. Without that every poll started the same slow Congress.gov calls again and, as each finished, another KV write.
    const part = async (path) => {
      if (bulkOnly) return null;
      const kept = bag[path];
      const tryKey = `${bagKey}|${path}`;
      const retryMs = env && env.PART_RETRY_MS !== undefined ? Number(env.PART_RETRY_MS) : PART_RETRY_MS;   // (a test turns the hold off)
      const background = (ms) => { _partTried.set(tryKey, Date.now()); pending.push(callOnce(path, ms).then((j) => { if (j) { bag[path] = { at: Date.now(), json: j }; bagChanged = true; } }).catch(() => {})); };
      if (kept && kept.json) { if (Date.now() - kept.at > 6 * 3600 * 1000 && !(Date.now() - (_partTried.get(tryKey) || 0) < retryMs)) background(25000); return kept.json; }
      if (Date.now() - (_partTried.get(tryKey) || 0) < retryMs) { degraded = true; return null; }
      try { const j = await callOnce(path, fb ? 2500 : 4500); if (j) { bag[path] = { at: Date.now(), json: j }; bagChanged = true; } return j; } catch { background(25000); degraded = true; return null; }
    };
    // The bulk record of this bill (GovInfo, see readBulkBasics): what the window shows at once if Congress.gov is slow, paused, or has nothing yet. Only a section Congress.gov gives is kept over it.
    const fb = older ? null : await readBulkBasics(billId).catch(() => null);
    // A bill that is not on the floor is served from the bulk record alone: no Congress.gov request. A live one (or one the bulk data does not have yet) gets the bulk record first and Congress.gov after.
    const liveNow = older ? false : await isLiveBill(env, type, number);
    const bulkOnly = !!fb && !liveNow;
    if (!fb && !_congressApiKey) throw new Error('bill detail: no Congress.gov key configured, and the bulk data does not have this bill');
    let [record, summaries, cosponsors, committees, actions, sapRaw, textVersions, titles] = await Promise.all([
      part(''), part('/summaries?limit=5'), part('/cosponsors?limit=250'), part('/committees'),
      part('/actions?limit=250'), fetchSapMap(env).catch(() => '{}'), part('/text?limit=20'), part('/titles?limit=10'),
    ]);
    if (fb) {
      const person = (p) => p && p[0] ? { bioguideId: p[0], firstName: p[1], lastName: p[2], party: p[3], state: p[4], district: p[5] ?? null } : null;
      let filled = false;
      if (!record?.bill) {
        record = { bill: { title: fb.ti || null, introducedDate: fb.in || null, policyArea: fb.pa ? { name: fb.pa } : undefined, latestAction: fb.la && fb.la.x ? { actionDate: fb.la.d, text: fb.la.x } : null, sponsors: fb.sp ? [person(fb.sp)] : [],
          committeeReports: fb.cr ? [{ citation: fb.cr }] : [], cboCostEstimates: (fb.cb || []).map((e) => ({ pubDate: e.d, title: e.t, description: e.x, url: e.u })) } };
        filled = true;
      }
      if (!cosponsors) { cosponsors = { cosponsors: (fb.co || []).map(person).filter(Boolean), pagination: { count: (fb.co || []).length } }; filled = true; }
      if (!committees) { committees = { committees: (fb.cm || []).map((c) => ({ name: c.n, chamber: c.c || null, systemCode: c.s || null })) }; filled = true; }
      if (!summaries && fb.su) { summaries = { summaries: [{ text: fb.su }] }; filled = true; }
      if (!actions) { actions = { actions: (fb.ac || []).map((a) => ({ actionDate: a.d, text: a.x, type: a.ty, actionCode: a.c })) }; filled = true; }
      if (!textVersions) { textVersions = { textVersions: (fb.tv || []).slice().sort((a, b) => String(b.d || '').localeCompare(String(a.d || ''))).map((v) => ({ date: v.d, type: v.t, formats: (v.f || []).map((f) => ({ type: f.t, url: f.u })) })) }; filled = true; }
      // served at once but not kept, and marked partial: the page shows it now and asks again for the Congress.gov answer, which replaces it
      if (filled && !bulkOnly) degraded = true;
      if (bulkOnly) recordMissing = false;
    }
    // keep what was learned: ONE write, once the slow calls have finished (never one now and another after, as the first version did)
    if (_ctx && typeof _ctx.waitUntil === 'function') _ctx.waitUntil((async () => { if (pending.length) await Promise.all(pending); await flushBag(); })());
    else await flushBag();
    // Congress.gov answered 404 for the record itself: the measure does not exist in this Congress (yet). Said plainly, never served as another Congress's bill, and not kept, so it appears once introduced.
    if (recordMissing && !record) {
      return new Response(JSON.stringify({ error: 'not-found', congress: cgNum }), {
        status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', [KV_NO_STORE_HEADER]: '1' },
      });
    }
    // More than 250 cosponsors: the rest, so the support bar counts them all.
    const moreCo = await moreCosponsorPages(base, cosponsors, (path) => part(path));
    const everyCosponsor = [...(cosponsors?.cosponsors || []), ...moreCo.flatMap(p => p.json.cosponsors || [])];
    // Without the record: the title from the titles list, the latest action from the actions list (newest first), and no sponsor.
    const partial = !record?.bill;
    const displayTitle = (titles?.titles || []).find((t) => /display/i.test(t.titleType || ''))?.title || (titles?.titles || [])[0]?.title || null;
    const bill = record?.bill || { title: displayTitle, latestAction: (actions?.actions || [])[0] || null };
    const craRule = await fetchCraRule(bill?.title).catch(() => null);
    // The responses as received, for the source popover; the requests as made, without the key.
    const asked = (path, json) => json ? [{ request: `GET ${base}${path}${path.includes('?') ? '&' : '?'}format=json`, json }] : [];
    if (!partial) await saveBillRaw(env, billId, 'meta', [...asked('', record), ...asked('/cosponsors?limit=250', cosponsors), ...moreCo.map(p => ({ request: p.request + '&format=json', json: p.json })), ...asked('/committees', committees), ...asked('/text?limit=20', textVersions)]);
    await saveBillRaw(env, billId, 'summaries', asked('/summaries?limit=5', summaries));

    // The first summary with real prose. Stubs shorter than a sentence are
    // skipped, same rule the House modal uses.
    // Entities are decoded, not just tags stripped. CRS summaries contain
    // &nbsp; and it rendered literally in the modal as the five characters.
    const decode = (t) => t
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#8217;|&rsquo;/g, "'").replace(/&#8220;|&#8221;|&ldquo;|&rdquo;/g, '"')
      .replace(/&mdash;/g, ' - ').replace(/&ndash;/g, '-').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
      .replace(/\s+/g, ' ').trim();
    let summary = null;
    for (const s2 of (summaries?.summaries || [])) {
      const t = decode(s2.text || '')
        .replace(/^(?:H\.R\.|S\.|H\.Res\.|S\.Res\.|H\.Con\.Res\.|S\.Con\.Res\.|H\.J\.Res\.|S\.J\.Res\.)\s*\d+[^a-zA-Z]{0,12}/i, '');
      if (t.length > 20) { summary = t; break; }
    }

    const sp = (bill.sponsors || [])[0] || null;
    const webType = type === 'hr' ? 'house-bill' : type === 's' ? 'senate-bill'
      : type === 'sres' ? 'senate-resolution' : type === 'hres' ? 'house-resolution'
      : type === 'sjres' ? 'senate-joint-resolution' : type === 'hjres' ? 'house-joint-resolution'
      : type === 'sconres' ? 'senate-concurrent-resolution' : type === 'hconres' ? 'house-concurrent-resolution' : type;
    const congressUrl = `https://www.congress.gov/bill/${globalThis.CongressClock.ordinal(cgNum)}-congress/${webType}/${number}`;
    const report = pickCommitteeReport(actions?.actions);
    const reportLink = committeeReportLink((bill.committeeReports || [])[0]?.citation);
    const sapMap = (() => { try { return JSON.parse(sapRaw); } catch { return {}; } })();
    // The memo list keys bills as "H.R. 7008"; the id asked for may be spaced any way ("H.R.7008", "S. 4668").
    const squash = (x) => String(x).replace(/\s+/g, '').toUpperCase();
    const sapKey = Object.keys(sapMap).find((k) => squash(k) === squash(billId));
    const sapUrl = sapKey && !older ? sapMap[sapKey] : null;   // the White House listing carries no Congress: its "H.R. 1" is this Congress's, never an earlier one's

    timeNote(`bill window: ${bulkOnly ? 'bulk' : fb ? 'bulk+congress.gov' : 'congress.gov'} (${liveNow ? 'live' : 'not live'})`, performance.now() - t0);
    return new Response(JSON.stringify({
      // where this answer came from, for the admin page and for anyone asking why a window is slow: bulk (no Congress.gov request), bulk then Congress.gov, or Congress.gov alone
      source: bulkOnly ? 'bulk' : fb ? 'bulk+congress.gov' : 'congress.gov',
      live: liveNow,
      bulkHad: !!fb,
      builtAt: Date.now(),
      id: billId,
      congress: cgNum,
      govinfoStatus: `https://www.govinfo.gov/bulkdata/BILLSTATUS/${cgNum}/${type}/BILLSTATUS-${cgNum}${type}${number}.xml`,
      // something was slow and is missing (the sponsor, a section): the page asks again in a few seconds
      partial: partial || degraded,
      title: bill.title || null,
      introduced: bill.introducedDate || null,
      policyArea: bill.policyArea?.name || null,
      // firstName/lastName, not fullName: Congress.gov's fullName is already
      // "Sen. Cruz, Ted [R-TX]", and the card puts the party tag and state
      // beside the name itself, so fullName printed both twice.
      sponsor: sp ? {
        name: [sp.firstName, sp.lastName].filter(Boolean).join(' ') || sp.fullName,
        party: sp.party, state: sp.state, bioguide: sp.bioguideId,
        // A House sponsor of a bill the Senate is taking up has a district; a senator does not.
        district: sp.district ?? null,
      } : null,
      cosponsorCount: cosponsors?.pagination?.count ?? null,
      // Party split for the support bar, sponsor included the way the House
      // modal counts it.
      support: (() => {
        const all = [...(sp ? [{ party: sp.party }] : []), ...everyCosponsor];
        if (!all.length) return null;
        const n = (p) => all.filter((m) => m.party === p).length;
        return { D: n('D'), R: n('R'), I: all.length - n('D') - n('R'), total: all.length };
      })(),
      // Objects, as the House modal's chips take them: the chamber decides whether a committee gets
      // its House seal (both chambers have a Judiciary), and a plain name cannot say which.
      committees: (committees?.committees || []).filter((c) => c.name)
        .map((c) => ({ name: c.name, chamber: c.chamber || null, systemCode: c.systemCode || null })).slice(0, 3),
      // The reporting committee, in the House bill's own field names so one renderer draws both. The
      // Senate mostly records no vote count, so committeeReport reads "Reported by Committee" and
      // not a tally (see lib/congress-bills.js).
      committeeReport: report ? report.text : null,
      committeeReportDate: report ? report.date : null,
      committeeReportUrl: reportLink.url,
      committeeReportCitation: reportLink.citation,
      ruleUrl: craRule ? craRule.url : null,
      ruleTitle: craRule ? `${craRule.agency ? craRule.agency + ', ' : ''}${craRule.date}: ${craRule.title}` : null,
      textVersionUrl: latestTextVersion(textVersions).url,
      textVersionType: latestTextVersion(textVersions).type,
      textVersionDate: latestTextVersion(textVersions).date,
      cboCostEstimateUrl: latestCboEstimate(bill).url,
      cboCostEstimateTitle: latestCboEstimate(bill).title,
      sapUrl,
      summary,
      latestAction: bill.latestAction?.text || null,
      latestActionDate: bill.latestAction?.actionDate || null,
      // Congress.gov, which dates an action but gives no time of day. The House replaces this with
      // its Clerk and Bluesky feeds for the live week; the Senate has no equivalent.
      actionSource: 'congress',
      congressUrl,
      textUrl: `${congressUrl}/text`,
      govinfoPdf: `https://www.govinfo.gov/link/bills/${cgNum}/${type}/${number}?link-type=pdf`,
    }), {
      // a section that could not be read: served, but not kept (KV or the browser), so the next opening reads it again
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': degraded ? 'no-store' : bulkOnly ? 'public, max-age=600' : 'public, max-age=3600', ...((degraded || bulkOnly) ? { [KV_NO_STORE_HEADER]: '1' } : {}) },   // a bulk-only answer is cheap to make again: it is not written to KV (a thousand writes a day)
    });
  }, KV_STORAGE_TTL, { browserSeconds: 3600 });
}

async function handleSenateFloorSchedule(env) {
  // BUMP THIS WHENEVER THE PAYLOAD SHAPE CHANGES.
  //
  // v2 shipped without bodies or voteTime and then the handler gained both,
  // with the key left alone: KV happily served the old shape for its whole TTL,
  // so the notices stayed truncated and the card kept showing no vote time long
  // after the fix was deployed. A stale key looks exactly like a broken fix.
  return kvCache(env, 'senate-caucus-notices-v15', 1800, async () => {
    const UA = BOT_HEADERS;
    const get = (url, label) => fetchSource(url, label);
    // Decode once, and keep only REAL paragraph breaks.
    //
    // The source wraps its HTML at column width, so the raw text is full of
    // newlines mid-sentence ("Roll Call\nVotes"). Block ends become a sentinel
    // first, then every remaining run of whitespace collapses to a single space,
    // then the sentinels come back as blank lines.
    const SPLIT = '\u0000';   // block boundary
    const LI = '\u0001';      // block was an unordered list item
    const OLI = '\u0002';     // block was an ORDERED list item

    // Decode once, keeping real block breaks and list membership.
    //
    // The source wraps its HTML at column width, so raw text has newlines inside
    // sentences ("Roll Call\nVotes"). Block ends become a sentinel first, then
    // every remaining run of whitespace collapses, then the sentinels come back
    // as blank lines. Collapsing after the split is what stops paragraphs
    // arriving pre-broken.
    //
    // <li> is marked rather than flattened: these posts list the roll call votes
    // and the bills passed as ordered lists, and run together as prose they are
    // unreadable.
    const strip = (html) => html
      .replace(/<(script|style|nav|header|footer)[^>]*>[\s\S]*?<\/\1>/gi, '')
      // <ol> items are marked apart from <ul> items: the caucus numbers its vote
      // lists ("1. Motion to proceed to...") and rendering those as bullets
      // loses the ordering the post is actually asserting.
      .replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (_, inner) => inner.replace(/<li[^>]*>/gi, SPLIT + OLI))
      .replace(/<li[^>]*>/gi, SPLIT + LI)
      .replace(/<\/(p|li|h[1-6]|tr|div|ol|ul)>/gi, SPLIT)
      .replace(/<br\s*\/?>/gi, SPLIT)
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
      .replace(/&#8217;|&rsquo;/g, "'").replace(/&quot;|&#8220;|&#8221;/g, '"')
      .replace(/&mdash;/g, ' - ').replace(/&ndash;/g, '-').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
      .split(SPLIT)
      .map((part) => {
        const mark = (part.startsWith(OLI) || part.startsWith(LI)) ? part[0] : '';
        const t = part.slice(mark ? 1 : 0).replace(/\s+/g, ' ').trim();
        return t ? mark + t : '';
      })
      .filter(Boolean)
      .join('\n\n')
      .trim();

    // The post body is one container, and it ends where the share buttons begin.
    //
    // Anchoring on a phrase instead put the site nav ("Skip to content",
    // "Website Search Open", "Published:") at the top of every wrap-up, and
    // running to the end of the document left "Print Email Share Tweet
    // Previous" at the bottom of every one.
    const bodyOf = (html) => {
      const m = html.match(/<div class="js-press-release[^"]*">([\s\S]*?)(?:<div class="ShareButtons|<!--stopindex-->)/);
      return m ? strip(m[1]) : '';
    };

    // Two feeds. /floor is just these two interleaved, so it adds nothing.
    const FEEDS = [
      { type: 'schedule', label: 'SCHEDULE', url: 'https://www.democrats.senate.gov/floor/senate-schedule' },
      { type: 'wrap-up',  label: 'WRAP UP',  url: 'https://www.democrats.senate.gov/floor/wrap-up' },
    ];
    const ROW = /<p class="Heading Heading--time[^"]*">([^<]+)<\/p>[\s\S]{0,400}?<a class="ArticleTitle"[^>]+href="([^"]+)"[\s\S]{0,200}?<h2>([^<]+)<\/h2>[\s\S]{0,400}?<div class="ArticleBlock__excerpt">([\s\S]*?)<\/div>/g;

    const notices = [];
    for (const feed of FEEDS) {
      let html;
      try { html = await get(feed.url, feed.type); }
      catch (e) { console.warn(`[house-floor] caucus feed ${feed.type}: ${e.message}`); continue; }
      for (const m of html.matchAll(ROW)) {
        notices.push({
          type: feed.type, typeLabel: feed.label,
          // "09.24.2026" as published; the board reformats it.
          published: m[1].trim(),
          url: m[2].trim(),
          title: m[3].trim(),
          excerpt: strip(m[4]),
        });
      }
    }
    if (!notices.length) throw new Error('caucus notices: nothing parsed from either feed');

    // Newest first across both feeds. The printed date is MM.DD.YYYY.
    const key = (n) => {
      const d = n.published.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
      return d ? `${d[3]}${d[1]}${d[2]}` : '0';
    };
    notices.sort((a, b) => (key(b).localeCompare(key(a))) || a.type.localeCompare(b.type));

    // The listing prints a truncated excerpt ending in "...", which cuts off
    // mid-sentence and is worse than showing nothing. Fetch the real body for
    // the ones the board displays.
    //
    // AFTER the sort, not before. Before it, `notices` is still in feed order --
    // all 15 schedules, then all 15 wrap-ups -- so slice(0, 12) took twelve
    // schedules and no wrap-ups at all. The sort then interleaved them and every
    // wrap-up on screen showed the truncated excerpt.
    const head = notices.slice(0, 12);
    for (let i = 0; i < head.length; i += 4) {
      await Promise.all(head.slice(i, i + 4).map(async (n) => {
        try { n.body = bodyOf(await get(n.url, n.type)); }
        catch (_) { n.body = null; }
      }));
    }


    // The newest schedule post is also the floor agenda, so it is parsed out
    // here rather than making the page do it twice.
    const latest = notices.find((n) => n.type === 'schedule') || null;
    let agenda = null;
    if (latest) {
      let text = '';
      try {
        text = latest.body || bodyOf(await get(latest.url, 'schedule post'));
      } catch (e) {
        console.warn(`[house-floor] caucus schedule post: ${e.message}`);
      }
      if (text) {
        // Parsed in lib/senate-agenda.js, which knows the shapes the posts take and has a test on
        // verbatim ones. What needs the network is added here.
        const parsed = globalThis.SenateAgenda.parse(text);
        agenda = {
          heading: latest.title, url: latest.url, text, execCals: parsed.execCals,
          conveneTime: parsed.conveneTime,
          conveneDate: parsed.conveneDate,
          voteTime: parsed.voteTime,
          postCloture: parsed.postCloture,
          measures: await enrichSenateOrders(
            parsed.measures.map((m) => ({ ...m, order: m.calendarNo })), 8),
          votes: parsed.votes,
        };
        holdOpen(noteLiveBills(env, 'senate', (agenda.measures || []).map((m) => m.measure)));   // not waited for
      }
    }

    // A wrap-up is not prose. It is headed blocks -- Roll Call Votes,
    // Legislative Business, Executive Business -- and the vote lines carry the
    // tally. Parsed here so the page can show a result rather than a sentence.
    const HEADING = /^(Roll Call Votes?|Legislative Business|Executive Business|No Executive Business|Morning Business)\b/i;
    const TALLY = /;\s*([a-z ]+?):\s*(\d+)\s*-\s*(\d+)\s*\.?$/i;
    for (const n of notices) {
      if (n.type !== 'wrap-up' || !n.body) continue;
      const sections = [];
      let cur = null;
      for (const raw of n.body.split(/\n{2,}/)) {
        const isItem = raw.startsWith('\u0001') || raw.startsWith('\u0002');
        const text = isItem ? raw.slice(1) : raw;
        if (!isItem && HEADING.test(text)) {
          cur = { heading: text.replace(/:$/, ''), items: [] };
          sections.push(cur);
          continue;
        }
        if (!cur) { cur = { heading: null, items: [] }; sections.push(cur); }
        const t = text.match(TALLY);
        cur.items.push(t
          ? { text: text.slice(0, t.index).replace(/[;,]\s*$/, '').trim(),
              result: t[1].trim(), yeas: Number(t[2]), nays: Number(t[3]), list: isItem }
          : { text, list: isItem });
      }
      n.sections = sections;
    }

    // Cloture, from the roll call record first.
    //
    // Scraping it out of the caucus prose found 3; the Senate's own roll call
    // menu carries 77 of this session's 244 votes as cloture, with the measure,
    // the result and the tally already structured. The notices are only worth
    // reading for a motion that has been FILED and not yet voted, which is the
    // one thing the roll call record cannot know about.
    const cloture = [];
    try {
      const congress = CURRENT_CONGRESS, session = senateSession();
      const r = await fetch(`https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_${congress}_${session}.xml`,
        { headers: UA, signal: AbortSignal.timeout(20_000) });
      if (r.ok && /xml/i.test(r.headers.get('Content-Type') || '')) {
        const xml = await r.text();
        const g = xmlPlain;
        for (const m of xml.matchAll(/<vote>([\s\S]*?)<\/vote>/g)) {
          const b = m[1];
          const question = g(b, 'question');
          if (!/cloture/i.test(question)) continue;
          const result = g(b, 'result');
          const num = Number(g(b, 'vote_number'));
          cloture.push({
            rollCall: num,
            date: g(b, 'vote_date'),
            // The menu carries no link, but the detail page is derivable and
            // the pattern discriminates: a real vote answers 200 with the roll
            // call page and a number that does not exist 301s away. Built here
            // rather than on the board so the congress and session come from
            // the same place the menu itself was fetched with.
            url: `https://www.senate.gov/legislative/LIS/roll_call_votes/vote${congress}${session}/vote_${congress}_${session}_${String(num).padStart(5, '0')}.htm`,
            measure: g(b, 'issue') || null,
            question,
            // The menu's title carries the subject as well as the motion:
            // "Motion to Invoke Cloture: S. 4668, as Amended; A bill to protect
            // the name..." for a bill, and the nominee and post for a PN. That
            // is the only place the name of the thing appears.
            title: g(b, 'title') || null,
            result,
            invoked: /agreed to/i.test(result),
            yeas: Number(g(b, 'yeas')), nays: Number(g(b, 'nays')),
            source: 'roll-call',
          });
          if (cloture.length >= 40) break;   // newest-first already
        }
      }
    } catch (e) {
      console.warn(`[house-floor] cloture from roll calls: ${e.message}`);
    }

    // Motions filed but not yet voted only exist in the caucus prose.
    const voted = new Set(cloture.map((c) => (c.measure || '').replace(/\s+/g, '').toUpperCase()));
    const MEAS = String.raw`[SH]\.\s?(?:J\.\s?Res\.|Con\.\s?Res\.|Res\.|R\.)?\s?\d+`;
    for (const n of notices) {
      if (n.type !== 'schedule' || !n.body) continue;
      for (const sent of n.body.split(/(?<=\.)\s+|\n+/)) {
        if (!/motion to invoke cloture|cloture motion/i.test(sent)) continue;
        const meas = (sent.match(new RegExp(MEAS)) || [])[0];
        const exec = (sent.match(/Executive Calendar #\s*(\d+)/i) || [])[1];
        const key = (meas || (exec && `PN-EC${exec}`) || '').replace(/\s+/g, '').toUpperCase();
        if (!key || voted.has(key)) continue;
        voted.add(key);
        cloture.unshift({
          rollCall: null, date: n.published, measure: meas || `Exec. Cal. ${exec}`,
          question: 'Cloture motion filed', result: 'Pending', invoked: null,
          yeas: null, nays: null, source: 'notice',
          text: sent.replace(/\s+/g, ' ').trim().slice(0, 200),
        });
      }
    }

    return new Response(JSON.stringify({
      source: 'Senate Democratic Caucus',
      notices: notices.slice(0, 30),
      cloture: [...cloture.values()],
      agenda,
    }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=1800' },
    });
  });
}

async function enrichSenateOrders(orders, limit = 24, bulkFirst = false) {
  const head = orders.slice(0, limit);

  const one = async (o) => {
    const parsed = billIdToCongressType(o.measure);
    if (!parsed) return o;
    // The calendar's bills are not on the floor: their record comes from the GovInfo bulk data, and Congress.gov is asked only for one the bulk data does not have yet
    if (bulkFirst) {
      const fb = await readBulkBasics(o.measure).catch(() => null);
      if (fb) {
        const sp = fb.sp;
        return {
          ...o,
          title: fb.ti || o.title,
          postTitle: o.title || null,
          author: sp ? `${/^h/.test(parsed.type) ? 'Rep.' : 'Sen.'} ${sp[2]}, ${sp[1]} [${sp[3]}-${sp[4]}]` : o.author,
          latestAction: fb.la && fb.la.x ? fb.la.x : null,
          latestActionDate: fb.la && fb.la.d ? fb.la.d : null,
          congressUrl: `https://www.congress.gov/bill/${globalThis.CongressClock.ordinal(CURRENT_CONGRESS)}-congress/${parsed.type === 'hr' ? 'house-bill' : parsed.type === 's' ? 'senate-bill' : parsed.type}/${parsed.number}`,
        };
      }
    }
    if (!_congressApiKey) return o;
    try {
      const url = `https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/${parsed.type}/${parsed.number}?format=json&api_key=${_congressApiKey}`;
      const r = await cgFetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) return o;
      const bill = (await r.json())?.bill;
      if (!bill) return o;
      const sp = (bill.sponsors || [])[0];
      return {
        ...o,
        title: bill.title || o.title,
        postTitle: o.title || null,   // the name the caucus schedule gave it: for a House shell bill used as a vehicle that is the bill really being passed, and Congress.gov's title is the placeholder
        // "Sen. Tuberville, Tommy [R-AL]" reads better than a truncation, and
        // it is the same shape the House board's sponsor line uses.
        author: sp?.fullName || o.author,
        latestAction: bill.latestAction?.text || null,
        latestActionDate: bill.latestAction?.actionDate || null,
        congressUrl: `https://www.congress.gov/bill/${CURRENT_CONGRESS}th-congress/${parsed.type === 'hr' ? 'house-bill' : parsed.type === 's' ? 'senate-bill' : parsed.type}/${parsed.number}`,
      };
    } catch (_) {
      return o;   // transient: keep the calendar's own row
    }
  };

  // Small batches. The point is not to go faster than the API is happy with.
  const out = [];
  for (let i = 0; i < head.length; i += 6) {
    out.push(...await Promise.all(head.slice(i, i + 6).map(one)));
  }
  return [...out, ...orders.slice(limit)];
}

async function handleSenateCalendar(env) {
  const congress = CURRENT_CONGRESS;
  return kvCache(env, `senate-gen-orders-${congress}-v1`, 6 * 3600, async () => {
    const UA = BOT_HEADERS;

    // The calendar is issued for a sitting day, so the date to ask for is the
    // next one. Reading it from the schedule beats guessing at dates.
    let dates = [];
    try {
      const sched = await fetch('https://www.senate.gov/legislative/schedule/floor_schedule.xml',
        { headers: UA, signal: AbortSignal.timeout(20_000) });
      if (sched.ok && /xml/i.test(sched.headers.get('Content-Type') || '')) {
        const xml = await sched.text();
        const all = [...xml.matchAll(/<NextConveneDate>([^<]+)<\/NextConveneDate>/g)].map((m) => m[1].slice(0, 10));
        const conv = [...xml.matchAll(/<ConveneDate>([^<]+)<\/ConveneDate>/g)].map((m) => m[1].slice(0, 10));
        dates = [...new Set([all[all.length - 1], ...conv.slice(-6).reverse()])].filter(Boolean);
      }
    } catch (e) {
      console.warn(`[house-floor] senate calendar: schedule lookup failed: ${e.message}`);
    }
    if (!dates.length) {
      const d = new Date();
      for (let i = -3; i <= 7; i++) {
        const t = new Date(d.getTime() + i * 86400000);
        dates.push(t.toISOString().slice(0, 10));
      }
    }

    let orders = null, issued = null;
    for (const date of dates.slice(0, 8)) {
      const url = `https://www.govinfo.gov/content/pkg/CCAL-${congress}scal-${date}/html/CCAL-${congress}scal-${date}-pt6.htm`;
      try {
        const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(25_000) });
        if (!r.ok) continue;
        const html = await r.text();
        const parsed = parseGeneralOrders(html);
        if (parsed.length) { orders = parsed; issued = date; break; }
      } catch (_) { /* try the next date */ }
    }
    if (!orders) throw new Error('senate calendar: no General Orders found for any candidate date');

    // Newest first: the calendar is ordered oldest-first and the tail is what
    // has just been placed.
    orders.sort((a, b) => b.order - a.order);
    const enriched = await enrichSenateOrders(orders, 24, true);
    return new Response(JSON.stringify({
      congress, issued, total: orders.length, orders: enriched.slice(0, 24),
    }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=21600' },
    });
  });
}

async function handleSenateAbsences(env) {
  const congress = CURRENT_CONGRESS;
  const session = senateSession();
  return kvCache(env, `senate-absences-${congress}-${session}-v4`, 600, async () => {
    const UA = BOT_HEADERS;
    const get = (url, label) => fetchSource(url, label, { xml: true });
    const pick = xmlPlain;

    // The menu is newest-first, so the head of it is the latest roll call.
    const menu = await get(`https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_${congress}_${session}.xml`, 'vote menu');
    const first = menu.match(/<vote>([\s\S]*?)<\/vote>/);
    if (!first) throw new Error('vote menu: no votes yet this session');
    const number = pick(first[1], 'vote_number');
    const padded = String(number).padStart(5, '0');

    const detail = await get(
      `https://www.senate.gov/legislative/LIS/roll_call_votes/vote${congress}${session}/vote_${congress}_${session}_${padded}.xml`,
      `vote ${padded}`);

    const members = [];
    for (const m of detail.matchAll(/<member>([\s\S]*?)<\/member>/g)) {
      const b = m[1];
      members.push({
        last: pick(b, 'last_name'), first: pick(b, 'first_name'),
        party: pick(b, 'party'), state: pick(b, 'state'),
        cast: pick(b, 'vote_cast'),
      });
    }
    if (!members.length) throw new Error(`vote ${padded}: parsed zero members`);

    // The two files disagree on diacritics: the vote file writes Lujan and the
    // roster writes Luján, which is one senator lost from a plain string match.
    // Strip the marks on both sides rather than special-case the name.
    const key = (last, state) =>
      `${last.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()}|${state}`;

    // Photos come from the roster's bioguide. A roster that will not load costs
    // the pictures, not the panel.
    const byName = new Map();
    try {
      const roster = await get('https://www.senate.gov/general/contact_information/senators_cfm.xml', 'roster');
      for (const m of roster.matchAll(/<member>([\s\S]*?)<\/member>/g)) {
        const b = m[1];
        byName.set(key(pick(b, 'last_name'), pick(b, 'state')), pick(b, 'bioguide_id'));
      }
    } catch (e) {
      console.warn(`[house-floor] senate roster unavailable for absence photos: ${e.message}`);
    }

    const absent = members
      .filter((m) => /not voting/i.test(m.cast))
      .map((m) => ({ ...m, bioguide: byName.get(key(m.last, m.state)) || null }));

    const tally = { yea: 0, nay: 0, notVoting: 0 };
    for (const m of members) {
      if (/^yea$/i.test(m.cast)) tally.yea++;
      else if (/^nay$/i.test(m.cast)) tally.nay++;
      else tally.notVoting++;
    }

    return new Response(JSON.stringify({
      congress, session, rollCall: Number(number),
      question: pick(first[1], 'question'), issue: pick(first[1], 'issue'),
      // The menu carries a day and no time ("24-Sep"); the vote's own file
      // carries both ("September 24, 2026,  01:45 PM"), which is what the roll
      // line wants.
      date: pick(first[1], 'vote_date'), voteDate: pick(detail, 'vote_date'),
      result: pick(first[1], 'result'),
      tally, absent,
      // The vote file itself, for the Missing Senators link's popover: its url, everything in it except the member list,
      // and the <member> entries marked Not Voting, verbatim.
      source: {
        url: `https://www.senate.gov/legislative/LIS/roll_call_votes/vote${congress}${session}/vote_${congress}_${session}_${padded}.xml`,
        head: detail.replace(/<members>[\s\S]*<\/members>/, '<members/>'),
        entries: members.length,
        notVoting: [...detail.matchAll(/<member>[\s\S]*?<\/member>/g)].map((m) => m[0]).filter((raw) => /<vote_cast>\s*Not Voting\s*<\/vote_cast>/i.test(raw)),
      },
    }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' },
    });
  });
}

async function handleSenateSchedule(env) {
  return kvCache(env, 'senate-schedule-v1', 900, async () => {
    const UA = BOT_HEADERS;
    const year = Number(getTodayDateET().slice(0, 4));   // the year in New York: UTC turns over at 7 PM EST on 31 December
    const get = (url, label) => fetchSource(url, label, { xml: true });

    const sched = await get('https://www.senate.gov/legislative/schedule/floor_schedule.xml', 'floor schedule');
    const pick = xmlRaw;
    const days = [];
    for (const m of sched.matchAll(/<SessionDay>([\s\S]*?)<\/SessionDay>/g)) {
      const b = m[1];
      const convene = pick(b, 'ConveneDate') || null;
      const adjourn = pick(b, 'AdjournDate') || null;
      // A pro forma is gavel in, gavel out. The record does not flag the day
      // itself -- IsNextConveneProforma only describes the NEXT sitting -- but
      // the duration separates them cleanly: this year 32 sittings ran 0.3 to
      // 0.5 minutes, then nothing at all until 2.0, then 100 ran over an hour.
      // Two minutes sits in that gap.
      const mins = (convene && adjourn)
        ? (new Date(adjourn) - new Date(convene)) / 60000 : null;
      days.push({
        convene,
        adjourn,
        proForma: mins != null && mins < 2,
        minutes: mins != null ? Math.round(mins) : null,
        adjournType: pick(b, 'AdjournType') || null,
        nextConvene: pick(b, 'NextConveneDate') || null,
        nextIsProForma: pick(b, 'IsNextConveneProforma') === 'Y',
        legislativeDay: pick(b, 'LegislativeDay') || null,
        updated: pick(b, 'LastUpdateDate') || null,
      });
    }
    if (!days.length) throw new Error('floor schedule: parsed zero session days');
    days.sort((a, b) => String(a.convene).localeCompare(String(b.convene)));
    const latest = days[days.length - 1];

    // Recesses are best-effort: the annual file is tentative and may not exist
    // for a given year yet, and its absence should not take the panel down.
    let recesses = [];
    try {
      const annual = await get(`https://www.senate.gov/legislative/${year}_schedule.xml`, 'annual schedule');
      for (const m of annual.matchAll(/<date>([\s\S]*?)<\/date>/g)) {
        const b = m[1];
        recesses.push({
          begin: pick(b, 'beginDate') || null,
          end: pick(b, 'endDate') || null,
          note: (pick(b, 'note') || pick(b, 'action') || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() || null,
        });
      }
    } catch (e) {
      console.warn(`[house-floor] senate annual schedule unavailable: ${e.message}`);
    }

    return new Response(JSON.stringify({
      year, sessionDays: days.length, latest, recesses,
      // The whole year, not a tail. A 30-day slice left every earlier month with
      // no sitting days to outrank the tentative recesses drawn over them, so
      // spring and early summer rendered as though the Senate never met. 138
      // rows is a few KB.
      days,
    }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=900' },
    });
  });
}

// ── Source popovers: what the Senate panels were drawn from ──────────────────
//
// Each of these hands the browser the Senate's own XML for one panel's source popover (lib/source-pop.js), cut to what the
// panel shows and not rewritten: the elements are the Senate's own, as raw text. They are fetched when the popover opens and
// cached, never on page load.

function senateSourceFail(status, error) {
  return new Response(JSON.stringify({ error }), {
    status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
function senateSourceOk(body, maxAge) {
  // `at`: when this was fetched from the Senate (the body is what kvCache keeps, so a cached answer keeps its own time)
  return new Response(JSON.stringify({ at: Date.now(), ...body }), {
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${maxAge}` },
  });
}

// PROCEDURAL STAGES: the roll call menu's own <vote> entries behind the cards on show, which is every vote on each measure
// shown (the card's latest vote and the chain under it), picked by running the panel's own grouping over the same file.
async function handleSenateStagesSource(env) {
  return kvCache(env, `senate-stages-source-${CURRENT_CONGRESS}-v1`, 1800, async () => {
    const congress = CURRENT_CONGRESS, session = senateSession();
    const url = `https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_${congress}_${session}.xml`;
    try {
      const xml = await fetchSource(url, 'vote menu', { xml: true });
      const built = buildSenateStages(xml, congress, session);
      const rolls = new Set();
      for (const list of Object.values(built.stages)) {
        for (const m of list) { rolls.add(m.latest.rollCall); for (const v of m.chain) rolls.add(v.rollCall); }
      }
      const all = xml.match(/<vote>[\s\S]*?<\/vote>/g) || [];
      const votes = all.filter((v) => rolls.has(Number((v.match(/<vote_number>\s*(\d+)/) || [])[1])));
      const tag = (t) => (xml.match(new RegExp(`<${t}>([^<]*)</${t}>`)) || [])[1] || '';
      return senateSourceOk({ url, congress: tag('congress'), session: tag('session'), year: tag('congress_year'), total: all.length, votes }, 1800);
    } catch (e) {
      return senateSourceFail(502, e.message);
    }
  });
}

// NOMINATIONS, one stage at a time: the <Nomination> entries of that stage's file or files, in the order the panel lists them.
// The finished stages show only the newest SENATE_NOM_SHOWN, as senate.js does (keep the two the same); the pending ones all.
const SENATE_NOM_SHOWN = 40;
async function handleSenateNominationsSource(env, stage) {
  const feeds = NOMINATION_FEEDS.filter((f) => f.stage === stage);
  if (!feeds.length) return senateSourceFail(400, 'unknown stage');
  return kvCache(env, `senate-noms-source-${CURRENT_CONGRESS}-${stage}-v1`, 3600, async () => {
    try {
      const rows = [];
      const files = [];   // one per file read: { url, congress, session, total }, in the order of NOMINATION_FEEDS
      for (const feed of feeds) {
        const url = `${NOM_BASE}/${feed.file}.xml`;
        // One file down is not the stage down: as handleSenateNominations, the other still shows.
        let xml;
        try { xml = await fetchSource(url, `nominations ${feed.file}`, { xml: true }); }
        catch (e) { console.warn(`[house-floor] nominations source ${feed.file}: ${e.message}`); continue; }
        const file = {
          url,
          congress: (xml.match(/<Congress>([^<]*)<\/Congress>/) || [])[1] || '',
          session: (xml.match(/<SessionNumber>([^<]*)<\/SessionNumber>/) || [])[1] || '',
          total: 0,
          entries: [],
        };
        files.push(file);
        for (const m of xml.matchAll(/<Nomination [^>]*>([\s\S]*?)<\/Nomination>/g)) {
          const cal = xmlNomination(m[1], 'ExecutiveCalendarNumber');
          if (feed.stage === 'calendar' && !/^\d+$/.test(cal)) continue;   // as handleSenateNominations
          file.total++;
          rows.push({ file, raw: m[0], calendarNo: /^\d+$/.test(cal) ? Number(cal) : null, reported: xmlNomination(m[1], 'ReportingStageDate') || null });
        }
      }
      if (!files.length) throw new Error(`nominations ${stage}: no file could be read`);
      // handleSenateNominations' order, over both files together: which entries the list shows. Each file then keeps its own,
      // in that order, and they are not merged in the popover.
      rows.sort((a, b) => (b.calendarNo ?? -1) - (a.calendarNo ?? -1) || String(b.reported).localeCompare(String(a.reported)));
      const finished = stage === 'confirmed' || stage === 'withdrawn' || stage === 'failed';
      for (const r of finished ? rows.slice(0, SENATE_NOM_SHOWN) : rows) r.file.entries.push(r.raw);
      return senateSourceOk({ stage, files }, 3600);
    } catch (e) {
      return senateSourceFail(502, e.message);
    }
  });
}

// SENATE CALENDAR: the days the grid is drawing. floor_schedule.xml's <LegislativeDay> entries for the range, and the annual
// schedule's non-legislative periods that touch it (the plan the grid draws its PLANNED days from).
async function handleSenateSessionDaysSource(request, env) {
  const q = new URL(request.url).searchParams;
  const from = q.get('from') || '', to = q.get('to') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return senateSourceFail(400, 'from and to must be YYYY-MM-DD');
  const spanDays = (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000;
  if (!boardYearOk(from.slice(0, 4)) || !boardYearOk(to.slice(0, 4)) || !(spanDays >= 0 && spanDays <= 400)) return senateSourceFail(400, 'from and to must be within 2019 and next year, at most 400 days apart');
  return kvCache(edgeEnv(env), `senate-days-source-v1-${from}-${to}`, 600, async () => {
    try {
      const floorUrl = 'https://www.senate.gov/legislative/schedule/floor_schedule.xml';
      const floor = await fetchSource(floorUrl, 'floor schedule', { xml: true });
      const days = floor.match(/<LegislativeDay [\s\S]*?<\/LegislativeDay>/g) || [];
      const dayOf = (d) => ((d.match(/LegislativeDayDate="(\d{4}-\d{2}-\d{2})/) || [])[1]) || '';
      const inRange = days.filter((d) => { const x = dayOf(d); return x && x >= from && x <= to; });
      const root = (floor.match(/<CongressSessionDayConvenings[^>]*>/) || [''])[0];

      // Best-effort, as handleSenateSchedule: the annual file is tentative and may not exist yet.
      let annual = null;
      const year = Number(getTodayDateET().slice(0, 4));
      const annualUrl = `https://www.senate.gov/legislative/${year}_schedule.xml`;
      try {
        const a = await fetchSource(annualUrl, 'annual schedule', { xml: true });
        const dates = a.match(/<date>[\s\S]*?<\/date>/g) || [];
        const touching = dates.filter((d) => {
          const b = (d.match(/<beginDate>([^<]*)</) || [])[1] || '', e = (d.match(/<endDate>([^<]*)</) || [])[1] || '';
          return b && e && b <= to && e >= from;
        });
        annual = {
          url: annualUrl,
          title: (a.match(/<title>([^<]*)<\/title>/) || [])[1] || '',
          approved: (a.match(/<approvedDate>([^<]*)</) || [])[1] || '',
          total: dates.length,
          dates: touching,
        };
      } catch { /* the grid draws without the plan too */ }

      return senateSourceOk({ floor: { url: floorUrl, root, total: days.length, days: inRange }, annual }, 600);
    } catch (e) {
      return senateSourceFail(502, e.message);
    }
  });
}

async function handleSenateRoster(env) {
  return kvCache(env, 'senate-roster-v4', 3600, async () => {
    const r = await fetch('https://www.senate.gov/general/contact_information/senators_cfm.xml', {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HouseMonitor/1.0; +https://house-floor.evanhollander.org)' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`senate roster: HTTP ${r.status}`);
    // This corner of senate.gov answers 200 with the surrounding HTML page for a
    // path that does not exist, so the status alone proves nothing.
    const ct = r.headers.get('Content-Type') || '';
    if (!/xml/i.test(ct)) throw new Error(`senate roster: expected XML, got ${ct}`);
    const xml = await r.text();

    const pick = xmlText;
    const members = [];
    for (const m of xml.matchAll(/<member>([\s\S]*?)<\/member>/g)) {
      const b = m[1];
      members.push({
        last: pick(b, 'last_name'), first: pick(b, 'first_name'),
        party: pick(b, 'party'), state: pick(b, 'state'),
        bioguide: pick(b, 'bioguide_id'), klass: pick(b, 'class'),
        website: pick(b, 'website'),
      });
    }
    if (!members.length) throw new Error('senate roster: parsed zero members');

    const SEATS = 100;
    const counts = { D: 0, R: 0, I: 0 };
    for (const m of members) if (counts[m.party] !== undefined) counts[m.party]++;
    const vacancies = SEATS - members.length;

    // A majority of the whole number, the Senate's own phrasing.
    const needed = Math.floor(SEATS / 2) + 1;
    let control = null;
    if (counts.R >= needed) control = 'R';
    else if (counts.D >= needed) control = 'D';

    // The roster stamps itself, which beats the time we happened to fetch it:
    // this changes when a seat changes, not every time the cache expires.
    const lastUpdated = (xml.match(/<last_updated>([^<]+)<\/last_updated>/) || [])[1] || null;

    // A few of the roster's own <member> entries, verbatim, for the Balance of Power link's popover: the first, and each
    // senator who is neither a Democrat nor a Republican (they are why control is not just the larger count).
    const rawMembers = [...xml.matchAll(/<member>[\s\S]*?<\/member>/g)].map((m) => m[0]);
    const sample = rawMembers.filter((raw, i) => i === 0 || !/<party>\s*[DR]\s*<\/party>/.test(raw)).slice(0, 4);

    return new Response(JSON.stringify({
      seats: SEATS, counts, vacancies, needed, control, lastUpdated, sample, entries: rawMembers.length,
      // Named so the board can say why control is unresolved rather than
      // silently showing nothing.
      controlNote: control ? null : 'No party holds an outright majority; control turns on how the independents caucus and on the Vice President\'s tie-breaking vote.',
      independents: members.filter((m) => m.party !== 'D' && m.party !== 'R')
                           .map((m) => `${m.last} (${m.state})`),
      members,
    }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
    });
  });
}

// The Senate's seniority order, from Wikipedia's "Seniority in the United States
// Senate". Nothing the Senate publishes carries it; see lib/senate-seniority.js.
//
// Six hours, because it changes only when a seat changes hands. A page that does not
// parse to a whole, contiguous 1-to-100 ranking THROWS, so kvCache serves the last
// good copy (or nothing) and never stores a half-read table: the board then just has
// no seniority order, which is what it had before.
async function handleSenateSeniority(env) {
  return kvCache(env, 'senate-seniority-v1', 21_600, async () => {
    const r = await fetch('https://en.wikipedia.org/api/rest_v1/page/html/Seniority_in_the_United_States_Senate', {
      // Wikimedia asks automated readers to identify themselves.
      headers: { 'User-Agent': 'house-floor-monitor/1.0 (https://house-floor.evanhollander.org)', Accept: 'text/html' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`senate seniority: HTTP ${r.status}`);
    if (!/html/i.test(r.headers.get('Content-Type') || '')) throw new Error('senate seniority: not HTML');
    const SS = globalThis.SenateSeniority;
    const rows = SS.parse(await r.text());
    if (!SS.valid(rows)) throw new Error(`senate seniority: the table did not parse cleanly (${rows.length} rows)`);
    return new Response(JSON.stringify({
      source: 'Wikipedia, "Seniority in the United States Senate"',
      fetched: new Date().toISOString(),
      rows,
    }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=21600' } });
  });
}

async function handleSenateVotes(env) {
  const congress = CURRENT_CONGRESS;
  const session = senateSession();
  // The chamber is in the key on purpose. kvCache is shared across both boards,
  // so a key that only said "votes" would serve one chamber's payload to the
  // other the moment the House grew an endpoint by that name.
  const key = `senate-votes-${congress}-${session}-v1`;
  return kvCache(env, key, 300, async () => {
    const url = `https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_${congress}_${session}.xml`;
    const r = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HouseMonitor/1.0; +https://house-floor.evanhollander.org)' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`senate vote menu: HTTP ${r.status}`);
    const xml = await r.text();

    // Regex rather than a parser, as everywhere else in this file: Workers have
    // no DOMParser and the shape here is flat and stable.
    // Some fields nest a child element -- vote 242 of the 119th/2nd has
    // "On the Amendment <measure>S.Amdt. 6776</measure>" -- so tags are stripped
    // rather than shipped into the page as literal angle brackets.
    const pick = xmlText;
    const votes = [];
    for (const m of xml.matchAll(/<vote>([\s\S]*?)<\/vote>/g)) {
      const b = m[1];
      const yeas = pick(b, 'yeas'), nays = pick(b, 'nays');
      votes.push({
        number:   pick(b, 'vote_number').replace(/^0+/, '') || pick(b, 'vote_number'),
        date:     pick(b, 'vote_date'),
        issue:    pick(b, 'issue'),
        question: pick(b, 'question'),
        result:   pick(b, 'result'),
        yeas: yeas === '' ? null : Number(yeas),
        nays: nays === '' ? null : Number(nays),
      });
    }
    return new Response(JSON.stringify({ congress, session, count: votes.length, votes }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
    });
  });
}

// The roll calls the House took on one day, from the Clerk's own roll call files (evs/<year>/rollNNN.xml), reduced to each roll's metadata: what
// the TODAY IN THE HOUSE panel shows (question, result, time, the totals and each party's). The files are 90 KB each because they list every
// member's vote, so the board does not fetch them; this reads them newest first from the latest roll until it passes the day (rolls are in
// time order), keeps the ones on the day, and sends them oldest first. A day with no votes costs one file. `date` is MM/DD/YYYY, Eastern.
async function handleHouseRolls(request, env) {
  const date = new URL(request.url).searchParams.get('date') || '';
  const fail = (status, error) => new Response(JSON.stringify({ error }), {
    status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
  if (!boardDateOk(date)) return fail(400, 'date must be MM/DD/YYYY, 2019 or later');
  const year = Number(date.slice(6));
  const iso = (d) => `${d.slice(6)}-${d.slice(0, 2)}-${d.slice(3, 5)}`;
  const today = getTodayDateET();   // YYYYMMDD
  const isToday = iso(date).replace(/-/g, '') === today;
  return kvCache(edgeEnv(env), `house-rolls-v2-${date}`, isToday ? 120 : 6 * 3600, async () => {
    try {
      const rolls = [];
      const thisYear = Number(today.slice(0, 4));
      // the listing is of the current session; an earlier year's roll numbers are found in the files themselves (there are fewer than 1200 a year)
      const nums = year === thisYear ? globalThis.ClerkVotes.parseRolls(await fetchRSSFeed(globalThis.ClerkVotes.listUrl(year)), year) : [{ rollNumber: '1200' }];
      if (!nums.length) throw new Error('the Clerk vote listing had no roll calls (has the page changed?)');
      const memo = new Map();
      const fetchRoll = async (n) => {
        if (memo.has(n)) return memo.get(n);
        const roll = globalThis.ClerkVotes.parseRoll(await fetchRSSFeed(`https://clerk.house.gov/evs/${year}/roll${String(n).padStart(3, '0')}.xml`));
        if (!roll || !roll.date) throw new Error(`roll ${n} was not a roll call file`);
        memo.set(n, roll);
        return roll;
      };
      const latest = Number(nums[0].rollNumber);
      let from = latest;
      // a roll that is past the day: dated after it, or (for a guessed upper bound) not there
      const after = async (n) => { try { return iso((await fetchRoll(n)).date) > iso(date); } catch (e) { if (year === thisYear) throw e; return true; } };
      // a past day is a long way back from the latest roll: roll numbers rise with the date, so find the day's last roll by halving, then read back from it
      if (await after(latest)) {
        let lo = 1, hi = latest;   // the last roll dated on or before the day
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          if (!(await after(mid))) lo = mid; else hi = mid - 1;
        }
        from = lo;
      }
      for (let n = from, seen = 0; n >= 1 && seen < 80; n--, seen++) {
        const roll = await fetchRoll(n);
        if (roll.date === date) rolls.push(roll);
        else if (iso(roll.date) < iso(date)) break;   // older than the day: no more to find
      }
      rolls.reverse();
      return new Response(JSON.stringify({ at: Date.now(), date, year, rolls }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${isToday ? 120 : 3600}` },
      });
    } catch (e) {
      return fail(502, e.message);
    }
  }, isToday ? 120 : 30 * 86400);
}

// The House's committee meetings for a day, from the Clerk's Committee Repository calendar (docs.house.gov), parsed by lib/committee-meetings.js.
// `scan` looks forward from the date for the first day that has any (up to a week), because a board asked on a Friday or a recess day wants the next
// day with something on, and says which day it found. A page that is not the calendar is an error, never an empty day.
// One committee meeting's own page: witnesses and their documents, the legislation, notices and votes (lib/committee-meetings.js parseEvent). Asked for when a
// reader opens a meeting in the panel, so only the meetings looked at are read.
async function handleCommitteeEvent(env, id) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!/^\d{3,8}$/.test(id || '')) return fail(400, 'an event id is required');
  return kvCache(edgeEnv(env), `committee-event-v1-${id}`, 600, async () => {
    try {
      const url = `https://docs.house.gov/Committee/Calendar/ByEvent.aspx?EventID=${id}`;
      const e = globalThis.CommitteeMeetings.parseEvent(await fetchSource(url, `committee meeting ${id}`));
      if (!e) throw new Error('the meeting page was not a meeting (has it changed?)');
      return new Response(JSON.stringify({ at: Date.now(), id, url, ...e }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' } });
    } catch (e) { return fail(502, e.message); }
  });
}

// The House Calendar's bills (reported by a committee, no floor action yet: the pipeline's `calendar` column) and the committee that reported each, for the committee window.
// The pipeline list carries no committee, so each bill's own committee list is read from Congress.gov, thirty a run, and kept in KV (a bill's reporting committee does not change); the
// answer says how many are still to read (`pending`) and the page asks again until there are none.
async function handleCalendarCommittees(env) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!_congressApiKey) return fail(503, 'calendar committees: no Congress.gov key configured');
  return kvCache(env, `calendar-committees-v1-${CURRENT_CONGRESS}`, 60, async () => {
    try {
      const pipe = await (await handleChamberPipeline(env, 'house')).json();
      const cal = Array.isArray(pipe.calendar) ? pipe.calendar : [];
      const key = `calendar-committees-state-v1-${CURRENT_CONGRESS}`;
      let st = {}, raw0 = '';
      try { raw0 = (env?.HLS_CACHE && await env.HLS_CACHE.get(key)) || ''; st = JSON.parse(raw0 || '{}') || {}; } catch { st = {}; }
      const slug = (id) => { const m = /^(H\.R\.|H\.J\.Res\.)\s*(\d+)$/.exec(id || ''); return m ? [m[1] === 'H.R.' ? 'hr' : 'hjres', m[2]] : null; };
      // the bulk data has every bill's committees (and what each did with it), so most of these cost no Congress.gov request and need no batches; only what it lacks is asked of Congress.gov below
      await Promise.all(cal.filter((b) => slug(b.id) && !st[b.id]).map(async (b) => {
        try {
          const raw = await readBulkBasics(b.id);
          const all = ((raw && raw.cm) || []).filter((c) => c.n && c.c !== 'Senate');
          if (!all.length) return;
          const rep = all.filter((c) => (c.a || []).some((x) => /reported/i.test(x)));
          st[b.id] = (rep.length ? rep : all).map((c) => c.n);
        } catch { /* asked of Congress.gov below */ }
      }));
      const todo = cal.filter((b) => slug(b.id) && !st[b.id]);
      const batch = todo.slice(0, 30);
      for (let i = 0; i < batch.length; i += 6) {
        await Promise.all(batch.slice(i, i + 6).map(async (b) => {
          try {
            const [type, num] = slug(b.id);
            const j = await congressCall(`https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/${type}/${num}/committees?limit=10`);
            const all = (j && j.committees || []).filter((c) => c.name && c.chamber !== 'Senate');
            const rep = all.filter((c) => (c.activities || []).some((x) => /reported/i.test(x.name || '')));
            st[b.id] = (rep.length ? rep : all).map((c) => c.name);
          } catch { /* read again next run */ }
        }));
      }
      const live = new Set(cal.map((b) => b.id));
      for (const id of Object.keys(st)) if (!live.has(id)) delete st[id];
      { const out = JSON.stringify(st); if (env?.HLS_CACHE && out !== raw0) { try { await env.HLS_CACHE.put(key, out, { expirationTtl: KV_STORAGE_TTL }); } catch { /* read again */ } } }
      const pending = cal.filter((b) => slug(b.id) && !st[b.id]).length;
      const bills = cal.filter((b) => st[b.id]).map((b) => ({ id: b.id, ti: b.ti, d: b.d, cal: b.cal, committees: st[b.id] }));
      return new Response(JSON.stringify({ at: Date.now(), bills, pending }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${pending ? 10 : 60}` } });
    } catch (e) { return fail(502, e.message); }
  });
}

// A committee's own website, as the Clerk's page for it gives it (lib/committee-meetings.js parseSite). Asked for when a committee's window is opened; kept a day.
async function handleCommitteeSite(env, code) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!/^[A-Z]{2}00$/.test(code || '')) return fail(400, 'a committee code is required');
  return kvCache(edgeEnv(env), `committee-site-v1-${code}`, 86400, async () => {
    try {
      const url = `https://clerk.house.gov/committees/${code}`;
      const html = await fetchSource(url, `committee ${code}`);
      if (!/library-panel|class="committee/i.test(html) && !/<title>[^<]*committee/i.test(html)) throw new Error('the committee page was not a committee (has it changed?)');
      return new Response(JSON.stringify({ at: Date.now(), code, request: `GET ${url}`, website: globalThis.CommitteeMeetings.parseSite(html) }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } });
    } catch (e) { return fail(502, e.message); }
  });
}

// MEMBER ROLL CALLS: the roll calls after the ones the Members window's snapshot holds, as who voted how (lib/member-rolls.js). The page asks for the roll calls after the last one it has
// (?after=2026-327) and is handed up to three, oldest first; it asks again until `done`. Each roll call file is read from the Clerk once and kept (a roll call is final), so a sitting day costs one
// KV write per roll call, and a visitor after the first costs none. `congress` keeps a roll call of the next Congress out of this one (the 120th starts with roll 1 of 2027); with no `after`, it
// starts at the Congress's first roll call.
const _rollMissing = new Map();   // 'year-n' -> when the Clerk last said it is not there (asking again within a minute is pointless)
async function memberRoll(env, y, n) {
  const key = `${y}-${n}`;
  if (Date.now() - (_rollMissing.get(key) || 0) < 60000) return null;
  let resp;
  try {
    resp = await kvCache(edgeEnv(env), `member-roll-v1-${key}`, 30 * 86400, async () => {
      const xml = await fetchRSSFeed(`https://clerk.house.gov/evs/${y}/roll${String(n).padStart(3, '0')}.xml`);
      const roll = globalThis.MemberRolls.parse(xml);
      if (!roll) return new Response('{}', { status: 404, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
      return new Response(JSON.stringify(roll), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
    });
  } catch (e) {
    // The Clerk's server answers an error (HTTP 500 on 2026-384, 31 December 2026) for a file it has not published, as well as when it is down. Either way there is no roll call to add yet:
    // remember that for a minute (so a page asking every few seconds does not hit the Clerk each time) and let the caller say so. A roll call already read is kept for 30 days, so nothing good is lost.
    _rollMissing.set(key, Date.now());
    const err = new Error(e.message); err.upstream = true; throw err;
  }
  if (!resp.ok) { _rollMissing.set(key, Date.now()); return null; }
  return await resp.json();
}
async function handleMemberRolls(request, env) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  const u = new URL(request.url);
  const congress = Number(u.searchParams.get('congress')) || CURRENT_CONGRESS;
  const limit = Math.min(3, Math.max(1, Number(u.searchParams.get('limit')) || 3));
  const after = (u.searchParams.get('after') || '').match(/^(\d{4})-(\d{1,4})$/);
  let y = after ? Number(after[1]) : 1789 + (congress - 1) * 2;
  let n = after ? Number(after[2]) : 0;
  const thisYear = Number(getTodayDateET().slice(0, 4));
  if (y > thisYear + 1) return fail(400, 'that year has not begun');
  const rolls = [], members = {};
  let done = false, upstreamError = '';
  try {
    while (rolls.length < limit) {
      let roll = await memberRoll(env, y, n + 1);
      if (!roll && y < thisYear) { y += 1; n = 0; roll = await memberRoll(env, y, 1); }   // the year's last roll call is behind: the next year's first
      if (!roll || roll.congress !== congress) { done = true; break; }
      Object.assign(members, roll.members);
      delete roll.members;
      rolls.push(roll);
      y = roll.y; n = roll.n;
    }
  } catch (e) {
    // A failed read of the next roll call is not the caller's failure, and the roll calls before it were fine: hand back what was read (possibly nothing) and say the Clerk was not answering.
    // The caller asks again after this roll call, so nothing is skipped. Anything that is not the Clerk's answer is still an error.
    if (!e.upstream) return fail(502, e.message);
    upstreamError = e.message; done = true;
  }
  return new Response(JSON.stringify({ at: Date.now(), congress, rolls, members, done, ...(upstreamError ? { upstreamError: true } : {}) }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${upstreamError ? 15 : 30}` } });
}

// MEMBER SNAPSHOT: the Members window's nightly vote record (.github/workflows/member-stats.yml publishes it as an asset of the `member-data` release; the repository is public). Passed through and
// kept for 15 minutes; the page adds whatever is newer than it (/api/member-rolls) and falls back to the copy bundled with the site when this has none.
async function handleMemberStats(env, congress) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!/^\d{3}$/.test(congress || '')) return fail(400, 'a Congress number is required');
  return kvCache(edgeEnv(env), `member-stats-v1-${congress}`, 900, async () => {
    const r = await fetch(`https://github.com/buckler-rougher/house-floor-monitor/releases/download/member-data/member-stats-${congress}.json`, { redirect: 'follow' });
    if (r.status === 404) return fail(404, 'no snapshot for that Congress yet');
    if (!r.ok) return fail(502, `GitHub answered ${r.status}`);
    return new Response(await r.text(), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' } });
  });
}

// THE CONGRESSIONAL RECORD INDEX: each Member's latest remarks on the floor, each bill's debate, and each day's Daily Digest (.github/workflows/crec.yml reads GPO's files each morning and publishes
// crec-recent.json as an asset of the `crec-data` release; the repository is public). Passed through and kept for 15 minutes.
async function handleCrec(env) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  return kvCache(edgeEnv(env), 'crec-index-v1', 900, async () => {
    const r = await fetch('https://github.com/buckler-rougher/house-floor-monitor/releases/download/crec-data/crec-recent.json', { redirect: 'follow' });
    if (r.status === 404) return fail(404, 'no Record index yet');
    if (!r.ok) return fail(502, `GitHub answered ${r.status}`);
    return new Response(await r.text(), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' } });
  });
}

// A day's printed text of the Record, read overnight by .github/workflows/crec.yml (dev/refresh-crec.mjs): { granuleId: text }. Passed through as it is (parsing it would cost CPU), so the page
// reads a debate at once instead of waiting 15 to 30 seconds on GPO.
async function handleCrecText(env, date) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return fail(400, 'a date is required');
  return kvCache(edgeEnv(env), `crec-text-v1-${date}`, 6 * 3600, async () => {
    const r = await fetch(`https://github.com/buckler-rougher/house-floor-monitor/releases/download/crec-data/crec-text-${date}.json`, { redirect: 'follow' });
    if (r.status === 404) return fail(404, 'no text for that day yet');
    if (!r.ok) return fail(502, `GitHub answered ${r.status}`);
    return new Response(await r.text(), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } });
  });
}

// One granule of the Record as text: GPO's HTML for it is the printed page inside a <pre>. A published Record does not change, so it is kept a week. GPO answers a missing package with a 200 and an
// HTML error page, so what comes back is accepted only if it has the <pre> and the Record's own heading. Long ones (a bill's whole text) are cut, and say so.
const CREC_GRANULE_CAP = 120000;
async function handleCrecGranule(env, date, id) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^CREC-\d{4}-\d{2}-\d{2}-pt\d+-Pg[HED]\d+(?:-\d+)?$/.test(id || '') || !String(id).startsWith(`CREC-${date}-`)) return fail(400, 'a date and a granule id are required');
  return kvCache(edgeEnv(env), `crec-granule-v1-${id}`, 7 * 86400, async () => {
    const url = `https://www.govinfo.gov/content/pkg/CREC-${date}/html/${id}.htm`;
    const r = await fetch(url, { headers: { 'User-Agent': 'house-floor-monitor (github.com/buckler-rougher/house-floor-monitor)' } });
    if (r.status === 404) return fail(404, 'the Record has not printed that yet');
    if (!r.ok) return fail(502, `GPO answered ${r.status}`);
    const html = await r.text();
    let text = /html/.test(r.headers.get('content-type') || '') ? globalThis.CrecIndex.granuleText(html) : null;
    if (text == null) return fail(502, 'GPO did not send the Record page');
    const cut = text.length > CREC_GRANULE_CAP;
    if (cut) text = text.slice(0, text.lastIndexOf('\n', CREC_GRANULE_CAP) > 0 ? text.lastIndexOf('\n', CREC_GRANULE_CAP) : CREC_GRANULE_CAP);
    return new Response(JSON.stringify({ id, date, url, text, truncated: cut }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' } });
  });
}

// One Member's record from Congress.gov: the official website, the name as the Member writes it (the Clerk's roll call files carry only a surname), and the terms served in the House,
// for "in the House since" and the count. Kept a week; a Member's record barely moves.
async function handleMemberProfile(env, id) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!/^[A-Z]\d{6}$/.test(id || '')) return fail(400, 'a bioguide id is required');
  if (!_congressApiKey) return fail(503, 'the Congress.gov key is not set');
  return kvCache(edgeEnv(env), `member-profile-v1-${id}`, 7 * 86400, async () => {
    try {
      const url = `https://api.congress.gov/v3/member/${id}`;
      const r = await cgFetch(`${url}?api_key=${_congressApiKey}`, { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(`Congress.gov answered ${r.status}`);
      const m = (await r.json()).member || {};
      const terms = Array.isArray(m.terms) ? m.terms : (m.terms && m.terms.item) || [];
      const house = terms.filter((t) => /house/i.test(t.chamber || ''));
      const years = house.map((t) => Number(t.startYear)).filter(Boolean);
      const site = /^https?:\/\//i.test(m.officialWebsiteUrl || '') ? m.officialWebsiteUrl : null;
      const body = { at: Date.now(), id, request: `GET ${url}`, name: m.directOrderName || [m.firstName, m.lastName].filter(Boolean).join(' ') || null, firstName: m.firstName || null, lastName: m.lastName || null, website: site, houseTerms: house.length, firstYear: years.length ? Math.min(...years) : null };
      return new Response(JSON.stringify(body), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' } });
    } catch (e) { return fail(502, e.message); }
  });
}

async function handleCommitteeMeetings(request, env) {
  const date = new URL(request.url).searchParams.get('date') || '';
  const fail = (status, error) => new Response(JSON.stringify({ error }), {
    status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
  const m = date.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m || !boardDateOk(date)) return fail(400, 'date must be MM/DD/YYYY, 2019 or later');
  const isToday = `${m[3]}${m[1]}${m[2]}` === getTodayDateET();
  // the one day asked for: a day with nothing on is an empty list, never another day's meetings
  return kvCache(edgeEnv(env), `committee-meetings-v2-${date}`, isToday ? 300 : 3600, async () => {
    try {
      const html = await fetchSource(`https://docs.house.gov/Committee/Calendar/ByDay.aspx?DayID=${date.replace(/\//g, '')}`, 'committee calendar');
      const parsed = globalThis.CommitteeMeetings.parseDay(html);
      if (!parsed) throw new Error('the committee calendar page had no meetings table (has it changed?)');
      return new Response(JSON.stringify({ at: Date.now(), asked: date, date, events: parsed.events, table: parsed.table }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${isToday ? 300 : 3600}` },
      });
    } catch (e) {
      return fail(502, e.message);
    }
  });
}

// The Senate's committee meetings, from Congress.gov's committee-meeting API (lib/senate-committees.js). The list holds only ids and update times, so the date,
// committees, room and video come from each meeting's own record: those are read thirty a run, kept in KV (a meeting is read again only when its update time
// moves; one that has left the window's list is dropped, one still in it stays even when past, so a recess does not re-read everything every run) and the answer
// says how many are still to read (`pending`), so the board asks again until they are. The panel shows the first day from today (Eastern) that has a meeting, up
// to a week ahead; a month back is read, since a meeting is scheduled some days to weeks before it is held. The nominations route (below) reads a longer window
// into its own state, because a nominee's hearing can be months old.
async function readSenateMeetings(env, call, { days, key }) {
  const SC = globalThis.SenateCommittees;
  let st = {};
  let raw0 = ''; try { raw0 = (env?.HLS_CACHE && await env.HLS_CACHE.get(key)) || ''; st = JSON.parse(raw0 || '{}'); } catch { st = {}; }
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 19) + 'Z';
  const listed = [];
  let next = `https://api.congress.gov/v3/committee-meeting/${CURRENT_CONGRESS}/senate?limit=250&fromDateTime=${since}`;
  for (let page = 0; next && page < 4; page++) {
    const json = await call(next.replace(/[?&](format|api_key)=[^&]*/g, ''));
    if (!json) break;
    listed.push(...(json.committeeMeetings || []));
    next = json.pagination?.next || null;
  }
  const todo = listed.filter((m) => !st[m.eventId] || st[m.eventId].u !== m.updateDate);
  const batch = todo.slice(0, 30);
  for (let i = 0; i < batch.length; i += 6) {
    await Promise.all(batch.slice(i, i + 6).map(async (m) => {
      try {
        const rec = await call(`https://api.congress.gov/v3/committee-meeting/${CURRENT_CONGRESS}/senate/${m.eventId}`);
        const e = SC.shape(rec?.committeeMeeting);
        if (e) st[m.eventId] = { u: m.updateDate, e };
      } catch { /* read again next run */ }
    }));
  }
  const live = new Set(listed.map((m) => String(m.eventId)));
  for (const id of Object.keys(st)) if (!live.has(id)) delete st[id];
  { const out = JSON.stringify(st); if (env?.HLS_CACHE && out !== raw0) { try { await env.HLS_CACHE.put(key, out, { expirationTtl: KV_STORAGE_TTL }); } catch { /* read again */ } } }   // unchanged state is not written back: a poll that learned nothing costs no KV write
  const pending = Math.max(0, todo.length - batch.length) + batch.filter((m) => !st[m.eventId] || st[m.eventId].u !== m.updateDate).length;
  return { meetings: Object.values(st).map((x) => x.e), pending };
}

const congressCall = async (url) => {
  const r = await cgFetch(`${url}${url.includes('?') ? '&' : '?'}format=json&api_key=${_congressApiKey}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(9000) });
  if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
  return r.ok ? r.json() : null;
};

// What the redline page (house-rules-redline.html) should call the 120th Congress's rules resolution: a draft (nothing introduced yet), introduced, agreed to, or rejected, and whether the text the House
// has matches the draft the redline was made from. Read from Congress.gov (lib/rules-redline-status.js does the reading); cached in KV for ten minutes until the House has decided, then for hours.
// With no key, or nothing found, the answer is { state: 'draft' } and the page keeps the wording it was built with. An error is a 502 and the page does the same.
async function handleRulesRedlineStatus(env) {
  const json = (o, age) => new Response(JSON.stringify(o), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${age}` } });
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!_congressApiKey) return json({ state: 'draft' }, 300);
  const R = globalThis.RulesRedlineStatus;
  return kvCache(env, 'rules-redline-status-v1', 21600, async () => {
    try {
      const list = await congressCall('https://api.congress.gov/v3/bill/120/hres?limit=250&sort=updateDate+desc');
      const res = R.findResolution((list && list.bills) || []);
      if (!res) return json({ state: 'draft', at: Date.now() }, 300);
      const base = `https://api.congress.gov/v3/bill/120/hres/${res.number}`;
      const acts = await congressCall(`${base}/actions?limit=250`);
      const { state, date } = R.classify((acts && acts.actions) || []);
      // the newest text version, as Congress.gov's own formatted text, compared with the draft
      let same = null;
      try {
        const tv = await congressCall(`${base}/text`);
        const v = ((tv && tv.textVersions) || []).filter((x) => x.date).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
        const f = v && (v.formats || []).find((x) => /formatted text/i.test(x.type || ''));
        if (f && /^https:\/\/www\.congress\.gov\//.test(f.url)) {
          const page = await fetch(f.url, { headers: { 'User-Agent': 'house-floor-monitor' }, signal: AbortSignal.timeout(9000) });
          if (page.ok) { const c = R.compare((await page.text()).replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' '), globalThis.RulesRedlinePassages); same = c ? c.same : null; }
        }
      } catch { /* no text to compare: same stays null, and the page says the text was not compared */ }
      return json({ state, number: res.number, date, same, url: `https://www.congress.gov/bill/120th-congress/house-resolution/${res.number}`, at: Date.now() }, state === 'introduced' ? 300 : 1800);
    } catch (e) { return fail(502, e.message); }
  }, 21600, { browserSeconds: 300, ttlOf: (b) => { try { const o = JSON.parse(b); return (o.state === 'agreed' || o.state === 'failed') && (o.state === 'failed' || o.same !== null) ? 0 : 600; } catch { return 600; } } });
}

async function handleSenateCommitteeMeetings(env) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!_congressApiKey) return fail(503, 'committee meetings: no Congress.gov key configured');
  return kvCache(env, `senate-committees-v1-${CURRENT_CONGRESS}`, 120, async () => {
    try {
      const { meetings, pending } = await readSenateMeetings(env, congressCall, { days: 30, key: `senate-committees-state-v1-${CURRENT_CONGRESS}` });
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
      const found = globalThis.SenateCommittees.pick(meetings, today, 7);
      return new Response(JSON.stringify({ at: Date.now(), asked: today, date: found ? found.day : today, events: found ? found.events : [], pending }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${pending ? 10 : 120}` },
      });
    } catch (e) { return fail(502, e.message); }
  }, 120, { browserSeconds: 20, ttlOf: (b) => { try { return JSON.parse(b).pending ? 15 : 0; } catch { return 0; } } });
}

// The hearing each nomination had, for the nominations on the Senate board: the committee meetings of the last 180 days that name a nomination, newest hearing
// per nomination (a business meeting that reports it is not its hearing). Keyed by the Senate's own nomination id (PN1272-07), which is what the board's
// nominations carry. The first answer on an empty state is partial (`pending` says how much is left); the board asks again until it is whole.
async function handleSenateNominationHearings(env) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!_congressApiKey) return fail(503, 'nomination hearings: no Congress.gov key configured');
  return kvCache(env, `senate-nomination-hearings-v1-${CURRENT_CONGRESS}`, 300, async () => {
    try {
      const { meetings, pending } = await readSenateMeetings(env, congressCall, { days: 180, key: `senate-nomination-hearings-state-v1-${CURRENT_CONGRESS}` });
      const hearings = {};
      for (const m of meetings.filter((x) => /hearing/i.test(x.type) && x.nominations.length && !/cancel|postpone/i.test(x.status)).sort((a, b) => a.date.localeCompare(b.date))) {
        for (const pn of m.nominations) hearings[pn] = { day: m.day, time: m.time, committee: m.committee, type: m.type, video: m.video, url: m.url };
      }
      return new Response(JSON.stringify({ at: Date.now(), pending, hearings }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${pending ? 10 : 300}` } });
    } catch (e) { return fail(502, e.message); }
  }, 300, { browserSeconds: 20, ttlOf: (b) => { try { return JSON.parse(b).pending ? 15 : 0; } catch { return 0; } } });
}

// The amendments offered to a measure the Senate is on (lib/senate-amendments.js), from Congress.gov: the bill's amendments list (numbers, and for most a purpose and latest
// action) and, for the sponsor and anything the list left out, each amendment's own record (and its cosponsors, when it has any), read eighteen a run and kept in KV by amendment and update time (a record is read
// again only when its update time moves). `pending` is how many are still to read; the board asks again until none are. S.4668 had 74 on 30 September, 59 with no action yet.
async function handleSenateAmendments(env, billId) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  const parsed = billIdToCongressType(billId || '');
  if (!parsed) return fail(400, 'unrecognized measure id');
  if (!_congressApiKey) return fail(503, 'amendments: no Congress.gov key configured');
  const { type, number } = parsed;
  return kvCache(env, `senate-amendments-v1-${CURRENT_CONGRESS}-${type}-${number}`, 120, async () => {
    const SA = globalThis.SenateAmendments;
    try {
      const key = `senate-amendments-state-v1-${CURRENT_CONGRESS}-${type}-${number}`;
      let st = {};
      let raw0 = ''; try { raw0 = (env?.HLS_CACHE && await env.HLS_CACHE.get(key)) || ''; st = JSON.parse(raw0 || '{}'); } catch { st = {}; }
      const items = [];
      // A bill that is not on the floor and already has its amendments stored is answered from the store: no Congress.gov request (the amendments are not in the bulk files, but they do not move while the bill sits)
      const stored = Object.keys(st).length > 0 && !(await isLiveBill(env, type, number));
      if (stored) for (const k of Object.keys(st)) items.push({ type: st[k].d?.type || 'SAMDT', number: k, updateDate: st[k].u });
      let next = stored ? null : `https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/${type}/${number}/amendments?limit=250`;
      for (let page = 0; next && page < 4; page++) {
        const json = await congressCall(next.replace(/[?&](format|api_key)=[^&]*/g, ''));
        if (!json) break;
        items.push(...(json.amendments || []).filter((a) => /^S/i.test(a.type || '')));
        next = json.pagination?.next || null;
      }
      const todo = items.filter((a) => !st[a.number] || st[a.number].u !== a.updateDate);
      const batch = todo.slice(0, 18);   // a record, and its cosponsors when it has any: two calls each at most, inside the 50 a request may make
      for (let i = 0; i < batch.length; i += 6) {
        await Promise.all(batch.slice(i, i + 6).map(async (a) => {
          try {
            const rec = await congressCall(`https://api.congress.gov/v3/amendment/${CURRENT_CONGRESS}/${String(a.type).toLowerCase()}/${a.number}`);
            const d = rec?.amendment;
            let cosponsorList = [];
            if (d && d.cosponsors && d.cosponsors.count > 0) {
              const cs = await congressCall(`https://api.congress.gov/v3/amendment/${CURRENT_CONGRESS}/${String(a.type).toLowerCase()}/${a.number}/cosponsors?limit=100`);
              cosponsorList = ((cs && cs.cosponsors) || []).map((c) => ({ fullName: c.fullName, lastName: c.lastName, party: c.party, state: c.state }));
            }
            if (d) st[a.number] = { u: a.updateDate, d: { cosponsorList, number: d.number, type: d.type, purpose: d.purpose, proposedDate: d.proposedDate, submittedDate: d.submittedDate, latestAction: d.latestAction ? { actionDate: d.latestAction.actionDate, text: d.latestAction.text } : null, sponsors: (d.sponsors || []).slice(0, 1).map((s) => ({ fullName: s.fullName, lastName: s.lastName, party: s.party, state: s.state })) } };
          } catch { /* read again next run */ }
        }));
      }
      const live = new Set(items.map((a) => String(a.number)));
      for (const k of Object.keys(st)) if (!live.has(k)) delete st[k];
      { const out = JSON.stringify(st); if (env?.HLS_CACHE && out !== raw0) { try { await env.HLS_CACHE.put(key, out, { expirationTtl: KV_STORAGE_TTL }); } catch { /* read again */ } } }   // unchanged state is not written back: a poll that learned nothing costs no KV write
      const amendments = items.map((a) => SA.shape(a, (st[a.number] || {}).d)).filter(Boolean).sort((a, b) => a.num - b.num);
      const pending = Math.max(0, todo.length - batch.length) + batch.filter((a) => !st[a.number] || st[a.number].u !== a.updateDate).length;
      return new Response(JSON.stringify({ at: Date.now(), bill: `${type}${number}`, count: amendments.length, pending, amendments }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${pending ? 10 : 120}` },
      });
    } catch (e) { return fail(502, e.message); }
  }, 120, { browserSeconds: 20, ttlOf: (b) => { try { return JSON.parse(b).pending ? 15 : 0; } catch { return 0; } } });
}

// Keeps a promise running after the answer has gone out (the Worker's waitUntil; in the Durable Object it simply carries on), and never lets its failure surface.
function holdOpen(p) {
  const q = Promise.resolve(p).catch(() => {});
  try { if (_ctx && typeof _ctx.waitUntil === 'function') _ctx.waitUntil(q); } catch { /* it runs anyway */ }
  return q;
}
const PIPELINE_API_WAIT_MS = 1500;
const ENRICH_WAIT_MS = 2500;   // how long a bill's first read from Congress.gov is waited for when the bulk data can already fill its card

// THE BULK SNAPSHOT of those bills: .github/workflows/pipeline-data.yml reads GovInfo's BILLSTATUS bulk data (dev/build-pipeline-data.mjs) and publishes the bills whose latest action puts them on a
// board (pipeline-<congress>.json, an asset of the `pipeline-data` release; the repository is public). These lists are not live (a bill waits on a calendar, or in the other chamber, for days), so they
// do not need Congress.gov at all: the Worker reads the snapshot, and asks Congress.gov only for what changed in the House's own two bill types since the snapshot. The snapshot is kept in memory for half
// an hour. Null when there is none (no release yet, or the fetch failed): the Worker then reads everything from Congress.gov as it did before.
async function readPipelineBulk(env) {
  const key = `pipeline-bulk-${CURRENT_CONGRESS}`;
  const held = _mGet(key);
  if (held) return held === 'none' ? null : JSON.parse(held);
  let out = null;
  const fast = await fastPathOn(env);
  try {
    const r = await timed('bulk snapshot read', () => fetch(`https://github.com/buckler-rougher/house-floor-monitor/releases/download/pipeline-data/pipeline-${CURRENT_CONGRESS}.json`, { redirect: 'follow', signal: AbortSignal.timeout(8000), ...(fast ? { cf: { cacheEverything: true, cacheTtl: 300 } } : {}) }));
    if (r.ok) { const j = await r.json(); if (j && j.congress === CURRENT_CONGRESS && j.bills && typeof j.bills === 'object' && j.at) out = j; }
  } catch { out = null; }
  _mSet(key, out ? JSON.stringify(out) : 'none', out ? 30 * 60_000 : 2 * 60_000);
  return out;
}

// WAITING FOR THE FLOOR (lib/pipeline.js): every bill of the Congress sorted by its latest action into the boards' two columns each. Nothing lists these, so the Worker keeps
// the ones that match in KV and updates them from Congress.gov's bill lists, oldest update first from a cursor per bill type (hr, s, hjres, sjres: about 17,000 bills, 250 a
// page), 36 pages a run: the first fills over a few runs (`complete` says when it has caught up) and after that a run is a page or two. A bill that stops matching is dropped the
// next time its record updates, because the cursor goes by update time.
// Tells the page whether the fast path is on (it keeps its last answer only then). Put on after the answer is read back from the cache, so a flip shows at the next request, not in five minutes;
// an answer that cannot be read as JSON goes out untouched.
async function withFastFlag(resp, env) {
  try {
    if (!resp || !resp.ok) return resp;
    const body = JSON.parse(await resp.clone().text());
    if (!body || typeof body !== 'object') return resp;
    body.fast = await fastPathOn(env);
    return new Response(JSON.stringify(body), { status: resp.status, headers: resp.headers });
  } catch { return resp; }
}
async function handleChamberPipeline(env, board) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (board !== 'house' && board !== 'senate') return fail(400, 'board must be house or senate');
  if (!_congressApiKey) return fail(503, 'pipeline: no Congress.gov key configured');
  // Five minutes once caught up (it was two: four list calls per board per run, 240 an hour for a column that moves a few times a day); a run still catching up comes back in 15 seconds as before.
  return kvCache(env, `pipeline-v1-${CURRENT_CONGRESS}-${board}`, 300, async () => {
    const PL = globalThis.Pipeline;
    try {
      const key = `pipeline-state-v1-${CURRENT_CONGRESS}`;
      let st = null;
      let raw0 = ''; try { raw0 = (env?.HLS_CACHE && await env.HLS_CACHE.get(key)) || ''; st = JSON.parse(raw0 || 'null'); } catch { st = null; }
      if (!st || !st.bills) st = { cursors: {}, bills: {} };
      if (!st.gone) st.gone = {};
      const bulk = await readPipelineBulk(env);   // null: no snapshot, so all four types are read from Congress.gov as before
      const start = `${globalThis.CongressClock.startIso(CURRENT_CONGRESS)}T00:00:00Z`;   // this Congress's first day, not the 119th's
      const budget = Number(env?.PIPELINE_PAGES) || 36;   // pages a run may ask for (the subrequest limit is 50; a test lowers it)
      let pages = 0;
      const done = {};
      const take = (type, json) => {
        for (const b of json.bills || []) {
          const rec = { t: b.type, n: b.number, ti: b.title, d: b.latestAction?.actionDate || null, a: b.latestAction?.text || '', u: b.updateDate };
          const k = `${b.type}:${b.number}`;
          if (PL.classify({ type: rec.t, a: rec.a })) { st.bills[k] = rec; delete st.gone[k]; }
          else { delete st.bills[k]; if (bulk && bulk.bills[k] && String(b.updateDate || '') > String(bulk.bills[k].u || '')) st.gone[k] = b.updateDate; }   // moved on since the snapshot: the snapshot's copy must not bring it back
          if (b.updateDate && b.updateDate > (st.cursors[type] || '')) st.cursors[type] = b.updateDate;
        }
      };
      // with a snapshot only the House's own bills are asked for (a House bill's calendar and its trip to the Senate can happen between snapshots), and only from the snapshot on
      // What Congress.gov adds to the snapshot (the House's own bills changed since it) is read while the answer is built, but with a snapshot the answer does not wait for it longer than PIPELINE_API_WAIT_MS:
      // the columns go out from the snapshot and what was read so far, and the read finishes behind them and is kept for the next run. Without a snapshot the read is the only source, so it is waited for.
      const apiWork = (async () => {
        // a snapshot under an hour and a half old is the answer: the job runs every 15 minutes on a session day and hourly otherwise, so the read since it is only for a stale one
        const fresh = bulk && Date.now() - Date.parse(bulk.at) < 90 * 60_000;
        const types = fresh ? [] : bulk ? ['hjres', 'hr'] : ['hjres', 'sjres', 's', 'hr'];
        for (const type of types) {
          // the lists give updateDate as a bare day ("2026-02-04") for a bill, a full stamp for others: either goes back as a stamp (a bare day with a Z on it is not a date the API reads)
          const cur = st.cursors[type] || (bulk ? new Date(Date.parse(bulk.at) - 2 * 86400000).toISOString() : start);
          const from = /^\d{4}-\d\d-\d\d$/.test(cur) ? cur + 'T00:00:00Z' : cur.slice(0, 19) + 'Z';
          const base = `https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/${type}?limit=250&sort=updateDate+asc&fromDateTime=${from}`;
          // the first page says how many there are; the rest are asked for six at a time (one after another took two minutes for the House's 11,000 bills). A page that fails ends this
          // type's reading for the run, not the run: what was read in order up to it is kept, and the cursor carries on from there.
          let first = null;
          try { first = pages < budget ? await congressCall(base) : null; pages++; } catch { first = null; }
          if (!first) { done[type] = false; continue; }
          take(type, first);
          const total = Number(first.pagination?.count || (first.bills || []).length);
          const offsets = [];
          for (let o = 250; o < total; o += 250) offsets.push(o);
          let ok = true, processed = 0;
          for (let i = 0; i < offsets.length && ok && pages < budget; i += 6) {
            const group = offsets.slice(i, i + Math.min(6, budget - pages));
            pages += group.length;
            const got = await Promise.all(group.map((o) => congressCall(`${base}&offset=${o}`).catch(() => null)));
            for (const json of got) { if (!json) { ok = false; break; } take(type, json); processed++; }
          }
          done[type] = ok && processed === offsets.length;
        }
        { const out = JSON.stringify(st); if (env?.HLS_CACHE && out !== raw0) { try { await env.HLS_CACHE.put(key, out, { expirationTtl: KV_STORAGE_TTL }); } catch { /* read again */ } } }   // unchanged state is not written back: a poll that learned nothing costs no KV write
      })();
      if (bulk) { holdOpen(apiWork); await Promise.race([apiWork.catch(() => {}), new Promise((r) => setTimeout(r, PIPELINE_API_WAIT_MS))]); } else await apiWork;
      const names = { HR: 'H.R.', S: 'S.', HJRES: 'H.J.Res.', SJRES: 'S.J.Res.' };
      const cols = { calendar: [], from: [] };
      // the snapshot's bills and the ones read since, the newer record of each
      const merged = {};
      if (bulk) for (const [k, rec] of Object.entries(bulk.bills)) if (!(st.gone[k] && String(st.gone[k]) >= String(rec.u || ''))) merged[k] = rec;
      for (const [k, rec] of Object.entries(st.bills)) if (!merged[k] || String(rec.u || '') >= String(merged[k].u || '')) merged[k] = rec;
      for (const rec of Object.values(merged)) {
        const c = PL.classify({ type: rec.t, a: rec.a });
        if (!c || c.board !== board) continue;
        cols[c.col].push({ id: `${names[rec.t] || rec.t} ${rec.n}`, ti: String(rec.ti || '').slice(0, 160), d: rec.d, a: rec.a.slice(0, 120), cal: c.cal, tag: c.tag });
      }
      // newest first; in the "from" column the bills the other chamber AMENDED lead (they come back for a vote on the amendment, which is a different ask from a bill passed untouched)
      const lead = (b) => (b.tag === 'amended' ? 0 : 1);
      for (const k of Object.keys(cols)) cols[k].sort((x, y) => lead(x) - lead(y) || String(y.d || '').localeCompare(String(x.d || '')) || String(x.id).localeCompare(String(y.id)));
      const complete = bulk ? true : Object.values(done).every(Boolean);   // with a snapshot the lists are whole; the read since is only what changed
      try { if (bulk && await fastPathOn(env)) holdOpen(prefetchBulkFiles([...cols.calendar, ...cols.from].map((b) => b.id))); } catch { /* the panel's answer does not depend on it */ }
      return new Response(JSON.stringify({ at: Date.now(), board, complete, bulkAt: bulk ? bulk.at : null, calendar: cols.calendar, from: cols.from }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${complete ? 120 : 10}` },
      });
    } catch (e) { return fail(502, e.message); }
  }, 300, { browserSeconds: 20, ttlOf: (b) => { try { return JSON.parse(b).complete ? 0 : 15; } catch { return 0; } } });
}

// The treaties before the Senate (lib/senate-treaties.js): those received in this Congress and the last, each with its actions, from Congress.gov's treaty API.
async function handleSenateTreaties(env) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!_congressApiKey) return fail(503, 'treaties: no Congress.gov key configured');
  return kvCache(env, `senate-treaties-v1-${CURRENT_CONGRESS}`, 3600, async () => {
    const call = async (url) => {
      const r = await cgFetch(`${url}${url.includes('?') ? '&' : '?'}format=json&api_key=${_congressApiKey}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(9000) });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      return r.ok ? r.json() : null;
    };
    try {
      const lists = await Promise.all([CURRENT_CONGRESS, CURRENT_CONGRESS - 1].map((c) => call(`https://api.congress.gov/v3/treaty/${c}?limit=50`)));
      if (lists.every((l) => !l)) throw new Error('the treaty list could not be read');
      const items = lists.flatMap((l) => (l && l.treaties) || []).slice(0, 12);
      const treaties = (await Promise.all(items.map(async (t) => {
        const base = `https://api.congress.gov/v3/treaty/${t.congressReceived}/${t.number}${t.suffix || ''}`;
        const [rec, acts] = await Promise.all([call(base), call(`${base}/actions`)]);
        return globalThis.SenateTreaties.shape(rec?.treaty, acts?.actions);
      }))).filter(Boolean).sort((a, b) => String(b.received).localeCompare(String(a.received)));
      return new Response(JSON.stringify({ at: Date.now(), treaties }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=1800' } });
    } catch (e) { return fail(502, e.message); }
  });
}

// The discharge petitions of the current Congress, from the Clerk (lib/discharge-petitions.js). The list has no signature counts: each is the number of
// rows in its petition's own page (500 KB, nearly all of it script), so a petition that has reached the number is read once and kept (a petition does not
// lose signatures), and only the open ones are read again, once the ten-minute cache has gone. All the counts are kept under ONE key, since every KV read
// and write counts against the request's subrequest limit.
async function handleDischargePetitions(env) {
  return kvCache(env, `discharge-petitions-v2-${CURRENT_CONGRESS}`, 600, async () => {
    const DP = globalThis.DischargePetitions;
    try {
      const base = `https://clerk.house.gov/DischargePetition/DischargePetitions?CongressNum=${CURRENT_CONGRESS}`;
      const first = DP.parseList(await fetchSource(base, 'discharge petitions'));
      if (!first.petitions.length) throw new Error('the Clerk\'s petition list had no petitions (has the page changed?)');
      const petitions = [...first.petitions];
      for (let p = 2; p <= first.pages; p++) petitions.push(...DP.parseList(await fetchSource(`${base}&Page=${p}`, 'discharge petitions')).petitions);

      const key = `discharge-counts-v2-${CURRENT_CONGRESS}`;
      let counts = {};
      try { counts = JSON.parse((env?.HLS_CACHE && await env.HLS_CACHE.get(key)) || '{}'); } catch { counts = {}; }
      const todo = petitions.filter((p) => p.id && !(counts[p.id] && counts[p.id].count >= DP.NEEDED));
      let changed = false;
      for (let i = 0; i < todo.length; i += 6) {
        await Promise.all(todo.slice(i, i + 6).map(async (p) => {
          try {
            const sig = DP.parseSignatures(await fetchSource(`https://clerk.house.gov/DischargePetition/${p.id}`, `petition ${p.number}`, { timeout: 30_000 }));
            if (sig) {
              // the sponsor's party and seat come off the sponsor's own row in the signature table (the sponsor signs first)
              const sp = sig.signers.find((x) => x.id && x.id === p.sponsorId);
              counts[p.id] = { ...counts[p.id], count: sig.count, last: sig.last, sponsor: sp ? { party: sp.party, state: sp.state, district: sp.district } : null };
              changed = true;
            }
          } catch (e) { console.warn(`[house-floor] discharge petition ${p.number}: ${e.message}`); }
        }));
      }
      // A petition at 218 shows where its resolution stands, word for word from Congress.gov: the Clerk's pages do not say whether the motion has been
      // called up. Read again after six hours, at most ten a run (the subrequest limit is shared with the pages above).
      if (_congressApiKey) {
        const stale = petitions.filter((p) => p.id && counts[p.id] && counts[p.id].count >= DP.NEEDED && (!counts[p.id].action || Date.now() - counts[p.id].action.at > 6 * 3600_000)).slice(0, 10);
        await Promise.all(stale.map(async (p) => {
          const parsed = p.billNumber && billIdToCongressType(p.billNumber);
          if (!parsed) return;
          try {
            // the bulk record first: a petition's bill is not on the floor until the motion is called up, and then it is live
            const fb = await readBulkBasics(p.billNumber).catch(() => null);
            if (fb && fb.la && fb.la.x && !(await isLiveBill(env, parsed.type, parsed.number))) { counts[p.id].action = { text: fb.la.x, date: fb.la.d || null, at: Date.now() }; changed = true; return; }
            const r = await cgFetch(`https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/${parsed.type}/${parsed.number}?format=json&api_key=${_congressApiKey}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
            if (!r.ok) return;
            const la = (await r.json())?.bill?.latestAction;
            if (la?.text) { counts[p.id].action = { text: la.text, date: la.actionDate || null, at: Date.now() }; changed = true; }
          } catch (e) { console.warn(`[house-floor] discharge petition ${p.number} action: ${e.message}`); }
        }));
      }
      if (changed && env?.HLS_CACHE) { try { await env.HLS_CACHE.put(key, JSON.stringify(counts), { expirationTtl: KV_STORAGE_TTL }); } catch { /* counted again next time */ } }
      return new Response(JSON.stringify({
        at: Date.now(), congress: CURRENT_CONGRESS, needed: DP.NEEDED, total: first.total,
        petitions: petitions.map((p) => ({ ...p, signatures: counts[p.id] ? counts[p.id].count : null, lastSigned: counts[p.id] ? counts[p.id].last : null, sponsorSeat: counts[p.id] ? counts[p.id].sponsor || null : null, action: counts[p.id] && counts[p.id].action ? { text: counts[p.id].action.text, date: counts[p.id].action.date } : null })),
      }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' } });
    } catch (e) {
      return new Response(JSON.stringify({ error: e.message }), {
        status: 502, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
  });
}

// One petition's signers, in the order they signed, for the list the board opens. Read from the petition's own page at the Clerk.
async function handleDischargePetition(env, id) {
  if (!/^\d{6,12}$/.test(id || '')) {
    return new Response(JSON.stringify({ error: 'a petition id is required' }), { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  return kvCache(edgeEnv(env), `discharge-signers-v1-${id}`, 600, async () => {
    try {
      const sig = globalThis.DischargePetitions.parseSignatures(await fetchSource(`https://clerk.house.gov/DischargePetition/${id}`, `petition ${id}`, { timeout: 30_000 }));
      if (!sig) throw new Error('the petition page had no signature table (has the page changed?)');
      return new Response(JSON.stringify({ at: Date.now(), id, count: sig.count, last: sig.last, signers: sig.signers, rows: sig.rows }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' },
      });
    } catch (e) {
      return new Response(JSON.stringify({ error: e.message }), { status: 502, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }
  });
}

// The Calendar of Motions to Discharge Committees and how many legislative days each motion has been on it, from the House Calendars (GPO). The legislative
// day is the number on the Calendar's front page for a sitting day (lib/house-calendar.js), so the days a motion has waited are the difference between the
// newest published day's number and the number on the day the motion was entered. A motion on the calendar for seven legislative days can be announced by a
// signer (Rule XV clause 2(c)(1)). Its OWN request, not part of /api/discharge-petitions, so that route's subrequests stay under the limit.
async function houseCalendarPage(date, part) {
  const pkg = `CCAL-${CURRENT_CONGRESS}hcal-${date}`;
  const url = `https://www.govinfo.gov/content/pkg/${pkg}/html/${pkg}-pt${part}.htm`;
  const r = await fetch(url, { headers: BOT_HEADERS, signal: AbortSignal.timeout(12_000) });
  if (r.status >= 500) throw new Error(`house calendar: HTTP ${r.status}`);
  // a day with no package answers with an HTML error page, so only a page that parses is a calendar
  return r.ok && /html/i.test(r.headers.get('Content-Type') || '') ? await r.text() : null;
}
async function handleDischargeCalendar(env) {
  const ymd = getTodayDateET();
  return kvCache(env, `discharge-calendar-v1-${ymd}`, 900, async () => {
    try {
      // the newest sitting day with a published Calendar, looking back up to a week from today
      let latest = null;
      for (let back = 0; back < 8 && !latest; back++) {
        const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8) - back));
        const date = d.toISOString().slice(0, 10);
        const page = await houseCalendarPage(date, 0);
        const cal = page && globalThis.HouseCalendar.parse(page);
        if (cal) latest = { date, legislativeDay: cal.legislativeDay };
      }
      if (!latest) throw new Error('no House Calendar found for the last week');
      const part6 = await houseCalendarPage(latest.date, 6);
      const pending = globalThis.DischargeCalendar.parse(part6);
      if (!pending) throw new Error('the Discharge Calendar page was not the calendar (has it changed?)');
      const days = {};
      for (const date of [...new Set(pending.map((m) => m.entered))].slice(0, 4)) {
        if (date === latest.date) { days[date] = latest.legislativeDay; continue; }
        const page = await houseCalendarPage(date, 0);
        const parsed = page && globalThis.HouseCalendar.parse(page);
        days[date] = parsed ? parsed.legislativeDay : null;
      }
      return new Response(JSON.stringify({
        at: Date.now(), date: latest.date, legislativeDay: latest.legislativeDay,
        pending: pending.map((m) => ({ ...m, enteredLegislativeDay: days[m.entered] ?? null, elapsed: days[m.entered] != null ? latest.legislativeDay - days[m.entered] : null })),
        table: globalThis.DischargeCalendar.table(part6),
        source: `https://www.govinfo.gov/content/pkg/CCAL-${CURRENT_CONGRESS}hcal-${latest.date}/html/CCAL-${CURRENT_CONGRESS}hcal-${latest.date}-pt6.htm`,
      }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=900' } });
    } catch (e) {
      return new Response(JSON.stringify({ error: e.message }), { status: 502, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }
  });
}

// Privileged resolutions a Member has given notice of in the last ten days, read from the Clerk's floor record (lib/privileged-notices.js). Past days come from
// handleProceedings, which keeps each (a past day never changes) in the key the time machine uses already; today is read straight from the Clerk and kept in
// memory only, so a live floor does not write to KV on every action.
async function handlePrivilegedResolutions(env) {
  const ymd = getTodayDateET();
  return kvCache(env, `privileged-resolutions-v1-${ymd}`, 60, async () => {
    const days = [];
    await Promise.all(Array.from({ length: 10 }, (_, back) => back).map(async (back) => {
      const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8) - back));
      const iso = d.toISOString().slice(0, 10);
      const clerk = `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
      try {
        if (back === 0) {
          const r = await fetch(`https://clerk.house.gov/FloorSummary/ViewFloorActions?date=${encodeURIComponent(clerk)}`, { signal: AbortSignal.timeout(10_000), headers: BOT_HEADERS });
          if (r.ok) days.push({ date: iso, items: parseViewFloorActionsHtml(await r.text()).items });
        } else {
          const r = await handleProceedings(new Request(`https://internal/api/proceedings?date=${encodeURIComponent(clerk)}`), env);
          if (r.ok) days.push({ date: iso, items: (await r.json()).items || [] });
        }
      } catch { /* a day that cannot be read is a day not counted */ }
    }));
    return new Response(JSON.stringify({ at: Date.now(), notices: globalThis.PrivilegedNotices.build(days), source: 'https://clerk.house.gov/FloorSummary' }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' },
    });
  }, 0);
}

// The twelve regular appropriations bills of the fiscal year and how far each has got (lib/appropriations.js), read from each bill's own Congress.gov record and
// actions. THE BILLS ARE FOUND, not listed: each subcommittee's bill is an ORIGINAL MEASURE the House Appropriations Committee reports, and Congress.gov's list
// of the committee's bills (/committee/house/hsap00/bills; no titles in it, oldest first, `fromDateTime` narrows it by update date) marks exactly those with
// relationshipType "Reported Original Measure". Their records give the titles, which say the fiscal year and the subcommittee; the newest fiscal year with at
// least six subcommittees is the set (so FY2028 takes over when its bills are reported, in the spring, in the 120th Congress). If that finds nothing the FY2027
// last list discovery found (kept in KV) is used and `listSource` says so; `discovery` says what the lookup saw. A bill Congress.gov does not know is listed at stage 0 with
// `known: false`, never dropped, so a wrong number shows rather than hides. Requests: the list (1 or 2), the records of the original measures of the last
// fourteen months or so (about 12 to 26), then the chosen bills' actions (12).
async function handleAppropriationsBase(env) {
  return kvCache(env, `appropriations-v13-${CURRENT_CONGRESS}`, 1800, async () => {
    if (!_congressApiKey) throw new Error('appropriations: no Congress.gov key configured');
    const AP = globalThis.Appropriations;
    const call = async (url) => {
      const r = await cgFetch(`${url}${url.includes('?') ? '&' : '?'}format=json&api_key=${_congressApiKey}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(9000) });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      return r.ok ? r.json() : null;
    };
    const discovery = { listed: 0, originals: 0, records: 0 };
    const records = {};   // `${congress}-${number}` -> the bill record, kept for the chosen set
    let found = null;
    const committeeItems = [];   // every bill the House Appropriations Committee list returned, kept for the pending-resolution check below
    try {
      const since = new Date(Date.now() - 430 * 86400000).toISOString().slice(0, 19) + 'Z';
      const originals = [];
      let next = `https://api.congress.gov/v3/committee/house/hsap00/bills?limit=250&fromDateTime=${since}`;
      for (let page = 0; next && page < 3; page++) {
        const json = await call(next.replace(/[?&](format|api_key)=[^&]*/g, ''));
        if (!json) break;
        const got = AP.itemsOf(json);
        discovery.listed += got.length;
        committeeItems.push(...got);
        originals.push(...got.filter((i) => String(i.type).toUpperCase() === 'HR' && /original measure/i.test(i.relationshipType || '') && [CURRENT_CONGRESS, CURRENT_CONGRESS - 1].includes(Number(i.congress))));
        next = json.pagination?.next || null;
      }
      discovery.originals = originals.length;
      // newest first, and not more than 26: two sets of twelve and a stray
      originals.sort((a, b) => String(b.actionDate).localeCompare(String(a.actionDate)));
      const titled = await Promise.all(originals.slice(0, 26).map(async (i) => {
        const rec = await call(`https://api.congress.gov/v3/bill/${i.congress}/hr/${i.number}`);
        if (rec?.bill) records[`${i.congress}-${i.number}`] = rec.bill;
        return { congress: i.congress, type: 'HR', number: i.number, title: rec?.bill?.title || '', updateDate: i.updateDate };
      }));
      discovery.records = Object.keys(records).length;
      found = AP.discover(titled);
    } catch (e) { discovery.error = e.message; console.warn(`[house-floor] appropriations discovery: ${e.message}`); }
    // The set is kept in KV whenever discovery finds one, and the last kept set stands in when it finds nothing: nothing is typed into the code.
    const LAST_SET = 'appropriations-last-set-v1';
    if (found && env?.HLS_CACHE) {
      const text = JSON.stringify(found);
      try { if ((await env.HLS_CACHE.get(LAST_SET)) !== text) await env.HLS_CACHE.put(LAST_SET, text); } catch {}
    }
    let kept = null;
    if (!found && env?.HLS_CACHE) { try { kept = JSON.parse(await env.HLS_CACHE.get(LAST_SET)); } catch {} }
    const set0 = found || kept || { fiscalYear: null, bills: [] };
    // bills the owner attached to a subcommittee by hand (the admin page) take that subcommittee's place; the answer is dropped when one is attached or cleared
    const set = { ...set0, bills: AP.applyAttached(set0.bills, await loadAppropriationsAttached(env), CURRENT_CONGRESS) };
    const bills = await Promise.all(set.bills.map(async (b) => {
      const congress = found ? (b.congress || CURRENT_CONGRESS) : CURRENT_CONGRESS;
      const base = `https://api.congress.gov/v3/bill/${congress}/hr/${b.number}`;
      const [bill, actions] = await Promise.all([
        records[`${congress}-${b.number}`] ? Promise.resolve(records[`${congress}-${b.number}`]) : call(base).then((r) => r?.bill),
        call(`${base}/actions?limit=250`),
      ]);
      const s = AP.stage(actions?.actions, bill?.laws, bill?.committeeReports);
      return {
        id: `H.R. ${b.number}`, short: b.short, name: b.name, attached: !!b.attached, known: !!bill, title: bill?.title || null,
        url: `https://www.congress.gov/bill/${congress}th-congress/house-bill/${b.number}`,
        ...s, latestAction: bill?.latestAction?.text || null, latestActionDate: bill?.latestAction?.actionDate || null,
      };
    }));
    // How long the government is funded: section 106 of the year's continuing resolution (lib/funding-deadline.js). A law's text never changes, so the date read from
    // it is kept by law number; the list of laws is one call. Anything that fails leaves `funding` null and the panel without the line.
    let funding = null, fundingChecked = false, fundingYearNow = null;
    // The funding lookup is an extra on the panel, so it gets a fixed budget: whatever it has not found by then is left out (the last kept reading stands in) and the panel loads
    // without it, rather than waiting on a slow Congress.gov through dozens of calls in a row.
    const fundingBudgetEnd = Date.now() + 15000;
    const inBudget = () => Date.now() < fundingBudgetEnd;
    try {
      const FD = globalThis.FundingDeadline;
      // Congress.gov cuts a big laws answer off part way (about 24 KB), so the list is read 25 at a time, stopping once the year's resolution is found
      const td0 = getTodayDateET();
      const wantFy = FD.fiscalYear(`${td0.slice(0, 4)}-${td0.slice(4, 6)}-${td0.slice(6, 8)}`);
      let laws = { bills: [] };
      for (let offset = 0; offset < 500 && inBudget(); offset += 25) {
        const page = await call(`https://api.congress.gov/v3/law/${CURRENT_CONGRESS}?limit=25&offset=${offset}`);
        if (!page || !Array.isArray(page.bills)) { laws = null; break; }
        laws.bills.push(...page.bills);
        if (FD.pick(laws.bills, wantFy) || page.bills.length < 25) break;
      }
      // the year running TODAY, not the list's year: the list moves on to next year's bills in spring while this year is still on its resolution
      const td = getTodayDateET();
      const fundingFy = FD.fiscalYear(`${td.slice(0, 4)}-${td.slice(4, 6)}-${td.slice(6, 8)}`);
      fundingYearNow = fundingFy;
      const cr = FD.pick(laws?.bills, fundingFy);
      // the law list was read and holds no resolution for the year: "none", which the panel may say (a list that could not be read, or a resolution whose text could not, is not that)
      fundingChecked = !!(laws && Array.isArray(laws.bills)) && !cr;
      // The text of an enacted resolution -> { through, textUrl, expires }, kept by key (a law's text never changes).
      const readCr = async (type, number, key) => {
        let got = null;
        try { got = JSON.parse((env?.HLS_CACHE && await env.HLS_CACHE.get(key)) || 'null'); } catch { got = null; }
        if (got) return got;
        const tv = await call(`https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/${type}/${number}/text?limit=10`);
        // the enrolled text once it is printed; until then (a resolution just presented to the President) the newest engrossed amendment, which is the text both chambers agreed to
        const versions = tv?.textVersions || [];
        const best = versions.find((v) => /enrolled/i.test(v.type)) || versions.filter((v) => /engrossed amendment/i.test(v.type)).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
        const file = ((best || {}).formats || []).find((f) => /formatted text/i.test(f.type))?.url || '';
        const pkg = (file.match(/(BILLS-[A-Za-z0-9]+)\.htm$/) || [])[1];
        if (!pkg) return null;
        const textUrl = `https://www.govinfo.gov/content/pkg/${pkg}/html/${pkg}.htm`;
        const crText = await fetchSource(textUrl, 'continuing resolution text');
        const through = FD.parse(crText);
        if (!through) return null;
        got = { through, textUrl, expires: FD.expires(crText, through) };
        if (env?.HLS_CACHE) { try { await env.HLS_CACHE.put(key, JSON.stringify(got), { expirationTtl: KV_STORAGE_TTL }); } catch { /* read again */ } }
        return got;
      };
      if (cr) {
        const lawNumber = cr.laws[0].number, type = String(cr.type).toLowerCase();
        const got = await readCr(type, cr.number, `funding-deadline-v2-${lawNumber}`);
        if (got) funding = { ...got, fiscalYear: fundingFy, law: lawNumber, bill: `${String(cr.type).toUpperCase()}. ${cr.number}`.replace(/^HR\./, 'H.R.').replace(/^HJRES\./, 'H.J.Res.'), title: cr.title, url: FD.billUrl(cr.type, cr.number, CURRENT_CONGRESS), enacted: cr.latestAction?.actionDate || null };
      }
      // Congress.gov's list of laws trails the signing (a resolution signed on the last day may not be in it for a day or more), and the resolution in it has by then ended. So once the
      // date read has passed (or none was read), look at the bills updated since for a newer continuing resolution that became law, and read its text the same way.
      const tdIso = `${td.slice(0, 4)}-${td.slice(4, 6)}-${td.slice(6, 8)}`;
      {   // always: a resolution signed before the old date runs out replaces it too
        try {
          const since = new Date(Date.parse((funding ? funding.through : `${fundingFy - 1}-10-01`) + 'T00:00:00Z') - 3 * 86400000).toISOString().slice(0, 19) + 'Z';
          // the bills updated since, newest first, 250 a page, until one qualifies (a busy week is a thousand bills: a resolution acted on a day ago is well down the list)
          const recent = { bills: [] };
          // four pages at a time (they are independent), stopping once one qualifies, the list ends, or the budget is spent
          for (let page = 0, found = false, ended = false; page < 8 && !found && !ended && inBudget(); page += 4) {
            const rs = await Promise.all([0, 1, 2, 3].map((n) => call(`https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}?fromDateTime=${since}&sort=updateDate+desc&limit=250&offset=${(page + n) * 250}`).catch(() => null)));
            for (const r of rs) {
              if (!r || !Array.isArray(r.bills)) { ended = true; break; }
              recent.bills.push(...r.bills);
              if (r.bills.length < 250) { ended = true; break; }
            }
            found = !!FD.pickPending(recent.bills, fundingFy, funding && funding.through);
          }
          // the recently updated bills are too many to page through (a resolution acted on a day ago falls outside the first 50), so the vehicle is also looked for among the House
          // Appropriations Committee's own bills updated since: the resolution passed as an amendment to one of them
          const cand = committeeItems.filter((i) => String(i.type).toUpperCase() === 'HR' && Number(i.congress) === CURRENT_CONGRESS && String(i.updateDate || '') >= since)
            .sort((a, b) => String(b.updateDate).localeCompare(String(a.updateDate))).slice(0, 8);
          const viaCommittee = (await Promise.all(cand.map(async (i) => {
            const rec = await call(`https://api.congress.gov/v3/bill/${i.congress}/hr/${i.number}`);
            return rec?.bill ? { type: 'HR', number: String(i.number), title: rec.bill.title || '', latestAction: rec.bill.latestAction } : null;
          }))).filter(Boolean);
          const newer = FD.pickPending([...(recent?.bills || []), ...viaCommittee], fundingFy, funding && funding.through);
          // what the check saw, so a missed resolution can be told from the API's own answer
          discovery.fundingPending = { since, recent: Array.isArray(recent?.bills) ? recent.bills.length : null, viaCommittee: viaCommittee.map((b) => `${b.number}: ${(b.latestAction || {}).text || ''}`.slice(0, 80)), picked: newer ? `${newer.type} ${newer.number}` : null, read: null };
          if (newer) {
            const got = await readCr(String(newer.type).toLowerCase(), newer.number, `funding-deadline-v2-${String(newer.type).toLowerCase()}${newer.number}`);
            discovery.fundingPending.read = got ? got.through : null;
            if (got && (!funding || got.through > funding.through)) {
              funding = { ...got, fiscalYear: fundingFy, law: '', bill: `${String(newer.type).toUpperCase()}. ${newer.number}`.replace(/^HR\./, 'H.R.').replace(/^HJRES\./, 'H.J.Res.'), title: newer.title, url: FD.billUrl(newer.type, newer.number, CURRENT_CONGRESS), enacted: newer.latestAction?.actionDate || null };
              fundingChecked = false;
            }
          }
        } catch (e) { discovery.fundingPendingError = e.message; }
      }
    } catch (e) { discovery.fundingError = e.message; console.warn(`[house-floor] funding deadline: ${e.message}`); }
    // a lookup that failed keeps the last funding read from a law's text (stored) rather than dropping the band
    try {
      const FDk = globalThis.FundingDeadline, KEEP = 'funding-last-v1';
      let kept = null;
      try { kept = JSON.parse((env?.HLS_CACHE && await env.HLS_CACHE.get(KEEP)) || 'null'); } catch { kept = null; }
      const k = FDk.keep(funding, fundingChecked, kept, fundingYearNow);
      // stored only when read from a law's own text, and only if later than what is stored
      if (funding && funding.through && !k.stale && env?.HLS_CACHE && !(kept && kept.through >= funding.through)) { try { await env.HLS_CACHE.put(KEEP, JSON.stringify(funding)); } catch { /* next time */ } }
      if (k.stale) discovery.fundingStale = true;
      funding = k.funding;
    } catch { /* leave as read */ }
    return new Response(JSON.stringify({ at: Date.now(), fiscalYear: set.fiscalYear, listSource: found ? 'Congress.gov committee bills (reported original measures)' : kept ? 'the last list discovery found (discovery found nothing this time)' : 'none (discovery found nothing and none is kept)', discovery, funding, fundingChecked, fundingYear: fundingYearNow, stages: AP.STAGES, bills }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=900' },
    });
  });
}

// The panel's answer with the stages set by hand on the admin page applied (lib/appropriations.js `applyOverrides`). The overrides are applied HERE, after the kept answer, so a change
// shows at the next load without waiting out the half hour the Congress.gov reading is kept. KV holds a small map under one key (written only when one is set or cleared).
const APPROPS_OVERRIDES_KEY = 'approps-overrides-v1';
async function loadAppropriationsOverrides(env) {
  const mem = _mGet(APPROPS_OVERRIDES_KEY);
  if (mem) return JSON.parse(mem);
  let map = {};
  try { const raw = env?.HLS_CACHE ? await env.HLS_CACHE.get(APPROPS_OVERRIDES_KEY) : null; if (raw) map = JSON.parse(raw); } catch { /* none kept */ }
  if (!map || typeof map !== 'object' || Array.isArray(map)) map = {};
  _mSet(APPROPS_OVERRIDES_KEY, JSON.stringify(map), 30_000);
  return map;
}
// The date the government is funded through, when the one read from the continuing resolution is wrong or missing: { through: 'YYYY-MM-DD', at }. Applied in handleAppropriations, like the stages.
const APPROPS_FUNDING_KEY = 'approps-funding-v1';
async function loadAppropriationsFunding(env) {
  const mem = _mGet(APPROPS_FUNDING_KEY);
  if (mem) return JSON.parse(mem);
  let o = null;
  try { const raw = env?.HLS_CACHE ? await env.HLS_CACHE.get(APPROPS_FUNDING_KEY) : null; if (raw) o = JSON.parse(raw); } catch { /* none kept */ }
  if (!o || typeof o.through !== 'string') o = {};
  _mSet(APPROPS_FUNDING_KEY, JSON.stringify(o), 30_000);
  return o;
}
const APPROPS_ATTACHED_KEY = 'approps-attached-v1';
async function loadAppropriationsAttached(env) {
  const mem = _mGet(APPROPS_ATTACHED_KEY);
  if (mem) return JSON.parse(mem);
  let map = {};
  try { const raw = env?.HLS_CACHE ? await env.HLS_CACHE.get(APPROPS_ATTACHED_KEY) : null; if (raw) map = JSON.parse(raw); } catch { /* none kept */ }
  if (!map || typeof map !== 'object' || Array.isArray(map)) map = {};
  _mSet(APPROPS_ATTACHED_KEY, JSON.stringify(map), 30_000);
  return map;
}
async function handleAppropriations(env) {
  const res = await handleAppropriationsBase(env);
  if (!res.ok) return res;
  try {
    const data = await res.clone().json();
    data.bills = globalThis.Appropriations.applyOverrides(data.bills, await loadAppropriationsOverrides(env));
    const hand = await loadAppropriationsFunding(env);
    // the date typed on /admin wins until Auto clears it (lib/funding-deadline.js withHand); the date read from the law rides along as `auto` so /admin can show both
    data.funding = globalThis.FundingDeadline.withHand(data.funding, hand, { fiscalYear: data.fundingYear || data.fiscalYear, law: '', bill: '', title: 'Date set by hand' });
    return new Response(JSON.stringify(data), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=120' } });
  } catch { return res; }
}
// GET lists the stages and the attached bills; POST { action: 'set', id, stage } or { action: 'clear', id } changes a stage, { action: 'attach', short, id } or { action: 'unattach', short } a subcommittee's bill.
// Admin only, like the schedule route (same tokens, same 404 for a stranger).
async function handleAppropriationsOverrides(request, env) {
  if (!scheduleAuthorized(request, env)) return notFound(request);
  const headers = { ...corsForRequest(request), 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const say = (status, obj) => new Response(JSON.stringify(obj), { status, headers });
  if (!env?.HLS_CACHE) return say(500, { error: 'no KV' });
  // read strictly: a KV that cannot be read is not an empty map (a save would erase the others)
  const readMap = async (key) => { const raw = await env.HLS_CACHE.get(key); const m = raw ? JSON.parse(raw) : {}; if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('not a map'); return m; };
  let map, attached;
  try { map = await readMap(APPROPS_OVERRIDES_KEY); attached = await readMap(APPROPS_ATTACHED_KEY); } catch { return say(503, { error: 'The saved settings could not be read just now. Nothing was changed.' }); }
  const fundingHand = await loadAppropriationsFunding(env);
  if (request.method === 'GET') return say(200, { overrides: map, attached, funding: fundingHand.through ? fundingHand : null });
  let body; try { body = await request.json(); } catch { return say(400, { error: 'send JSON' }); }
  const AP = globalThis.Appropriations;
  if (body && (body.action === 'funding-set' || body.action === 'funding-clear')) {
    const through = String(body.through || '');
    if (body.action === 'funding-set' && (!/^\d{4}-\d{2}-\d{2}$/.test(through) || Number.isNaN(Date.parse(through + 'T12:00:00Z')))) return say(400, { error: 'the date must be YYYY-MM-DD' });
    const value = body.action === 'funding-set' ? { through, at: new Date().toISOString().slice(0, 10) } : {};
    try { await env.HLS_CACHE.put(APPROPS_FUNDING_KEY, JSON.stringify(value)); } catch { return say(503, { error: 'The date could not be saved just now. Nothing was changed.' }); }
    _mSet(APPROPS_FUNDING_KEY, JSON.stringify(value), 30_000);
    return say(200, { overrides: map, attached, funding: value.through ? value : null });
  }
  const today = new Date().toISOString().slice(0, 10);
  if (body && (body.action === 'attach' || body.action === 'unattach')) {
    const { short, number, clear, error } = AP.cleanAttach(body);
    if (error) return say(400, { error });
    if (clear) delete attached[short]; else attached[short] = { number, at: today, congress: CURRENT_CONGRESS };
    try { await env.HLS_CACHE.put(APPROPS_ATTACHED_KEY, JSON.stringify(attached)); } catch { return say(503, { error: 'The bill could not be attached just now. Nothing was changed.' }); }
    _mSet(APPROPS_ATTACHED_KEY, JSON.stringify(attached), 30_000);
    // the kept answer holds the old list of bills: drop it so the next load reads the new one
    const k = `appropriations-v13-${CURRENT_CONGRESS}`;
    _mem.delete(k); try { await env.HLS_CACHE.delete(k); } catch { /* it expires */ }
    return say(200, { overrides: map, attached });
  }
  const { id, stage, clear, error } = AP.cleanOverride(body);
  if (error) return say(400, { error });
  if (clear) delete map[id]; else map[id] = { stage, at: today };
  try { await env.HLS_CACHE.put(APPROPS_OVERRIDES_KEY, JSON.stringify(map)); } catch { return say(503, { error: 'The stage could not be saved just now. Nothing was changed.' }); }
  _mSet(APPROPS_OVERRIDES_KEY, JSON.stringify(map), 30_000);
  return say(200, { overrides: map, attached });
}

// The appropriations markups of the House committee and its subcommittees (subcommittee approval, committee approval), read off the Clerk's committee repository
// one day at a time (docs.house.gov ByDay), because nothing lists them: a meeting whose title names "Fiscal Year 2027 ... Bill" and whose committee is the
// Appropriations Committee or one of its subcommittees (lib/appropriations.js `isMarkup`), then its own page for the documents (the roll call votes, the report,
// the amendments). A day is a request, so a range is read in steps: 24 days a call, the last two days again every call (a meeting gets its documents a day
// later), up to 10 meeting pages, with what is found kept in KV between calls and the range read so far in `scannedFrom`..`scannedTo`; the client asks again
// until `complete`. Past days never change, so they are never read twice.
async function handleApproMarkups(env, url) {
  const q = url.searchParams;
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  const day = (s) => (/^\d{4}-\d\d-\d\d$/.test(s || '') && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) ? s : null);
  const from = day(q.get('from')), to = day(q.get('to')), fy = /^\d{4}$/.test(q.get('fy') || '') ? q.get('fy') : null;
  if (!from || !to || !fy) return fail(400, 'from, to (YYYY-MM-DD) and fy (YYYY) are required');
  if (!boardYearOk(from.slice(0, 4)) || !boardYearOk(to.slice(0, 4)) || !boardYearOk(fy)) return fail(400, 'from, to and fy must be within 2019 and next year');
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const ms = (s) => Date.parse(s + 'T00:00:00Z');
  const todayMs = ms(`${getTodayDateET().slice(0, 4)}-${getTodayDateET().slice(4, 6)}-${getTodayDateET().slice(6, 8)}`);
  if (ms(to) < ms(from) || ms(to) - ms(from) > 400 * 86400000 || ms(to) > todayMs + 30 * 86400000) return fail(400, 'a range of at most 400 days, ending within 30 days of today');
  return kvCache(edgeEnv(env), `approps-markups-v1-${fy}-${from}-${to}`, 30, async () => {
    const AP = globalThis.Appropriations, CM = globalThis.CommitteeMeetings;
    const key = `approps-markups-state-v1-${fy}`;
    let st = null;
    let raw0 = ''; try { raw0 = (env?.HLS_CACHE && await env.HLS_CACHE.get(key)) || ''; st = JSON.parse(raw0 || 'null'); } catch { st = null; }
    // what has been read is one run of days; start again if the wanted range does not touch it
    if (!st || ms(st.scannedTo) < ms(from) - 86400000 || ms(st.scannedFrom) > ms(to) + 86400000) st = { scannedFrom: iso(ms(from)), scannedTo: iso(ms(from) - 86400000), events: [], docs: {} };
    // the last two days, and the days ahead, are still moving (a meeting gets its documents a day later, a new one is scheduled): read again every call
    const settled = iso(todayMs - 3 * 86400000);
    st.events = st.events.filter((e) => e.date <= settled);
    if (st.scannedTo > settled) st.scannedTo = settled;
    const end = iso(Math.min(ms(to), todayMs + 7 * 86400000));
    const todo = [];
    for (let d = ms(st.scannedTo) + 86400000; d <= ms(end) && todo.length < 24; d += 86400000) todo.push(iso(d));
    for (let d = ms(st.scannedFrom) - 86400000; d >= ms(from) && todo.length < 24; d -= 86400000) todo.push(iso(d));
    const read = new Set();
    for (let i = 0; i < todo.length; i += 8) {
      await Promise.all(todo.slice(i, i + 8).map(async (date) => {
        try {
          const id = `${date.slice(5, 7)}${date.slice(8, 10)}${date.slice(0, 4)}`;
          const page = CM.parseDay(await fetchSource(`https://docs.house.gov/Committee/Calendar/ByDay.aspx?DayID=${id}`, `committee day ${date}`));
          if (!page) throw new Error('not the calendar');
          for (const e of page.events) {
            if (!AP.isMarkup(e.title) || !new RegExp(`Fiscal Year ${fy}`).test(e.title)) continue;
            st.events.push({ id: e.id, date, kind: AP.markupKind(e.committee), shorts: AP.shortNames(e.title), title: e.title, committee: e.committee, url: e.url });
          }
          read.add(date);
        } catch { /* that day is read again next call, and the run stops short of it */ }
      }));
    }
    // the run of days read grows only through days actually read, in both directions
    for (let d = ms(st.scannedTo) + 86400000; read.has(iso(d)); d += 86400000) st.scannedTo = iso(d);
    for (let d = ms(st.scannedFrom) - 86400000; read.has(iso(d)); d -= 86400000) st.scannedFrom = iso(d);
    const failures = todo.filter((d) => !read.has(d));
    // documents of the meetings found, ten pages a call
    const need = st.events.filter((e) => !st.docs[e.id]).slice(0, 10);
    await Promise.all(need.map(async (e) => {
      try {
        const ev = CM.parseEvent(await fetchSource(e.url, `committee meeting ${e.id}`));
        if (!ev) return;
        const items = [...ev.sections.flatMap((s) => s.items)];
        const pick = (re) => (items.find((i) => re.test(i.title)) || {}).url || null;
        // the committee comes from the meeting's own page, which is right where the day table is not
        const mine = /appropriations/i.test(ev.committee);
        st.docs[e.id] = { markup: /^Markup of/i.test(ev.title) && mine, kind: AP.markupKind(ev.committee), committee: ev.committee, votes: pick(/roll call votes/i), report: pick(/\bReport\b/), amendments: pick(/amendments/i), text: pick(/Full Committee Mark|Subcommittee Mark|Bill/) };
      } catch { /* asked again next call */ }
    }));
    st.events = st.events.filter((e) => !(st.docs[e.id] && st.docs[e.id].markup === false));
    { const out = JSON.stringify(st); if (env?.HLS_CACHE && out !== raw0) { try { await env.HLS_CACHE.put(key, out, { expirationTtl: KV_STORAGE_TTL }); } catch { /* read again */ } } }   // unchanged state is not written back: a poll that learned nothing costs no KV write
    const events = st.events.filter((e) => e.date >= from && e.date <= to).sort((a, b) => a.date.localeCompare(b.date)).map((e) => ({ ...e, kind: (st.docs[e.id] && st.docs[e.id].kind) || e.kind, committee: (st.docs[e.id] && st.docs[e.id].committee) || e.committee, docs: st.docs[e.id] || null }));
    return new Response(JSON.stringify({
      at: Date.now(), fiscalYear: Number(fy), from, to, scannedFrom: st.scannedFrom, scannedTo: st.scannedTo,
      complete: ms(st.scannedFrom) <= ms(from) && ms(st.scannedTo) >= Math.min(ms(to), ms(settled)) && failures.length === 0,
      events,
    }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=120' } });
  });
}

// MINIBUSES AND OMNIBUSES: a regular bill's text is often enacted (or passed) inside another bill, which then never gets a law of its own number, so the panel
// would show it stuck at committee for ever. This finds the packages for the fiscal year (enacted laws whose titles say appropriations, and recent House and Senate
// bills that could be packages: lib/appropriations.js packageLike) and reads each one's latest text at govinfo for its division headings (Appropriations.divisions),
// which name the subcommittees' bills it carries. A package's stage is its own (law, passed the Senate, passed the House). What was read is kept in KV by bill and
// text version, so a text is read once; a bill with no text printed yet is not kept and is asked again. Its own route and budget: the appropriations route is
// near the subrequest limit already. Checked against eleven enacted packages from the 116th to the 119th Congress (test/appropriations-packages.test.js).
async function handleApproPackages(env, url) {
  const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  const fy = /^\d{4}$/.test(url.searchParams.get('fy') || '') ? url.searchParams.get('fy') : null;
  if (!fy) return fail(400, 'fy (YYYY) is required');
  if (!_congressApiKey) return fail(503, 'appropriations packages: no Congress.gov key configured');
  return kvCache(env, `approps-packages-v1-${CURRENT_CONGRESS}-${fy}`, 1800, async () => {
    const AP = globalThis.Appropriations;
    const fyRe = new RegExp(`\\b${fy}\\b`);
    const typeName = { HR: 'H.R.', S: 'S.', HJRES: 'H.J.Res.', SJRES: 'S.J.Res.' };
    try {
      const [laws, hr, sen] = await Promise.all([
        congressCall(`https://api.congress.gov/v3/law/${CURRENT_CONGRESS}?limit=250`),
        congressCall(`https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/hr?limit=250&sort=updateDate+desc`),
        congressCall(`https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/s?limit=250&sort=updateDate+desc`),
      ]);
      const seen = new Set(), cands = [];
      const push = (b, enacted) => {
        const id = `${b.type}${b.number}`;
        if (seen.has(id)) return;
        seen.add(id);
        cands.push({ id, type: String(b.type).toLowerCase(), number: b.number, label: `${typeName[b.type] || b.type} ${b.number}`, title: b.title, enacted, law: enacted ? (b.laws || [])[0]?.number : null, v: b.updateDateIncludingText || b.updateDate, latestAction: b.latestAction });
      };
      for (const b of laws?.bills || []) if (/appropriations/i.test(b.title) && fyRe.test(b.title) && (b.laws || []).length) push(b, true);
      for (const b of [...(hr?.bills || []), ...(sen?.bills || [])]) if (AP.packageLike(b.title) && fyRe.test(b.title) && !/supplemental/i.test(b.title)) push(b, false);
      const use = [...cands.filter((c) => c.enacted), ...cands.filter((c) => !c.enacted)].slice(0, 10);
      const key = `approps-packages-state-v1-${fy}`;
      let st = {};
      try { st = JSON.parse((env?.HLS_CACHE && await env.HLS_CACHE.get(key)) || '{}'); } catch { st = {}; }
      let changed = false;
      const packages = (await Promise.all(use.map(async (c) => {
        const sk = `${c.id}:${c.v}`;
        if (!Array.isArray(st[sk])) {
          const tv = await congressCall(`https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/${c.type}/${c.number}/text?limit=10`);
          const file = (((tv?.textVersions || [])[0] || {}).formats || []).find((f) => /formatted text/i.test(f.type))?.url || '';
          const pkg = (file.match(/(BILLS-[A-Za-z0-9]+)\.htm$/) || [])[1];
          if (!pkg) return null;   // no text printed yet: asked again next time
          st[sk] = AP.divisions(await fetchSource(`https://www.govinfo.gov/content/pkg/${pkg}/html/${pkg}.htm`, `package text ${c.label}`, { timeout: 30_000 }), fy);
          changed = true;
        }
        const shorts = st[sk];
        if (!shorts.length) return null;
        // the package's own actions give its House and Senate passage steps (an enacted one too: its law is already known, but the House vote before it is a step of every bill it carries)
        let stage = 5, milestones = [];
        const acts = await congressCall(`https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/${c.type}/${c.number}/actions?limit=250`);
        const s = AP.stage(acts?.actions, [], []);
        milestones = s.milestones || [];
        if (!c.enacted) stage = s.stage;
        return { id: c.label, law: c.law, enacted: c.enacted, stage, title: c.title, shorts, latestAction: c.latestAction?.text || null, latestActionDate: c.latestAction?.actionDate || null, milestones };
      }))).filter(Boolean);
      if (changed && env?.HLS_CACHE) { try { await env.HLS_CACHE.put(key, JSON.stringify(st), { expirationTtl: KV_STORAGE_TTL }); } catch { /* read again */ } }
      return new Response(JSON.stringify({ at: Date.now(), fiscalYear: Number(fy), candidates: use.length, packages }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=900' } });
    } catch (e) { return fail(502, e.message); }
  });
}

async function handleCongressIndex() {
  try {
    // The Clerk's old index page (evs/<year>/index.asp) is gone; lib/clerk-votes.js reads the
    // listing that replaced it. Nothing found is an error, not a null latest roll: the board
    // would show an old vote as the last one.
    // The last roll call there is: this year's, or, before this year's first vote (the new Congress has not voted yet), last year's.
    let year = Number(getTodayDateET().slice(0, 4));
    let htmlText = await fetchRSSFeed(globalThis.ClerkVotes.listUrl(year));
    let rollNumbers = globalThis.ClerkVotes.parseRolls(htmlText, year);
    if (!rollNumbers.length) {
      year -= 1;
      htmlText = await fetchRSSFeed(globalThis.ClerkVotes.listUrl(year));
      rollNumbers = globalThis.ClerkVotes.parseRolls(htmlText, year);
    }
    if (!rollNumbers.length) throw new Error('the Clerk vote listing had no roll calls for ' + year + ' or the year before (has the page changed?)');

    // Get the most recent roll number
    const latestRoll = rollNumbers.length > 0 ? rollNumbers[0] : null;
    
    return new Response(JSON.stringify({ 
      htmlData: htmlText,
      rollNumbers: rollNumbers,
      latestRollNumber: latestRoll ? latestRoll.rollNumber : null,
      year
    }), {
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=300' // 5 minutes
      }
    });
  } catch (error) {
    return new Response(JSON.stringify({ 
      error: `Failed to fetch congress index: ${error.message}` 
    }), {
      status: 500,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json', 'Cache-Control': 'no-store'
      }
    });
  }
}


async function handleRollCall(rollNumber, year) {
  try {
    const currentYear = /^20\d\d$/.test(year || '') ? year : getTodayDateET().slice(0, 4);   // an earlier year for the time machine; the year in New York (UTC turns over at 7 PM EST on 31 December, when the Clerk's 2027 file for roll 383 does not exist)
    const rollUrl = `https://clerk.house.gov/evs/${currentYear}/roll${rollNumber}.xml`;
    const xmlText = await fetchRSSFeed(rollUrl);
    // The Clerk answers a missing roll with a 200 and an "Error sanitizing file" stub. That is not a vote: say so, so no board reads it as a roll where nobody was missing.
    if (!/<rollcall-vote/.test(xmlText) || !/<recorded-vote>/.test(xmlText)) throw new Error('the Clerk has no roll call file there yet');

    return new Response(xmlText, {
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/xml',
        'Cache-Control': 'public, max-age=300' // 5 minutes
      }
    });
  } catch (error) {
    return new Response(JSON.stringify({ 
      error: `Failed to fetch roll call ${rollNumber}: ${error.message}` 
    }), {
      status: 500,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json', 'Cache-Control': 'no-store'
      }
    });
  }
}

// ── Roll Call Log ─────────────────────────────────────────────────────────────
// Stores per-roll vote counts from DomeWatch as they stream in.
// Key: roll-log-YYYYMMDD  Value: { entries: [ {roll, bill, question, dem, rep, totals, updatedAt}, ... ] }

function rollLogKey() {
  return `roll-log-${getTodayDateET()}`;
}

async function handleRollLogGet(env) {
  if (!env?.HLS_CACHE) return new Response(JSON.stringify({ entries: [] }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  try {
    // In-memory cache; avoid KV reads for burst traffic within same isolate
    const MEM_KEY = 'roll-log-assembled';
    const cached = _mGet(MEM_KEY);
    if (cached) return new Response(cached, { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

    // Read today + up to 6 prior days; covers a full work week so vote series
    // absences remain visible over the weekend for Thursday/Friday votes.
    const allEntries = [];
    const seen = new Set();
    const nowET = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
    for (let d = 0; d < 7; d++) {
      const dt = new Date(nowET);
      dt.setDate(dt.getDate() - d);
      const key = `roll-log-${dt.getFullYear()}${String(dt.getMonth()+1).padStart(2,'0')}${String(dt.getDate()).padStart(2,'0')}`;
      const data = await env.HLS_CACHE.get(key, 'json');
      if (data?.entries) {
        for (const e of data.entries) {
          if (!seen.has(e.roll)) { seen.add(e.roll); allEntries.push(e); }
        }
      }
    }
    allEntries.sort((a, b) => (a.roll || 0) - (b.roll || 0));
    const body = JSON.stringify({ entries: allEntries });
    _mSet(MEM_KEY, body, 30_000); // cache 30s; new votes update KV, isolate picks them up next miss
    return new Response(body, { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  } catch {
    return new Response(JSON.stringify({ entries: [] }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  }
}

// Bundles roll-log + whip-floor-updates + whip-notices-feed into one response;
// the client's cold-DO fallback (fires only when the DO's SSE cache was empty at
// connect time) used to be 3 separate REST calls; this collapses it to 1.
async function handleColdStartBundle(env) {
  const [rollLogResp, floorResp, noticesResp] = await Promise.all([
    handleRollLogGet(env),
    handleWhipFloorUpdates(env),
    handleWhipNoticesFeed(env),
  ]);
  const rollLog  = rollLogResp.ok  ? await rollLogResp.json()  : { entries: [] };
  const floor    = floorResp.ok    ? await floorResp.json()    : { items: [] };
  const notices  = noticesResp.ok  ? await noticesResp.json()  : { items: [] };
  return new Response(JSON.stringify({
    rollLog: rollLog.entries || [],
    whipFloor: floor.items || [],
    whipNotices: notices.items || [],
  }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
}


// ─────────────────────────────────────────────────────────────────────────────

// Check if an HLS manifest is live (no #EXT-X-ENDLIST) by probing a variant stream.
async function checkManifestLiveness(masterUrl) {
  try {
    const resp = await fetch(masterUrl, { signal: AbortSignal.timeout(4000) });
    if (!resp.ok) return null;
    const text = await resp.text();
    // Master playlist; find first variant and check it
    if (text.includes('#EXT-X-STREAM-INF')) {
      const variantLine = text.split('\n').find(l => l.trim() && !l.startsWith('#'));
      if (variantLine) {
        const variantUrl = variantLine.trim().startsWith('http')
          ? variantLine.trim()
          : new URL(variantLine.trim(), masterUrl).href;
        const vResp = await fetch(variantUrl, { signal: AbortSignal.timeout(4000) });
        if (!vResp.ok) return null;
        const vText = await vResp.text();
        return !vText.includes('#EXT-X-ENDLIST');
      }
    }
    return !text.includes('#EXT-X-ENDLIST');
  } catch { return null; }
}

// Extract the best HLS URL from a /broadcastevents response array.
// Prefers the "east" region; falls back to any HLS entry.
function extractHlsFromBroadcastEvents(data) {
  if (!Array.isArray(data) || !data[0]) return null;
  const event = data[0];
  const files = (event.asset || {}).files || [];
  const hlsFiles = files.filter(f => (f.type || '').toUpperCase() === 'HLS');
  if (!hlsFiles.length) return null;

  // Prefer east region; fall back to first available
  const preferred = hlsFiles.find(f => f.url && f.url.includes('/east/')) || hlsFiles[0];
  if (!preferred?.url) return null;

  // Strip the fragment (#s=... or #t=...); hls.js handles live edge itself
  const url = preferred.url.replace(/#.*$/, '');
  // isLiveBroadcast can be "True", "False", or null (null = stream just started, assume live)
  const liveFlagStr = String(event.isLiveBroadcast || '').toLowerCase();
  const isLiveByFlag = liveFlagStr === 'true' ? true : liveFlagStr === 'false' ? false : null;
  return { url, isLiveByFlag, assetName: (event.asset || {}).name || null };
}

// Format today's date as YYYYMMDD in Eastern Time (House operates on ET)
function getTodayDateET() {
  // Use the actual America/New_York timezone so EDT/EST transitions are handled correctly.
  const et = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const y = et.getFullYear();
  const m = String(et.getMonth() + 1).padStart(2, '0');
  const d = String(et.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

// ── House Calendar (GPO) ─────────────────────────────────────────────────────
//
// The front page of the House Calendars for a sitting day: the legislative day, when the House meets,
// morning-hour debate, and the orders agreed to (see lib/house-calendar.js). GPO publishes it for each
// day the House sits and nothing for a day it does not, so TODAY's is asked for and a day without one
// answers `calendar: null`; yesterday's is never shown as today's.
//
// A fetch that fails (a network error, a 5xx) THROWS, so kvCache does not hold it: caching a null for
// fifteen minutes because govinfo hiccupped would hide a calendar that exists.
async function handleHouseCalendar(env, dateParam) {
  const ymd = /^\d{4}-\d{2}-\d{2}$/.test(dateParam || '') ? String(dateParam).replace(/-/g, '') : getTodayDateET();   // ?date=YYYY-MM-DD: another day's Calendar (the Time Machine, and looking at a day with orders)
  const date = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
  return kvCache(env, `house-calendar-${CURRENT_CONGRESS}-${date}-v1`, 900, async () => {
    const pkg = `CCAL-${CURRENT_CONGRESS}hcal-${date}`;
    const url = `https://www.govinfo.gov/content/pkg/${pkg}/html/${pkg}-pt0.htm`;
    const r = await fetch(url, { headers: BOT_HEADERS, signal: AbortSignal.timeout(12_000) });
    if (r.status >= 500) throw new Error(`house calendar: HTTP ${r.status}`);
    // Not a calendar (no package that day: an error page, a redirect, a 404) is null, which is an answer.
    const calendar = r.ok && /html/i.test(r.headers.get('Content-Type') || '')
      ? globalThis.HouseCalendar.parse(await r.text()) : null;
    return new Response(JSON.stringify({ date, calendar, source: calendar ? url : null }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=900' },
    });
  });
}

// ── /api/special-rule?n=1656 ─────────────────────────────────────────────────
// What a special rule does, read from its text by lib/special-rule.js (patterns, no model) and put in the shape the page draws (lib/special-rule-model.js). The text is GovInfo's
// enrolled or reported print of the resolution (BILLS-119hres<N>rh | eh | ih), never anything but the House's own words. An extension is a chain across rules (a later rule changes an
// earlier one's dates, and Congress.gov does not link an old rule forward to the ones that amend it), so every rule of the Congress is read and kept together in KV
// (`special-rules-corpus-v1`: text by number, what became of each, and the list of rules found).
//
// Nothing here is typed in. The rules are DISCOVERED: Congress.gov's list of H.Res. is scanned for titles that begin "Providing for consideration" (a first pass over the whole list, a few
// pages a call, then only what changed since); a resolution still sitting in the Rules Committee with no report, or a discharge petition, is not a rule yet and is left out until its
// latest action says otherwise. What became of each is read from its actions (SpecialRule.outcome): the date it was agreed to, or that the vote on agreeing failed or it was laid on
// the table, in which case it starts and extends nothing. Nothing is typed in, not even as a fallback: while Congress.gov cannot be read the last list kept in KV is used (and with no key and nothing kept, there are no rules). A call reads at most SPECIAL_RULE_BATCH texts and SPECIAL_RULE_OUTCOMES outcomes (Worker subrequest budget) and says `complete: false` until all are in, so the page asks again.
const SPECIAL_RULE_BATCH = 14;
const SPECIAL_RULE_OUTCOMES = 10;
const SPECIAL_RULE_PAGES = 2;   // list pages a call

async function fetchSpecialRuleText(n) {
  for (const v of ['rh', 'eh', 'ih']) {   // reported, engrossed (agreed), introduced: the first print that exists
    const r = await fetch(`https://www.govinfo.gov/content/pkg/BILLS-${CURRENT_CONGRESS}hres${n}${v}/html/BILLS-${CURRENT_CONGRESS}hres${n}${v}.htm`, { headers: BOT_HEADERS, signal: AbortSignal.timeout(12_000) });
    if (r.status >= 500) throw new Error(`special rule ${n}: HTTP ${r.status}`);
    if (!r.ok || !/html/i.test(r.headers.get('Content-Type') || '')) continue;   // a 200 can be an HTML error page: the text must read as a resolution
    const body = globalThis.SpecialRule.body(await r.text());
    if (body) return body;
  }
  return null;
}

// what became of a resolution: { state: 'agreed', date } | 'failed' | 'tabled' | 'pending'. null when Congress.gov cannot be read (nothing is concluded from a failed call).
async function fetchSpecialRuleOutcome(n) {
  if (!_congressApiKey) return null;
  const r = await cgFetch(`https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/hres/${n}/actions?api_key=${_congressApiKey}&limit=250&format=json`, { headers: BOT_HEADERS, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) return null;
  return globalThis.SpecialRule.outcome((await r.json()).actions || []);
}

// A special rule's title; "Providing for consideration of…" is the House's own form (the 1,696 H.Res. of the 119th hold no other kind that is reported).
const isSpecialRuleTitle = (t) => /^providing for (the )?consideration of/i.test(String(t || ''));
// not a rule yet: never reported by the Rules Committee, or a discharge petition filed on it
const isUnreportedRule = (la) => /^referred to the house committee on rules|^motion to discharge committee filed/i.test(String(la || '').trim());
const congressStamp = (ms) => new Date(ms).toISOString().slice(0, 19) + 'Z';

// Walks Congress.gov's H.Res. list into state.found ({ number: latest action text }). state.scan: { offset, startedAt, done } for the first pass, then { at, inc } for the changes since.
async function discoverSpecialRules(state) {
  if (!_congressApiKey) return false;
  const sc = state.scan = state.scan || { offset: 0, startedAt: null, done: false, at: null, inc: 0, checked: 0, sweep: null };
  const now = Date.now();
  if (sc.done && now - sc.checked < 3 * 3600e3 && !sc.inc) return true;
  if (!sc.done && !sc.startedAt) sc.startedAt = now - 3600e3;
  const incremental = sc.done;
  if (incremental && !sc.inc) sc.sweep = now - 3600e3;   // a sweep for what changed since `at` starts here; `at` moves to this only when the sweep has read everything
  let ok = true;
  for (let i = 0; i < SPECIAL_RULE_PAGES; i++) {
    const off = incremental ? sc.inc : Math.max(0, sc.offset - 5);   // the first pass sorts oldest-update first and overlaps a little: a bill updated mid-pass moves
    const q = `https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/hres?api_key=${_congressApiKey}&limit=250&offset=${off}&sort=updateDate+asc&format=json` + (incremental ? `&fromDateTime=${congressStamp(sc.at)}` : '');
    const r = await cgFetch(q, { headers: BOT_HEADERS, signal: AbortSignal.timeout(12_000) });
    if (!r.ok) { ok = false; break; }
    const j = await r.json();
    const bills = j.bills || [];
    for (const b of bills) if (isSpecialRuleTitle(b.title)) state.found[b.number] = (b.latestAction && b.latestAction.text) || '';
    const count = (j.pagination && j.pagination.count) || 0;
    const next = off + bills.length;
    if (incremental) sc.inc = next >= count ? 0 : next; else sc.offset = next;
    if (next >= count || !bills.length) {
      if (incremental) { sc.at = sc.sweep; sc.inc = 0; } else { sc.done = true; sc.at = sc.startedAt; }
      sc.checked = now;
      break;
    }
  }
  return ok;
}

async function handleSpecialRule(env, nRaw) {
  const n = Number(nRaw);
  if (!Number.isInteger(n) || n < 1 || n > 99999) return new Response(JSON.stringify({ error: 'n must be a resolution number' }), { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  const today = getTodayDateET(); const iso = `${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6, 8)}`;
  return kvCache(env, `special-rule-${n}-${iso}-v3`, 600, async () => {
    const KEY = CURRENT_CONGRESS === 119 ? 'special-rules-corpus-v1' : `special-rules-corpus-v1-${CURRENT_CONGRESS}`;   // resolution numbers start over each Congress: H.Res. 5 of the 120th is not the 119th's
    const state = (env.HLS_CACHE && await env.HLS_CACHE.get(KEY, 'json')) || {};
    for (const k of ['bodies', 'agreed', 'none', 'found', 'notAdopted', 'tried']) state[k] = state[k] || {};
    const before = JSON.stringify(state);
    if (state.v !== 2) { state.agreed = {}; state.v = 2; }   // dates of the first version came from a typed list (and one of its rules had in fact failed): read again from the actions
    // the rules of the Congress, found on Congress.gov. Discovered rules are kept in KV, so a Congress.gov outage serves the last list.
    let discovered = false;
    try { discovered = await discoverSpecialRules(state); } catch (e) { console.warn('[special-rule] discover', e.message); }
    const found = Object.keys(state.found).map(Number).filter((x) => !isUnreportedRule(state.found[x]));
    const listed = found.sort((a, b) => b - a);   // newest first: a new rule matters before an old one
    const known = (x) => state.notAdopted[x];
    // the asked-for rule first, then the rest, SPECIAL_RULE_BATCH texts at most (a rule the House did not adopt is read only when it is the one asked for)
    const want = [n, ...listed].filter((x, i, a) => a.indexOf(x) === i && !state.bodies[x] && !(state.none[x] > Date.now() - 6 * 3600e3) && (x === n || !known(x)));
    const batch = want.slice(0, SPECIAL_RULE_BATCH);
    let askedFailed = null;
    for (let i = 0; i < batch.length; i += 5) {
      await Promise.all(batch.slice(i, i + 5).map(async (x) => {
        try { const b = await fetchSpecialRuleText(x); if (b) state.bodies[x] = b; else state.none[x] = Date.now(); } catch (e) { console.warn('[special-rule]', e.message); if (x === n) askedFailed = e; }
      }));
    }
    if (askedFailed && !state.bodies[n]) throw askedFailed;   // govinfo down: an error, not a held "no such rule"
    // what became of each: agreed (with its date), failed, laid on the table, or still pending (looked at again soon, since a rule is voted on the day it is reported)
    const needsOutcome = (x) => !state.agreed[x] && !state.notAdopted[x] && !(state.tried[x] > Date.now() - 20 * 60e3);
    const pendingList = [n, ...listed].filter((x, i, a) => a.indexOf(x) === i && state.bodies[x] && needsOutcome(x)).slice(0, SPECIAL_RULE_OUTCOMES);
    await Promise.all(pendingList.map(async (x) => {
      try {
        const o = await fetchSpecialRuleOutcome(x);
        if (!o) return;
        if (o.state === 'agreed') state.agreed[x] = o.date;
        else if (o.state === 'failed' || o.state === 'tabled') state.notAdopted[x] = o.state;
        else state.tried[x] = Date.now();
      } catch (e) { console.warn('[special-rule]', e.message); }
    }));
    const rules = {};
    for (const [k, b] of Object.entries(state.bodies)) {
      if (state.notAdopted[k] && Number(k) !== n) continue;   // a lost or tabled rule is no step in anyone's chain
      rules[k] = { parsed: globalThis.SpecialRule.parse(b), agreed: state.agreed[k] || null, notAdopted: state.notAdopted[k] || null };
    }
    if (env.HLS_CACHE && JSON.stringify(state) !== before) await env.HLS_CACHE.put(KEY, JSON.stringify(state));   // written only when it changed
    const settled = (x) => (state.bodies[x] || state.none[x]) && (!state.bodies[x] || !_congressApiKey || state.agreed[x] || state.notAdopted[x] || state.tried[x]);
    const complete = (discovered ? !!(state.scan && state.scan.done) : !_congressApiKey) && listed.every(settled);
    const model = rules[n] ? globalThis.SpecialRuleModel.build(rules, n, iso, globalThis.HouseRuleClauses) : null;
    return new Response(JSON.stringify({ n, model, complete, adopted: model ? !model.notAdopted : null, source: `https://www.govinfo.gov/app/details/BILLS-${CURRENT_CONGRESS}hres${n}`, today: iso }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${complete ? 600 : 20}` },
    });
  }, 600, { ttlOf: (body) => { try { return JSON.parse(body).complete ? 600 : 20; } catch { return 20; } } });
}

// ── /api/og/<bill>.png?w=YYYYMMDD&b=house|senate ─────────────────────────────────────────────────────────────
// The picture a shared bill link previews as (functions/_middleware.js names this as og:image). card.html draws the bill like the bill modal (no status, no latest action: a preview is made once,
// when a link is first shared); a browser opens it and a screenshot is kept in KV by bill and week (`w` is the Monday of the week, so a bill is drawn again at most weekly). Cloudflare's free
// Browser Rendering is 10 minutes a day, so EVERY failure (no binding, the allowance spent, no such bill, a slow page) answers with a redirect to the generic image, which a preview shows
// as it always did, and is remembered for a few minutes so a crawler cannot spend the allowance on a bill that cannot be drawn. Bills are checked to exist before a browser is opened.
const _ogInflight = new Map();
async function handleOgImage(env, slug, url) {
  const board = url.searchParams.get('b') === 'senate' ? 'senate' : 'house';
  const generic = `https://${board}-floor.evanhollander.org/${board}-social.webp`;
  // `why` is in a header so a failure can be read from outside (the Worker's log is not reachable from here)
  const fallback = (secs = 300, why = '') => new Response(null, { status: 302, headers: { ...CORS_HEADERS, Location: generic, 'Cache-Control': `public, max-age=${secs}`, ...(why ? { 'X-OG-Why': String(why).replace(/[^\x20-\x7e]/g, ' ').slice(0, 200) } : {}) } });
  if (!/^(hr|hres|hjres|hconres|s|sres|sjres|sconres)\d{1,5}$/.test(slug)) return fallback();
  // the week key: a date within a week either side of today, so nobody can fill KV with keys of their own
  const w = url.searchParams.get('w') || '';
  const nowMs = Date.now(), wMs = /^\d{8}$/.test(w) ? Date.UTC(+w.slice(0, 4), +w.slice(4, 6) - 1, +w.slice(6, 8)) : NaN;
  if (!(Math.abs(wMs - nowMs) < 9 * 86400_000)) return fallback();
  const key = `og-v1:${board}:${slug}:${w}`;
  const png = (body) => new Response(body, { headers: { ...CORS_HEADERS, 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' } });

  const mem = _mGet(key);
  if (mem === 'none') return fallback(300, 'recent failure, not retried yet');
  try {
    const stored = env?.HLS_CACHE ? await env.HLS_CACHE.get(key, 'arrayBuffer') : null;
    if (stored) return png(stored);
  } catch { /* draw it */ }
  if (!env?.BROWSER) return fallback(300, 'no BROWSER binding');

  const types = { hr: 'H.R.', hres: 'H.Res.', hjres: 'H.J.Res.', hconres: 'H.Con.Res.', s: 'S.', sres: 'S.Res.', sjres: 'S.J.Res.', sconres: 'S.Con.Res.' };
  const m = slug.match(/^([a-z]+)(\d+)$/);
  const draw = async () => {
    // the bill must exist (this answer is cached, and a crawler's made-up numbers cost a request, not a browser)
    // in-process: a Worker that fetches its own public address hangs until the timeout (the first version did, and every image fell back after 8 seconds)
    const r = await handleSenateBill(env, `${types[m[1]]} ${m[2]}`);
    const b = r.ok ? await r.json().catch(() => null) : null;
    if (!b || !b.title) return null;
    const puppeteer = (await import('@cloudflare/puppeteer')).default;
    const browser = await puppeteer.launch(env.BROWSER);
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1 });
      await page.goto(`https://${board}-floor.evanhollander.org/card?bill=${slug}&b=${board}`, { waitUntil: 'networkidle0', timeout: 20_000 });
      await page.waitForSelector('body[data-ready], body[data-failed]', { timeout: 15_000 });
      if (await page.evaluate(() => document.body.dataset.failed === '1')) return null;
      return await page.screenshot({ type: 'png' });
    } finally { await browser.close().catch(() => {}); }
  };
  try {
    let p = _ogInflight.get(key);
    if (!p) { p = draw(); _ogInflight.set(key, p); p.finally(() => _ogInflight.delete(key)).catch(() => {}); }
    const img = await p;
    if (!img) { _mSet(key, 'none', 10 * 60_000); return fallback(300, 'no bill, or the card page reported nothing to draw'); }
    try { if (env.HLS_CACHE) await env.HLS_CACHE.put(key, img, { expirationTtl: 21 * 86400 }); } catch { /* served anyway */ }
    return png(img);
  } catch (e) {
    console.warn('[og]', e && e.message);
    // the daily allowance answers 429; wait longer then
    _mSet(key, 'none', /429|limit|exceed/i.test(String(e && e.message)) ? 60 * 60_000 : 5 * 60_000);
    return fallback(300, `${e && e.name}: ${e && e.message}`);
  }
}

async function fetchBroadcastEvents(dateId) {
  const resp = await fetch(
    `https://liveproxy-azapp-prod-eastus2-003.azurewebsites.net/broadcastevents/${dateId}`,
    { headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(3000) }
  );
  if (!resp.ok) return null;
  const text = await resp.text();
  if (!text || !text.trim()) return null; // empty body before session starts
  try {
    const data = JSON.parse(text);
    // Both "[]" and {"responseCode":404,...} should return null
    if (!Array.isArray(data) || !data.length) return null;
    return data;
  } catch { return null; }
}

// ── /api/floor-speaker ────────────────────────────────────────────────────────
// The House caption feed labels every turn "UNIDENTIFIED SPEAKER:" and the floor
// camera has no chyron, so identity has to be reconstructed from the parliamentary
// ritual in the caption text. lib/floor-speaker.js does that; this handler just
// feeds it the three inputs and caches the result.
//
// Cached 15s in memory only. The caption blob is ~750KB four hours into a session
// and grows all day, and it is rewritten by the Clerk roughly every 15-30s, so a
// shorter TTL buys nothing and a KV write of that payload on every poll would be
// absurd. Nothing here is worth persisting: it is fully recomputable from the blob.
// Both regional mirrors, because they are written on offset schedules and either
// one can be the fresher. Sampled during a live session: central led east by 5-7s
// most of the time, but at 01:18:54 east was 63 SECONDS ahead; a full write cycle,
// since the Clerk only rewrites this blob every 70-78s. Taking whichever is newer
// is the one piece of that delay actually available to us.
function extractCaptionsUrls(data) {
  if (!Array.isArray(data) || !data[0]) return [];
  const files = (data[0].asset || {}).files || [];
  return files
    .filter(f => (f.type || '').toUpperCase() === 'WEBVTT' && f.url)
    .map(f => f.url.replace(/#.*$/, ''));
}

// Parsed caption state per asset URL, so a 304 can be answered without redoing
// the work. One entry; the asset URL changes once per legislative day.
const _captionParse = Object.create(null);

function captionAge(lastModified) {
  if (!lastModified) return null;
  const t = Date.parse(lastModified);
  if (!isFinite(t)) return null;
  return Math.max(0, Math.round((Date.now() - t) / 1000));
}

async function handleFloorSpeaker(request, env) {
  const url = new URL(request.url);
  const limit = Math.min(parseInt(url.searchParams.get('limit')) || 40, 400);
  const dateId = /^\d{8}$/.test(url.searchParams.get('date') || '') ? url.searchParams.get('date') : getTodayDateET();

  // The limit and the date change the BODY, so they have to be in the key. Keyed
  // on the bare string, a ?limit=1 poll from the PiP header poisoned the cache
  // for anything asking for a real timeline.
  const MEM_KEY = `floor-speaker:${dateId}:${limit}`;
  const memHit = _mGet(MEM_KEY);
  if (memHit) return new Response(memHit, { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3' } });

  const reply = (obj, ttlMs) => {
    const body = JSON.stringify(obj);
    if (ttlMs > 0) _mSet(MEM_KEY, body, ttlMs);
    return new Response(body, { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${Math.max(Math.round(ttlMs / 1000), 3)}` } });
  };

  try {
    let events = null;
    try { events = await fetchBroadcastEvents(dateId); } catch { /* not started yet */ }
    const captionsUrls = extractCaptionsUrls(events);
    const captionsUrl = captionsUrls[0] || null;
    if (!captionsUrl) {
      // Before the first gavel there is no asset at all. Cache the miss so we do
      // not hammer the broadcast API from every page load on a non-session day.
      return reply({ available: false, reason: 'no-broadcast', date: dateId, current: null, timeline: [] }, 60_000);
    }

    const isLive = String((events[0] || {}).isLiveBroadcast || '').toLowerCase() === 'true';

    // Conditional GET, so this can be polled hard without re-downloading 800KB or
    // re-parsing 12,000 cues every few seconds. The Clerk rewrites the caption blob
    // irregularly—gaps of 78s were measured during a live session—so almost
    // every poll is a 304 and the previous parse is still the freshest thing that
    // exists. Recomputing only on a genuine change is also what keeps this inside
    // the Workers CPU budget at a 3s cache.
    const cacheKey = (events[0].asset || {}).name || captionsUrl;
    const prior = _captionParse[cacheKey];

    const responses = await Promise.all(captionsUrls.map((u) =>
      fetch(u, {
        headers: prior?.etags?.[u] ? { 'If-None-Match': prior.etags[u] } : {},
        signal: AbortSignal.timeout(10000),
      }).catch(() => null)
    ));
    const memberResp = await handleMemberData(env);

    // Newest 200 wins. Everything 304 (or failed) means nothing has moved since the
    // last parse, which is then still the freshest text in existence.
    let best = null;
    for (let i = 0; i < responses.length; i++) {
      const r = responses[i];
      if (!r || !r.ok) continue;
      const lm = Date.parse(r.headers.get('last-modified') || '') || 0;
      if (!best || lm > best.lm) best = { resp: r, lm, url: captionsUrls[i] };
    }

    if (!best) {
      if (prior) return reply({ ...prior.payload, captionAgeSeconds: captionAge(prior.lastModified) }, 3_000);
      const failed = responses.find((r) => r && !r.ok);
      return reply({ available: false, reason: `captions-${failed ? failed.status : 'unreachable'}`, date: dateId, current: null, timeline: [] }, 20_000);
    }
    // A mirror that went stale relative to what we already parsed is not an update.
    if (prior && Date.parse(prior.lastModified || '') >= best.lm) {
      return reply({ ...prior.payload, captionAgeSeconds: captionAge(prior.lastModified) }, 3_000);
    }

    const vttResp = best.resp;
    const vttText = await vttResp.text();
    const memberJson = await memberResp.json();
    const roster = globalThis.HouseFloorSpeaker.buildRoster(memberJson.xmlData || '');
    if (!roster.length) return reply({ available: false, reason: 'no-roster', date: dateId, current: null, timeline: [] }, 20_000);

    const H = globalThis.HouseFloorSpeaker;
    const turns = H.splitTurns(H.parseCaptionCues(vttText));
    const resolved = H.resolveFloorSpeakers(turns, roster, { limit });

    const lastModified = vttResp.headers.get('last-modified') || null;
    const payload = {
      available: true,
      date: dateId,
      isLive,
      captionsUrl: best.url,
      lastModified,
      turns: turns.length,
      current: resolved.current,
      // 'in-session' | 'recess' | 'adjourned'. Taken from the Speaker's own words
      // in the captions, because the broadcast API is no help: isLiveBroadcast was
      // still "True" with an empty endDate long after the House had gavelled out.
      sessionState: resolved.sessionState,
      sessionUntil: resolved.sessionUntil,
      managers: resolved.managers,
      bindings: resolved.bindings,
      speechTurns: resolved.speechTurns,
      resolvedPct: resolved.speechTurns ? Math.round(resolved.resolvedTurns / resolved.speechTurns * 100) : null,
      timeline: resolved.timeline,
    };

    _captionParse[cacheKey] = {
      etags: { ...(prior?.etags || {}), [best.url]: vttResp.headers.get('etag') || null },
      lastModified,
      payload,
    };

    // How old the underlying caption text is, which is what actually governs how
    // far behind the picture this name can be. The page shows it once it gets
    // large enough to matter, because a stale name beside a live camera is the
    // failure a viewer notices and cannot otherwise explain.
    return reply({ ...payload, captionAgeSeconds: captionAge(lastModified) }, isLive ? 3_000 : 120_000);
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
  }
}

async function handleHlsUrl(env) {
  // In-memory cache only (no KV writes; this endpoint is called on every page load).
  const MEM_KEY = 'hls-url';
  const memHit = _mGet(MEM_KEY);
  if (memHit) return new Response(memHit, { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=20' } });

  const reply = (body, ttlMs, maxAge) => {
    if (ttlMs > 0) _mSet(MEM_KEY, body, ttlMs);
    return new Response(body, { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${maxAge}` } });
  };

  try {
    const todayId = getTodayDateET();

    // ── Try today's broadcast event ──────────────────────────────────────────
    let broadcastData = null;
    try { broadcastData = await fetchBroadcastEvents(todayId); } catch { /* timeout or error */ }

    if (broadcastData) {
      const result = extractHlsFromBroadcastEvents(broadcastData);
      if (result) {
        // If isLiveBroadcast flag is null, check the manifest directly
        let isLive = result.isLiveByFlag;
        if (isLive === null) isLive = await checkManifestLiveness(result.url) ?? false;

        // The board asks every twenty seconds while it is open, and the address changes a few times a day at most:
        // write only when it differs from the copy kept, so an open tab is reads and not a thousand writes a day.
        if (env?.HLS_CACHE && result.url !== _lastUrlKept) {
          try {
            if ((await env.HLS_CACHE.get('last_url')) !== result.url) {
              console.log(`[KV-WRITE] key=last_url`);
              await env.HLS_CACHE.put('last_url', result.url, { expirationTtl: 7 * 24 * 3600 });
            }
            _lastUrlKept = result.url;
          } catch (_) {}
        }
        return reply(JSON.stringify({ url: result.url, isLive }), 20_000, 20);
      }
    }

    // ── No data for today yet; check if the cached URL is actually live ────────
    if (env?.HLS_CACHE) {
      const cachedUrl = await env.HLS_CACHE.get('last_url');
      if (cachedUrl) {
        const isLive = await checkManifestLiveness(cachedUrl) ?? false;
        return reply(JSON.stringify({ url: cachedUrl, isLive }), isLive ? 10_000 : 60_000, isLive ? 10 : 60);
      }
    }

    // Nothing available; cache briefly so we don't hammer the broadcast API
    return reply(JSON.stringify({ url: null, isLive: false }), 15_000, 30);

  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
  }
}

// ── Senate floor video ───────────────────────────────────────────────────────
// senate.gov/isvp/stv.html (the Senate's own player) builds the live URL as
//
//   https://www-senate-gov-media-srs.akamaized.net/hls/live/{streamID}/{comm}/{filename}/master.m3u8
//
// with { streamID: 2096634, comm: 'stv' } hard-coded in its stream table, and
// the filename ("stv" + MMDDYY, one per calendar day) taken from
// /legislative/schedule/floor_schedule.json (convenedSessionStream), which is
// published the evening before. So the day's name is read from the schedule
// and, if that is unreadable, computed from the Eastern date.
//
// The playlist is #EXT-X-PLAYLIST-TYPE:EVENT: it 404s until the chamber goes
// live, grows from segment 1, and gets #EXT-X-ENDLIST when the day ends, so
// "does it resolve, and is there no ENDLIST" is the whole liveness test.
const SENATE_HLS_BASE = 'https://www-senate-gov-media-srs.akamaized.net/hls/live/2096634/stv/';

async function senateStvFilename() {
  try {
    const r = await fetch('https://www.senate.gov/legislative/schedule/floor_schedule.json',
      { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HouseMonitor/1.0)' }, signal: AbortSignal.timeout(4000) });
    if (r.ok) {
      const m = (await r.text()).match(/filename=(stv\d{6})/);
      if (m) return m[1];
    }
  } catch { /* fall through to the computed name */ }
  const d = getTodayDateET(); // YYYYMMDD
  return `stv${d.slice(4, 6)}${d.slice(6, 8)}${d.slice(2, 4)}`;
}

// ── Senate quorum call and roll call vote ────────────────────────────────────
//
// Kept here rather than in each browser: localStorage cannot serve a viewer who
// opens the page mid-call, because the caption window holds about three lines.
//
// The clerk is read by lib/senate-call.js, the same module the browser runs, so the Worker and a tab cannot disagree about what a caption means. What
// is kept here is one CALL -- a quorum call or a roll call vote -- not one set
// per stream, so a second call on the same day starts clean instead of merging.
//
// KV writes follow the House's rule (see setCachedBillEnrichment): hold the
// state in memory, and write only when the content changed. This used to put on
// every request, which is what burned through the free tier.
const _senateCallMem = new Map();
const SENATE_CALL_KV_REFRESH_MS = 5 * 60 * 1000;

// What counts as a change worth a KV write. lastAt and lastRoll move whenever
// the rolling caption window repeats a name, which is not news.
function senateCallSignature(call) {
  return JSON.stringify([call.callId, call.kind, call.names, call.votes, call.ended, call.speaker && call.speaker.label, call.question]);
}

// ── Senate desk map ──────────────────────────────────────────────────────────
//
// Real desk assignments, published by the Senate Curator alongside the chamber
// map. Not a decorative diagram: 100 seats, every one carrying a bioguide id,
// 53 R / 45 D / 2 I, 47 on the left and 53 on the right, which is the chamber.
//
//   xml/classes.xml  -> dated list, newest first, current one ends "present"
//     <dataRef>floorplans/119_2c_red.xml</dataRef>
//   xml/floorplans/119_2c_red.xml  -> sides > sections > rows > seats
//
// The path is "xml/" + dataRef. The dataRef alone 302s to a not-found page.
//
// Seats come back with their place in the chamber rather than coordinates:
// side (left is the Democratic side), section as an angular wedge, row as a
// ring, and order within the row. The front row carries no rownum -- those are
// the leaders' desks -- so it is numbered 1 here.
const SENATE_DESK_BASE = 'https://www.senate.gov/art-artifacts/decorative-art/furniture/senate-chamber-desks/xml/';

async function handleSenateDesks(env) {
  return kvCache(env, 'senate-desks-v1', 86_400, async () => {
    const UA = BOT_HEADERS;
    const get = (u) => fetchSource(u, 'desks', { xml: true });

    const SD = globalThis.SenateDesks;
    const plan = SD.pickPlan(await get(SENATE_DESK_BASE + 'classes.xml'));
    if (!plan) throw new Error('desks: no floorplan in classes.xml');
    const ref = plan.ref, range = plan.range;

    const seats = SD.parseSeats(await get(SENATE_DESK_BASE + ref));
    // Refused rather than half used: the page would draw a chamber with missing desks.
    if (!SD.valid(seats)) throw new Error(`desks: parsed ${seats.length} seats, which is not a chamber`);

    const sections = {};
    for (const s2 of seats) sections[s2.side] = Math.max(sections[s2.side] || 0, s2.section + 1);
    return new Response(JSON.stringify({
      plan: ref, dateRange: range, count: seats.length, sections, seats,
    }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' },
    });
  });
}

// The surnames the caption reader snaps garbled names to, from the Senate's own roster (kept in KV by handleSenateRoster, so a senate.gov outage keeps the last good list).
async function loadSenateSurnames(env) {
  try {
    const roster = await (await handleSenateRoster(env)).clone().json();
    globalThis.SenateCall.setRoster((roster.members || []).map((m) => m.last));
  } catch (e) { console.warn('[senate-call] roster', e.message); }
}

async function handleSenateQuorum(env) {
  const hdrs = { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=5' };
  const SC = globalThis.SenateCall;
  try {
    await loadSenateSurnames(env);
    const filename = await senateStvFilename();
    const master = `${SENATE_HLS_BASE}${filename}/master.m3u8`;

    // Scoped to the stream so a new day starts empty on its own; WITHIN the day
    // the call inside is replaced when the next one begins.
    const key = `senate-call-${filename}`;
    let state = _senateCallMem.get(key) || null;
    if (!state && env?.HLS_CACHE) {
      try { state = JSON.parse(await env.HLS_CACHE.get(key)); } catch {}
    }
    state = state || { call: SC.emptyCall(), lastSeg: null, updated: null, stored: null };
    // The floor modes (prayer, pledge, morning business, leader remarks, wrap-up), read
    // from the same caption segments as the call. State stored before they existed has none.
    const SM = globalThis.SenateModes;
    state.modes = state.modes || SM.empty();
    const sigOf = () => senateCallSignature(state.call) + JSON.stringify([state.modes.base, state.modes.leader, state.modes.day]);   // day carries the next sitting
    const startedWith = sigOf();
    const now = Date.now();
    state.call = SC.expire(state.call, now);
    state.modes = SM.settle(state.modes, now);

    const answer = (extra) => {
      const call = state.call;
      return new Response(JSON.stringify({
        stream: filename, call, summary: SC.summarize(call), updated: state.updated,
        mode: SM.current(state.modes, Date.now()),
        // The next sitting, as the majority leader read it in the wrap-up: the feed that names it publishes only after a sitting has ended.
        nextConvening: SM.next(state.modes, Date.now()),
        // The shape before the call was a thing, for a tab that has not reloaded.
        names: call.names, votes: call.votes, ...extra,
      }), { headers: hdrs });
    };

    // Tabs poll every few seconds; the stream moves in 12-second segments, so a pass inside
    // the last four seconds could only repeat the answer it already holds.
    if (state.polledAt && now - state.polledAt < 4_000) return answer({ live: true });

    const UA = BOT_HEADERS;
    const get = async (u) => {
      const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(10_000) });
      return r.ok ? r.text() : null;
    };

    // The stream carries a SEPARATE WebVTT subtitle playlist, not only embedded
    // CEA-608, so this is plain text over HTTP with no video decoding:
    //   master.m3u8 -> #EXT-X-MEDIA:TYPE=SUBTITLES,...,URI="master/text_1.m3u8"
    //   master/text_1.m3u8      -> rolling list of 12-second segments
    //   master/text_1_NNNNN.vtt -> WEBVTT
    // Read here rather than accepted from a browser: a POST of names would be an
    // unauthenticated write path for anyone who found it.
    const m3u = await get(master);
    const subUri = m3u && (m3u.match(/TYPE=SUBTITLES[^\n]*URI="([^"]+)"/) || [])[1];
    if (!subUri) return answer({ live: false, reason: 'no subtitle track' });
    const base = master.replace(/master\.m3u8$/, '');
    const list = await get(base + subUri);
    if (!list) return answer({ live: false, reason: 'no subtitle playlist' });

    const segs = list.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    // Only what has appeared since the last pass. On a cold start take the tail
    // rather than the whole window, so one request does not fetch sixty files.
    const from = state.lastSeg ? segs.indexOf(state.lastSeg) + 1 : Math.max(0, segs.length - 6);
    const fresh = from > 0 ? segs.slice(from) : segs.slice(Math.max(0, segs.length - 6));

    const dir = (base + subUri).replace(/[^/]+$/, '');
    // A segment is up to 12 seconds old by the time it is polled. Stamping what
    // it holds with the poll time would make this reader's call start, and its
    // speaker, look later than a tab that heard the same words live, so the
    // merge would prefer the older label. Backdated by about one segment.
    const heard = now - 12_000;
    let lastMember = state.call.speaker && state.call.speaker.label;
    for (const seg of fresh.slice(0, 12)) {
      const vtt = await get(dir + seg);
      if (!vtt) continue;
      const flat = SC.cueText(vtt);
      // Modes first: a leader's recognition starts the overlay, and the member label the
      // call latches from the same segment then says who it is.
      state.modes = SM.feed(state.modes, flat, heard);
      state.call = SC.feedVtt(state.call, vtt, heard);
      const sp = state.call.speaker;
      if (sp && sp.kind === 'member' && sp.label !== lastMember) state.modes = SM.speaker(state.modes, sp.label, heard);
      if (sp) lastMember = sp.label;
    }
    state.modes = SM.settle(state.modes, now);

    state.lastSeg = segs[segs.length - 1] || state.lastSeg;
    state.updated = new Date().toISOString();
    state.polledAt = now;
    _senateCallMem.set(key, state);

    if (env?.HLS_CACHE) {
      const changed = sigOf() !== startedWith;
      const stale = !state.stored || now - state.stored > SENATE_CALL_KV_REFRESH_MS;
      // The cursor moves every 12 seconds and is not worth a write on its own;
      // the periodic refresh keeps it from being lost for long. Two days: long
      // enough to survive a call, short enough that a stream id nobody asks for
      // again does not sit in KV forever.
      if (changed || stale) {
        state.stored = now;
        try { await env.HLS_CACHE.put(key, JSON.stringify(state), { expirationTtl: 172_800 }); } catch {}
      }
    }
    return answer({ live: true });
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }
}

async function handleSenateHlsUrl() {
  const MEM_KEY = 'senate-hls-url';
  const hdrs = (maxAge) => ({ ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${maxAge}` });
  const memHit = _mGet(MEM_KEY);
  if (memHit) return new Response(memHit, { headers: hdrs(20) });
  try {
    const filename = await senateStvFilename();
    const url = `${SENATE_HLS_BASE}${filename}/master.m3u8`;
    // null: the playlist does not exist yet (or the fetch failed) -- no session.
    const live = await checkManifestLiveness(url);
    const body = JSON.stringify(live === null ? { url: null, isLive: false } : { url, isLive: live });
    _mSet(MEM_KEY, body, live ? 20_000 : 60_000);
    return new Response(body, { headers: hdrs(live ? 20 : 60) });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
  }
}

// Build a roll-log entry from raw DomeWatch floor data (server-side equivalent of
// the client-side rollLogEntry() that was previously sent via POST).
function buildRollLogEntry(data) {
  const iv = v => Math.max(parseInt(v) || 0, 0);
  const vc = data.votes?.counts || data.voteCounts || {};
  const t = vc.totals || {};
  const d = vc.blue   || {};
  const r = vc.red    || {};
  const rc = data.roll_call || data.rollCall || {};
  // Independent counts derived from totals minus Dem minus Rep (DomeWatch has no separate ind field)
  const indNV = Math.max(iv(t.not_voting) - iv(d.not_voting) - iv(r.not_voting), 0);
  return {
    roll:     rc.number ?? null,
    bill:     rc.bill?.legisNum || rc.bill?.title || null,
    question: rc.question || null,
    totals: { yeas: iv(t.yeas), nays: iv(t.nays), present: iv(t.present), notVoting: iv(t.not_voting) },
    dem: { yeas: iv(d.yeas), nays: iv(d.nays), present: iv(d.present), notVoting: iv(d.not_voting) },
    rep: { yeas: iv(r.yeas), nays: iv(r.nays), present: iv(r.present), notVoting: iv(r.not_voting) },
    ind: { yeas: 0, nays: 0, present: 0, notVoting: indNV },
    updatedAt: new Date().toISOString(),
    // the last tally the 10-second poll saw while the vote was open: not the result (a vote frozen at 0:00 can still change before the Clerk closes the roll)
    provisional: true,
  };
}

// The Clerk's floor proceedings (the feed the page already polls every 5 seconds) state each recorded vote's tally within about a minute of the vote, in the middle of a series:
// "On passage Passed by the Yeas and Nays: 214 - 208 <a ... rollnumber=311>". That is the House's own count, so it decides a roll's Yeas, Nays and result; DomeWatch (a few seconds
// behind the chamber, and cut short when the clock hits 0:00) supplies the party splits and who has not voted. Rolls the feed has no tally for (a voice vote, an unfinished one) give none.
function parseProceedingsTallies(items) {
  const out = [];
  for (const it of items || []) {
    const text = String(it.description || it.title || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const roll = (text.match(/rollnumber=(\d+)/i) || text.match(/Roll no\.?\s*(\d+)/i) || [])[1];
    const tally = text.match(/(?:Yeas and Nays|recorded vote)[^:<]*:(?:\s*\([^)]*\):)?\s*(\d+)\s*-\s*(\d+)/i);
    if (!roll || !tally) continue;
    const res = (text.match(/\b(Passed|Agreed to|Failed|Rejected|Not agreed to|Disagreed to|Lost)\b/i) || [])[1] || null;
    out.push({ roll: String(Number(roll)), yeas: Number(tally[1]), nays: Number(tally[2]), result: res });
  }
  return out;
}
function withClerkTally(entry, t) {
  if (!entry || !t) return entry;
  return { ...entry, totals: { ...entry.totals, yeas: t.yeas, nays: t.nays }, dwTotals: entry.dwTotals || { yeas: entry.totals?.yeas ?? 0, nays: entry.totals?.nays ?? 0 }, result: t.result || entry.result || null, tallySource: 'clerk-proceedings', provisional: false, updatedAt: new Date().toISOString() };
}
// Put a roll's tally from the proceedings into the saved roll-log entry, if the entry is saved already (a roll still open, or not yet settled, takes it when it is saved).
async function patchRollLogEntry(t, env) {
  if (!env?.HLS_CACHE) return;
  try {
    const key = rollLogKey();
    const existing = await env.HLS_CACHE.get(key, 'json');
    const entries = existing?.entries || [];
    const idx = entries.findIndex(e => String(e.roll) === t.roll);
    if (idx < 0) return;
    const cur = entries[idx];
    if (cur.tallySource === 'clerk-proceedings' && cur.totals?.yeas === t.yeas && cur.totals?.nays === t.nays) return;
    entries[idx] = withClerkTally(cur, t);
    await env.HLS_CACHE.put(key, JSON.stringify({ entries }), { expirationTtl: 7 * 24 * 3600 });
    _mSet('roll-log-assembled', '', 0);
  } catch (e) { console.error('[roll-log] clerk tally patch failed:', e?.message || e); }
}

// Write a single roll-log entry to KV. Called exactly once per closed roll; see
// DomeWatchStreamCoordinator.trackRollLogTransition, which buffers the latest snapshot
// of the currently-active roll in memory on every 10s poll tick (no KV I/O at all) and
// only calls this once, on the tick where that roll is no longer active; instead of
// writing on every tally change throughout the vote, which is all that's needed since
// nothing reads the in-progress tally back out of KV while the roll is still active
// (getActiveRollNumber() client-side deliberately treats it as unresolved either way).
async function writeRollLogEntry(entry, env) {
  if (!env?.HLS_CACHE || !entry?.roll) return;
  try {
    const key = rollLogKey();
    const existing = await env.HLS_CACHE.get(key, 'json') || { entries: [] };
    const entries = existing.entries || [];
    const idx = entries.findIndex(e => e.roll === entry.roll);
    if (idx >= 0) entries[idx] = entry; else entries.push(entry);
    if (entries.length > 50) entries.splice(0, entries.length - 50);
    await env.HLS_CACHE.put(key, JSON.stringify({ entries }), { expirationTtl: 7 * 24 * 3600 });
    // Invalidate the assembled cache so next read picks up the new entry
    _mSet('roll-log-assembled', '', 0);
  } catch(e) { console.error('[roll-log] write failed:', e?.message || e); }
}

// ─── Plain-language answers for iOS Shortcuts ────────────────────────────────
// GET /api/ask/<question> returns ONE speakable sentence as text/plain, so a
// Shortcut can pipe "Get Contents of URL" straight into "Speak Text" with no
// parsing. Add ?format=json for the same answer plus the facts behind it.
//
// Deliberately plain text, not JSON, by default: Shortcuts' JSON handling is
// fiddly, and the whole point is to ask Siri a question and hear an answer.

const ASK_QUESTIONS = {
  'status':       'Is the House in session right now?',
  'current-vote': 'What is the House voting on?',
  'next-votes':   'When are the next votes?',
  'bills':        'What is on the floor this week?',
  'last-vote':    'How did the last vote go?',
  'timer':        'How long is left on the vote, and who has not voted?',
  'votes':        'List this week\'s measures with congress.gov links.',
};

// House business runs on Eastern time; every date phrase below is ET.
function etNow() {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
}
function etDateStr(d = etNow()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function speakDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const month = dt.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  return `${day}, ${month} ${d}`;
}
function daysBetween(aIso, bIso) {
  return Math.round((Date.parse(bIso + 'T00:00:00Z') - Date.parse(aIso + 'T00:00:00Z')) / 86400000);
}
function relativeDay(fromIso, toIso) {
  const n = daysBetween(fromIso, toIso);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  return `in ${n} days`;
}
// "3 minutes 34 seconds" reads better than "3:34" when spoken aloud.
function speakDuration(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60), rem = s % 60;
  const parts = [];
  if (m) parts.push(`${m} minute${m === 1 ? '' : 's'}`);
  if (rem) parts.push(`${rem} second${rem === 1 ? '' : 's'}`);
  return parts.join(' ') || 'less than a second';
}
// DomeWatch writes bill numbers unpunctuated ("H R 4795", "H RES 1499"). Restore
// the conventional punctuation so the sentence reads correctly on screen; Siri
// says the letters either way.
function speakBillId(raw) {
  if (!raw) return '';
  return String(raw).trim()
    .replace(/^H\s+J\s+RES\s+/i, 'H.J. Res. ')
    .replace(/^H\s+CON\s+RES\s+/i, 'H. Con. Res. ')
    .replace(/^H\s+RES\s+/i, 'H. Res. ')
    .replace(/^H\s+R\s+/i, 'H.R. ')
    .replace(/^S\s+J\s+RES\s+/i, 'S.J. Res. ')
    .replace(/^S\s+RES\s+/i, 'S. Res. ')
    .replace(/\s+/g, ' ');
}

// DomeWatch questions read "H R 4795 - On Passage": a measure and a motion.
function splitQuestion(question) {
  const m = String(question || '').match(/^(.*?)\s+-\s+(.*)$/);
  return m ? { measure: speakBillId(m[1]), motion: m[2].trim() }
           : { measure: speakBillId(question), motion: '' };
}

// DomeWatch leaves roll_call populated with the LAST roll indefinitely, so its
// presence never means "a vote is happening"; only the floor status does.
// Mirrors getActiveRollNumber() in app.js.
function isVotingNow(floor) {
  const v = (floor?.now?.value || '').toLowerCase();
  const t = (floor?.now?.text || '').toLowerCase();
  return v.includes('vote') || v.includes('voting') || t.includes('voting');
}

// ?demo=… returns a synthetic live vote so a Shortcut can be built and heard
// without waiting for the House to be in session. Two shapes, because the timer
// answer takes a different branch once the clock passes zero and both are worth
// hearing: demo=1 mid-vote, demo=overtime for a vote held open.
function demoFloor(kind) {
  const overtime = kind === 'overtime' || kind === '2';
  const secs = overtime ? 0 : 214;
  return {
    now: { text: 'Voting in progress', value: 'vote' },
    roll_call: {
      number: '296',
      question: 'H R 1501 - On Passage',
      bill: { id: '1501', number: '1501', title: 'Protecting Domestic Mining Act of 2025' },
    },
    // Backdate the timestamp so the overtime branch computes a real overrun.
    timer: {
      seconds_remaining: secs,
      timestamp: new Date(Date.now() - (overtime ? 125000 : 0)).toISOString(),
      value: overtime ? '0:00' : '3:34',
    },
    votes: { counts: { totals: {
      yeas: overtime ? '214' : '201',
      nays: overtime ? '211' : '180',
      present: '0',
      not_voting: overtime ? '8' : '52',
    } } },
    _demo: true,
  };
}

async function askFloor(env, demo) {
  if (demo) return demoFloor(demo);
  const r = await handleDomeWatchFloor(env);
  return r.ok ? await r.json() : null;
}

async function answerStatus(env, demo) {
  const floor = await askFloor(env, demo);
  if (!floor?.now) return { answer: 'I could not reach the House floor feed just now.' };
  const text = String(floor.now.text || '').trim();
  const answer = isVotingNow(floor)
    ? 'The House is voting right now.'
    : /adjourn/i.test(text) ? 'The House is adjourned.'
    : /recess/i.test(text)  ? 'The House is in recess.'
    : text ? `The House floor status is: ${text}.`
           : 'The House floor status is unavailable.';
  return { answer, status: text, voting: isVotingNow(floor) };
}

async function answerCurrentVote(env, demo) {
  const floor = await askFloor(env, demo);
  if (!floor) return { answer: 'I could not reach the House floor feed just now.' };
  if (!isVotingNow(floor)) {
    const s = await answerStatus(env, demo);
    return { answer: `No vote is in progress. ${s.answer}`, voting: false };
  }
  const rc = floor.roll_call || {};
  const { measure, motion } = splitQuestion(rc.question);
  const title = rc.bill?.title ? `, ${rc.bill.title}` : '';
  const what = measure ? `${measure}${title}` : 'a measure';
  const on = motion ? `; ${motion.toLowerCase()}` : '';
  const t = floor.votes?.counts?.totals || {};
  const tally = (t.yeas || t.nays) ? ` The tally is ${t.yeas || 0} yea to ${t.nays || 0} nay.` : '';
  const secs = Number(floor.timer?.seconds_remaining || 0);
  const left = secs > 0 ? ` ${speakDuration(secs)} left.` : '';
  return {
    answer: `The House is voting on ${what}${on}.${tally}${left}`.replace(/\s+/g, ' ').trim(),
    voting: true, roll: rc.number || null, question: rc.question || null,
    yeas: t.yeas || null, nays: t.nays || null, secondsRemaining: secs || null,
  };
}

async function answerLastVote(env, demo) {
  const floor = await askFloor(env, demo);
  const rc = floor?.roll_call;
  if (!rc?.number) return { answer: 'I do not have a recent roll call vote on record.' };
  const t = floor.votes?.counts?.totals || {};
  const yeas = Number(t.yeas || 0), nays = Number(t.nays || 0);
  const outcome = (yeas || nays)
    ? ` It ${yeas > nays ? 'passed' : 'failed'}, ${yeas} to ${nays}.` : '';
  const { measure, motion } = splitQuestion(rc.question);
  const title = rc.bill?.title ? `, ${rc.bill.title}` : '';
  const on = motion ? `; ${motion.toLowerCase()}` : '';
  const live = isVotingNow(floor) ? ' That vote is still open.' : '';
  return {
    answer: `The most recent roll call was number ${rc.number}, on ${measure || 'a measure'}${title}${on}.${outcome}${live}`.replace(/\s+/g, ' ').trim(),
    roll: rc.number, yeas: yeas || null, nays: nays || null,
  };
}

// The vote-series clock exists only in the Whip's prose; DomeWatch reports the
// running vote, and the House calendar only knows whole days. These are the
// shapes the Whip actually publishes:
//   "Next votes are expected at approximately 6:30 p.m. on Monday, September 14, 2026."
//   "At approximately 9:40 – 9:50 a.m., the House will take the following vote:"
//   "Next/Last votes predicted : at approximately 4:00 p.m."
// A day can hold several series, so the newest notice wins; and a time-of-day
// claim is only trusted from a notice published TODAY, or a stale "4:00 p.m."
// from last week would be read as this afternoon.
function whipVoteTiming(items) {
  if (!Array.isArray(items)) return null;
  const strip = h => decodeHtmlEntities(String(h || ''))
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  // "9:40–9:50 AM" and "6:30 PM" both (the owner's style guide), from the Whip's "9:40 – 9:50 a.m." with its stray spaces removed.
  const tidy = t => String(t).replace(/\s+/g, ' ')
    .replace(/\s*[–—-]\s*/g, '–')
    .replace(/([ap])\s*\.?\s*m\s*\.?/i, (_, ap) => `${ap.toUpperCase()}M`)
    .trim();
  const TIME = String.raw`\d{1,2}:\d{2}\s*(?:[–—-]\s*\d{1,2}:\d{2}\s*)?[ap]\s*\.?\s*m\s*\.?`;
  const today = etDateStr();

  const sorted = [...items].sort((a, b) =>
    String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));

  for (const it of sorted) {
    const body = strip(it.body);
    const day = String(it.publishedAt || '').slice(0, 10);

    // Carries its own date, so it stays trustworthy however old the notice is.
    let m = body.match(new RegExp(
      String.raw`next votes?\s+(?:are|is)\s+expected\s+at\s+approximately\s+(${TIME})` +
      // Capture the weekday too; "on Monday, September 14" reads better aloud
      // than "on September 14", and the Whip always writes it.
      String.raw`(?:\s*on\s+((?:[A-Za-z]+day,?\s+)?[A-Za-z]+\s+\d{1,2}),?\s*(\d{4})?)?`, 'i'));
    if (m) return { time: tidy(m[1]), dateText: m[2] || null, sameDay: !m[2], title: it.title || null };

    if (day && day !== today) continue;

    m = body.match(new RegExp(String.raw`at\s+approximately\s+(${TIME})\s*,?\s*the\s+House\s+will\s+take`, 'i'))
     || body.match(new RegExp(String.raw`next\s*/?\s*last\s+votes?\s+predicted\s*:?\s*at\s+approximately\s+(${TIME})`, 'i'));
    if (m) return { time: tidy(m[1]), dateText: null, sameDay: true, title: it.title || null };
  }
  return null;
}

async function answerNextVotes(env, demo) {
  const [floor, vdResp, whipResp] = await Promise.all([
    askFloor(env, demo), handleVotingDays(env), handleWhipFloorUpdates(env).catch(() => null),
  ]);
  if (isVotingNow(floor)) {
    return { answer: 'The House is voting right now.', voting: true };
  }

  // Prefer a published series time over the calendar's whole-day answer: on a
  // sitting day "the next votes are at approximately 4:00 p.m." is the question
  // being asked, and it is also the only thing that can answer it when the House
  // is between series on the same day.
  const whip = whipResp && whipResp.ok ? await whipResp.json().catch(() => null) : null;
  const timing = whipVoteTiming(whip?.items);
  if (timing) {
    const where = timing.dateText ? ` on ${timing.dateText}` : ' today';
    return {
      answer: `The next votes are expected at approximately ${timing.time}${where}.`,
      time: timing.time, date: timing.dateText, source: timing.title,
    };
  }
  if (!vdResp.ok) return { answer: 'I could not reach the House calendar just now.' };
  const { votingDays = [] } = await vdResp.json();

  // A date can carry several entries (a fly-in and a vote day share a date), and
  // a scheduled vote day can later be cancelled; so decide per date, and let a
  // cancellation on that date veto it.
  const byDate = new Map();
  for (const d of votingDays) {
    if (!byDate.has(d.date)) byDate.set(d.date, []);
    byDate.get(d.date).push(d.summary || '');
  }
  const today = etDateStr();
  // "Canceled Vote Day" contains both words, so a summary naming a vote day
  // without naming a cancellation is the whole test.
  const isVoteDay = (summaries) =>
    summaries.some(s => /vote day/i.test(s) && !/cancel/i.test(s));

  const upcoming = [...byDate.entries()]
    .filter(([date]) => date >= today)
    .sort((a, b) => a[0] < b[0] ? -1 : 1)
    .find(([, summaries]) => isVoteDay(summaries));

  if (!upcoming) return { answer: 'I do not see any scheduled vote days on the House calendar ahead.' };

  // A vote day the House has already adjourned out of is finished business.
  // Saying "votes are scheduled today" at 8pm, after everyone has flown home,
  // is the wrong answer to "when are the next votes"; roll forward instead.
  const doneForToday = upcoming[0] === today &&
    /adjourn/i.test(String(floor?.now?.text || '') + String(floor?.now?.value || ''));
  const next = doneForToday
    ? [...byDate.entries()].filter(([d]) => d > today).sort((a, b) => a[0] < b[0] ? -1 : 1).find(([, ss]) => isVoteDay(ss))
    : upcoming;

  if (!next) {
    return { answer: 'Votes have finished for today, and I do not see another vote day scheduled ahead.',
             date: null, finishedToday: true };
  }
  const [date] = next;
  const when = relativeDay(today, date);
  const lead = doneForToday ? 'Votes have finished for today. The next scheduled votes are' : 'The next scheduled votes are';
  const answer = date === today
    ? `Votes are scheduled today, ${speakDate(date)}.`
    : `${lead} ${when}, on ${speakDate(date)}.`;
  return { answer, date, daysAway: daysBetween(today, date), finishedToday: doneForToday };
}

async function answerTimer(env, demo) {
  const floor = await askFloor(env, demo);
  if (!floor) return { answer: 'I could not reach the House floor feed just now.' };
  if (!isVotingNow(floor)) {
    const s = await answerStatus(env, demo);
    return { answer: `No vote is in progress. ${s.answer}`, voting: false };
  }

  const t = floor.votes?.counts?.totals || {};
  // DomeWatch writes "" for fields it has no value for, and Number("") is 0;
  // so an empty not_voting would otherwise read as "every Member has voted"
  // when the truth is that we don't know. Blank must be null, not zero.
  const num = v => {
    const raw = String(v ?? '').trim();
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  };
  const yeas = num(t.yeas) ?? 0, nays = num(t.nays) ?? 0, present = num(t.present) ?? 0;
  const notVoting = num(t.not_voting);
  const cast = yeas + nays + present;

  // DomeWatch's not_voting counts down as Members vote, so during a live vote it
  // IS "yet to vote". Its sum with the cast votes is the voting membership that
  // day (435 minus vacancies), which is why it is not hardcoded here.
  const outstanding = notVoting;
  const chamber = outstanding !== null ? cast + outstanding : null;
  const whoLeft = outstanding === null
    ? ''
    : outstanding === 0
      ? ' Every Member has voted.'
      : ` ${outstanding} Member${outstanding === 1 ? ' has' : 's have'} not voted yet.`;

  // seconds_remaining is reported against timer.timestamp, so the clock expires
  // at timestamp + seconds_remaining. Votes are routinely held open past zero,
  // and DomeWatch floors seconds_remaining at 0 rather than going negative;
  // so overtime has to be derived, not read. Only meaningful while the vote is
  // open; against a finished vote the timestamp is stale and would report days.
  const secs = num(floor.timer?.seconds_remaining) ?? 0;
  const ts = Date.parse(floor.timer?.timestamp || '');
  let clock, overtimeSec = null;
  if (secs > 0) {
    clock = `${speakDuration(secs)} left on the clock.`;
  } else if (Number.isFinite(ts)) {
    overtimeSec = Math.max(0, Math.round((Date.now() - (ts + secs * 1000)) / 1000));
    clock = overtimeSec >= 30
      ? `The clock ran out about ${speakDuration(overtimeSec)} ago and the vote is still open.`
      : 'The clock has just run out and the vote is still open.';
  } else {
    clock = 'The clock has run out and the vote is still open.';
  }

  return {
    answer: `${clock}${whoLeft}`.replace(/\s+/g, ' ').trim(),
    voting: true,
    secondsRemaining: secs > 0 ? secs : 0,
    secondsOvertime: overtimeSec,
    yeas, nays, present,
    notVoting: outstanding,
    votesCast: cast,
    votingMembership: chamber,
  };
}

async function answerBills(request, env) {
  const r = await handleBills(new Request('https://internal/api/bills'), env);
  if (!r.ok) return { answer: 'I could not reach this week\'s floor schedule just now.' };
  const d = await r.json();
  const rule = d.ruleBills || [], susp = d.suspensionBills || [], mbc = d.mayBeConsideredBills || [];
  const all = [...rule, ...susp, ...mbc];
  if (!all.length) return { answer: 'Nothing is listed on the House floor schedule this week.' };
  const passed = all.filter(b => b.status === 'passed').length;
  const n = (c, s, p) => `${c} ${c === 1 ? s : p}`;
  const parts = [];
  if (rule.length) parts.push(`${n(rule.length, 'measure', 'measures')} under a rule`);
  if (susp.length) parts.push(`${n(susp.length, 'measure', 'measures')} under suspension`);
  if (mbc.length) parts.push(`${n(mbc.length, 'more', 'more')} that may be considered`);
  return {
    answer: `This week the House floor has ${parts.join(', ')}. ${passed} of the ${all.length} have passed so far.`,
    total: all.length, passed, underRule: rule.length, underSuspension: susp.length,
  };
}

// Congress.gov slugs differ from the short type codes used elsewhere.
const CONGRESS_GOV_SLUG = {
  hr: 'house-bill', s: 'senate-bill',
  hres: 'house-resolution', sres: 'senate-resolution',
  hjres: 'house-joint-resolution', sjres: 'senate-joint-resolution',
  hconres: 'house-concurrent-resolution', sconres: 'senate-concurrent-resolution',
};
function billIdToCongressGovUrl(billId) {
  const parsed = billIdToCongressType(billId);
  const slug = parsed && CONGRESS_GOV_SLUG[parsed.type];
  if (!slug) return null;
  return `https://www.congress.gov/bill/${CURRENT_CONGRESS}th-congress/${slug}/${parsed.number}`;
}

// The schedule feed only knows what the Clerk's proceedings text says, so a
// measure whose result arrived as a roll call sits on whatever intermediate
// status it last had ("Recorded vote requested - postponed") even though it
// passed. The website resolves this client-side in applyRollLogToBills(); these
// endpoints have to do the same or a Shortcut will contradict the site.
//
// Comparison is normalized: the roll-call question spells ids compactly
// ("H.Res. 1499") while the schedule spells them "H. Res. 1499"; the exact
// mismatch that made every resolution miss on the site.
async function applyRollLogToBillList(env, items) {
  let entries = [];
  try {
    const r = await handleRollLogGet(env);
    if (r.ok) {
      const d = await r.json();
      entries = Array.isArray(d) ? d : (d.rollLog || d.entries || []);
    }
  } catch { /* roll log is a bonus; the schedule status still stands */ }
  if (!entries.length) return items;

  const byBill = new Map();
  for (const e of entries) {
    const q = e.question || '';
    // Returns null for procedural motions and amendment votes, which name a bill
    // number without being a vote on the bill itself.
    const key = BillId.billIdFromRollCallQuestion(q);
    if (!key) continue;
    const yeas = Number(e.totals?.yeas || 0), nays = Number(e.totals?.nays || 0);
    if (!(yeas + nays)) continue;
    const required = /suspend/i.test(q) ? Math.ceil((yeas + nays) * 2 / 3) : Math.floor((yeas + nays) / 2) + 1;
    byBill.set(key, { passed: yeas >= required, yeas, nays, roll: e.roll });
  }

  for (const it of items) {
    if (TERMINAL_STATUSES.has(it.status)) continue;
    const hit = byBill.get(BillId.normalizeBillId(it.id));
    if (!hit) continue;
    it.status = hit.passed ? 'passed' : 'failed';
    it.action = `${hit.passed ? 'Passed' : 'Failed'} (Roll Call ${hit.roll}): ${hit.yeas}‒${hit.nays}`;
    // _head carries "id · short title" so the corrected row keeps its title.
    it.name = `${it._head || it.id}: ${it.action}`;
  }
  return items;
}

// A list a Shortcut can put straight into "Choose from List", where picking a row
// yields a congress.gov URL to open. Plain text stays readable for humans; the
// JSON form is the one Shortcuts actually consumes.
async function answerVotes(env) {
  const r = await handleBills(new Request('https://internal/api/bills'), env);
  if (!r.ok) return { answer: 'I could not reach this week\'s floor schedule just now.', items: [] };
  const d = await r.json();
  const groups = [
    ['under a rule', d.ruleBills || []],
    ['under suspension', d.suspensionBills || []],
    ['may be considered', d.mayBeConsideredBills || []],
  ];
  // The schedule often gives a long formal title with the real short title in
  // brackets; "To amend the Consolidated Appropriations Act, 2023 … [Northeast
  // Lobsterman Protection Act of 2026]". The bracketed name is the one worth
  // showing in a list.
  const shortTitle = (raw) => {
    let t = String(raw || '').replace(/\s+/g, ' ').trim();
    const bracketed = t.match(/\[([^\]]{4,})\]\s*$/);
    if (bracketed) t = bracketed[1].trim();
    t = t.replace(/,?\s*as amended$/i, '');
    if (t.length > 52) t = t.slice(0, 51).replace(/[\s,;:.\u2014-]+$/, '') + '…';
    return t;
  };

  // Pending business first: a measure still awaiting a vote is the reason to
  // open this list at all, and finished ones are reference.
  const rank = (status) => status === 'roll-call' ? 0 : status === 'scheduled' ? 1 : 2;

  const items = [];
  for (const [group, bills] of groups) {
    for (const b of bills) {
      // Unnumbered placeholders ("H. Res. ___ (H. Rept. 119-693)") have no
      // congress.gov page until the resolution is numbered on the floor.
      const url = billIdToCongressGovUrl(b.id);
      const status = b.status || 'scheduled';
      const action = b.latestAction || 'Scheduled';
      const title = shortTitle(b.title);
      items.push({
        id: b.id,
        title: b.title || '',
        group,
        status,
        action: b.latestAction || '',
        // What Shortcuts shows in the list, and what it opens.
        _head: `${b.id}${title ? ` · ${title}` : ''}`,
        name: `${b.id}${title ? ` · ${title}` : ''}: ${action}`,
        url,
        _rank: rank(status),
      });
    }
  }
  if (!items.length) return { answer: 'Nothing is listed on the House floor schedule this week.', items: [] };
  await applyRollLogToBillList(env, items);
  // Rank AFTER the roll log lands: it resolves measures that were still shown as
  // pending, and those belong at the bottom, not the top.
  for (const it of items) it._rank = rank(it.status);
  // Stable sort, so schedule order survives inside each band.
  items.sort((a, b) => a._rank - b._rank);
  for (const it of items) { delete it._rank; delete it._head; }
  const lines = items.map(i => `${i.id}: ${i.action || 'Scheduled'}${i.url ? `\n   ${i.url}` : ''}`);
  return {
    answer: `${items.length} measures on the floor this week:\n` + lines.join('\n'),
    count: items.length,
    items,
  };
}

async function handleAsk(request, env) {
  const url = new URL(request.url);
  // The API is mounted under /house-floor in production, so the raw pathname is
  // /house-floor/api/ask/<q>. handleRequest strips that prefix before routing;
  // strip it here too or every question looks unknown once deployed.
  const q = url.pathname
    .replace(/^\/house-floor/, '')
    .replace(/^\/api\/ask\/?/, '')
    .replace(/\/+$/, '');
  const cors = corsForRequest(request);
  const format = url.searchParams.get('format') || '';
  const asJson = format === 'json';
  // Shortcuts' "Choose from List" renders every dictionary row as the literal
  // word "Dictionary"; it can only label rows it is given as plain strings.
  // format=map therefore returns a FLAT object of "label" -> "url", which pairs
  // with Get Dictionary Value's "All Keys": choose from the keys (real labels),
  // then look the chosen key back up to get the URL.
  const asMap = format === 'map' || format === 'shortcuts';
  // Only an explicit ?demo= produces synthetic data, and the response is marked
  // with an X-Demo header so a Shortcut wired to it by accident is discoverable.
  const demo = url.searchParams.get('demo') || '';

  const send = (result, status = 200) => {
    let body, json = asJson;
    if (asMap) {
      // Later duplicates would silently overwrite earlier ones, so a repeated
      // label gets its id appended rather than vanishing from the list.
      const map = {};
      for (const it of result.items || []) {
        if (!it.url) continue;                       // nothing to open
        let label = it.name || it.id;
        if (map[label]) label = `${label} (${it.id})`;
        map[label] = it.url;
      }
      body = JSON.stringify(map, null, 1);
      json = true;
    } else if (asJson) {
      body = JSON.stringify({ question: q || 'index', ...(demo ? { demo: true } : {}), ...result }, null, 1);
    } else {
      body = result.answer;
    }
    return new Response(body + (json ? '\n' : ''), {
      status,
      headers: {
        ...cors,
        'Content-Type': json ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
        ...(demo ? { 'X-Demo': '1' } : {}),
        // Short cache: a Shortcut asked twice in a minute should not re-hit upstream,
        // but a live vote tally must not go stale either.
        'Cache-Control': demo ? 'no-store' : 'public, max-age=20',
      },
    });
  };

  try {
    switch (q) {
      case '':             return send({ answer:
        'Ask the House floor a question. Available:\n' +
        Object.entries(ASK_QUESTIONS).map(([k, v]) => `  /api/ask/${k}  — ${v}`).join('\n') +
        '\nAdd ?format=json for structured output, or ?format=map on /votes for a\n' +
        'label-to-URL object suited to Shortcuts\' Choose from List.\n' +
        'Add ?demo=1 (or ?demo=overtime) to hear a synthetic live vote when the\n' +
        'House is not sitting.', questions: ASK_QUESTIONS });
      case 'status':       return send(await answerStatus(env, demo));
      case 'current-vote': return send(await answerCurrentVote(env, demo));
      case 'last-vote':    return send(await answerLastVote(env, demo));
      case 'next-votes':   return send(await answerNextVotes(env, demo));
      case 'bills':        return send(await answerBills(request, env));
      case 'timer':        return send(await answerTimer(env, demo));
      case 'votes':        return send(await answerVotes(env));
      default:
        return send({ answer: `I do not know how to answer "${q}". Try /api/ask for the list.` }, 404);
    }
  } catch (err) {
    return send({ answer: 'Something went wrong answering that.', error: String(err && err.message || err) }, 500);
  }
}

async function handleDomeWatchFloor(env) {
  // kvTtl=0: skip KV writes entirely. SSE is the real-time channel; REST is a supplement.
  // Each PoP caches independently in memory (10s), avoiding cross-PoP KV write churn.
  return kvCache(env, 'domewatch-floor', 10, async () => {
    try {
      const response = await fetch(`${DOMEWATCH_CONFIG.baseUrl}/floor`, {
        headers: { 'X-API-Key': _domewatchApiKey, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      const data = await response.json();
      // Roll-log writes happen via the DO's own poll (DomeWatchStreamCoordinator.
      // trackRollLogTransition); that's the single, consistently-running 10s poll with
      // the in-memory state needed to write once per closed roll instead of on every
      // tally change. This REST path is just an occasional per-client fallback for fresh
      // display data when SSE goes stale, so it doesn't duplicate that write.
      return new Response(JSON.stringify(data), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=10' }
      });
    } catch (error) {
      return new Response(JSON.stringify({ error: `Failed to fetch DomeWatch floor data: ${error.message}` }), {
        status: 500,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }
  }, 0);
}

async function handleDomeWatchStream(request, env) {
  try {
    if (env && env.DOMEWATCH_STREAM_COORDINATOR) {
      const coordinator = await getStreamCoordinator(env);
      return await coordinator.fetch(request);
    }
    return await handleDomeWatchStreamFallback(request);
  } catch (error) {
    return await handleDomeWatchStreamFallback(request, error);
  }
}

async function handleDomeWatchStreamFallback(request, priorError = null) {
  if (!globalThis[STREAM_FALLBACK_KEY]) {
    globalThis[STREAM_FALLBACK_KEY] = {
      clients: new Set(),
      upstreamReader: null,
      upstreamConnected: false,
      upstreamReconnects: 0,
      lastEventAt: null,
      lastError: priorError ? priorError.message : null,
      encoder: new TextEncoder(),
      heartbeatInterval: null
    };
  }

  const relay = globalThis[STREAM_FALLBACK_KEY];

  const syncRelay = () => {
    relay.clientCount = relay.clients.size;
  };

  const broadcast = (chunk) => {
    const text = typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk);
    const encoded = relay.encoder.encode(text);
    for (const controller of [...relay.clients]) {
      try {
        controller.enqueue(encoded);
      } catch {
        relay.clients.delete(controller);
      }
    }
    syncRelay();
  };

  const startHeartbeat = () => {
    if (relay.heartbeatInterval) return;
    relay.heartbeatInterval = setInterval(() => {
      if (relay.clients.size === 0) {
        clearInterval(relay.heartbeatInterval);
        relay.heartbeatInterval = null;
        return;
      }
      broadcast(`: heartbeat\n\n`);
    }, 20000);
  };

  const ensureUpstream = async () => {
    if (relay.upstreamReader) return;
    relay.upstreamConnected = true;
    syncRelay();

    try {
      const response = await fetch(`${DOMEWATCH_CONFIG.baseUrl}/stream/votes/current`, {
        method: 'GET',
        headers: {
          'X-API-Key': _domewatchApiKey,
          'Accept': 'text/event-stream',
          'Cache-Control': 'no-cache'
        }
      });

      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const reader = response.body.getReader();
      relay.upstreamReader = reader;
      const decoder = new TextDecoder();

      const STALE_MS = 300_000; // 5 min; DomeWatch goes silent during recess; 45s caused ~1800 reconnects/day
      const readWithTimeout = () => Promise.race([
        reader.read(),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('SSE stale: no data for 45s')), STALE_MS)
        )
      ]);

      while (true) {
        const { value, done } = await readWithTimeout();
        if (done) break;
        relay.lastEventAt = new Date().toISOString();
        broadcast(decoder.decode(value, { stream: true }));
      }
    } catch (error) {
      relay.lastError = error.message;
      relay.upstreamReconnects += 1;
      relay.upstreamReader = null;
      relay.upstreamConnected = false;
      syncRelay();
      // Reconnect silently; do not broadcast errors to clients
      setTimeout(() => {
        relay.upstreamReader = null;
        ensureUpstream();
      }, 3000);
    }
  };

  let controllerRef = null;
  const readable = new ReadableStream({
    start: (controller) => {
      controllerRef = controller;
      relay.clients.add(controller);
      syncRelay();
      controller.enqueue(relay.encoder.encode(`event: connected\ndata: ${JSON.stringify({ ok: true, sourceOfTruth: 'worker-singleton-fallback', priorError: priorError?.message || null })}\n\n`));
      startHeartbeat();
      ensureUpstream();
    },
    cancel: () => {
      if (controllerRef) {
        relay.clients.delete(controllerRef);
        controllerRef = null;
        syncRelay();
      }
    }
  });

  request.signal?.addEventListener('abort', () => {
    if (controllerRef) {
      relay.clients.delete(controllerRef);
      controllerRef = null;
      syncRelay();
    }
  }, { once: true });

  return new Response(readable, {
    headers: {
      ...sseResponseInit().headers,
      'X-Source-Of-Truth': 'worker-singleton-fallback',
      'X-Connected-Clients': String(relay.clients.size),
      'X-Relay-Mode': 'fallback'
    }
  });
}


async function handleLastSessionDate(request) {
  try {
    const url = new URL(request.url);
    const fromDate = url.searchParams.get('before'); // mm/dd/yyyy of the current proceedings
    // Walk backwards from the day before the proceedings date
    const anchor = fromDate ? new Date(fromDate.replace(/(\d+)\/(\d+)\/(\d+)/, '$3-$1-$2')) : new Date();
    for (let i = 1; i <= 30; i++) {
      const d = new Date(anchor);
      d.setDate(anchor.getDate() - i);
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const yyyy = d.getFullYear();
      const dateStr = `${mm}/${dd}/${yyyy}`;
      const encoded = encodeURIComponent(dateStr);
      const res = await fetch(`https://clerk.house.gov/FloorSummary/ViewFloorActions?date=${encoded}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HouseMonitor/1.0)' }
      });
      if (!res.ok) continue;
      const html = await res.text();
      // Check for actual <tr> rows with datetime data
      if (/<span[^>]*style="display:none;"[^>]*>[\d\/]+ [\d:]+<\/span>/.test(html)) {
        return new Response(JSON.stringify({ date: `${yyyy}-${mm}-${dd}`, formatted: dateStr }), {
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' }
        });
      }
    }
    throw new Error('No session found in past 30 days');
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
  }
}


// ── The time machine: a past day's video and captions ───────────────────────────────────────────
// The House's own broadcast API (the one /api/hls-url asks for today) answers for ANY past date back to 2020 with the day's archived HLS video and its caption file; both are on a
// public CDN with open CORS, so the browser plays and reads them directly. This route only finds them (that API sends no CORS header, and hangs for a day with no broadcast).
// lib/replay.js `pickFiles` says which of its many file entries to take. Past days never change: kept six hours in memory and a month in KV.
async function fetchBroadcastEventLong(dateId, ms = 8000) {
  try {
    const resp = await fetch(`https://liveproxy-azapp-prod-eastus2-003.azurewebsites.net/broadcastevents/${dateId}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
    if (!resp.ok) return null;
    const text = await resp.text();
    const data = text && text.trim() ? JSON.parse(text) : null;
    return Array.isArray(data) && data.length ? data[0] : null;
  } catch { return null; }
}

async function handleReplayDay(request, env) {
  const date = new URL(request.url).searchParams.get('date') || '';
  const jsonHdr = { ...CORS_HEADERS, 'Content-Type': 'application/json' };
  if (!/^\d{8}$/.test(date)) return new Response(JSON.stringify({ error: 'date=YYYYMMDD' }), { status: 400, headers: { ...jsonHdr, 'Cache-Control': 'no-store' } });
  const today = getTodayDateET();
  if (date < '20190101') return new Response(JSON.stringify({ error: 'the archive begins in 2019' }), { status: 404, headers: { ...jsonHdr, 'Cache-Control': 'no-store' } });
  if (date > today) return new Response(JSON.stringify({ error: 'that day has not happened' }), { status: 404, headers: { ...jsonHdr, 'Cache-Control': 'no-store' } });
  const past = date < today;
  return kvCache(edgeEnv(env), `replay-day-v1-${date}`, past ? 6 * 3600 : 60, async () => {
    const event = await fetchBroadcastEventLong(date);
    const f = event && globalThis.Replay.pickFiles(event);
    if (!f) return new Response(JSON.stringify({ error: 'no video archive for that day' }), { status: 404, headers: { ...jsonHdr, 'Cache-Control': 'public, max-age=300' } });
    return new Response(JSON.stringify({ date, ...f }), { headers: { ...jsonHdr, 'Cache-Control': `public, max-age=${past ? 3600 : 30}` } });
  }, past ? 30 * 86400 : 60);
}

// Which of up to six days have an archive, for the date picker. The picker asks for a month as several of these at once, so the days are probed in parallel
// by separate requests (a request may hold only six connections open) and each answer is kept per day: a day that has a recording always will, and a day with
// none answers in a moment, while a day the Clerk's API has no record of keeps it waiting until it gives up, so the wait is capped.
async function probeReplayDay(env, id, today) {
  // Kept in the colo's cache, not in KV: the picker probes a month at a time, and a year of days in KV is hundreds of writes against a free cap of 1,000 a day
  // that the live board shares (16 October: 275 writes in an hour from browsing months).
  const key = new Request(`https://replay-probe.invalid/v2/${id}`);
  const store = typeof caches !== 'undefined' ? caches.default : null;
  try { const hit = store && await store.match(key); if (hit) return await hit.json(); } catch {}
  let out = { has: false }, slow = false;
  try {
    const resp = await fetch(`https://liveproxy-azapp-prod-eastus2-003.azurewebsites.net/broadcastevents/${id}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(4000) });
    if (resp.ok) {
      const text = await resp.text();
      const data = text && text.trim() ? JSON.parse(text) : null;
      const f = Array.isArray(data) && data.length ? globalThis.Replay.pickFiles(data[0]) : null;
      if (f) out = { has: true, name: f.name, startMs: f.startMs, endMs: f.endMs, congress: f.congress, session: f.session };
    }
  } catch { slow = true; }
  // today and yesterday may simply not be posted yet; a timeout is retried within the week
  const ttl = id >= prevDayId(today) ? 900 : slow ? 7 * 86400 : 365 * 86400;
  try { if (store) await store.put(key, new Response(JSON.stringify(out), { headers: { 'Cache-Control': `public, max-age=${ttl}` } })); } catch {}
  return out;
}
const prevDayId = (id) => { const d = new Date(Date.UTC(+id.slice(0, 4), +id.slice(4, 6) - 1, +id.slice(6, 8) - 1)); return d.toISOString().slice(0, 10).replace(/-/g, ''); };
async function handleReplayProbe(request, env) {
  const hdr = { ...CORS_HEADERS, 'Content-Type': 'application/json' };
  const ids = (new URL(request.url).searchParams.get('ids') || '').split(',').filter((x) => /^\d{8}$/.test(x)).slice(0, 6);
  if (!ids.length) return new Response(JSON.stringify({ error: 'ids=YYYYMMDD,...' }), { status: 400, headers: { ...hdr, 'Cache-Control': 'no-store' } });
  const today = getTodayDateET();
  const days = {};
  await Promise.all(ids.map(async (id) => {
    if (id > today || id < '20190101') { days[id] = { has: false }; return; }
    days[id] = await probeReplayDay(env, id, today);
  }));
  return new Response(JSON.stringify({ days }), { headers: { ...hdr, 'Cache-Control': 'public, max-age=300' } });
}

async function handleAmendments(request, env) {
  const url = new URL(request.url);
  const slug = url.searchParams.get('bill'); // e.g. "hr-1041"
  const congress = url.searchParams.get('congress') || String(CURRENT_CONGRESS);
  if (!slug || slug.length > 40 || !/^[a-z0-9-]+$/.test(slug) || !/^\d{3}$/.test(congress)) {
    return new Response(JSON.stringify({ amendments: [], error: 'Missing or invalid bill slug' }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    });
  }

  const cacheKey = `amendments_${congress}_${slug}`;
  // in-memory 10 min; KV re-checked hourly; write-on-change (via kvCache) only
  // writes when the amendment list actually changes, instead of every 10 min.
  return kvCache(edgeEnv(env), cacheKey, 600, async () => {
    try {
      const resp = await fetch(`https://rules.house.gov/bill/${congress}/${slug}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HouseMonitor/1.0)' }
      });
      // Non-ok → return a non-ok Response so kvCache does NOT cache the failure.
      if (!resp.ok) {
        return new Response(JSON.stringify({ amendments: [], error: `rules.house.gov returned ${resp.status}` }), {
          status: 502, headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'no-store' }
        });
      }
      const html = await resp.text();

      const amendments = [];
      const tableMatch = html.match(/<table[^>]*class="sortable"[^>]*>([\s\S]*?)<\/table>/);
      if (tableMatch) {
        const rows = tableMatch[1].match(/<tr>([\s\S]*?)<\/tr>/g) || [];
        for (const row of rows.slice(1)) { // skip header row
          const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1]);
          if (cells.length < 6) continue;
          const clean = s => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
          const linkMatch = cells[2].match(/href="([^"]+)"/);
          const num = clean(cells[0]);
          const sponsors = clean(cells[2]);
          if (!/^\d+$/.test(num) || !sponsors) continue; // skip sub-headers / empty rows
          amendments.push({
            num,
            version: clean(cells[1]),
            sponsors,
            pdfUrl: linkMatch ? linkMatch[1] : null,
            party: clean(cells[3]),
            summary: clean(cells[4]),
            status: clean(cells[5]),
          });
        }
      }
      return new Response(JSON.stringify({ amendments }), {
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS }
      });
    } catch (err) {
      return new Response(JSON.stringify({ amendments: [], error: err.message }), {
        status: 502, headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'no-store' }
      });
    }
  }, 3600);
}

// Convert ISO string to Eastern date string (YYYY-MM-DD), approximate DST
function toEasternDateStr(isoString) {
  const d = new Date(isoString);
  const month = d.getUTCMonth() + 1;
  const offset = (month >= 3 && month <= 11) ? -4 : -5;
  return new Date(d.getTime() + offset * 3600000).toISOString().slice(0, 10);
}


async function handleLeadership(env) {
  return kvCache(env, 'leadership-v2', 3600, async () => {
    try {
      const response = await fetch('https://clerk.house.gov/Members/ViewLeadership', {
        signal: AbortSignal.timeout(10000),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HouseMonitor/1.0)' }
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const html = await response.text();

      const bioguideMatch = html.match(/\/images\/members\/([A-Z]\d+)\.jpg/);
      const nameMatch = html.match(/<h1[^>]*>\s*Rep\.\s+([^<]+)<\/h1>/);
      const titleMatch = html.match(/<p class="title"[^>]*>([^<]+)<\/p>/);

      if (!bioguideMatch || !nameMatch) throw new Error('Could not parse Speaker from leadership page');

      // the Speaker (what the prayer, pledge and Journal panels use) and, for the BALANCE OF POWER panel, the leaders and whips
      return new Response(JSON.stringify({
        bioguideId: bioguideMatch[1],
        name: nameMatch[1].trim(),
        title: titleMatch ? titleMatch[1].trim() : 'Speaker of the House',
        leaders: globalThis.Leadership.parseHouse(html),
      }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' }
      });
    } catch (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }
  });
}

// The Senate's leaders and whips, from senate.gov's own leadership page. A page of another shape is an error, not an empty list.
async function handleSenateLeadership(env) {
  return kvCache(env, 'senate-leadership-v2', 6 * 3600, async () => {
    try {
      const response = await fetch('https://www.senate.gov/senators/leadership.htm', {
        signal: AbortSignal.timeout(10000),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HouseMonitor/1.0)' }
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const leaders = globalThis.Leadership.parseSenate(await response.text());
      if (!leaders) throw new Error('Could not read the leaders and whips from the leadership page');
      return new Response(JSON.stringify({ leaders }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' }
      });
    } catch (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }
  });
}

// Fetch special rules (H.Res.) for bills currently under consideration.
// Uses Congress.gov to find recent H.Res. bills whose titles indicate they are
// "providing for consideration of" a floor bill.
async function handleRules(request, env) {
  return kvCache(env, 'rules_v8', 30 * 60, async () => {
    try {
      // Fetch the most recently-updated H.Res. bills for the current Congress.
      // Special rules are always H.Res. and their titles start with "Providing for consideration of…"
      // Limit 250 (Congress.gov max): during busy weeks dozens of commemorative
      // H.Res. resolutions get updated daily and were pushing the current week's
      // rule out of a smaller top-N window by updateDate.
      const url = `https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/hres?api_key=${_congressApiKey}&sort=updateDate+desc&limit=250&format=json`;
      const resp = await cgFetch(url, { headers: { 'Accept': 'application/json' } });
      if (!resp.ok) throw new Error(`Congress.gov /hres returned ${resp.status}`);
      const data = await resp.json();

      // Filter to only special rules (bills whose title starts with "Providing for consideration of…")
      const candidates = (data.bills || []).filter(bill => /providing for consideration/i.test(bill.title || ''));

      // Fetch individual bill detail + actions in parallel to get sponsor and passage vote.
      // The list endpoint (/hres) does not include sponsors, and latestAction is the
      // post-vote procedural motion; the actual vote count is in the actions list.
      const details = await Promise.all(
        candidates.map(async bill => {
          try {
            // A rule that has been voted on does not change its sponsor or its passage vote: read once, kept (KV, and memory while this isolate lives). Before, every rule in the newest 250 resolutions cost two
            // Congress.gov calls every 30 minutes, about 100 to 200 an hour for nothing after the first day.
            const doneKey = `rule-detail-v1:${CURRENT_CONGRESS}:${bill.number}`;
            try {
              const held = _mGet(doneKey) || (env?.HLS_CACHE && await env.HLS_CACHE.get(doneKey));
              if (held) { _mSet(doneKey, held, 6 * 3600e3); return JSON.parse(held); }
            } catch { /* read it again */ }
            const base = `https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/hres/${bill.number}`;
            const key = `?api_key=${_congressApiKey}&format=json`;
            const [detailResp, actionsResp] = await Promise.all([
              cgFetch(`${base}${key}`, { headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(5000) }),
              cgFetch(`${base}/actions${key}&limit=15&sort=updateDate+desc`, { headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(5000) }),
            ]);
            const billDetail = detailResp.ok ? (await detailResp.json()).bill || null : null;
            // Find the House passage action that contains a vote count (e.g. "208 - 207")
            let passageVote = null;
            let passageRoll = null;
            let passageFailed = false;
            if (actionsResp.ok) {
              const actionsData = await actionsResp.json();
              const passageAction = (actionsData.actions || []).find(a => {
                const t = a.text || '';
                return /on agreeing to the resolution|passed house|on passage|agreed to by the yeas/i.test(t)
                    && /\d+\s*[-–]\s*\d+/.test(t);
              });
              if (passageAction) {
                const m = passageAction.text.match(/(\d[\d,]*)\s*[-–‒]\s*(\d[\d,]*)/);
                if (m) passageVote = `${m[1].replace(/,/g,'')}-${m[2].replace(/,/g,'')}`;
                const r = passageAction.text.match(/\(\s*Roll\s*(?:no\.?|call)\s*(\d+)\s*\)/i);
                if (r) passageRoll = r[1];
                // A rule that lost reads "On agreeing to the resolution Failed by the Yeas and Nays: 205 - 220", and the later "Motion to reconsider laid on the table. Agreed to" is
                // what the latest action says: the tally and the word "Failed" decide, not that motion.
                const [ys, ns] = [Number(m && m[1].replace(/,/g, '')), Number(m && m[2].replace(/,/g, ''))];
                passageFailed = /\b(failed|not agreed to|rejected)\b/i.test(passageAction.text) || (ys < ns);
              }
            }
            const out = { billDetail, passageVote, passageRoll, passageFailed };
            // final once the vote is in the actions (a vote count found) and the record was read: only the sponsors are used from the record
            if (billDetail && passageVote) {
              const keep = JSON.stringify({ ...out, billDetail: { sponsors: billDetail.sponsors || [] } });
              _mSet(doneKey, keep, 6 * 3600e3);
              try { if (env?.HLS_CACHE) await env.HLS_CACHE.put(doneKey, keep, { expirationTtl: KV_STORAGE_TTL }); } catch { /* read again */ }
            }
            return out;
          } catch { return { billDetail: null, passageVote: null, passageRoll: null, passageFailed: false }; }
        })
      );

      const rules = [];
      for (let i = 0; i < candidates.length; i++) {
        const bill = candidates[i];
        const { billDetail, passageVote, passageRoll, passageFailed } = details[i] || {};
        const title = bill.title || '';

        // Extract all bill IDs mentioned in the title (the bills this rule covers).
        // Use the same normalization as normalizeBillIdForRules() on the client:
        //   "H.R. 1041" → "HR1041", "S. 123" → "S123"
        const billPattern = /\b(H\.R\.|S\.|H\.J\.Res\.|H\.Con\.Res\.|S\.Con\.Res\.|S\.J\.Res\.|S\.Res\.)\s*(\d+)/gi;
        const bills = [];
        for (const m of title.matchAll(billPattern)) {
          bills.push((m[1] + m[2]).toUpperCase().replace(/[.\s]/g, ''));
        }
        if (!bills.length) continue;

        // Status: passed = cleared the House; reported = out of Rules Committee only
        const actionText = (bill.latestAction?.text || '').toLowerCase();
        const ruleStatus = passageFailed ? 'failed'
                         : /passed|agreed to/i.test(actionText) ? 'passed'
                         : /reported|ordered reported/i.test(actionText) ? 'reported'
                         : 'filed';

        // Sponsor comes from the detail endpoint (not present in list response)
        const sponsorList = billDetail?.sponsors || [];
        const sp = sponsorList.length ? sponsorList[0] : null;

        rules.push({
          hres: `H.Res. ${bill.number}`,
          hresNum: bill.number,
          title: bill.title || null,
          passageVote: passageVote || null,  // e.g. "208-207", null if voice vote or not yet passed
          passageRoll: passageRoll || null,  // e.g. "311"; pairs with passageVote on the card
          pdfUrl: null,
          ruleStatus,
          bills,
          sponsor: sp ? {
            bioguideId: sp.bioguideId || null,
            firstName: sp.firstName || null,
            lastName: sp.lastName || null,
            party: sp.party || null,
            state: sp.state || null,
            district: sp.district ?? null,
          } : null,
        });
      }

      return new Response(JSON.stringify({ rules }), {
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS }
      });
    } catch (err) {
      return new Response(JSON.stringify({ rules: [], error: err.message }), {
        status: 500, headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'no-store' }
      });
    }
  });
}

// ── Statements of Administration Policy (SAPs) ───────────────────────────────
// whitehouse.gov/omb publishes SAPs as PDF uploads. The listing page is
// server-rendered with <a href="...pdf">BILL_ID – Title (Date)</a> entries,
// so we can parse bill → PDF URL directly with no extra fetch per bill.
// Returns a map keyed by normalized bill id: { "H.R. 8646": "https://...pdf" }
async function fetchSapMap(env) {
  return kvCache(env, 'sap-map-v1', 2 * 60 * 60, async () => {
    const resp = await fetch(
      'https://www.whitehouse.gov/omb/information-resources/legislative/statements-of-administration-policy/',
      { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'text/html' }, signal: AbortSignal.timeout(12000) }
    );
    if (!resp.ok) throw new Error(`SAP listing ${resp.status}`);
    const html = await resp.text();
    const map = {};
    // Each SAP is an anchor whose text starts with the bill ID, e.g.:
    //   <a href="…/H.R.-8646-SAP_Updated.pdf">H.R. 8646; Agriculture … (June 4, 2026)</a>
    const linkRe = /href="(https?:\/\/www\.whitehouse\.gov\/wp-content\/uploads\/[^"]+\.pdf)"[^>]*>([^<]{3,220})/gi;
    let m;
    while ((m = linkRe.exec(html)) !== null) {
      const pdfUrl = m[1];
      const text = m[2].replace(/&#?\w+;/g, ' ').trim();
      // Extract the leading bill ID (handles H.R., H.Res., H.Con.Res., S., S.J.Res., etc.)
      const billM = text.match(/^(H\.\s*R\.|H\.\s*Con\.\s*Res\.|H\.\s*J\.\s*Res\.|H\.\s*Res\.|S\.\s*J\.\s*Res\.|S\.\s*Con\.\s*Res\.|S\.)\s*(\d+)/i);
      if (!billM) continue;
      // Normalize: collapse spaces inside type abbreviation ("H. Res." → "H.Res.")
      const normId = billM[0].replace(/([A-Z])\.\s+(?=[A-Z])/gi, '$1.').replace(/\s+(\d)/, ' $1').trim();
      if (!map[normId]) map[normId] = pdfUrl; // keep first (most recent) SAP per bill
    }
    return JSON.stringify(map);
  });
}

// ── Democratic Whip recommendations ──────────────────────────────────────────
// DomeWatch's /whip-notices endpoint publishes the House Democratic Whip's
// recommended position (YES/NO) on some upcoming votes. We surface only the
// bills with an actual recommendation (DomeWatch nulls it for low-confidence
// items). Returns a map keyed by normalized bill id so the client can match it
// to this week's bills:  { "HR8646": { recommendation: "NO", confidence: "high",
// billNumber: "H.R. 8646" }, ... }
function normalizeWhipBillId(s) {
  return (s || '').replace(/[^a-z0-9]/gi, '').toUpperCase();
}

async function handleWhipNotices(env) {
  // Notices post ~twice daily (daily + nightly). 30-min freshness is plenty;
  // write-on-change keeps KV writes minimal.
  return kvCache(env, 'whip-notices-v1', 30 * 60, async () => {
    try {
      const resp = await fetch('https://data.domewatch.us/v1/whip-notices?limit=8', {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) throw new Error(`whip-notices returned ${resp.status}`);
      const data = await resp.json();
      const notices = data.data || [];

      // Notices are newest-first; the first recommendation we see for a bill wins.
      const recs = {};
      for (const notice of notices) {
        for (const item of (notice.items || [])) {
          const rec = (item.recommendation || '').toUpperCase();
          if (rec !== 'YES' && rec !== 'NO') continue; // skip null / non-recommendations
          const key = normalizeWhipBillId(item.billNumber || item.billId);
          if (!key || recs[key]) continue; // keep the most-recent occurrence
          recs[key] = {
            recommendation: rec,
            confidence: item.confidence || null,
            billNumber: item.billNumber || null,
          };
        }
      }
      return new Response(JSON.stringify({ recs }), {
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'public, max-age=900' }
      });
    } catch (err) {
      return new Response(JSON.stringify({ recs: {}, error: err.message }), {
        status: 500, headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'no-store' }
      });
    }
  }, 1800);
}

// ── Whip feed helpers (Firestore, DomeWatch project pacific-castle-135023) ───
// All four feed types (floor / daily / nightly / weekly) live in the same
// public Firestore project that powers domewatch.us/whip/*.
// No auth required; Firestore security rules allow public reads.
// Returns newest-first array of { id, title, body, publishedAt, noticeType }.

const FIRESTORE_PROJECT = 'pacific-castle-135023';
const FIRESTORE_RUN_QUERY = `https://firestore.googleapis.com/v1/projects/${FIRESTORE_PROJECT}/databases/(default)/documents:runQuery`;

// Generic Firestore query for a single-field-filtered ActivityFeeds collection.
function whipFeedQuery({ collectionId = 'ActivityFeeds', noticeType, limit = 10, before } = {}) {
  // Floor feed uses only the office filter; typed feeds add a 'type' field filter.
  const where = noticeType
    ? {
        compositeFilter: {
          op: 'AND',
          filters: [
            { fieldFilter: { field: { fieldPath: 'Office.id' }, op: 'EQUAL', value: { stringValue: 'C001101' } } },
            { fieldFilter: { field: { fieldPath: 'type'      }, op: 'EQUAL', value: { stringValue: noticeType } } },
          ],
        },
      }
    : { fieldFilter: { field: { fieldPath: 'Office.id' }, op: 'EQUAL', value: { stringValue: 'C001101' } } };

  // `before` (an ISO time) asks for what had been published by then: the Firestore collection keeps its history (back to at least 2023), it was only ever asked for the newest ten
  const bounded = before
    ? { compositeFilter: { op: 'AND', filters: [...(where.compositeFilter ? where.compositeFilter.filters : [where]), { fieldFilter: { field: { fieldPath: 'publishedAt' }, op: 'LESS_THAN_OR_EQUAL', value: { timestampValue: before } } }] } }
    : where;
  const query = {
    structuredQuery: {
      from: [{ collectionId }],
      where: bounded,
      orderBy: [{ field: { fieldPath: 'publishedAt' }, direction: 'DESCENDING' }],
      limit,
    },
  };
  return query;
}

async function queryWhipFeed({ collectionId = 'ActivityFeeds', noticeType, limit = 10, before } = {}) {
  const query = whipFeedQuery({ collectionId, noticeType, limit, before });
  const resp = await fetch(FIRESTORE_RUN_QUERY, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(query),
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) throw new Error(`Firestore returned ${resp.status}`);
  const rows = await resp.json();
  return rows
    .filter(r => r.document)
    .map(r => {
      const f = r.document.fields || {};
      return {
        id:          f.id?.stringValue || r.document.name.split('/').pop(),
        title:       f.title?.stringValue || '',
        body:        f.body?.stringValue || '',
        publishedAt: f.publishedAt?.timestampValue || null,
        noticeType:  noticeType || f.type?.stringValue || 'floor',
      };
    });
}

// The two upstream responses behind the Whip Notices panel, as they came, for the panel's source link (the popover asks for
// them only when opened). Floor updates are DomeWatch's Firestore documents, all of them with every field. The daily, nightly
// and weekly notices are DomeWatch's data API: the notices the panel lists, with the fields it reads; the ones it does not
// (the parsed vote lists, the week-ahead text) are named in `omitted` and left out, since they are most of the response.
async function handleWhipSource(env) {
  return kvCache(env, 'whip-source-v1', 120, async () => {
    try {
      const query = whipFeedQuery({ limit: 10 });
      const [fsResp, dwResp] = await Promise.all([
        fetch(FIRESTORE_RUN_QUERY, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(query), signal: AbortSignal.timeout(8000) }),
        fetch('https://data.domewatch.us/v1/whip-notices?limit=8', { headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(8000) }),
      ]);
      if (!fsResp.ok) throw new Error(`Firestore returned ${fsResp.status}`);
      if (!dwResp.ok) throw new Error(`whip-notices returned ${dwResp.status}`);
      const rows = await fsResp.json();
      const dw = await dwResp.json();
      const KEEP = ['id', 'kind', 'postedAt', 'publishDate', 'houseMeetsAt', 'firstVotes', 'lastVotes', 'sourceText'];
      const shown = (dw.data || []).filter((n) => n.kind && n.sourceText);
      const omitted = [...new Set(shown.flatMap((n) => Object.keys(n)).filter((k) => !KEEP.includes(k)))];
      return new Response(JSON.stringify({
        at: Date.now(),
        floor: { method: 'POST', url: FIRESTORE_RUN_QUERY, request: query, response: rows.filter((r) => r.document) },
        notices: {
          method: 'GET', url: 'https://data.domewatch.us/v1/whip-notices?limit=8', omitted,
          response: { data: shown.map((n) => Object.fromEntries(KEEP.filter((k) => k in n).map((k) => [k, n[k]]))) },
        },
      }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=120' } });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), {
        status: 502, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
  });
}

// An "as of" time for the time machine, or null when it is not one: a real instant between 2019 and tomorrow. Anything else is refused, so a visitor cannot make
// the Worker keep an answer for every second of every year (the free KV cap of 1,000 writes a day is shared with the live board).
function pastInstant(raw, { dayOnly = false } = {}) {
  if (!raw || !(dayOnly ? /^\d{4}-\d\d-\d\d(T[\d:.]+Z)?$/ : /^\d{4}-\d\d-\d\dT[\d:.]+Z$/).test(raw)) return null;
  const t = Date.parse(raw.length === 10 ? `${raw}T00:00:00Z` : raw);
  if (Number.isNaN(t) || t < Date.UTC(2019, 0, 1) || t > Date.now() + 36 * 3600 * 1000) return null;
  return dayOnly ? new Date(t).toISOString().slice(0, 10) : new Date(t).toISOString().slice(0, 19) + 'Z';
}

// A past answer never changes, so it is kept in the colo's cache (free, no write cap), not in KV.
async function edgeCached(name, ttl, fn) {
  const store = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(`https://edge-cache.invalid/${name}`);
  try { const hit = store && await store.match(key); if (hit) return hit; } catch {}
  const res = await fn();
  if (res.ok && store) { try { await store.put(key, new Response(await res.clone().text(), { headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': `public, max-age=${ttl}` } })); } catch {} }
  return res;
}

async function handleWhipFloorUpdates(env, asofRaw) {
  const asof = pastInstant(asofRaw);
  if (asofRaw && !asof) return new Response(JSON.stringify({ items: [], error: 'asof must be an ISO time between 2019 and tomorrow' }), { status: 400, headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'no-store' } });
  // As of a past moment (the time machine): what the Whip had put out by then. A past day does not change, so it is kept a month.
  if (asof) {
    return edgeCached(`whip-floor-asof/${asof}`, 30 * 86400, async () => {
      try {
        const raw = await queryWhipFeed({ limit: 60, before: asof });
        return new Response(JSON.stringify({ items: raw.map((it) => ({ ...it, noticeType: 'floor' })) }), { headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'public, max-age=3600' } });
      } catch (err) {
        return new Response(JSON.stringify({ items: [], error: err.message }), { status: 500, headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'no-store' } });
      }
    });
  }
  // In-memory 60s (fast path); KV freshness 60 s; floor updates can arrive during
  // active session but rarely faster than once a minute.
  return kvCache(env, 'whip-floor-updates-v1', 60, async () => {
    try {
      // Force noticeType: 'floor'; Firestore docs have type: 'floor_update' which
      // we don't want to surface; floor is always floor from our perspective.
      const raw = await queryWhipFeed({ limit: 10 });
      const items = raw.map(it => ({ ...it, noticeType: 'floor' }));
      return new Response(JSON.stringify({ items }), {
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'public, max-age=60' }
      });
    } catch (err) {
      return new Response(JSON.stringify({ items: [], error: err.message }), {
        status: 500, headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'no-store' }
      });
    }
  }, 60); // kvFreshTtl=60 s: a floor update is the newest word on the floor, so a cold isolate re-queries after a minute (30 min left the live page on an older notice)
}

// Daily / nightly / weekly notices; from the same DomeWatch data API as vote
// recs, but returning notice-level content (sourceText HTML, kind, postedAt).
// Field map from DomeWatch API → our schema:
//   kind        → noticeType  ("daily" | "nightly" | "weekly")
//   postedAt    → publishedAt
//   sourceText  → body        (HTML)
//   publishDate used to construct a display title
async function handleWhipNoticesFeed(env, asofRaw) {
  const cursor = pastInstant(asofRaw, { dayOnly: true });   // as of a past day (the time machine): DomeWatch pages back by `cursor`
  if (asofRaw && !cursor) return new Response(JSON.stringify({ items: [], error: 'asof must be a date between 2019 and tomorrow' }), { status: 400, headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'no-store' } });
  if (cursor) return edgeCached(`whip-notices-asof/${cursor}`, 30 * 86400, () => whipNoticesFetch(cursor));
  return kvCache(env, 'whip-notices-feed-v1', 60, () => whipNoticesFetch(null), 5 * 60); // kvFreshTtl=5 min: a notice DomeWatch revises or adds should not wait an hour
}
async function whipNoticesFetch(cursor) {
  {
    try {
      const resp = await fetch(`https://data.domewatch.us/v1/whip-notices?limit=${cursor ? 14 : 8}${cursor ? `&cursor=${cursor}` : ''}`, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) throw new Error(`whip-notices returned ${resp.status}`);
      const data = await resp.json();
      const notices = data.data || [];

      const KIND_LABEL = { daily: 'Daily Whip Notice', nightly: 'Nightly Whip Notice', weekly: 'Week Ahead Notice' };

      const items = notices
        .filter(n => n.kind && n.sourceText)   // skip items with no displayable content
        .map(n => {
          // Construct a human-readable title from kind + publishDate
          const dateStr = n.publishDate
            ? new Date(n.publishDate + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'short', day: '2-digit', year: 'numeric', timeZone: 'UTC' })
            : '';
          const label = KIND_LABEL[n.kind] || (n.kind.charAt(0).toUpperCase() + n.kind.slice(1) + ' Whip Notice');
          return {
            id:           n.id || '',
            title:        dateStr ? `${label} • ${dateStr}` : label,
            body:         n.sourceText || '',
            publishedAt:  n.postedAt || null,
            publishDate:  n.publishDate || null,   // YYYY-MM-DD, reliable; postedAt TZ is unreliable
            noticeType:   n.kind,
            houseMeetsAt: n.houseMeetsAt || null,
            firstVotes:   n.firstVotes   || null,
            lastVotes:    n.lastVotes    || null,
          };
        });

      return new Response(JSON.stringify({ items }), {
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'public, max-age=60' }
      });
    } catch (err) {
      return new Response(JSON.stringify({ items: [], error: err.message }), {
        status: 500, headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'no-store' }
      });
    }
  }
}

// ── Raw whip-notices passthrough (inspection endpoint) ───────────────────────
// Returns the complete unfiltered DomeWatch response so we can see every field
// on every notice item (including those with null recommendations).
// Short TTL (5 min); this is for development inspection, not production use.
async function handleWhipNoticesRaw(env) {
  try {
    const resp = await fetch('https://data.domewatch.us/v1/whip-notices?limit=8', {
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) throw new Error(`whip-notices returned ${resp.status}`);
    const data = await resp.json();
    return new Response(JSON.stringify(data, null, 2), {
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'no-store' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500, headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Cache-Control': 'no-store' }
    });
  }
}

function handleOptions() {
  return new Response(null, {
    status: 200,
    headers: { ...CORS_HEADERS, 'Access-Control-Allow-Headers': 'Content-Type, Authorization' },   // Authorization: the admin page's token
  });
}

// ── Measures added to the weekly schedule by hand ────────────────────────────
// The list lives in one KV key (a handful of entries, written only when one is added or removed, so it costs next to nothing of the 1,000 daily writes).
const SCHEDULE_ADDITIONS_KEY = 'schedule-additions-v1';
async function loadScheduleAdditions(env) {
  const mem = _mGet(SCHEDULE_ADDITIONS_KEY);
  if (mem) return JSON.parse(mem);
  let list = [];
  try { const raw = env?.HLS_CACHE ? await env.HLS_CACHE.get(SCHEDULE_ADDITIONS_KEY) : null; if (raw) list = JSON.parse(raw); } catch { /* none kept */ }
  if (!Array.isArray(list)) list = [];
  _mSet(SCHEDULE_ADDITIONS_KEY, JSON.stringify(list), 30_000);
  return list;
}
// GET lists them; POST { action: 'add' | 'remove', week, section, id, title } changes the list. Admin only (a bearer token), and a stranger gets the same 404 as any other path.
// The admin page's own token (SCHEDULE_TOKEN, held by the Pages site, which checks the owner's sign-in first) opens this route and no other; ADMIN_TOKEN opens it too, for a script.
function scheduleAuthorized(request, env) {
  const presented = /^Bearer\s+(.+)$/i.exec(request?.headers?.get('Authorization') || '');
  if (!presented) return false;
  return [env?.SCHEDULE_TOKEN, env?.ADMIN_TOKEN].some((t) => t && timingSafeEqual(presented[1], t));
}
// A bill's title from Congress.gov, for an entry added with none: { title } or { error }.
async function lookUpBillTitle(env, id) {
  const p = billIdToCongressType(id);
  if (!p || !env?.CONGRESS_API_KEY) return { error: 'No title was given, and none could be looked up here.' };
  try {
    const r = await cgFetch(`https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/${p.type}/${p.number}?format=json&api_key=${env.CONGRESS_API_KEY}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (r.status === 404) return { error: `Congress.gov has no ${id} in the ${CURRENT_CONGRESS}th Congress. Check the number, or type a title.` };
    if (!r.ok) return { error: 'Congress.gov did not answer just now. Try again, or type a title.' };
    const title = String(((await r.json()).bill || {}).title || '').replace(/\s+/g, ' ').trim();
    return title ? { title: title.slice(0, 300) } : { error: 'Congress.gov has no title for that bill yet. Type one.' };
  } catch { return { error: 'Congress.gov could not be reached. Try again, or type a title.' }; }
}
async function handleScheduleAdditions(request, env) {
  if (!scheduleAuthorized(request, env)) return notFound(request);
  const headers = { ...corsForRequest(request), 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const say = (status, obj) => new Response(JSON.stringify(obj), { status, headers });
  if (!env?.HLS_CACHE) return say(500, { error: 'no KV' });
  // Read the kept list strictly: if KV cannot be read, say so rather than treat the list as empty (a save would then replace every entry with the one being added). Auth was settled above, before any KV call.
  let list;
  try { const raw = await env.HLS_CACHE.get(SCHEDULE_ADDITIONS_KEY); list = raw ? JSON.parse(raw) : []; if (!Array.isArray(list)) throw new Error('not a list'); } catch { return say(503, { error: 'The saved list could not be read just now. Nothing was changed.' }); }
  if (request.method === 'GET') return say(200, { entries: list });
  let body; try { body = await request.json(); } catch { return say(400, { error: 'send JSON' }); }
  const { entry, error } = cleanAddition(body, (x) => globalThis.BillId.parseBillId(x));
  if (error && !(body && body.action === 'remove' && body.id)) return say(400, { error });
  if (body.action === 'remove') {
    const e = entry || { week: String(body.week || ''), section: String(body.section || ''), id: String(body.id || '') };
    list = withoutAddition(list, e);
  } else if (body.action === 'add') {
    if (!entry.title) { const found = await lookUpBillTitle(env, entry.id); if (found.error) return say(422, { error: found.error }); entry.title = found.title; }
    list = withAddition(list, entry, new Date().toISOString().slice(0, 10));
  } else return say(400, { error: 'action must be add or remove' });
  try { await env.HLS_CACHE.put(SCHEDULE_ADDITIONS_KEY, JSON.stringify(list), { expirationTtl: KV_STORAGE_TTL }); } catch { return say(503, { error: 'The list could not be saved just now. Nothing was changed.' }); }
  _mSet(SCHEDULE_ADDITIONS_KEY, JSON.stringify(list), 30_000);
  // the bills answer is kept for up to an hour: drop it so the change shows at the next load, not the next hour
  for (const k of ['bills-weekly-v14', 'bills-weekly-quick-v14']) { _mem.delete(k); try { await env.HLS_CACHE.delete(k); } catch { /* it expires */ } }
  return say(200, { entries: list });
}

// ── The What's new list, kept by hand ────────────────────────────────────────
// One KV key, written only when the owner saves (a handful of writes a month). GET /api/whats-new is public: { entries: [...] }, or { entries: null } when nothing has been saved, and the site then uses
// the list built into lib/whats-new.js. The admin route (a bearer token, as the schedule's) reads the same key and replaces the whole list.
const WHATS_NEW_KEY = 'whats-new-v1';
async function readWhatsNew(env) {
  const mem = _mGet(WHATS_NEW_KEY);
  if (mem) return JSON.parse(mem);
  const raw = env?.HLS_CACHE ? await env.HLS_CACHE.get(WHATS_NEW_KEY) : null;
  const list = raw ? JSON.parse(raw) : { entries: null };
  _mSet(WHATS_NEW_KEY, JSON.stringify(list), 60_000);
  return list;
}
async function handleWhatsNew(request, env) {
  let body;
  try { body = await readWhatsNew(env); } catch { body = { entries: null }; }
  return new Response(JSON.stringify(body), { headers: { ...corsForRequest(request), 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } });
}
async function handleAdminWhatsNew(request, env) {
  if (!scheduleAuthorized(request, env)) return notFound(request);
  const headers = { ...corsForRequest(request), 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const say = (status, obj) => new Response(JSON.stringify(obj), { status, headers });
  if (!env?.HLS_CACHE) return say(500, { error: 'no KV' });
  if (request.method === 'GET') {
    try { const raw = await env.HLS_CACHE.get(WHATS_NEW_KEY); return say(200, raw ? JSON.parse(raw) : { entries: null }); } catch { return say(503, { error: 'The saved list could not be read just now.' }); }
  }
  let body; try { body = await request.json(); } catch { return say(400, { error: 'send JSON' }); }
  const { entries, error } = cleanWhatsNew(body && body.entries);
  if (error) return say(400, { error });
  const value = JSON.stringify({ entries });
  try { await env.HLS_CACHE.put(WHATS_NEW_KEY, value, { expirationTtl: KV_STORAGE_TTL }); } catch { return say(503, { error: 'The list could not be saved just now. Nothing was changed.' }); }
  _mSet(WHATS_NEW_KEY, value, 60_000);
  return say(200, { entries });
}

// ── Committee marks, kept by hand ────────────────────────────────────────────
// One KV key holds the list (written only when the owner saves); each logo is kept under its own key as { type, b64, hash }, saved from an image URL the owner gives: the Worker fetches it once and serves its own
// copy, so a logo never depends on another site staying up. GET /api/committee-marks and GET /api/committee-logo/<id> are public; the admin route (a bearer token, as the others') reads and replaces the list and saves logos.
const COMMITTEE_MARKS_KEY = 'committee-marks-v1';
const COMMITTEE_LOGO_MAX = 10 * 1024 * 1024;   // of what is downloaded: nobody should have to find a small enough image
const COMMITTEE_LOGO_PX = 128;                  // the chip shows it at about 22 px; this keeps it sharp on a phone and small to send
async function readCommitteeMarks(env) {
  const mem = _mGet(COMMITTEE_MARKS_KEY);
  if (mem) return JSON.parse(mem);
  const raw = env?.HLS_CACHE ? await env.HLS_CACHE.get(COMMITTEE_MARKS_KEY) : null;
  const list = raw ? JSON.parse(raw) : { entries: [] };
  _mSet(COMMITTEE_MARKS_KEY, JSON.stringify(list), 60_000);
  return list;
}
async function handleCommitteeMarks(request, env) {
  let body;
  try { body = await readCommitteeMarks(env); } catch { body = { entries: [] }; }
  return new Response(JSON.stringify(body), { headers: { ...corsForRequest(request), 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } });
}
async function handleCommitteeLogo(request, env, id) {
  if (!/^[a-z0-9-]{1,60}$/.test(id) || !env?.HLS_CACHE) return notFound(request);
  let rec = null;
  try { rec = JSON.parse(await env.HLS_CACHE.get(`committee-logo-v1-${id}`)); } catch { /* none */ }
  if (!rec || !rec.b64) return notFound(request);
  const bin = atob(rec.b64); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  // the address carries the hash (?v=), so a changed logo is a new address and the old one may be kept for ever
  return new Response(bytes, { headers: { ...corsForRequest(request), 'Content-Type': rec.type, 'Cache-Control': 'public, max-age=31536000, immutable' } });
}
// What an image's first bytes say it is: PNG, JPEG or WebP (an SVG can carry script, so it is not taken).
function sniffImage(b) {
  if (b.length > 12 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}
async function saveCommitteeLogo(env, id, urlText) {
  let url; try { url = new URL(String(urlText)); } catch { return { error: 'That is not a web address.' }; }
  if (url.protocol !== 'https:') return { error: 'The address must start with https://.' };
  if (!/^[a-z0-9-]{1,60}$/.test(id)) return { error: 'That committee has no usable name.' };
  // Cloudflare shrinks it on the way in (never enlarging it); if that is not available for this address, the image is kept as it is.
  const get = (cf) => fetch(url.href, { headers: { 'User-Agent': BOT_UA, Accept: 'image/png,image/jpeg,image/webp' }, signal: AbortSignal.timeout(20_000), redirect: 'follow', ...(cf ? { cf } : {}) });
  let bytes = null, type = null, status = 0;
  try {
    const res = await get({ image: { width: COMMITTEE_LOGO_PX, height: COMMITTEE_LOGO_PX, fit: 'scale-down', format: 'webp' } });
    status = res.status;
    if (res.ok) { const b = new Uint8Array(await res.arrayBuffer()); if (b.length && sniffImage(b)) { bytes = b; type = sniffImage(b); } }
  } catch { /* try it as it is */ }
  if (!bytes) {
    let res;
    try { res = await get(null); } catch { return { error: 'That address could not be reached.' }; }
    if (!res.ok) return { error: `That address answered ${res.status || status}.` };
    const b = new Uint8Array(await res.arrayBuffer());
    if (b.length > COMMITTEE_LOGO_MAX) return { error: 'That image is over 10 MB.' };
    type = sniffImage(b);
    if (!type) return { error: 'That is not a PNG, JPEG or WebP image.' };
    bytes = b;
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hash = [...digest].slice(0, 5).map((x) => x.toString(16).padStart(2, '0')).join('');
  let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  await env.HLS_CACHE.put(`committee-logo-v1-${id}`, JSON.stringify({ type, b64: btoa(bin), hash }), { expirationTtl: KV_STORAGE_TTL * 12 });
  return { hash };
}
async function handleAdminCommitteeMarks(request, env) {
  if (!scheduleAuthorized(request, env)) return notFound(request);
  const headers = { ...corsForRequest(request), 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const say = (status, obj) => new Response(JSON.stringify(obj), { status, headers });
  if (!env?.HLS_CACHE) return say(500, { error: 'no KV' });
  if (request.method === 'GET') {
    try { const raw = await env.HLS_CACHE.get(COMMITTEE_MARKS_KEY); return say(200, raw ? JSON.parse(raw) : { entries: [] }); } catch { return say(503, { error: 'The saved marks could not be read just now.' }); }
  }
  let body; try { body = await request.json(); } catch { return say(400, { error: 'send JSON' }); }
  if (body && body.logo) {
    const got = await saveCommitteeLogo(env, committeeLogoId(String(body.logo.key || ''), body.logo.chamber || ''), body.logo.url);
    return got.error ? say(400, got) : say(200, got);
  }
  const { entries, error } = cleanCommitteeMarks(body && body.entries);
  if (error) return say(400, { error });
  const value = JSON.stringify({ entries });
  try { await env.HLS_CACHE.put(COMMITTEE_MARKS_KEY, value, { expirationTtl: KV_STORAGE_TTL }); } catch { return say(503, { error: 'The marks could not be saved just now. Nothing was changed.' }); }
  _mSet(COMMITTEE_MARKS_KEY, value, 60_000);
  return say(200, { entries });
}

// ── Bills hidden or given a status by hand ───────────────────────────────────
// One KV key holding a small map, written only when one is set or cleared. GET /api/bill-overrides is public (the page applies them to the bills it draws); the admin route changes them.
const BILL_OVERRIDES_KEY = 'bill-overrides-v1';
async function readBillOverrides(env) {
  const mem = _mGet(BILL_OVERRIDES_KEY);
  if (mem) return JSON.parse(mem);
  const raw = env?.HLS_CACHE ? await env.HLS_CACHE.get(BILL_OVERRIDES_KEY) : null;
  let map = raw ? JSON.parse(raw) : {};
  if (!map || typeof map !== 'object' || Array.isArray(map)) map = {};
  // Bill numbers start over with each Congress: a bill hidden, placed or retitled before this Congress began was another bill's. Those entries stay in KV (the admin page lists them) but are not applied.
  map = currentOnly(map, globalThis.CongressClock.startIso(CURRENT_CONGRESS));
  _mSet(BILL_OVERRIDES_KEY, JSON.stringify(map), 30_000);
  return map;
}
// Waiting for the floor with the owner's changes (hide, place, title) applied AFTER the kept answer, so a change shows within the minute and clearing it needs no rebuild.
async function withHandBillChanges(res, env, board) {
  if (!res || !res.ok) return res;
  try {
    const map = await readBillOverrides(env);
    if (!Object.keys(map).length) return res;
    const d = await res.clone().json();
    const cols = applyPipelineOverrides({ calendar: d.calendar || [], from: d.from || [] }, board, map, (x) => globalThis.BillId.normalizeBillId(x));
    const headers = new Headers(res.headers); headers.set('Cache-Control', 'public, max-age=30');
    return new Response(JSON.stringify({ ...d, calendar: cols.calendar, from: cols.from }), { status: res.status, headers });
  } catch { return res; }
}
async function handleBillOverrides(request, env) {
  let overrides = {};
  try { overrides = await readBillOverrides(env); } catch { /* none */ }
  return new Response(JSON.stringify({ overrides }), { headers: { ...corsForRequest(request), 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } });
}
async function handleAdminBillOverrides(request, env) {
  if (!scheduleAuthorized(request, env)) return notFound(request);
  const headers = { ...corsForRequest(request), 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const say = (status, obj) => new Response(JSON.stringify(obj), { status, headers });
  if (!env?.HLS_CACHE) return say(500, { error: 'no KV' });
  let map;
  try { const raw = await env.HLS_CACHE.get(BILL_OVERRIDES_KEY); map = raw ? JSON.parse(raw) : {}; if (!map || typeof map !== 'object' || Array.isArray(map)) throw new Error('not a map'); } catch { return say(503, { error: 'The saved list could not be read just now. Nothing was changed.' }); }
  if (request.method === 'GET') return say(200, { overrides: map });
  let body; try { body = await request.json(); } catch { return say(400, { error: 'send JSON' }); }
  const c = cleanBillOverride(body, (x) => globalThis.BillId.normalizeBillId(x));
  if (c.error) return say(400, { error: c.error });
  // a bill given a place carries its record as Congress.gov shows it, so Waiting for the floor can list a bill its own reading does not hold
  let rec = null;
  if (c.place && c.place !== 'off') {
    const m = /^(HR|HRES|HJRES|HCONRES|S|SRES|SJRES|SCONRES)(\d+)$/.exec(c.id);
    if (!['HR', 'S', 'HJRES', 'SJRES'].includes(m[1])) return say(400, { error: 'Waiting for the floor lists only bills and joint resolutions' });
    try {
      const j = await congressCall(`https://api.congress.gov/v3/bill/${CURRENT_CONGRESS}/${m[1].toLowerCase()}/${m[2]}`);
      const bl = j && j.bill;
      if (!bl) return say(404, { error: 'Congress.gov has no such bill in this Congress. Nothing was changed.' });
      rec = { t: m[1], n: m[2], ti: bl.title || '', d: bl.latestAction?.actionDate || null, a: bl.latestAction?.text || '' };
    } catch { return say(503, { error: 'Congress.gov could not be reached just now. Nothing was changed.' }); }
  }
  const next = applyBillChange(map[c.id], c, new Date().toISOString().slice(0, 10), rec);
  if (next) map[c.id] = next; else delete map[c.id];
  const value = JSON.stringify(map);
  try { await env.HLS_CACHE.put(BILL_OVERRIDES_KEY, value, { expirationTtl: KV_STORAGE_TTL }); } catch { return say(503, { error: 'It could not be saved just now. Nothing was changed.' }); }
  _mSet(BILL_OVERRIDES_KEY, value, 30_000);
  return say(200, { overrides: map });
}

// ── Panel notices ────────────────────────────────────────────────────────────
// One KV key holding a small map ({ 'house:bills': { text, at } }), written only when a notice is set or cleared. GET /api/panel-notices is public (both sites show them); the admin route changes them.
const PANEL_NOTICES_KEY = 'panel-notices-v1';
async function readPanelNotices(env) {
  const mem = _mGet(PANEL_NOTICES_KEY);
  if (mem) return JSON.parse(mem);
  const raw = env?.HLS_CACHE ? await env.HLS_CACHE.get(PANEL_NOTICES_KEY) : null;
  let map = raw ? JSON.parse(raw) : {};
  if (!map || typeof map !== 'object' || Array.isArray(map)) map = {};
  _mSet(PANEL_NOTICES_KEY, JSON.stringify(map), 30_000);
  return map;
}
async function handlePanelNotices(request, env) {
  let notices = {};
  try { notices = await readPanelNotices(env); } catch { /* none */ }
  return new Response(JSON.stringify({ notices }), { headers: { ...corsForRequest(request), 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } });
}
async function handleAdminPanelNotices(request, env) {
  // the staging Worker (STAGING=1, memory KV, serving only the staging sites) takes these without the token, so the notices can be tried on the staging sites; the real Worker always needs it
  if (!scheduleAuthorized(request, env) && env?.STAGING !== '1') return notFound(request);
  const headers = { ...corsForRequest(request), 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const say = (status, obj) => new Response(JSON.stringify(obj), { status, headers });
  if (!env?.HLS_CACHE) return say(500, { error: 'no KV' });
  let map;
  try { const raw = await env.HLS_CACHE.get(PANEL_NOTICES_KEY); map = raw ? JSON.parse(raw) : {}; if (!map || typeof map !== 'object' || Array.isArray(map)) throw new Error('not a map'); } catch { return say(503, { error: 'The saved notices could not be read just now. Nothing was changed.' }); }
  if (request.method === 'GET') return say(200, { notices: map });
  let body; try { body = await request.json(); } catch { return say(400, { error: 'send JSON' }); }
  const c = cleanPanelNotice(body, new Date().toISOString().slice(0, 10));
  if (c.error) return say(400, { error: c.error });
  if (c.clear) delete map[c.key]; else map[c.key] = { text: c.text, ...(c.from ? { from: c.from } : {}), ...(c.to ? { to: c.to } : {}), at: c.at };
  const value = JSON.stringify(map);
  try { await env.HLS_CACHE.put(PANEL_NOTICES_KEY, value, { expirationTtl: KV_STORAGE_TTL }); } catch { return say(503, { error: 'It could not be saved just now. Nothing was changed.' }); }
  _mSet(PANEL_NOTICES_KEY, value, 30_000);
  return say(200, { notices: map });
}

// ── Whip label ───────────────────────────────────────────────────────────────
// One small KV key ({ mode, switchAt, at }), written only from /admin. GET /api/whip-label is public and answers the setting AND this server's clock in milliseconds (`now`), so a page whose own clock is off still switches at the right moment.
// It is never cached, and the KV read is remembered for 10 seconds only, so the kill switch takes hold on every open page within about a minute.
const WHIP_LABEL_KEY = 'whip-label-v1';
async function readWhipLabel(env) {
  const mem = _mGet(WHIP_LABEL_KEY);
  if (mem) return readSetting(mem);
  const raw = env?.HLS_CACHE ? await env.HLS_CACHE.get(WHIP_LABEL_KEY) : null;
  _mSet(WHIP_LABEL_KEY, raw || '', 10_000);
  return readSetting(raw);
}
async function handleWhipLabel(request, env) {
  let setting = readSetting(null);
  try { setting = await readWhipLabel(env); } catch { /* the date decides */ }
  return new Response(JSON.stringify({ ...setting, now: Date.now() }), { headers: { ...corsForRequest(request), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
async function handleAdminWhipLabel(request, env) {
  // like the panel notices: the staging Worker takes this without the token (it serves only the staging sites); the real Worker always needs it
  if (!scheduleAuthorized(request, env) && env?.STAGING !== '1') return notFound(request);
  const headers = { ...corsForRequest(request), 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const say = (status, obj) => new Response(JSON.stringify(obj), { status, headers });
  if (!env?.HLS_CACHE) return say(500, { error: 'no KV' });
  if (request.method === 'GET') {
    try { return say(200, { ...readSetting(await env.HLS_CACHE.get(WHIP_LABEL_KEY)), now: Date.now() }); } catch { return say(503, { error: 'The saved setting could not be read just now.' }); }
  }
  let body; try { body = await request.json(); } catch { return say(400, { error: 'send JSON' }); }
  const c = cleanWhipLabel(body, new Date().toISOString());
  if (c.error) return say(400, { error: c.error });
  const value = JSON.stringify({ mode: c.mode, switchAt: c.switchAt, title: c.title, at: c.at });   // saved with no expiry: a forced setting must not lapse on its own
  try { await env.HLS_CACHE.put(WHIP_LABEL_KEY, value); } catch { return say(503, { error: 'It could not be saved just now. Nothing was changed.' }); }
  _mSet(WHIP_LABEL_KEY, value, 10_000);
  return say(200, { mode: c.mode, switchAt: c.switchAt, title: c.title, now: Date.now() });
}

// /admin: the fast-path switch (see fastPathOn). GET says where it stands, POST { on: true|false } sets it. Saved with no expiry.
async function handleAdminFastPath(request, env) {
  if (!scheduleAuthorized(request, env) && env?.STAGING !== '1') return notFound(request);
  const headers = { ...corsForRequest(request), 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const say = (status, obj) => new Response(JSON.stringify(obj), { status, headers });
  const kv = env?.HLS_CACHE || (env?.STAGING === '1' && env.DOMEWATCH_STREAM_COORDINATOR ? stagingKv(env) : null);
  if (!kv) return say(500, { error: 'no KV' });
  if (request.method === 'POST') {
    let body; try { body = await request.json(); } catch { return say(400, { error: 'send JSON' }); }
    if (typeof body?.on !== 'boolean') return say(400, { error: 'on must be true or false' });
    try { await kv.put(FAST_KEY, body.on ? '1' : '0'); } catch { return say(503, { error: 'It could not be saved just now. Nothing was changed.' }); }
    _mSet(FAST_KEY, body.on ? '1' : '0', 60_000);
  }
  let on = false; try { on = (await kv.get(FAST_KEY)) === '1'; } catch { return say(503, { error: 'The saved setting could not be read just now.' }); }
  return say(200, { on, build: WORKER_BUILD, billsBuild: await readBillsBuild(env), now: Date.now() });
}
// The state of the last bills rebuild (the Durable Object does it, a health check in another instance reads it): written only when it changes, since a KV write is scarce.
const BILLS_BUILD_KEY = 'bills-build-v1';
async function readBillsBuild(env) {
  try { const kv = env?.HLS_CACHE || (env?.STAGING === '1' && env.DOMEWATCH_STREAM_COORDINATOR ? stagingKv(env) : null); return kv ? JSON.parse((await kv.get(BILLS_BUILD_KEY)) || 'null') : null; } catch { return null; }
}
async function noteBillsBuild(env, rec, last) {
  try {
    const sig = rec.ok ? 'ok' : String(rec.error || '').slice(0, 200);
    if (last.sig === sig) return;
    last.sig = sig;
    const kv = env?.HLS_CACHE || (env?.STAGING === '1' && env.DOMEWATCH_STREAM_COORDINATOR ? stagingKv(env) : null);
    if (kv) await kv.put(BILLS_BUILD_KEY, JSON.stringify({ ok: !!rec.ok, error: rec.ok ? null : sig, at: new Date().toISOString(), build: WORKER_BUILD }));
  } catch { /* the record is a courtesy */ }
}

// Live self-test of the Congress.gov dependency. Returns the key presence and
// the HTTP status of a minimal API call so /api/health can distinguish
// "secret not set" from "secret set but rejected (403)" from "API down";
// the three states that all surface identically as empty bill modals.
// ── Source status ───────────────────────────────────────────────────────────
//
// /api/status: is each source the panels read from still answering, in the shape we read? lib/source-status.js draws a small
// dot beside each panel's source link from this. It is the light version of dev/check-upstreams.mjs (which also parses each
// page with the Worker's own parsers and runs daily in CI): one request per source, the first few KB of the answer checked for
// its shape, run from here so it sees what the Worker sees (the FAA refuses every other client). Cached ten minutes, so the
// sources are asked about a handful of times an hour however many people are looking. It does not touch Congress.gov: that
// API is rate limited and the key is spent on bills.
//
// A state is 'ok', 'warn' (answered, but slow or only on the retry) or 'fail'. A 5xx or a dropped connection is retried once
// before it counts, as in check-upstreams.mjs: these are other people's servers.

// The first `max` bytes of an answer, so a 38 MB feed is checked without being read.
async function probeSource(url, max = 4096) {
  const r = await fetch(url, { headers: BOT_HEADERS, signal: AbortSignal.timeout(8000), redirect: 'follow' });
  const reader = r.body && r.body.getReader();
  const dec = new TextDecoder();
  let text = '', n = 0;
  while (reader && n < max) {
    const { done, value } = await reader.read();
    if (done) break;
    text += dec.decode(value, { stream: true });
    n += value.length;
  }
  try { if (reader) await reader.cancel(); } catch { /* already closed */ }
  return { status: r.status, type: r.headers.get('Content-Type') || '', text };
}

function sourceStatusChecks() {
  const year = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).slice(0, 4));
  const session = year % 2 ? 1 : 2;
  const ok200 = (r, test, what) => r.status !== 200 ? `HTTP ${r.status}` : test(r) ? null : `not ${what}`;
  return {
    'clerk-feed': ['https://clerk.house.gov/Home/Feed', 4096, (r) => ok200(r, (x) => /<item[\s>]/.test(x.text), 'the proceedings feed')],
    'clerk-votes': [globalThis.ClerkVotes.listUrl(year), 400_000, (r) => ok200(r, (x) => globalThis.ClerkVotes.parseRolls(x.text, year).length > 0, 'the roll call list')],
    'clerk-members': ['https://clerk.house.gov/xml/lists/MemberData.xml', 4096, (r) => ok200(r, (x) => x.text.includes('<MemberData'), 'MemberData')],
    'house-docs': ['https://docs.house.gov/BillsThisWeek-RSS.xml', 4096, (r) => ok200(r, (x) => /<rss|<feed/.test(x.text), 'a feed')],
    'voting-days': ['https://votingdays.house.gov/voting-days.ics', 4096, (r) => ok200(r, (x) => x.text.includes('BEGIN:VCALENDAR'), 'a calendar')],
    'domewatch': ['https://data.domewatch.us/v1/whip-notices?limit=1', 4096, (r) => ok200(r, (x) => /json/.test(x.type), 'JSON')],
    'faa': [FAA_DELAYS_URL, 8192, (r) => ok200(r, (x) => /"status"\s*:/.test(x.text), 'the FAA airport status service')],
    // a day's page (the bare address redirects to the month view, which has no meetings table)
    'house-committees': [`https://docs.house.gov/Committee/Calendar/ByDay.aspx?DayID=${getTodayDateET().slice(4, 6)}${getTodayDateET().slice(6, 8)}${getTodayDateET().slice(0, 4)}`, 40_000, (r) => ok200(r, (x) => x.text.includes('MainContent_GridViewMeetings'), 'the committee calendar')],
    'house-discharge': [`https://clerk.house.gov/DischargePetition/DischargePetitions?CongressNum=${CURRENT_CONGRESS}`, 40_000, (r) => ok200(r, (x) => x.text.includes('Discharge Petition No.'), 'the petition list')],
    'senate-votes': [`https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_${CURRENT_CONGRESS}_${session}.xml`, 4096, (r) => ok200(r, (x) => x.text.includes('<vote_summary'), 'a vote menu')],
    'senate-schedule': ['https://www.senate.gov/legislative/schedule/floor_schedule.xml', 4096, (r) => ok200(r, (x) => x.text.includes('<CongressSessionDayConvenings'), 'the session days file')],
    'senate-nominations': [`${NOM_BASE}/NomCivilianPendingCalendar.xml`, 4096, (r) => ok200(r, (x) => x.text.includes('<Nominations'), 'a nominations file')],
    'senate-floor-activity': ['https://www.senate.gov/legislative/LIS/floor_activity/floor_activity.htm', 4096, (r) => ok200(r, (x) => /html/.test(x.type), 'a page')],
    'house-leadership': ['https://clerk.house.gov/Members/ViewLeadership', 40_000, (r) => ok200(r, (x) => globalThis.Leadership.parseHouse(x.text) !== null, 'the leadership page')],
    'senate-leadership': ['https://www.senate.gov/senators/leadership.htm', 60_000, (r) => ok200(r, (x) => globalThis.Leadership.parseSenate(x.text) !== null, 'the leadership page')],
    'senate-roster': ['https://www.senate.gov/general/contact_information/senators_cfm.xml', 4096, (r) => ok200(r, (x) => x.text.includes('<member>') || x.text.includes('<contact_information'), 'the roster')],
    'senate-democrats': ['https://www.democrats.senate.gov/floor/senate-schedule', 4096, (r) => ok200(r, (x) => /html/.test(x.type), 'a page')],
    'nws': ['https://api.weather.gov/points/38.8899,-77.0091', 4096, (r) => ok200(r, (x) => /json/.test(x.type), 'JSON')],
    'house-live': ['https://live.house.gov/', 2048, (r) => ok200(r, (x) => /html/.test(x.type), 'a page')],
    'house-rules': ['https://rules.house.gov/', 2048, (r) => ok200(r, (x) => /html/.test(x.type), 'a page')],
    'house-voting-days': ['https://www.house.gov/voting-days', 2048, (r) => ok200(r, (x) => /html/.test(x.type), 'a page')],
    'federal-register': ['https://www.federalregister.gov/api/v1/documents.json?per_page=1&fields[]=title', 4096, (r) => ok200(r, (x) => x.text.includes('"results"'), 'the documents API')],
    'cbo': ['https://www.cbo.gov/publications/all/rss.xml', 4096, (r) => ok200(r, (x) => x.text.includes('<rss'), 'the cost estimates feed')],
    'govinfo': ['https://www.govinfo.gov/', 2048, (r) => ok200(r, (x) => /html/.test(x.type), 'a page')],
    'press-gallery': ['https://pressgallery.house.gov/member-data/casualty-list', 2048, (r) => ok200(r, (x) => /html/.test(x.type), 'a page')],
    'wikipedia': ['https://en.wikipedia.org/api/rest_v1/page/summary/United_States_Senate', 4096, (r) => ok200(r, (x) => /json/.test(x.type), 'JSON')],
    'airports': ['https://raw.githubusercontent.com/lxndrblz/Airports/main/airports.csv', 1024, (r) => ok200(r, (x) => x.text.includes(','), 'the airport list')],
    'senate-floor': ['https://www.senate.gov/floor/', 2048, (r) => ok200(r, (x) => /html/.test(x.type), 'a page')],
    'capcam': ['https://www-senate-gov-media-srs.akamaized.net/hls/live/2036784/capcam/capcam/master.m3u8', 1024, (r) => ok200(r, (x) => x.text.startsWith('#EXTM3U'), 'a playlist')],
  };
}

async function handleSourceStatus(env) {
  // The key carries the number of checks, so adding one is not hidden behind the ten-minute cache of an answer that lacks it
  // (it was, for the first ten minutes after the second set of sources went in).
  const count = Object.keys(sourceStatusChecks()).length;
  return kvCache(env, `source-status-v2-${count}`, 600, async () => {
    const checks = sourceStatusChecks();
    const sources = {};
    await Promise.all(Object.entries(checks).map(async ([id, [url, max, verdict]]) => {
      const once = async () => {
        const t0 = Date.now();
        try {
          const bad = verdict(await probeSource(url, max));
          return { bad, ms: Date.now() - t0 };
        } catch (e) {
          return { bad: e.name === 'TimeoutError' ? 'timed out' : (e.message || 'unreachable'), ms: Date.now() - t0, transient: true };
        }
      };
      let r = await once();
      let retried = false;
      if (r.bad && (r.transient || /^HTTP 5\d\d/.test(r.bad))) {
        retried = true;
        const again = await once();
        r = again.bad ? { ...again, bad: `${r.bad}, and again on retry` } : { bad: null, ms: again.ms, recovered: r.bad };
      }
      sources[id] = r.bad ? { state: 'fail', detail: r.bad, ms: r.ms }
        : r.recovered ? { state: 'warn', detail: `failed once (${r.recovered}), passed on retry`, ms: r.ms }
        : r.ms > 5000 ? { state: 'warn', detail: `slow: ${(r.ms / 1000).toFixed(1)} s`, ms: r.ms }
        : { state: 'ok', ms: r.ms };
      if (retried) sources[id].retried = true;
    }));
    return new Response(JSON.stringify({ at: Date.now(), sources }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
    });
  }, 0);   // memory only: the answer carries response times, so it differs every run and would be a KV write every ten minutes
}

// /api/health is open, and this check spends a call on the Congress.gov key (5,000 an hour, shared with every bill lookup), so its answer is
// kept for ten minutes: asking in a loop used to be a way to use the key up.
async function checkCongressApiHealth() {
  const held = _mGet('congress-health-v1');
  if (held) return { ...JSON.parse(held), cached: true };
  const fresh = await probeCongressApi();
  _mSet('congress-health-v1', JSON.stringify(fresh), 10 * 60_000);
  return fresh;
}

async function probeCongressApi() {
  const currentCongress = CURRENT_CONGRESS;
  if (!_congressApiKey) {
    return { keyPresent: false, ok: false, status: null, currentCongress, note: 'CONGRESS_API_KEY secret is not set on this worker; bill enrichment disabled' };
  }
  try {
    const resp = await cgFetch(`https://api.congress.gov/v3/bill/${currentCongress}/hr/1?api_key=${_congressApiKey}&format=json`, {
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    const note = resp.ok ? 'Congress.gov reachable and key valid'
      : resp.status === 403 ? 'Key present but rejected by Congress.gov (403: invalid or expired key)'
      : resp.status === 404 ? `Key valid but Congress ${currentCongress} not found; likely a wrong CURRENT_CONGRESS value`
      : `Congress.gov returned HTTP ${resp.status}`;
    return { keyPresent: true, ok: resp.ok, status: resp.status, currentCongress, note };
  } catch (e) {
    return { keyPresent: true, ok: false, status: null, currentCongress, note: `Congress.gov request failed: ${e.name || e.message}` };
  }
}


// ── When the next Congress convenes ─────────────────────────────────────────────────────────────────
// Noon on 3 January unless a law appoints another day (lib/convening-law.js). Between August of the even year and the day it begins, the Worker looks at the outgoing Congress's joint
// resolutions for one titled "Appointing the day for the convening of the first session of the One Hundred [Nth] Congress", reads the enacted text, and keeps the moment in KV
// (`convening-law-v1`). Every request applies what is kept to the clock (lib/congress-clock.js setStarts), and /api/congress-clock serves it to the pages. Nothing found means the default.
const CONVENING_KEY = 'convening-law-v1';
const CONVENING_FOUND_RECHECK_MS = 24 * 3600e3;
const CONVENING_NONE_RECHECK_MS = 3 * 3600e3;
async function discoverConveningLaw(target) {
  const CL = globalThis.ConveningLaw, FALL = Date.UTC(new Date(globalThis.CongressClock.startMs(target)).getUTCFullYear() - 1, 7, 1);
  const since = new Date(FALL).toISOString().replace(/\.\d+Z$/, 'Z');
  for (const type of ['hjres', 'sjres']) {
    const list = await congressCall(`https://api.congress.gov/v3/bill/${target - 1}/${type}?limit=250&sort=updateDate+desc&fromDateTime=${since}`);
    for (const b of (list && list.bills) || []) {
      if (!CL.isTitle(b.title) || CL.congressOf(b.title) !== target) continue;
      if (!/became public law|signed by president|public law no/i.test((b.latestAction && b.latestAction.text) || '')) continue;   // a resolution not yet law appoints nothing
      const tv = await congressCall(`https://api.congress.gov/v3/bill/${target - 1}/${type}/${b.number}/text?limit=10`);
      const versions = (tv && tv.textVersions) || [];
      const best = versions.find((v) => /enrolled/i.test(v.type)) || versions[0];
      const file = ((best || {}).formats || []).find((f) => /formatted text/i.test(f.type))?.url || '';
      const pkg = (file.match(/(BILLS-[A-Za-z0-9]+)\.htm$/) || [])[1];
      if (!pkg) continue;
      const textUrl = `https://www.govinfo.gov/content/pkg/${pkg}/html/${pkg}.htm`;
      const got = CL.parse(await fetchSource(textUrl, 'convening resolution text'));
      if (got && got.congress === target) return { congress: target, ms: got.ms, iso: got.iso, bill: `${type.toUpperCase()} ${b.number}`, textUrl };
    }
  }
  return null;
}
let _conveningRun = null;
// Only /api/congress-clock (asked by every page on load, and hourly) goes to Congress.gov to look for the law (`discover`); every other route just applies what is kept, and makes no upstream call.
function refreshConvening(env, discover) { return _conveningRun || (_conveningRun = refreshConveningNow(env, discover).finally(() => { _conveningRun = null; })); }   // one at a time per isolate
async function refreshConveningNow(env, discover) {
  const CC = globalThis.CongressClock;
  try {
    const target = CURRENT_CONGRESS + 1;
    let rec = null;
    const mem = _mGet(CONVENING_KEY);
    if (mem) rec = JSON.parse(mem);
    else {
      let raw = null; try { raw = env?.HLS_CACHE ? await env.HLS_CACHE.get(CONVENING_KEY, 'json') : null; } catch { raw = null; }
      // `starts` (Congress => moment) outlives the Congress it was found for: once the new Congress has begun, the moved day must still be what says when it began
      rec = raw && raw.forCongress === target ? raw : { forCongress: target, found: null, checkedAt: 0, starts: (raw && raw.starts) || {} };
      if (!rec.starts) rec.starts = {};
      _mSet(CONVENING_KEY, JSON.stringify(rec), 5 * 60_000);
    }
    const inWindow = Date.now() > CC.startMs(target) - 240 * 86400e3 && Date.now() < CC.startMs(target);   // August of the even year until it begins
    const due = Date.now() - (rec.checkedAt || 0) > (rec.found ? CONVENING_FOUND_RECHECK_MS : CONVENING_NONE_RECHECK_MS);
    if (discover && inWindow && due && _congressApiKey) {
      let found = null, ok = true;
      try { found = await discoverConveningLaw(target); } catch (e) { ok = false; console.warn('[convening]', e.message); }
      if (ok) {
        const prevStarts = rec.starts || {};
        const starts = { ...prevStarts }; if (found) starts[target] = found.ms; else delete starts[target];
        rec = { forCongress: target, found, checkedAt: Date.now(), starts };
        // written when a law was found (about once a day) or one has gone; "nothing found" stays in the isolate's memory, so it costs no KV write (the free tier allows 1,000 a day)
        if (env?.HLS_CACHE && (found || Object.keys(starts).length !== Object.keys(prevStarts).length)) { try { await env.HLS_CACHE.put(CONVENING_KEY, JSON.stringify(rec), { expirationTtl: KV_STORAGE_TTL }); } catch { /* found again */ } }
      } else rec = { ...rec, checkedAt: Date.now() - CONVENING_NONE_RECHECK_MS + 15 * 60_000 };   // Congress.gov failed: try again in 15 minutes
      _mSet(CONVENING_KEY, JSON.stringify(rec), rec.found ? 60 * 60_000 : CONVENING_NONE_RECHECK_MS);
    }
    CC.setStarts(rec.starts || {});
    CURRENT_CONGRESS = computeCurrentCongress();
    return rec;
  } catch (e) { console.warn('[convening]', e.message); return null; }
}
async function handleCongressClock(env) {
  const rec = await refreshConvening(env, true);
  const found = rec && rec.found;
  return new Response(JSON.stringify({ now: Date.now(), congress: CURRENT_CONGRESS, starts: (rec && rec.starts) || {}, source: found ? { bill: found.bill, textUrl: found.textUrl, iso: found.iso } : null }), {
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
  });
}

async function handleRequest(request, env) {
  initRuntimeGlobals(env);
  await refreshConvening(env);
  if (!_congressApiKey) {
    console.warn('[house-floor] CONGRESS_API_KEY is empty; bill modal enrichment (summaries, sponsors, cosponsors, committees) is disabled. Set it with `wrangler secret put CONGRESS_API_KEY`.');
  }

  const url = new URL(request.url);
  // The prefix names the board, not the route: /house-floor/api/x and
  // /senate-floor/api/x reach the same handlers. Anything chamber-dependent
  // downstream reads `chamber`, and must fold it into its own cache key --
  // kvCache keys are shared across both boards, so a handler that returns
  // different data per chamber and forgets this will serve one board's payload
  // to the other.
  const prefix = url.pathname.match(/^\/(house|senate)-floor(?=\/|$)/);
  const chamber = prefix ? prefix[1] : 'house';
  const path = prefix ? url.pathname.slice(prefix[0].length) : url.pathname;

  // Handle CORS preflight
  if (request.method === 'OPTIONS') {
    return handleOptions();
  }

  // Route handling
  if (path === '/api/proceedings' && request.method === 'GET') {
    return await handleProceedings(request, env);
  } else if (path === '/api/bills' && request.method === 'GET') {
    return await handleBills(request, env);
  } else if (path === '/api/admin/schedule-additions' && (request.method === 'GET' || request.method === 'POST')) {
    return await handleScheduleAdditions(request, env);
  } else if (path === '/api/admin/approps-overrides' && (request.method === 'GET' || request.method === 'POST')) {
    return await handleAppropriationsOverrides(request, env);
  } else if (path === '/api/admin/whats-new' && (request.method === 'GET' || request.method === 'POST')) {
    return await handleAdminWhatsNew(request, env);
  } else if (path === '/api/admin/committee-marks' && (request.method === 'GET' || request.method === 'POST')) {
    return await handleAdminCommitteeMarks(request, env);
  } else if (path === '/api/committee-marks' && request.method === 'GET') {
    return await handleCommitteeMarks(request, env);
  } else if (path.startsWith('/api/committee-logo/') && request.method === 'GET') {
    return await handleCommitteeLogo(request, env, path.slice('/api/committee-logo/'.length));
  } else if (path === '/api/admin/bill-overrides' && (request.method === 'GET' || request.method === 'POST')) {
    return await handleAdminBillOverrides(request, env);
  } else if (path === '/api/admin/panel-notices' && (request.method === 'GET' || request.method === 'POST')) {
    return await handleAdminPanelNotices(request, env);
  } else if (path === '/api/admin/whip-label' && (request.method === 'GET' || request.method === 'POST')) {
    return await handleAdminWhipLabel(request, env);
  } else if (path === '/api/admin/fast-path' && (request.method === 'GET' || request.method === 'POST')) {
    return await handleAdminFastPath(request, env);
  } else if (path === '/api/congress-clock' && request.method === 'GET') {
    return await handleCongressClock(env);
  } else if (path === '/api/admin/congress-quota' && request.method === 'GET') {
    return await handleAdminCongressQuota(request, env);
  } else if (path === '/api/whip-label' && request.method === 'GET') {
    return await handleWhipLabel(request, env);
  } else if (path === '/api/panel-notices' && request.method === 'GET') {
    return await handlePanelNotices(request, env);
  } else if (path === '/api/bill-overrides' && request.method === 'GET') {
    return await handleBillOverrides(request, env);
  } else if (path === '/api/rules-redline-status' && request.method === 'GET') {
    return await handleRulesRedlineStatus(env);
  } else if (path === '/api/whats-new' && request.method === 'GET') {
    return await handleWhatsNew(request, env);
  } else if (path === '/api/voting-days-source' && request.method === 'GET') {
    return await handleVotingDaysSource(request);
  } else if (path === '/api/whip-source' && request.method === 'GET') {
    return await handleWhipSource(env);
  } else if (path === '/api/house-rolls' && request.method === 'GET') {
    return await handleHouseRolls(request, env);
  } else if (path === '/api/member-stats' && request.method === 'GET') {
    return await handleMemberStats(env, url.searchParams.get('congress'));
  } else if (path === '/api/crec' && request.method === 'GET') {
    return await handleCrec(env);
  } else if (path === '/api/crec-text' && request.method === 'GET') {
    return await handleCrecText(env, url.searchParams.get('date'));
  } else if (path === '/api/crec-granule' && request.method === 'GET') {
    return await handleCrecGranule(env, url.searchParams.get('date'), url.searchParams.get('id'));
  } else if (path === '/api/member-rolls' && request.method === 'GET') {
    return await handleMemberRolls(request, env);
  } else if (path === '/api/member-profile' && request.method === 'GET') {
    return await handleMemberProfile(env, url.searchParams.get('id'));
  } else if (path === '/api/calendar-committees' && request.method === 'GET') {
    return await handleCalendarCommittees(env);
  } else if (path === '/api/committee-site' && request.method === 'GET') {
    return await handleCommitteeSite(env, url.searchParams.get('code'));
  } else if (path === '/api/committee-event' && request.method === 'GET') {
    return await handleCommitteeEvent(env, url.searchParams.get('id'));
  } else if (path === '/api/senate/committee-meetings' && request.method === 'GET') {
    return await handleSenateCommitteeMeetings(env);
  } else if (path === '/api/senate/nomination-hearings' && request.method === 'GET') {
    return await handleSenateNominationHearings(env);
  } else if (path === '/api/senate/amendments' && request.method === 'GET') {
    return await handleSenateAmendments(env, url.searchParams.get('id'));
  } else if (path === '/api/pipeline' && request.method === 'GET') {
    return await withFastFlag(await withHandBillChanges(await handleChamberPipeline(env, url.searchParams.get('board')), env, url.searchParams.get('board')), env);
  } else if (path === '/api/senate/treaties' && request.method === 'GET') {
    return await handleSenateTreaties(env);
  } else if (path === '/api/committee-meetings' && request.method === 'GET') {
    return await handleCommitteeMeetings(request, env);
  } else if (path === '/api/appropriations-packages' && request.method === 'GET') {
    return await handleApproPackages(env, url);
  } else if (path === '/api/appropriations-markups' && request.method === 'GET') {
    return await handleApproMarkups(env, url);
  } else if (path === '/api/appropriations' && request.method === 'GET') {
    return await handleAppropriations(env);
  } else if (/^\/api\/og\/[a-z0-9]+\.png$/.test(path) && request.method === 'GET') {
    return await handleOgImage(env, path.slice('/api/og/'.length, -'.png'.length), url);
  } else if (path === '/api/special-rule' && request.method === 'GET') {
    return await handleSpecialRule(env, url.searchParams.get('n'));
  } else if (path === '/api/discharge-calendar' && request.method === 'GET') {
    return await handleDischargeCalendar(env);
  } else if (path === '/api/privileged-resolutions' && request.method === 'GET') {
    return await handlePrivilegedResolutions(env);
  } else if (path === '/api/discharge-petition' && request.method === 'GET') {
    return await handleDischargePetition(env, url.searchParams.get('id'));
  } else if (path === '/api/discharge-petitions' && request.method === 'GET') {
    return await handleDischargePetitions(env);
  } else if (path === '/api/bill-source' && request.method === 'GET') {
    return await handleBillSource(request, env);
  } else if (path === '/api/bills-source' && request.method === 'GET') {
    return await handleBillsSource(request, env);
  } else if (path === '/api/voting-days' && request.method === 'GET') {
    return await handleVotingDays(env);
  } else if (path === '/api/airport-delays' && request.method === 'GET') {
    return await handleAirportDelays();
  } else if (path === '/api/member-data' && request.method === 'GET') {
    return await handleMemberData(env);
  } else if (path === '/api/senate/nominations' && request.method === 'GET') {
    return handleSenateNominations(env);
  } else if (path === '/api/senate/desks' && request.method === 'GET') {
    return handleSenateDesks(env);
  } else if (path === '/api/senate/quorum' && request.method === 'GET') {
    return handleSenateQuorum(env);
  } else if (path === '/api/senate/hls-url' && request.method === 'GET') {
    return await handleSenateHlsUrl();
  } else if (path === '/api/senate/proceedings' && request.method === 'GET') {
    return handleSenateProceedings(env);
  } else if (path === '/api/senate/stages' && request.method === 'GET') {
    return handleSenateStages(env);
  } else if (path === '/api/senate/stages-source' && request.method === 'GET') {
    return handleSenateStagesSource(env);
  } else if (path === '/api/senate/nominations-source' && request.method === 'GET') {
    return handleSenateNominationsSource(env, url.searchParams.get('stage') || '');
  } else if (path === '/api/senate/session-days-source' && request.method === 'GET') {
    return handleSenateSessionDaysSource(request, env);
  } else if (path === '/api/senate/bill' && request.method === 'GET') {
    return handleSenateBill(env, url.searchParams.get('id'), url.searchParams.get('congress'));
  } else if (path === '/api/senate/floor-schedule' && request.method === 'GET') {
    return handleSenateFloorSchedule(env);
  } else if (path === '/api/senate/calendar' && request.method === 'GET') {
    return handleSenateCalendar(env);
  } else if (path === '/api/senate/absences' && request.method === 'GET') {
    return handleSenateAbsences(env);
  } else if (path === '/api/senate/schedule' && request.method === 'GET') {
    return handleSenateSchedule(env);
  } else if (path === '/api/senate/roster' && request.method === 'GET') {
    return handleSenateRoster(env);
  } else if (path === '/api/senate/leadership' && request.method === 'GET') {
    return handleSenateLeadership(env);
  } else if (path === '/api/senate/seniority' && request.method === 'GET') {
    return handleSenateSeniority(env);
  } else if (path === '/api/senate/votes' && request.method === 'GET') {
    return handleSenateVotes(env);
  } else if (path === '/api/congress-index' && request.method === 'GET') {
    return await handleCongressIndex();
  } else if (path === '/api/tweets' && request.method === 'GET') {
    const twitterUser = url.searchParams.get('user');
    if (twitterUser) {
      // A Twitter handle and nothing else: the value becomes a path on the Nitter instances, and each call is up to five requests to them.
      const handle = twitterUser.replace(/^@/, '');
      if (!/^\w{1,15}$/.test(handle)) return badRequest('not a Twitter handle');
      return await handleUserTweets(handle);
    }
    return await handleTweets(env);
  } else if (path === '/api/img-proxy' && request.method === 'GET') {
    return await handleImageProxy(request);
  } else if (path === '/api/casualty-list' && request.method === 'GET') {
    return await handleCasualtyList(env);
  } else if (path === '/api/rules' && request.method === 'GET') {
    return await handleRules(request, env);
  } else if (path === '/api/whip-floor-updates' && request.method === 'GET') {
    return await handleWhipFloorUpdates(env, url.searchParams.get('asof'));
  } else if (path === '/api/whip-notices-feed' && request.method === 'GET') {
    return await handleWhipNoticesFeed(env, url.searchParams.get('asof'));
  } else if (path === '/api/whip-notices-raw' && request.method === 'GET') {
    return await handleWhipNoticesRaw(env);
  } else if (path === '/api/whip-notices' && request.method === 'GET') {
    return await handleWhipNotices(env);
  } else if (path === '/api/amendments' && request.method === 'GET') {
    return await handleAmendments(request, env);
  } else if (path.startsWith('/api/ask') && request.method === 'GET') {
    return await handleAsk(request, env);
  } else if (path === '/api/leadership' && request.method === 'GET') {
    return await handleLeadership(env);
  } else if (path === '/api/house-calendar' && request.method === 'GET') {
    return await handleHouseCalendar(env, url.searchParams.get('date'));
  } else if (path === '/api/last-session-date' && request.method === 'GET') {
    return await handleLastSessionDate(request);
  } else if (path === '/api/replay-day' && request.method === 'GET') {
    return await handleReplayDay(request, env);
  } else if (path === '/api/replay-probe' && request.method === 'GET') {
    return await handleReplayProbe(request, env);
  } else if (path === '/api/roll-log' && request.method === 'GET') {
    return await handleRollLogGet(env);
  } else if (path === '/api/cold-start-bundle' && request.method === 'GET') {
    return await handleColdStartBundle(env);
  } else if (path === '/api/roll-log-seed' && request.method === 'GET') {
    // Admin: backfill roll-log KV from Clerk XMLs so the vote-series can show absences.
    // Each call fetches up to 30 Clerk XMLs and writes to KV, so it is authenticated.
    //
    // Usage: curl -H "Authorization: Bearer $TOKEN" .../api/roll-log-seed
    //          → auto-discovers the latest 20 rolls via the congress index
    //        add ?rolls=218,219,220 to seed specific rolls instead.
    if (!adminAuthorized(request, env)) return notFound(request);
    if (!env?.HLS_CACHE) return new Response(JSON.stringify({ error: 'no KV' }), { headers: CORS_HEADERS });
    const rollsParam = url.searchParams.get('rolls');
    let rollsToFetch = [];
    let latestFound = null;
    let idxFirstLine = null;
    if (rollsParam) {
      rollsToFetch = rollsParam.split(',').map(n => parseInt(n.trim(), 10)).filter(n => n > 0 && n < 10000);
    } else {
      try {
        const idxYear = Number(getTodayDateET().slice(0, 4));
        const idxHtml = await fetchRSSFeed(globalThis.ClerkVotes.listUrl(idxYear));
        idxFirstLine = idxHtml.slice(0, 300); // for diagnostics
        // Same reader as handleCongressIndex
        const firstRoll = globalThis.ClerkVotes.parseRolls(idxHtml, idxYear)[0];
        latestFound = firstRoll ? parseInt(firstRoll.rollNumber, 10) : null;
        if (latestFound) {
          for (let n = Math.max(1, latestFound - 19); n <= latestFound; n++) rollsToFetch.push(n);
        }
      } catch(e) {
        return new Response(JSON.stringify({ error: 'congress-index fetch failed', detail: String(e) }), { status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
      }
    }
    if (!rollsToFetch.length) return new Response(JSON.stringify({ error: 'no rolls to seed', latestFound, idxFirstLine }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
    const seedYear = Number(getTodayDateET().slice(0, 4));
    const SEED_MONTHS = { Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11 };
    const xmlTagVal = (xml, name) => { const m = xml.match(new RegExp(`<${name}[^>]*>([^<]*)<\\/${name}>`)); return m ? m[1].trim() : null; };
    const batch = rollsToFetch.slice(0, 30);
    // Fetch all in parallel; surface errors instead of swallowing them
    const fetched = await Promise.allSettled(batch.map(async n => {
      try {
        const xml = await fetchRSSFeed(`https://clerk.house.gov/evs/${seedYear}/roll${n}.xml`);
        return { n, xml, ok: true };
      } catch(e) { return { n, ok: false, error: String(e) }; }
    }));
    const byKey = {};
    const results = [];
    const errors = [];
    const skipped = [];
    for (const res of fetched) {
      const val = res.value;
      if (!val) continue;
      if (!val.ok) { errors.push({ roll: val.n, error: val.error }); continue; }
      const { n, xml } = val;
      const bill       = xmlTagVal(xml, 'legis-num');
      const question   = xmlTagVal(xml, 'vote-question');
      const actionDate = xmlTagVal(xml, 'action-date'); // e.g. "Jun 12, 2026"
      // Clerk XML action-date format: "4-Jun-2026" (DD-Mon-YYYY)
      const dp = actionDate?.match(/(\d{1,2})-(\w{3})-(\d{4})/);
      if (!dp) { skipped.push({ roll: n, actionDate, reason: 'no-date' }); continue; }
      const mon = SEED_MONTHS[dp[2]];
      if (mon === undefined) { skipped.push({ roll: n, actionDate, reason: 'unknown-month' }); continue; }
      const dy = parseInt(dp[1], 10), yr = parseInt(dp[3], 10);
      const dateKey = `roll-log-${yr}${String(mon+1).padStart(2,'0')}${String(dy).padStart(2,'0')}`;
      const c = {
        D: {yeas:0,nays:0,present:0,notVoting:0},
        R: {yeas:0,nays:0,present:0,notVoting:0},
        I: {yeas:0,nays:0,present:0,notVoting:0},
        T: {yeas:0,nays:0,present:0,notVoting:0},
      };
      const rvRe = /<recorded-vote>([\s\S]*?)<\/recorded-vote>/g;
      let rv;
      while ((rv = rvRe.exec(xml)) !== null) {
        const pm = rv[1].match(/party="([^"]+)"/);
        const vm = rv[1].match(/<vote>([^<]+)<\/vote>/);
        if (!pm || !vm) continue;
        const p = pm[1];
        const v = vm[1].trim();
        const cat = v === 'Yea' ? 'yeas' : v === 'Nay' ? 'nays' : v === 'Present' ? 'present' : v === 'Not Voting' ? 'notVoting' : null;
        if (!cat) continue;
        c.T[cat]++;
        if (p === 'D') c.D[cat]++; else if (p === 'R') c.R[cat]++; else if (p === 'I') c.I[cat]++;
      }
      const entry = { roll: n, bill, question, totals: c.T, dem: c.D, rep: c.R, ind: c.I, updatedAt: new Date().toISOString() };
      if (!byKey[dateKey]) byKey[dateKey] = [];
      byKey[dateKey].push(entry);
      results.push({ roll: n, dateKey, bill, question, demNV: c.D.notVoting, repNV: c.R.notVoting });
    }
    for (const [key, entries] of Object.entries(byKey)) {
      const existing = await env.HLS_CACHE.get(key, 'json') || { entries: [] };
      const allEntries = existing.entries || [];
      for (const e of entries) {
        const idx = allEntries.findIndex(x => x.roll === e.roll);
        if (idx >= 0) allEntries[idx] = e; else allEntries.push(e);
      }
      if (allEntries.length > 50) allEntries.splice(0, allEntries.length - 50);
      await env.HLS_CACHE.put(key, JSON.stringify({ entries: allEntries }), { expirationTtl: 7 * 24 * 3600 });
    }
    _mSet('roll-log-assembled', '', 0);
    return new Response(JSON.stringify({
      seeded: results.length,
      latestFound,
      tried: rollsToFetch,
      keys: Object.fromEntries(Object.entries(byKey).map(([k, v]) => [k, v.length])),
      results,
      errors,
      skipped,
    }, null, 2), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  } else if (path === '/api/floor-speaker' && request.method === 'GET') {
    return await handleFloorSpeaker(request, env);
  } else if (path === '/api/hls-url' && request.method === 'GET') {
    return await handleHlsUrl(env);
  } else if (path === '/api/domewatch-floor' && request.method === 'GET') {
    return await handleDomeWatchFloor(env);
  } else if (path === '/api/stream/votes/current' && (request.method === 'GET' || (request.method === 'POST' && url.searchParams.has('ping')))) {
    // GET opens the live-vote stream; the page's POST ?ping=<id> every 45 s keeps its connection alive (the coordinator drops a viewer who has not pinged in 2 minutes). The POST used to fall through to 404.
    return await handleDomeWatchStream(request, env);
  } else if (path === '/api/stream/votes/current/status' && request.method === 'GET') {
    const coordinator = await getStreamCoordinator(env);
    return await coordinator.fetch(new Request(`${url.origin}${path}?status=1`, { method: 'POST' }));
  } else if (path.startsWith('/api/congress-index/roll/') && request.method === 'GET') {
    // Handle individual roll call requests; validate to digits only to prevent path traversal
    const rollNumber = path.split('/').pop();
    if (!/^\d{1,6}$/.test(rollNumber)) {
      return new Response('Bad request', { status: 400, headers: CORS_HEADERS });
    }
    return await handleRollCall(rollNumber, url.searchParams.get('year'));
  } else if (path === '/api/status' && request.method === 'GET') {
    return handleSourceStatus(env);
  } else if (path === '/api/health' && request.method === 'GET') {
    const coordinator = await getStreamCoordinator(env);
    const [streamStatus, congress] = await Promise.all([
      coordinator.fetch(new Request(`${url.origin}/api/stream/votes/current/status?status=1`, { method: 'POST' })).then(r => r.json()).catch(() => null),
      checkCongressApiHealth(),
    ]);
    return new Response(JSON.stringify({
      status: 'ok',
      build: WORKER_BUILD,
      data: await dataStatus(env),
      timestamp: new Date().toISOString(),
      sourceOfTruth: 'durable-object',
      stream: streamStatus,
      congress
    }), {
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json'
      }
    });
  } else {
    // Catch-all: return 404 with CORS headers so browsers don't log a CORS error
    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    });
  }
}

// corsForRequest() already echoes an allowed origin back, but only three call
// sites use it; everything else spreads the static CORS_HEADERS, which is pinned
// to the House. Rather than convert every handler, the entry point substitutes
// the header on the way out, against the same ALLOWED_ORIGINS list declared
// above. One allowlist, two consumers.
// Diagnostic: every KV write is logged with the route that caused it and the pattern of its key (digits become #), so a `wrangler tail` shows who is
// spending the day's 1,000 (the account's free-tier limit: past it Cloudflare refuses every write until 00:00 UTC). Reads and deletes pass through untouched.
function countingKv(kv, route) {
  if (!kv || typeof kv.put !== 'function') return kv;
  return new Proxy(kv, {
    get(target, prop) {
      if (prop === 'put') return (key, ...rest) => { console.log(`[KV-PUT] ${route} ${String(key).replace(/\d+/g, '#').slice(0, 48)}`); return target.put(key, ...rest); };
      const v = target[prop];
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

// the staging Worker's stand-in KV: ONE per isolate (a new one per request forgot everything the moment the request ended, so nothing saved on staging could be read back)
let _stagingKv = null;
// The admin-set keys: kept in a Durable Object on staging (its storage survives redeploys), so a notice typed there is not lost every time staging is rebuilt. Everything else (caches) stays in memory.
const STAGING_PERSISTED = /^(live-bills|approps-overrides|approps-attached|whats-new|bill-overrides|panel-notices|committee-marks|whip-label|fast-path|bills-build)-v\d+$/;
function stagingKv(env) {
  const mem = (_stagingKv ||= globalThis.MemoryKv());
  const stub = () => env.DOMEWATCH_STREAM_COORDINATOR.get(env.DOMEWATCH_STREAM_COORDINATOR.idFromName('staging-admin-kv'));
  const call = (key, init) => stub().fetch('https://kv.internal/?kv=' + encodeURIComponent(key), init);
  const keep = (k) => STAGING_PERSISTED.test(String(k)) && env.DOMEWATCH_STREAM_COORDINATOR;
  return {
    ...mem,
    async get(key, type) {
      if (!keep(key)) return mem.get(key, type);
      const r = await call(key, { method: 'GET' });
      if (r.status !== 200) return null;
      const t = await r.text();
      return (type === 'json' || (type && type.type === 'json')) ? JSON.parse(t) : t;
    },
    async put(key, value, opts) {
      if (!keep(key)) return mem.put(key, value, opts);
      await call(key, { method: 'PUT', body: typeof value === 'string' ? value : String(value) });
    },
    async delete(key) { if (!keep(key)) return mem.delete(key); await call(key, { method: 'DELETE' }); },
  };
}

export default {
  async fetch(request, env, ctx) {
    _ctx = ctx || null;
    // STAGING (wrangler.toml [env.staging]) has no KV namespace, so nothing it does can spend the account's 1,000 daily KV writes: a Map stands in, per isolate, and the code above it needs no change.
    if (env && env.STAGING === '1' && !env.HLS_CACHE) env = { ...env, HLS_CACHE: stagingKv(env) };
    env = { ...env, HLS_CACHE: countingKv(env?.HLS_CACHE, new URL(request.url).pathname.replace(/\d+/g, '#').slice(0, 60)) };
    // A handler that throws (every cached route does when its upstream fails and nothing is held) used to
    // escape here, and Cloudflare answers that with its own error page, which carries no CORS headers: the
    // browser then reports "not allowed by Access-Control-Allow-Origin" and hides the real status, which is
    // how an upstream hiccup on /api/member-data looked like a CORS misconfiguration. Caught here it is an
    // ordinary JSON 500, which the code below labels with the caller's origin like any other response.
    let res;
    try {
      res = await timed('route ' + new URL(request.url).pathname.replace(/\d+/g, '#').slice(0, 50), () => handleRequest(request, env));
    } catch (e) {
      console.error('[worker] unhandled', request.method, new URL(request.url).pathname, e && e.message);
      // The reason is the handler's own ("house calendar: HTTP 503") and the board shows it, so it stays; the Congress.gov key, which rides in request
      // addresses, is taken out of it in case a runtime error ever quotes one.
      res = new Response(JSON.stringify({ error: 'internal error' }), {
        status: 500, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
    const origin = request.headers.get('Origin');
    // A WebSocket upgrade cannot be rebuilt and has no body to pass through.
    if (res.status === 101 || res.webSocket) return res;

    const allowed = origin && ALLOWED_ORIGINS.has(origin);
    const current = res.headers.get('Access-Control-Allow-Origin');
    const needsOrigin = allowed && current !== origin;
    // Vary goes on EVERY response that could differ by origin, not only the
    // ones rewritten here.
    //
    // Without it the House response -- which is already correct and so used to
    // be returned untouched -- carried no Vary at all, so a shared cache was
    // free to hand that House-pinned header to a Senate request. The Senate
    // board's airport panel failed intermittently for exactly that reason: it
    // calls the /house-floor/ endpoint, and whether it worked depended on who
    // had warmed the cache. The responses set Cache-Control: public, so this is
    // not hypothetical.
    const needsVary = !/\bOrigin\b/i.test(res.headers.get('Vary') || '');
    if (!needsOrigin && !needsVary) return res;

    // Headers on a constructed Response are immutable, so rebuild. Passing
    // res.body through rather than reading it keeps SSE streaming.
    const headers = new Headers(res.headers);
    if (needsOrigin) headers.set('Access-Control-Allow-Origin', origin);
    const vary = headers.get('Vary');
    if (!vary) headers.set('Vary', 'Origin');
    else if (!/\bOrigin\b/i.test(vary)) headers.set('Vary', `${vary}, Origin`);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }
};

export class DomeWatchStreamCoordinator {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    // The DO has its own isolate and never runs handleRequest(), so nothing else
    // would ever populate the API-key / Congress-number globals here.
    initRuntimeGlobals(env);
    // Map<connectionId, { controller, lastPingAt }>
    this.clients = new Map();
    this.upstreamReader = null;
    this.upstreamConnected = false;
    this.upstreamReconnects = 0;
    this.lastEventAt = null;
    this.currentEventId = 0;
    this.encoder = new TextEncoder();
    this.heartbeatInterval = null;
    this.proceedingsTimeout = null;
    this.floorTimeout = null;
    this._floorStatusValue = null; // last known now.value from DomeWatch floor endpoint
    this._lastPollFast = null;     // last broadcast poll-mode state (null = not yet sent)
    this._lastActiveRollSnapshot = null; // { roll, entry }; buffered in memory each tick while a vote is active; written to KV once, when it closes
    this.dataIntervals = new Map(); // name → intervalId
    this.dataCache = new Map();     // name → last JSON string (change detection)
    this.nextClientId = 1;
    this.health = {
      sourceOfTruth: true,
      upstreamConnected: false,
      connectedClients: 0,
      upstreamReconnects: 0,
      lastEventAt: null,
      lastError: null
    };
  }

  startHeartbeat() {
    if (this.heartbeatInterval) return;
    this.heartbeatInterval = setInterval(() => {
      // A closed browser is dropped by the stream's cancel, or by broadcast() when a write to it fails (this heartbeat is one). Clients no longer ping: each ping cost two requests of the free daily quota.
      if (this.clients.size === 0) {
        clearInterval(this.heartbeatInterval);
        this.heartbeatInterval = null;
        clearTimeout(this.proceedingsTimeout);
        this.proceedingsTimeout = null;
        clearTimeout(this.floorTimeout);
        this.floorTimeout = null;
        for (const id of this.dataIntervals.values()) clearInterval(id);
        this.dataIntervals.clear();
        return;
      }
      this.broadcast(`: heartbeat\n\n`);
    }, 55000);
  }

  // Returns true if current ET time is within assumed House business hours (M–F 8:55am–8pm).
  // Used as a fallback when floor status is unknown; outside these hours we default to slow mode.
  _inBusinessHours() {
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
    const day = now.getDay(); // 0=Sun, 6=Sat
    if (day === 0 || day === 6) return false;
    const mins = now.getHours() * 60 + now.getMinutes();
    return mins >= 535 && mins < 1200; // 8:55am=535, 8:00pm=1200
  }

  // Returns true if the dashboard should poll fast, based on last known floor status
  // combined with a business-hours schedule as a safety net.
  // Fast = floor actively doing something, OR (recess/unknown AND inside business hours).
  // Slow = adjourned for the day (house_not_in_session), OR recess/unknown outside business hours.
  // Recess defers to the schedule rather than forcing slow: the House routinely recesses
  // mid-session and is expected to resume, so a recess during business hours stays fast.
  _shouldPollFast() {
    const s = this._floorStatusValue;
    if (s === 'house_not_in_session') return false;                  // adjourned → slow regardless of clock
    if (s === null || s === 'recess') return this._inBusinessHours(); // recess/unknown → defer to schedule
    return true;                                                     // any other known status → actively in session → fast
  }

  startProceedingsBroadcast() {
    if (this.proceedingsTimeout !== null) return;
    // Fetch proceedings directly from House.gov RSS; bypasses the Worker entirely,
    // saving ~17k Worker requests/day (one self-call per 5s × 86400s/day).
    const FAST_MS = 5_000;
    const SLOW_MS = 3 * 60_000;
    const poll = async () => {
      this.proceedingsTimeout = null;
      if (this.clients.size === 0) return; // heartbeat will clear; don't reschedule
      initRuntimeGlobals(this.env);
      try {
        // Direct in-process call; same code path as /api/proceedings, no self-fetch.
        const resp = await handleProceedings(new Request('https://internal/api/proceedings'), this.env);
        if (resp.ok) {
          const result = await resp.json();
          if (result.items?.length) {
            await this.broadcast(`event: proceedings\ndata: ${JSON.stringify({ items: result.items })}\n\n`);
            this.applyProceedingsTallies(result.items).catch(() => {});
          }
        }
      } catch { /* non-critical */ }
      if (this.clients.size > 0) {
        this.proceedingsTimeout = setTimeout(poll, this._shouldPollFast() ? FAST_MS : SLOW_MS);
      }
    };
    this.proceedingsTimeout = setTimeout(poll, 0); // run immediately
  }

  // A roll's tally in the Clerk's proceedings is the House's own count: remember it (a roll that settles later takes it) and put it into a roll already saved. Only a tally that is
  // new or has changed does any work, so a quiet feed costs nothing.
  async applyProceedingsTallies(items) {
    this._clerkTallies = this._clerkTallies || {};
    for (const t of parseProceedingsTallies(items)) {
      const seen = this._clerkTallies[t.roll];
      if (seen && seen.yeas === t.yeas && seen.nays === t.nays) continue;
      this._clerkTallies[t.roll] = t;
      await patchRollLogEntry(t, this.env);
    }
  }

  // Polls the DomeWatch floor REST endpoint and broadcasts as event: floor.
  // Interval adapts: fast (10s) when House is in session, slow (3 min) when not.
  startFloorBroadcast() {
    if (this.floorTimeout !== null) return;
    const FAST_MS = 10_000;
    const SLOW_MS = 3 * 60_000;
    const poll = async () => {
      this.floorTimeout = null;
      if (this.clients.size === 0) return; // heartbeat will clear; don't reschedule
      initRuntimeGlobals(this.env);
      try {
        // Direct in-process call; same code path as /api/domewatch-floor, no self-fetch.
        const resp = await handleDomeWatchFloor(this.env);
        if (resp.ok) {
          const json = await resp.text();
          // Update cached floor status for adaptive polling decisions
          let parsed = null;
          try { parsed = JSON.parse(json); this._floorStatusValue = parsed?.now?.value ?? null; } catch {}
          // Track roll-log transitions directly from the DO's own poll state; see
          // trackRollLogTransition below for why this replaces a write on every tick.
          if (parsed) this.trackRollLogTransition(parsed).catch(() => {});
          if (this.dataCache.get('floor') !== json) {
            this.dataCache.set('floor', json);
            await this.broadcast(`event: floor\ndata: ${json}\n\n`);
          }
        }
      } catch { /* non-critical */ }
      if (this.clients.size > 0) {
        const fast = this._shouldPollFast();
        const nextMs = fast ? FAST_MS : SLOW_MS;
        this.floorTimeout = setTimeout(poll, nextMs);
        // Broadcast poll-mode event when state changes so the dashboard can reflect it
        if (this._lastPollFast !== fast) {
          this._lastPollFast = fast;
          const s = this._floorStatusValue;
          const reason = s !== null ? s : 'schedule';
          this.broadcast(`event: poll-mode\ndata: ${JSON.stringify({ fast, reason, intervalMs: nextMs })}\n\n`).catch(() => {});
        }
      }
    };
    this.floorTimeout = setTimeout(poll, 0); // run immediately
  }

  // Buffers the latest snapshot of the currently-active roll in memory on every 10s
  // poll tick (no KV I/O; just an instance variable) and writes it to KV exactly once,
  // on the tick where that roll is no longer active (status changed away from
  // vote/voting, or a different roll number appeared). Replaces writing on every tally
  // change throughout a vote, which produced dozens of KV writes per roll for data that
  // was only ever read back out once the vote closed anyway (getActiveRollNumber()
  // client-side deliberately treats the currently-active roll as unresolved either way).
  async trackRollLogTransition(data) {
    const status = data.currentStatus?.value || data.now?.value;
    const roll = (data.roll_call || data.rollCall)?.number ?? null;
    const isActive = (status === 'vote' || status === 'voting') && !!roll;
    const prev = this._lastActiveRollSnapshot;

    const settle = async (entry) => {
      const t = this._clerkTallies && this._clerkTallies[String(entry.roll)];
      await writeRollLogEntry(t ? withClerkTally(entry, t) : { ...entry, provisional: false }, this.env);
      this._lastActiveRollSnapshot = null;
    };

    if (isActive) {
      if (prev && prev.roll !== roll) {
        // A different roll became active; the one we were tracking just closed.
        await settle(prev.entry);
      }
      this._lastActiveRollSnapshot = { roll, entry: buildRollLogEntry(data), key: null, quiet: 0 };
    } else if (prev) {
      // The vote is over. DomeWatch keeps the closed roll's tally in its feed, and a vote can still change in the last seconds (211-211 became 212-211 after the clock hit
      // 0:00, between two of our polls), so the result is the last tally DomeWatch shows for this roll once it has stopped moving for two polls, not the last one seen
      // while the vote was open. The Clerk's own file posts only after the whole series, too late to be the source.
      const same = roll !== null && String(roll) === String(prev.roll);
      const entry = same ? buildRollLogEntry(data) : null;
      const total = entry ? entry.totals.yeas + entry.totals.nays : 0;
      if (!entry || !total) { await settle(prev.entry); return; }
      const key = JSON.stringify(entry.totals) + JSON.stringify(entry.dem) + JSON.stringify(entry.rep);
      const prevKey = prev.key ?? JSON.stringify(prev.entry.totals) + JSON.stringify(prev.entry.dem) + JSON.stringify(prev.entry.rep);
      const quiet = key === prevKey ? prev.quiet + 1 : 0;
      this._lastActiveRollSnapshot = { roll: prev.roll, entry, key, quiet, polls: (prev.polls || 0) + 1 };
      if (quiet >= 2 || this._lastActiveRollSnapshot.polls >= 12) await settle(entry);
    }
  }

  // Polls low-frequency data sources once per interval for ALL connected clients,
  // then broadcasts via SSE. Eliminates per-user Worker requests for these endpoints.
  startDataBroadcasts() {
    // Simple single-URL sources; direct in-process handler calls, no self-fetch.
    const sources = [
      { name: 'tweets',        handler: () => handleTweets(this.env),      ms: 10 * 60 * 1000 },
      { name: 'airportdelays', handler: () => handleAirportDelays(),       ms: 30 * 60 * 1000 },
      { name: 'housemakeup',   handler: () => handleMemberData(this.env),  ms: 30 * 60 * 1000 },
    ]; // bluesky removed; ticker is hidden (display:none)
    for (const { name, handler, ms } of sources) {
      if (this.dataIntervals.has(name)) continue;
      const poll = async () => {
        if (this.clients.size === 0) return;
        initRuntimeGlobals(this.env);
        try {
          const resp = await handler();
          if (!resp.ok) return;
          const json = await resp.text();
          if (this.dataCache.get(name) === json) return; // unchanged, skip broadcast
          this.dataCache.set(name, json);
          await this.broadcast(`event: ${name}\ndata: ${json}\n\n`);
        } catch { /* non-critical */ }
      };
      poll(); // run immediately on first client connect
      this.dataIntervals.set(name, setInterval(poll, ms));
    }

    // Bills; combines three endpoints into one SSE event so the browser gets
    // bills + rules + whip recs in a single push.
    if (!this.dataIntervals.has('bills')) {
      // Built from the SOURCE every time, never through handleBills: that serves a stored copy for up to an hour (kvFreshTtl 3600), so the page was up to an hour behind the floor
      // (17 November 2026: H.R. 9600 had its yeas and nays ordered at 4:44 PM and the data built at 4:38 PM were still being served at 4:54). One instance builds, a rebuild is about
      // twenty Congress.gov calls late in a week, and it runs every ten minutes and whenever the Clerk's floor log changes. The result is written back for the plain route (below).
      const pollBills = async () => {
        if (this.clients.size === 0) return;
        if (this._billsBuilding) return;   // a rebuild is already running: the timer, the Clerk's log and a new visitor can all ask at once
        this._billsBuilding = true;
        initRuntimeGlobals(this.env);
        try {
          // Direct in-process handler calls, no self-fetch.
          const [billsResp, rulesResp, whipResp] = await Promise.all([
            timed('bills rebuild', () => _fetchBills(new Request('https://internal/api/bills'), this.env)),
            timed('rules (cache or read)', () => handleRules(new Request('https://internal/api/rules'), this.env)),
            handleWhipNotices(this.env),
          ]);
          if (!billsResp.ok) { await noteBillsBuild(this.env, { ok: false, error: `bills build answered ${billsResp.status}: ${(await billsResp.text().catch(() => '')).slice(0, 120)}` }, this._buildNote ||= {}); return; }   // bills are essential; skip if unavailable
          await noteBillsBuild(this.env, { ok: true }, this._buildNote ||= {});
          this._billsBuiltAt = Date.now();   // built from the source just now, changed or not
          const bills = await billsResp.text();
          const rules = rulesResp.ok  ? await rulesResp.text()  : null;
          const whip  = whipResp.ok   ? await whipResp.text()   : null;
          // Change detection: skip broadcast if nothing changed
          const cacheKey = bills + '|' + (rules || '') + '|' + (whip || '');
          if (this.dataCache.get('bills') === cacheKey) return;
          this.dataCache.set('bills', cacheKey);
          // The plain route and the first load read the same key through handleBills: hand them this build, not the hour-old copy.
          if (billsResp.headers.get(KV_NO_STORE_HEADER) !== '1') await storeBillsBuild(this.env, bills);
          const payload = JSON.stringify({
            bills: JSON.parse(bills),
            rules: rules ? JSON.parse(rules) : null,
            whip:  whip  ? JSON.parse(whip)  : null,
          });
          this.dataCache.set('bills-payload', payload); // cached for immediate replay to new clients
          await this.broadcast(`event: bills\ndata: ${payload}\n\n`);
        } catch (e) { await noteBillsBuild(this.env, { ok: false, error: `bills build threw: ${e && e.message}` }, this._buildNote ||= {}); } finally { this._billsBuilding = false; }
      };
      this._pollBills = pollBills;
      pollBills();
      this.dataIntervals.set('bills', setInterval(pollBills, 10 * 60 * 1000));

      // The ten-minute rebuild left a floor action up to ten minutes late on the page (17 November 2026: the yeas and nays were ordered on H.R. 9600 at 4:44 PM and the card said
      // "scheduled" at 4:48). Every minute the Clerk's floor log for today is read (one small page) and the bills are rebuilt the moment it has changed.
      if (!this.dataIntervals.has('bills-watch')) {
        let lastSig = null;
        const watchProceedings = async () => {
          if (this.clients.size === 0) return;
          initRuntimeGlobals(this.env);
          try {
            const ymd = getTodayDateET();
            const r = await fetch(`https://clerk.house.gov/FloorSummary/ViewFloorActions?date=${ymd.slice(4, 6)}%2F${ymd.slice(6, 8)}%2F${ymd.slice(0, 4)}`, { headers: BOT_HEADERS, signal: AbortSignal.timeout(8000) });
            if (!r.ok) return;
            const sig = proceedingsSignature(await r.text());
            const changed = lastSig !== null && sig !== lastSig;
            lastSig = sig;
            if (changed) await pollBills();
          } catch { /* the ten-minute rebuild still runs */ }
        };
        this.dataIntervals.set('bills-watch', setInterval(watchProceedings, 60 * 1000));
      }
    }

    // Whip notices; combines floor updates (Firestore) and daily/nightly/weekly notices
    // (Democratic Whip). Single DO poll for all connected clients replaces per-client REST calls.
    if (!this.dataIntervals.has('whip-feed')) {
      const pollWhip = async () => {
        if (this.clients.size === 0) return;
        initRuntimeGlobals(this.env);
        try {
          // Direct in-process handler calls, no self-fetch.
          const [floorResp, noticesResp] = await Promise.all([
            handleWhipFloorUpdates(this.env),
            handleWhipNoticesFeed(this.env),
          ]);
          const floor   = floorResp.ok   ? await floorResp.json()   : { items: [] };
          const notices = noticesResp.ok ? await noticesResp.json() : { items: [] };
          const payload = JSON.stringify({ floor: floor.items || [], notices: notices.items || [] });
          if (this.dataCache.get('whip-feed') === payload) return; // unchanged, skip broadcast
          this.dataCache.set('whip-feed', payload);
          await this.broadcast(`event: whip-feed\ndata: ${payload}\n\n`);
        } catch { /* non-critical */ }
      };
      pollWhip(); // run immediately on first client connect
      this.dataIntervals.set('whip-feed', setInterval(pollWhip, 2 * 60 * 1000));
    }

    // Roll log; push to all clients so new vote entries are reflected without a page reload.
    // Poll every 30s (same cadence as the floor cache); change detection skips no-op broadcasts.
    if (!this.dataIntervals.has('roll-log')) {
      const pollRollLog = async () => {
        if (this.clients.size === 0) return;
        initRuntimeGlobals(this.env);
        try {
          // Direct in-process call, no self-fetch.
          const resp = await handleRollLogGet(this.env);
          if (!resp.ok) return;
          const json = await resp.text();
          if (this.dataCache.get('roll-log') === json) return;
          this.dataCache.set('roll-log', json);
          await this.broadcast(`event: roll-log\ndata: ${json}\n\n`);
        } catch { /* non-critical */ }
      };
      pollRollLog();
      this.dataIntervals.set('roll-log', setInterval(pollRollLog, 30 * 1000));
    }

    // Casualty list; members not returning next term. Changes at most a few times per Congress.
    // Long interval (6h); change detection ensures no unnecessary broadcasts.
    if (!this.dataIntervals.has('casualty-list')) {
      const pollCasualty = async () => {
        if (this.clients.size === 0) return;
        initRuntimeGlobals(this.env);
        try {
          // Direct in-process call, no self-fetch.
          const resp = await handleCasualtyList(this.env);
          if (!resp.ok) return;
          const json = await resp.text();
          if (this.dataCache.get('casualty-list') === json) return;
          this.dataCache.set('casualty-list', json);
          await this.broadcast(`event: casualty-list\ndata: ${json}\n\n`);
        } catch { /* non-critical */ }
      };
      pollCasualty();
      this.dataIntervals.set('casualty-list', setInterval(pollCasualty, 6 * 60 * 60 * 1000));
    }
  }

  // Immediately replays any cached data to a newly connected client so they don't
  // have to wait for the next polling interval (up to 10 min for bills).
  sendCachedDataToClient(controller) {
    const enc = this.encoder;
    const send = (eventName, data) =>
      controller.enqueue(enc.encode(`event: ${eventName}\ndata: ${data}\n\n`));
    const floor    = this.dataCache.get('floor');
    const bills    = this.dataCache.get('bills-payload');
    const tweets   = this.dataCache.get('tweets');
    const delays   = this.dataCache.get('airportdelays');
    const makeup   = this.dataCache.get('housemakeup');
    const whipFeed = this.dataCache.get('whip-feed');
    if (floor)    send('floor',         floor);
    if (bills)    send('bills',         bills);
    if (tweets)   send('tweets',        tweets);
    if (delays)   send('airportdelays', delays);
    if (makeup)   send('housemakeup',   makeup);
    if (whipFeed) send('whip-feed',     whipFeed);
    const rollLogData  = this.dataCache.get('roll-log');
    const casualtyData = this.dataCache.get('casualty-list');
    if (rollLogData)  send('roll-log',      rollLogData);
    if (casualtyData) send('casualty-list', casualtyData);
    // Send current poll-mode so new clients don't have to wait for the next mode change
    if (this._lastPollFast !== null) {
      const s = this._floorStatusValue;
      const reason = s !== null ? s : 'schedule';
      const intervalMs = this._lastPollFast ? 10_000 : 3 * 60_000;
      send('poll-mode', JSON.stringify({ fast: this._lastPollFast, reason, intervalMs }));
    }
  }

  async fetch(request) {
    initRuntimeGlobals(this.env);
    const url = new URL(request.url);
    const cors = corsForRequest(request);
    if (request.method === 'POST' && url.searchParams.has('status')) {
      return new Response(JSON.stringify(this.getStatus()), {
        headers: {
          'Content-Type': 'application/json',
          ...cors
        }
      });
    }

    // STAGING ONLY: the admin-set values (notices, What's new, overrides) live in this object's own storage so they survive a redeploy; see stagingKv()
    if (url.searchParams.has('kv') && this.env?.STAGING === '1') {
      const key = url.searchParams.get('kv');
      if (request.method === 'GET') {
        const v = await this.state.storage.get(key);
        return new Response(v == null ? null : String(v), { status: v == null ? 404 : 200 });
      }
      if (request.method === 'PUT') { await this.state.storage.put(key, await request.text()); return new Response(null, { status: 204 }); }
      if (request.method === 'DELETE') { await this.state.storage.delete(key); return new Response(null, { status: 204 }); }
    }

    // Ping endpoint; browser POSTs here every 45s to prove it's still alive.
    if (request.method === 'POST' && url.searchParams.has('ping')) {
      const id = url.searchParams.get('ping');
      const entry = this.clients.get(id);
      if (entry) entry.lastPingAt = Date.now();
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method !== 'GET') {
      return new Response('Method Not Allowed', { status: 405, headers: cors });
    }

    const clientId = String(this.nextClientId++);
    let removed = false;

    const removeClient = () => {
      if (!removed) {
        removed = true;
        this.clients.delete(clientId);
        this.syncHealth();
      }
    };

    const readable = new ReadableStream({
      start: (controller) => {
        this.clients.set(clientId, { controller, lastPingAt: Date.now() });
        this.syncHealth();
        // Tell the client whether roll-log/whip-feed were actually cached (a DO that's
        // been warm since an earlier client connected) or not (freshly instantiated;
        // startDataBroadcasts()'s first poll hasn't resolved yet). The client uses this
        // to decide whether it needs its own REST fallback fetch, instead of firing one
        // unconditionally on every connect regardless of whether SSE will cover it.
        const rollLogCold = !this.dataCache.get('roll-log');
        const whipFeedCold = !this.dataCache.get('whip-feed');
        controller.enqueue(this.encoder.encode(
          `event: connected\ndata: ${JSON.stringify({ ok: true, sourceOfTruth: true, clientId, rollLogCold, whipFeedCold })}\n\n`
        ));
        this.sendCachedDataToClient(controller); // replay any cached state immediately
        this.startHeartbeat();
        this.startProceedingsBroadcast();
        this.startFloorBroadcast();
        this.startDataBroadcasts();
        // A visitor is sent the last bills payload at once, however old it is, and the next timer may be ten minutes away (a deploy, or a quiet stretch, leaves it stale): when what they were
        // sent is more than two minutes old, rebuild now; the result is broadcast to them and everyone else if it changed.
        if (this._pollBills && Date.now() - (this._billsBuiltAt || 0) > 2 * 60_000) this._pollBills().catch(() => {});
        this.ensureUpstream();
      },
      cancel: removeClient
    });

    request.signal?.addEventListener('abort', removeClient, { once: true });

    return new Response(readable, {
      headers: {
        ...sseResponseInit().headers,
        ...cors,
        'X-Connected-Clients': String(this.clients.size)
      }
    });
  }

  getStatus() {
    return {
      ...this.health,
      connectedClients: this.clients.size,
      upstreamConnected: this.upstreamConnected,
      upstreamReconnects: this.upstreamReconnects,
      lastEventAt: this.lastEventAt
    };
  }

  syncHealth(extra = {}) {
    this.health = {
      ...this.health,
      ...extra,
      connectedClients: this.clients.size,
      upstreamConnected: this.upstreamConnected,
      upstreamReconnects: this.upstreamReconnects,
      lastEventAt: this.lastEventAt
    };
  }

  pingClient(clientId) {
    const entry = this.clients.get(clientId);
    if (entry) entry.lastPingAt = Date.now();
  }

  async ensureUpstream() {
    if (this.upstreamReader) return;
    this.upstreamConnected = true;
    this.syncHealth();

    try {
      const response = await fetch(`${DOMEWATCH_CONFIG.baseUrl}/stream/votes/current`, {
        method: 'GET',
        headers: {
          'X-API-Key': this.env.DOMEWATCH_API_KEY || '',
          'Accept': 'text/event-stream',
          'Cache-Control': 'no-cache'
        }
      });

      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const reader = response.body.getReader();
      this.upstreamReader = reader;
      const decoder = new TextDecoder();
      let buffer = '';

      // If DomeWatch goes silent (e.g. between votes), the TCP connection stays
      // open but no bytes arrive. 45s gives plenty of room before we force a
      // reconnect; clients stay connected via the 20s heartbeat comment.
      const STALE_MS = 300_000; // 5 min; DomeWatch goes silent during recess; 45s caused ~1800 reconnects/day
      const readWithTimeout = () => Promise.race([
        reader.read(),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('SSE stale: no data for 45s')), STALE_MS)
        )
      ]);

      while (true) {
        if (this.clients.size === 0) {
          // No one's watching; release the upstream connection so the DO can go
          // idle instead of holding it open forever. The next client to connect
          // calls ensureUpstream() again to reopen it. Worst case this check is
          // delayed up to STALE_MS (5 min) if the last client leaves mid-read
          // during a quiet (no-vote) period; bounded, not indefinite.
          try { reader.cancel(); } catch {}
          this.upstreamReader = null;
          this.upstreamConnected = false;
          this.syncHealth();
          return;
        }
        const { value, done } = await readWithTimeout();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        this.lastEventAt = new Date().toISOString();
        this.syncHealth();
        await this.broadcast(value);
      }
    } catch (error) {
      this.health.lastError = error.message;
      this.upstreamReconnects += 1;
      this.upstreamConnected = false;
      this.upstreamReader = null;
      this.syncHealth();
      // Do NOT broadcast upstream errors to clients; reconnect silently so
      // clients never see a disruption during normal between-vote quiet periods.
      await this.scheduleReconnect();
    }
  }

  async scheduleReconnect() {
    if (this.clients.size === 0) return; // nobody to reconnect for; let the DO go idle
    await new Promise(resolve => setTimeout(resolve, 3000));
    this.upstreamReader = null;
    this.ensureUpstream();
  }

  async broadcast(chunk) {
    const text = typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk);
    const encoded = this.encoder.encode(text);
    const dead = [];
    for (const [id, { controller }] of this.clients) {
      try {
        if (controller.desiredSize === null) { dead.push(id); continue; }
        controller.enqueue(encoded);
      } catch {
        dead.push(id);
      }
    }
    for (const id of dead) {
      this.clients.delete(id);
    }
    this.syncHealth();
  }
}
