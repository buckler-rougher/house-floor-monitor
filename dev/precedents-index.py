#!/usr/bin/env python3
"""PRECEDENTS SEARCH INDEX: reads the HTML of Deschler's and Deschler-Brown Precedents (as govinfo serves it) into precedents-data/deschler.json, which lib/precedents-search.js searches in the browser.

    python3 dev/precedents-index.py <folder of the GPO-HPREC-DESCHLERS-*.htm files>

The files are govinfo's own, one per section (https://www.govinfo.gov/content/pkg/GPO-HPREC-DESCHLERS-V8/html/GPO-HPREC-DESCHLERS-V8-1-3-14.htm and so on, the granules dev/precedents.json lists as leaves with HTML).
Each precedent in them opens "Sec. 20.1" and one sentence stating what was held; this keeps, for each, its volume, chapter, number, that sentence, and the opening of the account (about 300 characters, cut at a word) after it. Nothing is
rewritten: a reader who wants the precedent follows the link to the section at govinfo. Shape: { chapters: { "26": "Unauthorized Appropriations; ..." }, rows: [[vol, ch, num, granule, holding, account]] }
"""
import re, os, json, html, glob, sys
folder = sys.argv[1]
rows = []; chapters = {}
def clean(x):
    # govinfo's page breaks ("[[Page 8275]]") and footnote marks run into the text ("1976,(9) during"): neither is the precedent's own words
    x = re.sub(r'\[\[Page\s+\d+\]\]', ' ', x)
    x = re.sub(r'(?<=[A-Za-z.,;:])\(\d{1,3}\)(?=\s|$)', '', x)
    return re.sub(r'\s+', ' ', x).strip()
def cut(x, n=300):
    # the account's opening, ended at a word, not in the middle of one
    return x if len(x) <= n else x[:n].rsplit(' ', 1)[0] + '\u2026'
for f in sorted(glob.glob(os.path.join(folder, '*.htm'))):
    gid = os.path.basename(f)[:-4]
    t = html.unescape(re.sub(r'<[^>]+>', '', open(f, encoding='utf-8', errors='replace').read()))
    m = re.search(r"\[Deschler[^\]]*Volume (\d+)[^\]]*\]\s*\[(?:Chapter|Ch\.)\s+(\d+)\.?\s+([^\]]*)\]", t)
    if not m: continue
    vol, ch, chtitle = m.group(1), m.group(2), re.sub(r'\s+', ' ', m.group(3)).strip()
    chapters[ch] = chtitle
    for p in re.split(r'\n(?=Sec\.\s+\d+\.\d+\s)', t)[1:]:
        mm = re.match(r'Sec\.\s+(\d+\.\d+)\s+(.*?)\n\s*\n(.*)', p, re.S)
        if not mm: continue
        rest = re.sub(r'-{20,}.*?-{20,}', '', mm.group(3), flags=re.S)
        if re.match(r'[A-Z0-9"\u201c\u2018\']', clean(mm.group(2))): rows.append([vol, ch, mm.group(1), gid, clean(mm.group(2)), cut(clean(rest))])
os.makedirs('precedents-data', exist_ok=True)
json.dump({'chapters': chapters, 'rows': rows}, open('precedents-data/deschler.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(rows), 'precedents,', len(chapters), 'chapters ->', 'precedents-data/deschler.json', os.path.getsize('precedents-data/deschler.json') // 1024, 'KB')
