// Two boards, one Pages project.
//
// Pages serves a single static tree per project, so the Senate board is a second
// document beside index.html rather than a second deployment. Only the DOCUMENT
// is rewritten: styles.css, app.js and every image keep their own paths, so both
// boards load the same files and the stylesheet stays one source of truth rather
// than a copy that drifts.
//
// A rewrite, not a redirect. senate-floor.evanhollander.org has to stay in the
// address bar, because app.js picks its chamber from location.hostname.
// The staging sites (house-floor-staging.evanhollander.org, senate-floor-staging.evanhollander.org) must never reach a search engine: they carry unreleased changes and duplicate the real sites. They say so
// three ways: robots.txt disallows everything, every response carries X-Robots-Tag, and there is no sitemap. (A robots.txt alone only asks a crawler not to look; the header tells it not to index what it finds.)
const isStagingHost = (hostname) => /^(?:house|senate)-floor-staging\.evanhollander\.org$/.test(hostname);

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (!isStagingHost(url.hostname)) return handle(context);
  if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain; charset=utf-8', 'x-robots-tag': 'noindex, nofollow', 'cache-control': 'public, max-age=300' } });
  if (url.pathname === '/sitemap.xml') return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'x-robots-tag': 'noindex, nofollow' } });
  const gated = await stagingGate(context, url);   // a Response (the passcode page, or a refusal) until the visitor has the code; null once they do
  if (gated) return gated;
  const res = await handle(context);
  const out = new Response(res.body, res);          // a copy whose headers can be set
  out.headers.set('x-robots-tag', 'noindex, nofollow');
  return out;
}

// THE STAGING PASSCODE. The staging sites carry unreleased work, and noindex only keeps them out of search results; anyone with the address could still open them. So they ask for a passcode
// (the Pages secret STAGING_PASSCODE, kept in 1Password too). A visitor types it once per browser; the page then holds a cookie that is a keyed hash of the code, never the code. A script or curl
// can send it as the header X-Staging-Key instead. It FAILS CLOSED: with no secret set, staging answers 503 rather than opening. The Worker API (api-staging) is not gated: it serves the same
// public data as production, and a gate there would stop the page's own calls. Production hosts never reach this.
const GATE_COOKIE = 'staging_gate';
const enc = new TextEncoder();
async function gateToken(code) {
  const key = await crypto.subtle.importKey('raw', enc.encode(code), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode('staging-gate-v1'));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function same(a, b) {   // constant time, so the comparison does not leak how much of a guess was right
  const x = enc.encode(String(a)), y = enc.encode(String(b));
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}
const gateHeaders = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' };
function gatePage(note) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Staging</title>
<style>:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d1117;color:#e6edf3;font:16px/1.5 system-ui,sans-serif}
form{width:min(320px,86vw);display:grid;gap:12px}h1{margin:0;font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#8b949e;font-weight:600}
input,button{font:inherit;padding:10px 12px;border-radius:8px;border:1px solid #30363d;background:#161b22;color:inherit}button{cursor:pointer;background:#1f6feb;border-color:#1f6feb;font-weight:600}
p{margin:0;font-size:13px;color:#f85149;min-height:1.2em}</style></head><body><form method="post" action="/__gate"><h1>Staging</h1>
<input type="password" name="code" autocomplete="current-password" placeholder="Passcode" autofocus required><button type="submit">Enter</button><p>${note || ''}</p></form></body></html>`;
  return new Response(html, { status: note ? 401 : 200, headers: { ...gateHeaders, 'content-type': 'text/html; charset=utf-8' } });
}
async function stagingGate({ request, env, next }, url) {
  const code = env && env.STAGING_PASSCODE;
  if (!code) return new Response('Staging is locked: no passcode is configured.', { status: 503, headers: { ...gateHeaders, 'content-type': 'text/plain; charset=utf-8' } });
  const token = await gateToken(code);
  if (request.method === 'POST' && url.pathname === '/__gate') {
    const given = String((await request.formData().catch(() => new FormData())).get('code') || '');
    if (!same(await gateToken(given), token)) return gatePage('That is not the passcode.');
    return new Response(null, { status: 303, headers: { ...gateHeaders, location: '/', 'set-cookie': `${GATE_COOKIE}=${token}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax` } });
  }
  const cookie = (request.headers.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(GATE_COOKIE + '='));
  if (cookie && same(cookie.slice(GATE_COOKIE.length + 1), token)) return null;
  const agent = env.STAGING_AGENT_KEY;   // a second key, only for the tooling that checks staging (the person's passcode is not needed for it); delete the secret to end that access
  const key = request.headers.get('x-staging-key');
  if (key && (same(key, code) || (agent && same(key, agent)))) return null;
  if (request.method === 'GET' && url.pathname === '/__gate' && agent && same(url.searchParams.get('k') || '', agent)) {   // a sign-in link for a browser the tooling drives: sets the same cookie the passcode does
    return new Response(null, { status: 303, headers: { ...gateHeaders, location: '/', 'set-cookie': `${GATE_COOKIE}=${token}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax` } });
  }
  const wantsPage = request.method === 'GET' && /text\/html/.test(request.headers.get('accept') || '');
  return wantsPage ? gatePage('') : new Response('Staging needs the passcode.', { status: 401, headers: { ...gateHeaders, 'content-type': 'text/plain; charset=utf-8' } });
}

async function handle({ request, next }) {
  const url = new URL(request.url);


  // Pages serves the whole repository root. Tool settings in it are not part of the site.
  if (/^\/\.(claude|codex|github)(\/|$)/.test(url.pathname)) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });

  if (url.hostname === 'monitor-a6i.pages.dev') {
    return Response.redirect(
      `https://house-floor.evanhollander.org${url.pathname}${url.search}`,
      301
    );
  }

  // Any senate-floor... host: production, and staging (senate-floor-staging.evanhollander.org). app.js picks the chamber with the same test.
  const isSenate = /^senate-floor(?:-staging)?\./.test(url.hostname);
  const isDoc = url.pathname === '/' || url.pathname === '/index.html';
  let page = null;
  if (isSenate && isDoc) page = await next(new Request(new URL('/senate.html', url), request));
  else if (isDoc) page = await next();
  if (page) {
    const id = billIdFromSlug(url.searchParams.get('bill'));
    if (id) return withBillPreview(page, url, id, isSenate);
    return !isSenate && !url.search ? withLiveDescription(page) : page;
  }

  // robots.txt and the sitemap belong to a host: each says only its own address. The House site lists itself; the Senate site is noindex (a robots.txt that blocked it would hide
  // that very tag from a crawler), so it keeps the plain static robots.txt and has no sitemap.
  if (!isSenate && url.pathname === '/robots.txt') {
    return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${HOUSE}/sitemap.xml\n`, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
  }
  if (!isSenate && url.pathname === '/sitemap.xml') {
    const urls = ['/', '/about', '/accessibility', '/house-rules', '/constitution', '/jefferson'].map((p) => `  <url><loc>${HOUSE}${p}</loc></url>`).join('\n');
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
  }

  const legacy = LEGACY_ASSETS[url.pathname];
  if (legacy) {
    return next(new Request(new URL(isSenate ? legacy.senate : legacy.house, url), request));
  }

  return next();
}

// The unprefixed asset names, resolved to whichever chamber is asking.
//
// These used to be the House's actual files, back when there was one board.
// Both chambers have their own now, so the bare names belong to neither and
// each one is served per host. Three separate reasons this mapping has to
// exist rather than the old names simply going away:
//
//  - /favicon.ico is fetched by convention, with no link tag to point at.
//    Browsers, crawlers and feed readers all ask for it, and renaming the file
//    without this would answer every one of them with a 404.
//  - Open Graph cards already posted to Slack, Bluesky and elsewhere embed
//    /social.webp. Those are out of our hands and would break retroactively.
//  - legal.html is served on both hostnames and links the bare names on
//    purpose, so it picks up the right chamber's icon instead of hardcoding
//    the House's. That is deliberate; do not "fix" it to a prefixed name.
const LEGACY_ASSETS = {
  '/favicon.svg':          { house: '/house-favicon.svg',           senate: '/senate-favicon.svg' },
  '/favicon.png':          { house: '/house-favicon.png',           senate: '/senate-favicon.png' },
  '/favicon.ico':          { house: '/house-favicon.ico',           senate: '/senate-favicon.ico' },
  '/apple-touch-icon.png': { house: '/house-apple-touch-icon.png',  senate: '/senate-apple-touch-icon.png' },
  '/site.webmanifest':     { house: '/house.webmanifest',           senate: '/senate.webmanifest' },
  '/social.webp':          { house: '/house-social.webp',           senate: '/senate-social.webp' },
  // the Senate card was a .png until 20 October; cards already posted embed that address, so it answers with the .webp
  '/senate-social.png':    { house: '/senate-social.webp',          senate: '/senate-social.webp' },
  '/social.svg':           { house: '/house-social.svg',            senate: '/senate-social.svg' },
  '/logo.svg':             { house: '/house-logo.svg',              senate: '/senate-logo.svg' },
};

// A shared ?bill=hr8646 link previews as THAT bill, not as the board. Unfurlers (Slack, iMessage, Bluesky, Twitter) do not run scripts, so the card
// has to be in the HTML they fetch: the page's own og/twitter title and description are rewritten from the Worker's bill answer. Any failure (no
// answer in 2 s, no title) returns the page untouched, so a link never breaks for want of a preview. Display style: bill types without periods.
const SLUG_TYPES = { hr: 'H.R.', hres: 'H.Res.', hjres: 'H.J.Res.', hconres: 'H.Con.Res.', s: 'S.', sres: 'S.Res.', sjres: 'S.J.Res.', sconres: 'S.Con.Res.' };
function billIdFromSlug(slug) {
  const m = String(slug || '').toLowerCase().match(/^(hr|hres|hjres|hconres|s|sres|sjres|sconres)(\d{1,5})$/);
  return m ? `${SLUG_TYPES[m[1]]} ${m[2]}` : null;
}
const plainId = (id) => id.replace(/\./g, '');
// The sentence under a bill's preview title. Nothing in it changes with the floor: a link is previewed when it is first shared and the preview is kept, so a status or a latest action would be
// wrong by the next vote. It is the sponsor, the committee, and the start of the CRS summary (the first sentence, which Congress.gov prefixes with the title).
const clip = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); if (t.length <= n) return t; const cut = t.slice(0, n); const sp = cut.lastIndexOf(' '); return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:]+$/, '') + '...'; };
function firstSentence(summary, title) {
  let t = String(summary || '').replace(/\s+/g, ' ').trim();
  if (title && t.toLowerCase().startsWith(String(title).toLowerCase())) t = t.slice(String(title).length).trim();
  const m = t.match(/^(.+?[.!?])(\s|$)/);
  return m ? m[1] : t;
}
function billDescription(b, isSenate) {
  const parts = [];
  const sp = b && b.sponsor;
  if (sp && sp.name) parts.push(`Sponsor: ${isSenate || /^S/.test(String(b.id || '')) ? 'Sen.' : 'Rep.'} ${sp.name}${sp.party && sp.state ? ` (${sp.party}-${sp.state})` : ''}`);
  const cm = b && Array.isArray(b.committees) && b.committees[0] && (b.committees[0].name || b.committees[0]);
  if (cm && typeof cm === 'string') parts.push(cm);
  const lead = firstSentence(b && b.summary, b && b.title);
  if (lead) parts.push(clip(lead, 150).replace(/\.$/, ''));
  parts.push(`Monitoring the ${isSenate ? 'Senate' : 'House'} Floor`);
  return parts.join('. ').slice(0, 280);
}
// The Monday of the week (Eastern) as YYYYMMDD: the key the bill's preview image is kept under. The same as BoardUtil.weekKey in lib/util.js (this file cannot load it); a test holds them equal.
function weekKey(date) {
  const d = date instanceof Date ? date : new Date(date == null ? Date.now() : date);
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const [y, m, day] = ymd.split('-').map(Number);
  const mon = new Date(Date.UTC(y, m - 1, day));
  mon.setUTCDate(mon.getUTCDate() - ((mon.getUTCDay() + 6) % 7));
  return `${mon.getUTCFullYear()}${String(mon.getUTCMonth() + 1).padStart(2, '0')}${String(mon.getUTCDate()).padStart(2, '0')}`;
}
// How the bill is handled this week, for the card's badge: it does not change within the week. Only the three the modal also labels; anything else shows no badge.
function procedureOf(weekly, id) {
  const sameId = (a) => String(a || '').replace(/[\s.]/g, '').toLowerCase() === String(id || '').replace(/[\s.]/g, '').toLowerCase();
  const has = (list) => (list || []).some((x) => x && sameId(x.id));
  if (!weekly) return null;
  if (has(weekly.suspensionBills)) return 'UNDER SUSPENSION';
  if (has(weekly.ruleBills)) return 'SUBJECT TO A RULE';
  if (has(weekly.mayBeConsideredBills)) return 'MAY BE CONSIDERED';
  return null;
}

async function withBillPreview(page, url, id, isSenate) {
  try {
    const opts = { signal: AbortSignal.timeout(2000), cf: { cacheTtl: 60, cacheEverything: true } };
    const r = await fetch(`https://api.evanhollander.org/house-floor/api/senate/bill?id=${encodeURIComponent(id)}`, opts);
    if (!r.ok) return page;
    const b = await r.json();
    if (!b || !b.title) return page;
    const board = isSenate ? 'Senate' : 'House';
    const title = `${plainId(id)}: ${b.title}`.slice(0, 120);
    const desc = billDescription(b, isSenate);
    const href = `${url.origin}/?bill=${url.searchParams.get('bill').toLowerCase()}`;
    const set = (attr, value) => ({ element(e) { e.setAttribute(attr, value); } });
    // the card: drawn like the bill modal by a browser the first time it is asked for, kept a week; if it cannot be drawn the route redirects to the generic image, so a preview never loses its picture
    const image = `https://api.evanhollander.org/house-floor/api/og/${url.searchParams.get('bill').toLowerCase()}.png?w=${weekKey()}&b=${board.toLowerCase()}`;
    return new HTMLRewriter()
      .on('title', { element(e) { e.setInnerContent(`${title} | Monitoring the ${board} Floor`); } })
      .on('meta[property="og:image"]', set('content', image))
      .on('meta[name="twitter:image"]', set('content', image))
      .on('meta[property="og:title"]', set('content', title))
      .on('meta[name="twitter:title"]', set('content', title))
      .on('meta[property="og:description"]', set('content', desc))
      .on('meta[name="twitter:description"]', set('content', desc))
      .on('meta[name="description"]', set('content', desc))
      .on('meta[property="og:url"]', set('content', href))
      .on('link[rel="canonical"]', set('href', href))
      .transform(page);
  } catch { return page; }
}

// A search result for the House site carries the House's state, not a fixed line: when the House has adjourned, the description says when it next meets, from the Clerk's own
// proceedings. Any failure, or a state it does not recognize, leaves the page's own description. The Time Machine and other query pages are never rewritten.
const HOUSE = 'https://house-floor.evanhollander.org';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// "The next meeting is scheduled for 12:00 p.m. on November 9, 2026." -> "Monday, 09 Nov 2026 at 12:00 PM EST" (the site's date and time format), or null
function parseNextMeeting(text) {
  const m = /next meeting is scheduled for\s+(.+?)\s+on\s+([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})\s*\.?$/i.exec(String(text || '').replace(/\s+/g, ' ').trim());
  if (!m) return null;
  const t = /^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?$/i.exec(m[1].trim());
  const mi = MONTH_FULL.indexOf(m[2].toLowerCase());
  if (!t || mi < 0) return null;
  const hour = Number(t[1]);
  if (hour < 1 || hour > 12) return null;
  const day = Number(m[3]), year = Number(m[4]);
  const zone = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'short' }).formatToParts(new Date(Date.UTC(year, mi, day, 17))).find((p) => p.type === 'timeZoneName');
  const weekday = DAYS[new Date(Date.UTC(year, mi, day)).getUTCDay()];
  return `${weekday}, ${String(day).padStart(2, '0')} ${MONTHS[mi]} ${year} at ${String(hour).padStart(2, '0')}:${t[2] || '00'} ${t[3].toUpperCase()}M ${zone ? zone.value : 'ET'}`;
}

// the newest proceedings entry says the House adjourned: then the description says so and when it next meets; otherwise null (keep the page's own)
function descriptionFromProceedings(items) {
  const latest = Array.isArray(items) && items[0] && items[0].description;
  if (!latest || !/adjourn/i.test(latest)) return null;
  const when = parseNextMeeting(latest);
  return when ? `The House is adjourned and next meets ${when}. Live floor video, votes, bills, and the Clerk's record, from public sources.` : null;
}

async function withLiveDescription(page) {
  try {
    const r = await fetch('https://api.evanhollander.org/house-floor/api/proceedings', { signal: AbortSignal.timeout(2000), cf: { cacheTtl: 120, cacheEverything: true } });
    if (!r.ok) return page;
    const desc = descriptionFromProceedings((await r.json()).items);
    if (!desc) return page;
    const set = { element(e) { e.setAttribute('content', desc); } };
    return new HTMLRewriter().on('meta[name="description"]', set).on('meta[property="og:description"]', set).on('meta[name="twitter:description"]', set).transform(page);
  } catch { return page; }
}
