const hosts = ['https://api.evanhollander.org', 'https://api-staging.evanhollander.org'];
for (const h of hosts) for (let i = 0; i < 3; i++) {
  const r = await fetch(`${h}/api/appropriations?x=${Date.now()}`, { headers: { 'User-Agent': 'Mozilla/5.0 probe' } }).catch((e) => ({ status: 0, text: async () => String(e), headers: new Map() }));
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  console.log('HOST', h, 'try', i, 'status', r.status, 'cf-ray', r.headers.get && r.headers.get('cf-ray'));
  if (j) { console.log('FUNDING', JSON.stringify({ through: j.funding?.through, bill: j.funding?.bill, law: j.funding?.law, hand: j.funding?.hand, stale: j.funding?.stale, n: (j.funding?.expires || []).length, err: j.discovery?.fundingError, perr: j.discovery?.fundingPendingError })); break; }
  await new Promise((x) => setTimeout(x, 4000));
}
