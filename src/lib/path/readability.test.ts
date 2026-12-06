import { describe, expect, it } from "vitest";
import { checkReadabilityCoverage } from "./readability";

const BASE_KNOWN = [
  "i",
  "you",
  "we",
  "they",
  "he",
  "she",
  "it",
  "be",
  "have",
  "do",
  "go",
  "want",
  "need",
  "like",
  "look",
  "for",
  "a",
  "an",
  "the",
  "to",
  "at",
  "in",
  "on",
  "and",
  "but",
  "with",
  "my",
  "your",
  "not",
  "can",
  "today",
  "morning",
  "water",
  "bread",
  "tea",
  "cup",
  "table",
  "shop",
  "good",
  "hello",
];

describe("checkReadabilityCoverage", () => {
  it("passes texts within 95-98% known-word coverage and handles contractions, inflections, and proper nouns", () => {
    const text =
      "Hello! Today I'm going to the shop with Tariq. I want a cup of tea and fresh bread. We don't need water right now, and she likes looking at the tables.";
    const report = checkReadabilityCoverage({
      text,
      knownWords: BASE_KNOWN,
      stageWords: ["of", "fresh", "right", "now"],
      properNouns: ["Tariq"],
      targetMinPct: 95,
      targetMaxPct: 98,
    });

    expect(report.unknownWords).toEqual([]);
    expect(report.coveragePct).toBeGreaterThanOrEqual(95);
    expect(report.passed).toBe(true);
  });

  it("flags unknown words and fails when coverage drops below 95%", () => {
    const text =
      "Today I want to negotiate an extraordinary constitutional arrangement regarding municipal infrastructure.";
    const report = checkReadabilityCoverage({
      text,
      knownWords: BASE_KNOWN,
      stageWords: [],
      targetMinPct: 95,
      targetMaxPct: 98,
    });

    expect(report.passed).toBe(false);
    expect(report.coveragePct).toBeLessThan(95);
    expect(report.unknownWords).toContain("negotiate");
    expect(report.unknownWords).toContain("infrastructure");
  });
});
