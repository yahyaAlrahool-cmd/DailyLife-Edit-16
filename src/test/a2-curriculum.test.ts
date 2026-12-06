import { beforeEach, describe, expect, it } from "vitest";
import { A2_CURRICULUM, a2CurriculumSchema } from "@/content/a2/curriculum";
import {
  A2_STAGE_CONTENTS,
  A2_STAGES,
  ALL_A1_CORE_WORDS,
  getA2EarlierCoreWords,
  validateAllA2Stages,
} from "@/content/a2";
import {
  A2_PLACEMENT_STAGE_TAG_BY_ID,
  A2_STAGE_PLACEMENT_ITEMS,
} from "@/content/a2/placement-bank";
import { finalizeA2PlacementAttempt } from "@/lib/path/a2-placement";
import {
  computePromptCounts,
  extractReviewItems,
  getAllReviewableStageContents,
  runItemAutoChecks,
} from "@/lib/path/content-review";
import { createInitialPlacementState, recordPlacementAnswer } from "@/lib/path/placement";
import { buildLevelCatalog } from "@/lib/path-catalog";
import {
  completeStageUnit,
  getLearningPathState,
  getStageById,
  getStages,
  getUnitById,
  resetMockLearningPath,
  savePlacementAttempt,
} from "@/services/learningPath";

beforeEach(() => {
  resetMockLearningPath();
});

describe("A2 Curriculum & Content Validation (A2-1 to A2-8)", () => {
  it("validates A2_CURRICULUM schema with 8 stages, matching coreWords, word_family on A2-6, and 80/60 rules", () => {
    const parsed = a2CurriculumSchema.safeParse(A2_CURRICULUM);
    expect(parsed.success).toBe(true);
    expect(A2_CURRICULUM.stages).toHaveLength(8);
    expect(A2_CURRICULUM.reviewStatus).toBe("draft");

    for (let i = 0; i < A2_CURRICULUM.stages.length; i++) {
      const stage = A2_CURRICULUM.stages[i]!;
      const content = A2_STAGE_CONTENTS[i]!;
      expect(stage.id).toBe(`A2-${i + 1}`);
      expect(stage.stageNumber).toBe(i + 1);
      expect(stage.coreWords.length).toBeGreaterThanOrEqual(16);
      expect(stage.coreWords.length).toBeLessThanOrEqual(18);
      expect(content.coreWords.map((w) => w.word)).toEqual(stage.coreWords);
      expect(stage.blocks).toHaveLength(6);
      expect(stage.wordFamilyEnabled).toBe(stage.id === "A2-6");
      expect(stage.unlockRule.minOverallPct).toBe(80);
      expect(stage.unlockRule.minSkillPct).toBe(60);
      expect(stage.unlockRule.previousStageId).toBe(i === 0 ? "A1-8" : `A2-${i}`);
    }
  });

  it("validates all 8 A2 stages strictly (Zod, >=95% reading, block slots, >=20% cumulative reuse, <=12-word sentences, zero duplicates)", () => {
    const reports = validateAllA2Stages();
    expect(reports).toHaveLength(8);

    const failingReports = reports
      .filter((r) => !r.result.ok)
      .map((r) => `${r.id}: ${r.result.errors.join(" | ")}`);
    expect(failingReports).toEqual([]);

    for (const report of reports) {
      expect(report.result.ok, `${report.id} must pass validation`).toBe(true);
      expect(report.result.readingCoveragePct).toBeGreaterThanOrEqual(95);
      expect(report.result.storyWordCount).toBeGreaterThanOrEqual(90);
      expect(report.result.storyWordCount).toBeLessThanOrEqual(155);
      expect(report.result.readingWordCount).toBeGreaterThanOrEqual(85);
      expect(report.result.readingWordCount).toBeLessThanOrEqual(135);

      const minNeeded = Math.ceil(report.result.earlierWordCount * 0.2);
      expect(report.result.readingWordsReused.length).toBeGreaterThanOrEqual(minNeeded);
      expect(report.result.blockWordsReused.length).toBeGreaterThanOrEqual(minNeeded);
    }

    for (const content of A2_STAGE_CONTENTS) {
      expect(content.reviewStatus).toBe("draft");
      expect(content.arabicHint).toBeNull();
      expect(content.timingSource).toBe("mock-timings until stories pipeline");
      expect(content.writing.arabicHint).toBeNull();
      expect(content.coreWords.every((w) => w.arabicHint === null)).toBe(true);
    }
  });

  it("passes all content-review auto-checks across all 32 stages (A1-1..B2-8) with zero cross-stage duplicates", () => {
    const allStages = getAllReviewableStageContents();
    expect(allStages.map((s) => s.id)).toEqual([
      "A1-1",
      "A1-2",
      "A1-3",
      "A1-4",
      "A1-5",
      "A1-6",
      "A1-7",
      "A1-8",
      "A2-1",
      "A2-2",
      "A2-3",
      "A2-4",
      "A2-5",
      "A2-6",
      "A2-7",
      "A2-8",
      "B1-1",
      "B1-2",
      "B1-3",
      "B1-4",
      "B1-5",
      "B1-6",
      "B1-7",
      "B1-8",
      "B2-1",
      "B2-2",
      "B2-3",
      "B2-4",
      "B2-5",
      "B2-6",
      "B2-7",
      "B2-8",
    ]);

    const items = extractReviewItems(allStages);
    const counts = computePromptCounts(items);
    const failures = items
      .map((item) => ({ item, checks: runItemAutoChecks(item, items, counts) }))
      .filter((entry) => !entry.checks.allPassed)
      .map(
        (entry) =>
          `${entry.item.itemKey} (${entry.item.prompt}): ${JSON.stringify(entry.checks)}`,
      );
    expect(failures).toEqual([]);
  });

  it("assembles all 8 A2 stages (13 units standard, 14 units on A2-6 with word_family) and serves them via learningPath", () => {
    expect(A2_STAGES).toHaveLength(8);
    expect(ALL_A1_CORE_WORDS.length).toBeGreaterThanOrEqual(112);
    expect(getA2EarlierCoreWords(1)).toHaveLength(ALL_A1_CORE_WORDS.length);
    expect(getA2EarlierCoreWords(8).length).toBeGreaterThan(ALL_A1_CORE_WORDS.length + 100);

    const standardKinds = [
      "grammar_rule",
      "personal_words",
      "listening_guided",
      "shadowing",
      "listening_final",
      "blocks",
      "reading",
      "writing",
      "stage_test_reading",
      "stage_test_listening",
      "stage_test_grammar_vocab",
      "stage_test_writing",
      "stage_test_speaking",
    ];
    const wfKinds = [
      "grammar_rule",
      "personal_words",
      "listening_guided",
      "shadowing",
      "listening_final",
      "blocks",
      "reading",
      "writing",
      "word_family",
      "stage_test_reading",
      "stage_test_listening",
      "stage_test_grammar_vocab",
      "stage_test_writing",
      "stage_test_speaking",
    ];

    const serviceStages = getStages();
    for (let n = 1; n <= 8; n++) {
      const id = `A2-${n}`;
      const stage = getStageById(id);
      expect(stage).not.toBeNull();
      expect(serviceStages.some((s) => s.id === id)).toBe(true);

      const expectedKinds = n === 6 ? wfKinds : standardKinds;
      expect(stage!.wordFamilyEnabled).toBe(n === 6);
      expect(stage!.units.map((u) => u.kind)).toEqual(expectedKinds);

      for (const unit of stage!.units) {
        const lookup = getUnitById(unit.id);
        expect(lookup?.stage.id).toBe(id);
        expect(lookup?.unit.id).toBe(unit.id);

        if (unit.payload.kind.startsWith("stage_test_")) {
          const payload = unit.payload as {
            questions: unknown[];
            retakeQuestions: unknown[];
          };
          expect(payload.questions.length).toBeGreaterThanOrEqual(5);
          expect(payload.retakeQuestions.length).toBeGreaterThanOrEqual(5);
        }
      }
    }
  });
});

describe("A2 Sequential Unlock Rules, B1 Transition & Extended Placement", () => {
  it("shows all 8 A2 tiles, unlocks sequentially (80/60), and unlocks B1-1 after A2-8 while B2 stays locked", () => {
    // Pass all A1 stages to unlock A2-1
    for (let s = 1; s <= 8; s++) {
      const slug = `a1-${s}`;
      completeStageUnit(`${slug}-t1-reading`, 5, 85);
      completeStageUnit(`${slug}-t2-listening`, 5, 85);
      completeStageUnit(`${slug}-t3-grammar-vocab`, 5, 85);
      completeStageUnit(`${slug}-t4-writing`, 5, 85);
      completeStageUnit(`${slug}-t5-speaking`, 5, 85);
    }

    const cat1 = buildLevelCatalog(getLearningPathState(), getStages());
    const a2Start = cat1.find((l) => l.level === "A2")!;
    expect(a2Start.unlocked).toBe(true);
    expect(a2Start.tiles).toHaveLength(8);
    expect(a2Start.tiles[0]!.state).toBe("available");
    expect(a2Start.tiles[0]!.shortTitle).toBe("Past Simple (regular)");
    for (let i = 1; i < 8; i++) {
      expect(a2Start.tiles[i]!.state).toBe("locked");
    }

    // Fail A2-1 due to one skill at 55% (<60%) even though avg is 89%
    completeStageUnit("a2-1-t1-reading", 5, 95);
    completeStageUnit("a2-1-t2-listening", 5, 100);
    completeStageUnit("a2-1-t3-grammar-vocab", 5, 95);
    completeStageUnit("a2-1-t4-writing", 5, 100);
    completeStageUnit("a2-1-t5-speaking", 5, 55);

    const a2AfterFail = buildLevelCatalog(getLearningPathState(), getStages()).find(
      (l) => l.level === "A2",
    )!;
    expect(a2AfterFail.tiles[1]!.state).toBe("locked");

    // Pass A2-1 cleanly -> A2-2 unlocks, A2-3 stays locked
    completeStageUnit("a2-1-t5-speaking", 5, 75);
    const a2AfterPass1 = buildLevelCatalog(getLearningPathState(), getStages()).find(
      (l) => l.level === "A2",
    )!;
    expect(a2AfterPass1.tiles[0]!.state).toBe("completed");
    expect(a2AfterPass1.tiles[1]!.state).toBe("available");
    expect(a2AfterPass1.tiles[2]!.state).toBe("locked");

    // Pass A2-2..A2-8 -> all 8 A2 tiles completed, B1-1 unlocks, B2 remains locked
    for (let s = 2; s <= 8; s++) {
      const slug = `a2-${s}`;
      completeStageUnit(`${slug}-t1-reading`, 5, 86);
      completeStageUnit(`${slug}-t2-listening`, 5, 86);
      completeStageUnit(`${slug}-t3-grammar-vocab`, 5, 86);
      completeStageUnit(`${slug}-t4-writing`, 5, 86);
      completeStageUnit(`${slug}-t5-speaking`, 5, 86);
    }

    const finalCatalog = buildLevelCatalog(getLearningPathState(), getStages());
    const finalA2 = finalCatalog.find((l) => l.level === "A2")!;
    expect(finalA2.tiles.every((t) => t.state === "completed")).toBe(true);
    expect(finalCatalog.find((l) => l.level === "B1")!.unlocked).toBe(true);
    expect(finalCatalog.find((l) => l.level === "B1")!.tiles[0]!.state).toBe("available");
    expect(finalCatalog.find((l) => l.level === "B2")!.unlocked).toBe(false);
  });

  it("maps placement across A1-1..A2-8 and B1-1, unlocking B1 when placed at B1-1 while keeping B2 locked", () => {
    // Mid-A2: A2-1..A2-3 mastered cleanly, A2-4 missed -> maps to A2-4
    let a2State = createInitialPlacementState(10);
    for (const item of A2_STAGE_PLACEMENT_ITEMS.slice(0, 6)) {
      a2State = recordPlacementAnswer(a2State, item, item.answer);
    }
    const a2s4Item = A2_STAGE_PLACEMENT_ITEMS[6]!;
    a2State = recordPlacementAnswer(
      a2State,
      a2s4Item,
      a2s4Item.options.find((o) => o !== a2s4Item.answer)!,
    );
    const a2Fixed = {
      ...a2State,
      currentBand: "A2" as const,
      perSkillEstimates: {
        reading: {
          band: "A2" as const,
          scorePct: 80,
          confidence: 0.75,
          advisoryOnly: false,
          updatedAt: new Date().toISOString(),
        },
        grammar: {
          band: "A2" as const,
          scorePct: 75,
          confidence: 0.75,
          advisoryOnly: false,
          updatedAt: new Date().toISOString(),
        },
      },
    };
    const midA2Attempt = finalizeA2PlacementAttempt(
      a2Fixed,
      {},
      "att-a2-4",
      new Date().toISOString(),
      A2_PLACEMENT_STAGE_TAG_BY_ID,
    );
    expect(midA2Attempt.overallStartStage).toBe("A2-4");

    // Above A2 (B1) -> overallStartStage = B1-1, B1/B2 tabs stay locked previews
    const b1Fixed = {
      ...createInitialPlacementState(6),
      currentBand: "B1" as const,
      perSkillEstimates: {
        reading: {
          band: "B1" as const,
          scorePct: 90,
          confidence: 0.8,
          advisoryOnly: false,
          updatedAt: new Date().toISOString(),
        },
        grammar: {
          band: "B1" as const,
          scorePct: 85,
          confidence: 0.8,
          advisoryOnly: false,
          updatedAt: new Date().toISOString(),
        },
      },
    };
    const b1Attempt = finalizeA2PlacementAttempt(b1Fixed, {}, "att-b1");
    expect(b1Attempt.overallStartStage).toBe("B1-1");

    const saved = savePlacementAttempt(b1Attempt);
    expect(saved.activeStageId).toBe("B1-1");
    const cat = buildLevelCatalog(saved, getStages());
    expect(cat.find((l) => l.level === "A2")!.unlocked).toBe(true);
    expect(cat.find((l) => l.level === "B1")!.unlocked).toBe(true);
    expect(cat.find((l) => l.level === "B2")!.unlocked).toBe(false);
  });
});
