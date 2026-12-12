const base = 'https://api.evanhollander.org';
for (const u of [`${base}/api/appropriations`, 'https://api-staging.evanhollander.org/api/appropriations']) {
  const r = await fetch(u).catch((e) => ({ status: 0, text: async () => String(e) }));
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  console.log(u, r.status);
  if (j) console.log(JSON.stringify({ funding: j.funding && { ...j.funding, expires: (j.funding.expires || []) }, fundingChecked: j.fundingChecked, err: j.discovery?.fundingError, perr: j.discovery?.fundingPendingError }, null, 1));
  else console.log(t.slice(0, 200));
}
