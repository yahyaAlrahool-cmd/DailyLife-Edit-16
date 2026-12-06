import { MOCK_STORY_PARTS } from "@/content/simple/mock/stories";
import type { StoryPart } from "@/lib/simple/schemas";

export interface LocalDictionaryEntry {
  id: string;
  word: string;
  normalizedWord: string;
  partOfSpeech: string | null;
  simpleEnglishDefinition: string;
  pronunciation: string | null;
  cefrLevel: string | null;
  topic: string | null;
  difficultyLevel: string | null;
  examplePhrases: string[];
  source: "local dictionary";
}

export interface LocalDictionaryFilters {
  topic?: string;
  cefr?: string;
}

export interface OnlineDictionaryMeaning {
  partOfSpeech: string;
  definitions: Array<{
    definition: string;
    example: string | null;
  }>;
}

export interface OnlineDictionaryEntry {
  word: string;
  normalizedWord: string;
  phonetic: string | null;
  meanings: OnlineDictionaryMeaning[];
  examples: string[];
  source: "online dictionary";
  cachedAt: string;
}

export type OnlineDictionaryLookupResult =
  | {
      status: "found";
      source: "online dictionary";
      fromCache: boolean;
      entry: OnlineDictionaryEntry;
    }
  | {
      status: "not_found";
      source: "online dictionary";
      fromCache: false;
      entry: null;
      message: string;
    }
  | {
      status: "offline";
      source: "online dictionary";
      fromCache: false;
      entry: null;
      message: string;
    }
  | {
      status: "error";
      source: "online dictionary";
      fromCache: false;
      entry: null;
      message: string;
    };

export const ONLINE_DICTIONARY_CACHE_KEY = "dh-online-dictionary-v1";
const FREE_DICTIONARY_ENDPOINT = "https://api.dictionaryapi.dev/api/v2/entries/en";

/**
 * Ported from src/integrations/supabase/mockClient.ts (normalizeWordText).
 */
export function normalizeDictionaryWord(text: string): string {
  return text
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
    .toLowerCase();
}

interface RawPortedDictionarySample {
  word: string;
  part_of_speech: string;
  simple_english_definition: string;
  topic: string;
  example_phrases: string[];
}

/**
 * Ported from data/dictionary/dictionary-dev-sample.json & seedDictionary().
 */
const PORTED_DICTIONARY_SAMPLE: readonly RawPortedDictionarySample[] = [
  {
    word: "grab",
    part_of_speech: "verb",
    simple_english_definition: "To take something quickly.",
    topic: "Daily life",
    example_phrases: ["Let's grab a coffee before the meeting."],
  },
  {
    word: "wait",
    part_of_speech: "verb",
    simple_english_definition: "To stay in one place until something happens.",
    topic: "Daily life",
    example_phrases: ["I'm waiting for the next train."],
  },
  {
    word: "plan",
    part_of_speech: "noun",
    simple_english_definition: "A list of things you want to do.",
    topic: "Daily life",
    example_phrases: ["What's the plan for today?"],
  },
  {
    word: "plan",
    part_of_speech: "verb",
    simple_english_definition: "To decide what you will do and how you will do it.",
    topic: "Daily life",
    example_phrases: ["We plan to travel in the summer."],
  },
  {
    word: "catch up",
    part_of_speech: "phrasal verb",
    simple_english_definition: "To talk with someone about recent news.",
    topic: "Daily life",
    example_phrases: ["We should catch up this week."],
  },
  {
    word: "meet",
    part_of_speech: "verb",
    simple_english_definition: "To see and talk to someone, often at a planned time.",
    topic: "Daily life",
    example_phrases: ["I will meet my friend at the station."],
  },
  {
    word: "coffee",
    part_of_speech: "noun",
    simple_english_definition: "A hot drink made from roasted beans.",
    topic: "Food and drink",
    example_phrases: ["I usually drink coffee in the morning."],
  },
  {
    word: "schedule",
    part_of_speech: "noun",
    simple_english_definition: "A plan that shows when things will happen.",
    topic: "Work",
    example_phrases: ["My schedule is busy this week."],
  },
  {
    word: "appointment",
    part_of_speech: "noun",
    simple_english_definition: "A planned time to meet someone, for example a doctor.",
    topic: "Daily life",
    example_phrases: ["I have a dentist appointment at ten."],
  },
  {
    word: "improve",
    part_of_speech: "verb",
    simple_english_definition: "To become better, or to make something better.",
    topic: "Learning",
    example_phrases: ["I want to improve my English.", "She worked hard to improve her speaking."],
  },
  {
    word: "borrow",
    part_of_speech: "verb",
    simple_english_definition: "To take something from someone and give it back later.",
    topic: "Daily life",
    example_phrases: ["Can I borrow your pen?"],
  },
  {
    word: "crowded",
    part_of_speech: "adjective",
    simple_english_definition: "Full of people.",
    topic: "Travel",
    example_phrases: ["The train was very crowded this morning."],
  },
];

export const LOCAL_DICTIONARY_ENTRIES: readonly LocalDictionaryEntry[] =
  PORTED_DICTIONARY_SAMPLE.map((item, idx) => ({
    id: `local-dict-${idx + 1}`,
    word: item.word,
    normalizedWord: normalizeDictionaryWord(item.word),
    partOfSpeech: item.part_of_speech,
    simpleEnglishDefinition: item.simple_english_definition,
    pronunciation: null,
    cefrLevel: "A2",
    topic: item.topic,
    difficultyLevel: "beginner",
    examplePhrases: item.example_phrases,
    source: "local dictionary",
  }));

/**
 * Exact lookup in the ported local dictionary (returns all POS senses for a word).
 */
export function lookupLocalDictionary(word: string): LocalDictionaryEntry[] {
  const norm = normalizeDictionaryWord(word);
  if (!norm) return [];
  return LOCAL_DICTIONARY_ENTRIES.filter((entry) => entry.normalizedWord === norm);
}

/**
 * Ported prefix search from src/services/dictionary.ts (searchDictionary).
 */
export function searchLocalDictionary(
  query: string,
  limit = 20,
  filters: LocalDictionaryFilters = {},
): LocalDictionaryEntry[] {
  const q = normalizeDictionaryWord(query).slice(0, 200);
  const clampedLimit = Math.max(1, Math.min(100, limit));
  const topicFilter = filters.topic?.trim().slice(0, 100);
  const cefrFilter = filters.cefr?.trim().toUpperCase().slice(0, 2);

  return LOCAL_DICTIONARY_ENTRIES.filter((entry) => {
    if (q && !entry.normalizedWord.startsWith(q)) return false;
    if (topicFilter && entry.topic !== topicFilter) return false;
    if (cefrFilter && (entry.cefrLevel ?? "").toUpperCase() !== cefrFilter) return false;
    return true;
  })
    .slice()
    .sort((a, b) => a.normalizedWord.localeCompare(b.normalizedWord))
    .slice(0, clampedLimit);
}

function escapeWordRegex(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Finds example sentences from loaded story parts containing the target word.
 */
export function findStoryExampleSentences(
  word: string,
  stories: readonly StoryPart[] = MOCK_STORY_PARTS,
  limit = 4,
): string[] {
  const norm = normalizeDictionaryWord(word);
  if (!norm) return [];
  const matcher = new RegExp(`\\b${escapeWordRegex(norm)}\\b`, "i");
  const seen = new Set<string>();
  const matches: string[] = [];

  for (const part of stories) {
    for (const s of part.sentences) {
      const text = s.text.trim();
      if (!text || seen.has(text)) continue;
      if (matcher.test(text)) {
        seen.add(text);
        matches.push(text);
        if (matches.length >= limit) return matches;
      }
    }
  }
  return matches;
}

function resolveStorage(storage?: Pick<Storage, "getItem" | "setItem"> | null) {
  if (storage !== undefined) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readOnlineCacheMap(
  storage?: Pick<Storage, "getItem" | "setItem"> | null,
): Record<string, OnlineDictionaryEntry> {
  const store = resolveStorage(storage);
  if (!store) return {};
  try {
    const raw = store.getItem(ONLINE_DICTIONARY_CACHE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, OnlineDictionaryEntry>;
  } catch {
    return {};
  }
}

function writeOnlineCacheEntry(
  entry: OnlineDictionaryEntry,
  storage?: Pick<Storage, "getItem" | "setItem"> | null,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    const existing = readOnlineCacheMap(store);
    const next = {
      ...existing,
      [entry.normalizedWord]: entry,
    };
    store.setItem(ONLINE_DICTIONARY_CACHE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota / disabled storage errors
  }
}

export function getCachedOnlineDictionaryEntry(
  word: string,
  storage?: Pick<Storage, "getItem" | "setItem"> | null,
): OnlineDictionaryEntry | null {
  const norm = normalizeDictionaryWord(word);
  if (!norm) return null;
  const cache = readOnlineCacheMap(storage);
  const found = cache[norm];
  if (!found || !Array.isArray(found.meanings) || found.meanings.length === 0) {
    return null;
  }
  return found;
}

interface FreeDictRawResponseItem {
  word?: unknown;
  phonetic?: unknown;
  phonetics?: unknown;
  meanings?: unknown;
}

function parseFreeDictionaryPayload(
  payload: unknown,
  fallbackWord: string,
): OnlineDictionaryEntry | null {
  if (!Array.isArray(payload) || payload.length === 0) return null;
  const first = payload[0] as FreeDictRawResponseItem | null;
  if (!first || typeof first !== "object") return null;

  const resolvedWord =
    typeof first.word === "string" && first.word.trim() ? first.word.trim() : fallbackWord.trim();
  const normalizedWord = normalizeDictionaryWord(fallbackWord || resolvedWord);

  let phonetic: string | null =
    typeof first.phonetic === "string" && first.phonetic.trim() ? first.phonetic.trim() : null;
  if (!phonetic && Array.isArray(first.phonetics)) {
    for (const p of first.phonetics) {
      if (
        p &&
        typeof p === "object" &&
        "text" in p &&
        typeof p.text === "string" &&
        p.text.trim()
      ) {
        phonetic = p.text.trim();
        break;
      }
    }
  }

  const meanings: OnlineDictionaryMeaning[] = [];
  const examples: string[] = [];
  const seenExamples = new Set<string>();

  if (Array.isArray(first.meanings)) {
    for (const m of first.meanings) {
      if (!m || typeof m !== "object") continue;
      const pos =
        "partOfSpeech" in m && typeof m.partOfSpeech === "string" && m.partOfSpeech.trim()
          ? m.partOfSpeech.trim()
          : "word";
      const rawDefs = "definitions" in m && Array.isArray(m.definitions) ? m.definitions : [];
      const defs: OnlineDictionaryMeaning["definitions"] = [];
      for (const d of rawDefs) {
        if (!d || typeof d !== "object") continue;
        const definitionText =
          "definition" in d && typeof d.definition === "string" ? d.definition.trim() : "";
        if (!definitionText) continue;
        const exampleText =
          "example" in d && typeof d.example === "string" && d.example.trim()
            ? d.example.trim()
            : null;
        if (exampleText && !seenExamples.has(exampleText) && examples.length < 4) {
          seenExamples.add(exampleText);
          examples.push(exampleText);
        }
        defs.push({ definition: definitionText, example: exampleText });
        if (defs.length >= 2) break;
      }
      if (defs.length > 0) {
        meanings.push({ partOfSpeech: pos, definitions: defs });
      }
      if (meanings.length >= 3) break;
    }
  }

  if (meanings.length === 0) return null;

  return {
    word: resolvedWord,
    normalizedWord,
    phonetic,
    meanings,
    examples,
    source: "online dictionary",
    cachedAt: new Date().toISOString(),
  };
}

export async function lookupOnlineDictionary(
  word: string,
  options?: {
    fetchImpl?: typeof fetch;
    storage?: Pick<Storage, "getItem" | "setItem"> | null;
    isOnline?: boolean;
  },
): Promise<OnlineDictionaryLookupResult> {
  const norm = normalizeDictionaryWord(word);
  if (!norm) {
    return {
      status: "not_found",
      source: "online dictionary",
      fromCache: false,
      entry: null,
      message: "No entry found in the online dictionary.",
    };
  }

  const cached = getCachedOnlineDictionaryEntry(norm, options?.storage);
  if (cached) {
    return {
      status: "found",
      source: "online dictionary",
      fromCache: true,
      entry: cached,
    };
  }

  const onlineFlag =
    options?.isOnline ?? (typeof navigator !== "undefined" ? navigator.onLine : true);
  if (!onlineFlag) {
    return {
      status: "offline",
      source: "online dictionary",
      fromCache: false,
      entry: null,
      message: "You are offline. Connect to look up new definitions online.",
    };
  }

  const fetchFn =
    options?.fetchImpl ?? (typeof fetch === "function" ? fetch.bind(globalThis) : undefined);
  if (!fetchFn) {
    return {
      status: "error",
      source: "online dictionary",
      fromCache: false,
      entry: null,
      message: "Online lookup is unavailable in this environment.",
    };
  }

  try {
    const res = await fetchFn(`${FREE_DICTIONARY_ENDPOINT}/${encodeURIComponent(norm)}`, {
      headers: { Accept: "application/json" },
    });

    if (res.status === 404) {
      return {
        status: "not_found",
        source: "online dictionary",
        fromCache: false,
        entry: null,
        message: `No online dictionary entry found for "${word.trim()}".`,
      };
    }

    if (!res.ok) {
      return {
        status: "error",
        source: "online dictionary",
        fromCache: false,
        entry: null,
        message: "Could not reach the online dictionary right now.",
      };
    }

    const payload: unknown = await res.json();
    const entry = parseFreeDictionaryPayload(payload, word);
    if (!entry) {
      return {
        status: "not_found",
        source: "online dictionary",
        fromCache: false,
        entry: null,
        message: `No online dictionary entry found for "${word.trim()}".`,
      };
    }

    writeOnlineCacheEntry(entry, options?.storage);
    return {
      status: "found",
      source: "online dictionary",
      fromCache: false,
      entry,
    };
  } catch (err) {
    const stillOnline =
      options?.isOnline ?? (typeof navigator !== "undefined" ? navigator.onLine : true);
    if (!stillOnline || err instanceof TypeError) {
      return {
        status: "offline",
        source: "online dictionary",
        fromCache: false,
        entry: null,
        message: "Offline or network unreachable. Try again when connected.",
      };
    }
    return {
      status: "error",
      source: "online dictionary",
      fromCache: false,
      entry: null,
      message: "Could not load online dictionary definition.",
    };
  }
}
