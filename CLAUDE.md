# Language learning: Dutch first (learning app + own word pack)

Goal: an Anki-like app for learning Dutch, built on our own clean word pack, later adding pronunciation, reading and book import.

## Rules
- Build slowly: one step at a time, the user reviews data before it goes into the app.
- The word pack is ours, built fresh from open sources; nothing is copied from Anki decks.
- Every word entry is checked: de/het, plural, translation, example sentence.
- One card per Dutch word: same spelling with two meanings = one entry with both meanings (merged so far: het, zijn, weer, eten, dag; old ids are mapped in `app/src/store.ts` MERGED). Words that share an English meaning get a `cue` (last column, e.g. 'formal') for the English->Dutch side; true synonyms are fine, the card back lists them. `build_pack.py` reports both: check its output after adding words.

## Where things are
- `data/raw/` : downloaded sources (frequency lists, Anki exports). Untrusted, never edited.
- `data/clean/` : our word pack, the source of truth.
- `data/work/a1_core_draft.txt` : hand-made entries (dutch | hint | article | plural | pos | english | theme | forms | note | cue): A1, then `# --- batch 2` (318, early A2, 2026-12-21) and `# --- batch 3` (391, A2 part 2, 2026-12-22). A next batch is drafted in `batchN_draft.txt` files, checked, then appended under `# --- batch N` (study order: batch, then frequency; old ids and order must not change).
- `data/work/a1_examples_own.txt` : our own example sentences; they replace the automatic Tatoeba pick.
- `data/clean/a1_pack.csv` : generated review file (Excel, UTF-8). Rebuild: `python -I scripts/build_pack.py data/work/a1_core_draft.txt data/work/a1_examples_own.txt data/clean/a1_pack.csv`
- `scripts/` : `candidates.py` (ranked A1 candidates), `tatoeba_index.py` (sentence pairs), `build_pack.py`, `kaikki_check.py` (Wiktionary check), `make_audio.py` (Azure voice files, see `docs/AZURE_SETUP.md`), `lemma_map.py` + `text_words.py` (words in a subtitle file, ebook or text vs our packs). Reading texts: `data/work/texts_a1.txt` (format at its top) + `texts_story.txt` (chapters, add one as the pack grows) -> `build_texts.py` -> `app/src/data/texts.json`; it must print no 'NO MEANING YET'. Book import (in the app, IndexedDB; signed in, also a private library: Supabase table `books` + private storage bucket `books`, folder per user, `cloud.ts` library*, never on the public site): `app/src/books.ts`; meanings from `build_dict.py` -> `app/src/data/dict.json`.
- `app/` : the flashcard web app (Vite + TypeScript, ts-fsrs). `npm run build`, then `npx vite preview --port 4173`; test: `node tests/smoke.mjs <shot-dir>` (Edge, phone size); also `settings.mjs`, `offline.mjs`, `audio.mjs`, `read.mjs`, `books.mjs`, `pronounce.mjs`, `speak.mjs`, `cloud.mjs` (fake mic flags, mocked recogniser, faked Supabase). Pack JSON: `python -I scripts/export_pack.py data/clean/a1_pack.csv app/src/data/a1.json`. Time travel for tests: localStorage `dutch.debugOffsetMs`.
- `docs/PLAN.md` : the step plan and decisions. `docs/SOURCES.md` : data sources and licences.

## Tools
- Machine-specific paths (Python) are in `CLAUDE.local.md` (not in git).
- Repo: github.com/LGiloni/language-learning (public). App on GitHub Pages from the `gh-pages` branch: deploy with `sh scripts/deploy.sh`. (`docs/later/pages.yml` = automatic deploy, needs the gh token with `workflow` scope.)

## Current state
- Step 1: A1 pack done (398 entries). The user does not know Dutch, so Claude owns the checking: de/het, plurals and meanings verified against Wiktionary (`scripts/kaikki_check.py`, 0 real problems); examples re-read. User reports odd cards in-app (Words > Reported, copy list).
- Step 2a+2b done and live at https://lgiloni.github.io/language-learning/ : study loop, Anki-style settings (sliders), word list with pause, backup/restore, leeches, bury siblings. Smoke + settings tests pass locally and live (`APP_URL=... node tests/...`).
- Defaults: 95% retention, steps 1m 10m (decided 2026-12-21; refit FSRS on own reviews after ~1 month).
- App works offline (PWA via vite-plugin-pwa). Word ids are slugs of dutch+hint: keep them stable or progress is lost.
- Live since 2026-12-21 (all tests pass live): Read tab (16 texts + 6-chapter story; book view with paragraphs by default, "Lines" = one sentence a row with buttons; play bar (play, pause, previous, next, play from a sentence); English under each sentence (books: Azure Translator via Edge Function `translate`, see `docs/AZURE_SETUP.md`); tap a word, EN per sentence, 'Study this word next'), book import (.epub/.txt; private library synced since 2026-12-22), pronunciation practice (mic: record + play back offline; speech check where the browser has recognition, online). Speak tab (2026-12-22): 21 sound lessons (`app/src/sounds.ts`: tips, word pairs, spelling -> sound rules), read aloud by sentence or paragraph, hands-free, 'My sounds'. Study cards have no mic unless the setting is on. Real phone mic still to try by the user.
- Voices: 3060 Azure Fenna recordings (incl. every reading-text word alone, lowercase) in `app/public/audio` (in git), `make_audio.py` only makes missing ones (free tier, 500k chars a month). Not in the PWA precache (27 MB blocked phone updates): runtime cache `audio`: played voices are kept; Settings > Downloads for offline gets the rest (progress bar). Later packs (books etc.) get their own download row there.
- Pack: 1107 words (A1 398 + batch 2 318 + batch 3 391; batches 2-3 are level A2 in the app). Plan: core batches by hand (B1 next), then a 'Words in this book' list ranked by level and book frequency. Kids-only words (juf, prinses, kasteel...) stay out of the core, they go to the book side.
- Books: coverage per book with `scripts/text_words.py`. Easiest so far (pack covers): Jip en Janneke ~90%, Minoes 88%, Kikker in je bil 87%, Met de poppen gooien 87%, Pippi 86%. Copies in OneDrive `Audio.Books/Dutch/Easy first books` for import on the phone; local copies in `data/raw/media/books` (never in git).
- In progress (2026-12-22): login + sync + Azure scoring via Supabase. Supabase project ref lhgfcxvcrpkkvlccdirm (Frankfurt), set up via the CLI (`supabase/config.jsonc`, linked; free plan: no custom email templates). App config in `app/src/config.ts`: `cloud.ts` (email link or 6-digit code, PKCE, optional Google), `merge.ts` (two-device merge, test `node tests/merge.mts`), `wav.ts` (16 kHz WAV), Azure path in `pronounce.ts`, per-sound scores `soundScoresOf` in `sounds.ts`. Server side: `supabase/schema.sql`, Edge Function `supabase/functions/pron`, steps in `docs/SUPABASE_SETUP.md`. Never commit the approved email, the Azure key or any Supabase secret key.
- Later: the user's Dutch media (SpongeBob, books) is on another laptop: copy into `data/raw/media/` (never in git).
