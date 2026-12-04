#!/usr/bin/env python3
"""DESCHLER-BROWN VOLUME 18 (Chapter 41, the budget process), which govinfo files as PDF only: reads the text of each section's PDF into precedents-data/d18.json, the shape of the other Deschler rows, with the PDF page.
It is the 2017 series' parser (dev/precedents-index-2017.py) pointed at one volume; the section text is explanation first, so a section "§ 8. Section 904" is a row whose holding is its title and first sentences:
{chapters: {number: title}, rows: [[vol, chapter, section, granule, holding, account, page]]}.

    # 1. the PDFs: https://www.govinfo.gov/content/pkg/GPO-HPREC-DESCHLERS-V18/pdf/<granule>.pdf for each \u00a7 granule of dev/precedents.json's Deschler volume 18
    # 2. their text, one file per PDF (macOS; PDFKit):  swift pdf-text.swift in.pdf out.txt   (writes "=====PAGE n=====" before each page)
    python3 -I dev/precedents-index-d18.py <folder of .txt files> dev/precedents.json

The series has two kinds of entry. "§ 3. Clerk as Presiding Officer" opens an explanatory section (the title and the first sentences of its text are the holding), and "§ 2.1 While the Chair does not construe the
constitutionality of ... , the Chair has ..." is a numbered precedent (its first sentence is the holding, the rest the account). Running heads, page numbers, the printer's line, and each page's footnotes
(a line "7. See ..." under a marker "(7)" that the page's text carries) are dropped. A section's number must rise through a file, so a "§ 2.2, infra" in a cross reference is text.
"""
import glob, json, os, re, sys, collections

folder, meta = sys.argv[1], sys.argv[2]
chapters = {}
for s in json.load(open(meta))['sets']:
    if s['id'] == 'deschler':
        for v in s['volumes']:
            if not v['id'].endswith('-V18'): continue
            for g in v['granules']:
                m = re.match(r'Ch\. (\d+)\.\s*(.*)', g['title'])
                if g['depth'] == 1 and m: chapters[m.group(1)] = m.group(2).strip()

ABBR = {'v', 'vs', 'mr', 'mrs', 'ms', 'hon', 'st', 'no', 'jr', 'sr', 'co', 'gen', 'col', 'dr', 'sec', 'secs', 'u', 's', 'c', 'cong', 'stat', 'ex', 'rel', 'al', 'et', 'inc', 'p', 'pp', 'vol', 'ch', 'art', 'res', 'h', 'con', 'ed', 'sess', 'cl', 'rep', 'sen', 'del', 'resp', 'reg', 'rec', 'e', 'g', 'i', 'cf', 'seq'}
def sentence_end(x, start=0):
    for m in re.finditer(r'[.?!][”’"\')\]]*\s+(?=[A-Z“(])', x[start:]):
        i = start + m.start()
        w = re.search(r'([A-Za-z]+)$', x[:i])
        if w and w.group(1).lower() in ABBR: continue
        if re.search(r'\b[A-Z]$', x[:i]): continue
        return i + 1, start + m.end()
    return None

def cut(x, n=300):
    return x if len(x) <= n else x[:n].rsplit(' ', 1)[0] + '…'

def clean(x):
    x = re.sub(r'(?<=[A-Za-z.,;:”’])\(\d{1,3}\)(?=\s|$)', '', x)   # footnote marks run into the text: "organization.(1) If"
    return re.sub(r'\s+', ' ', x).strip()

CHROME = re.compile(r'^(?:VerDate\b.*|PRECEDENTS OF THE HOUSE|\d{1,4}|(?:[A-Z][A-Za-z ,’\'&–—-]+ )?Ch\. \d+ § [\d.]+|Jkt .*|Frm .*|Fmt .*|Sfmt .*)$')

rows = []
for f in sorted(glob.glob(os.path.join(folder, '*.txt'))):
    gid = os.path.basename(f)[:-4]
    if re.search(r'-V\d+-1$', gid): continue      # the volume's front matter: its contents list repeats every section heading
    vol = re.search(r'-V(\d+)', gid).group(1)
    pages = open(f, encoding='utf-8', errors='replace').read().split('=====PAGE ')[1:]
    lines = []     # (page, text)
    ch = next(iter(chapters)) if len(chapters) == 1 else None      # one chapter: a section's first page has no running head yet, and belongs to it
    for pg in pages:
        head, _, body = pg.partition('=====\n')
        n = int(head)
        ls = body.split('\n')
        for l in [x for x in ls if x.strip()][:2]:       # the running head is a page's first line or two ("ASSEMBLY OF CONGRESS Ch. 1 § 3"); a cross reference in the text or a note is not one
            m = re.match(r'^(?:[A-Z][A-Za-z ,’\'&–—-]+ )?Ch\. (\d+) § \d+(?:\.\d+)?$', l.strip())
            if m and m.group(1) in chapters: ch = m.group(1)
        ls = [l for l in ls if not CHROME.match(l.strip())]
        # the page's footnotes: from the first "N. text" line whose mark "(N)" the text above it carries
        cutat = None
        for i, l in enumerate(ls):
            m = re.match(r'(\d{1,3})\. \S', l)
            if m and re.search(r'\(%s\)' % m.group(1), ' '.join(ls[:i])): cutat = i; break
        if cutat is not None: ls = ls[:cutat]
        lines += [(n, l, ch) for l in ls if l.strip()]
    secs, last = [], None
    for n, l, c in lines:
        m = re.match(r'§ (\d+)(?:\.(\d+))?(\.?)\s+(?=\S)', l)
        if m:
            key = (int(m.group(1)), int(m.group(2) or 0))
            if last is None or key > last:
                last = key
                secs.append({'num': m.group(1) + ('.' + m.group(2) if m.group(2) else ''), 'item': bool(m.group(2)), 'page': n, 'ch': c, 'lines': [l[m.end():]]})
                continue
        if secs: secs[-1]['lines'].append(l)
    for s in secs:
        text = ' '.join(s['lines'])
        text = re.sub(r'(?<=[a-z–])- (?=[a-z])', '- ', text)
        text = clean(text)
        if s['item']:
            k = sentence_end(text)
            head, rest = (text[:k[0]], text[k[1]:]) if k else (text, '')
        else:
            # "Clerk as Presiding Officer" then the text: the title is the first line(s) up to the paragraph; the first sentences follow
            title_lines = []
            for ln in s['lines']:
                title_lines.append(ln)
                if not re.search(r'[-–]$', ln.strip()): break
            title = clean(' '.join(title_lines)).replace('- ', '')
            body = clean(' '.join(s['lines'][len(title_lines):]))
            k = sentence_end(body)
            first = body[:k[0]] if k else body
            rest = body[k[1]:] if k else ''
            head = (title.rstrip('.') + '. ' + first).strip()
        head, rest = head.strip(), rest.strip()
        if len(head) > 420:
            k = sentence_end(head, 60)
            if k: head, rest = head[:k[0]], head[k[1]:] + ' ' + rest
        if len(head) > 20 and s['ch'] and (len(head) > 45 or rest): rows.append([vol, s['ch'], s['num'], gid, head, cut(rest.strip()), s['page']])

# a word broken at a line's end ("elect- ed") is whole where the series spells the joined word elsewhere
words = collections.Counter(w.lower() for r in rows for w in re.findall(r'[A-Za-z]+', r[4] + ' ' + r[5]))
def mend(x):
    return re.sub(r'([A-Za-z]+)- ([a-z]+)', lambda m: (m.group(1) + m.group(2)) if words[(m.group(1) + m.group(2)).lower()] >= 2 else m.group(1) + '-' + m.group(2), x)
seen, uniq = set(), []
for r in rows:
    r[4], r[5] = mend(r[4]), mend(r[5])
    k = (r[0], r[1], r[2], r[4][:80])
    if k not in seen: seen.add(k); uniq.append(r)
os.makedirs('precedents-data', exist_ok=True)
p = 'precedents-data/d18.json'
# a printed rule line (a run of dashes) between the paragraphs is the page's, not text
for r in uniq:
    r[4], r[5] = [re.sub(r'\s*-{10,}\s*', ' ', x).strip() for x in (r[4], r[5])]
json.dump({'chapters': chapters, 'rows': uniq}, open(p, 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(uniq), 'sections,', len(chapters), 'chapters ->', p, os.path.getsize(p) // 1024, 'KB')
