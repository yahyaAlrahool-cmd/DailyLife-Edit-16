export interface TypingEvalResult {
  matchedLength: number;
  isComplete: boolean;
  hadWrongChar: boolean;
  wrongCharIndex: number | null;
}

export function normalizeTypingChar(ch: string): string {
  // Normalize curly apostrophes/quotes to ASCII straight equivalents
  if (ch === "\u2019" || ch === "\u2018" || ch === "`") return "'";
  if (ch === "\u201c" || ch === "\u201d") return '"';
  return ch.toLowerCase();
}

export function stripOptionalEndPunctuation(target: string): string {
  return target.trim().replace(/[.!?]+$/, "");
}

/**
 * Synchronous O(1) prefix matcher for typing practice.
 * - Case-insensitive
 * - Accepts curly or straight apostrophes
 * - Completes whether or not trailing sentence punctuation (. ! ?) is typed
 */
export function evaluateTypingInput(
  targetRaw: string,
  typedRaw: string,
  options?: { lenientPunctuation?: boolean },
): TypingEvalResult {
  const lenient = options?.lenientPunctuation ?? true;
  const target = targetRaw.trim();
  const coreTarget = lenient ? stripOptionalEndPunctuation(target) : target;

  if (!typedRaw) {
    return {
      matchedLength: 0,
      isComplete: false,
      hadWrongChar: false,
      wrongCharIndex: null,
    };
  }

  const maxLen = Math.min(typedRaw.length, target.length);
  let matchedLength = 0;

  for (let i = 0; i < maxLen; i++) {
    const rawA = typedRaw[i]!;
    const rawB = target[i]!;
    const matches = lenient
      ? normalizeTypingChar(rawA) === normalizeTypingChar(rawB)
      : rawA === rawB;
    if (matches) {
      matchedLength += 1;
    } else {
      return {
        matchedLength,
        isComplete: false,
        hadWrongChar: true,
        wrongCharIndex: i,
      };
    }
  }

  if (typedRaw.length > target.length) {
    return {
      matchedLength,
      isComplete: false,
      hadWrongChar: true,
      wrongCharIndex: target.length,
    };
  }

  const isComplete = matchedLength >= coreTarget.length;
  return {
    matchedLength,
    isComplete,
    hadWrongChar: false,
    wrongCharIndex: null,
  };
}

/**
 * Computes WPM and accuracy cleanly from active typing counters.
 */
export function computeTypingMetrics(input: {
  correctChars: number;
  totalKeystrokes: number;
  elapsedMs: number;
}): { accuracyPct: number; wpm: number } {
  const total = Math.max(0, input.totalKeystrokes);
  const correct = Math.max(0, input.correctChars);
  const accuracyPct =
    total === 0 ? 100 : Math.max(0, Math.min(100, Math.round((correct / total) * 100)));
  const minutes = Math.max(0.05, input.elapsedMs / 60_000);
  const wpm = Math.round(correct / 5 / minutes);
  return { accuracyPct, wpm };
}

/**
 * Lightweight phonetic/syllable display splitter in plain code for word practice.
 */
export function splitSyllablesHint(word: string): string {
  const clean = word.trim().toLowerCase();
  if (clean.length <= 4) return clean;
  const chunks = clean.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy](?![aeiouy]))?/gi);
  if (!chunks || chunks.length <= 1) return clean;
  return chunks.join(" · ");
}

/**
 * Plain-code word/speech similarity score (0-100) for STT "Say it" pronunciation check.
 */
export function scoreSpokenWordMatch(expectedWord: string, transcript: string): number {
  const cleanExp = expectedWord.toLowerCase().replace(/[^a-z']/g, "");
  const tokens = transcript
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z']/g, ""))
    .filter(Boolean);
  if (!cleanExp || tokens.length === 0) return 0;
  if (tokens.includes(cleanExp)) return 100;

  let best = 0;
  for (const tok of tokens) {
    const maxLen = Math.max(cleanExp.length, tok.length);
    const dp: number[] = Array.from({ length: tok.length + 1 }, (_, j) => j);
    for (let i = 1; i <= cleanExp.length; i++) {
      let prev = dp[0]!;
      dp[0] = i;
      for (let j = 1; j <= tok.length; j++) {
        const tmp = dp[j]!;
        const cost = cleanExp[i - 1] === tok[j - 1] ? 0 : 1;
        dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + cost);
        prev = tmp;
      }
    }
    const dist = dp[tok.length]!;
    const score = Math.round(((maxLen - dist) / maxLen) * 100);
    if (score > best) best = score;
  }
  return Math.max(0, Math.min(100, best));
}
