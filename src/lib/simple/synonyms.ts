import { logPerfEvent } from "@/lib/simple/perf-logger";

const SIMPLE_WORD_SYNONYMS: Record<string, readonly string[]> = {
  small: ["little", "tiny"],
  short: ["brief", "compact"],
  bright: ["sunny", "light"],
  calm: ["quiet", "peaceful"],
  teacher: ["instructor", "tutor"],
  story: ["tale", "account"],
  room: ["space", "chamber"],
  morning: ["dawn", "early day"],
  notebook: ["journal", "pad"],
  school: ["academy", "class"],
  read: ["look over", "study"],
  listen: ["hear", "pay attention"],
  take: ["grab", "pick up"],
  include: ["add", "cover"],
  smile: ["grin", "beam"],
  kite: ["glider", "flyer"],
  class: ["lesson", "group"],
  window: ["pane", "opening"],
  windows: ["panes", "openings"],
  classmate: ["peer", "schoolmate"],
  friendly: ["kind", "warm"],
  question: ["query", "inquiry"],
  answer: ["reply", "response"],
  share: ["split", "divide"],
  learn: ["study", "pick up"],
  write: ["note", "pen"],
  desk: ["table", "stand"],
  fresh: ["new", "clean"],
  break: ["pause", "rest"],
  ready: ["set", "prepared"],
  simple: ["easy", "plain"],
  clear: ["plain", "obvious"],
  wide: ["broad", "open"],
  friend: ["pal", "buddy"],
  student: ["learner", "pupil"],
  boy: ["kid", "lad"],
  pen: ["marker", "ink pen"],
  town: ["village", "city"],
  name: ["title", "label"],
  table: ["desk", "stand"],
  coffee: ["brew", "espresso"],
  practice: ["drill", "training"],
  for: ["toward", "meant for"],
  they: ["those people", "them"],
  with: ["alongside", "plus"],
  but: ["yet", "however"],
};

const loggedMissingSynonyms = new Set<string>();

export function logMissingSynonymsInDev(word: string): void {
  const clean = word.trim().toLowerCase();
  if (!clean) return;
  logPerfEvent("content:missingSynonyms", `word="${clean}"`);
  if (import.meta.env.DEV && !loggedMissingSynonyms.has(clean)) {
    loggedMissingSynonyms.add(clean);
    console.warn(`[simple-synonyms] Missing synonyms for word: "${clean}"`);
  }
}

export function getLoggedMissingSynonymWords(): readonly string[] {
  return Array.from(loggedMissingSynonyms);
}

export function clearLoggedMissingSynonymsForTest(): void {
  loggedMissingSynonyms.clear();
}

/**
 * Returns up to 3 synonyms for a word (from dataset entry first, then local Simple Mode map).
 */
export function resolveWordSynonyms(
  word: string,
  entrySynonyms?: readonly string[] | null,
): string[] {
  const clean = word.trim().toLowerCase();
  if (!clean) return [];
  const raw =
    entrySynonyms && entrySynonyms.length > 0 ? entrySynonyms : (SIMPLE_WORD_SYNONYMS[clean] ?? []);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (key === clean || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= 3) break;
  }
  return out;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Matches whole-word case-insensitive occurrences (including common simple inflections like -s/-es/-ed/-ing)
 * without matching mid-word substrings (so "pen" does not highlight inside "opens").
 */
export function containsWholeWordOrInflection(sentence: string, word: string): boolean {
  const clean = word.trim().toLowerCase();
  if (!clean) return false;
  const escaped = escapeRegExp(clean);
  const pattern = new RegExp(
    `(?<![A-Za-z0-9])${escaped}(?:s|es|ed|d|ing|er|est|ly)?(?![A-Za-z0-9])`,
    "i",
  );
  return pattern.test(sentence);
}

/**
 * Splits a sentence into [text, isHighlighted] segments for whole-word case-insensitive target highlighting.
 */
export function splitHighlightedWordSegments(
  sentence: string,
  word: string,
): Array<[string, boolean]> {
  const clean = word.trim().toLowerCase();
  if (!clean || !sentence) return [[sentence, false]];
  const escaped = escapeRegExp(clean);
  const regex = new RegExp(
    `(?<![A-Za-z0-9])(${escaped}(?:s|es|ed|d|ing|er|est|ly)?)(?![A-Za-z0-9])`,
    "gi",
  );
  const segments: Array<[string, boolean]> = [];
  let lastIndex = 0;
  for (const match of sentence.matchAll(regex)) {
    const idx = match.index ?? -1;
    if (idx < 0) continue;
    if (idx > lastIndex) {
      segments.push([sentence.slice(lastIndex, idx), false]);
    }
    segments.push([match[0], true]);
    lastIndex = idx + match[0].length;
  }
  if (lastIndex < sentence.length) {
    segments.push([sentence.slice(lastIndex), false]);
  }
  return segments.length > 0 ? segments : [[sentence, false]];
}
