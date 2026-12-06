#!/usr/bin/env node
/**
 * Daily Hour — dictionary import tool (no dependencies, Node 18+).
 *
 *   node scripts/dictionary-import.mjs words.csv                       validate + prepare SQL (insert_only)
 *   node scripts/dictionary-import.mjs words.json --mode update_existing
 *   node scripts/dictionary-import.mjs words.csv --out my-import-folder
 *
 * It never touches the database. It validates the file with the same rules as the database function
 * public.import_dictionary_entries, prints a summary, and writes:
 *   dictionary-import-report.json   full summary (successful / skipped / failed with messages)
 *   dictionary-clean.json           the valid, normalized records
 *   dictionary-import-DRY-RUN.sql   paste in Supabase SQL Editor first: the database validates again and writes nothing
 *   dictionary-import-APPLY.sql     paste after the dry run looks right: this one writes
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const PARTS_OF_SPEECH = ['noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'determiner', 'interjection', 'numeral', 'modal verb', 'auxiliary verb', 'phrasal verb', 'phrase', 'idiom', 'expression', 'other'];
export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export const COLUMNS = ['word', 'part_of_speech', 'simple_english_definition', 'pronunciation', 'cefr_level', 'topic', 'difficulty_level', 'example_phrase', 'example_phrases', 'audio_url', 'image_url', 'source', 'is_active'];
export const MAX_RECORDS = 5000;
export const MODES = ['insert_only', 'update_existing'];

const squash = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const text = value => squash(value) || null;
const URL_RE = /^(https?:\/\/|\/)[^\s]+$/;

/** "Catch  up!" -> "Catch up": collapse spaces and trim punctuation at both ends (same as the database). */
export const cleanWord = value => squash(value).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') || null;
export const normalizedKey = (word, pos) => `${word.toLowerCase()}|${pos ?? ''}`;

/** Parses CSV text (quotes, escaped quotes, line breaks inside quotes, BOM; comma / semicolon / tab separated). */
export function parseCsv(input) {
  const src = String(input ?? '').replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = [',', ';', '\t'].map(d => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], field = '', quoted = false, i = 0;
  while (i < src.length) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i += 2; continue; }
      if (c === '"') { quoted = false; i++; continue; }
      field += c; i++; continue;
    }
    if (c === '"') { quoted = true; i++; continue; }
    if (c === delimiter) { row.push(field); field = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (quoted) throw new Error('The CSV has an opening quote (") that is never closed.');
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const nonEmpty = rows.filter(r => r.some(cell => squash(cell) !== ''));
  if (!nonEmpty.length) return { headers: [], records: [], rowProblems: [] };
  const headers = nonEmpty[0].map(h => squash(h).toLowerCase());
  const rowProblems = [];
  const records = nonEmpty.slice(1).map((cells, n) => {
    const extra = cells.slice(headers.length).filter(c => squash(c) !== '');
    if (extra.length) rowProblems.push({ record: n + 1, message: `row has ${cells.length} columns but the header has ${headers.length}` });
    const object = {};
    headers.forEach((h, idx) => { if (h) object[h] = cells[idx] ?? ''; });
    return object;
  });
  return { headers, records, rowProblems };
}

/** Accepts a JSON array, or an object holding the array under "entries", "words" or "records". */
export function parseJson(input) {
  const data = JSON.parse(String(input ?? '').replace(/^\uFEFF/, ''));
  if (Array.isArray(data)) return data;
  for (const key of ['entries', 'words', 'records']) if (Array.isArray(data?.[key])) return data[key];
  throw new Error('The JSON must be a list of entries, or an object with an "entries", "words" or "records" list.');
}

function parseBoolean(value) {
  if (value === undefined || value === null || squash(value) === '') return { value: undefined };
  if (typeof value === 'boolean') return { value };
  const s = squash(value).toLowerCase();
  if (['true', '1', 'yes'].includes(s)) return { value: true };
  if (['false', '0', 'no'].includes(s)) return { value: false };
  return { error: 'is_active must be true or false' };
}

/** Validates and normalizes ONE record. Returns { record, errors }. Only supplied optional fields are kept. */
export function normalizeRecord(raw) {
  const errors = [];
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { record: null, errors: ['Record must be an object'] };
  const input = {};
  for (const [k, v] of Object.entries(raw)) input[String(k).trim().toLowerCase()] = v;
  const out = {};

  const word = cleanWord(input.word);
  if (!word) errors.push('word is required');
  else if (word.length > 200) errors.push('word is longer than 200 characters');
  else if (!/[A-Za-z]/.test(word)) errors.push('word must contain at least one English letter');
  else out.word = word;

  const pos = squash(String(input.part_of_speech ?? '').toLowerCase().replace(/[_-]+/g, ' '));
  if (pos) {
    if (PARTS_OF_SPEECH.includes(pos)) out.part_of_speech = pos;
    else errors.push(`part_of_speech "${pos}" is not allowed (use: ${PARTS_OF_SPEECH.join(', ')})`);
  }
  const cefr = text(input.cefr_level)?.toUpperCase();
  if (cefr) { if (CEFR_LEVELS.includes(cefr)) out.cefr_level = cefr; else errors.push(`cefr_level "${cefr}" must be one of ${CEFR_LEVELS.join(', ')}`); }

  const limited = (key, max) => {
    const value = text(input[key]);
    if (value === null) return;
    if (value.length > max) errors.push(`${key} is longer than ${max} characters`); else out[key] = value;
  };
  limited('simple_english_definition', 1000); limited('pronunciation', 100); limited('topic', 100); limited('difficulty_level', 50); limited('source', 100);

  for (const key of ['audio_url', 'image_url']) {
    const value = text(input[key]);
    if (value === null) continue;
    if (value.length > 2000 || !URL_RE.test(value)) errors.push(`${key} must start with http://, https:// or /`); else out[key] = value;
  }

  const active = parseBoolean(input.is_active);
  if (active.error) errors.push(active.error); else if (active.value !== undefined) out.is_active = active.value;

  const examples = [];
  const addExample = value => { const e = text(value); if (e && !examples.includes(e)) examples.push(e); };
  if (typeof input.example_phrase === 'string') addExample(input.example_phrase);
  const list = input.example_phrases;
  if (Array.isArray(list)) list.forEach(addExample);
  else if (typeof list === 'string') list.split('|').forEach(addExample);
  else if (list !== undefined && list !== null) errors.push('example_phrases must be a list of phrases');
  if (examples.length > 10) errors.push('at most 10 example phrases are allowed');
  if (examples.some(e => e.length > 500)) errors.push('an example phrase is longer than 500 characters');
  if (examples.length) out.example_phrases = examples;

  return { record: errors.length ? null : out, errors };
}

/**
 * Validates a whole file. Valid records are kept even when others fail; duplicates (same word + part of speech)
 * are skipped, keeping the first one.
 * Returns { summary, valid, skipped, errors, warnings }.
 */
export function validateRecords(records, { rowProblems = [], headers = null } = {}) {
  if (!Array.isArray(records)) throw new Error('Records must be a list');
  if (records.length > MAX_RECORDS) throw new Error(`Import at most ${MAX_RECORDS} records at a time (this file has ${records.length}). Split it into parts.`);
  const valid = [], skipped = [], errors = [], seen = new Map();
  const warnings = [];
  const unknown = new Set();
  const sourceKeys = headers ?? [...new Set(records.flatMap(r => (r && typeof r === 'object' && !Array.isArray(r) ? Object.keys(r) : [])))].map(k => String(k).trim().toLowerCase());
  sourceKeys.forEach(k => { if (k && !COLUMNS.includes(k)) unknown.add(k); });
  if (unknown.size) warnings.push(`Ignored unknown columns: ${[...unknown].join(', ')}`);
  if (headers && !headers.includes('word')) { errors.push({ record: 0, word: null, errors: ['The file has no "word" column'] }); }
  const problemByRecord = new Map(rowProblems.map(p => [p.record, p.message]));

  records.forEach((raw, index) => {
    const number = index + 1;
    const { record, errors: problems } = normalizeRecord(raw);
    if (problemByRecord.has(number)) problems.push(problemByRecord.get(number));
    const word = record?.word ?? (raw && typeof raw === 'object' ? cleanWord(raw.word) : null);
    if (!record || problems.length) { errors.push({ record: number, word, errors: problems }); return; }
    const key = normalizedKey(record.word, record.part_of_speech ?? null);
    if (seen.has(key)) { skipped.push({ record: number, word: record.word, reason: `duplicate of record ${seen.get(key)} in this file` }); return; }
    seen.set(key, number);
    valid.push(record);
  });
  const failedRecords = errors.filter(e => e.record > 0).length;
  const summary = { total: records.length, valid: valid.length, skipped: skipped.length, failed: failedRecords, ready: errors.length === 0 };
  return { summary, valid, skipped, errors, warnings };
}

/** Builds the SQL to paste into the Supabase SQL Editor. */
export function buildSql(valid, { mode = 'insert_only', dryRun = true } = {}) {
  if (!MODES.includes(mode)) throw new Error(`mode must be one of: ${MODES.join(', ')}`);
  const json = JSON.stringify(valid, null, 1);
  let tag = '$dh_import$', n = 0;
  while (json.includes(tag)) tag = `$dh_import${++n}$`;
  return `-- Daily Hour dictionary import (${dryRun ? 'DRY RUN: validates only, writes nothing' : 'APPLY: writes to the dictionary'}), mode = ${mode}, ${valid.length} records.\n` +
    `select public.import_dictionary_entries(\n${tag}${json}${tag}::jsonb,\n '${mode}',\n ${dryRun ? 'true' : 'false'}\n) as import_summary;\n`;
}

export function loadFile(filePath) {
  const content = readFileSync(filePath, 'utf8');
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.json') return { records: parseJson(content), headers: null, rowProblems: [] };
  if (ext === '.csv' || ext === '.tsv' || ext === '.txt') { const { records, headers, rowProblems } = parseCsv(content); return { records, headers, rowProblems }; }
  throw new Error('Use a .csv or .json file.');
}

function printReport(file, mode, result) {
  const { summary, skipped, errors, warnings } = result;
  const line = '-'.repeat(52);
  console.log(`\n${line}\nDictionary import check: ${path.basename(file)}  (mode: ${mode})\n${line}`);
  console.log(`Records in file : ${summary.total}`);
  console.log(`Valid           : ${summary.valid}`);
  console.log(`Skipped         : ${summary.skipped}  (duplicates in the file)`);
  console.log(`Failed          : ${summary.failed}`);
  warnings.forEach(w => console.log(`Warning: ${w}`));
  skipped.slice(0, 20).forEach(s => console.log(`  skipped #${s.record} "${s.word}": ${s.reason}`));
  errors.slice(0, 50).forEach(e => console.log(`  FAILED  #${e.record}${e.word ? ` "${e.word}"` : ''}: ${e.errors.join('; ')}`));
  if (errors.length > 50) console.log(`  ... and ${errors.length - 50} more (see dictionary-import-report.json)`);
  console.log(line);
}

export function main(argv) {
  const args = argv.slice(2);
  const file = args.find(a => !a.startsWith('--'));
  const opt = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
  if (!file || args.includes('--help')) {
    console.log('Usage: node scripts/dictionary-import.mjs <words.csv|words.json> [--mode insert_only|update_existing] [--out folder]');
    return file ? 0 : 1;
  }
  const mode = opt('mode') ?? 'insert_only';
  if (!MODES.includes(mode)) { console.error(`--mode must be one of: ${MODES.join(', ')}`); return 1; }
  let result;
  try {
    const loaded = loadFile(file);
    result = validateRecords(loaded.records, loaded);
  } catch (error) {
    console.error(`Could not read the file: ${error.message}`);
    return 1;
  }
  const out = opt('out') ?? path.join(path.dirname(path.resolve(file)), 'dictionary-import-output');
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'dictionary-import-report.json'), JSON.stringify({ file: path.basename(file), mode, ...result }, null, 2));
  writeFileSync(path.join(out, 'dictionary-clean.json'), JSON.stringify(result.valid, null, 2));
  writeFileSync(path.join(out, 'dictionary-import-DRY-RUN.sql'), buildSql(result.valid, { mode, dryRun: true }));
  writeFileSync(path.join(out, 'dictionary-import-APPLY.sql'), buildSql(result.valid, { mode, dryRun: false }));
  printReport(file, mode, result);
  console.log(`Files written to: ${out}`);
  console.log(result.summary.failed ? 'Fix the FAILED records and run this again. Valid records are already prepared and can be imported now.' : 'Next: paste DRY-RUN.sql in the Supabase SQL Editor, check the summary, then paste APPLY.sql.');
  return result.summary.failed ? 2 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exit(main(process.argv));
