"""Small Dutch->English dictionary for imported books, from Wiktionary (kaikki.org extract, CC BY-SA).
Covers every word form in the 50k subtitle frequency list that Wiktionary knows, mapped to one base word:
a word in the app pack first, then the form itself if it is a base word, then the most frequent base word.
Writes app/src/data/dict.json: {l: [[word, article, english], ...], f: {form: lemma index | 'e:<pack id>'}}.
The app loads it only when a book is opened.
Usage: python -I scripts/build_dict.py"""
import collections, json, pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
norm = lambda s: re.sub(r"[^\w' ]", '', s.lower().replace('...', ' ')).strip()

pack = json.load(open(root/'app/src/data/a1.json', encoding='utf-8'))
entry_of = {}
for e in pack:
    if ' ' not in norm(e['word']): entry_of.setdefault(norm(e['word']), e['id'])

rank = {}
for i, line in enumerate(open(root/'data/raw/opensubs/nl_50k.txt', encoding='utf-8')):
    rank.setdefault(line.split()[0], i + 1)

forms, is_lemma = {}, set()
for line in open(root/'data/work/wiktionary/nl_forms.tsv', encoding='utf-8'):
    f, ls, il = line.rstrip('\n').split('\t')
    forms[f] = ls.split(',')
    if il == '1': is_lemma.add(f)

def base(w):
    if w in entry_of: return w
    cands = forms.get(w, [])
    hit = [c for c in cands if c in entry_of]
    if hit: return min(hit, key=lambda c: rank.get(c, 10**6))
    if w in is_lemma: return w
    return min(cands, key=lambda c: rank.get(c, 10**6)) if cands else None

want = {}                                    # form -> base word
for w in rank:
    if w in forms:
        b = base(w)
        if b: want[w] = b
need = {b for b in want.values() if b not in entry_of}

# meanings: the first plain senses of each entry (skip form-of, obsolete, archaic, rare)
SKIP_POS = {'name', 'proper noun', 'prefix', 'suffix', 'infix', 'symbol', 'character'}
SKIP_TAGS = {'obsolete', 'archaic', 'dated', 'rare', 'historical', 'nonstandard', 'misspelling'}
mean = collections.defaultdict(list)          # base -> [(pos, gloss)]
art = {}
for line in open(root/'data/raw/kaikki/dutch.jsonl', encoding='utf-8'):
    e = json.loads(line)
    w = e.get('word', '').lower()
    if w not in need or e.get('pos') in SKIP_POS: continue
    gl = []
    for s in e.get('senses', []):
        if 'form_of' in s or set(s.get('tags', [])) & SKIP_TAGS: continue
        g = (s.get('glosses') or [''])[-1]
        g = re.sub(r'\s*\([^)]*\)', '', g).split(';')[0].strip().rstrip('.')
        if len(g) > 25: g = g.split(',')[0]          # 'a hat, worn on the head' -> 'a hat'
        g = re.sub(r'^(a|an|the) ', '', g)
        if g and len(g) <= 60 and g not in gl: gl.append(g)
        if len(gl) == 3: break
    if not gl: continue
    mean[w].append((e.get('pos'), gl))
    if len(mean[w]) == 1 and e.get('pos') == 'noun':   # article only when the main entry is a noun
        g = next((t['args'].get('1', '') for t in e.get('head_templates', []) if t.get('name') == 'nl-noun'), '')
        art[w] = 'het' if g == 'n' else 'de' if g and g[0] in 'mfc' else ''

lemmas, idx, f_out = [], {}, {}
for form, b in sorted(want.items(), key=lambda x: rank.get(x[0], 10**6)):
    if b in entry_of: f_out[form] = f'e:{entry_of[b]}'; continue
    if b not in mean: continue
    if b not in idx:
        senses = mean[b][0][1]                                    # the main entry: up to three meanings
        idx[b] = len(lemmas)
        lemmas.append([b, art.get(b, ''), '; '.join(senses)])
    f_out[form] = idx[b]

out = root/'app/src/data/dict.json'
out.write_text(json.dumps({'l': lemmas, 'f': f_out}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print(f'{len(f_out)} forms -> {len(lemmas)} base words + {sum(1 for v in f_out.values() if isinstance(v, str))} forms of pack words; {out.stat().st_size // 1024} KB')
for w in ['huizen', 'liep', 'hoed', 'gesprek', 'mooie', 'werd', 'kinderen', 'vliegtuig', 'eigenlijk', 'gebeurd']:
    v = f_out.get(w)
    print(' ', w, '->', v if isinstance(v, str) or v is None else lemmas[v])
