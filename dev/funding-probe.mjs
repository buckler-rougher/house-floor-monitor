for (const h of ['https://api-staging.evanhollander.org', 'https://api.evanhollander.org']) {
  const r = await fetch(`${h}/api/appropriations?x=${Date.now()}`).catch((e) => ({ status: 0, json: async () => ({}), headers: new Map() }));
  const j = await r.json().catch(() => ({}));
  console.log('HOST', h, r.status);
  console.log('DISC', JSON.stringify(j.discovery || {}).slice(0, 700));
  console.log('FUND', JSON.stringify({ ...(j.funding || {}), expires: (j.funding?.expires || []).length }), 'checked', j.fundingChecked);
}
