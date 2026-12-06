import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MOCK_CATALOG,
  MOCK_GRAMMAR_RULES,
  MOCK_OXFORD_WORDS,
  MOCK_STORY_PARTS,
  MOCK_WEEKLY_PLAN,
  MOCK_WORDS_350,
} from "@/content/simple/mock/data";
import { loadValidatedJson, resetSimpleDataCache } from "@/lib/simple/data";
import {
  catalogFileSchema,
  grammarRulesFileSchema,
  oxfordLevelsFileSchema,
  storyPartSchema,
  weeklyPlanFileSchema,
  words350FileSchema,
} from "@/lib/simple/schemas";

afterEach(() => {
  resetSimpleDataCache();
  vi.unstubAllGlobals();
});

describe("Simple Mode Zod schemas and mock fallback", () => {
  it("validates all built-in mock content and keeps Arabic null when unverified", () => {
    expect(words350FileSchema.parse(MOCK_WORDS_350)).toHaveLength(20);
    expect(oxfordLevelsFileSchema.parse(MOCK_OXFORD_WORDS).length).toBeGreaterThanOrEqual(20);
    expect(grammarRulesFileSchema.parse(MOCK_GRAMMAR_RULES)).toHaveLength(17);
    expect(weeklyPlanFileSchema.parse(MOCK_WEEKLY_PLAN).days).toHaveLength(28);
    expect(catalogFileSchema.parse(MOCK_CATALOG).length).toBeGreaterThanOrEqual(5);

    for (const part of MOCK_STORY_PARTS) {
      const parsed = storyPartSchema.parse(part);
      expect(parsed.sentences).toHaveLength(13);
      expect(parsed.pages).toHaveLength(5);
      expect(parsed.pages.filter((p) => p.imageUrl !== null)).toHaveLength(2);
      expect(parsed.writingQuestions).toHaveLength(3);
    }

    // No invented Arabic in mock
    expect(MOCK_WORDS_350.every((w) => w.arMeaning === null && w.exampleAr === null)).toBe(true);
    expect(MOCK_GRAMMAR_RULES.every((r) => r.titleAr === null)).toBe(true);
  });

  it("preserves duplicate words in words-350 mock list without silent deduplication", () => {
    const includes = MOCK_WORDS_350.filter((w) => w.word === "include");
    const takes = MOCK_WORDS_350.filter((w) => w.word === "take");
    expect(includes.length).toBeGreaterThan(1);
    expect(takes.length).toBeGreaterThan(1);
  });

  it("falls back gracefully to mock data when fetched JSON is invalid or missing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        headers: { get: () => "application/json" },
        json: async () => ({ invalid: "payload" }),
      })),
    );

    const res = await loadValidatedJson(
      "test-words",
      "/data/words-350.json",
      words350FileSchema,
      MOCK_WORDS_350,
    );
    expect(res.isMock).toBe(true);
    expect(res.data).toEqual(MOCK_WORDS_350);
  });
});
