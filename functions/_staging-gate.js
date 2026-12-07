// THE STAGING GATE. The staging sites (house-floor-staging, senate-floor-staging) carry unreleased work, and noindex only keeps them out of search results; anyone with the address could still open them.
// So a visitor signs in at auth.evanhollander.org, the same OpenAuth issuer the other sites use (password, then passkey, and only the addresses on its allowlist ever get a code). It is the plain
// authorization-code flow with PKCE and no client secret, the way rsvp.evanhollander.org does it: the issuer's default rule accepts a return address on this domain, so nothing is registered there.
// A finished sign-in becomes our own session, a cookie that is a keyed hash of its expiry (rotating STAGING_SESSION_SECRET signs everyone out at once), good for 30 days.
//
// A script or curl sends the header X-Staging-Key instead, and a browser the tooling drives can use /__gate?k=<key>; both take the Pages secret STAGING_AGENT_KEY (delete it to end that access).
// It FAILS CLOSED: with no STAGING_SESSION_SECRET staging answers 503 rather than opening. STAGING_SUBJECT, if set, pins staging to one account at the issuer (its allowlist already limits who can sign in;
// the pin matters the day it serves a second person). The Worker API (api-staging) is not gated: it serves the same public data as production. Production hosts never reach this.
export const ISSUER = 'https://auth.evanhollander.org';
export const CLIENT_ID = 'staging-gate';
export const SESSION_COOKIE = 'staging_gate';
export const FLOW_COOKIE = 'staging_auth_flow';
const SESSION_TTL = 60 * 60 * 24 * 30;
const FLOW_TTL = 600;   // ten minutes: long enough to read an email and type a code

const enc = new TextEncoder();
export const gateHeaders = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' };
export const text = (body, status) => new Response(body, { status, headers: { ...gateHeaders, 'content-type': 'text/plain; charset=utf-8' } });

const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

// constant time, so the comparison does not leak how much of a guess was right
export function same(a, b) {
  const x = enc.encode(String(a)), y = enc.encode(String(b));
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}

export function readCookie(request, name) {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) { try { return decodeURIComponent(part.slice(eq + 1).trim()); } catch { return null; } }
  }
  return null;
}
export const setCookie = (name, value, ttl) => `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${ttl}; HttpOnly; Secure; SameSite=Lax`;
export const clearCookie = (name) => `${name}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

// the session: "<expiry>.<hmac of expiry>". Nothing is stored; rotating the secret ends every session.
export async function issueSession(secret, now = Date.now(), label = 'staging-session-v2') {
  const exp = Math.floor(now / 1000) + SESSION_TTL;
  return `${exp}.${await hmac(secret, `${label}|${exp}`)}`;
}
export async function validSession(secret, raw, now = Date.now(), label = 'staging-session-v2') {
  const [exp, sig] = String(raw || '').split('.');
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Math.floor(now / 1000)) return false;
  return same(sig, await hmac(secret, `${label}|${exp}`));
}

// where to go after signing in: a path on this site and nothing else (not "//evil.example", not a backslash trick)
export const safeReturn = (p) => (typeof p === 'string' && /^\/(?![/\\])[^\s\\]*$/.test(p) && p.length < 2048 ? p : '/');

// A JWT's payload, WITHOUT checking its signature. Sound only because of where the token comes from: our own server-side POST to the issuer's token endpoint, over TLS, to a hostname written above. The
// browser never handled it. Never use this on a token that arrived from a client.
export function claimsOf(jwt) {
  const [, payload] = String(jwt || '').split('.');
  if (!payload) return null;
  try { return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(payload.length + ((4 - (payload.length % 4)) % 4), '='))); } catch { return null; }
}

// What differs between the staging gate and any other gate that signs in at the same issuer (the admin page): the issuer's client name, where it returns, the cookies, how a session is labelled, and the wording.
export const STAGING_FLOW = { clientId: CLIENT_ID, callbackPath: '/__auth/callback', sessionCookie: SESSION_COOKIE, flowCookie: FLOW_COOKIE, label: 'staging-session-v2', subjectEnv: 'STAGING_SUBJECT', secretOf: (env) => env.STAGING_SESSION_SECRET, refusedSubject: 'That account is not allowed on staging.' };

async function pkce() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  return { verifier, challenge: b64url(await crypto.subtle.digest('SHA-256', enc.encode(verifier))) };
}

export async function beginSignIn(request, url, cfg = STAGING_FLOW) {
  const { verifier, challenge } = await pkce();
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const to = safeReturn(url.searchParams.get('to'));
  const auth = new URL(`${ISSUER}/authorize`);
  auth.searchParams.set('client_id', cfg.clientId);
  auth.searchParams.set('redirect_uri', `${url.origin}${cfg.callbackPath}`);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('state', state);
  auth.searchParams.set('code_challenge', challenge);
  auth.searchParams.set('code_challenge_method', 'S256');
  return new Response(null, { status: 302, headers: { ...gateHeaders, location: auth.toString(), 'set-cookie': setCookie(cfg.flowCookie, `${state}.${verifier}.${to}`, FLOW_TTL) } });
}

export async function finishSignIn(request, env, url, fetchImpl, cfg = STAGING_FLOW) {
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (url.searchParams.get('error')) return text('The sign-in was refused.', 403);
  if (!code || !state) return text('That sign-in callback had no code.', 400);
  const flow = readCookie(request, cfg.flowCookie);
  if (!flow) return text('That sign-in took too long, or its cookie was lost. Open the page again.', 400);
  const [expectedState, verifier, ...rest] = flow.split('.');
  if (!expectedState || !verifier || !same(state, expectedState)) return text('That callback does not match the sign-in it claims to finish.', 400);

  let token;
  try {
    const res = await fetchImpl(`${ISSUER}/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: `${url.origin}${cfg.callbackPath}`, client_id: cfg.clientId, code_verifier: verifier }),
    });
    if (!res.ok) return text('The issuer would not exchange that code.', 403);
    token = await res.json();
  } catch { return text('The issuer could not be reached. Try again in a moment.', 502); }

  const claims = claimsOf(token && token.access_token);
  const subject = String((claims && ((claims.properties && claims.properties.id) || claims.sub)) || '');
  if (!subject) return text('The issuer returned a token with no account in it.', 403);
  const pinned = String(env[cfg.subjectEnv] || '').trim();
  if (pinned && !same(subject, pinned)) return text(cfg.refusedSubject, 403);

  const headers = new Headers({ ...gateHeaders, location: safeReturn(rest.join('.')) });
  headers.append('set-cookie', setCookie(cfg.sessionCookie, await issueSession(cfg.secretOf(env), Date.now(), cfg.label), SESSION_TTL));
  headers.append('set-cookie', clearCookie(cfg.flowCookie));
  return new Response(null, { status: 303, headers });
}

// The page a visitor meets first: one button, so the trip to the issuer is a choice, not a redirect that fires on its own (a link preview or a crawler fetching this address never starts a sign-in).
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function signInPage(startPath) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Staging</title>
<style>:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d1117;color:#e6edf3;font:16px/1.5 system-ui,sans-serif}
main{width:min(320px,86vw);display:grid;gap:12px}h1{margin:0;font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#8b949e;font-weight:600}p{margin:0;font-size:14px;color:#8b949e}
a{display:block;text-align:center;text-decoration:none;font:inherit;font-weight:600;padding:10px 12px;border-radius:8px;border:1px solid #1f6feb;background:#1f6feb;color:#fff}a:focus-visible{outline:2px solid #58a6ff;outline-offset:2px}</style></head><body><main><h1>Staging</h1>
<p>This site holds unreleased work. Sign in to continue.</p><a href="${esc(startPath)}" autofocus>Sign in</a></main></body></html>`;
  return new Response(html, { status: 401, headers: { ...gateHeaders, 'content-type': 'text/html; charset=utf-8' } });
}

// A Response until the visitor is signed in (a redirect to the issuer, or a refusal); null once they are.
export async function stagingGate({ request, env }, url, fetchImpl = fetch) {
  const secret = env && env.STAGING_SESSION_SECRET;
  if (!secret) return text('Staging is locked: no session secret is configured.', 503);
  if (url.pathname === '/__auth/start' && request.method === 'GET') return beginSignIn(request, url);
  if (url.pathname === '/__auth/callback' && request.method === 'GET') return finishSignIn(request, env, url, fetchImpl);

  if (await validSession(secret, readCookie(request, SESSION_COOKIE))) return null;
  const agent = env.STAGING_AGENT_KEY;
  const key = request.headers.get('x-staging-key');
  if (agent && key && same(key, agent)) return null;
  if (request.method === 'GET' && url.pathname === '/__gate' && agent && same(url.searchParams.get('k') || '', agent)) {   // a sign-in link for a browser the tooling drives
    return new Response(null, { status: 303, headers: { ...gateHeaders, location: '/', 'set-cookie': setCookie(SESSION_COOKIE, await issueSession(secret), SESSION_TTL) } });
  }
  const wantsPage = request.method === 'GET' && /text\/html/.test(request.headers.get('accept') || '');
  if (wantsPage) return signInPage(`/__auth/start?to=${encodeURIComponent(url.pathname + url.search)}`);
  return text('Staging needs a sign-in.', 401);
}
