import { describe, expect, it } from "vitest";
import { MOCK_OXFORD_WORDS, MOCK_WORDS_350 } from "@/content/simple/mock/data";
import { findSuggestedWords } from "@/lib/simple/suggested-words";
import { resolveSentenceTimings } from "@/lib/simple/subtitle-timing";
import { evaluateTypingInput, scoreSpokenWordMatch } from "@/lib/simple/typing-matcher";
import {
  buildWordQuizQuestion,
  createMyWordRecord,
  deriveWordStatus,
  filterMyWordsByStatus,
  formatWordSourceTag,
  rateMyWordWithFsrs,
} from "@/lib/simple/word-bank";

describe("Simple Mode Phase 3 engines", () => {
  it("matches suggested words via lemma/suffix rules against 350 and Oxford lists", () => {
    const matches = findSuggestedWords({
      text: "My teachers smiled while reading shorter stories in small rooms.",
      words350: MOCK_WORDS_350,
      oxford: MOCK_OXFORD_WORDS,
    });

    const lemmas = matches.map((m) => m.lemma);
    expect(lemmas).toContain("teacher");
    expect(lemmas).toContain("smile");
    expect(lemmas).toContain("read");
    expect(lemmas).toContain("short");
    expect(lemmas).toContain("story");
    expect(lemmas).toContain("small");
    expect(lemmas).toContain("room");
  });

  it("evaluates typing leniently by default and strictly when lenientPunctuation is false", () => {
    expect(evaluateTypingInput("My teacher reads.", "my teacher reads")).toMatchObject({
      isComplete: true,
      hadWrongChar: false,
    });
    expect(evaluateTypingInput("It’s Sam's kite!", "it's sam’s kite")).toMatchObject({
      isComplete: true,
      hadWrongChar: false,
    });
    expect(evaluateTypingInput("short story", "shart")).toMatchObject({
      isComplete: false,
      hadWrongChar: true,
      wrongCharIndex: 2,
    });
    expect(
      evaluateTypingInput("My teacher reads.", "my", { lenientPunctuation: false }),
    ).toMatchObject({
      isComplete: false,
      hadWrongChar: true,
      wrongCharIndex: 0,
    });
    expect(
      evaluateTypingInput("My teacher reads.", "My teacher reads.", { lenientPunctuation: false }),
    ).toMatchObject({
      isComplete: true,
      hadWrongChar: false,
    });
  });

  it("scores STT pronunciation accurately", () => {
    expect(scoreSpokenWordMatch("teacher", "my teacher")).toBe(100);
    expect(scoreSpokenWordMatch("teacher", "techer")).toBeGreaterThan(70);
    expect(scoreSpokenWordMatch("teacher", "")).toBe(0);
  });

  it("wraps FSRS for My Words, transitions New/Learning/Strong/Due, and filters by status", () => {
    const now = new Date("2026-12-01T10:00:00.000Z");
    const recNew = createMyWordRecord({
      word: "teacher",
      source: {
        stageId: "my-first-day-p1",
        part: 1,
        stepName: "Pick words",
        sentenceText: "My teacher reads a short story to the class.",
      },
      now,
    });

    expect(deriveWordStatus(recNew, now)).toBe("New");
    expect(formatWordSourceTag(recNew.source)).toBe(
      "Found in: Stage my-first-day-p1 · Part 1 · Pick words",
    );

    const recLearning = rateMyWordWithFsrs(recNew, "Easy", now);
    expect(Date.parse(recLearning.fsrsCard.dueAt)).toBeGreaterThan(now.getTime());
    expect(recLearning.fsrsCard.reps).toBe(1);
    expect(deriveWordStatus(recLearning, now)).toBe("Learning");

    const recStrong = {
      ...recNew,
      id: "w-strong",
      fsrsCard: {
        ...recLearning.fsrsCard,
        reps: 3,
        stability: 14,
        dueAt: new Date(now.getTime() + 14 * 86_400_000).toISOString(),
      },
    };
    const recDue = {
      ...recNew,
      id: "w-due",
      fsrsCard: {
        ...recLearning.fsrsCard,
        dueAt: new Date(now.getTime() - 60_000).toISOString(),
      },
    };

    expect(deriveWordStatus(recStrong, now)).toBe("Strong");
    expect(deriveWordStatus(recDue, now)).toBe("Due");

    const list = [recNew, recLearning, recStrong, recDue];
    expect(filterMyWordsByStatus(list, "All", now)).toHaveLength(4);
    expect(filterMyWordsByStatus(list, "New", now).map((w) => w.id)).toEqual([recNew.id]);
    expect(filterMyWordsByStatus(list, "Learning", now).map((w) => w.id)).toEqual([recLearning.id]);
    expect(filterMyWordsByStatus(list, "Strong", now).map((w) => w.id)).toEqual(["w-strong"]);
    expect(filterMyWordsByStatus(list, "Due", now).map((w) => w.id)).toEqual(["w-due"]);
  });

  it("builds deterministic 4-option Word Quiz questions and splits subtitle durations by char count", () => {
    const quiz = buildWordQuizQuestion({
      targetWord: "kite",
      sentence: "The story is about a boy and his red kite.",
      words350: MOCK_WORDS_350,
      oxford: MOCK_OXFORD_WORDS,
      myWords: [],
    });
    expect(quiz.options).toHaveLength(4);
    expect(quiz.options[quiz.correctIndex]?.toLowerCase()).toBe("kite");

    const timed = resolveSentenceTimings(
      [
        { text: "Short line.", startMs: null, endMs: null, newWords: [], arabic: null },
        {
          text: "This is a much longer sentence here.",
          startMs: null,
          endMs: null,
          newWords: [],
          arabic: null,
        },
      ],
      10,
    );
    expect(timed[0]!.resolvedStartMs).toBe(0);
    expect(timed[1]!.resolvedEndMs).toBe(10000);
    expect(timed[1]!.resolvedEndMs - timed[1]!.resolvedStartMs).toBeGreaterThan(
      timed[0]!.resolvedEndMs - timed[0]!.resolvedStartMs,
    );
  });
});
