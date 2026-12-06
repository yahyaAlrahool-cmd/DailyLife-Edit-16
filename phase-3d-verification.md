# Phase 3D — Smart notes & unknown word collection

Status: **built, not yet verified against the live project.** The sandbox used to write this phase had no
network, no `node_modules` and no database, so only the pure logic was executed.

## Audit (before this phase)
| Area | Finding |
|---|---|
| Listening notes | Autosaved per clip in `listening_progress.notes`; no timestamp. Words via `collect_listening_word`. |
| Reading notes | Autosaved per passage in `reading_progress.notes`; no timestamp. Words/phrases via `collect_reading_item`. |
| Words / Speaking / Writing notes | Manual "Save note" button only, no status/timestamp; "word notes" were bare `notes` rows **not linked to vocabulary**. |
| Vocabulary | `user_words` had no source, context or example phrase. No queue; Words step showed static samples. |
| Notes page | Flat list; no grouping, search, filters or source activity. |

## What changed
- **Migration `0002_smart_notes.sql`** (no new tables): `user_words` gains `source_activity`, `source_session_id`, `context_text`, `example_phrase`, `example_status`. New invoker functions: `save_general_note`, `collect_word_note`, `edit_user_word`, `remove_user_word`, `context_sentence`. Triggers copy Listening/Reading sentence context onto `user_words` (existing RPCs untouched). Backfills existing words, orphan word notes and dictionary examples.
- **General notes**: `GeneralNoteField` (800 ms autosave, Save now, saved/saving/error status, last-updated time, empty state, flush before Done) for Words, Speaking, Writing. Listening/Reading keep their notes and now show the timestamp.
- **Word notes**: `WordCollector` under Reading, Words, Speaking, Writing (Listening keeps its own transcript/manual flow). Normalize → duplicate check → source → vocabulary → today's queue → context preserved.
- **Examples**: exact context sentence kept; manual word → `needs_example`; user can write their own (must contain the word); `generateExamplePhrase` returns "unavailable" until a service is connected.
- **Words page**: queue / all / needs practice / needs example / known tabs, search, edit, remove (personal entry only; `dictionary_words` is never deleted), known / needs practice, original context.
- **Words step**: shows the daily queue (today's words from every activity + due reviews) above the sample cards.
- **Notes page**: grouped by date; general notes and word notes visually distinct; source activity, related phrases, search, type and activity filters.

## Verified so far
- 9 pure-logic tests (`src/test/smart-notes.test.ts`: normalization, example validation, highlighting, queue filtering, feed merge, grouping, search/filter) passed in a local harness with stubbed imports. They have **not** been run through the project's own Vitest, `tsc` or build.

## Live checklist (to run after applying the migration)
1. Apply `0002_smart_notes.sql`; confirm `src/integrations/supabase/types.ts` regenerates with the new columns/functions; run build + `bun run test`.
2. **Notes from all five activities**: type a note in each, wait for "Saved · updated …", refresh, confirm it returns; confirm one activity's note never replaces another's.
3. **Listening**: select a transcript word → Add word; confirm it appears in Words (queue, source Listening, context sentence, example = that sentence).
4. **Reading**: tap a word → Add to Word Notes; confirm source Reading and context. Add a typed word in the Reading panel.
5. **Manual entry** (Words page and a session panel): word only → "Needs an example"; word + sentence containing it → example kept; sentence without the word is not used as an example.
6. **Duplicates**: add `Small`, ` small `, `small!` → one entry, "Already in your words". Known word re-added → stays known.
7. **Queue**: collect words in Listening then Reading, open the Words step → all present; mark one known → it leaves the queue; mark one needs practice → it stays/returns as Review next day.
8. **Context**: open "Original context" on a Listening and a Reading word.
9. **Edit/delete**: rename a word (renaming to an existing word is refused), write/clear an example, remove a word and confirm `dictionary_words` is unchanged; edit/delete a general note on the Notes page.
10. **Persistence**: refresh on Notes, Words and mid-session; mobile width 390 px for horizontal overflow.

## Known risks / limits
- `user_words` may carry validation triggers not visible in this repo; if updates to the new columns are rejected, share the error and the trigger will be adjusted.
- `remove_user_word` deletes the Listening/Reading collection rows and notes tied to the word first; if those tables have extra constraints the removal will report an error rather than leave partial data (it runs in one transaction).
- Listening/Reading notes are shown on the Notes page read-only ("edit inside its activity").
- No example-generation or translation provider is connected; neither guesses.
