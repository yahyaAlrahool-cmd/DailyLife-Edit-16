CREATE TABLE public.reading_passages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, passage text NOT NULL, description text NOT NULL DEFAULT '', difficulty_level text NOT NULL DEFAULT 'A2', topic text NOT NULL DEFAULT '', estimated_reading_seconds integer NOT NULL DEFAULT 120, vocabulary_references jsonb NOT NULL DEFAULT '{}', source text NOT NULL, image_url text, is_sample boolean NOT NULL DEFAULT false, published boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.reading_passages TO authenticated;
GRANT ALL ON public.reading_passages TO service_role;
ALTER TABLE public.reading_passages ENABLE ROW LEVEL SECURITY;
CREATE POLICY reading_published ON public.reading_passages FOR SELECT TO authenticated USING (published);
CREATE TABLE public.reading_progress (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE, session_id uuid NOT NULL, session_step_id uuid NOT NULL, passage jsonb NOT NULL, opened_at timestamptz NOT NULL DEFAULT now(), reading_ms bigint NOT NULL DEFAULT 0 CHECK(reading_ms>=0), read_again_attempts integer NOT NULL DEFAULT 0 CHECK(read_again_attempts>=0), notes text NOT NULL DEFAULT '' CHECK(length(notes)<=20000), completed boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,session_step_id), UNIQUE(id,user_id), FOREIGN KEY(session_id,user_id) REFERENCES public.sessions(id,user_id) ON DELETE CASCADE, FOREIGN KEY(session_step_id,user_id) REFERENCES public.session_steps(id,user_id) ON DELETE CASCADE
);
GRANT SELECT,INSERT,UPDATE,DELETE ON public.reading_progress TO authenticated;
GRANT ALL ON public.reading_progress TO service_role;
ALTER TABLE public.reading_progress ENABLE ROW LEVEL SECURITY;
CREATE POLICY reading_progress_owner ON public.reading_progress TO authenticated USING(auth.uid()=user_id) WITH CHECK(auth.uid()=user_id);
CREATE TABLE public.reading_events (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE, progress_id uuid NOT NULL, event_type text NOT NULL CHECK(event_type IN ('time','review')), created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(progress_id,user_id) REFERENCES public.reading_progress(id,user_id) ON DELETE CASCADE
);
GRANT SELECT,INSERT ON public.reading_events TO authenticated;
GRANT ALL ON public.reading_events TO service_role;
ALTER TABLE public.reading_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY reading_events_owner ON public.reading_events TO authenticated USING(auth.uid()=user_id) WITH CHECK(auth.uid()=user_id);
CREATE TABLE public.reading_collections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE, progress_id uuid NOT NULL, study_date date NOT NULL, kind text NOT NULL CHECK(kind IN ('word','phrase')), exact_text text NOT NULL CHECK(length(btrim(exact_text)) BETWEEN 1 AND 20000), normalized_text text GENERATED ALWAYS AS (lower(regexp_replace(btrim(exact_text),'\s+',' ','g'))) STORED, sentence_context text NOT NULL DEFAULT '', note_id uuid REFERENCES public.notes(id) ON DELETE CASCADE, phrase_id uuid, target_word_id uuid REFERENCES public.user_words(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,study_date,kind,normalized_text), FOREIGN KEY(progress_id,user_id) REFERENCES public.reading_progress(id,user_id) ON DELETE CASCADE, FOREIGN KEY(phrase_id,user_id) REFERENCES public.phrases(id,user_id) ON DELETE CASCADE
);
GRANT SELECT,INSERT,UPDATE,DELETE ON public.reading_collections TO authenticated;
GRANT ALL ON public.reading_collections TO service_role;
ALTER TABLE public.reading_collections ENABLE ROW LEVEL SECURITY;
CREATE POLICY reading_collections_owner ON public.reading_collections TO authenticated USING(auth.uid()=user_id) WITH CHECK(auth.uid()=user_id);
CREATE FUNCTION public.validate_reading_record() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF TG_TABLE_NAME='reading_progress' THEN
  IF NOT EXISTS(SELECT 1 FROM public.session_steps WHERE id=NEW.session_step_id AND session_id=NEW.session_id AND user_id=NEW.user_id AND step_type='reading') THEN RAISE EXCEPTION 'Invalid Reading step'; END IF;
  IF jsonb_typeof(NEW.passage) IS DISTINCT FROM 'object' OR coalesce(length(NEW.passage->>'passage'),0)=0 THEN RAISE EXCEPTION 'Missing passage'; END IF;
  NEW.updated_at=now();
 ELSE
  IF NOT EXISTS(SELECT 1 FROM public.reading_progress p JOIN public.sessions s ON s.id=p.session_id WHERE p.id=NEW.progress_id AND p.user_id=NEW.user_id AND s.session_date=NEW.study_date AND (NEW.note_id IS NULL OR EXISTS(SELECT 1 FROM public.notes n WHERE n.id=NEW.note_id AND n.user_id=NEW.user_id AND n.session_id=p.session_id AND n.session_step_id=p.session_step_id)) AND (NEW.target_word_id IS NULL OR EXISTS(SELECT 1 FROM public.user_words w WHERE w.id=NEW.target_word_id AND w.user_id=NEW.user_id))) THEN RAISE EXCEPTION 'Invalid Reading collection'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER reading_progress_validate BEFORE INSERT OR UPDATE ON public.reading_progress FOR EACH ROW EXECUTE FUNCTION public.validate_reading_record();
CREATE TRIGGER reading_collections_validate BEFORE INSERT OR UPDATE ON public.reading_collections FOR EACH ROW EXECUTE FUNCTION public.validate_reading_record();
CREATE FUNCTION public.prepare_reading_step(_step_id uuid,_sample jsonb) RETURNS public.reading_progress LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); st public.session_steps; result public.reading_progress; chosen jsonb;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT * INTO st FROM public.session_steps WHERE id=_step_id AND user_id=u AND step_type='reading'; IF NOT FOUND THEN RAISE EXCEPTION 'Reading step not found'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(u::text||_step_id::text));
 SELECT * INTO result FROM public.reading_progress WHERE session_step_id=_step_id AND user_id=u; IF FOUND THEN RETURN result; END IF;
 SELECT to_jsonb(p) INTO chosen FROM public.reading_passages p WHERE published ORDER BY created_at,id LIMIT 1;
 IF chosen IS NULL THEN IF _sample->>'is_sample' IS DISTINCT FROM 'true' OR coalesce(length(_sample->>'passage'),0)=0 THEN RAISE EXCEPTION 'Labeled sample required'; END IF; chosen=_sample; END IF;
 INSERT INTO public.reading_progress(user_id,session_id,session_step_id,passage,completed) VALUES(u,st.session_id,st.id,chosen,st.status='completed') RETURNING * INTO result;
 RETURN result;
END $$;
CREATE FUNCTION public.save_reading_state(_id uuid,_event_id uuid,_delta_ms bigint,_notes text,_review boolean DEFAULT false) RETURNS public.reading_progress LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE result public.reading_progress; inserted uuid;
BEGIN
 IF auth.uid() IS NULL OR _delta_ms IS NULL OR _delta_ms NOT BETWEEN 0 AND 86400000 OR _notes IS NULL OR length(_notes)>20000 THEN RAISE EXCEPTION 'Invalid Reading state'; END IF;
 SELECT * INTO result FROM public.reading_progress WHERE id=_id AND user_id=auth.uid() FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Reading progress not found'; END IF;
 INSERT INTO public.reading_events(id,user_id,progress_id,event_type) VALUES(_event_id,auth.uid(),_id,CASE WHEN _review THEN 'review' ELSE 'time' END) ON CONFLICT(id) DO NOTHING RETURNING id INTO inserted;
 IF inserted IS NOT NULL THEN UPDATE public.reading_progress SET reading_ms=reading_ms+_delta_ms,notes=_notes,read_again_attempts=read_again_attempts+CASE WHEN _review THEN 1 ELSE 0 END WHERE id=_id AND user_id=auth.uid() RETURNING * INTO result; END IF;
 RETURN result;
END $$;
CREATE FUNCTION public.collect_reading_item(_progress_id uuid,_kind text,_text text,_context text,_target_word uuid DEFAULT NULL) RETURNS public.reading_collections LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); p public.reading_progress; d date; result public.reading_collections; wid uuid; nid uuid; pid uuid; normalized text:=lower(regexp_replace(btrim(_text),'\s+',' ','g'));
BEGIN
 IF u IS NULL OR _kind NOT IN ('word','phrase') OR _text IS NULL OR length(btrim(_text)) NOT BETWEEN 1 AND 20000 OR (_kind='word' AND length(_text)>200) OR length(_context)>20000 THEN RAISE EXCEPTION 'Invalid Reading item'; END IF;
 SELECT * INTO p FROM public.reading_progress WHERE id=_progress_id AND user_id=u; IF NOT FOUND THEN RAISE EXCEPTION 'Reading progress not found'; END IF;
 IF strpos(p.passage->>'passage',_text)=0 THEN RAISE EXCEPTION 'Selection is not in passage'; END IF;
 SELECT session_date INTO d FROM public.sessions WHERE id=p.session_id AND user_id=u;
 PERFORM pg_advisory_xact_lock(hashtext(u::text||d::text||_kind));
 SELECT * INTO result FROM public.reading_collections WHERE user_id=u AND study_date=d AND kind=_kind AND normalized_text=normalized; IF FOUND THEN RETURN result; END IF;
 IF _kind='word' THEN
  INSERT INTO public.user_words(user_id,word,source) VALUES(u,btrim(_text),'manual') ON CONFLICT(user_id,normalized_word) DO NOTHING RETURNING id INTO wid;
  IF wid IS NULL THEN SELECT id INTO wid FROM public.user_words WHERE user_id=u AND normalized_word=normalized; END IF;
  INSERT INTO public.notes(user_id,session_id,session_step_id,note_type,content) VALUES(u,p.session_id,p.session_step_id,'word',btrim(_text)) RETURNING id INTO nid;
 ELSE
  IF _target_word IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.user_words WHERE id=_target_word AND user_id=u) THEN RAISE EXCEPTION 'Invalid target word'; END IF;
  pid=public.save_learning_phrase(_text,_target_word);
  UPDATE public.phrases SET phrase_text=_text,source_type='reading',source_id=p.id WHERE id=pid AND user_id=u AND source_type='manual';
  wid=_target_word;
 END IF;
 INSERT INTO public.reading_collections(user_id,progress_id,study_date,kind,exact_text,sentence_context,note_id,phrase_id,target_word_id) VALUES(u,p.id,d,_kind,_text,coalesce(_context,''),nid,pid,wid) RETURNING * INTO result;
 RETURN result;
END $$;
CREATE FUNCTION public.reading_step_completed() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$ BEGIN IF NEW.step_type='reading' AND NEW.status='completed' THEN UPDATE public.reading_progress SET completed=true WHERE session_step_id=NEW.id AND user_id=NEW.user_id; END IF; RETURN NEW; END $$;
CREATE TRIGGER reading_completion AFTER UPDATE OF status ON public.session_steps FOR EACH ROW EXECUTE FUNCTION public.reading_step_completed();
REVOKE ALL ON FUNCTION public.prepare_reading_step(uuid,jsonb),public.save_reading_state(uuid,uuid,bigint,text,boolean),public.collect_reading_item(uuid,text,text,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.prepare_reading_step(uuid,jsonb),public.save_reading_state(uuid,uuid,bigint,text,boolean),public.collect_reading_item(uuid,text,text,text,uuid) TO authenticated,service_role;