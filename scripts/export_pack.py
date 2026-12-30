"""Export a reviewed pack CSV to the app's JSON.
Usage: python -I scripts/export_pack.py data/clean/a1_pack.csv app/src/data/a1.json"""
import csv, json, re, sys, pathlib
src, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
# course level: the textbook level (NT2Lex), but never harder than the batch's own ('# --- batch N' in a1_core_draft.txt);
# words the textbooks don't list get the batch's fallback
ORDER = ['A1', 'A2', 'B1', 'B2', 'C1']
BATCH = {1: ('A1', 'A1'), 2: ('A2', 'A2'), 3: ('A2', 'A2'), 4: ('B1', 'B1'), 5: ('B1', 'B1')}  # hardest, not listed
SETS = {101: 'Harry Potter'}  # book sets: their own name in place of a level, so they stay apart from the regular words
nt = {}
for r in csv.DictReader(open('data/raw/nt2lex/NT2Lex-CGN-v01.tsv', encoding='utf-8'), delimiter='\t'):
    for i, L in enumerate(ORDER):
        if r[f'F@{L}'] not in ('-', '') and float(r[f'F@{L}']) >= 2:
            nt[r['word'].lower()] = min(nt.get(r['word'].lower(), 9), i); break
def level(batch, word):
    if batch in SETS: return SETS[batch]
    top, unlisted = BATCH.get(batch, ('B2', 'B1'))
    return ORDER[min(nt[word.lower()], ORDER.index(top))] if word.lower() in nt else unlisted
seen, entries = set(), []
for r in csv.DictReader(open(src, encoding='utf-8-sig')):
    base = r['dutch'] + (' ' + r['hint'] if r['hint'] else '')
    slug = re.sub(r'[^a-z0-9]+', '-', base.lower().replace('é', 'e').replace('ë', 'e')).strip('-')
    i, sid = 2, slug
    while sid in seen:
        sid, i = f'{slug}-{i}', i + 1
    seen.add(sid)
    entries.append({'id': sid, 'order': int(r['order']), 'word': r['dutch'], 'hint': r['hint'],
                    'article': r['article'], 'plural': r['plural'], 'pos': r['pos'], 'en': r['english'],
                    'theme': r['theme'], 'note': r['note'], 'cue': r.get('cue', ''), 'exNl': r['example_nl'], 'exEn': r['example_en'],
                    'level': level(int(r['batch']), r['dutch'])})
out.parent.mkdir(parents=True, exist_ok=True)
json.dump(entries, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print(len(entries), 'entries ->', out)
