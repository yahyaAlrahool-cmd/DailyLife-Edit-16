import { describe, expect, it } from "vitest";
import { evaluateShadowingAttempt } from "./shadowing";

describe("shadowing comparison engine", () => {
  it("passes exact or near-exact speech recognition transcript with word diffs", () => {
    const res = evaluateShadowingAttempt({
      targetSentence: "I am looking for a small cup of tea.",
      spokenTranscript: "I am looking for a small cup of tea",
      attemptNumber: 1,
      maxAttempts: 3,
      passThresholdPct: 75,
    });

    expect(res.passed).toBe(true);
    expect(res.similarityPct).toBe(100);
    expect(res.attemptsRemaining).toBe(2);
    expect(res.wordDiffs.every((d) => d.status === "matched")).toBe(true);
  });

  it("identifies missing/substituted words, enforces pass threshold, and tracks attempts up to N", () => {
    const res = evaluateShadowingAttempt({
      targetSentence: "Can I have some warm bread please?",
      spokenTranscript: "Can I have bread",
      attemptNumber: 3,
      maxAttempts: 3,
      passThresholdPct: 75,
    });

    expect(res.passed).toBe(false);
    expect(res.similarityPct).toBeLessThan(75);
    expect(res.attemptsRemaining).toBe(0);
    expect(res.wordDiffs.some((d) => d.status === "missing")).toBe(true);
  });
});
