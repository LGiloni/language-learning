"""Build the reading texts for the app: every word linked to its card or to a short meaning.
Reads data/work/texts_*.txt (format at the top of texts_a1.txt), writes app/src/data/texts.json:
  {texts: [{id, title, en, group, s: [{nl, en, w: [[start, end, ref]]}]}], gloss: {key: {word, article, en, batch}}}
ref is 'e:<entry id>' for a card in the app pack, 'g:<key>' for a meaning in gloss (batch 2 words and the
texts' own glossary). Phrases from the packs ('tot zo', 'pas op') are linked as a whole.
Prints every word that has no meaning yet, so nothing in a text is left unexplained.
Usage: python -I scripts/build_texts.py"""
import json, pathlib, re, sys
root = pathlib.Path(__file__).resolve().parent.parent
norm = lambda s: re.sub(r"[^\w' ]", '', s.lower().replace('...', ' ')).strip()

# --- the packs ------------------------------------------------------------------------------------
app_pack = json.load(open(root/'app/src/data/a1.json', encoding='utf-8'))
entry_of = {}                                            # normalised word -> app entry id
for e in app_pack:
    entry_of.setdefault(norm(e['word']), e['id'])
gloss = {}                                               # key -> {word, article, en, batch}
for line in (open(root/'data/work/batch2_draft.txt', encoding='utf-8') if (root/'data/work/batch2_draft.txt').exists() else []):  # a next batch, if one is waiting
    if not line.strip() or line.startswith('#'): continue
    f = [x.strip() for x in line.split('|')]
    k = norm(f[0])
    if k not in entry_of: gloss[k] = {'word': f[0], 'article': f[2], 'en': f[5], 'batch': 2}

texts, cur, names, alias, group = [], None, set(), {}, 'Short texts'
brk = False  # a blank line: the next sentence starts a paragraph
for path in sorted((root/'data/work').glob('texts_*.txt')):
    group = 'Short texts'
    for line in open(path, encoding='utf-8'):
        line = line.rstrip('\n')
        if not line.strip(): brk = True; continue
        if line.startswith('# '): continue
        if line.startswith('@ '):                 # a group of texts, e.g. a story in chapters
            group = line[2:].strip()
        elif line.startswith('! '):                 # names: plain text, never looked up
            names.update(norm(x) for x in line[2:].split(','))
        elif line.startswith('> '):               # a form that means a pack card: '> hou van | houden van'
            a, b = [norm(x) for x in line[2:].split('|')]
            alias[a] = b
        elif line.startswith('~ '):
            w, art, en = [x.strip() for x in line[2:].split('|')]
            gloss.setdefault(norm(w), {'word': w, 'article': art, 'en': en, 'batch': 0})
        elif line.startswith('## '):
            tid, title, en = [x.strip() for x in line[3:].split('|')]
            cur = {'id': tid, 'title': title, 'en': en, 'group': group, 's': []}; texts.append(cur)
        else:
            nl, en = [x.strip() for x in line.split(' | ')]
            # a paragraph starts: first line, after a blank line, at spoken lines ("...") and right after one
            q = lambda t: t[:1] in '"\'“‘„«'
            prev = cur['s'][-1]['nl'] if cur['s'] else None
            sent = {'nl': nl, 'en': en}
            if prev is None or brk or q(nl) or q(prev): sent['p'] = 1
            brk = False
            cur['s'].append(sent)

known = set(entry_of) | set(gloss) | set(alias)
def ref(k):
    k = alias.get(k, k)
    return f'e:{entry_of[k]}' if k in entry_of else f'g:{k}'

# --- base words (as in text_words.py) ----------------------------------------------------------------
forms, is_lemma = {}, set()
for line in open(root/'data/work/wiktionary/nl_forms.tsv', encoding='utf-8'):
    f, ls, il = line.rstrip('\n').split('\t')
    forms[f] = ls.split(',')
    if il == '1': is_lemma.add(f)
rank = {}
for i, line in enumerate(open(root/'data/raw/opensubs/nl_50k.txt', encoding='utf-8')):
    rank.setdefault(line.split()[0], i + 1)

def base(w):
    if w in known: return w
    cands = forms.get(w, [])
    hit = [c for c in cands if c in known]
    if hit: return min(hit, key=lambda c: rank.get(c, 10**6))
    return None

# phrases from the packs, longest first: 'dank u wel', 'pas op', 'tot zo', 'ik wil graag'
phrases = sorted((k for k in known if ' ' in k), key=lambda k: -len(k.split()))
SHORT = {"'s": None, "m'n": 'mijn', "z'n": 'zijn'}
TOKEN = re.compile(r"'?[A-Za-zÀ-ÿ]+(?:'[a-z]+)?")
missing = {}
for t in texts:
    for s in t['s']:
        toks = [(m.start(), m.end(), m.group(0)) for m in TOKEN.finditer(s['nl'])]
        low = [x[2].lower() for x in toks]
        links, i = [], 0
        while i < len(toks):
            for p in phrases:                      # a pack phrase starting here?
                pw = p.split()
                if low[i:i + len(pw)] == pw:
                    links.append([toks[i][0], toks[i + len(pw) - 1][1], ref(p)]); i += len(pw); break
            else:
                a, b, w = toks[i]; lw = SHORT.get(w.lower(), w.lower())
                if lw is not None and lw not in names and not (w[0].isupper() and i > 0 and lw not in forms and lw not in known):
                    k = base(lw)
                    if k: links.append([a, b, ref(k)])
                    elif not (w[0].isupper() and lw not in forms):   # names stay plain text
                        missing.setdefault(lw, s['nl'])
                i += 1
        s['w'] = links

used = {l[2][2:] for t in texts for s in t['s'] for l in s['w'] if l[2].startswith('g:')}
out = {'texts': texts, 'gloss': {k: v for k, v in gloss.items() if k in used}}
(root/'app/src/data/texts.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
n = sum(len(s['w']) for t in texts for s in t['s'])
print(f"{len(texts)} texts, {sum(len(t['s']) for t in texts)} sentences, {n} linked words, {len(out['gloss'])} meanings outside the app pack")
if missing:
    print('NO MEANING YET (add a "~ word | article | meaning" line):')
    for w, s in sorted(missing.items()): print(f'  {w}   <- {s}')
