const key = process.env.CONGRESS_API_KEY;
const SEED = [53, 93, 122, 161, 177, 211, 242, 282, 294, 313, 354, 377, 405, 426, 436, 458, 489, 499, 530, 566, 580, 672, 682, 707, 722, 873, 879, 916, 936, 951, 953, 977, 988, 992, 1009, 1014, 1032, 1042, 1057, 1075, 1095, 1115, 1131, 1174, 1175, 1189, 1224, 1247, 1275, 1300, 1333, 1345, 1377, 1398, 1423, 1438, 1499, 1530, 1596, 1650, 1656];
const all = []; let off = 0, total = 0;
for (;;) {
  const r = await fetch(`https://api.congress.gov/v3/bill/119/hres?api_key=${key}&limit=250&offset=${off}&sort=updateDate+asc&format=json`);
  if (!r.ok) { console.log('list', r.status); break; }
  const j = await r.json(); total = j.pagination.count; all.push(...j.bills); off += 250; if (off >= total) break;
}
console.log('total hres', total, 'got', all.length);
const rules = all.filter((b) => /providing for/i.test(b.title || '') && /consideration|concurrence|suspension|disposition|waiving/i.test(b.title || ''));
const starts = all.filter((b) => /^providing for consideration/i.test(b.title || ''));
console.log('providing-for-consideration (start):', starts.length);
const nums = new Set(starts.map((b) => b.number));
console.log('seed not matched:', SEED.filter((n) => !nums.has(String(n)) && !nums.has(n)));
console.log('matched not in seed:', starts.map((b) => +b.number).filter((n) => !SEED.includes(n)).join(','));
console.log('other "Providing for" titles:'); for (const b of all) if (/^providing for/i.test(b.title) && !/^providing for consideration/i.test(b.title)) console.log(' ', b.number, b.title.slice(0, 110), '|', (b.latestAction || {}).text?.slice(0, 80));
// outcomes
const out = [];
for (const b of starts) {
  const r = await fetch(`https://api.congress.gov/v3/bill/119/hres/${b.number}/actions?api_key=${key}&limit=250&format=json`);
  if (!r.ok) { out.push(b.number + ' HTTP ' + r.status); continue; }
  const acts = (await r.json()).actions || [];
  const hits = acts.filter((a) => /agreeing|agreed|passed|failed|table|laid/i.test(a.text)).map((a) => `${a.actionDate} ${a.text.slice(0, 110)}`);
  out.push(`${b.number} :: ${hits.join(' || ')}`);
}
console.log(out.join('\n'));
