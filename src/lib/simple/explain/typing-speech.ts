export interface TypingMistakeEvent {
  expectedChar: string;
  wrongChar: string;
  word: string;
}

export interface TypingMistakeBreakdown {
  totalErrors: number;
  hasDetailedBreakdown: boolean;
  mistakenChars: Array<{
    expectedChar: string;
    wrongChar: string;
    label: string;
    count: number;
  }>;
  mostMistypedWords: Array<{
    word: string;
    count: number;
  }>;
}

/**
 * Summarizes mistaken keys and most mistyped words whenever typing errors reach >= 3.
 */
export function analyzeTypingMistakes(
  events: readonly TypingMistakeEvent[],
  minErrorThreshold = 3,
): TypingMistakeBreakdown {
  const charCounts = new Map<string, { expectedChar: string; wrongChar: string; count: number }>();
  const wordCounts = new Map<string, number>();

  for (const ev of events) {
    const exp = ev.expectedChar === " " ? "Space" : ev.expectedChar || "?";
    const typed = ev.wrongChar === " " ? "Space" : ev.wrongChar || "?";
    const charKey = `${exp}->${typed}`;
    const existingChar = charCounts.get(charKey);
    if (existingChar) {
      existingChar.count += 1;
    } else {
      charCounts.set(charKey, { expectedChar: exp, wrongChar: typed, count: 1 });
    }

    const cleanWord = ev.word.trim().toLowerCase();
    if (cleanWord) {
      wordCounts.set(cleanWord, (wordCounts.get(cleanWord) ?? 0) + 1);
    }
  }

  const mistakenChars = Array.from(charCounts.values())
    .sort((a, b) => b.count - a.count || a.expectedChar.localeCompare(b.expectedChar))
    .slice(0, 5)
    .map((item) => ({
      ...item,
      label: `${item.expectedChar}→${item.wrongChar}`,
    }));

  const mostMistypedWords = Array.from(wordCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([word, count]) => ({ word, count }));

  return {
    totalErrors: events.length,
    hasDetailedBreakdown: events.length >= minErrorThreshold,
    mistakenChars,
    mostMistypedWords,
  };
}

export interface LowPronunciationAnalysis {
  isLowScore: boolean;
  scorePct: number;
  unrecognisedWords: string[];
  audioText: string;
}

function normalizeSpokenToken(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z']/g, "");
}

/**
 * Plain-code check for pronunciation attempts below threshold (default 80%).
 * Identifies unrecognised/missed words and prepares the exact audio playback text.
 */
export function analyzeLowPronunciation(input: {
  expectedText: string;
  transcript: string;
  scorePct: number;
  threshold?: number;
}): LowPronunciationAnalysis {
  const threshold = input.threshold ?? 80;
  const expectedWords = Array.from(
    new Set(input.expectedText.split(/\s+/).map(normalizeSpokenToken).filter(Boolean)),
  );
  const spokenSet = new Set(
    input.transcript.split(/\s+/).map(normalizeSpokenToken).filter(Boolean),
  );

  const unrecognisedWords = expectedWords.filter((w) => !spokenSet.has(w));
  const isLowScore = input.scorePct < threshold && expectedWords.length > 0;

  return {
    isLowScore,
    scorePct: input.scorePct,
    unrecognisedWords:
      isLowScore && unrecognisedWords.length === 0 ? expectedWords : unrecognisedWords,
    audioText:
      unrecognisedWords.length > 0 && unrecognisedWords.length <= 4
        ? unrecognisedWords.join(", ")
        : input.expectedText,
  };
}
