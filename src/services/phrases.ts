import { supabase } from '@/integrations/supabase/client';
import { unwrap } from './errors';
import { idSchema,textSchema,normalizeText } from './validation';
import type { Insert,Row } from './db';
export type Phrase=Row<'phrases'>;
export async function listPhrases(){return unwrap(await supabase.from('phrases').select('*').order('created_at',{ascending:false}),'load phrases');}
export async function savePhrase(p:Insert<'phrases'>):Promise<Phrase>{const id=unwrap(await supabase.rpc('save_learning_phrase',{_text:textSchema.parse(p.phrase_text),...(p.target_word_id?{_target_word:p.target_word_id}:{})}),'save phrase');return unwrap(await supabase.from('phrases').select('*').eq('id',id).single(),'load phrase');}
export async function updatePhrase(id:string,text:string){return unwrap(await supabase.from('phrases').update({phrase_text:textSchema.parse(text)}).eq('id',idSchema.parse(id)).select().single(),'update phrase');}
export async function deletePhrase(id:string){const {error}=await supabase.from('phrases').delete().eq('id',idSchema.parse(id));if(error)throw error;}
export async function listDuePhrases(){return unwrap(await supabase.from('phrases').select('*').lte('next_review_at',new Date().toISOString()).is('mastered_at',null).order('next_review_at'),'load due phrases');}
export async function listReviews(){return unwrap(await supabase.from('phrase_reviews').select('*, phrases(phrase_text)').order('scheduled_at'),'load reviews');}
export async function recordReview(id:string,result:'remembered'|'forgot'|'skipped'){return unwrap(await supabase.rpc('record_phrase_review',{_review_id:idSchema.parse(id),_result:result}),'save review');}
