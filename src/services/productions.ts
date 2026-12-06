import { supabase } from '@/integrations/supabase/client';
import { unwrap } from './errors';
import { idSchema,textSchema } from './validation';
import type { Insert } from './db';
import { countWords, uniqueWordCount } from '@/lib/text-stats';
export { countWords };
export async function listSpeakingLogs(){return unwrap(await supabase.from('speaking_logs').select('*').order('created_at',{ascending:false}),'load speaking records');}
export async function listWritingSubmissions(){return unwrap(await supabase.from('writing_submissions').select('*').eq('status','submitted').order('created_at',{ascending:false}),'load writing records');}
export async function listCorrections(){return unwrap(await supabase.from('correction_cards').select('*').order('created_at',{ascending:false}),'load corrections');}
export async function saveWriting(input:Insert<'writing_submissions'>){const text=textSchema.parse(input.submitted_text);return unwrap(await supabase.from('writing_submissions').upsert({...input,submitted_text:text,word_count:countWords(text)},{onConflict:'id'}).select().single(),'save writing');}
export async function saveSpeaking(input:Insert<'speaking_logs'>){const text=textSchema.parse(input.transcript);const words=text.toLowerCase().split(/\s+/);return unwrap(await supabase.from('speaking_logs').upsert({...input,transcript:text,spoken_word_count:words.length,unique_word_count:new Set(words).size},{onConflict:'id'}).select().single(),'save speaking');}
export async function saveCorrection(input:Insert<'correction_cards'>){return unwrap(await supabase.from('correction_cards').insert({...input,original_text:textSchema.parse(input.original_text),improved_text:textSchema.parse(input.improved_text)}).select().single(),'save correction');}
export async function deleteProduction(type:'speaking'|'writing'|'correction',id:string){const table=type==='speaking'?'speaking_logs':type==='writing'?'writing_submissions':'correction_cards';const {error}=await supabase.from(table).delete().eq('id',idSchema.parse(id));if(error)throw error;}

/* ---------- Phase 3E: one Speaking record and one Writing record per activity step ---------- */
/** Returns the step's saved record, or null when nothing has been saved yet. */
export async function getSpeakingForStep(stepId: string) {
  const { data, error } = await supabase.from('speaking_logs').select('*').eq('session_step_id', idSchema.parse(stepId)).maybeSingle();
  if (error) throw error;
  return data;
}
export async function getWritingForStep(stepId: string) {
  const { data, error } = await supabase.from('writing_submissions').select('*').eq('session_step_id', idSchema.parse(stepId)).maybeSingle();
  if (error) throw error;
  return data;
}
export type SpeakingProgress = {
  userId: string; sessionId: string; stepId: string; transcript: string; source: 'speech' | 'typed';
  startedAt: string | null; endedAt: string | null; durationSeconds: number;
};
/** Saves recognized (or typed) text only — no audio exists. Safe to call repeatedly: it updates the step's single record. */
export async function saveSpeakingProgress(p: SpeakingProgress) {
  const transcript = p.transcript.trim().slice(0, 20000);
  return unwrap(await supabase.from('speaking_logs').upsert({
    user_id: p.userId, session_id: idSchema.parse(p.sessionId), session_step_id: idSchema.parse(p.stepId),
    transcript, transcript_source: p.source, started_at: p.startedAt, ended_at: p.endedAt,
    duration_seconds: Math.max(0, Math.round(p.durationSeconds)),
    spoken_word_count: countWords(transcript), unique_word_count: uniqueWordCount(transcript),
  }, { onConflict: 'user_id,session_step_id' }).select().single(), 'save speaking');
}
export type WritingProgress = {
  userId: string; sessionId: string; stepId: string; topic: string | null; text: string;
  status: 'draft' | 'submitted'; startedAt: string | null; durationSeconds: number;
};
/** Saves a draft or the final submission into the step's single record. */
export async function saveWritingProgress(p: WritingProgress) {
  const text = textSchema.parse(p.text);
  return unwrap(await supabase.from('writing_submissions').upsert({
    user_id: p.userId, session_id: idSchema.parse(p.sessionId), session_step_id: idSchema.parse(p.stepId),
    topic: p.topic, submitted_text: text, word_count: countWords(text), status: p.status,
    started_at: p.startedAt, submitted_at: p.status === 'submitted' ? new Date().toISOString() : null,
    duration_seconds: Math.max(0, Math.round(p.durationSeconds)),
  }, { onConflict: 'user_id,session_step_id' }).select().single(), 'save writing');
}
