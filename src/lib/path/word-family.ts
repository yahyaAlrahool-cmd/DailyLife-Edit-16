export const PHASE_1_AFFIXES = ["-able", "-er", "-ful", "-less"] as const;
export const PHASE_2_AFFIXES = ["un-", "re-", "dis-", "-ness", "-ly", "-ment"] as const;
export const ALL_AFFIXES = [...PHASE_1_AFFIXES, ...PHASE_2_AFFIXES] as const;

export type AffixToken = (typeof ALL_AFFIXES)[number];

export type BuildWordResult =
  | { accepted: true; baseWord: string; affix: AffixToken; derivedWord: string }
  | {
      accepted: false;
      reason: "invalid_input" | "not_in_approved_dictionary";
      candidateForms: string[];
    };

export type DecomposeWordResult =
  | { accepted: true; word: string; baseWord: string; affix: AffixToken }
  | { accepted: false; reason: "not_in_approved_dictionary" | "no_matching_affix" };

function isConsonant(ch: string): boolean {
  return /^[b-df-hj-np-tv-z]$/.test(ch);
}

function isVowel(ch: string): boolean {
  return /^[aeiou]$/.test(ch);
}

function generateCandidateForms(baseRaw: string, affix: AffixToken): string[] {
  const base = baseRaw.trim().toLowerCase();
  if (!base) return [];

  if (affix.endsWith("-")) {
    const prefix = affix.slice(0, -1);
    return [`${prefix}${base}`];
  }

  const suffix = affix.slice(1);
  const candidates = new Set<string>();
  candidates.add(`${base}${suffix}`);

  // Silent -e drop (use + -able -> usable, care + -er -> carer, true + -ly -> truly)
  if (base.endsWith("e") && (suffix === "able" || suffix === "er")) {
    candidates.add(`${base.slice(0, -1)}${suffix}`);
  }
  if (base.endsWith("le") && suffix === "ly") {
    candidates.add(`${base.slice(0, -1)}y`);
  }
  if (base.endsWith("ue") && suffix === "ly") {
    candidates.add(`${base.slice(0, -1)}ly`);
  }

  // Consonant + y -> i (happy + -ness -> happiness, happy + -ly -> happily, beauty + -ful -> beautiful)
  if (base.length >= 2 && base.endsWith("y") && isConsonant(base.charAt(base.length - 2))) {
    candidates.add(`${base.slice(0, -1)}i${suffix}`);
  }

  // CVC doubling for -er / -able (run + -er -> runner, stop + -able -> stoppable)
  if (
    (suffix === "er" || suffix === "able") &&
    base.length >= 3 &&
    isConsonant(base.charAt(base.length - 1)) &&
    !/[wxy]$/.test(base) &&
    isVowel(base.charAt(base.length - 2)) &&
    isConsonant(base.charAt(base.length - 3))
  ) {
    candidates.add(`${base}${base.charAt(base.length - 1)}${suffix}`);
  }

  return [...candidates];
}

/**
 * Builds a derived word from base + affix ONLY if the result exists in approvedDictionary.
 * Never invents or accepts unverified coinages.
 */
export function buildDerivedWord(
  baseWord: string,
  affix: AffixToken,
  approvedDictionary: ReadonlySet<string>,
): BuildWordResult {
  const cleanBase = baseWord.trim().toLowerCase();
  if (!cleanBase || !/^[a-z]+$/.test(cleanBase)) {
    return { accepted: false, reason: "invalid_input", candidateForms: [] };
  }

  const candidates = generateCandidateForms(cleanBase, affix);
  for (const form of candidates) {
    if (approvedDictionary.has(form)) {
      return { accepted: true, baseWord: cleanBase, affix, derivedWord: form };
    }
  }

  return {
    accepted: false,
    reason: "not_in_approved_dictionary",
    candidateForms: candidates,
  };
}

/**
 * Decomposes an approved word back into baseWord + affix, checking that both the derived word
 * and reconstructed base word belong to approvedDictionary.
 */
export function decomposeWord(
  wordRaw: string,
  approvedDictionary: ReadonlySet<string>,
  allowedAffixes: readonly AffixToken[] = ALL_AFFIXES,
): DecomposeWordResult {
  const word = wordRaw.trim().toLowerCase();
  if (!word || !approvedDictionary.has(word)) {
    return { accepted: false, reason: "not_in_approved_dictionary" };
  }

  for (const affix of allowedAffixes) {
    if (affix.endsWith("-")) {
      const prefix = affix.slice(0, -1);
      if (word.startsWith(prefix) && word.length > prefix.length + 1) {
        const base = word.slice(prefix.length);
        if (approvedDictionary.has(base)) {
          return { accepted: true, word, baseWord: base, affix };
        }
      }
      continue;
    }

    const suffix = affix.slice(1);
    if (!word.endsWith(suffix) || word.length <= suffix.length + 1) continue;
    const stem = word.slice(0, -suffix.length);

    const possibleBases = [stem, `${stem}e`];
    if (stem.endsWith("i")) possibleBases.push(`${stem.slice(0, -1)}y`);
    if (stem.length >= 2 && stem.charAt(stem.length - 1) === stem.charAt(stem.length - 2)) {
      possibleBases.push(stem.slice(0, -1));
    }
    if (suffix === "ly" && word.endsWith("bly")) {
      possibleBases.push(`${word.slice(0, -1)}e`);
    }

    for (const base of possibleBases) {
      if (approvedDictionary.has(base)) {
        return { accepted: true, word, baseWord: base, affix };
      }
    }
  }

  return { accepted: false, reason: "no_matching_affix" };
}
