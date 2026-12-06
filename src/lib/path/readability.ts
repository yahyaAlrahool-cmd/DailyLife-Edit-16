const IRREGULAR_LEMMAS: Record<string, string> = {
  am: "be",
  is: "be",
  are: "be",
  was: "be",
  were: "be",
  been: "be",
  has: "have",
  had: "have",
  does: "do",
  did: "do",
  done: "do",
  goes: "go",
  went: "go",
  gone: "go",
  comes: "come",
  came: "come",
  sees: "see",
  saw: "see",
  seen: "see",
  buys: "buy",
  bought: "buy",
  takes: "take",
  took: "take",
  taken: "take",
  makes: "make",
  made: "make",
  gets: "get",
  got: "get",
  says: "say",
  said: "say",
  eats: "eat",
  ate: "eat",
  eaten: "eat",
  drinks: "drink",
  drank: "drink",
  children: "child",
  men: "man",
  women: "woman",
  people: "person",
};

const CONTRACTION_EXPANSIONS: Record<string, readonly string[]> = {
  "i'm": ["i", "be"],
  "you're": ["you", "be"],
  "he's": ["he", "be"],
  "she's": ["she", "be"],
  "it's": ["it", "be"],
  "we're": ["we", "be"],
  "they're": ["they", "be"],
  "isn't": ["be", "not"],
  "aren't": ["be", "not"],
  "don't": ["do", "not"],
  "doesn't": ["do", "not"],
  "didn't": ["do", "not"],
  "can't": ["can", "not"],
  "won't": ["will", "not"],
  "i'd": ["i", "would"],
  "i'll": ["i", "will"],
  "i've": ["i", "have"],
  "let's": ["let", "us"],
};

export function lemmatizeToken(rawWord: string): string {
  const clean = rawWord.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");
  if (!clean) return "";
  const irr = IRREGULAR_LEMMAS[clean];
  if (irr) return irr;
  if (clean.length > 4 && clean.endsWith("ies")) return `${clean.slice(0, -3)}y`;
  if (clean.length > 4 && clean.endsWith("ied")) return `${clean.slice(0, -3)}y`;
  if (clean.length > 4 && clean.endsWith("es") && /(?:sh|ch|x|z|s)es$/.test(clean)) {
    return clean.slice(0, -2);
  }
  if (clean.length > 3 && clean.endsWith("s") && !clean.endsWith("ss")) {
    return clean.slice(0, -1);
  }
  if (clean.length >= 5 && clean.endsWith("ing")) {
    const stem = clean.slice(0, -3);
    if (stem.length >= 2 && stem.charAt(stem.length - 1) === stem.charAt(stem.length - 2)) {
      return stem.slice(0, -1);
    }
    return stem;
  }
  if (clean.length > 4 && clean.endsWith("ed")) {
    const stem = clean.slice(0, -2);
    if (stem.length >= 2 && stem.charAt(stem.length - 1) === stem.charAt(stem.length - 2)) {
      return stem.slice(0, -1);
    }
    return stem;
  }
  return clean;
}

export function tokenizeForReadability(text: string): string[] {
  const rawTokens = text
    .replace(/[“”"]/g, " ")
    .replace(/[’]/g, "'")
    .split(/\s+/)
    .map((t) => t.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, ""))
    .filter(Boolean);

  const out: string[] = [];
  for (const tok of rawTokens) {
    const lower = tok.toLowerCase();
    if (/^\d+$/.test(lower)) continue; // numbers do not penalize vocabulary coverage
    const expanded = CONTRACTION_EXPANSIONS[lower];
    if (expanded) {
      out.push(...expanded);
    } else if (lower.includes("-")) {
      out.push(...lower.split("-").filter(Boolean));
    } else {
      out.push(tok);
    }
  }
  return out;
}

export type ReadabilityReport = {
  totalTokens: number;
  knownCount: number;
  coveragePct: number;
  targetMinPct: number;
  targetMaxPct: number;
  passed: boolean;
  unknownWords: string[];
  tokens: string[];
};

function matchesWordSet(token: string, knownSet: ReadonlySet<string>): boolean {
  const lower = token.toLowerCase();
  if (knownSet.has(lower)) return true;
  const lemma = lemmatizeToken(lower);
  if (knownSet.has(lemma)) return true;
  // Also allow silent-e stems like "make" for "making"
  if (lower.endsWith("ing") && knownSet.has(`${lower.slice(0, -3)}e`)) return true;
  if (lower.endsWith("ed") && knownSet.has(`${lower.slice(0, -1)}`)) return true;
  return false;
}

/**
 * Checks whether a reading text stays within the 95-98% known-word sweet spot.
 * Proper nouns (capitalized non-sentence-initial words, or listed properNouns) count as known.
 */
export function checkReadabilityCoverage(input: {
  text: string;
  knownWords: readonly string[];
  stageWords: readonly string[];
  properNouns?: readonly string[];
  targetMinPct?: number;
  targetMaxPct?: number;
}): ReadabilityReport {
  const targetMinPct = input.targetMinPct ?? 95;
  const targetMaxPct = input.targetMaxPct ?? 98;

  const knownSet = new Set<string>();
  for (const w of [...input.knownWords, ...input.stageWords, ...(input.properNouns ?? [])]) {
    const n = w.toLowerCase().trim();
    if (!n) continue;
    knownSet.add(n);
    knownSet.add(lemmatizeToken(n));
  }

  // Detect mid-sentence capitalized proper nouns
  const detectedProper = new Set<string>((input.properNouns ?? []).map((p) => p.toLowerCase()));
  const sentenceChunks = input.text.split(/(?<=[.!?])\s+/);
  for (const chunk of sentenceChunks) {
    const words = chunk.split(/\s+/);
    for (let i = 1; i < words.length; i++) {
      const clean = (words[i] ?? "").replace(/[^A-Za-z]/g, "");
      if (clean.length > 1 && /^[A-Z][a-z]+$/.test(clean) && !knownSet.has(clean.toLowerCase())) {
        detectedProper.add(clean.toLowerCase());
      }
    }
  }

  const tokens = tokenizeForReadability(input.text);
  if (tokens.length === 0) {
    return {
      totalTokens: 0,
      knownCount: 0,
      coveragePct: 0,
      targetMinPct,
      targetMaxPct,
      passed: false,
      unknownWords: [],
      tokens: [],
    };
  }

  let knownCount = 0;
  const unknownSet = new Set<string>();

  for (const tok of tokens) {
    const lower = tok.toLowerCase().replace(/^'+|'+$/g, "");
    if (!lower) continue;
    if (detectedProper.has(lower) || matchesWordSet(lower, knownSet)) {
      knownCount += 1;
    } else {
      unknownSet.add(lower);
    }
  }

  const coveragePct = Number(((knownCount / tokens.length) * 100).toFixed(1));
  const passed = coveragePct >= targetMinPct && coveragePct <= 100;

  return {
    totalTokens: tokens.length,
    knownCount,
    coveragePct,
    targetMinPct,
    targetMaxPct,
    passed,
    unknownWords: [...unknownSet],
    tokens: tokens.map((t) => t.toLowerCase()),
  };
}
