-- ============================================================================
-- DRAFT SCHEMA ONLY — NOT APPLIED TO DRIZZLE OR PRODUCTION DATABASE
-- Learning Path, FSRS Spaced Repetition & AI Tutor Persistence Tables
-- Idempotent (IF NOT EXISTS / DROP POLICY IF EXISTS) with RLS + CHECK + Indexes
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS public;

-- ----------------------------------------------------------------------------
-- 1. Curriculum Content Tables (Read-Only for authenticated learners)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.learning_stages (
  id text PRIMARY KEY,
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  cefr_level text NOT NULL CHECK (cefr_level IN ('A1', 'A2', 'B1', 'B2')),
  stage_number integer NOT NULL CHECK (stage_number BETWEEN 1 AND 20),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 180),
  description text NOT NULL DEFAULT '',
  word_family_enabled boolean NOT NULL DEFAULT false,
  review_status text NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'reviewed', 'approved')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cefr_level, stage_number)
);

CREATE INDEX IF NOT EXISTS idx_learning_stages_level_num
  ON public.learning_stages (cefr_level, stage_number);

CREATE TABLE IF NOT EXISTS public.learning_units (
  id text PRIMARY KEY,
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  stage_id text NOT NULL REFERENCES public.learning_stages(id) ON DELETE CASCADE,
  order_index integer NOT NULL CHECK (order_index >= 0),
  unit_kind text NOT NULL CHECK (
    unit_kind IN (
      'grammar_rule',
      'personal_words',
      'listening_guided',
      'shadowing',
      'listening_final',
      'blocks',
      'reading',
      'writing',
      'stage_test_reading',
      'stage_test_listening',
      'stage_test_grammar_vocab',
      'stage_test_writing',
      'stage_test_speaking',
      'word_family',
      'fsrs_review'
    )
  ),
  priority_bucket text NOT NULL CHECK (
    priority_bucket IN ('due_review', 'core_stage', 'weakest_skill', 'enrichment')
  ),
  skill_focus text NOT NULL CHECK (
    skill_focus IN ('reading', 'listening', 'grammar', 'vocabulary', 'speaking', 'writing')
  ),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  estimated_min integer NOT NULL CHECK (estimated_min BETWEEN 5 AND 60),
  prerequisite_unit_ids text[] NOT NULL DEFAULT '{}',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  review_status text NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'reviewed', 'approved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (stage_id, order_index)
);

CREATE INDEX IF NOT EXISTS idx_learning_units_stage_order
  ON public.learning_units (stage_id, order_index);

CREATE TABLE IF NOT EXISTS public.learning_blocks (
  id text PRIMARY KEY,
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  stage_id text NOT NULL REFERENCES public.learning_stages(id) ON DELETE CASCADE,
  unit_id text NULL REFERENCES public.learning_units(id) ON DELETE CASCADE,
  frame text NOT NULL CHECK (length(btrim(frame)) BETWEEN 1 AND 240),
  example_sentence text NOT NULL CHECK (length(btrim(example_sentence)) >= 1),
  arabic_hint text NULL,
  slots jsonb NOT NULL DEFAULT '[]'::jsonb,
  template_tokens text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_learning_blocks_stage
  ON public.learning_blocks (stage_id);

CREATE TABLE IF NOT EXISTS public.word_families (
  id text PRIMARY KEY,
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  stage_id text NULL REFERENCES public.learning_stages(id) ON DELETE SET NULL,
  available_from_level text NOT NULL CHECK (available_from_level IN ('A2', 'B1', 'B2')),
  base_word text NOT NULL CHECK (length(btrim(base_word)) BETWEEN 1 AND 80),
  affix text NOT NULL CHECK (length(btrim(affix)) BETWEEN 1 AND 24),
  derived_word text NOT NULL CHECK (length(btrim(derived_word)) BETWEEN 1 AND 100),
  part_of_speech text NOT NULL CHECK (length(btrim(part_of_speech)) BETWEEN 1 AND 40),
  example_sentence text NOT NULL CHECK (length(btrim(example_sentence)) >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (base_word, affix, derived_word)
);

CREATE INDEX IF NOT EXISTS idx_word_families_level_base
  ON public.word_families (available_from_level, base_word);

-- ----------------------------------------------------------------------------
-- 2. Learner-Owned State & Progress Tables
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.learner_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  active_stage_id text NOT NULL DEFAULT 'A1-1' REFERENCES public.learning_stages(id),
  daily_budget_min integer NOT NULL DEFAULT 60 CHECK (daily_budget_min BETWEEN 30 AND 360),
  minutes_studied_today integer NOT NULL DEFAULT 0 CHECK (minutes_studied_today >= 0),
  last_study_utc_day date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  show_arabic_hints boolean NOT NULL DEFAULT true,
  personal_word_ids text[] NOT NULL DEFAULT '{}' CHECK (cardinality(personal_word_ids) <= 3),
  practice_queue_word_ids text[] NOT NULL DEFAULT '{}',
  missed_days_since_last_study integer NOT NULL DEFAULT 0 CHECK (missed_days_since_last_study >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.placement_attempts (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  completed_at timestamptz NOT NULL DEFAULT now(),
  overall_start_stage text NOT NULL REFERENCES public.learning_stages(id),
  reinforcement_skill text NOT NULL CHECK (
    reinforcement_skill IN ('reading', 'listening', 'grammar', 'vocabulary', 'speaking', 'writing')
  ),
  skill_profile jsonb NOT NULL DEFAULT '{}'::jsonb,
  advisory_notes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_placement_attempts_user_completed
  ON public.placement_attempts (user_id, completed_at DESC);

CREATE TABLE IF NOT EXISTS public.learning_unit_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  unit_id text NOT NULL REFERENCES public.learning_units(id) ON DELETE CASCADE,
  stage_id text NOT NULL REFERENCES public.learning_stages(id) ON DELETE CASCADE,
  completed boolean NOT NULL DEFAULT false,
  score_pct integer NULL CHECK (score_pct BETWEEN 0 AND 100),
  completed_utc_day date NULL,
  attempts_count integer NOT NULL DEFAULT 1 CHECK (attempts_count >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, unit_id)
);

CREATE INDEX IF NOT EXISTS idx_learning_unit_progress_user_stage
  ON public.learning_unit_progress (user_id, stage_id);

CREATE TABLE IF NOT EXISTS public.stage_test_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  stage_id text NOT NULL REFERENCES public.learning_stages(id) ON DELETE CASCADE,
  unit_id text NOT NULL REFERENCES public.learning_units(id) ON DELETE CASCADE,
  skill_part text NOT NULL CHECK (
    skill_part IN ('reading', 'listening', 'grammar_vocab', 'writing', 'speaking')
  ),
  score_pct integer NOT NULL CHECK (score_pct BETWEEN 0 AND 100),
  used_retake boolean NOT NULL DEFAULT false,
  passed_part boolean NOT NULL GENERATED ALWAYS AS (score_pct >= 60) STORED,
  response_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stage_test_attempts_user_stage
  ON public.stage_test_attempts (user_id, stage_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.fsrs_cards (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  item_type text NOT NULL CHECK (item_type IN ('word', 'phrase', 'block')),
  item_id text NOT NULL,
  label text NOT NULL CHECK (length(btrim(label)) >= 1),
  prompt_hint text NULL,
  due_at timestamptz NOT NULL DEFAULT now(),
  stability double precision NOT NULL DEFAULT 0 CHECK (stability >= 0),
  difficulty double precision NOT NULL DEFAULT 0 CHECK (difficulty >= 0),
  scheduled_days integer NOT NULL DEFAULT 0 CHECK (scheduled_days >= 0),
  learning_steps integer NOT NULL DEFAULT 0 CHECK (learning_steps >= 0),
  reps integer NOT NULL DEFAULT 0 CHECK (reps >= 0),
  lapses integer NOT NULL DEFAULT 0 CHECK (lapses >= 0),
  state text NOT NULL DEFAULT 'New' CHECK (state IN ('New', 'Learning', 'Review', 'Relearning')),
  last_review_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, item_type, item_id)
);

CREATE INDEX IF NOT EXISTS idx_fsrs_cards_user_due
  ON public.fsrs_cards (user_id, due_at);

CREATE TABLE IF NOT EXISTS public.ai_usage_daily (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  utc_day date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  calls_used integer NOT NULL DEFAULT 0 CHECK (calls_used >= 0),
  daily_limit integer NOT NULL DEFAULT 20 CHECK (daily_limit > 0),
  cache_hits integer NOT NULL DEFAULT 0 CHECK (cache_hits >= 0),
  resting_until timestamptz NULL,
  last_error_kind text NOT NULL DEFAULT 'none' CHECK (
    last_error_kind IN ('none', 'quota_cap', 'rate_limit_429')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, utc_day)
);

CREATE TABLE IF NOT EXISTS public.ai_response_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  cache_key text NOT NULL CHECK (length(btrim(cache_key)) BETWEEN 8 AND 128),
  task_kind text NOT NULL CHECK (
    task_kind IN ('tutor_chat', 'tutor_whiteboard', 'writing_correction', 'speaking_feedback')
  ),
  stage_code text NOT NULL,
  response_json jsonb NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at),
  UNIQUE (user_id, cache_key)
);

CREATE INDEX IF NOT EXISTS idx_ai_response_cache_user_expires
  ON public.ai_response_cache (user_id, expires_at);

-- ----------------------------------------------------------------------------
-- 3. Row-Level Security & Least-Privilege Grants
-- ----------------------------------------------------------------------------

-- Content tables: authenticated read-only
GRANT SELECT ON public.learning_stages, public.learning_units, public.learning_blocks, public.word_families TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.learning_stages, public.learning_units, public.learning_blocks, public.word_families FROM PUBLIC, anon, authenticated;

ALTER TABLE public.learning_stages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS learning_stages_read ON public.learning_stages;
CREATE POLICY learning_stages_read
  ON public.learning_stages FOR SELECT TO authenticated USING (true);

ALTER TABLE public.learning_units ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS learning_units_read ON public.learning_units;
CREATE POLICY learning_units_read
  ON public.learning_units FOR SELECT TO authenticated USING (true);

ALTER TABLE public.learning_blocks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS learning_blocks_read ON public.learning_blocks;
CREATE POLICY learning_blocks_read
  ON public.learning_blocks FOR SELECT TO authenticated USING (true);

ALTER TABLE public.word_families ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS word_families_read ON public.word_families;
CREATE POLICY word_families_read
  ON public.word_families FOR SELECT TO authenticated USING (true);

-- Learner-owned tables: read/write ONLY own user_id rows
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.learner_profiles,
  public.placement_attempts,
  public.learning_unit_progress,
  public.stage_test_attempts,
  public.fsrs_cards,
  public.ai_usage_daily,
  public.ai_response_cache
TO authenticated;

ALTER TABLE public.learner_profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS learner_profiles_owner ON public.learner_profiles;
CREATE POLICY learner_profiles_owner
  ON public.learner_profiles FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.placement_attempts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS placement_attempts_owner ON public.placement_attempts;
CREATE POLICY placement_attempts_owner
  ON public.placement_attempts FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.learning_unit_progress ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS learning_unit_progress_owner ON public.learning_unit_progress;
CREATE POLICY learning_unit_progress_owner
  ON public.learning_unit_progress FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.stage_test_attempts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS stage_test_attempts_owner ON public.stage_test_attempts;
CREATE POLICY stage_test_attempts_owner
  ON public.stage_test_attempts FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.fsrs_cards ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fsrs_cards_owner ON public.fsrs_cards;
CREATE POLICY fsrs_cards_owner
  ON public.fsrs_cards FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.ai_usage_daily ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_usage_daily_owner ON public.ai_usage_daily;
CREATE POLICY ai_usage_daily_owner
  ON public.ai_usage_daily FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.ai_response_cache ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_response_cache_owner ON public.ai_response_cache;
CREATE POLICY ai_response_cache_owner
  ON public.ai_response_cache FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
