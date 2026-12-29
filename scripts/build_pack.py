"""Build the review CSV for a word pack from a hand-made core list.
- adds spoken-frequency rank (OpenSubtitles) and NT2Lex level
- picks the easiest short Tatoeba example (Dutch + English) for each entry
- checks de/het against how often 'de X' and 'het X' occur in Tatoeba
- own example sentences (OWN file) replace the automatic pick
Usage: python -I scripts/build_pack.py CORE.txt OWN_EXAMPLES.txt OUT.csv"""
import csv, math, re, sys, pathlib, collections
root = pathlib.Path(__file__).resolve().parent.parent
src, ownf, out = (pathlib.Path(a) for a in sys.argv[1:4])
own = {}
for line in open(ownf, encoding='utf-8'):
    if line.strip() and not line.startswith('#'):
        k, nl_, en_ = [x.strip() for x in line.split('|')]
        own[k] = (nl_, en_)
used_own = set()
COLS = ['dutch', 'hint', 'article', 'plural', 'pos', 'english', 'theme', 'forms', 'note', 'cue']

def norm(s):
    return ' '.join(re.findall(r"[a-zà-ÿ0-9']+", s.lower().replace('één', 'een')))

rows, batch = [], 1
for line in open(src, encoding='utf-8'):
    m = re.match(r'# --- batch (\d+)', line)
    if m: batch = int(m.group(1))       # later batches come after the earlier ones in the study order
    if not line.strip() or line.startswith('#'): continue
    f = [x.strip() for x in line.rstrip('\n').split('|')]
    rows.append({**dict(zip(COLS, f + [''] * (len(COLS) - len(f)))), 'batch': batch})

rank = {}
for i, line in enumerate(open(root/'data/raw/opensubs/nl_50k.txt', encoding='utf-8')):
    rank.setdefault(line.split()[0], i + 1)
R = lambda w: rank.get(w, 60000)

order = ['A1', 'A2', 'B1', 'B2', 'C1']
nt = {}
for r in csv.DictReader(open(root/'data/raw/nt2lex/NT2Lex-CGN-v01.tsv', encoding='utf-8'), delimiter='\t'):
    for L in order:
        if r[f'F@{L}'] != '-':
            w = r['word'].lower()
            if w not in nt or order.index(L) < order.index(nt[w]): nt[w] = L
            break

sents = []
for line in open(root/'data/work/tatoeba_nl_en.tsv', encoding='utf-8'):
    i, nl, en, au = line.rstrip('\n').split('\t')
    toks = norm(nl).split()
    if 3 <= len(toks) <= 9 and len(nl) <= 60:
        ease = sum(math.log(R(t)) for t in toks) / len(toks) + 0.15 * max(0, len(toks) - 6) - 0.3 * int(au)
        sents.append((ease, i, nl, en, ' ' + ' '.join(toks) + ' ', set(toks)))
sents.sort()

def patterns(r):
    d = r['dutch']
    if r['forms']:
        forms = set(r['forms'].split(';')) | {d.split()[0]}
        extra = [w for w in norm(d).split()[1:] if w not in ('hebben',)]
        return [('forms', forms, extra)]
    core = norm(d.replace('...', ''))
    return [('phrase', ' ' + core + ' ', None)]

used = set()
own_texts = {' ' + norm(nl_) + ' ' for nl_, _ in own.values()}  # never reuse one of our own examples on another card

def example(r):
    for kind, p, extra in patterns(r):
        for s in sents:
            if s[1] in used or s[4] in own_texts: continue
            if kind == 'forms':
                if not (p & s[5]) or any(e not in s[5] for e in extra): continue
            elif p not in s[4]: continue
            if r['pos'] == 'noun' and r['article']:
                # want the noun with its own article, so the example also teaches de/het
                if f" {r['article']} {norm(r['dutch'])} " not in s[4]: continue
            used.add(s[1]); return s
    return None

alls = [norm(l.split('\t')[1]) for l in open(root/'data/work/tatoeba_nl_en.tsv', encoding='utf-8')]
blob = ' ' + ' | '.join(alls) + ' '
def dehet(w):
    w = re.escape(norm(w))
    skip = r'(?<! is)(?<! was)(?<! wordt)(?<! heb)(?<! dat)(?<!omdat)'  # 'is het maandag' is not 'het maandag'
    return len(re.findall(skip + rf' de {w} ', blob)), len(re.findall(skip + rf' het {w} ', blob))

def freq(r):
    if r['forms']: return min(R(f) for f in r['forms'].split(';'))
    toks = norm(r['dutch'].replace('...', '')).split()
    m = max(R(t) for t in toks) if toks else 60000
    return m // 4 if r['pos'] == 'phrase' else m  # phrases are worth more than their rarest word

flags = []
outrows = []
for r in rows:
    r['freq_rank'] = freq(r)
for r in sorted(rows, key=lambda r: (r['batch'], r['freq_rank'])):
    key = next((k for k in (f"{r['dutch']}#{r['hint']}", r['dutch']) if k in own), None)
    if key:
        used_own.add(key); s = (0, 'own', own[key][0], own[key][1])
    else:
        s = example(r)
    lvl = nt.get(norm(r['dutch']), '') if ' ' not in r['dutch'] else ''
    check = ''
    if r['pos'] == 'noun' and r['article'] in ('de', 'het'):
        d, h = dehet(r['dutch'])
        check = f'de {d} / het {h}'
        if (r['article'] == 'de' and h > d) or (r['article'] == 'het' and d > h):
            flags.append(f"{r['dutch']}: we say {r['article']}, Tatoeba {check}")
    outrows.append({**r, 'example_nl': s[2] if s else '', 'example_en': s[3] if s else '',
                    'example_source': ('own' if s[1] == 'own' else f'tatoeba:{s[1]}') if s else '', 'nt2lex_level': lvl, 'dehet_check': check})
out.parent.mkdir(exist_ok=True)
fields = ['order', 'batch', 'dutch', 'hint', 'article', 'plural', 'pos', 'english', 'theme', 'note',
          'example_nl', 'example_en', 'example_source', 'freq_rank', 'nt2lex_level', 'dehet_check', 'forms', 'cue', 'your_comment']
with open(out, 'w', encoding='utf-8-sig', newline='') as f:
    w = csv.DictWriter(f, fieldnames=fields, extrasaction='ignore'); w.writeheader()
    for i, r in enumerate(outrows, 1): w.writerow({**r, 'order': i})
print('unused own examples:', sorted(set(own) - used_own))
print(len(outrows), 'entries;', sum(1 for r in outrows if not r['example_nl']), 'without example')
# One card per Dutch word: the same spelling twice (also 'dag!' vs 'dag') must be merged into one entry.
spell = collections.defaultdict(list)
for r in outrows: spell[re.sub(r"[^\w' ]", '', r['dutch'].lower()).strip()].append(r['dutch'] + (f" ({r['hint']})" if r['hint'] else ''))
dups = {k: v for k, v in spell.items() if len(v) > 1}
print('SAME WORD TWICE, merge into one card:', dups) if dups else print('same word twice: none')
# English->Dutch side: words sharing an English meaning need different cues, unless they are true synonyms
# (the app lists the other words on the back of the card).
mean = collections.defaultdict(list)
for r in outrows:
    for m in r['english'].split(';'): mean[m.strip().lower()].append(r)
same = [f"{m}: " + ', '.join(f"{r['dutch']}" + (f" [{r['cue']}]" if r['cue'] else '') for r in rs)
        for m, rs in mean.items() if len(rs) > 1 and len({r['cue'] for r in rs}) < len(rs)]
print('same English, not told apart by a cue (fine for true synonyms):', *same, sep='\n  ')
rep = [x for x, n in collections.Counter(r['example_nl'] for r in outrows if r['example_nl']).items() if n > 1]
print('SAME EXAMPLE ON TWO CARDS:', rep) if rep else print('same example twice: none')
print('de/het flags:', *flags, sep='\n  ') if flags else print('de/het: no conflicts')
