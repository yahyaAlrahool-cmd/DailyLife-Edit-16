export type ShadowWordDiff = {
  expected: string | null;
  spoken: string | null;
  status: "matched" | "substituted" | "missing" | "extra";
};

export type ShadowingEvaluation = {
  targetNormalized: string[];
  spokenNormalized: string[];
  matchedCount: number;
  similarityPct: number;
  passed: boolean;
  attemptNumber: number;
  attemptsRemaining: number;
  wordDiffs: ShadowWordDiff[];
};

export function normalizeShadowWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^a-z0-9'\s]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
}

/**
 * Aligns spoken STT transcript against target sentence using DP edit distance over word tokens.
 */
export function evaluateShadowingAttempt(input: {
  targetSentence: string;
  spokenTranscript: string;
  attemptNumber: number;
  maxAttempts?: number;
  passThresholdPct?: number;
}): ShadowingEvaluation {
  const maxAttempts = input.maxAttempts ?? 3;
  const passThresholdPct = input.passThresholdPct ?? 75;
  const target = normalizeShadowWords(input.targetSentence);
  const spoken = normalizeShadowWords(input.spokenTranscript);

  const m = target.length;
  const n = spoken.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));

  for (let i = 0; i <= m; i++) {
    const row = dp[i];
    if (row) row[0] = i;
  }
  for (let j = 0; j <= n; j++) {
    const row = dp[0];
    if (row) row[j] = j;
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const same = target[i - 1] === spoken[j - 1];
      const cost = same ? 0 : 1;
      const del = (dp[i - 1]?.[j] ?? 0) + 1;
      const ins = (dp[i]?.[j - 1] ?? 0) + 1;
      const sub = (dp[i - 1]?.[j - 1] ?? 0) + cost;
      const row = dp[i];
      if (row) row[j] = Math.min(del, ins, sub);
    }
  }

  const diffsRev: ShadowWordDiff[] = [];
  let i = m;
  let j = n;
  let matchedCount = 0;

  while (i > 0 || j > 0) {
    const cur = dp[i]?.[j] ?? 0;
    const tWord = i > 0 ? (target[i - 1] ?? null) : null;
    const sWord = j > 0 ? (spoken[j - 1] ?? null) : null;

    if (i > 0 && j > 0 && tWord === sWord && cur === (dp[i - 1]?.[j - 1] ?? -1)) {
      diffsRev.push({ expected: tWord, spoken: sWord, status: "matched" });
      matchedCount += 1;
      i -= 1;
      j -= 1;
    } else if (i > 0 && j > 0 && cur === (dp[i - 1]?.[j - 1] ?? -1) + 1) {
      diffsRev.push({ expected: tWord, spoken: sWord, status: "substituted" });
      i -= 1;
      j -= 1;
    } else if (i > 0 && cur === (dp[i - 1]?.[j] ?? -1) + 1) {
      diffsRev.push({ expected: tWord, spoken: null, status: "missing" });
      i -= 1;
    } else {
      diffsRev.push({ expected: null, spoken: sWord, status: "extra" });
      j -= 1;
    }
  }

  const denom = Math.max(1, m);
  const editDist = dp[m]?.[n] ?? denom;
  const rawPct = Math.max(0, Math.round(((denom - editDist) / denom) * 100));
  const similarityPct = m === 0 ? 0 : rawPct;

  const clampedAttempt = Math.max(1, Math.min(maxAttempts, input.attemptNumber));
  return {
    targetNormalized: target,
    spokenNormalized: spoken,
    matchedCount,
    similarityPct,
    passed: similarityPct >= passThresholdPct,
    attemptNumber: clampedAttempt,
    attemptsRemaining: Math.max(0, maxAttempts - clampedAttempt),
    wordDiffs: diffsRev.reverse(),
  };
}
