import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildSql, cleanWord, normalizeRecord, parseCsv, parseJson, validateRecords } from '../../scripts/dictionary-import.mjs';

const sample = (name: string) => fs.readFileSync(path.join(process.cwd(), 'data/dictionary', name), 'utf8');

describe('word normalization', () => {
  it('collapses spaces and trims edge punctuation', () => {
    expect(cleanWord('  “Catch   up!” ')).toBe('Catch up');
    expect(cleanWord('e-mail')).toBe('e-mail');
    expect(cleanWord('...')).toBeNull();
  });
});

describe('CSV parsing', () => {
  it('handles quotes, commas, escaped quotes, line breaks, blank lines and a BOM', () => {
    const { headers, records } = parseCsv('\uFEFFword,simple_english_definition\r\n"grab","To take, quickly ""fast"""\r\n\r\n"wait","line one\nline two"\r\n');
    expect(headers).toEqual(['word', 'simple_english_definition']);
    expect(records).toHaveLength(2);
    expect(records[0]?.['simple_english_definition']).toBe('To take, quickly "fast"');
    expect(records[1]?.['simple_english_definition']).toBe('line one\nline two');
  });
  it('detects a semicolon separator', () => { expect(parseCsv('word;topic\nplan;Work\n').records[0]?.['topic']).toBe('Work'); });
  it('rejects an unclosed quote and reports rows with extra columns', () => {
    expect(() => parseCsv('word\n"grab')).toThrow();
    expect(parseCsv('word,topic\nplan,Work,oops\n').rowProblems).toHaveLength(1);
  });
  it('reads a JSON list or an object holding the list', () => {
    expect(parseJson('[{"word":"a"}]')).toHaveLength(1);
    expect(parseJson('{"entries":[{"word":"a"},{"word":"b"}]}')).toHaveLength(2);
    expect(() => parseJson('{"nothing":1}')).toThrow();
  });
});

describe('record validation', () => {
  it('accepts a record with only the word (optional fields never break an import)', () => {
    expect(normalizeRecord({ word: ' Plan ' })).toEqual({ record: { word: 'Plan' }, errors: [] });
  });
  it('normalizes and keeps every supplied field', () => {
    const { record, errors } = normalizeRecord({ word: 'catch up', part_of_speech: 'Phrasal_Verb', cefr_level: 'b1', topic: ' Daily  life ', example_phrase: 'We should catch up.', example_phrases: 'Let us catch up soon. | We should catch up.', audio_url: '/audio/catch-up.mp3', image_url: 'https://example.com/a.jpg', is_active: 'false' });
    expect(errors).toEqual([]);
    expect(record).toEqual({ word: 'catch up', part_of_speech: 'phrasal verb', cefr_level: 'B1', topic: 'Daily life', example_phrases: ['We should catch up.', 'Let us catch up soon.'], audio_url: '/audio/catch-up.mp3', image_url: 'https://example.com/a.jpg', is_active: false });
  });
  it('gives clear messages for invalid fields', () => {
    const { record, errors } = normalizeRecord({ word: '', part_of_speech: 'nouns', cefr_level: 'D9', audio_url: 'javascript:alert(1)', is_active: 'maybe', example_phrases: 42 });
    expect(record).toBeNull();
    expect(errors).toContain('word is required');
    expect(errors.some(e => e.includes('part_of_speech "nouns" is not allowed'))).toBe(true);
    expect(errors.some(e => e.includes('cefr_level "D9"'))).toBe(true);
    expect(errors).toContain('audio_url must start with http://, https:// or /');
    expect(errors).toContain('is_active must be true or false');
    expect(errors).toContain('example_phrases must be a list of phrases');
  });
  it('enforces length limits and the English-letter rule', () => {
    expect(normalizeRecord({ word: '12345' }).errors).toContain('word must contain at least one English letter');
    expect(normalizeRecord({ word: 'a'.repeat(201) }).errors).toContain('word is longer than 200 characters');
    expect(normalizeRecord({ word: 'ok', simple_english_definition: 'x'.repeat(1001) }).errors).toContain('simple_english_definition is longer than 1000 characters');
    expect(normalizeRecord({ word: 'ok', example_phrases: Array.from({ length: 11 }, (_, i) => `Phrase ${i}`) }).errors).toContain('at most 10 example phrases are allowed');
  });
  it('rejects records that are not objects', () => { expect(normalizeRecord('plan').errors).toEqual(['Record must be an object']); });
});

describe('whole-file validation', () => {
  it('keeps the same word with different parts of speech, skips real duplicates, and reports failures', () => {
    const result = validateRecords([
      { word: 'plan', part_of_speech: 'noun' },
      { word: 'plan', part_of_speech: 'verb' },
      { word: 'Plan!', part_of_speech: 'noun' },
      { word: '' },
      { word: 'ok', cefr_level: 'Z1' },
      { word: 'wait', mystery_column: 'x' },
    ]);
    expect(result.summary).toEqual({ total: 6, valid: 3, skipped: 1, failed: 2, ready: false });
    expect(result.skipped[0]?.reason).toContain('duplicate of record 1');
    expect(result.errors.map(e => e.record)).toEqual([4, 5]);
    expect(result.warnings[0]).toContain('mystery_column');
  });
  it('flags a CSV without a word column', () => {
    const { records, headers } = parseCsv('term,topic\nplan,Work\n');
    const result = validateRecords(records, { headers });
    expect(result.errors.some(e => e.errors.includes('The file has no "word" column'))).toBe(true);
  });
  it('refuses oversized imports', () => { expect(() => validateRecords(new Array(5001).fill({ word: 'a' }))).toThrow(); });
});

describe('SQL generation', () => {
  it('defaults to a safe dry run and never overwrites', () => {
    const sql = buildSql([{ word: 'plan' }]);
    expect(sql).toContain("'insert_only'");
    expect(sql).toContain('true\n)');
    expect(buildSql([{ word: 'plan' }], { dryRun: false })).toContain('false\n)');
  });
  it('uses a quoting tag that cannot appear in the data and rejects unknown modes', () => {
    const sql = buildSql([{ word: 'x', topic: '$dh_import$' }]);
    expect(sql).toContain('$dh_import1$');
    expect(() => buildSql([], { mode: 'overwrite' })).toThrow();
  });
});

describe('development sample files', () => {
  it('are small, clearly labeled and valid in both formats', () => {
    const fromJson = validateRecords(parseJson(sample('dictionary-dev-sample.json')));
    const csv = parseCsv(sample('dictionary-dev-sample.csv'));
    const fromCsv = validateRecords(csv.records, csv);
    expect(fromJson.summary.ready).toBe(true);
    expect(fromCsv.summary.ready).toBe(true);
    expect(fromJson.valid).toEqual(fromCsv.valid);
    expect(fromJson.valid.length).toBeLessThan(50);
    expect(fromJson.valid.every(r => r.source === 'development-sample')).toBe(true);
  });
  it('ships an empty template with every supported column', () => {
    expect(parseCsv(sample('dictionary-template.csv')).headers).toContain('example_phrases');
  });
});
