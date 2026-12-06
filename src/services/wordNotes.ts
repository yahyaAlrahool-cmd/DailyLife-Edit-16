import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import type { Row } from './db';
import { ServiceError, unwrap } from './errors';
import { idSchema, utcDay } from './validation';

export type UserWord = Row<'user_words'>;
export type ActivityKey = 'listening' | 'reading' | 'words' | 'speaking' | 'writing';
export type WordSource = ActivityKey | 'manual' | 'dictionary';

export const ACTIVITY_LABEL: Record<string, string> = {
  listening: 'Listening', reading: 'Reading', words: 'Words', speaking: 'Speaking', writing: 'Writing', manual: 'Added manually', dictionary: 'Dictionary',
};
export const EXAMPLE_LABEL: Record<string, string> = {
  context: 'From the original context', dictionary: 'From the dictionary', manual: 'Your example', generated: 'Generated example', needs_example: 'Needs an example',
};

/** Same normalization the database applies: collapse spaces, trim edge punctuation, lowercase. */
export const normalizeWord = (text: string) =>
  text.normalize('NFKC').trim().replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase();

export const isValidWordInput = (text: string) => { const n = normalizeWord(text); return n.length > 0 && n.length <= 200; };

/** True when the phrase contains the target word or expression (inflections of the stem count). */
export const containsTarget = (phrase: string, word: string) => {
  const target = normalizeWord(word);
  return target.length > 0 && phrase.toLowerCase().includes(target);
};

/** Splits text so the target can be rendered distinctly. Returns [text, isTarget] segments. */
export function highlightSegments(text: string, word: string): Array<[string, boolean]> {
  const target = normalizeWord(word);
  if (!target) return [[text, false]];
  const lower = text.toLowerCase();
  const out: Array<[string, boolean]> = [];
  let from = 0;
  for (let at = lower.indexOf(target, from); at !== -1; at = lower.indexOf(target, from)) {
    if (at > from) out.push([text.slice(from, at), false]);
    let end = at + target.length;
    while (end < text.length && /[\p{L}\p{N}]/u.test(text.charAt(end))) end++; // include the inflected ending
    out.push([text.slice(at, end), true]);
    from = end;
  }
  if (from < text.length) out.push([text.slice(from), false]);
  return out;
}

export type QueueItem = { word: UserWord; reason: 'today' | 'review' };
const DAY_MS = 86400000;

/**
 * Daily Words queue, derived from the learner's own collection (no extra table).
 * Includes today's collected words from every activity plus earlier words that are due.
 * Excludes known/skipped words, empty entries and duplicates; never drops a word because the
 * learner changed activity.
 */
export function buildWordQueue(words: UserWord[], today = utcDay(), now = Date.now()): QueueItem[] {
  const seen = new Set<string>();
  const todayItems: QueueItem[] = [];
  const reviewItems: QueueItem[] = [];
  const ordered = [...words].sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const word of ordered) {
    const key = normalizeWord(word.word ?? '');
    if (!key || seen.has(key)) continue;
    if (word.learning_status === 'known' || word.learning_status === 'skipped') continue;
    seen.add(key);
    if (word.created_at.slice(0, 10) === today) { todayItems.push({ word, reason: 'today' }); continue; }
    const last = Date.parse(word.last_reviewed_at ?? word.created_at);
    const due = word.learning_status === 'needs_practice' || now - last >= DAY_MS;
    if (due) reviewItems.push({ word, reason: 'review' });
  }
  return [...todayItems, ...reviewItems];
}

const collectResult = z.object({
  id: z.string().uuid(), word: z.string(), created: z.boolean(), duplicate: z.boolean(), known: z.boolean(), example_status: z.string(),
});
export type CollectResult = z.infer<typeof collectResult>;

/** Normalize, de-duplicate and save a word/expression with its source context. */
export async function collectWordNote(input: { word: string; context?: string; activity?: WordSource; stepId?: string | null }): Promise<CollectResult> {
  if (!isValidWordInput(input.word)) throw new ServiceError('Enter a word or expression of up to 200 characters.');
  const data = unwrap(await supabase.rpc('collect_word_note', {
    _word: input.word.trim(),
    _context: (input.context ?? '').slice(0, 20000),
    _activity: input.activity === 'dictionary' ? 'manual' : input.activity ?? 'manual',
    ...(input.stepId ? { _step_id: idSchema.parse(input.stepId) } : {}),
  }), 'save the word');
  return collectResult.parse(data);
}

export async function editWord(id: string, patch: { word?: string; example?: string; exampleSource?: 'manual' | 'generated' }): Promise<UserWord> {
  if (patch.word !== undefined && !isValidWordInput(patch.word)) throw new ServiceError('Enter a word or expression of up to 200 characters.');
  return unwrap(await supabase.rpc('edit_user_word', {
    _id: idSchema.parse(id),
    ...(patch.word !== undefined ? { _word: patch.word } : {}),
    ...(patch.example !== undefined ? { _example: patch.example } : {}),
    ...(patch.exampleSource ? { _example_source: patch.exampleSource } : {}),
  }), 'update the word');
}

/** Removes the learner's own entry only; shared dictionary entries are never deleted. */
export async function removeWord(id: string): Promise<void> {
  const { error } = await supabase.rpc('remove_user_word', { _id: idSchema.parse(id) });
  if (error) throw new ServiceError(`Could not remove the word: ${error.message}`, error);
}

// No example-generation provider is configured. Never invent a generated example.
export type ExampleResult = { status: 'unavailable'; message: string } | { status: 'generated'; phrase: string };
export async function generateExamplePhrase(_word: string): Promise<ExampleResult> {
  return { status: 'unavailable', message: 'Example suggestions are unavailable because no generation service is connected. You can write your own example.' };
}

/** After a manual add: try a generation service only when no context example exists. */
export async function ensureExample(result: CollectResult): Promise<'has_example' | 'generated' | 'needs_example'> {
  if (result.example_status !== 'needs_example') return 'has_example';
  const suggestion = await generateExamplePhrase(result.word);
  if (suggestion.status === 'generated' && containsTarget(suggestion.phrase, result.word)) {
    await editWord(result.id, { example: suggestion.phrase, exampleSource: 'generated' });
    return 'generated';
  }
  return 'needs_example';
}
