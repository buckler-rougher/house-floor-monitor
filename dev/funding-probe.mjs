const j = await (await fetch('https://api-staging.evanhollander.org/api/appropriations')).json();
console.log('THROUGH', j.funding?.through, 'BILL', j.funding?.bill, 'N', (j.funding?.expires || []).length);
for (const x of j.funding?.expires || []) console.log('PROG', x);
