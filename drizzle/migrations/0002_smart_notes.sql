-- Phase 3D: Smart notes & unknown-word collection.
-- No new tables. Extends public.user_words with source/context/example fields and adds
-- owner-scoped SECURITY INVOKER functions. Existing Listening/Reading RPCs are NOT modified;
-- triggers copy their sentence context onto user_words instead.

-- 1. Columns -------------------------------------------------------------------------------
ALTER TABLE public.user_words
 ADD COLUMN IF NOT EXISTS source_activity text,
 ADD COLUMN IF NOT EXISTS source_session_id uuid REFERENCES public.sessions(id) ON DELETE SET NULL,
 ADD COLUMN IF NOT EXISTS context_text text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS example_phrase text,
 ADD COLUMN IF NOT EXISTS example_status text NOT NULL DEFAULT 'needs_example';
ALTER TABLE public.user_words
 ADD CONSTRAINT user_words_source_activity_chk CHECK (source_activity IS NULL OR source_activity IN ('listening','reading','words','speaking','writing','manual','dictionary')),
 ADD CONSTRAINT user_words_example_status_chk CHECK (example_status IN ('context','dictionary','manual','generated','needs_example')),
 ADD CONSTRAINT user_words_context_len_chk CHECK (length(context_text)<=20000),
 ADD CONSTRAINT user_words_example_len_chk CHECK (example_phrase IS NULL OR length(example_phrase) BETWEEN 1 AND 500);
CREATE INDEX IF NOT EXISTS user_words_user_status_idx ON public.user_words(user_id,learning_status,created_at DESC);
CREATE INDEX IF NOT EXISTS notes_user_step_type_idx ON public.notes(user_id,session_step_id,note_type);

-- 2. Helpers -------------------------------------------------------------------------------
-- Returns the sentence of _ctx that contains _word (or the trimmed context when none matches).
CREATE OR REPLACE FUNCTION public.context_sentence(_ctx text,_word text) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE s text; c text:=btrim(coalesce(_ctx,'')); w text:=lower(btrim(coalesce(_word,'')));
BEGIN
 IF c='' OR w='' THEN RETURN left(c,1000); END IF;
 SELECT btrim(m[1]) INTO s FROM regexp_matches(c,'([^.!?]+[.!?]*)','g') AS m WHERE position(w in lower(m[1]))>0 LIMIT 1;
 RETURN coalesce(nullif(s,''),left(c,1000));
END $$;

CREATE OR REPLACE FUNCTION public.user_words_defaults() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 IF NEW.dictionary_word_id IS NOT NULL THEN
  NEW.source_activity:=coalesce(NEW.source_activity,'dictionary');
  IF NEW.example_phrase IS NULL THEN
   SELECT left(btrim(d.example_phrase),500) INTO NEW.example_phrase FROM public.dictionary_words d WHERE d.id=NEW.dictionary_word_id AND coalesce(btrim(d.example_phrase),'')<>'';
   IF NEW.example_phrase IS NOT NULL THEN NEW.example_status:='dictionary'; END IF;
  END IF;
 ELSE NEW.source_activity:=coalesce(NEW.source_activity,'manual'); END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS user_words_defaults ON public.user_words;
CREATE TRIGGER user_words_defaults BEFORE INSERT ON public.user_words FOR EACH ROW EXECUTE FUNCTION public.user_words_defaults();

-- Copies Listening/Reading sentence context onto the linked user word (existing RPCs stay untouched).
CREATE OR REPLACE FUNCTION public.sync_word_context() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE wid uuid; ctx text; act text; txt text; sid uuid; ok boolean;
BEGIN
 IF TG_TABLE_NAME='listening_words' THEN
  wid:=NEW.user_word_id; ctx:=NEW.sentence_context; act:='listening'; txt:=NEW.word;
  SELECT session_id INTO sid FROM public.listening_progress WHERE id=NEW.progress_id;
 ELSE
  IF NEW.kind<>'word' THEN RETURN NEW; END IF;
  wid:=NEW.target_word_id; ctx:=NEW.sentence_context; act:='reading'; txt:=NEW.exact_text;
  SELECT session_id INTO sid FROM public.reading_progress WHERE id=NEW.progress_id;
 END IF;
 IF wid IS NULL THEN RETURN NEW; END IF;
 ctx:=public.context_sentence(ctx,txt);
 ok:=ctx<>'' AND length(ctx)<=500 AND position(lower(btrim(txt)) in lower(ctx))>0;
 UPDATE public.user_words SET source_activity=CASE WHEN source_activity IN ('manual','dictionary') OR source_activity IS NULL THEN act ELSE source_activity END,
  source_session_id=coalesce(source_session_id,sid),
  context_text=CASE WHEN context_text='' THEN ctx ELSE context_text END,
  example_phrase=CASE WHEN example_phrase IS NULL AND ok THEN ctx ELSE example_phrase END,
  example_status=CASE WHEN example_phrase IS NULL AND ok THEN 'context' ELSE example_status END
 WHERE id=wid AND user_id=NEW.user_id;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS listening_words_context ON public.listening_words;
CREATE TRIGGER listening_words_context AFTER INSERT OR UPDATE OF user_word_id ON public.listening_words FOR EACH ROW EXECUTE FUNCTION public.sync_word_context();
DROP TRIGGER IF EXISTS reading_collections_context ON public.reading_collections;
CREATE TRIGGER reading_collections_context AFTER INSERT ON public.reading_collections FOR EACH ROW EXECUTE FUNCTION public.sync_word_context();

-- 3. General notes: one autosaved note per activity step ----------------------------------------
CREATE OR REPLACE FUNCTION public.save_general_note(_step_id uuid,_content text) RETURNS public.notes LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); st public.session_steps; result public.notes;
BEGIN
 IF u IS NULL OR _content IS NULL OR length(_content)>20000 THEN RAISE EXCEPTION 'Invalid note'; END IF;
 SELECT * INTO st FROM public.session_steps WHERE id=_step_id AND user_id=u; IF NOT FOUND THEN RAISE EXCEPTION 'Step not found'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(u::text||_step_id::text||'general'));
 SELECT * INTO result FROM public.notes WHERE user_id=u AND session_step_id=_step_id AND note_type='general' ORDER BY created_at,id LIMIT 1 FOR UPDATE;
 IF btrim(_content)='' THEN
  IF FOUND THEN DELETE FROM public.notes WHERE id=result.id AND user_id=u; END IF;
  RETURN NULL;
 END IF;
 IF FOUND THEN UPDATE public.notes SET content=_content,updated_at=now() WHERE id=result.id AND user_id=u RETURNING * INTO result;
 ELSE INSERT INTO public.notes(user_id,session_id,session_step_id,note_type,content) VALUES(u,st.session_id,st.id,'general',_content) RETURNING * INTO result; END IF;
 RETURN result;
END $$;

-- 4. Word collection -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.collect_word_note(_word text,_context text DEFAULT '',_activity text DEFAULT 'manual',_step_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); st public.session_steps; clean text; norm text; wid uuid; created boolean:=false; w public.user_words;
 act text:=coalesce(_activity,'manual'); sid uuid; ctx text; ok boolean;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 clean:=regexp_replace(btrim(regexp_replace(coalesce(_word,''),'\s+',' ','g')),'^[^[:alnum:]]+|[^[:alnum:]]+$','','g');
 IF clean='' OR length(clean)>200 THEN RAISE EXCEPTION 'Invalid word'; END IF;
 IF act NOT IN ('listening','reading','words','speaking','writing','manual') OR length(coalesce(_context,''))>20000 THEN RAISE EXCEPTION 'Invalid word source'; END IF;
 norm:=lower(clean);
 IF _step_id IS NOT NULL THEN
  SELECT * INTO st FROM public.session_steps WHERE id=_step_id AND user_id=u; IF NOT FOUND THEN RAISE EXCEPTION 'Step not found'; END IF;
  sid:=st.session_id; act:=st.step_type;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext(u::text||'word:'||norm));
 INSERT INTO public.user_words(user_id,word,source,source_activity,source_session_id) VALUES(u,clean,'manual',act,sid) ON CONFLICT(user_id,normalized_word) DO NOTHING RETURNING id INTO wid;
 IF wid IS NOT NULL THEN created:=true; ELSE SELECT id INTO wid FROM public.user_words WHERE user_id=u AND normalized_word=norm; END IF;
 IF wid IS NULL THEN RAISE EXCEPTION 'Word could not be saved'; END IF;
 ctx:=public.context_sentence(_context,norm);
 ok:=ctx<>'' AND length(ctx)<=500 AND position(norm in lower(ctx))>0;
 UPDATE public.user_words SET source_activity=CASE WHEN source_activity IS NULL OR source_activity IN ('manual','dictionary') THEN act ELSE source_activity END,
  source_session_id=coalesce(source_session_id,sid),
  context_text=CASE WHEN context_text='' AND ctx<>'' THEN ctx ELSE context_text END,
  example_phrase=CASE WHEN example_phrase IS NULL AND ok THEN ctx ELSE example_phrase END,
  example_status=CASE WHEN example_phrase IS NULL AND ok THEN 'context' ELSE example_status END
 WHERE id=wid AND user_id=u RETURNING * INTO w;
 IF _step_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.notes WHERE user_id=u AND session_step_id=_step_id AND note_type='word' AND lower(btrim(content))=norm) THEN
  INSERT INTO public.notes(user_id,session_id,session_step_id,note_type,content) VALUES(u,sid,_step_id,'word',clean);
 END IF;
 RETURN jsonb_build_object('id',w.id,'word',w.word,'created',created,'duplicate',NOT created,'known',w.learning_status='known','example_status',w.example_status);
END $$;

CREATE OR REPLACE FUNCTION public.edit_user_word(_id uuid,_word text DEFAULT NULL,_example text DEFAULT NULL,_example_source text DEFAULT 'manual') RETURNS public.user_words LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); w public.user_words; clean text; norm text; e text;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF _example_source NOT IN ('manual','generated') THEN RAISE EXCEPTION 'Invalid example source'; END IF;
 SELECT * INTO w FROM public.user_words WHERE id=_id AND user_id=u FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Word not found'; END IF;
 IF _word IS NOT NULL THEN
  clean:=regexp_replace(btrim(regexp_replace(_word,'\s+',' ','g')),'^[^[:alnum:]]+|[^[:alnum:]]+$','','g');
  IF clean='' OR length(clean)>200 THEN RAISE EXCEPTION 'Invalid word'; END IF;
  norm:=lower(clean);
  IF EXISTS(SELECT 1 FROM public.user_words WHERE user_id=u AND normalized_word=norm AND id<>_id) THEN RAISE EXCEPTION 'That word is already in your collection'; END IF;
  UPDATE public.user_words SET word=clean,updated_at=now(),
   example_status=CASE WHEN example_phrase IS NOT NULL AND position(norm in lower(example_phrase))=0 THEN 'needs_example' ELSE example_status END,
   example_phrase=CASE WHEN example_phrase IS NOT NULL AND position(norm in lower(example_phrase))=0 THEN NULL ELSE example_phrase END
  WHERE id=_id AND user_id=u RETURNING * INTO w;
 END IF;
 IF _example IS NOT NULL THEN
  e:=btrim(regexp_replace(_example,'\s+',' ','g'));
  IF e='' THEN UPDATE public.user_words SET example_phrase=NULL,example_status='needs_example',updated_at=now() WHERE id=_id AND user_id=u RETURNING * INTO w;
  ELSE
   IF length(e)>500 OR position(lower(w.normalized_word) in lower(e))=0 THEN RAISE EXCEPTION 'The example must contain the word'; END IF;
   UPDATE public.user_words SET example_phrase=e,example_status=_example_source,updated_at=now() WHERE id=_id AND user_id=u RETURNING * INTO w;
  END IF;
 END IF;
 RETURN w;
END $$;

-- Removes only the learner's own vocabulary item and its collection records; dictionary_words is never touched.
CREATE OR REPLACE FUNCTION public.remove_user_word(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); w public.user_words;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT * INTO w FROM public.user_words WHERE id=_id AND user_id=u FOR UPDATE; IF NOT FOUND THEN RETURN; END IF;
 WITH l AS (DELETE FROM public.listening_words WHERE user_id=u AND user_word_id=_id RETURNING note_id),
      r AS (DELETE FROM public.reading_collections WHERE user_id=u AND kind='word' AND target_word_id=_id RETURNING note_id)
 DELETE FROM public.notes WHERE user_id=u AND id IN (SELECT note_id FROM l UNION SELECT note_id FROM r WHERE note_id IS NOT NULL);
 DELETE FROM public.notes WHERE user_id=u AND note_type='word' AND lower(btrim(content))=w.normalized_word;
 DELETE FROM public.user_words WHERE id=_id AND user_id=u;
END $$;

REVOKE ALL ON FUNCTION public.context_sentence(text,text),public.save_general_note(uuid,text),public.collect_word_note(text,text,text,uuid),public.edit_user_word(uuid,text,text,text),public.remove_user_word(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.context_sentence(text,text),public.save_general_note(uuid,text),public.collect_word_note(text,text,text,uuid),public.edit_user_word(uuid,text,text,text),public.remove_user_word(uuid) TO authenticated,service_role;

-- 5. Backfill existing records (idempotent) ------------------------------------------------------
INSERT INTO public.user_words(user_id,word,source,source_activity,source_session_id)
 SELECT DISTINCT ON (n.user_id,lower(btrim(n.content))) n.user_id,btrim(n.content),'manual',coalesce(s.step_type,'manual'),n.session_id
 FROM public.notes n LEFT JOIN public.session_steps s ON s.id=n.session_step_id
 WHERE n.note_type='word' AND length(btrim(n.content)) BETWEEN 1 AND 200
 ORDER BY n.user_id,lower(btrim(n.content)),n.created_at
 ON CONFLICT(user_id,normalized_word) DO NOTHING;

UPDATE public.user_words w SET source_activity='listening',source_session_id=x.sid,context_text=x.s,
 example_phrase=CASE WHEN x.ok THEN x.s END,example_status=CASE WHEN x.ok THEN 'context' ELSE 'needs_example' END
FROM (SELECT DISTINCT ON (lw.user_word_id) lw.user_word_id AS wid,lp.session_id AS sid,c.s,
        (c.s<>'' AND length(c.s)<=500 AND position(lower(lw.word) in lower(c.s))>0) AS ok
      FROM public.listening_words lw JOIN public.listening_progress lp ON lp.id=lw.progress_id,
      LATERAL (SELECT public.context_sentence(lw.sentence_context,lw.word) AS s) c
      WHERE lw.user_word_id IS NOT NULL ORDER BY lw.user_word_id,lw.created_at) x
WHERE w.id=x.wid AND w.context_text='';

UPDATE public.user_words w SET source_activity='reading',source_session_id=x.sid,context_text=x.s,
 example_phrase=CASE WHEN x.ok THEN x.s END,example_status=CASE WHEN x.ok THEN 'context' ELSE 'needs_example' END
FROM (SELECT DISTINCT ON (rc.target_word_id) rc.target_word_id AS wid,rp.session_id AS sid,c.s,
        (c.s<>'' AND length(c.s)<=500 AND position(lower(rc.exact_text) in lower(c.s))>0) AS ok
      FROM public.reading_collections rc JOIN public.reading_progress rp ON rp.id=rc.progress_id,
      LATERAL (SELECT public.context_sentence(rc.sentence_context,rc.exact_text) AS s) c
      WHERE rc.kind='word' AND rc.target_word_id IS NOT NULL ORDER BY rc.target_word_id,rc.created_at) x
WHERE w.id=x.wid AND w.context_text='';

UPDATE public.user_words w SET source_activity=coalesce(w.source_activity,'dictionary'),example_phrase=left(btrim(d.example_phrase),500),example_status='dictionary'
FROM public.dictionary_words d WHERE w.dictionary_word_id=d.id AND w.example_phrase IS NULL AND coalesce(btrim(d.example_phrase),'')<>'';

UPDATE public.user_words SET source_activity='manual' WHERE source_activity IS NULL;
