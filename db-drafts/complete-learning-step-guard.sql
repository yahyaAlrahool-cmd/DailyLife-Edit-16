-- ============================================================================
-- DRAFT FUNCTION ONLY — NOT APPLIED TO PRODUCTION DATABASE
-- Proposed early-completion guard for public.complete_learning_step
-- Prevents instant double-clicks or spoofed step completion before minimum elapsed time.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.complete_learning_step(
  _step_id uuid,
  _min_elapsed_ms bigint DEFAULT 15000,
  _force boolean DEFAULT false
)
RETURNS public.session_steps
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  u uuid := auth.uid();
  step_row public.session_steps;
  live_delta_ms bigint := 0;
  total_elapsed_ms bigint := 0;
BEGIN
  IF u IS NULL THEN
    RAISE EXCEPTION 'Authentication required to complete learning step'
      USING ERRCODE = '42501';
  END IF;

  IF _min_elapsed_ms IS NULL OR _min_elapsed_ms < 0 THEN
    RAISE EXCEPTION 'Invalid minimum elapsed duration'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
    INTO step_row
    FROM public.session_steps
   WHERE id = _step_id
     AND user_id = u
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Learning step not found for current user'
      USING ERRCODE = 'P0002';
  END IF;

  -- Idempotent return if step was already completed
  IF step_row.status = 'completed' THEN
    RETURN step_row;
  END IF;

  -- Calculate accumulated active time + any active running interval
  IF step_row.started_at IS NOT NULL THEN
    live_delta_ms := GREATEST(
      0,
      FLOOR(EXTRACT(EPOCH FROM (now() - step_row.started_at)) * 1000)::bigint
    );
  END IF;

  total_elapsed_ms := COALESCE(step_row.accumulated_ms, 0) + live_delta_ms;

  -- Early-completion guard unless explicit override is supplied by a reviewed workflow
  IF NOT _force AND total_elapsed_ms < _min_elapsed_ms THEN
    RAISE EXCEPTION 'Early completion rejected: % ms elapsed, minimum % ms required',
      total_elapsed_ms, _min_elapsed_ms
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.session_steps
     SET status = 'completed',
         accumulated_ms = total_elapsed_ms,
         started_at = NULL,
         completed_at = COALESCE(completed_at, now()),
         updated_at = now()
   WHERE id = _step_id
     AND user_id = u
  RETURNING * INTO step_row;

  RETURN step_row;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_learning_step(uuid, bigint, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_learning_step(uuid, bigint, boolean) TO authenticated, service_role;
