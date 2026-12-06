-- DAILY HOUR — Vocabulary Dictionary data architecture. Re-runnable. No new tables.
--
--   SHARED:    public.dictionary_words  (one catalogue for everybody; learners can only READ active entries)
--   PERSONAL:  public.user_words        (each learner's own collection + learning_status + last_reviewed_at; owner-only RLS;
--                                        dictionary_word_id is a plain link and ON DELETE SET NULL)
--   REVIEW:    public.phrase_reviews    (spaced-review history, owner-only)
-- A learner's status is stored on user_words only; nothing a learner does can change dictionary_words.

-- 1. New optional fields ----------------------------------------------------------------------
ALTER TABLE public.dictionary_words
 ADD COLUMN IF NOT EXISTS cefr_level text,
 ADD COLUMN IF NOT EXISTS topic text,
 ADD COLUMN IF NOT EXISTS example_phrases text[] NOT NULL DEFAULT '{}',
 ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
 ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 2. Data-quality constraints (the import function enforces the same rules with friendlier messages) -------
ALTER TABLE public.dictionary_words
 DROP CONSTRAINT IF EXISTS dictionary_words_cefr_chk,
 DROP CONSTRAINT IF EXISTS dictionary_words_pos_chk,
 DROP CONSTRAINT IF EXISTS dictionary_words_lengths_chk,
 DROP CONSTRAINT IF EXISTS dictionary_words_urls_chk,
 DROP CONSTRAINT IF EXISTS dictionary_words_examples_chk;
ALTER TABLE public.dictionary_words
 ADD CONSTRAINT dictionary_words_cefr_chk CHECK (cefr_level IS NULL OR cefr_level IN ('A1','A2','B1','B2','C1','C2')),
 ADD CONSTRAINT dictionary_words_pos_chk CHECK (part_of_speech IS NULL OR part_of_speech IN
  ('noun','verb','adjective','adverb','pronoun','preposition','conjunction','determiner','interjection','numeral','modal verb','auxiliary verb','phrasal verb','phrase','idiom','expression','other')),
 ADD CONSTRAINT dictionary_words_lengths_chk CHECK (
  coalesce(length(simple_english_definition),0)<=1000 AND coalesce(length(pronunciation),0)<=100
  AND coalesce(length(topic),0)<=100 AND coalesce(length(difficulty_level),0)<=50 AND length(source)<=100),
 ADD CONSTRAINT dictionary_words_urls_chk CHECK (
  (audio_url IS NULL OR (length(audio_url)<=2000 AND audio_url ~ '^(https?://|/)[^[:space:]]+$'))
  AND (image_url IS NULL OR (length(image_url)<=2000 AND image_url ~ '^(https?://|/)[^[:space:]]+$'))),
 ADD CONSTRAINT dictionary_words_examples_chk CHECK (cardinality(example_phrases)<=10);

-- 3. One entry per word + part of speech (so "plan" noun and "plan" verb can both exist) ------------------
ALTER TABLE public.dictionary_words DROP CONSTRAINT IF EXISTS dictionary_words_normalized_word_key;
CREATE UNIQUE INDEX IF NOT EXISTS dictionary_words_word_pos_key ON public.dictionary_words (normalized_word, (coalesce(part_of_speech,'')));

-- 4. Indexes for lookup / search -------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS dictionary_words_prefix_idx ON public.dictionary_words (normalized_word text_pattern_ops) WHERE is_active;
CREATE INDEX IF NOT EXISTS dictionary_words_topic_idx ON public.dictionary_words (topic) WHERE is_active AND topic IS NOT NULL;
CREATE INDEX IF NOT EXISTS dictionary_words_cefr_idx ON public.dictionary_words (cefr_level) WHERE is_active AND cefr_level IS NOT NULL;
CREATE INDEX IF NOT EXISTS user_words_dictionary_idx ON public.user_words (dictionary_word_id) WHERE dictionary_word_id IS NOT NULL;

-- 5. Keep example_phrase (first example) and example_phrases in step; stamp updated_at ----------------------
CREATE OR REPLACE FUNCTION public.dictionary_sync_examples() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF coalesce(cardinality(NEW.example_phrases),0)=0 AND coalesce(btrim(NEW.example_phrase),'')<>'' THEN
  NEW.example_phrases:=ARRAY[btrim(NEW.example_phrase)];
 ELSIF coalesce(cardinality(NEW.example_phrases),0)>0 THEN
  NEW.example_phrase:=NEW.example_phrases[1];
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS dictionary_words_examples ON public.dictionary_words;
CREATE TRIGGER dictionary_words_examples BEFORE INSERT OR UPDATE ON public.dictionary_words FOR EACH ROW EXECUTE FUNCTION public.dictionary_sync_examples();
DROP TRIGGER IF EXISTS dictionary_words_updated_at ON public.dictionary_words;
CREATE TRIGGER dictionary_words_updated_at BEFORE UPDATE ON public.dictionary_words FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
UPDATE public.dictionary_words SET example_phrases=ARRAY[btrim(example_phrase)] WHERE cardinality(example_phrases)=0 AND coalesce(btrim(example_phrase),'')<>'';

-- 6. Access: learners read ACTIVE entries only; nobody but admins / the import process can write ----------------
-- Admin = a signed-in user whose JWT app_metadata has role "admin" (set it from the SQL Editor, see docs/dictionary-import.md),
-- or the service role. No learner role has INSERT / UPDATE / DELETE on dictionary_words.
CREATE OR REPLACE FUNCTION public.is_dictionary_admin() RETURNS boolean LANGUAGE sql STABLE SET search_path=public AS $$
 SELECT coalesce(auth.jwt()->'app_metadata'->>'role','')='admin' OR coalesce(auth.role(),'')='service_role'
$$;
DROP POLICY IF EXISTS dictionary_read ON public.dictionary_words;
CREATE POLICY dictionary_read ON public.dictionary_words FOR SELECT TO authenticated USING (is_active OR (SELECT public.is_dictionary_admin()));
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.dictionary_words FROM authenticated, anon;
REVOKE ALL ON public.dictionary_words FROM anon;
GRANT SELECT ON public.dictionary_words TO authenticated;
GRANT ALL ON public.dictionary_words TO service_role;

-- 7. Import helpers ---------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dict_clean_text(_t text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT nullif(btrim(regexp_replace(coalesce(_t,''),'\s+',' ','g')),'')
$$;
-- Same cleaning as personal words: collapse spaces and trim punctuation at both ends ("Catch  up!" -> "Catch up").
CREATE OR REPLACE FUNCTION public.dict_clean_word(_t text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT nullif(regexp_replace(btrim(regexp_replace(coalesce(_t,''),'\s+',' ','g')),'^[^[:alnum:]]+|[^[:alnum:]]+$','','g'),'')
$$;

-- 8. The import function --------------------------------------------------------------------------------------
-- import_dictionary_entries(records jsonb array, mode, dry_run)
--   mode 'insert_only'      (default) adds new entries and SKIPS entries that already exist (never overwrites)
--   mode 'update_existing'  fills in only the fields supplied for entries that already exist (word and part of speech never change)
--   dry_run true (default)  validates and reports exactly what would happen, writes nothing
-- Returns {total, inserted, updated, skipped, failed, skipped_details[], errors[]}. Valid records are imported even when others fail.
CREATE OR REPLACE FUNCTION public.import_dictionary_entries(_records jsonb, _mode text DEFAULT 'insert_only', _dry_run boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 pos_ok constant text[]:=ARRAY['noun','verb','adjective','adverb','pronoun','preposition','conjunction','determiner','interjection','numeral','modal verb','auxiliary verb','phrasal verb','phrase','idiom','expression','other'];
 cefr_ok constant text[]:=ARRAY['A1','A2','B1','B2','C1','C2'];
 r record; rec jsonb; v jsonb; e text; k text;
 total int:=0; ins int:=0; upd int:=0; skp int:=0; bad int:=0;
 errs text[]; seen text[]:='{}'; skipped jsonb:='[]'::jsonb; failed jsonb:='[]'::jsonb;
 v_word text; v_pos text; v_cefr text; v_def text; v_pron text; v_topic text; v_diff text; v_src text; v_aud text; v_img text;
 v_ex text[]; v_act boolean; v_id uuid; v_key text;
BEGIN
 IF NOT (coalesce(nullif(current_setting('role', true),''),'none') IN ('none','postgres','supabase_admin','service_role') OR public.is_dictionary_admin()) THEN
  RAISE EXCEPTION 'Only dictionary administrators or the import process can import dictionary entries';
 END IF;
 IF _mode IS NULL OR _mode NOT IN ('insert_only','update_existing') THEN RAISE EXCEPTION 'mode must be insert_only or update_existing'; END IF;
 IF _records IS NULL OR jsonb_typeof(_records)<>'array' THEN RAISE EXCEPTION 'Records must be a JSON array'; END IF;
 IF jsonb_array_length(_records)>5000 THEN RAISE EXCEPTION 'Import at most 5000 records at a time'; END IF;

 FOR r IN SELECT t.value AS rec, t.ord::int AS idx FROM jsonb_array_elements(_records) WITH ORDINALITY AS t(value,ord) LOOP
  total:=total+1; errs:='{}'; rec:=r.rec;
  v_word:=NULL; v_pos:=NULL; v_cefr:=NULL; v_def:=NULL; v_pron:=NULL; v_topic:=NULL; v_diff:=NULL; v_src:=NULL; v_aud:=NULL; v_img:=NULL; v_ex:='{}'; v_act:=NULL; v_id:=NULL;
  IF jsonb_typeof(rec)<>'object' THEN
   bad:=bad+1; failed:=failed||jsonb_build_array(jsonb_build_object('record',r.idx,'word',NULL::text,'errors',jsonb_build_array('Record must be a JSON object')));
   CONTINUE;
  END IF;

  v_word:=public.dict_clean_word(rec->>'word');
  IF v_word IS NULL THEN errs:=array_append(errs,'word is required');
  ELSIF length(v_word)>200 THEN errs:=array_append(errs,'word is longer than 200 characters');
  ELSIF v_word !~ '[A-Za-z]' THEN errs:=array_append(errs,'word must contain at least one English letter'); END IF;

  v_pos:=nullif(btrim(regexp_replace(lower(coalesce(rec->>'part_of_speech','')),'[_[:space:]-]+',' ','g')),'');
  IF v_pos IS NOT NULL AND NOT (v_pos=ANY(pos_ok)) THEN errs:=array_append(errs,format('part_of_speech "%s" is not allowed (use: %s)',v_pos,array_to_string(pos_ok,', '))); END IF;

  v_cefr:=upper(public.dict_clean_text(rec->>'cefr_level'));
  IF v_cefr IS NOT NULL AND NOT (v_cefr=ANY(cefr_ok)) THEN errs:=array_append(errs,format('cefr_level "%s" must be one of A1, A2, B1, B2, C1, C2',v_cefr)); END IF;

  v_def:=public.dict_clean_text(rec->>'simple_english_definition');
  IF length(coalesce(v_def,''))>1000 THEN errs:=array_append(errs,'simple_english_definition is longer than 1000 characters'); END IF;
  v_pron:=public.dict_clean_text(rec->>'pronunciation');
  IF length(coalesce(v_pron,''))>100 THEN errs:=array_append(errs,'pronunciation is longer than 100 characters'); END IF;
  v_topic:=public.dict_clean_text(rec->>'topic');
  IF length(coalesce(v_topic,''))>100 THEN errs:=array_append(errs,'topic is longer than 100 characters'); END IF;
  v_diff:=public.dict_clean_text(rec->>'difficulty_level');
  IF length(coalesce(v_diff,''))>50 THEN errs:=array_append(errs,'difficulty_level is longer than 50 characters'); END IF;
  v_src:=public.dict_clean_text(rec->>'source');
  IF length(coalesce(v_src,''))>100 THEN errs:=array_append(errs,'source is longer than 100 characters'); END IF;

  v_aud:=public.dict_clean_text(rec->>'audio_url');
  IF v_aud IS NOT NULL AND (length(v_aud)>2000 OR v_aud !~ '^(https?://|/)[^[:space:]]+$') THEN errs:=array_append(errs,'audio_url must start with http://, https:// or /'); END IF;
  v_img:=public.dict_clean_text(rec->>'image_url');
  IF v_img IS NOT NULL AND (length(v_img)>2000 OR v_img !~ '^(https?://|/)[^[:space:]]+$') THEN errs:=array_append(errs,'image_url must start with http://, https:// or /'); END IF;

  v:=rec->'is_active';
  IF v IS NOT NULL AND jsonb_typeof(v)<>'null' THEN
   IF lower(v #>> '{}') IN ('true','1','yes') THEN v_act:=true;
   ELSIF lower(v #>> '{}') IN ('false','0','no') THEN v_act:=false;
   ELSE errs:=array_append(errs,'is_active must be true or false'); END IF;
  END IF;

  IF public.dict_clean_text(rec->>'example_phrase') IS NOT NULL AND jsonb_typeof(rec->'example_phrase')='string' THEN
   v_ex:=array_append(v_ex,public.dict_clean_text(rec->>'example_phrase'));
  END IF;
  v:=rec->'example_phrases';
  IF v IS NOT NULL AND jsonb_typeof(v)='array' THEN
   FOR e IN SELECT jsonb_array_elements_text(v) LOOP
    e:=public.dict_clean_text(e);
    IF e IS NOT NULL AND NOT (e=ANY(v_ex)) THEN v_ex:=array_append(v_ex,e); END IF;
   END LOOP;
  ELSIF v IS NOT NULL AND jsonb_typeof(v)='string' THEN
   FOREACH e IN ARRAY string_to_array(v #>> '{}','|') LOOP
    e:=public.dict_clean_text(e);
    IF e IS NOT NULL AND NOT (e=ANY(v_ex)) THEN v_ex:=array_append(v_ex,e); END IF;
   END LOOP;
  ELSIF v IS NOT NULL AND jsonb_typeof(v)<>'null' THEN errs:=array_append(errs,'example_phrases must be a list of phrases');
  END IF;
  IF cardinality(v_ex)>10 THEN errs:=array_append(errs,'at most 10 example phrases are allowed'); END IF;
  FOREACH e IN ARRAY v_ex LOOP
   IF length(e)>500 THEN errs:=array_append(errs,'an example phrase is longer than 500 characters'); EXIT; END IF;
  END LOOP;

  IF cardinality(errs)>0 THEN
   bad:=bad+1; failed:=failed||jsonb_build_array(jsonb_build_object('record',r.idx,'word',v_word,'errors',to_jsonb(errs)));
   CONTINUE;
  END IF;

  v_key:=lower(v_word)||'|'||coalesce(v_pos,'');
  IF v_key=ANY(seen) THEN
   skp:=skp+1; skipped:=skipped||jsonb_build_array(jsonb_build_object('record',r.idx,'word',v_word,'reason','duplicate of an earlier record in this import'));
   CONTINUE;
  END IF;
  seen:=array_append(seen,v_key);

  SELECT d.id INTO v_id FROM public.dictionary_words d WHERE d.normalized_word=lower(v_word) AND coalesce(d.part_of_speech,'')=coalesce(v_pos,'');
  IF v_id IS NOT NULL THEN
   IF _mode='insert_only' THEN
    skp:=skp+1; skipped:=skipped||jsonb_build_array(jsonb_build_object('record',r.idx,'word',v_word,'reason','already in the dictionary (nothing was overwritten)'));
   ELSE
    IF NOT _dry_run THEN
     UPDATE public.dictionary_words SET
      pronunciation=coalesce(v_pron,pronunciation), simple_english_definition=coalesce(v_def,simple_english_definition),
      cefr_level=coalesce(v_cefr,cefr_level), topic=coalesce(v_topic,topic), difficulty_level=coalesce(v_diff,difficulty_level),
      audio_url=coalesce(v_aud,audio_url), image_url=coalesce(v_img,image_url),
      example_phrases=CASE WHEN cardinality(v_ex)>0 THEN v_ex ELSE example_phrases END,
      source=coalesce(v_src,source), is_active=coalesce(v_act,is_active)
     WHERE id=v_id;
    END IF;
    upd:=upd+1;
   END IF;
  ELSE
   BEGIN
    IF NOT _dry_run THEN
     INSERT INTO public.dictionary_words(word,part_of_speech,pronunciation,simple_english_definition,cefr_level,topic,difficulty_level,audio_url,image_url,example_phrases,source,is_active)
     VALUES(v_word,v_pos,v_pron,v_def,v_cefr,v_topic,v_diff,v_aud,v_img,v_ex,coalesce(v_src,'import'),coalesce(v_act,true));
    END IF;
    ins:=ins+1;
   EXCEPTION WHEN unique_violation THEN
    skp:=skp+1; skipped:=skipped||jsonb_build_array(jsonb_build_object('record',r.idx,'word',v_word,'reason','already in the dictionary (added by another process)'));
   END;
  END IF;
 END LOOP;

 RETURN jsonb_build_object('mode',_mode,'dry_run',_dry_run,'total',total,'inserted',ins,'updated',upd,'skipped',skp,'failed',bad,'skipped_details',skipped,'errors',failed);
END $$;

REVOKE ALL ON FUNCTION public.import_dictionary_entries(jsonb,text,boolean), public.dict_clean_text(text), public.dict_clean_word(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_dictionary_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_dictionary_entries(jsonb,text,boolean), public.is_dictionary_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dict_clean_text(text), public.dict_clean_word(text) TO service_role;

-- 9. Hardening: Supabase grants new public tables to the "anon" (not-signed-in) role by default.
-- The app only reads data after sign-in, so anonymous visitors get no table access at all, and derived statistics stay read-only.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.daily_statistics FROM authenticated;
