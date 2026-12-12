const r = await fetch(`https://api-staging.evanhollander.org/api/appropriations?x=${Date.now()}`);
const j = await r.json();
console.log('STATUS', r.status, 'at', new Date(j.at).toISOString(), 'cache', r.headers.get('cf-cache-status'), r.headers.get('age'));
console.log('DISC', JSON.stringify(j.discovery).slice(0, 800));
console.log('FUND', JSON.stringify({ ...j.funding, expires: undefined }), 'checked', j.fundingChecked);
