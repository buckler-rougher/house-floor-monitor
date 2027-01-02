// THE ADMIN GATE. /admin is where the site's owner changes things by hand (today: a measure the Majority Leader's schedule leaves out), so it is behind the same sign-in as the staging sites: the
// OpenAuth issuer at auth.evanhollander.org (password, then passkey, and only the addresses on its allowlist ever get a code), by the plain authorization-code flow with PKCE (see _staging-gate.js, whose
// sign-in this reuses). A finished sign-in becomes a session cookie of our own, `admin_session`, a keyed hash of its expiry under a label of its own, so a staging session is not an admin one even though both
// are signed with the Pages secret STAGING_SESSION_SECRET (ADMIN_SESSION_SECRET, if set, is used instead; rotating either signs everyone out at once). ADMIN_SUBJECT, if set, pins admin to one account at the issuer.
//
// The page never holds a credential for the Worker. Its saves go to /admin/api/schedule on this same site; once the session is checked, the request is passed on to the Worker's admin route with the Pages secret
// SCHEDULE_TOKEN, which the Worker accepts for that one route and nothing else. FAILS CLOSED: with no session secret the page answers 503, and with no SCHEDULE_TOKEN the save route answers 503.
import { beginSignIn, finishSignIn, validSession, readCookie, clearCookie, gateHeaders, text } from './_staging-gate.js';

export const ADMIN_HOST = 'house-floor.evanhollander.org';
export const ADMIN_STAGING_HOST = 'house-floor-staging.evanhollander.org';   // the same page, against sample data: its save route is never reached, so staging cannot change the live list
export const adminHostOk = (h) => h === ADMIN_HOST || h === ADMIN_STAGING_HOST;
export const ADMIN_FLOW = {
  clientId: 'house-admin', callbackPath: '/__admin/callback', sessionCookie: 'admin_session', flowCookie: 'admin_auth_flow', label: 'admin-session-v1',
  subjectEnv: 'ADMIN_SUBJECT', secretOf: (env) => env.ADMIN_SESSION_SECRET || env.STAGING_SESSION_SECRET, refusedSubject: 'That account is not an admin here.',
};
const WORKER_BASE = 'https://api.evanhollander.org/house-floor/api/admin/';
const WORKER_ROUTE = WORKER_BASE + 'schedule-additions';
const STAGING_NOTICES_ROUTE = 'https://api-staging.evanhollander.org/house-floor/api/admin/panel-notices';   // the staging Worker's own, for trying notices on the staging sites
const WHIP_LABEL_ROUTE = WORKER_BASE + 'whip-label';   // what the whip is called, and the kill switch
const STAGING_WHIP_LABEL_ROUTE = 'https://api-staging.evanhollander.org/house-floor/api/admin/whip-label';
const FAST_ROUTE = WORKER_BASE + 'fast-path';   // the fast-path switch (default off)
const STAGING_FAST_ROUTE = 'https://api-staging.evanhollander.org/house-floor/api/admin/fast-path';
const QUOTA_ROUTE = WORKER_BASE + 'congress-quota';   // Congress.gov requests left this hour (read only)
const STAGING_QUOTA_ROUTE = 'https://api-staging.evanhollander.org/house-floor/api/admin/congress-quota';
const NOTICES_ROUTE = WORKER_BASE + 'panel-notices';   // a line under a panel's heading
const BILLS_ROUTE = WORKER_BASE + 'bill-overrides';   // bills hidden or given a status
const WHATS_NEW_ROUTE = WORKER_BASE + 'whats-new';   // the What's new list
const MARKS_ROUTE = WORKER_BASE + 'committee-marks';   // committee monograms, colours and logos
const APPROPS_ROUTE = WORKER_BASE + 'approps-overrides';   // stages set by hand on the appropriations panel

// the paths this gate owns: the page, its script, anything under /admin/, and the sign-in routes
export const isAdminPath = (p) => p === '/admin' || p === '/admin.html' || p === '/admin.js' || p.startsWith('/admin/') || p.startsWith('/__admin/');

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = (obj, status) => new Response(JSON.stringify(obj), { status, headers: { ...gateHeaders, 'content-type': 'application/json; charset=utf-8' } });

// one button, so the trip to the issuer is a choice (a link preview or a crawler fetching this address never starts a sign-in)
function signInPage(startPath) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Admin | Monitoring the Floor</title>
<style>:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d1117;color:#e6edf3;font:16px/1.5 system-ui,sans-serif}
main{width:min(320px,86vw);display:grid;gap:12px}h1{margin:0;font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#8b949e;font-weight:600}p{margin:0;font-size:14px;color:#8b949e}
a{display:block;text-align:center;text-decoration:none;font:inherit;font-weight:600;padding:10px 12px;border-radius:8px;border:1px solid #1f6feb;background:#1f6feb;color:#fff}a:focus-visible{outline:2px solid #58a6ff;outline-offset:2px}</style></head><body><main><h1>Admin</h1>
<p>Sign in to continue.</p><a href="${esc(startPath)}" autofocus>Sign in</a></main></body></html>`;
  return new Response(html, { status: 401, headers: { ...gateHeaders, 'content-type': 'text/html; charset=utf-8' } });
}

// A Response until the visitor is a signed-in admin (the sign-in routes, the sign-in page, a refusal, or the save route's answer); null once they are, for a page or script to be served.
export async function adminGate({ request, env }, url, fetchImpl = fetch) {
  const secret = ADMIN_FLOW.secretOf(env || {});
  if (!secret) return text('Admin is locked: no session secret is configured.', 503);
  if (request.method === 'GET' && url.pathname === '/__admin/start') return beginSignIn(request, url, ADMIN_FLOW);
  if (request.method === 'GET' && url.pathname === '/__admin/callback') return finishSignIn(request, env, url, fetchImpl, ADMIN_FLOW);
  if (url.pathname === '/__admin/signout') {
    const h = new Headers({ ...gateHeaders, location: '/admin' });
    h.append('set-cookie', clearCookie(ADMIN_FLOW.sessionCookie));
    return new Response(null, { status: 303, headers: h });
  }

  const signedIn = await validSession(secret, readCookie(request, ADMIN_FLOW.sessionCookie), Date.now(), ADMIN_FLOW.label);
  const isApi = url.pathname.startsWith('/admin/api/');
  // A save must come from the admin page itself. SameSite=Lax is not enough: every *.evanhollander.org page counts as the same site.
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const site = request.headers.get('sec-fetch-site');
    if (site ? site !== 'same-origin' : request.headers.get('origin') !== url.origin) return json({ error: 'Cross-site request refused.' }, 403);
  }
  if (!signedIn) {
    if (isApi) return json({ error: 'Sign in again.' }, 401);
    if (request.method === 'GET' && /text\/html/.test(request.headers.get('accept') || '')) return signInPage(`/__admin/start?to=${encodeURIComponent('/admin')}`);
    return text('Admin needs a sign-in.', 401);
  }

  // Staging cannot change the live site, with one exception: panel notices save to the STAGING Worker (memory only), so they can be tried on the staging sites.
  const stagingWhip = isApi && url.hostname === ADMIN_STAGING_HOST && url.pathname === '/admin/api/whip-label';
  const stagingQuota = isApi && url.hostname === ADMIN_STAGING_HOST && url.pathname === '/admin/api/quota' && request.method === 'GET';   // read only, so staging may show the staging Worker's own
  const stagingFast = isApi && url.hostname === ADMIN_STAGING_HOST && url.pathname === '/admin/api/fast-path';
  const stagingNotices = (isApi && url.hostname === ADMIN_STAGING_HOST && url.pathname === '/admin/api/notices') || stagingWhip || stagingQuota || stagingFast;
  if (isApi && url.hostname !== ADMIN_HOST && !stagingNotices) return json({ error: 'Saving is not on staging.' }, 404);
  const route = url.pathname === '/admin/api/fast-path' ? (stagingFast ? STAGING_FAST_ROUTE : FAST_ROUTE) : stagingQuota ? STAGING_QUOTA_ROUTE : stagingWhip ? STAGING_WHIP_LABEL_ROUTE : url.pathname === '/admin/api/quota' && request.method === 'GET' ? QUOTA_ROUTE : stagingNotices ? STAGING_NOTICES_ROUTE : url.pathname === '/admin/api/whip-label' ? WHIP_LABEL_ROUTE : url.pathname === '/admin/api/schedule' ? WORKER_ROUTE : url.pathname === '/admin/api/approps' ? APPROPS_ROUTE : url.pathname === '/admin/api/whats-new' ? WHATS_NEW_ROUTE : url.pathname === '/admin/api/bills' ? BILLS_ROUTE : url.pathname === '/admin/api/notices' ? NOTICES_ROUTE : url.pathname === '/admin/api/committee-marks' ? MARKS_ROUTE : null;
  if (route && (request.method === 'GET' || request.method === 'POST')) {
    const token = stagingNotices ? (env.SCHEDULE_TOKEN || 'staging') : env.SCHEDULE_TOKEN;
    if (!token) return json({ error: 'Saving is not set up: the site has no SCHEDULE_TOKEN.' }, 503);
    const body = request.method === 'POST' ? await request.text() : undefined;
    let res;
    try {
      res = await fetchImpl(route, { method: request.method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body });
    } catch { return json({ error: 'The Worker could not be reached. Try again in a moment.' }, 502); }
    return new Response(await res.text(), { status: res.status, headers: { ...gateHeaders, 'content-type': 'application/json; charset=utf-8' } });
  }
  if (isApi) return json({ error: 'Not found.' }, 404);
  return null;
}
