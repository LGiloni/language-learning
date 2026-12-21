# Sources and licences

| Source | What we use it for | Licence | File |
|---|---|---|---|
| NT2Lex (UCLouvain, Tack et al. 2018) | CEFR level of each word, from Dutch-as-second-language textbooks | CC BY-NC-SA 4.0 | `data/raw/nt2lex/` |
| FrequencyWords (Hermit Dave), OpenSubtitles 2018 | spoken frequency rank | MIT (code), CC BY-SA 4.0 (lists) | `data/raw/opensubs/nl_50k.txt` |
| Tatoeba | example sentences with English, some with audio | CC BY 2.0 FR (sentence id kept in `example_source`) | `data/raw/tatoeba/` |
| Wiktionary via kaikki.org | check of de/het, plurals and meanings (`scripts/kaikki_check.py`); the book dictionary `app/src/data/dict.json` (`scripts/build_dict.py`, shipped in the app, so CC BY-SA applies to that file; the app credits Wiktionary) | CC BY-SA 4.0 | `data/raw/kaikki/dutch.jsonl` |

Non-commercial use only while NT2Lex data is in the pack.
