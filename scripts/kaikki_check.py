"""Check our pack against Wiktionary's Dutch entries (kaikki.org extract in data/raw/kaikki/dutch.jsonl):
- nouns: de/het (gender m/f = de, n = het) and plural
- all entries: Wiktionary's English glosses next to ours, for a manual read
Usage: python -I scripts/kaikki_check.py data/work/a1_core_draft.txt data/work/wiktionary_report.txt"""
import json, re, sys, pathlib, collections
root = pathlib.Path(__file__).resolve().parent.parent
src, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
COLS = ['dutch', 'hint', 'article', 'plural', 'pos', 'english', 'theme', 'forms', 'note']

rows = []
for line in open(src, encoding='utf-8'):
    if line.strip() and not line.startswith('#'):
        f = [x.strip() for x in line.rstrip('\n').split('|')]
        rows.append(dict(zip(COLS, f + [''] * (len(COLS) - len(f)))))
key = lambda r: r['dutch'].rstrip('!?.').replace('...', '').strip()
wanted = {key(r) for r in rows} | {key(r).lower() for r in rows}

index = collections.defaultdict(list)
with open(root / 'data/raw/kaikki/dutch.jsonl', encoding='utf-8') as fh:
    for line in fh:
        # cheap filter first, then a real parse: "word" also appears inside other fields
        if not any(f'"word": "{x}"' in line for x in re.findall(r'"word": "([^"]*)"', line) if x in wanted):
            continue
        e = json.loads(line)
        if e.get('word') in wanted:
            index[e['word']].append(e)

POSMAP = {'noun': 'noun', 'verb': 'verb', 'adj': 'adj', 'adv': 'adv', 'pron': 'pron', 'prep': 'prep',
          'conj': 'conj', 'num': 'num', 'art': 'article', 'interj': 'intj', 'q': None, 'phrase': None}
ART = {'n': 'het', 'm': 'de', 'f': 'de', 'c': 'de', 'p': 'de'}

problems, report = [], []
for r in rows:
    word = key(r)
    ents = index.get(word) or index.get(word.lower()) or []
    want_pos = POSMAP.get(r['pos'])
    sel = [e for e in ents if want_pos is None or e.get('pos') == want_pos] or ents
    gl = []
    for e in sel:
        for s in e.get('senses', []):
            for g in s.get('glosses', [])[:1]:
                if g not in gl: gl.append(g)
    line = f"{r['article'] + ' ' if r['article'] else ''}{r['dutch']} [{r['pos']}] = {r['english']}\n    wikt: {' | '.join(gl[:6]) if gl else '(no Dutch entry)'}"
    if r['pos'] == 'noun' and r['article'] in ('de', 'het'):
        genders, plurals = set(), set()
        for e in sel:
            if e.get('pos') != 'noun': continue
            for h in e.get('head_templates', []):
                if h.get('name') == 'nl-noun':
                    for g in re.split(r'[,/]', h.get('args', {}).get('1', '')):
                        if g.strip(): genders.add(g.strip())
            for fm in e.get('forms', []):
                if 'plural' in fm.get('tags', []) and 'diminutive' not in fm.get('tags', []): plurals.add(fm['form'])
        arts = {ART.get(g[:1]) for g in genders}
        if not genders: problems.append(f"{word}: no gender found, check by hand")
        elif r['article'] not in arts: problems.append(f"{word}: we say {r['article']}, Wiktionary {sorted(genders)}")
        if r['plural'] and plurals and r['plural'] not in plurals: problems.append(f"{word}: we say plural {r['plural']}, Wiktionary {sorted(plurals)}")
        if not r['plural'] and plurals: problems.append(f"{word}: we give no plural, Wiktionary {sorted(plurals)}")
        line += f"\n    noun: {sorted(genders)} plural {sorted(plurals)}"
    if not ents and r['pos'] != 'phrase': problems.append(f"{word}: not in Wiktionary, check by hand")
    report.append(line)
out.write_text('PROBLEMS\n' + '\n'.join(problems) + '\n\nALL ENTRIES\n' + '\n'.join(report), encoding='utf-8')
print(len(rows), 'entries;', len(problems), 'problems')
print('\n'.join(problems))
