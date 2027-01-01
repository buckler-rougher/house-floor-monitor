// test: /admin is behind the issuer at auth.evanhollander.org. A mock issuer and a mock Worker stand in; nothing here touches the network.
import assert from 'node:assert';
import { adminGate, isAdminPath, ADMIN_FLOW, ADMIN_HOST, ADMIN_STAGING_HOST } from '../functions/_admin-gate.js';
import { issueSession, validSession, readCookie } from '../functions/_staging-gate.js';
import { onRequest } from '../functions/_middleware.js';

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

const HOST = 'https://' + ADMIN_HOST;
const ENV = { STAGING_SESSION_SECRET: 'test-secret-1', SCHEDULE_TOKEN: 'sched-token' };
const mk = (path, { method = 'GET', headers = {}, body } = {}) => new Request(HOST + path, { method, headers, body });
const gate = (path, o = {}, env = ENV, fetchImpl) => { const r = mk(path, o); return adminGate({ request: r, env }, new URL(r.url), fetchImpl); };
const jwt = (claims) => `h.${btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.s`;
const cookieOf = (res, name) => { for (const c of res.headers.getSetCookie()) if (c.startsWith(name + '=')) return c.split(';')[0]; return null; };
const html = { accept: 'text/html' };
const session = async (env = ENV) => `${ADMIN_FLOW.sessionCookie}=${encodeURIComponent(await issueSession(env.STAGING_SESSION_SECRET, Date.now(), ADMIN_FLOW.label))}`;

await ok('the gate owns /admin, its script, anything under it, and the sign-in routes, and nothing else', () => {
  for (const p of ['/admin', '/admin.html', '/admin.js', '/admin/api/schedule', '/__admin/start']) assert.ok(isAdminPath(p), p);
  for (const p of ['/', '/administer', '/senate', '/app.js']) assert.ok(!isAdminPath(p), p);
});

await ok('with no session secret it fails closed (503)', async () => {
  assert.strictEqual((await gate('/admin', { headers: html }, {})).status, 503);
});

await ok('a visitor who is not signed in gets a sign-in page with one button, not a redirect, and no cookie', async () => {
  const res = await gate('/admin', { headers: html });
  assert.strictEqual(res.status, 401);
  assert.strictEqual(res.headers.get('location'), null);
  assert.ok((await res.text()).includes('href="/__admin/start?to=%2Fadmin"'));
  assert.strictEqual(res.headers.get('set-cookie'), null);
  assert.match(res.headers.get('x-robots-tag'), /noindex/);
});

await ok('the save route and a script fetch answer 401, never the page and never a redirect', async () => {
  assert.strictEqual((await gate('/admin/api/schedule')).status, 401);
  assert.strictEqual((await gate('/admin.js')).status, 401);
});

await ok('/__admin/start sends the browser to the issuer as the admin client, returning to /__admin/callback', async () => {
  const res = await gate('/__admin/start');
  assert.strictEqual(res.status, 302);
  const to = new URL(res.headers.get('location'));
  assert.strictEqual(to.origin + to.pathname, 'https://auth.evanhollander.org/authorize');
  assert.strictEqual(to.searchParams.get('client_id'), 'house-admin');
  assert.strictEqual(to.searchParams.get('redirect_uri'), HOST + '/__admin/callback');
  assert.strictEqual(to.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(cookieOf(res, ADMIN_FLOW.flowCookie));
});

await ok('a finished sign-in becomes an admin session, and only an admin one', async () => {
  const start = await gate('/__admin/start');
  const flow = cookieOf(start, ADMIN_FLOW.flowCookie);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const issuer = async () => new Response(JSON.stringify({ access_token: jwt({ properties: { id: 'owner-1' } }) }), { status: 200 });
  const res = await gate('/__admin/callback?code=c&state=' + state, { headers: { cookie: flow } }, ENV, issuer);
  assert.strictEqual(res.status, 303);
  assert.strictEqual(res.headers.get('location'), '/');
  const raw = decodeURIComponent(cookieOf(res, ADMIN_FLOW.sessionCookie).split('=').slice(1).join('='));
  assert.ok(await validSession(ENV.STAGING_SESSION_SECRET, raw, Date.now(), ADMIN_FLOW.label));
  assert.ok(!(await validSession(ENV.STAGING_SESSION_SECRET, raw)), 'it is not a staging session');
});

await ok('a staging session cookie does not open admin', async () => {
  const staging = `${ADMIN_FLOW.sessionCookie}=${encodeURIComponent(await issueSession(ENV.STAGING_SESSION_SECRET))}`;
  assert.strictEqual((await gate('/admin', { headers: { ...html, cookie: staging } })).status, 401);
});

await ok('ADMIN_SUBJECT pins admin to one account', async () => {
  const env = { ...ENV, ADMIN_SUBJECT: 'owner-1' };
  const start = await gate('/__admin/start', {}, env);
  const flow = cookieOf(start, ADMIN_FLOW.flowCookie);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const issuer = async () => new Response(JSON.stringify({ access_token: jwt({ properties: { id: 'someone-else' } }) }), { status: 200 });
  assert.strictEqual((await gate('/__admin/callback?code=c&state=' + state, { headers: { cookie: flow } }, env, issuer)).status, 403);
});

await ok('signed in, the page is served (the gate steps aside) and the sign-out route clears the session', async () => {
  const cookie = await session();
  assert.strictEqual(await gate('/admin', { headers: { ...html, cookie } }), null);
  assert.strictEqual(await gate('/admin.js', { headers: { cookie } }), null);
  const out = await gate('/__admin/signout');
  assert.strictEqual(out.status, 303);
  assert.match(out.headers.getSetCookie()[0], /Max-Age=0/);
});

await ok('signed in, a save goes to the Worker with the schedule token, and the Worker\'s answer comes back', async () => {
  const cookie = await session();
  let seen;
  const worker = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ entries: [{ id: 'S. 4668' }] }), { status: 200 }); };
  const res = await gate('/admin/api/schedule', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ action: 'add' }) }, ENV, worker);
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual((await res.json()).entries, [{ id: 'S. 4668' }]);
  assert.strictEqual(seen.url, 'https://api.evanhollander.org/house-floor/api/admin/schedule-additions');
  assert.strictEqual(seen.init.headers.authorization, 'Bearer sched-token');
  assert.strictEqual(seen.init.body, JSON.stringify({ action: 'add' }));
});

await ok('with no SCHEDULE_TOKEN saving fails closed (503), and an unknown path under /admin/api is a 404', async () => {
  const cookie = await session();
  const env = { STAGING_SESSION_SECRET: ENV.STAGING_SESSION_SECRET };
  assert.strictEqual((await gate('/admin/api/schedule', { headers: { cookie } }, env)).status, 503);
  assert.strictEqual((await gate('/admin/api/other', { headers: { cookie } })).status, 404);
});

await ok('the gate has no KV in it: with every KV call throwing it still refuses the stranger and admits the owner', async () => {
  const dead = new Proxy({}, { get() { throw new Error('KV down'); } });
  const env = { ...ENV, HLS_CACHE: dead, KV: dead };
  assert.strictEqual((await gate('/admin', { headers: html }, env)).status, 401);
  assert.strictEqual(await gate('/admin', { headers: { ...html, cookie: await session() } }, env), null);
});

await ok('the middleware: /admin is a 404 on the Senate host, and behind the sign-in on the House host', async () => {
  const run = (host, path) => onRequest({ request: new Request(`https://${host}${path}`, { headers: html }), env: ENV, next: async () => new Response('page') });
  assert.strictEqual((await run('senate-floor.evanhollander.org', '/admin')).status, 404);
  assert.strictEqual((await run(ADMIN_HOST, '/admin')).status, 401);
});

await ok('on staging the page asks for the admin sign-in too, but saving is never reached (404), so staging cannot change the live list', async () => {
  const cookie = await session();
  const r = new Request('https://' + ADMIN_STAGING_HOST + '/admin/api/schedule', { method: 'POST', headers: { cookie, 'sec-fetch-site': 'same-origin' }, body: '{}' });
  const res = await adminGate({ request: r, env: ENV }, new URL(r.url), async () => { throw new Error('must not reach the Worker'); });
  assert.strictEqual(res.status, 404);
  const page = new Request('https://' + ADMIN_STAGING_HOST + '/admin', { headers: html });
  assert.strictEqual((await adminGate({ request: page, env: ENV }, new URL(page.url))).status, 401);
  const run = (host, path) => onRequest({ request: new Request(`https://${host}${path}`, { headers: html }), env: ENV, next: async () => new Response('page') });
  assert.strictEqual((await run('senate-floor-staging.evanhollander.org', '/admin')).status, 404);
});

await ok('on staging only the panel notices route is reached, and it goes to the staging Worker', async () => {
  const cookie = await session();
  const r = new Request('https://' + ADMIN_STAGING_HOST + '/admin/api/notices', { method: 'POST', headers: { cookie, 'sec-fetch-site': 'same-origin' }, body: '{}' });
  let hit = '';
  const res = await adminGate({ request: r, env: ENV }, new URL(r.url), async (u) => { hit = String(u); return new Response('{"notices":{}}', { status: 200 }); });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(hit, 'https://api-staging.evanhollander.org/house-floor/api/admin/panel-notices');
});

await ok('on staging the whip label route goes to the staging Worker, and on the real host to the real one', async () => {
  const cookie = await session();
  for (const [host, want] of [[ADMIN_STAGING_HOST, 'https://api-staging.evanhollander.org/house-floor/api/admin/whip-label'], [ADMIN_HOST, 'https://api.evanhollander.org/house-floor/api/admin/whip-label']]) {
    const r = new Request('https://' + host + '/admin/api/whip-label', { method: 'POST', headers: { cookie, 'sec-fetch-site': 'same-origin' }, body: '{}' });
    let hit = '';
    const res = await adminGate({ request: r, env: ENV }, new URL(r.url), async (u) => { hit = String(u); return new Response('{}', { status: 200 }); });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(hit, want);
  }
});

console.log(`\n${n} passed`);
