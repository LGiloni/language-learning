"""Export a reviewed pack CSV to the app's JSON.
Usage: python -I scripts/export_pack.py data/clean/a1_pack.csv app/src/data/a1.json"""
import csv, json, re, sys, pathlib
src, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
# course level by study order: the A1 core (batch 1), then A2 (batch 2 on). Add a B1 start here when it comes.
LEVELS = [(1, 'A1'), (399, 'A2')]
level = lambda order: [l for start, l in LEVELS if order >= start][-1]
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
                    'level': level(int(r['order']))})
out.parent.mkdir(parents=True, exist_ok=True)
json.dump(entries, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print(len(entries), 'entries ->', out)
