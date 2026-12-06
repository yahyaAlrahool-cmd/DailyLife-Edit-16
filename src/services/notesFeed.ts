import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { unwrap } from './errors';
import { listNotes, type Note } from './notes';
import { listSessions } from './sessions';
import { listMyWords } from './words';
import { listPhrases } from './phrases';
import { normalizeWord, type UserWord } from './wordNotes';

export type GeneralItem = {
  kind: 'general'; key: string; source: 'notes' | 'listening' | 'reading'; id: string; content: string;
  activity: string; date: string; updatedAt: string; editable: boolean; title: string | null;
};
export type WordItem = { kind: 'word'; key: string; word: UserWord; activity: string; date: string; related: string[] };
export type Feed = { general: GeneralItem[]; words: WordItem[] };
export type FeedFilter = { query: string; type: 'all' | 'general' | 'word'; activity: string };

type SessionLike = { id: string; session_date: string; session_steps: Array<{ id: string; step_type: string }> };
type ProgressLike = { id: string; notes: string; updated_at: string; created_at: string; session_id: string; session_step_id: string };
type PhraseLike = { phrase_text: string; target_word_id: string | null };

const day = (iso: string) => iso.slice(0, 10);

/** Merges every note source into one feed. Pure, so it can be tested without a database. */
export function buildFeed(input: {
  notes: Note[]; sessions: SessionLike[]; listening: Array<ProgressLike>; reading: Array<ProgressLike & { passage?: unknown }>;
  words: UserWord[]; phrases: PhraseLike[];
}): Feed {
  const stepInfo = new Map<string, { type: string; date: string }>();
  const sessionDate = new Map<string, string>();
  for (const s of input.sessions) {
    sessionDate.set(s.id, s.session_date);
    for (const st of s.session_steps) stepInfo.set(st.id, { type: st.step_type, date: s.session_date });
  }
  const general: GeneralItem[] = [];
  for (const n of input.notes) {
    if (n.note_type !== 'general' || !n.content.trim()) continue;
    const info = n.session_step_id ? stepInfo.get(n.session_step_id) : undefined;
    general.push({ kind: 'general', key: `n:${n.id}`, source: 'notes', id: n.id, content: n.content, activity: info?.type ?? 'manual', date: info?.date ?? day(n.created_at), updatedAt: n.updated_at, editable: true, title: null });
  }
  const progressItems = (rows: ProgressLike[], activity: 'listening' | 'reading', prefix: string) => {
    for (const p of rows) {
      if (!p.notes.trim()) continue;
      const title = activity === 'reading' && typeof (p as { passage?: { title?: unknown } }).passage === 'object' ? String(((p as { passage?: { title?: unknown } }).passage?.title) ?? '') || null : null;
      general.push({ kind: 'general', key: `${prefix}:${p.id}`, source: activity, id: p.id, content: p.notes, activity, date: sessionDate.get(p.session_id) ?? day(p.created_at), updatedAt: p.updated_at, editable: false, title });
    }
  };
  progressItems(input.listening, 'listening', 'l');
  progressItems(input.reading, 'reading', 'r');
  const phrasesByWord = new Map<string, string[]>();
  for (const p of input.phrases) if (p.target_word_id) phrasesByWord.set(p.target_word_id, [...(phrasesByWord.get(p.target_word_id) ?? []), p.phrase_text]);
  const seen = new Set<string>();
  const words: WordItem[] = [];
  for (const w of input.words) {
    const key = normalizeWord(w.word ?? '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const related = [...new Set([...(w.example_phrase ? [w.example_phrase] : []), ...(phrasesByWord.get(w.id) ?? [])])];
    words.push({ kind: 'word', key: `w:${w.id}`, word: w, activity: w.source_activity ?? 'manual', date: (w.source_session_id ? sessionDate.get(w.source_session_id) : undefined) ?? day(w.created_at), related });
  }
  general.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  words.sort((a, b) => b.word.created_at.localeCompare(a.word.created_at));
  return { general, words };
}

export function filterFeed(feed: Feed, f: FeedFilter): Feed {
  const q = f.query.trim().toLowerCase();
  const actOk = (a: string) => f.activity === 'all' || a === f.activity;
  const general = f.type === 'word' ? [] : feed.general.filter(g => actOk(g.activity) && (!q || g.content.toLowerCase().includes(q) || (g.title ?? '').toLowerCase().includes(q)));
  const words = f.type === 'general' ? [] : feed.words.filter(w => actOk(w.activity) && (!q || [w.word.word, w.word.context_text, w.word.example_phrase ?? '', ...w.related].some(t => t.toLowerCase().includes(q))));
  return { general, words };
}

/** Groups items by date, newest date first. */
export function groupByDate(feed: Feed): Array<{ date: string; general: GeneralItem[]; words: WordItem[] }> {
  const map = new Map<string, { date: string; general: GeneralItem[]; words: WordItem[] }>();
  const slot = (date: string) => { let s = map.get(date); if (!s) { s = { date, general: [], words: [] }; map.set(date, s); } return s; };
  for (const g of feed.general) slot(g.date).general.push(g);
  for (const w of feed.words) slot(w.date).words.push(w);
  return [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export const notesFeedOptions = (userId: string) => queryOptions({
  // Key starts with ['notes', userId] so existing Listening/Reading invalidations refresh it too.
  queryKey: ['notes', userId, 'feed'],
  queryFn: async (): Promise<Feed> => {
    const [notes, sessions, listening, reading, words, phrases] = await Promise.all([
      listNotes('general'), listSessions(),
      supabase.from('listening_progress').select('id,notes,updated_at,created_at,session_id,session_step_id').neq('notes', '').then(r => unwrap(r, 'load listening notes')),
      supabase.from('reading_progress').select('id,notes,updated_at,created_at,session_id,session_step_id,passage').neq('notes', '').then(r => unwrap(r, 'load reading notes')),
      listMyWords(), listPhrases(),
    ]);
    return buildFeed({ notes, sessions, listening, reading, words, phrases });
  },
});

export const stepNotesOptions = (userId: string, stepId: string) => queryOptions({
  queryKey: ['notes', userId, 'step', stepId],
  queryFn: async () => (await supabase.from('notes').select('*').eq('session_step_id', stepId).eq('note_type', 'general').order('created_at').then(r => unwrap(r, 'load step notes'))),
});
