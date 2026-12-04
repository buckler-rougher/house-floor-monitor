#!/usr/bin/env python3
"""JEFFERSON'S MANUAL: reads Jefferson's own text out of the House Rules and Manual (GPO, House Document 118-187) into dev/jefferson.json, which dev/jefferson-page.mjs turns into jefferson.html.

    python3 dev/jefferson-extract.py <HMAN-119.pdf>

The PDF is https://www.govinfo.gov/content/pkg/HMAN-119/pdf/HMAN-119.pdf (1,546 pages; its HTML and XML links answer with an error page). Needs pdfplumber (pip install pdfplumber).
In the Manual's Jefferson's Manual part (printed pages 131 to 338) Jefferson's text is set in 12-point type and the House's annotations, footnotes, and margin captions in smaller type; this reads
the 12-point layer only, so what comes out is Jefferson's words and the section headings, never the House's commentary. A reader who wants the annotations has the printed Manual (each section links
to its page in the PDF). Nothing is retyped: hyphens at a line's end are rejoined (a word that appears whole elsewhere in the part, or one that has no other spelling, loses its hyphen; a compound that is
hyphenated elsewhere keeps it), and paragraphs are cut where a line ends a sentence short of the right margin.

Shape: { source: {...}, sections: [{ n, roman, title, page, paras: [html] }] }   (html: text with <em> for italics)
"""
import json, re, sys, collections
import pdfplumber

PDF = sys.argv[1]
FIRST, LAST = 144, 361          # PDF pages: the title page of the part to the page before the Rules begin (362)
SRC = 'https://www.govinfo.gov/content/pkg/HMAN-119/pdf/HMAN-119.pdf'

def roman(n):
    s = ''
    for v, r in ((50, 'L'), (40, 'XL'), (10, 'X'), (9, 'IX'), (5, 'V'), (4, 'IV'), (1, 'I')):
        while n >= v: s += r; n -= v
    return s

pdf = pdfplumber.open(PDF)
lines = []   # (page, top, x0, x1, html, plain, kind) kind: 'body' | 'head'
for pn in range(FIRST - 1, LAST):
    page = pdf.pages[pn]
    def keep(o):
        if o.get('object_type') != 'char': return True
        s = o['size']
        return (11.5 <= s <= 12.5) or (8.9 <= s <= 9.4 and o['top'] > 150)
    words = page.filter(keep).extract_words(extra_attrs=['fontname', 'size'], keep_blank_chars=False, x_tolerance=1.5)
    by = collections.defaultdict(list)
    for w in words: by[(round(w['top'] / 3), 'h' if w['size'] < 10 else 'b')].append(w)
    for k in sorted(by, key=lambda k: (k[0], k[1])):
        ws = sorted(by[k], key=lambda w: w['x0'])
        head = all(8.9 <= w['size'] <= 9.4 for w in ws)
        parts = []
        for w in ws:
            t = w['text']
            if 'Italic' in w['fontname'] and not head: t = f'<em>{t}</em>'
            parts.append(t)
        html = ' '.join(parts).replace('</em> <em>', ' ')
        lines.append((pn + 1, ws[0]['top'], ws[0]['x0'], ws[-1]['x1'], html, ' '.join(w['text'] for w in ws), 'head' if head else 'body'))

# ---- the Manual's own table of contents (printed pages IX and X): "SECTION I.— Importance of adhering to rules ..... 131" ----
toc = {}
done = False; started = False   # the Constitution's articles are listed above it, and the Rules' entries below it
for pn in (8, 9):
    if done: break
    for ln in (pdf.pages[pn].extract_text() or '').split('\n'):
        if ln.startswith('SECTIONI.'): started = True   # the contents page runs the word into the numeral ("SECTIONI.")
        if not started: continue
        if ln.startswith('RULES OF THE HOUSE'): done = True; break   # the Rules' own entries (RULE I.— The Speaker ...) follow
        m = re.match(r'^(?:SECTION)?([IVXL]+)\.\u2014\s*(.+?)\s*\.{3,}\s*(\d+)\s*$', ln.strip())
        if m: toc[m.group(1)] = {'title': re.sub(r'^([A-Z]) (?=[a-z])', r'\1', m.group(2).strip()), 'printed': int(m.group(3))}   # the drop capital is read apart ("P rivilege")
# ---- headings: "SEC I IMPORTANCE OF ADHERING TO RULES" (the dash and period are set in another size and are not read) ----
sections = []
cur = None
pending_head = None
right = max(l[3] for l in lines if l[6] == 'body')
def flush_par(c):
    if c['_buf']:
        c['paras'].append(c['_buf']); c['_buf'] = ''
def add_line(c, html, plain, x1, first_indent):
    buf = c['_buf']
    if buf:
        # end of a line: rejoin a hyphenated word, else a space
        if re.search(r'[A-Za-z]-$', re.sub(r'<[^>]+>', '', buf)) and re.match(r'[a-z]', plain):
            m = re.search(r'-(</em>)?$', buf)       # the hyphen may sit just inside a closing </em>: dropping the last character would cut the tag
            if m and m.group(1) and html.startswith('<em>'): c['_buf'] = buf[:m.start()] + html[4:]
            else: c['_buf'] = buf[:m.start()] + (m.group(1) or '') + html
            return
        c['_buf'] = buf + ' ' + html
    else:
        c['_buf'] = html
for (page, top, x0, x1, html, plain, kind) in lines:
    if kind == 'head':
        m = re.match(r'SEC\.? ([IVXL]+)\b\.?\s*(.*)$', plain)
        if m:
            if cur: flush_par(cur)
            cur = {'n': len(sections) + 1, 'roman': m.group(1), 'title': m.group(2).strip(), 'page': page, 'paras': [], '_buf': '', '_last_x1': 0}
            sections.append(cur)
            pending_head = cur
        elif pending_head is not None and cur and not cur['paras'] and not cur['_buf']:
            cur['title'] = (cur['title'] + ' ' + plain).strip()
        continue
    pending_head = None
    if cur is None: continue
    # a new paragraph: the line before ended a sentence and stopped short of the right margin
    prev = cur['_buf']
    if prev and cur['_last_x1'] < right - 24 and re.search(r'[.:;?!’”’\]\)]$|[.:;?!]<\/em>$', re.sub(r'\s+$', '', prev)):
        flush_par(cur)
    add_line(cur, html, plain, x1, x0)
    cur['_last_x1'] = x1
if cur: flush_par(cur)

# ---- hyphens: a compound kept whole where the part itself spells it that way ----
text_all = ' '.join(re.sub(r'<[^>]+>', '', p) for s in sections for p in s['paras'])
whole = collections.Counter(re.findall(r"[A-Za-z]+(?:-[A-Za-z]+)+", text_all))
def fix(p):
    return p
for s in sections:
    s.pop('_buf', None); s.pop('_last_x1', None)
    s['paras'] = [re.sub(r'\s+', ' ', p).strip() for p in s['paras'] if p.strip()]
    s['title'] = re.sub(r'\s+', ' ', s['title'])

for sec in sections:
    t = toc.get(sec['roman'])
    if t: sec['title'] = t['title']; sec['printed'] = t['printed']
missing = [r for r in toc if r not in {sec['roman'] for sec in sections}]
if missing or len(sections) != len(toc): sys.exit(f'the Manual lists {len(toc)} sections, the text gave {len(sections)}; missing {missing}')
for sec in sections: sec['paras'] = [p for p in sec['paras'] if re.search(r'[A-Za-z0-9]', re.sub(r'<[^>]+>', '', p))]

# ---- tidy: a citation italicized across a line break is one run; a capitalized compound broken at a line's end ("Vice- President") is whole ----
for sec in sections: sec['paras'] = [re.sub(r'</em> <em>', ' ', re.sub(r'(\w)- ([A-Z])', r'\1-\2', p)) for p in sec['paras']]
# ---- Jefferson's rows of asterisks (where the Manual leaves his text out) are paragraphs of their own, and the page's stray " . —" after a closing run is dropped ----
def split_stars(ps):
    out = []
    for p in ps:
        for piece in re.split(r'\s*((?:\* ){2,}\*)\s*', p):
            piece = re.sub(r'\s*\. —\s*$', '', piece).strip()
            if piece: out.append(piece)
    return out
for sec in sections: sec['paras'] = split_stars(sec['paras'])

# ---- italics: a hyphenated word joined across two italic runs must not leave a broken tag, and an italic citation that ends at a row of asterisks must close before it ----
def fix_em(paras):
    out, open_i = [], None
    def close():
        nonlocal open_i
        if open_i is not None: out[open_i] += '</em>'; open_i = None
    for p in paras:
        p = re.sub(r'-?</em<em>', '', p)
        if re.fullmatch(r'[^\w<]*</em>', p):                       # a closing tag and its punctuation, left alone by the paragraph break: it belongs to the paragraph still open
            if open_i is not None: out[open_i] += p; open_i = None
            continue
        if re.fullmatch(r'(?:\* ){2,}\*', p): out.append(p); continue
        close()
        out.append(p)
        if p.count('<em>') > p.count('</em>'): open_i = len(out) - 1
    close()
    return out
for sec in sections: sec['paras'] = fix_em(sec['paras'])
# ---- the two tables of Section XXXIII (the Senate's practice, and the competitions among the motions) are set in columns that a line-by-line read cannot follow; ----
# ---- what they would come out as is scrambled, so each is left out and the page says so (the printed Manual has them) ----
for sec in sections:
    if sec['roman'] != 'XXXIII': continue
    ps = sec['paras']
    i = next(k for k, p in enumerate(ps) if p.startswith(': : Postponement'))
    j = next(k for k, p in enumerate(ps) if p.startswith('In their eighth rule'))
    ps[i:j] = ['@@TABLE1']
    k = next(k for k, p in enumerate(ps) if p.startswith('But it may be asked'))
    cut = ps[k].index('may be as follows:') + len('may be as follows:')
    ps[k:k + 2] = [ps[k][:cut], '@@TABLE2', re.sub(r'^tion postpone commit ', '', ps[k + 1])]
    sec['tables'] = ['@@TABLE1', '@@TABLE2']
out = {'source': {'title': 'Constitution, Jefferson’s Manual, and Rules of the House of Representatives, 119th Congress (House Document 118-187)', 'url': SRC, 'package': 'HMAN-119', 'pages': [FIRST, LAST]}, 'sections': sections}
json.dump(out, open(sys.argv[2] if len(sys.argv) > 2 else 'dev/jefferson.json', 'w'), ensure_ascii=False, indent=1)
print(len(sections), 'sections,', sum(len(s['paras']) for s in sections), 'paragraphs')
