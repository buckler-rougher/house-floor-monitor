// A bill's own page: /bill/<congress>/<type>/<number>, e.g. /bill/<congress>/hr/1.
//
// ONE template, filled on request from a stored snapshot (no per-bill files): the hourly job (.github/workflows/pipeline-data.yml, dev/build-pipeline-data.mjs --bills-out) publishes every bill's whole BILLSTATUS
// record, fifty numbers to a gzip file, to the `bill-data` release. This reads the one file a bill sits in (the edge keeps it ten minutes), draws the page (lib/bill-page-render.js) into bill-template.html,
// and answers complete HTML, so a search engine or a link preview sees the bill with no script run. No Congress.gov request is made.
//   /bill/<congress>/<type>/<number>/text[/<version>]   one version of the bill's text (newest by default), drawn on request from GovInfo's own XML (lib/bill-text-render.js) and kept at the edge a day
//   /bill/sample   a made-up bill with every field filled, for judging the layout
//   /bill/<type>/<number>   the current Congress's bill (the number comes from the clock, lib/congress-clock.js)
import '../../lib/congress-clock.js';
import '../_board-util-shim.js';
import '../../lib/committees.js';
import '../../lib/congress-bills.js';
import { frame, edgeKey } from '../_bill-frame.js';
import BP from '../../lib/bill-page-render.js';
import BT from '../../lib/bill-text-render.js';
import sample from './sample-record.js';
import sampleText from './sample-text.js';

const RELEASE = 'https://github.com/buckler-rougher/house-floor-monitor/releases/download/bill-data';
const html = (body, status, cache) => ({ body, status, cache });

async function readChunk(ref) {
  const r = await fetch(`${RELEASE}/${BP.fileName(ref.congress, ref.type, ref.number)}`, { redirect: 'follow', signal: AbortSignal.timeout(8000), cf: { cacheTtl: 600, cacheEverything: true } });
  if (r.status === 404) return { missing: true };
  if (!r.ok) throw new Error(`release answered ${r.status}`);
  const json = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
  return { chunk: json };
}

// The bill window's answer for a live bill (the Worker merges Congress.gov, kept in KV, over the bulk record): the page lays it over the GovInfo record so it never disagrees with the modal. A bill that is not live, a slow Worker, or
// an answer without Congress.gov leaves the bulk record as it was, and nothing here is waited on for long.
async function readLive(ref, url) {
  const current = ref.congress === globalThis.CongressClock.congressAt(Date.now());
  const api = /staging/.test(url.hostname) ? 'https://api-staging.evanhollander.org' : 'https://api.evanhollander.org';
  try {
    const r = await fetch(`${api}/house-floor/api/senate/bill?id=${encodeURIComponent(`${ref.type}${ref.number}`)}${current ? '' : `&congress=${ref.congress}`}`, { signal: AbortSignal.timeout(2500), cf: { cacheTtl: 60, cacheEverything: true } });
    const j = r.ok ? await r.json() : null;
    // an earlier Congress's answer is only for its memo and rule links (the record itself is the GovInfo one): the record is not laid over
    return j && !current ? { links: { sapUrl: j.sapUrl, ruleUrl: j.ruleUrl, ruleTitle: j.ruleTitle } } : j;
  } catch { return null; }
}

export async function onRequest({ request, next, env }) {
  const url = new URL(request.url);
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  const clock = globalThis.CongressClock;
  // /bill/hr/1 -> the current Congress's
  const short = /^\/bill\/([a-z]+)\/(\d{1,5})\/?$/i.exec(url.pathname);
  if (short && BP.TYPES[short[1].toLowerCase()]) return Response.redirect(`${url.origin}/bill/${clock.congressAt(Date.now())}/${short[1].toLowerCase()}/${short[2]}`, 302);

  // a finished page is kept at the edge: a bill changes at most hourly, and drawing a long bill's text is the costliest thing this does
  const edge = typeof caches !== 'undefined' && caches.default && request.method === 'GET' ? caches.default : null;
  if (edge) { const hit = await edge.match(edgeKey(request)); if (hit) return hit; }

  let page, status = 200, cache = 'public, max-age=300, s-maxage=600';
  const sp = /^\/bill\/sample(\/text)?\/?$/.exec(url.pathname);
  const ref = sp ? { congress: Number(sample.congress), type: 'hr', number: 500, sample: true, text: !!sp[1], version: 'ih' } : BP.parsePath(url.pathname);
  if (!ref) { page = BP.notFound(null); status = 404; cache = 'public, max-age=60'; }
  else if (ref.sample) {
    page = ref.text ? BP.renderText(sample, ref, sampleText, BT.versionsOf(sample), 'ih') : BP.render(sample, ref);
    page.html = page.html.split('/bill/' + ref.congress + '/hr/500/text').join('/bill/sample/text'); page.sample = true;
  }
  else if (ref.congress > clock.congressAt(Date.now()) || ref.number < 1) { page = BP.notFound(ref); status = 404; cache = 'public, max-age=300'; }
  else {
    try {
      const [got, live] = await Promise.all([readChunk(ref), ref.text ? null : readLive(ref, url)]);
      const rec = got.chunk && got.chunk[String(ref.number)];
      if (rec && ref.text) {
        const versions = BT.versionsOf(rec), code = ref.version || (versions[0] && versions[0].code);
        if (!code || (ref.version && versions.length && !versions.some((v) => v.code === code))) { page = BP.notFound(ref); status = 404; cache = 'public, max-age=300'; }
        else {
          let t = null;
          try {
            const r = await fetch(BT.xmlUrl(BT.packageName(ref.congress, ref.type, ref.number, code)), { redirect: 'follow', signal: AbortSignal.timeout(15000), cf: { cacheTtl: 86400, cacheEverything: true } });
            if (r.ok) t = BT.render(await r.text());
          } catch { /* the page says the text could not be read, and links the PDF */ }
          page = BP.renderText(rec, ref, t, versions, code);
          if (!t) { status = 503; cache = 'no-store'; } else cache = 'public, max-age=300, s-maxage=86400';
        }
      } else if (rec) { const o = BP.applyLive(rec, live && live.links ? null : live); page = BP.render(o.rec, ref, { live: o.used, links: live && live.links ? live.links : live && !live.error && /congress\.gov/.test(String(live.source || '')) ? { sapUrl: live.sapUrl, ruleUrl: live.ruleUrl, ruleTitle: live.ruleTitle } : null }); if (o.used) cache = 'public, max-age=60, s-maxage=120'; }
      else { page = BP.notFound(ref); status = 404; cache = 'public, max-age=300'; }
    } catch {
      page = { title: 'Bill page unavailable', description: 'The bill data could not be read just now.', html: '<article class="bp"><h1 class="bp-title">This bill page could not be loaded</h1><p class="bp-note">The stored bill data did not answer. Try again in a minute.</p></article>' };
      status = 503; cache = 'no-store';
    }
  }

  const body = (page.sample ? '<p class="bp-note">Sample bill: made up to show every part of the page. Real bills live at /bill/hr/1 and so on.</p>' : '') + page.html;
  const res = await frame({ request, next }, { ...page, html: body }, status, cache, page.sample || status !== 200);
  if (edge && status === 200 && !page.sample) { try { await edge.put(edgeKey(request), res.clone()); } catch { /* not kept */ } }
  return res;
}
