export type DictionaryImportRecord = {
  word: string; part_of_speech?: string; simple_english_definition?: string; pronunciation?: string; cefr_level?: string;
  topic?: string; difficulty_level?: string; example_phrases?: string[]; audio_url?: string; image_url?: string; source?: string; is_active?: boolean;
};
export type RecordProblem = { record: number; word: string | null; errors: string[] };
export type ValidationResult = {
  summary: { total: number; valid: number; skipped: number; failed: number; ready: boolean };
  valid: DictionaryImportRecord[];
  skipped: { record: number; word: string; reason: string }[];
  errors: RecordProblem[];
  warnings: string[];
};
export const PARTS_OF_SPEECH: string[];
export const CEFR_LEVELS: string[];
export const COLUMNS: string[];
export const MAX_RECORDS: number;
export const MODES: string[];
export function cleanWord(value: unknown): string | null;
export function normalizedKey(word: string, pos: string | null): string;
export function parseCsv(input: string): { headers: string[]; records: Record<string, string>[]; rowProblems: { record: number; message: string }[] };
export function parseJson(input: string): unknown[];
export function normalizeRecord(raw: unknown): { record: DictionaryImportRecord | null; errors: string[] };
export function validateRecords(records: unknown[], options?: { rowProblems?: { record: number; message: string }[]; headers?: string[] | null }): ValidationResult;
export function buildSql(valid: DictionaryImportRecord[], options?: { mode?: string; dryRun?: boolean }): string;
export function loadFile(filePath: string): { records: unknown[]; headers: string[] | null; rowProblems: { record: number; message: string }[] };
export function main(argv: string[]): number;
