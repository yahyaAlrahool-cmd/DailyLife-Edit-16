-- Daily Hour — dictionary architecture self-check.
-- Run in Supabase SQL Editor AFTER 0004_dictionary_architecture.sql.
-- It checks the schema, indexes, relationships, permissions and the import function, using temporary rows named "zz-test-*".
-- Everything runs in ONE transaction: if any check fails the whole thing stops with a "CHECK FAILED" message and nothing is kept.
-- Success = the last line shows: ALL DICTIONARY CHECKS PASSED.

DO $verify$
DECLARE
 r jsonb; n int; d text; ex text[]; failed boolean;
 learner constant text:='{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000001"}';
 admin   constant text:='{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000002","app_metadata":{"role":"admin"}}';
BEGIN
 -- 1. Structure ------------------------------------------------------------------------------------------
 SELECT count(*) INTO n FROM information_schema.columns WHERE table_schema='public' AND table_name='dictionary_words'
  AND column_name IN ('id','word','normalized_word','part_of_speech','simple_english_definition','cefr_level','pronunciation','audio_url','image_url','example_phrase','example_phrases','topic','difficulty_level','is_active','source','updated_at');
 IF n<>16 THEN RAISE EXCEPTION 'CHECK FAILED (1): dictionary_words has % of the 16 expected columns', n; END IF;

 -- 2. One entry per word + part of speech; search indexes exist ---------------------------------------------
 IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='dictionary_words_word_pos_key') THEN RAISE EXCEPTION 'CHECK FAILED (2): unique word+part-of-speech index is missing'; END IF;
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname='dictionary_words_normalized_word_key') THEN RAISE EXCEPTION 'CHECK FAILED (2): old word-only unique constraint is still present'; END IF;
 SELECT count(*) INTO n FROM pg_indexes WHERE schemaname='public' AND indexname IN ('dictionary_words_prefix_idx','dictionary_words_topic_idx','dictionary_words_cefr_idx','user_words_dictionary_idx');
 IF n<>4 THEN RAISE EXCEPTION 'CHECK FAILED (3): % of 4 lookup indexes exist', n; END IF;

 -- 3. Relationships: personal words link to the catalogue and never delete it ------------------------------------
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE contype='f' AND conrelid='public.user_words'::regclass AND confrelid='public.dictionary_words'::regclass AND confdeltype='n') THEN
  RAISE EXCEPTION 'CHECK FAILED (4): user_words.dictionary_word_id is not a SET NULL link to dictionary_words'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE contype='f' AND conrelid='public.phrase_reviews'::regclass) THEN RAISE EXCEPTION 'CHECK FAILED (4): phrase_reviews relationship is missing'; END IF;

 -- 4. Security: RLS on, learners read-only, personal data owner-only ----------------------------------------------
 IF EXISTS (SELECT 1 FROM pg_class WHERE oid IN ('public.dictionary_words'::regclass,'public.user_words'::regclass,'public.phrase_reviews'::regclass) AND NOT relrowsecurity) THEN
  RAISE EXCEPTION 'CHECK FAILED (5): row level security is off on a vocabulary table'; END IF;
 IF has_table_privilege('authenticated','public.dictionary_words','INSERT') OR has_table_privilege('authenticated','public.dictionary_words','UPDATE')
    OR has_table_privilege('authenticated','public.dictionary_words','DELETE') OR has_table_privilege('anon','public.dictionary_words','SELECT') THEN
  RAISE EXCEPTION 'CHECK FAILED (6): learners/anonymous visitors have the wrong dictionary privileges'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='user_words' AND qual LIKE '%auth.uid()%') THEN RAISE EXCEPTION 'CHECK FAILED (7): user_words has no owner-only policy'; END IF;
 IF has_function_privilege('anon','public.import_dictionary_entries(jsonb,text,boolean)','EXECUTE') THEN RAISE EXCEPTION 'CHECK FAILED (8): anonymous visitors can run the import'; END IF;

 -- 5. Import: a dry run validates, counts and writes NOTHING --------------------------------------------------------
 r:=public.import_dictionary_entries('[
   {"word":"zz-test-alpha","part_of_speech":"noun"},
   {"word":"zz-test-alpha","part_of_speech":"verb"},
   {"word":"ZZ-Test-Alpha!","part_of_speech":"noun"},
   {"word":""},
   {"word":"zz-test-beta","cefr_level":"Z9"}]'::jsonb,'insert_only',true);
 IF (r->>'total')::int<>5 OR (r->>'inserted')::int<>2 OR (r->>'skipped')::int<>1 OR (r->>'failed')::int<>2 THEN RAISE EXCEPTION 'CHECK FAILED (9): dry-run summary was %', r; END IF;
 IF jsonb_array_length(r->'errors')<>2 OR (r->'errors'->0->'errors'->>0) NOT LIKE '%word is required%' THEN RAISE EXCEPTION 'CHECK FAILED (9): error messages were %', r->'errors'; END IF;
 SELECT count(*) INTO n FROM public.dictionary_words WHERE word ILIKE 'zz-test%';
 IF n<>0 THEN RAISE EXCEPTION 'CHECK FAILED (10): the dry run wrote % rows', n; END IF;

 -- 6. Import: real insert, no unintended overwrite, deliberate update, examples kept in step --------------------------
 r:=public.import_dictionary_entries('[
   {"word":"zz-test-alpha","part_of_speech":"noun","simple_english_definition":"First definition.","example_phrases":["Zz alpha one.","Zz alpha two."],"source":"verify-temp"},
   {"word":"zz-test-beta","part_of_speech":"adjective","simple_english_definition":"Beta definition.","source":"verify-temp"}]'::jsonb,'insert_only',false);
 IF (r->>'inserted')::int<>2 OR (r->>'failed')::int<>0 THEN RAISE EXCEPTION 'CHECK FAILED (11): import summary was %', r; END IF;
 r:=public.import_dictionary_entries('[{"word":"zz-test-alpha","part_of_speech":"noun","simple_english_definition":"DIFFERENT"}]'::jsonb,'insert_only',false);
 IF (r->>'skipped')::int<>1 OR (r->>'inserted')::int<>0 THEN RAISE EXCEPTION 'CHECK FAILED (12): an existing entry was not skipped: %', r; END IF;
 SELECT simple_english_definition, example_phrases INTO d, ex FROM public.dictionary_words WHERE normalized_word='zz-test-alpha' AND part_of_speech='noun';
 IF d<>'First definition.' THEN RAISE EXCEPTION 'CHECK FAILED (12): an existing entry was overwritten (now "%")', d; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.dictionary_words WHERE normalized_word='zz-test-alpha' AND example_phrase='Zz alpha one.' AND cardinality(example_phrases)=2) THEN RAISE EXCEPTION 'CHECK FAILED (13): example phrases are out of step'; END IF;
 r:=public.import_dictionary_entries('[{"word":"zz-test-alpha","part_of_speech":"noun","simple_english_definition":"Second definition.","topic":"Verify"}]'::jsonb,'update_existing',false);
 IF (r->>'updated')::int<>1 THEN RAISE EXCEPTION 'CHECK FAILED (14): update_existing summary was %', r; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.dictionary_words WHERE normalized_word='zz-test-alpha' AND simple_english_definition='Second definition.' AND topic='Verify' AND cardinality(example_phrases)=2) THEN
  RAISE EXCEPTION 'CHECK FAILED (14): update_existing changed the wrong fields'; END IF;
 r:=public.import_dictionary_entries('[{"word":"zz-test-beta","part_of_speech":"adjective","is_active":false}]'::jsonb,'update_existing',false);
 IF (r->>'updated')::int<>1 THEN RAISE EXCEPTION 'CHECK FAILED (15): could not deactivate an entry: %', r; END IF;

 -- 7. A learner: reads active entries only, cannot write, cannot import ---------------------------------------------------
 BEGIN
  SET LOCAL ROLE authenticated; PERFORM set_config('request.jwt.claims',learner,true);
  SELECT count(*) INTO n FROM public.dictionary_words WHERE word ILIKE 'zz-test%';
  RESET ROLE;
 END;
 IF n<>1 THEN RAISE EXCEPTION 'CHECK FAILED (16): a learner sees % test entries (expected 1: inactive entries must be hidden)', n; END IF;
 failed:=true;
 BEGIN
  SET LOCAL ROLE authenticated; PERFORM set_config('request.jwt.claims',learner,true);
  UPDATE public.dictionary_words SET topic='hacked' WHERE word ILIKE 'zz-test%';
  failed:=false;
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF NOT failed THEN RAISE EXCEPTION 'CHECK FAILED (17): a learner could change a dictionary entry'; END IF;
 failed:=true;
 BEGIN
  SET LOCAL ROLE authenticated; PERFORM set_config('request.jwt.claims',learner,true);
  INSERT INTO public.dictionary_words(word,source) VALUES('zz-test-hack','verify-temp');
  failed:=false;
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF NOT failed THEN RAISE EXCEPTION 'CHECK FAILED (18): a learner could add a dictionary entry'; END IF;
 failed:=true;
 BEGIN
  SET LOCAL ROLE authenticated; PERFORM set_config('request.jwt.claims',learner,true);
  PERFORM public.import_dictionary_entries('[{"word":"zz-test-hack"}]'::jsonb,'insert_only',true);
  failed:=false;
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'Only dictionary administrators%' THEN RAISE; END IF;
 END;
 IF NOT failed THEN RAISE EXCEPTION 'CHECK FAILED (19): a learner could run the import'; END IF;

 -- 8. An administrator (JWT app_metadata.role = admin) can also see inactive entries and run the import --------------------
 BEGIN
  SET LOCAL ROLE authenticated; PERFORM set_config('request.jwt.claims',admin,true);
  SELECT count(*) INTO n FROM public.dictionary_words WHERE word ILIKE 'zz-test%';
  r:=public.import_dictionary_entries('[{"word":"zz-test-gamma"}]'::jsonb,'insert_only',true);
  RESET ROLE;
 END;
 IF n<>2 OR (r->>'inserted')::int<>1 THEN RAISE EXCEPTION 'CHECK FAILED (20): administrator access is wrong (sees %, summary %)', n, r; END IF;

 -- 9. Clean up the temporary rows ---------------------------------------------------------------------------------------------
 DELETE FROM public.dictionary_words WHERE source='verify-temp' OR word ILIKE 'zz-test%';
END
$verify$;

SELECT 'ALL DICTIONARY CHECKS PASSED' AS result;
