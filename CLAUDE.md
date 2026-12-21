# Language learning: Dutch first (learning app + own word pack)

Goal: an Anki-like app for learning Dutch, built on our own clean word pack, later adding pronunciation, reading and book import.

## Rules
- Build slowly: one step at a time, the user reviews data before it goes into the app.
- The word pack is ours, built fresh from open sources; nothing is copied from Anki decks.
- Every word entry is checked: de/het, plural, translation, example sentence.

## Where things are
- `data/raw/` : downloaded sources (frequency lists, Anki exports). Untrusted, never edited.
- `data/clean/` : our word pack, the source of truth.
- `data/work/a1_core_draft.txt` : hand-made A1 entries (dutch | hint | article | plural | pos | english | theme | forms | note).
- `data/work/a1_examples_own.txt` : our own example sentences; they replace the automatic Tatoeba pick.
- `data/clean/a1_pack.csv` : generated review file (Excel, UTF-8). Rebuild: `python -I scripts/build_pack.py data/work/a1_core_draft.txt data/work/a1_examples_own.txt data/clean/a1_pack.csv`
- `scripts/` : `candidates.py` (ranked A1 candidates), `tatoeba_index.py` (sentence pairs), `build_pack.py`.
- `app/` : the flashcard web app (Vite + TypeScript, ts-fsrs). `npm run build`, then `npx vite preview --port 4173`; test: `node tests/smoke.mjs <shot-dir>` (Edge, phone size). Pack JSON: `python -I scripts/export_pack.py data/clean/a1_pack.csv app/src/data/a1.json`. Time travel for tests: localStorage `dutch.debugOffsetMs`.
- `docs/PLAN.md` : the step plan and decisions. `docs/SOURCES.md` : data sources and licences.

## Tools
- Machine-specific paths (Python) are in `CLAUDE.local.md` (not in git).
- Repo: github.com/LGiloni/language-learning (public). App on GitHub Pages from the `gh-pages` branch: deploy with `sh scripts/deploy.sh`. (`docs/later/pages.yml` = automatic deploy, needs the gh token with `workflow` scope.)

## Current state
- Step 1: A1 pack v1 built (403 entries). User review pending (`your_comment` column); then fold changes back into the work files.
- Step 2a+2b done and live at https://lgiloni.github.io/language-learning/ : study loop, Anki-style settings (sliders), word list with pause, backup/restore, leeches, bury siblings. Smoke + settings tests pass locally and live (`APP_URL=... node tests/...`).
- Open: user's pack review; login + sync (Supabase + Google sign-in proposed); offline install (PWA); gh `workflow` scope for auto-deploy (optional).
