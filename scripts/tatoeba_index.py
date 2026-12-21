"""Build data/work/tatoeba_nl_en.tsv: Dutch sentence id, Dutch, English, has_audio.
Only Dutch sentences that have an English translation. Usage: python -I scripts/tatoeba_index.py"""
import pathlib
root = pathlib.Path(__file__).resolve().parent.parent
t = root/'data/raw/tatoeba'
nl = {}
for line in open(t/'nld_sentences.tsv', encoding='utf-8'):
    i, _, s = line.rstrip('\n').split('\t', 2); nl[i] = s
links = {}
for line in open(t/'nld-eng_links.tsv', encoding='utf-8'):
    a, b = line.split(); links.setdefault(a, b)
want = set(links.values())
en = {}
for line in open(t/'eng_sentences.tsv', encoding='utf-8'):
    i, _, s = line.rstrip('\n').split('\t', 2)
    if i in want: en[i] = s
audio = {line.split('\t')[0] for line in open(t/'nld_sentences_with_audio.tsv', encoding='utf-8')}
n = 0
with open(root/'data/work/tatoeba_nl_en.tsv', 'w', encoding='utf-8') as f:
    for i, s in nl.items():
        e = en.get(links.get(i))
        if e: f.write(f"{i}\t{s}\t{e}\t{int(i in audio)}\n"); n += 1
print(n, 'pairs')
