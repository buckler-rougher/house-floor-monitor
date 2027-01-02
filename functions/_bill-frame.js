// The frame every bill page is poured into: bill-template.html (dev/bill-page.mjs), with the page's title, description, canonical address and body filled in.
// Shared by /bill/... (functions/bill/[[path]].js) and /bills (functions/bills.js). The template is fetched from the site's own assets, so it carries the security headers _headers puts on every page.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function frame({ request, next }, page, status, cache, noindex) {
  const url = new URL(request.url);
  const tpl = await next(new Request(new URL('/bill-template.html', url), { headers: request.headers }));
  const text = await tpl.text();
  const out = text.replace(/\{\{TITLE\}\}/g, () => esc(page.title)).replace(/\{\{DESCRIPTION\}\}/g, () => esc(page.description)).replace(/\{\{CANONICAL\}\}/g, () => esc(page.canonical || url.origin + url.pathname))
    .replace('{{ROBOTS}}', noindex ? '<meta name="robots" content="noindex">' : '').replace('{{BODY}}', () => page.html);
  const headers = new Headers(tpl.headers);
  for (const h of ['content-length', 'etag', 'content-encoding', 'last-modified']) headers.delete(h);
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', cache);
  return new Response(request.method === 'HEAD' ? null : out, { status, headers });
}
