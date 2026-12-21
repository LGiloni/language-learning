"""Rank A1 candidate words: NT2Lex A1 textbook usage x subtitle (spoken) frequency.
Writes data/work/a1_candidates.tsv. Usage: python -I scripts/candidates.py"""
import csv, math, collections, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
nt = list(csv.DictReader(open(root/'data/raw/nt2lex/NT2Lex-CGN-v01.tsv', encoding='utf-8'), delimiter='\t'))
subs = {}
for i, line in enumerate(open(root/'data/raw/opensubs/nl_50k.txt', encoding='utf-8')):
    w, f = line.split()
    subs.setdefault(w, (i+1, int(f)))
agg = collections.defaultdict(lambda: {'U': 0.0, 'D': 0.0, 'tags': set(), 'lvl': None})
order = ['A1', 'A2', 'B1', 'B2', 'C1']
for r in nt:
    w = r['word']
    a = agg[w]
    a['tags'].add(r['tag'].split('(')[0])
    if r['U@A1'] != '-':
        a['U'] += float(r['U@A1']); a['D'] = max(a['D'], float(r['D@A1']))
    for L in order:
        if r[f'F@{L}'] != '-':
            if a['lvl'] is None or order.index(L) < order.index(a['lvl']): a['lvl'] = L
            break
out = []
for w, a in agg.items():
    if a['lvl'] != 'A1' or a['D'] <= 0 or a['tags'] <= {'SPEC'}: continue
    srank = subs.get(w.lower(), (60000, 0))[0]
    score = math.log(a['U'] + 1) - 0.6 * math.log(srank)
    out.append((score, w, '/'.join(sorted(a['tags'])), round(a['U']), srank))
out.sort(reverse=True)
(root/'data/work').mkdir(exist_ok=True)
with open(root/'data/work/a1_candidates.tsv', 'w', encoding='utf-8', newline='') as f:
    wr = csv.writer(f, delimiter='\t'); wr.writerow(['rank', 'word', 'pos', 'nt2lex_A1_U', 'subtitle_rank'])
    for i, (s, w, t, u, sr) in enumerate(out, 1): wr.writerow([i, w, t, u, sr])
print(len(out), 'candidates')
