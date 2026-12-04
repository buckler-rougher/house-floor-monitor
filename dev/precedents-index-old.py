#!/usr/bin/env python3
"""HINDS' AND CANNON'S PRECEDENTS: reads each chapter's govinfo HTML (a plain-text page; fetch them with the same address dev/precedents-index.py's docstring names, one per chapter granule of
GPO-HPREC-HINDS-V1..5 and GPO-HPREC-CANNONS-V6..11) into precedents-data/hinds.json and precedents-data/cannon.json, the shape precedents-data/deschler.json has:
{chapters: {number: title}, rows: [[vol, chapter, section, granule, holding, account]]}.

    python3 -I dev/precedents-index-old.py <folder of chapter .htm files>

A section here is one numbered paragraph: "  1964. In the electoral count of 1869 objection was made that ... counted.--On February 10, 1869,\\1\\ during the count ..." Its first sentence, up to the "--", is
the holding (the headnote); what follows is the account. Footnotes sit between a dashed line and the next page's running head ("Sec. 1966"); they are dropped whole, as are the "\\1\\" marks in the text.
Section numbers rise through a chapter, so a numbered line that does not follow the last one (a list inside a quotation) is text, not a new section.
"""
import glob, html, json, os, re, sys

folder = sys.argv[1]
SETS = {"Hinds'": 'hinds', "Cannon's": 'cannon'}
out = {k: {'chapters': {}, 'rows': []} for k in SETS.values()}

def clean(x):
    x = re.sub(r'\s*\\\d{1,3}\\', '', x)          # footnote marks: "February 10,\2\ during"
    x = x.replace('``', '\u201c').replace("''", '\u201d')
    return re.sub(r'\s+', ' ', x).strip()

# a sentence ends at a period before a capital, unless the period closes an abbreviation ("Blakey v. Golladay", "Mr. Jones", "St. Louis")
ABBR = {'v', 'vs', 'mr', 'mrs', 'messrs', 'hon', 'st', 'no', 'jr', 'sr', 'co', 'gen', 'col', 'dr', 'sec', 'secs', 'u', 's', 'cong', 'stat', 'ex', 'rel', 'al', 'et', 'inc', 'mass', 'pa', 'va', 'ala', 'ga', 'tenn', 'ill', 'ind', 'ky', 'mo', 'md', 'mich', 'minn', 'wis', 'cal', 'conn', 'del', 'fla', 'kan', 'la', 'miss', 'neb', 'nev', 'okla', 'ore', 'wash', 'wyo', 'ariz', 'ark', 'colo', 'dak', 'idaho', 'mont', 'tex', 'vt', 'nh', 'nj', 'ny', 'nc', 'sc', 'ri', 'wva', 'dc', 'p', 'pp', 'vol', 'ch', 'art'}
def sentence_end(x, start=0):
    for m in re.finditer(r'(?<=[a-z\)])\.\s+(?=[A-Z])', x[start:]):
        i = start + m.start()
        w = re.search(r'([A-Za-z]+)$', x[:i])
        if w and w.group(1).lower() in ABBR: continue
        if re.search(r'\b[A-Z]$', x[:i]): continue          # an initial ("Paul C. Jones")
        return i, start + m.end()
    return None

def cut(x, n=300):
    return x if len(x) <= n else x[:n].rsplit(' ', 1)[0] + '…'

def drop_notes(lines):
    keep, notes = [], False
    for i, ln in enumerate(lines):
        if notes:
            # a footnote block runs until a running head ("Sec. 1966"), a blank line, or an indented line that is not a note ("\1\")
            if re.match(r'\s*Sec\. [\d\w]+\s*$', ln): notes = False; continue
            if not ln.strip() or (ln.startswith('  ') and not re.match(r'\s+\\\d+\\', ln)): notes = False
            else: continue
        if re.match(r'-{20,}\s*$', ln):
            j = i + 1
            while j < len(lines) and not lines[j].strip(): j += 1
            if j < len(lines) and re.match(r'\s*\\\d+\\', lines[j]): notes = True; continue
        if re.match(r'\s*Sec\. [\d\w]+\s*$', ln): continue      # a running head
        keep.append(ln)
    return keep

for f in sorted(glob.glob(os.path.join(folder, '*.htm'))):
    gid = os.path.basename(f)[:-4]
    t = html.unescape(re.sub(r'<[^>]+>', '', open(f, encoding='utf-8', errors='replace').read()))
    m = re.search(r"\[(Hinds'|Cannon's) Precedents, Volume (\d+)\]\s*\[Chapter (\d+)\s*-\s*([^\]]*)\]", t)
    if not m: continue
    key, vol, ch, title = SETS[m.group(1)], m.group(2), m.group(3), re.sub(r'\s+', ' ', m.group(4)).strip()
    out[key]['chapters'][ch] = title
    lines = drop_notes(t[m.end():].split('\n'))
    secs, last = [], None
    for ln in lines:
        s = re.match(r'  (\d{1,4})\. (?=\S)', ln)
        if s:
            n = int(s.group(1))
            if last is None or last < n <= last + 25:
                last = n; secs.append([str(n), [ln[s.end():]]]); continue
        if secs: secs[-1][1].append(ln)
    for num, ls in secs:
        text = clean(' '.join(ls))
        if '--' in text[:700]:
            head, rest = text.split('--', 1)
        else:
            k = sentence_end(text)
            head, rest = (text[:k[0] + 1], text[k[1]:]) if k else (text, '')
        head, rest = head.strip(), rest.strip()
        if len(head) > 500:
            k = sentence_end(head, 40)
            if k: head, rest = head[:k[0] + 1], head[k[1]:] + ' ' + rest
        if len(head) > 20 and re.match(r'[A-Z0-9"“‘\']', head):
            out[key]['rows'].append([vol, ch, num, gid, head, cut(rest.strip())])

# a word broken at a line's end reads "Fifty- sixth" or "re- port": whole where the corpus spells the joined word elsewhere (3 times or more), a hyphenated compound where it does not
import collections
words = collections.Counter(w.lower() for d in out.values() for r in d['rows'] for w in re.findall(r'[A-Za-z]+', r[4] + ' ' + r[5]))
def mend(x):
    return re.sub(r'([A-Za-z]+)- ([a-z]+)', lambda m: (m.group(1) + m.group(2)) if words[(m.group(1) + m.group(2)).lower()] >= 3 else m.group(1) + '-' + m.group(2), x)
for d in out.values():
    for r in d['rows']: r[4], r[5] = mend(r[4]), mend(r[5])

os.makedirs('precedents-data', exist_ok=True)
for key, d in out.items():
    seen, uniq = set(), []
    for r in d['rows']:
        k = (r[0], r[1], r[2], r[4][:80])
        if k not in seen: seen.add(k); uniq.append(r)
    d['rows'] = uniq
    p = f'precedents-data/{key}.json'
    for r in d['rows']:   # a printed rule line (a run of dashes) between the paragraphs is the page's, not text
        r[4], r[5] = [re.sub(r'\s*-{10,}\s*', ' ', x).strip() for x in (r[4], r[5])]
    json.dump(d, open(p, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(key, len(uniq), 'precedents,', len(d['chapters']), 'chapters ->', p, os.path.getsize(p) // 1024, 'KB')
