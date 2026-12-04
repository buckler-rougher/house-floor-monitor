// test: the staging sites sign in at auth.evanhollander.org. A mock issuer stands in for it; nothing here touches the network.
import assert from 'node:assert';
import { stagingGate, issueSession, validSession, safeReturn, claimsOf, readCookie, ISSUER, SESSION_COOKIE, FLOW_COOKIE } from '../functions/_staging-gate.js';

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

const HOST = 'https://house-floor-staging.evanhollander.org';
const ENV = { STAGING_SESSION_SECRET: 'test-secret-1', STAGING_AGENT_KEY: 'agent-key-1' };
const req = (path, { method = 'GET', headers = {} } = {}) => new Request(HOST + path, { method, headers });
const gate = (path, o = {}, env = ENV, fetchImpl) => { const r = req(path, o); return stagingGate({ request: r, env }, new URL(r.url), fetchImpl); };
const jwt = (claims) => `h.${btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.s`;
const cookieOf = (res, name) => { for (const c of res.headers.getSetCookie()) if (c.startsWith(name + '=')) return c.split(';')[0]; return null; };
const html = { accept: 'text/html,application/xhtml+xml' };

// the flow cookie a real /__auth/start would have set, for the callback tests
async function startFlow(to = '/') {
  const res = await gate('/__auth/start?to=' + encodeURIComponent(to));
  return { res, flow: cookieOf(res, FLOW_COOKIE), state: new URL(res.headers.get('location')).searchParams.get('state') };
}
const issuer = (body, status = 200) => async (url, init) => { issuer.last = { url, init }; return new Response(JSON.stringify(body), { status }); };

await ok('with no session secret it fails closed (503), never open', async () => {
  const res = await gate('/', { headers: html }, {});
  assert.strictEqual(res.status, 503);
});

await ok('a visitor with no session who wants a page gets a sign-in page with one button to /__auth/start (remembering where they were going), not a redirect', async () => {
  const res = await gate('/senate?bill=1', { headers: html });
  assert.strictEqual(res.status, 401);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.strictEqual(res.headers.get('location'), null);
  const body = await res.text();
  assert.ok(body.includes('href="/__auth/start?to=' + encodeURIComponent('/senate?bill=1').replace(/&/g, '&amp;') + '"'), body);
  assert.match(res.headers.get('x-robots-tag'), /noindex/);
  assert.strictEqual(res.headers.get('set-cookie'), null, 'nothing is set until the button is pressed');
});


await ok('anything that is not a page request gets 401 and no redirect', async () => {
  const res = await gate('/app.js', { headers: { accept: '*/*' } });
  assert.strictEqual(res.status, 401);
  assert.strictEqual((await gate('/', { method: 'POST', headers: html })).status, 401);
});

await ok('/__auth/start goes to the issuer with PKCE, this host as the return address, and a flow cookie', async () => {
  const { res } = await startFlow('/senate');
  assert.strictEqual(res.status, 302);
  const u = new URL(res.headers.get('location'));
  assert.strictEqual(u.origin, ISSUER);
  assert.strictEqual(u.pathname, '/authorize');
  assert.strictEqual(u.searchParams.get('response_type'), 'code');
  assert.strictEqual(u.searchParams.get('redirect_uri'), HOST + '/__auth/callback');
  assert.strictEqual(u.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(u.searchParams.get('code_challenge').length >= 40);
  assert.ok(u.searchParams.get('state').length >= 16);
  const set = res.headers.getSetCookie()[0];
  assert.ok(/HttpOnly/.test(set) && /Secure/.test(set) && /SameSite=Lax/.test(set), set);
});

await ok('a finished sign-in sets the session, clears the flow, and returns to where the visitor was going', async () => {
  const { flow, state } = await startFlow('/senate?x=1');
  const res = await gate('/__auth/callback?code=abc&state=' + state, { headers: { cookie: flow } }, ENV, issuer({ access_token: jwt({ properties: { id: 'user-1' } }) }));
  assert.strictEqual(res.status, 303);
  assert.strictEqual(res.headers.get('location'), '/senate?x=1');
  const session = cookieOf(res, SESSION_COOKIE);
  assert.ok(session);
  assert.ok(/Max-Age=0/.test(res.headers.getSetCookie().find((c) => c.startsWith(FLOW_COOKIE))));
  // the code was traded server side, with the verifier from the cookie, for this client and this return address
  const body = new URLSearchParams(String(issuer.last.init.body));
  assert.strictEqual(issuer.last.url, ISSUER + '/token');
  assert.strictEqual(body.get('grant_type'), 'authorization_code');
  assert.strictEqual(body.get('code'), 'abc');
  assert.strictEqual(body.get('redirect_uri'), HOST + '/__auth/callback');
  assert.ok(body.get('code_verifier').length >= 40);
  // and the session it set lets the next request through
  assert.strictEqual(await gate('/', { headers: { ...html, cookie: session } }), null);
});

await ok('a callback with the wrong state, no flow cookie, no code, or an issuer error is refused and nothing is traded', async () => {
  const { flow } = await startFlow();
  let called = false;
  const spy = async () => { called = true; return new Response('{}'); };
  assert.strictEqual((await gate('/__auth/callback?code=a&state=WRONG', { headers: { cookie: flow } }, ENV, spy)).status, 400);
  assert.strictEqual((await gate('/__auth/callback?code=a&state=x', {}, ENV, spy)).status, 400);
  assert.strictEqual((await gate('/__auth/callback?state=x', { headers: { cookie: flow } }, ENV, spy)).status, 400);
  assert.strictEqual((await gate('/__auth/callback?error=access_denied', {}, ENV, spy)).status, 403);
  assert.strictEqual(called, false);
});

await ok('an issuer that refuses the code, is down, or returns nothing usable does not sign anyone in', async () => {
  const { flow, state } = await startFlow();
  const cb = (f) => gate('/__auth/callback?code=a&state=' + state, { headers: { cookie: flow } }, ENV, f);
  assert.strictEqual((await cb(issuer({ error: 'invalid_grant' }, 400))).status, 403);
  assert.strictEqual((await cb(async () => { throw new Error('network'); })).status, 502);
  assert.strictEqual((await cb(issuer({ access_token: 'not-a-jwt' }))).status, 403);
  assert.strictEqual((await cb(issuer({}))).status, 403);
});

await ok('STAGING_SUBJECT pins staging to one account; unset, whoever the issuer let through is in', async () => {
  const { flow, state } = await startFlow();
  const f = issuer({ access_token: jwt({ properties: { id: 'someone-else' } }) });
  const cb = (env) => gate('/__auth/callback?code=a&state=' + state, { headers: { cookie: flow } }, env, f);
  assert.strictEqual((await cb({ ...ENV, STAGING_SUBJECT: 'user-1' })).status, 403);
  assert.strictEqual((await cb({ ...ENV, STAGING_SUBJECT: 'someone-else' })).status, 303);
  assert.strictEqual((await cb(ENV)).status, 303);
});

await ok('a return address is a path on this site and nothing else', () => {
  assert.strictEqual(safeReturn('/senate?bill=1'), '/senate?bill=1');
  for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', '', null, undefined, '/a b', '/' + 'x'.repeat(3000)]) assert.strictEqual(safeReturn(bad), '/', String(bad).slice(0, 20));
});

await ok('a hostile "to" cannot send the visitor off the site after sign-in', async () => {
  const { flow, state } = await startFlow('//evil.example/x');
  const res = await gate('/__auth/callback?code=a&state=' + state, { headers: { cookie: flow } }, ENV, issuer({ access_token: jwt({ sub: 'u' }) }));
  assert.strictEqual(res.headers.get('location'), '/');
});

await ok('a session is good until it expires, and a forged, truncated, or other-secret one is not', async () => {
  const s = await issueSession('test-secret-1');
  assert.strictEqual(await validSession('test-secret-1', s), true);
  assert.strictEqual(await validSession('other-secret', s), false);
  assert.strictEqual(await validSession('test-secret-1', s.slice(0, -2)), false);
  assert.strictEqual(await validSession('test-secret-1', '9999999999.' + s.split('.')[1]), false);
  assert.strictEqual(await validSession('test-secret-1', ''), false);
  assert.strictEqual(await validSession('test-secret-1', null), false);
  assert.strictEqual(await validSession('test-secret-1', s, Date.now() + 31 * 86400 * 1000), false);
});

await ok('the agent key opens a request by header, and a sign-in link sets a working session; a wrong key does neither', async () => {
  assert.strictEqual(await gate('/', { headers: { 'x-staging-key': 'agent-key-1' } }), null);
  assert.strictEqual((await gate('/', { headers: { 'x-staging-key': 'nope', accept: '*/*' } })).status, 401);
  const link = await gate('/__gate?k=agent-key-1', { headers: html });
  assert.strictEqual(link.status, 303);
  assert.strictEqual(await gate('/', { headers: { ...html, cookie: cookieOf(link, SESSION_COOKIE) } }), null);
  assert.notStrictEqual((await gate('/__gate?k=wrong', { headers: html })).status, 303);
  assert.strictEqual((await gate('/', { headers: { 'x-staging-key': 'agent-key-1', accept: '*/*' } }, { STAGING_SESSION_SECRET: 'x' })).status, 401);
});

await ok('the old passcode form is gone: posting a code to /__gate gets nothing', async () => {
  assert.strictEqual((await gate('/__gate', { method: 'POST', headers: html })).status, 401);
});

await ok('claimsOf reads a payload and says nothing for junk', () => {
  assert.deepStrictEqual(claimsOf(jwt({ sub: 'a' })), { sub: 'a' });
  assert.strictEqual(claimsOf('x'), null);
  assert.strictEqual(claimsOf('a.%%%.c'), null);
  assert.strictEqual(readCookie(new Request(HOST, { headers: { cookie: 'a=1; staging_gate=1.abc' } }), 'staging_gate'), '1.abc');
});

console.log(`${n} passed`);
