import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { clipSchema, SAMPLE_CLIPS, normalizeListeningWord } from '@/lib/listening-content';
import type { Json } from '@/integrations/supabase/types';
import type { Row } from './db';
import { unwrap } from './errors';
import { idSchema } from './validation';

export const listeningOptions=(userId:string,date:string)=>queryOptions({queryKey:['listening',userId,date],queryFn:async()=>{
  const day=unwrap(await supabase.rpc('prepare_listening_day',{_date:date,_samples:SAMPLE_CLIPS as unknown as Json}),'load daily clips');
  return {day,clips:z.array(clipSchema).length(5).parse(day.clips),progress:unwrap(await supabase.from('listening_progress').select('*').eq('day_id',day.id),'load listening progress'),words:await listListeningWords(date)};
}});
export async function listListeningWords(date:string){return unwrap(await supabase.from('listening_words').select('*').eq('study_date',date).order('created_at'),'load collected words');}
export async function ensureClipProgress(userId:string,dayId:string,sessionId:string,stepId:string,clipId:string){
 const result=await supabase.from('listening_progress').upsert({user_id:userId,day_id:dayId,session_id:sessionId,session_step_id:stepId,clip_reference:clipId},{onConflict:'user_id,session_step_id,clip_reference',ignoreDuplicates:true});if(result.error)throw result.error;
 return unwrap(await supabase.from('listening_progress').select('*').eq('user_id',userId).eq('session_step_id',stepId).eq('clip_reference',clipId).single(),'load clip progress');
}
export async function saveClipProgress(id:string,patch:Partial<Pick<Row<'listening_progress'>,'notes'|'position_seconds'|'completed'>>){
 const clean=z.object({notes:z.string().max(20000).optional(),position_seconds:z.number().finite().min(0).max(86399).optional(),completed:z.boolean().optional()}).parse(patch);
 const update:Partial<Pick<Row<'listening_progress'>,'notes'|'position_seconds'|'completed'>>={};
 if(clean.notes!==undefined)update.notes=clean.notes;
 if(clean.position_seconds!==undefined)update.position_seconds=clean.position_seconds;
 if(clean.completed!==undefined)update.completed=clean.completed;
 return unwrap(await supabase.from('listening_progress').update(update).eq('id',idSchema.parse(id)).select().single(),'save listening progress');
}
export async function collectListeningWord(progressId:string,word:string,context:string){return unwrap(await supabase.rpc('collect_listening_word',{_progress_id:idSchema.parse(progressId),_word:z.string().min(1).max(200).parse(normalizeListeningWord(word)),_context:z.string().max(20000).parse(context)}),'collect word');}
export async function removeListeningWord(id:string){const {error}=await supabase.rpc('remove_listening_word',{_id:idSchema.parse(id)});if(error)throw error;}