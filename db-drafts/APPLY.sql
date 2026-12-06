-- ============================================================================
-- DO NOT RUN BEFORE STEP 0 IS CLEAN
-- Production / Staging Apply Script for Learning Path & AI Tutor Tables.
-- Verify drizzle/ pending checks (Step 0) and DRY-RUN.sql first.
-- ============================================================================

BEGIN;

\ir path-schema.sql
\ir complete-learning-step-guard.sql
\ir out/seed-content.sql

COMMIT;
