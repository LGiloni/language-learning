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
- `data/work/a1_core_draft.txt` : hand-made entries (dutch | hint | article | plural | pos | english | theme | forms | note | cue): A1, then after a `# --- batch 2` line the next 318 words (early A2), added 2026-12-21. A next batch is drafted in `batch3_draft.txt` style files, checked, then appended under `# --- batch 3` (study order: batch, then frequency; old ids and order must not change).
- `data/work/a1_examples_own.txt` : our own example sentences; they replace the automatic Tatoeba pick.
- `data/clean/a1_pack.csv` : generated review file (Excel, UTF-8). Rebuild: `python -I scripts/build_pack.py data/work/a1_core_draft.txt data/work/a1_examples_own.txt data/clean/a1_pack.csv`
- `scripts/` : `candidates.py` (ranked A1 candidates), `tatoeba_index.py` (sentence pairs), `build_pack.py`, `kaikki_check.py` (Wiktionary check), `make_audio.py` (Azure voice files, see `docs/AZURE_SETUP.md`), `lemma_map.py` + `text_words.py` (words in a subtitle file, ebook or text vs our packs). Reading texts: `data/work/texts_a1.txt` (format at its top) + `texts_story.txt` (chapters, add one as the pack grows) -> `build_texts.py` -> `app/src/data/texts.json`; it must print no 'NO MEANING YET'. Book import (in the app, IndexedDB, never uploaded): `app/src/books.ts`; meanings from `build_dict.py` -> `app/src/data/dict.json`.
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
- Live since 2026-12-21 (all tests pass live): Read tab (16 texts + 6-chapter story, tap a word, EN per sentence, 'Study this word next'), book import (.epub/.txt, on the phone only), pronunciation practice (mic: record + play back offline; speech check where the browser has recognition, online). Speak tab (2026-12-22): 21 sound lessons (`app/src/sounds.ts`: tips, word pairs, spelling -> sound rules), read aloud by sentence or paragraph, hands-free, 'My sounds'. Study cards have no mic unless the setting is on. Real phone mic still to try by the user.
- Voices: 2129 Azure Fenna recordings (incl. every reading-text word alone, lowercase) in `app/public/audio` (in git), `make_audio.py` only makes missing ones (free tier, 500k chars a month). Not in the PWA precache (27 MB blocked phone updates): runtime cache `audio`: played voices are kept; Settings > Downloads for offline gets the rest (progress bar). Later packs (books etc.) get their own download row there.
- Pack: 716 words (A1 398 + batch 2 318).
- In progress (2026-12-22): login + sync + Azure scoring via Supabase. Supabase project ref lhgfcxvcrpkkvlccdirm (Frankfurt), set up via the CLI (`supabase/config.jsonc`, linked; free plan: no custom email templates). App config in `app/src/config.ts`: `cloud.ts` (email link or 6-digit code, PKCE, optional Google), `merge.ts` (two-device merge, test `node tests/merge.mts`), `wav.ts` (16 kHz WAV), Azure path in `pronounce.ts`, per-sound scores `soundScoresOf` in `sounds.ts`. Server side: `supabase/schema.sql`, Edge Function `supabase/functions/pron`, steps in `docs/SUPABASE_SETUP.md`. Never commit the approved email, the Azure key or any Supabase secret key.
- Later: the user's Dutch media (SpongeBob, books) is on another laptop: copy into `data/raw/media/` (never in git).
