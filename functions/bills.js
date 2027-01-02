// The bill index and search: /bills (and /bills?q=...&type=...&status=...&policy=...&sort=...&page=...).
//
// Reads the current Congress's index (one row per bill, bill-index-<congress>.json.gz in the `bill-data` release, written by the hourly job), filters and sorts it, and draws one page of results
// (lib/bills-index-render.js): complete HTML, so it works with no script. A query that is one bill's number ("HR 1234") goes straight to that bill. Finished pages are kept at the edge ten minutes.
import '../lib/congress-clock.js';
import BI from '../lib/bills-index-render.js';
import { frame, edgeKey } from './_bill-frame.js';

const RELEASE = 'https://github.com/buckler-rougher/house-floor-monitor/releases/download/bill-data';

export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  const now = globalThis.CongressClock.congressAt(Date.now());
  const params = BI.paramsOf(url.searchParams);
  // the address can name a Congress (c=118), and so can the words ("bills from 118 about veterans")
  const asked = Number(url.searchParams.get('c')) || BI.parseQuery(params.q, now).congress || 0;
  const congress = asked || now;
  const exact = BI.exactBill(params.q);
  if (exact && !params.type && !params.status && !params.policy) return Response.redirect(`${url.origin}/bill/${congress}/${exact.type}/${exact.number}`, 302);

  const edge = typeof caches !== 'undefined' && caches.default && request.method === 'GET' ? caches.default : null;
  if (edge) { const hit = await edge.match(edgeKey(request)); if (hit) return hit; }
  let page, status = 200, cache = 'public, max-age=300, s-maxage=600';
  try {
    const r = await fetch(`${RELEASE}/bill-index-${congress}.json.gz`, { redirect: 'follow', signal: AbortSignal.timeout(8000), cf: { cacheTtl: 600, cacheEverything: true } });
    if (r.status === 404) throw Object.assign(new Error('no index'), { missing: true });
    if (!r.ok) throw new Error(`release answered ${r.status}`);
    const rows = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
    page = BI.render(BI.run(rows, params, now), params, { congress, asked: !!asked });
  } catch (e) {
    const gone = e && e.missing;
    page = { title: 'Bills', description: 'Every bill and resolution of the Congress.', html: `<article class="bp"><h1 class="bp-title">Bills</h1><p class="bp-note">${gone ? `Congress ${congress} is not on this site yet: the bill pages start with Congress ${now}. <a href="/bills">See Congress ${now}</a>.` : 'The bill index could not be loaded just now. Try again in a minute.'}</p></article>` };
    status = e && e.missing ? 404 : 503; cache = 'no-store';
  }
  // a results page with a query or a filter is not worth indexing (the bills themselves are)
  const res = await frame({ request, next }, page, status, cache, status !== 200 || !!(params.q || params.type || params.status || params.policy || params.page > 1));
  if (edge && status === 200) { try { await edge.put(edgeKey(request), res.clone()); } catch { /* not kept */ } }
  return res;
}
