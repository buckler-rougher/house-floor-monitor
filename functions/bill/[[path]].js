// A bill's own page: /bill/<congress>/<type>/<number>, e.g. /bill/<congress>/hr/1.
//
// ONE template, filled on request from a stored snapshot (no per-bill files): the hourly job (.github/workflows/pipeline-data.yml, dev/build-pipeline-data.mjs --bills-out) publishes every bill's whole BILLSTATUS
// record, fifty numbers to a gzip file, to the `bill-data` release. This reads the one file a bill sits in (the edge keeps it ten minutes), draws the page (lib/bill-page-render.js) into bill-template.html,
// and answers complete HTML, so a search engine or a link preview sees the bill with no script run. No Congress.gov request is made.
//   /bill/sample   a made-up bill with every field filled, for judging the layout
//   /bill/<type>/<number>   the current Congress's bill (the number comes from the clock, lib/congress-clock.js)
import '../../lib/congress-clock.js';
import BP from '../../lib/bill-page-render.js';
import sample from './sample-record.js';

const RELEASE = 'https://github.com/buckler-rougher/house-floor-monitor/releases/download/bill-data';
const html = (body, status, cache) => ({ body, status, cache });

async function readChunk(ref) {
  const r = await fetch(`${RELEASE}/${BP.fileName(ref.congress, ref.type, ref.number)}`, { redirect: 'follow', signal: AbortSignal.timeout(8000), cf: { cacheTtl: 600, cacheEverything: true } });
  if (r.status === 404) return { missing: true };
  if (!r.ok) throw new Error(`release answered ${r.status}`);
  const json = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
  return { chunk: json };
}

export async function onRequest({ request, next, env }) {
  const url = new URL(request.url);
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  const clock = globalThis.CongressClock;
  // /bill/hr/1 -> the current Congress's
  const short = /^\/bill\/([a-z]+)\/(\d{1,5})\/?$/i.exec(url.pathname);
  if (short && BP.TYPES[short[1].toLowerCase()]) return Response.redirect(`${url.origin}/bill/${clock.congressAt(Date.now())}/${short[1].toLowerCase()}/${short[2]}`, 302);

  let page, status = 200, cache = 'public, max-age=300, s-maxage=600';
  const ref = url.pathname.replace(/\/$/, '') === '/bill/sample' ? { congress: Number(sample.congress), type: 'hr', number: 500, sample: true } : BP.parsePath(url.pathname);
  if (!ref) { page = BP.notFound(null); status = 404; cache = 'public, max-age=60'; }
  else if (ref.sample) { page = BP.render(sample, ref); page.sample = true; }
  else if (ref.congress > clock.congressAt(Date.now()) || ref.number < 1) { page = BP.notFound(ref); status = 404; cache = 'public, max-age=300'; }
  else {
    try {
      const got = await readChunk(ref);
      const rec = got.chunk && got.chunk[String(ref.number)];
      if (rec) page = BP.render(rec, ref);
      else { page = BP.notFound(ref); status = 404; cache = 'public, max-age=300'; }
    } catch {
      page = { title: 'Bill page unavailable', description: 'The bill data could not be read just now.', html: '<article class="bp"><h1 class="bp-title">This bill page could not be loaded</h1><p class="bp-note">The stored bill data did not answer. Try again in a minute.</p></article>' };
      status = 503; cache = 'no-store';
    }
  }

  const tpl = await next(new Request(new URL('/bill-template.html', url), { headers: request.headers }));
  const frame = await tpl.text();
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const noindex = page.sample || status !== 200;
  const body = (page.sample ? '<p class="bp-note">Sample bill: made up to show every part of the page. Real bills live at /bill/hr/1 and so on.</p>' : '') + page.html;
  const out = frame.replace(/\{\{TITLE\}\}/g, () => esc(page.title)).replace(/\{\{DESCRIPTION\}\}/g, () => esc(page.description)).replace(/\{\{CANONICAL\}\}/g, () => esc(page.canonical || url.origin + url.pathname))
    .replace('{{ROBOTS}}', noindex ? '<meta name="robots" content="noindex">' : '').replace('{{BODY}}', () => body);
  const headers = new Headers(tpl.headers);   // the security headers _headers puts on every page
  for (const h of ['content-length', 'etag', 'content-encoding', 'last-modified']) headers.delete(h);
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', cache);
  return new Response(request.method === 'HEAD' ? null : out, { status, headers });
}
