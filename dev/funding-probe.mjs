const t = await (await fetch('https://www.govinfo.gov/content/pkg/BILLS-119hr1520eah/html/BILLS-119hr1520eah.htm')).text();
const plain = t.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
console.log('len', plain.length);
const hits = [...plain.matchAll(/March 19, 2027/g)].map((m) => m.index);
console.log('hits', hits.length);
for (const i of hits.slice(0, 40)) console.log('>>', plain.slice(Math.max(0, i - 330), i + 40));
