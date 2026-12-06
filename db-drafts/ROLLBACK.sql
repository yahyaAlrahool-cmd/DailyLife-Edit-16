-- ============================================================================
-- DRAFT ROLLBACK SCRIPT
-- Cleanly removes only the draft Learning Path / AI Tutor objects created by APPLY.sql.
-- Does NOT touch existing drizzle-managed core tables (sessions, notes, user_words, etc.).
-- ============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.complete_learning_step(uuid, bigint, boolean);

DROP TABLE IF EXISTS public.ai_response_cache;
DROP TABLE IF EXISTS public.ai_usage_daily;
DROP TABLE IF EXISTS public.fsrs_cards;
DROP TABLE IF EXISTS public.stage_test_attempts;
DROP TABLE IF EXISTS public.learning_unit_progress;
DROP TABLE IF EXISTS public.placement_attempts;
DROP TABLE IF EXISTS public.learner_profiles;

DROP TABLE IF EXISTS public.word_families;
DROP TABLE IF EXISTS public.learning_blocks;
DROP TABLE IF EXISTS public.learning_units;
DROP TABLE IF EXISTS public.learning_stages;

COMMIT;
