import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { passageSchema, READING_SAMPLES } from '@/lib/reading-content';
import { idSchema } from './validation';
import { unwrap } from './errors';

export const readingOptions = (userId: string, stepId: string) => queryOptions({
  queryKey: ['reading', userId, stepId],
  queryFn: async () => {
    const sample = READING_SAMPLES[0];
    if (!sample) throw new Error('Reading sample is missing');
    const progress = unwrap(await supabase.rpc('prepare_reading_step', { _step_id: idSchema.parse(stepId), _sample: sample as unknown as Json }), 'load reading');
    const collections = unwrap(await supabase.from('reading_collections').select('*').eq('user_id', userId).eq('progress_id', progress.id).order('created_at'), 'load reading collections');
    return { progress, passage: passageSchema.parse(progress.passage), collections };
  }, staleTime: 30000,
});
export async function saveReadingState(id: string, eventId: string, deltaMs: number, notes: string, review = false) {
  return unwrap(await supabase.rpc('save_reading_state', {
    _id: idSchema.parse(id), _event_id: idSchema.parse(eventId),
    _delta_ms: z.number().int().min(0).max(86400000).parse(deltaMs), _notes: z.string().max(20000).parse(notes), _review: review,
  }), 'save reading state');
}
export async function collectReadingItem(progressId: string, kind: 'word' | 'phrase', text: string, context: string, targetWord?: string) {
  return unwrap(await supabase.rpc('collect_reading_item', {
    _progress_id: idSchema.parse(progressId), _kind: kind,
    _text: z.string().min(1).max(kind === 'word' ? 200 : 20000).parse(text),
    _context: z.string().max(20000).parse(context), ...(targetWord ? { _target_word: idSchema.parse(targetWord) } : {}),
  }), 'save reading collection');
}