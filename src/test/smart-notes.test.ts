import { describe, expect, it } from 'vitest';
import { buildWordQueue, containsTarget, highlightSegments, isValidWordInput, normalizeWord, type UserWord } from '@/services/wordNotes';
import { buildFeed, filterFeed, groupByDate } from '@/services/notesFeed';

const word = (over: Partial<UserWord>): UserWord => ({
  id: crypto.randomUUID(), user_id: 'u1', word: 'notebook', normalized_word: 'notebook', dictionary_word_id: null, source: 'manual',
  learning_status: 'new', first_seen_at: '2026-10-31T08:00:00Z', created_at: '2026-10-31T08:00:00Z', updated_at: '2026-10-31T08:00:00Z',
  last_reviewed_at: null, source_activity: 'manual', source_session_id: null, context_text: '', example_phrase: null, example_status: 'needs_example', ...over,
} as UserWord);
const NOW = Date.parse('2026-10-31T12:00:00Z');

describe('word normalization', () => {
  it('collapses spaces, trims edge punctuation and lowercases', () => {
    expect(normalizeWord('  “Catch   Up!” ')).toBe('catch up');
    expect(normalizeWord('Don’t')).toBe('don’t');
  });
  it('rejects empty and over-long entries', () => {
    expect(isValidWordInput('   ')).toBe(false);
    expect(isValidWordInput('...')).toBe(false);
    expect(isValidWordInput('a'.repeat(201))).toBe(false);
    expect(isValidWordInput('catch up')).toBe(true);
  });
});

describe('example phrases', () => {
  it('requires the target word inside the phrase, including inflections', () => {
    expect(containsTarget('I plan my day.', 'plan')).toBe(true);
    expect(containsTarget('We are planning dinner.', 'plan')).toBe(true);
    expect(containsTarget('I like coffee.', 'plan')).toBe(false);
  });
  it('highlights the target and its inflected ending', () => {
    expect(highlightSegments('We are planning dinner.', 'plan')).toEqual([['We are ', false], ['planning', true], [' dinner.', false]]);
    expect(highlightSegments('No match here', 'plan')).toEqual([['No match here', false]]);
  });
});

describe('daily word queue', () => {
  it('keeps today’s words from every activity and removes duplicates, known and empty entries', () => {
    const items = buildWordQueue([
      word({ id: 'a', word: 'small', created_at: '2026-10-31T08:00:00Z', source_activity: 'listening' }),
      word({ id: 'b', word: 'Small ', created_at: '2026-10-31T09:00:00Z' }),
      word({ id: 'c', word: 'notebook', created_at: '2026-10-31T10:00:00Z', source_activity: 'reading' }),
      word({ id: 'd', word: 'known one', learning_status: 'known' }),
      word({ id: 'e', word: '   ' }),
    ], '2026-10-31', NOW);
    expect(items.map(i => i.word.id)).toEqual(['a', 'c']);
    expect(items.every(i => i.reason === 'today')).toBe(true);
  });
  it('adds earlier words only when they are due for review', () => {
    const items = buildWordQueue([
      word({ id: 'p', word: 'practice me', created_at: '2026-10-29T08:00:00Z', learning_status: 'needs_practice', last_reviewed_at: '2026-10-31T11:00:00Z' }),
      word({ id: 'o', word: 'old learning', created_at: '2026-10-28T08:00:00Z', learning_status: 'learning' }),
      word({ id: 'r', word: 'recent', created_at: '2026-10-30T20:00:00Z', learning_status: 'learning', last_reviewed_at: '2026-10-31T09:00:00Z' }),
      word({ id: 't', word: 'today word', created_at: '2026-10-31T07:00:00Z' }),
    ], '2026-10-31', NOW);
    expect(items.map(i => [i.word.id, i.reason])).toEqual([['t', 'today'], ['o', 'review'], ['p', 'review']]);
  });
});

describe('notes feed', () => {
  const sessions = [{ id: 's1', session_date: '2026-10-30', session_steps: [{ id: 'st-w', step_type: 'writing' }] }, { id: 's2', session_date: '2026-10-31', session_steps: [{ id: 'st-l', step_type: 'listening' }] }];
  const note = (id: string, content: string, step: string | null, type = 'general') => ({ id, content, note_type: type, session_id: null, session_step_id: step, created_at: '2026-10-31T08:00:00Z', updated_at: '2026-10-31T08:30:00Z', user_id: 'u1' });
  const feed = buildFeed({
    notes: [note('n1', 'Hard to write long sentences', 'st-w'), note('n2', 'A free note', null), note('n3', '', 'st-w'), note('n4', 'hidden word note', 'st-w', 'word')],
    sessions, phrases: [{ phrase_text: 'I keep a notebook.', target_word_id: 'w1' }],
    listening: [{ id: 'lp1', notes: 'Fast speaker', updated_at: '2026-10-31T09:00:00Z', created_at: '2026-10-31T08:00:00Z', session_id: 's2', session_step_id: 'st-l' }],
    reading: [{ id: 'rp1', notes: '', updated_at: '2026-10-31T09:00:00Z', created_at: '2026-10-31T08:00:00Z', session_id: 's2', session_step_id: 'x' }],
    words: [word({ id: 'w1', word: 'notebook', example_phrase: 'My notebook is new.', source_activity: 'reading', source_session_id: 's2' }), word({ id: 'w2', word: 'Notebook' })],
  });
  it('merges general notes from every source with the right activity and date', () => {
    expect(feed.general.map(g => [g.content, g.activity, g.date, g.editable]).sort()).toEqual([
      ['A free note', 'manual', '2026-10-31', true], ['Fast speaker', 'listening', '2026-10-31', false], ['Hard to write long sentences', 'writing', '2026-10-30', true],
    ]);
  });
  it('keeps word notes separate, de-duplicated, with related phrases', () => {
    expect(feed.words).toHaveLength(1);
    expect(feed.words[0]?.related).toEqual(['My notebook is new.', 'I keep a notebook.']);
    expect(feed.words[0]?.date).toBe('2026-10-31');
  });
  it('groups by date (newest first), searches and filters', () => {
    expect(groupByDate(feed).map(g => g.date)).toEqual(['2026-10-31', '2026-10-30']);
    expect(filterFeed(feed, { query: 'FAST', type: 'all', activity: 'all' }).general).toHaveLength(1);
    expect(filterFeed(feed, { query: '', type: 'word', activity: 'all' }).general).toHaveLength(0);
    expect(filterFeed(feed, { query: 'keep a', type: 'all', activity: 'all' }).words).toHaveLength(1);
    expect(filterFeed(feed, { query: '', type: 'all', activity: 'writing' }).words).toHaveLength(0);
  });
});
