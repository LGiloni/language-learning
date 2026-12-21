"""Form -> base word (lemma) table for Dutch, from Wiktionary (kaikki.org extract).
Writes data/work/wiktionary/nl_forms.tsv: form, lemmas (comma separated), 1 if the form is itself a base word.
Used by text_words.py to count 'liep' as 'lopen' and 'huizen' as 'huis'.
Usage: python -I scripts/lemma_map.py"""
import collections, json, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src = root/'data/raw/kaikki/dutch.jsonl'
out = root/'data/work/wiktionary/nl_forms.tsv'

lemmas = collections.defaultdict(set)   # form -> base words
is_lemma = set()                         # words with a real (not form-of) entry
SKIP_POS = {'name', 'proper noun', 'prefix', 'suffix', 'infix', 'symbol', 'character', 'abbrev'}
for line in open(src, encoding='utf-8'):
    e = json.loads(line)
    w = e.get('word', '')
    if not w or e.get('pos') in SKIP_POS or ' ' in w:
        continue
    w = w.lower()
    senses = e.get('senses', [])
    bases = {f['word'].lower() for s in senses for f in s.get('form_of', []) if f.get('word')}
    if bases and all('form_of' in s for s in senses):
        lemmas[w] |= bases                 # an inflected form only
    else:
        is_lemma.add(w)
        lemmas[w].add(w)
        for f in e.get('forms', []):       # the lemma's own table: plurals, past tenses, ...
            form = f.get('form', '').lower()
            tags = set(f.get('tags', []))
            if form and ' ' not in form and not tags & {'table-tags', 'inflection-template', 'romanization'}:
                lemmas[form].add(w)

out.parent.mkdir(parents=True, exist_ok=True)
with open(out, 'w', encoding='utf-8') as f:
    for form in sorted(lemmas):
        f.write(f"{form}\t{','.join(sorted(lemmas[form]))}\t{int(form in is_lemma)}\n")
print(len(lemmas), 'forms,', len(is_lemma), 'base words ->', out)
