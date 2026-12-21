# Plan

## Steps
1. **Word pack (core)**: top ~3000 words and common spoken phrases, as lemmas, each with de/het, plural, English translation, one short example sentence, and a level (A1 to C1). Output: one CSV you can review.
2. **Flashcard app MVP**: study screen, spaced repetition (FSRS), new words a day, review limit, add a word. Phone first.
   - Web app installable on the phone home screen (PWA), works offline, progress stored on the phone, backup export/import.
   - Screens: Home (today's cards, forecast), Study (Dutch front, tap for English + example, Again/Hard/Good/Easy), Settings, Word list.
   - Scheduler: ts-fsrs (open source FSRS). Audio for now: the phone's built-in voice, with auto-play toggle.
   - English to Dutch card unlocks once a word is learned.
   - Uneven days: reviews first, most-at-risk first; "Quick 5 min" session; "Learn more today" button; review cap; fewer new cards automatically when the backlog is big; forecast of the coming days.
   - Order: 2a study loop, 2b settings + backup, 2c online.
3. **Audio**: a Dutch voice for every word and example sentence.
4. **Pronunciation**: record yourself, get a score; minimal pairs (huis or hoes).
5. **Reading**: import a book (EPUB or TXT), see unknown words, tap to add; build a pack of the book's most common words by level.
6. **Games**: de or het, word order, verb + preposition.

## Decisions (2026-12-21)
- Repo: `language-learning` (public; more languages may come later). Settings close to Anki.
- Start fresh: no Anki import, no Anki cross-check needed.
- Inspiration: a friend's app, not reused.
- Phone first, not hosted on the phone. Later: online with Google sign-in and approval of new users.
- Claude tests every step in a phone-sized browser before the user gets it.
- Card back in English. After a word is seen/learned: an English to Dutch card too.
- Setting: auto-play audio of a new card (toggle).
- Seen/learned words flow into the pronunciation part.
- Word sources: subtitle frequency (FrequencyWords, OpenSubtitles) + NT2Lex (CEFR levels) + Tatoeba sentences. See docs/SOURCES.md.
- Audio: Azure neural voices, generated once and stored (fits the free tier). Proposed, to confirm.

- Level: complete beginner. Build A1 first (~300 words), then up.
- Netherlands Dutch (nl-NL voices and words).
- Accounts: user has Google (for later sign-in) and will set up Azure when needed.

## Open questions
- None. Next: step 1, first A1 batch for review.
