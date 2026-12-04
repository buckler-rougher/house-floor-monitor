#!/usr/bin/env python3
"""THE LAST STEP of the precedents index: clears what the printed pages left in the text of precedents-data/*.json. Safe to run again (it changes nothing the second time).

    python3 -I dev/precedents-tidy.py

What it clears: control characters; a printed rule line (a run of dashes) and a dot leader; a Hinds' running head that ran into a section; the TeX quotes (``like this'') in Deschler's; a footnote number glued to its
word (Deschler's "Act of 1970(8) in", "Congress.''(9) The", "1945,~(17) Mr.") when the number follows punctuation or a four-digit year, since "(1) That" in a list or "(a)(1)" in a citation is text; and a compound
broken at a line's end ("unanimous- consent" is "unanimous-consent"; "elect- ed" is "elected" where the series spells the joined word elsewhere and more often than the hyphenated pair).
"""
import json, re, collections, os, sys

CTRL = re.compile('[\x00-\x08\x0b\x0c\x0e-\x1f­​﻿]')
HEAD = re.compile(r'PRECEDENTS OF THE HOUSE OF REPRESENTATIVES\. THE HOUSE THE JUDGE OF CONTESTED ELECTIONS\.\s*')
NOTE = re.compile(r'(?:(?<=[.”’"\'])|(?<=\d{4}))\(\d{1,3}\)(?=\s|$)')
JOIN = {'and', 'or', 'nor', 'to'}   # "pre- and post-war" is a suspended hyphen, not a broken word

def tidy_text(x, deschler):
    x = CTRL.sub('', x)
    x = re.sub(r'\s*-{10,}\s*', ' ', x)
    x = re.sub(r'\s*\.{5,}\s*', ' ', x)
    x = HEAD.sub('', x)
    x = x.replace('\u2018\u2018', '\u201c').replace('\u2019\u2019', '\u201d')   # a PDF's double quotes come out as two singles
    if deschler:
        x = x.replace('``', '“').replace("''", '”')
        x = re.sub(r"`([^`']+)'", '‘\\1’', x)
        x = re.sub(r'~(?=\(\d{1,3}\))', '', x)
        x = NOTE.sub('', x)
    return re.sub(r'\s{2,}', ' ', x).strip()

def main():
    for f in ('hinds', 'cannon', 'deschler', 'p2017', 'd18'):
        p = f'precedents-data/{f}.json'
        d = json.load(open(p, encoding='utf-8'))
        rows = d['rows']; changed = 0
        for r in rows:
            for k in (4, 5):
                n = tidy_text(r[k], f == 'deschler')
                if n != r[k]: r[k] = n; changed += 1
        if f == 'deschler':
            blob = ' '.join(r[4] + ' ' + r[5] for r in rows).lower()
            words = collections.Counter(re.findall(r'[a-z]+', blob))
            hyph = collections.Counter(re.findall(r'[a-z]+-[a-z]+', blob))
            def mend(m):
                a, b = m.group(1), m.group(2)
                if b in JOIN: return m.group(0)
                # one word where the series spells it so elsewhere (at least twice, and more often than the hyphenated pair: "unanimous-consent" is never "unanimousconsent")
                j = (a + b).lower(); h = (a + '-' + b).lower()
                return a + b if words[j] >= 2 and words[j] > hyph[h] else a + '-' + b
            for r in rows:
                for k in (4, 5):
                    n = re.sub(r'([A-Za-z]+)- ([a-z]+)', mend, r[k])
                    if n != r[k]: r[k] = n; changed += 1
        json.dump(d, open(p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        print(f, changed, 'fields changed')

main()
