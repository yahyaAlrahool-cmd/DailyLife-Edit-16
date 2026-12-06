# Daily Hour — Backend plan (Phase 2A)

## Inspection result
- No prior backend: no client, env vars, tables, migrations, auth or services existed.
- Lovable Cloud is now connected. Generated browser client, server admin client, auth middleware and bearer attacher exist; `src/start.ts` already attaches the user token to server functions.
- All learning data is currently static sample content in `src/lib`. Nothing is persisted.
- No credentials need to be supplied manually.

## Architecture
- `src/services/*` — typed data services (one per domain). React components never query the database directly.
- Reads/writes go through the browser client under row-level security, or through `createServerFn` + `requireSupabaseAuth` for multi-step/AI work.
- Every user table carries `user_id uuid not null` (owner), `created_at`, `updated_at` (trigger), RLS scoped to `auth.uid()`, explicit GRANTs, and indexes on `(user_id, …)`.
- localStorage only for theme and in-progress session recovery.

## Proposed tables (not yet created)
| Table | Purpose | Key constraints |
|---|---|---|
| profiles | display name, avatar, level | PK = auth user id, cascade delete |
| user_settings | cycles/day, theme, reminders, voice | unique(user_id) |
| learning_sessions | one study session | user_id, started_at, cycles, status |
| session_steps | listening…writing per cycle | FK session, unique(session_id, cycle, step) |
| notes | general notes | user_id, optional session_step FK |
| dictionary_entries | shared word catalogue (read-only to users) | unique(lemma, part_of_speech) |
| user_vocabulary | user's words + SRS state | unique(user_id, entry_id) |
| word_notes | notes on a vocabulary item | FK user_vocabulary |
| phrases | shared phrase catalogue | unique(text) |
| user_phrases | saved phrases + SRS state | unique(user_id, phrase_id) |
| phrase_reviews | each review attempt | FK user_phrases, index(reviewed_at) |
| speaking_logs | recording metadata, duration, transcript | FK session_step |
| writing_submissions | written text per step | FK session_step |
| ai_corrections | AI feedback on writing/speaking | FK submission or log (one required) |
| daily_stats | per-day minutes, words, phrases, streak | unique(user_id, day) |

## Decisions
- Sign-in: email and password only.
- Existing sample words and phrases seed the shared Dictionary and Phrases catalogues.
