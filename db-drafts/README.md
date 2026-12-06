# Draft Database Migrations & Seeding (NOT Applied)

All files in this directory are **draft artifacts only**. Nothing in `drizzle/` or your live database has been modified.

## Files

- `path-schema.sql`: Idempotent PostgreSQL / Supabase schema for `learning_stages`, `learning_units`, `learning_blocks`, `word_families`, `learner_profiles`, `placement_attempts`, `learning_unit_progress`, `stage_test_attempts`, `fsrs_cards`, `ai_usage_daily`, and `ai_response_cache` with `user_id`, timestamps, RLS policies, indexes, and `CHECK` constraints.
- `complete-learning-step-guard.sql`: Standalone draft function proposing an early-completion guard for `public.complete_learning_step`.
- `generate-seed.ts`: Local TypeScript generator that converts `src/content/**` (`A1`, `A2`, `B1`, `B2` stages, blocks, and word families) into deterministic `INSERT ... ON CONFLICT DO UPDATE` SQL in `db-drafts/out/seed-content.sql`.
- `DRY-RUN.sql`: Runs schema, guard function, and generated seed inside `BEGIN; ... ROLLBACK;`.
- `APPLY.sql`: Marked **DO NOT RUN BEFORE STEP 0 IS CLEAN**; applies schema, guard function, and seed inside `BEGIN; ... COMMIT;`.
- `ROLLBACK.sql`: Drops only the draft tables and function introduced by `APPLY.sql`.

## Windows `cmd` Commands

Generate `db-drafts\out\seed-content.sql` locally:

```bat
node --experimental-strip-types db-drafts\generate-seed.ts
```

(Node 22+ is supported natively; `npx tsx db-drafts\generate-seed.ts` also works.)

Run a zero-commit dry run against a local or staging Postgres URL (replace `%DATABASE_URL%`):

```bat
psql "%DATABASE_URL%" -v ON_ERROR_STOP=1 -f db-drafts\DRY-RUN.sql
```

Inspect generated output:

```bat
dir db-drafts\out
```

Only after Step 0 verification and `DRY-RUN.sql` pass cleanly:

```bat
psql "%DATABASE_URL%" -v ON_ERROR_STOP=1 -f db-drafts\APPLY.sql
```

To roll back the draft learning-path tables:

```bat
psql "%DATABASE_URL%" -v ON_ERROR_STOP=1 -f db-drafts\ROLLBACK.sql
```
