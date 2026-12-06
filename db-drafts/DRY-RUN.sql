-- ============================================================================
-- DRAFT DRY-RUN VALIDATION SCRIPT (psql)
-- Executes schema, guard function, and generated seed inside a transaction and ROLLBACKs.
-- Zero permanent database changes are committed.
-- ============================================================================

BEGIN;

\ir path-schema.sql
\ir complete-learning-step-guard.sql
\ir out/seed-content.sql

-- Quick sanity checks inside the uncommitted transaction
SELECT cefr_level, count(*) AS stage_count
  FROM public.learning_stages
 GROUP BY cefr_level
 ORDER BY cefr_level;

SELECT count(*) AS unit_count FROM public.learning_units;
SELECT count(*) AS block_count FROM public.learning_blocks;
SELECT count(*) AS word_family_count FROM public.word_families;

ROLLBACK;
