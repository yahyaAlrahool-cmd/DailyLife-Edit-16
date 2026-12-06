import type { OxfordWord, Word350Entry } from "@/lib/simple/schemas";

export interface SuggestedWordMatch {
  token: string;
  normalized: string;
  lemma: string;
  source: "350" | "Oxford";
  cefr?: string;
  pos: string;
  arMeaning: string | null;
  exampleEn: string | null;
}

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
  went: "go",
  gone: "go",
  took: "take",
  taken: "take",
  wrote: "write",
  written: "write",
  sat: "sit",
  felt: "feel",
  gave: "give",
  given: "give",
  rang: "ring",
  rung: "ring",
  told: "tell",
  said: "say",
  knew: "know",
  known: "know",
  met: "meet",
};

/**
 * Generates candidate base lemmas for an English surface token using plain suffix rules.
 */
export function expandLemmaCandidates(rawWord: string): string[] {
  const w = rawWord.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");
  if (!w) return [];

  const candidates = new Set<string>([w]);
  const irregular = IRREGULAR_LEMMAS[w];
  if (irregular) candidates.add(irregular);

  if (w.endsWith("ies") && w.length > 4) {
    candidates.add(`${w.slice(0, -3)}y`);
  }
  if (w.endsWith("es") && w.length > 3) {
    candidates.add(w.slice(0, -2));
    candidates.add(w.slice(0, -1));
  }
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3) {
    candidates.add(w.slice(0, -1));
  }
  if (w.endsWith("ied") && w.length > 4) {
    candidates.add(`${w.slice(0, -3)}y`);
  }
  if (w.endsWith("ed") && w.length > 3) {
    const stem = w.slice(0, -2);
    candidates.add(stem);
    candidates.add(`${stem}e`);
    if (stem.length > 2 && stem.at(-1) === stem.at(-2)) {
      candidates.add(stem.slice(0, -1));
    }
  }
  if (w.endsWith("ing") && w.length > 4) {
    const stem = w.slice(0, -3);
    candidates.add(stem);
    candidates.add(`${stem}e`);
    if (stem.length > 2 && stem.at(-1) === stem.at(-2)) {
      candidates.add(stem.slice(0, -1));
    }
  }
  if (w.endsWith("ly") && w.length > 4) {
    candidates.add(w.slice(0, -2));
  }
  if (w.endsWith("er") && w.length > 4) {
    candidates.add(w.slice(0, -2));
    candidates.add(w.slice(0, -1));
  }
  if (w.endsWith("est") && w.length > 5) {
    candidates.add(w.slice(0, -3));
    candidates.add(w.slice(0, -2));
  }

  return Array.from(candidates);
}

const STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "of",
  "to",
  "in",
  "on",
  "at",
  "is",
  "my",
  "i",
  "we",
  "he",
  "she",
  "it",
  "his",
  "her",
  "me",
  "us",
]);

export function tokenizeSentenceWords(text: string): Array<{
  raw: string;
  clean: string;
  isWord: boolean;
}> {
  return text.split(/(\s+)/).map((part) => {
    const clean = part.toLowerCase().replace(/^[^a-z']+|[^a-z']+$/gi, "");
    return {
      raw: part,
      clean,
      isWord: /[a-z]/i.test(clean),
    };
  });
}

export function findSuggestedWords(input: {
  text: string;
  words350: readonly Word350Entry[];
  oxford: readonly OxfordWord[];
  alreadyKnownWords?: ReadonlySet<string>;
}): SuggestedWordMatch[] {
  const map350 = new Map<string, Word350Entry>();
  for (const entry of input.words350) {
    const k = entry.word.toLowerCase();
    if (!map350.has(k)) map350.set(k, entry);
  }

  const mapOxford = new Map<string, OxfordWord>();
  for (const entry of input.oxford) {
    const k = entry.word.toLowerCase();
    if (!mapOxford.has(k)) mapOxford.set(k, entry);
  }

  const seenTokens = new Set<string>();
  const matches: SuggestedWordMatch[] = [];

  for (const tok of tokenizeSentenceWords(input.text)) {
    if (!tok.isWord) continue;
    const norm = tok.clean;
    if (norm.length < 3 || STOPWORDS.has(norm)) continue;
    if (seenTokens.has(norm) || input.alreadyKnownWords?.has(norm)) continue;

    const candidates = expandLemmaCandidates(norm);
    let matched: SuggestedWordMatch | null = null;

    for (const cand of candidates) {
      const w350 = map350.get(cand);
      if (w350) {
        matched = {
          token: tok.raw.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, ""),
          normalized: norm,
          lemma: cand,
          source: "350",
          pos: w350.pos,
          arMeaning: w350.arMeaning,
          exampleEn: w350.exampleEn,
        };
        break;
      }
      const ox = mapOxford.get(cand);
      if (ox) {
        matched = {
          token: tok.raw.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, ""),
          normalized: norm,
          lemma: cand,
          source: "Oxford",
          cefr: ox.cefr,
          pos: ox.pos,
          arMeaning: null,
          exampleEn: null,
        };
        break;
      }
    }

    if (matched) {
      seenTokens.add(norm);
      matches.push(matched);
    }
  }

  return matches;
}
