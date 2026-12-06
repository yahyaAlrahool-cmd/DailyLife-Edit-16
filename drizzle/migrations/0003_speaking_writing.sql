-- DAILY HOUR — Phase 3E: Speaking & Writing session experiences. Re-runnable.
-- No new tables. Each activity step keeps ONE speaking record and ONE writing record.

-- 1. Speaking: start/end times and honest transcript source (speech vs typed) ---------------------
ALTER TABLE public.speaking_logs
 ADD COLUMN IF NOT EXISTS started_at timestamptz,
 ADD COLUMN IF NOT EXISTS ended_at timestamptz,
 ADD COLUMN IF NOT EXISTS transcript_source text NOT NULL DEFAULT 'speech';
ALTER TABLE public.speaking_logs
 DROP CONSTRAINT IF EXISTS speaking_logs_transcript_source_chk,
 DROP CONSTRAINT IF EXISTS speaking_logs_step_unique;
ALTER TABLE public.speaking_logs
 ADD CONSTRAINT speaking_logs_transcript_source_chk CHECK (transcript_source IN ('speech','typed')),
 ADD CONSTRAINT speaking_logs_step_unique UNIQUE (user_id, session_step_id);

-- 2. Writing: drafts vs submissions, timing ---------------------------------------------------------
ALTER TABLE public.writing_submissions
 ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'submitted',
 ADD COLUMN IF NOT EXISTS started_at timestamptz,
 ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
 ADD COLUMN IF NOT EXISTS duration_seconds integer NOT NULL DEFAULT 0;
ALTER TABLE public.writing_submissions
 DROP CONSTRAINT IF EXISTS writing_submissions_status_chk,
 DROP CONSTRAINT IF EXISTS writing_submissions_duration_chk,
 DROP CONSTRAINT IF EXISTS writing_submissions_step_unique;
ALTER TABLE public.writing_submissions
 ADD CONSTRAINT writing_submissions_status_chk CHECK (status IN ('draft','submitted')),
 ADD CONSTRAINT writing_submissions_duration_chk CHECK (duration_seconds>=0),
 ADD CONSTRAINT writing_submissions_step_unique UNIQUE (user_id, session_step_id);
UPDATE public.writing_submissions SET submitted_at=created_at WHERE submitted_at IS NULL AND status='submitted';

-- 3. Fix: phrase reviews have 4 stages (1/3/7/14 days) in the app; mastered after stage 4 --------------
CREATE OR REPLACE FUNCTION public.review_interval_days(stage integer) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT CASE stage WHEN 1 THEN 1 WHEN 2 THEN 3 WHEN 3 THEN 7 WHEN 4 THEN 14 ELSE 14 END
$$;
CREATE OR REPLACE FUNCTION public.record_phrase_review(_review_id uuid,_result text) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); r public.phrase_reviews; nxt int;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF _result IS NULL OR _result NOT IN ('remembered','forgot','skipped') THEN RAISE EXCEPTION 'Invalid review result'; END IF;
 SELECT * INTO r FROM public.phrase_reviews WHERE id=_review_id AND user_id=u FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Review not found'; END IF;
 IF r.reviewed_at IS NOT NULL THEN RETURN coalesce((SELECT learning_status FROM public.phrases WHERE id=r.phrase_id AND user_id=u),'learning'); END IF;
 IF _result='skipped' THEN
  UPDATE public.phrase_reviews SET scheduled_at=now()+interval '1 day',attempt_count=attempt_count+1 WHERE id=r.id;
  UPDATE public.phrases SET next_review_at=now()+interval '1 day' WHERE id=r.phrase_id AND user_id=u;
  RETURN 'learning';
 END IF;
 UPDATE public.phrase_reviews SET reviewed_at=now(),result=_result,attempt_count=attempt_count+1 WHERE id=r.id;
 IF _result='remembered' THEN
  IF r.review_stage>=4 THEN
   UPDATE public.phrases SET learning_status='mastered',mastered_at=now(),last_reviewed_at=now(),next_review_at=NULL WHERE id=r.phrase_id AND user_id=u;
   RETURN 'mastered';
  END IF;
  nxt:=r.review_stage+1;
 ELSE
  nxt:=1;
 END IF;
 INSERT INTO public.phrase_reviews(user_id,phrase_id,review_stage,scheduled_at) VALUES(u,r.phrase_id,nxt,now()+make_interval(days=>public.review_interval_days(nxt)))
  ON CONFLICT (phrase_id,review_stage) DO UPDATE SET scheduled_at=EXCLUDED.scheduled_at,reviewed_at=NULL,result=NULL;
 UPDATE public.phrases SET learning_status='learning',last_reviewed_at=now(),next_review_at=now()+make_interval(days=>public.review_interval_days(nxt)),mastered_at=NULL WHERE id=r.phrase_id AND user_id=u;
 RETURN 'learning';
END $$;
