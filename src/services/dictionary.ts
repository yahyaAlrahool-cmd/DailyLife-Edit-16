import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "./errors";
import type { Row } from "./db";

export type DictionaryWord = Row<"dictionary_words">;

/** Shape of one record in the CSV/JSON import file. Only `word` is required; see docs/dictionary-import.md. */
export type DictionaryImportRecord = {
  word: string;
  part_of_speech?: string | null;
  simple_english_definition?: string | null;
  pronunciation?: string | null;
  cefr_level?: string | null;
  topic?: string | null;
  difficulty_level?: string | null;
  example_phrase?: string | null;
  example_phrases?: string[] | null;
  audio_url?: string | null;
  image_url?: string | null;
  source?: string | null;
  is_active?: boolean | null;
};

export type DictionaryFilters = { topic?: string; cefr?: string };

/**
 * Prefix search on the indexed, lower-cased `normalized_word` (LIKE can use the text_pattern_ops index; ILIKE cannot).
 * Only active entries are requested; row-level security also hides inactive entries from learners.
 */
export async function searchDictionary(query: string, limit = 20, filters: DictionaryFilters = {}): Promise<DictionaryWord[]> {
  const q = query.trim().toLowerCase().slice(0, 200).replace(/[%_\\]/g, "");
  let request = supabase.from("dictionary_words").select("*").eq("is_active", true).like("normalized_word", `${q}%`);
  if (filters.topic) request = request.eq("topic", filters.topic.slice(0, 100));
  if (filters.cefr) request = request.eq("cefr_level", filters.cefr.toUpperCase().slice(0, 2));
  return unwrap(
    await request.order("normalized_word").limit(Math.max(1, Math.min(100, limit))),
    "search the dictionary",
  );
}
