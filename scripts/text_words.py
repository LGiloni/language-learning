"""Words in a subtitle file, ebook or text, counted by base word and marked against our packs.
Reads .srt/.vtt subtitles, .epub ebooks and .txt files (one or more; a folder reads every such file in it).
Prints how much of the text our packs cover, and writes a TSV: word, count, status, level, spoken rank,
example line from the text. Status: A1 (in the app pack), B2 (a next batch draft, batch2_draft.txt, if one is waiting), new.
With --progress backup.json (the app's Backup file) it also says how much you already know.
Needs data/work/wiktionary/nl_forms.tsv (python -I scripts/lemma_map.py).
Usage: python -I scripts/text_words.py FILE_OR_FOLDER... [--out words.tsv] [--progress backup.json] [--top 40]"""
import collections, csv, html.parser, json, pathlib, re, sys, zipfile
root = pathlib.Path(__file__).resolve().parent.parent

args = sys.argv[1:]
def opt(name, default=None):
    if name in args:
        i = args.index(name); v = args[i + 1]; del args[i:i + 2]; return v
    return default
out = opt('--out'); progress = opt('--progress'); top = int(opt('--top', 40))
paths = []
for a in args:
    p = pathlib.Path(a)
    paths += sorted(x for x in p.rglob('*') if x.suffix.lower() in ('.srt', '.vtt', '.epub', '.txt')) if p.is_dir() else [p]
if not paths:
    sys.exit(__doc__)

# --- reading -------------------------------------------------------------------------------------
class Text(html.parser.HTMLParser):
    def __init__(self):
        super().__init__(); self.parts = []; self.skip = 0
    def handle_starttag(self, tag, a):
        if tag in ('script', 'style', 'head'): self.skip += 1
        if tag in ('p', 'br', 'div', 'h1', 'h2', 'h3', 'li'): self.parts.append('\n')
    def handle_endtag(self, tag):
        if tag in ('script', 'style', 'head'): self.skip -= 1
    def handle_data(self, d):
        if not self.skip: self.parts.append(d)

def read_lines(p):
    suf = p.suffix.lower()
    if suf == '.epub':
        with zipfile.ZipFile(p) as z:
            names = [n for n in z.namelist() if n.lower().endswith(('.xhtml', '.html', '.htm'))]
            for n in sorted(names):
                t = Text(); t.feed(z.read(n).decode('utf-8', 'replace'))
                yield from ''.join(t.parts).splitlines()
        return
    raw = p.read_bytes()
    for enc in ('utf-8-sig', 'cp1252'):
        try: text = raw.decode(enc); break
        except UnicodeDecodeError: pass
    for line in text.splitlines():
        if suf in ('.srt', '.vtt'):
            if not line.strip() or line.strip().isdigit() or '-->' in line or line.startswith('WEBVTT'): continue
            line = re.sub(r'<[^>]+>|\{[^}]*\}', '', line)  # <i>, {\an8}
        yield line

# --- base words ------------------------------------------------------------------------------------
forms, is_lemma = {}, set()
for line in open(root/'data/work/wiktionary/nl_forms.tsv', encoding='utf-8'):
    f, ls, il = line.rstrip('\n').split('\t')
    forms[f] = ls.split(',')
    if il == '1': is_lemma.add(f)
rank = {}
for i, line in enumerate(open(root/'data/raw/opensubs/nl_50k.txt', encoding='utf-8')):
    rank.setdefault(line.split()[0], i + 1)
nt = {}
order = ['A1', 'A2', 'B1', 'B2', 'C1']
for r in csv.DictReader(open(root/'data/raw/nt2lex/NT2Lex-CGN-v01.tsv', encoding='utf-8'), delimiter='\t'):
    w = r['word'].lower()
    for L in order:
        if r[f'F@{L}'] != '-':
            if w not in nt or order.index(L) < order.index(nt[w]): nt[w] = L
            break

def pack_words(path):
    """(single words a pack teaches, words inside its phrases like 'een beetje', 'het spijt me')."""
    single, phrase = set(), set()
    for line in open(path, encoding='utf-8') if path.exists() else []:
        if not line.strip() or line.startswith('#'): continue
        w = re.sub(r"[^\w' ]", '', line.split('|')[0].strip().lower()).strip()
        (single if ' ' not in w else phrase).update(w.split())
    return single, phrase
a1, a1p = pack_words(root/'data/work/a1_core_draft.txt')
b2, b2p = pack_words(root/'data/work/batch2_draft.txt')
packs = a1 | b2

def base(w):
    cands = forms.get(w)
    if w in packs or not cands: return w
    inpack = [c for c in cands if c in packs]
    pool = inpack or ([w] if w in is_lemma else cands)
    return min(pool, key=lambda c: rank.get(c, 10**6))

# words met inside a phrase card count as taught too (by base form: 'gaat' in 'hoe gaat het?' -> gaan)
a1 |= {base(w) for w in a1p}
b2 |= {base(w) for w in b2p}
packs = a1 | b2

known = set()
if progress:
    pj = json.load(open(root/'app/src/data/a1.json', encoding='utf-8'))
    byid = {e['id']: e['word'].lower() for e in pj}
    for c in json.load(open(progress, encoding='utf-8'))['cards'].values():
        if c['fsrs'].get('state', 0) != 0 and c['entryId'] in byid:
            known.add(re.sub(r"[^\w' ]", '', byid[c['entryId']]).strip())

# --- counting --------------------------------------------------------------------------------------
TOKEN = re.compile(r"'?[A-Za-zÀ-ÿ]+(?:'[a-z]+)?")
SHORT = {"m'n": 'mijn', "z'n": 'zijn', "d'r": 'haar', "'k": 'ik'}  # spoken short forms
count, example, caps, lower = collections.Counter(), {}, collections.Counter(), collections.Counter()
for p in paths:
    for line in read_lines(p):
        line = ' '.join(line.split())
        if not line: continue
        for i, m in enumerate(TOKEN.finditer(line)):
            tok = m.group(0)
            start = i == 0 or line[:m.start()].rstrip()[-1:] in '.!?:-"'
            if tok[0].isupper() and not start: caps[tok.lower()] += 1
            elif tok[0].islower(): lower[tok.lower()] += 1
            w = SHORT.get(tok.lower(), tok.lower())
            if w.startswith("'") or (len(w) == 1 and w != 'u'): continue  # 's ochtends, 't, 'n; single letters
            b = base(w)
            count[b] += 1
            example.setdefault(b, line[:120])
# names: never written in lower case, and not a common Dutch word
names = {w for w in count if not lower[w] and (w not in forms or (caps[w] and rank.get(w, 10**6) > 5000))}
for w in names: del count[w]

status = lambda w: 'A1' if w in a1 else 'B2' if w in b2 else 'new'
total = sum(count.values())
cov = lambda ws: 100 * sum(n for w, n in count.items() if w in ws) / max(total, 1)
print(f'{len(paths)} file(s), {total} words, {len(count)} different base words ({len(names)} names left out)')
print(f'covered by A1 pack: {cov(a1):.0f}% of words; A1 + batch 2: {cov(packs):.0f}%')
if progress: print(f'words you have started: {cov(known):.0f}% of the text')
new = [(w, n) for w, n in count.most_common() if w not in packs]
print(f'most frequent new words: ' + ', '.join(f'{w} ({n})' for w, n in new[:top]))
if out:
    with open(out, 'w', encoding='utf-8', newline='') as f:
        wr = csv.writer(f, delimiter='\t')
        wr.writerow(['word', 'count', 'status', 'level', 'spoken_rank', 'example'])
        for w, n in count.most_common():
            wr.writerow([w, n, status(w), nt.get(w, ''), rank.get(w, ''), example[w]])
    print('->', out)
