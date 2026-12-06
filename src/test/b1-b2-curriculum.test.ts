import { beforeEach, describe, expect, it } from "vitest";
import { B1_CURRICULUM, b1CurriculumSchema } from "@/content/b1/curriculum";
import { B2_CURRICULUM, b2CurriculumSchema } from "@/content/b2/curriculum";
import {
  B1_STAGE_CONTENTS,
  B1_STAGES,
  getB1EarlierCoreWords,
  validateAllB1Stages,
} from "@/content/b1";
import {
  B2_STAGE_CONTENTS,
  B2_STAGES,
  getB2EarlierCoreWords,
  validateAllB2Stages,
} from "@/content/b2";
import {
  B_EXTENDED_PLACEMENT_BANK,
  B_PLACEMENT_STAGE_TAG_BY_ID,
} from "@/content/b2/placement-bank";
import { B1_STAGE_PLACEMENT_ITEMS } from "@/content/b1/placement-bank";
import { finalizeBPlacementAttempt } from "@/lib/path/b-placement";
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

describe("B1 & B2 Curriculum & Content Validation (B1-1..B2-8)", () => {
  it("validates B1_CURRICULUM and B2_CURRICULUM schemas, word counts, and unlock rules", () => {
    expect(b1CurriculumSchema.safeParse(B1_CURRICULUM).success).toBe(true);
    expect(b2CurriculumSchema.safeParse(B2_CURRICULUM).success).toBe(true);
    expect(B1_CURRICULUM.stages).toHaveLength(8);
    expect(B2_CURRICULUM.stages).toHaveLength(8);
    expect(B1_CURRICULUM.reviewStatus).toBe("draft");
    expect(B2_CURRICULUM.reviewStatus).toBe("draft");

    for (let i = 0; i < B1_CURRICULUM.stages.length; i++) {
      const stage = B1_CURRICULUM.stages[i]!;
      const content = B1_STAGE_CONTENTS[i]!;
      expect(stage.id).toBe(`B1-${i + 1}`);
      expect(stage.stageNumber).toBe(i + 1);
      expect(stage.coreWords.length).toBeGreaterThanOrEqual(16);
      expect(stage.coreWords.length).toBeLessThanOrEqual(18);
      expect(content.coreWords.map((w) => w.word)).toEqual(stage.coreWords);
      expect(stage.blocks).toHaveLength(6);
      expect(stage.wordFamilyEnabled).toBe(stage.id === "B1-7");
      expect(stage.unlockRule.minOverallPct).toBe(80);
      expect(stage.unlockRule.minSkillPct).toBe(60);
      expect(stage.unlockRule.previousStageId).toBe(i === 0 ? "A2-8" : `B1-${i}`);
    }

    for (let i = 0; i < B2_CURRICULUM.stages.length; i++) {
      const stage = B2_CURRICULUM.stages[i]!;
      const content = B2_STAGE_CONTENTS[i]!;
      expect(stage.id).toBe(`B2-${i + 1}`);
      expect(stage.stageNumber).toBe(i + 1);
      expect(stage.coreWords.length).toBeGreaterThanOrEqual(16);
      expect(stage.coreWords.length).toBeLessThanOrEqual(18);
      expect(content.coreWords.map((w) => w.word)).toEqual(stage.coreWords);
      expect(stage.blocks).toHaveLength(6);
      expect(stage.wordFamilyEnabled).toBe(false);
      expect(stage.unlockRule.minOverallPct).toBe(80);
      expect(stage.unlockRule.minSkillPct).toBe(60);
      expect(stage.unlockRule.previousStageId).toBe(i === 0 ? "B1-8" : `B2-${i}`);
    }
  });

  it("validates all 8 B1 stages strictly (>=95% coverage, >=20% reuse, <=12-word sentences, B1-7 word families)", () => {
    const reports = validateAllB1Stages();
    expect(reports).toHaveLength(8);

    const failingReports = reports
      .filter((r) => !r.result.ok)
      .map((r) => `${r.id}: ${r.result.errors.join(" | ")}`);
    expect(failingReports).toEqual([]);

    for (const report of reports) {
      expect(report.result.ok, `${report.id} must pass validation`).toBe(true);
      expect(report.result.readingCoveragePct).toBeGreaterThanOrEqual(95);
      const minNeeded = Math.ceil(report.result.earlierWordCount * 0.2);
      expect(report.result.readingWordsReused.length).toBeGreaterThanOrEqual(minNeeded);
      expect(report.result.blockWordsReused.length).toBeGreaterThanOrEqual(minNeeded);
    }

    for (const content of B1_STAGE_CONTENTS) {
      expect(content.reviewStatus).toBe("draft");
      expect(content.arabicHint).toBeNull();
      expect(content.timingSource).toBe("mock-timings until stories pipeline");
      expect(content.writing.arabicHint).toBeNull();
      expect(content.coreWords.every((w) => w.arabicHint === null)).toBe(true);
    }
  });

  it("validates all 8 B2 stages strictly (>=95% coverage, >=20% reuse, <=12-word sentences)", () => {
    const reports = validateAllB2Stages();
    expect(reports).toHaveLength(8);

    const failingReports = reports
      .filter((r) => !r.result.ok)
      .map((r) => `${r.id}: ${r.result.errors.join(" | ")}`);
    expect(failingReports).toEqual([]);

    for (const report of reports) {
      expect(report.result.ok, `${report.id} must pass validation`).toBe(true);
      expect(report.result.readingCoveragePct).toBeGreaterThanOrEqual(95);
      const minNeeded = Math.ceil(report.result.earlierWordCount * 0.2);
      expect(report.result.readingWordsReused.length).toBeGreaterThanOrEqual(minNeeded);
      expect(report.result.blockWordsReused.length).toBeGreaterThanOrEqual(minNeeded);
    }

    for (const content of B2_STAGE_CONTENTS) {
      expect(content.reviewStatus).toBe("draft");
      expect(content.arabicHint).toBeNull();
      expect(content.timingSource).toBe("mock-timings until stories pipeline");
      expect(content.writing.arabicHint).toBeNull();
      expect(content.coreWords.every((w) => w.arabicHint === null)).toBe(true);
    }
  });

  it("passes all content-review checks across all 32 stages (A1-1..B2-8) with zero duplicate prompts", () => {
    const allStages = getAllReviewableStageContents();
    expect(allStages).toHaveLength(32);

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

  it("assembles all 16 B1/B2 stages with 9 units (word_family on B1-7) and exposes all 32 stages in learningPath", () => {
    expect(B1_STAGES).toHaveLength(8);
    expect(B2_STAGES).toHaveLength(8);
    expect(getB1EarlierCoreWords(1).length).toBeGreaterThanOrEqual(240);
    expect(getB2EarlierCoreWords(1).length).toBeGreaterThan(getB1EarlierCoreWords(1).length + 100);

    const allStages = getStages();
    expect(allStages).toHaveLength(32);

    for (let n = 1; n <= 8; n++) {
      const b1 = getStageById(`B1-${n}`);
      const b2 = getStageById(`B2-${n}`);
      expect(b1).not.toBeNull();
      expect(b2).not.toBeNull();
      expect(b1!.wordFamilyEnabled).toBe(n === 7);
      expect(b2!.wordFamilyEnabled).toBe(false);
      expect(b1!.units).toHaveLength(n === 7 ? 14 : 13);
      expect(b2!.units).toHaveLength(13);

      for (const u of [...b1!.units, ...b2!.units]) {
        const lookup = getUnitById(u.id);
        expect(lookup?.unit.id).toBe(u.id);
        if (u.payload.kind.startsWith("stage_test_")) {
          const payload = u.payload as { questions: unknown[]; retakeQuestions: unknown[] };
          expect(payload.questions.length).toBeGreaterThanOrEqual(5);
          expect(payload.retakeQuestions.length).toBeGreaterThanOrEqual(5);
        }
      }
    }
  });
});

describe("B1 & B2 Sequential Unlock Rules & Full A1-1..B2-8 Placement Mapping", () => {
  it("unlocks B1-1 only after passing A2-8, and unlocks B2-1 only after passing B1-8", () => {
    for (const prefix of ["a1", "a2"]) {
      for (let s = 1; s <= 8; s++) {
        const slug = `${prefix}-${s}`;
        completeStageUnit(`${slug}-t1-reading`, 5, 86);
        completeStageUnit(`${slug}-t2-listening`, 5, 86);
        completeStageUnit(`${slug}-t3-grammar-vocab`, 5, 86);
        completeStageUnit(`${slug}-t4-writing`, 5, 86);
        completeStageUnit(`${slug}-t5-speaking`, 5, 86);
      }
    }

    const catAtB1 = buildLevelCatalog(getLearningPathState(), getStages());
    const b1 = catAtB1.find((l) => l.level === "B1")!;
    const b2Locked = catAtB1.find((l) => l.level === "B2")!;
    expect(b1.unlocked).toBe(true);
    expect(b1.tiles).toHaveLength(8);
    expect(b1.tiles[0]!.state).toBe("available");
    expect(b1.tiles[1]!.state).toBe("locked");
    expect(b2Locked.unlocked).toBe(false);

    // Complete B1-1..B1-8 cleanly
    for (let s = 1; s <= 8; s++) {
      const slug = `b1-${s}`;
      completeStageUnit(`${slug}-t1-reading`, 5, 88);
      completeStageUnit(`${slug}-t2-listening`, 5, 88);
      completeStageUnit(`${slug}-t3-grammar-vocab`, 5, 88);
      completeStageUnit(`${slug}-t4-writing`, 5, 88);
      completeStageUnit(`${slug}-t5-speaking`, 5, 88);
    }

    const catAtB2 = buildLevelCatalog(getLearningPathState(), getStages());
    const b2 = catAtB2.find((l) => l.level === "B2")!;
    expect(b2.unlocked).toBe(true);
    expect(b2.tiles).toHaveLength(8);
    expect(b2.tiles[0]!.state).toBe("available");
    expect(b2.tiles[1]!.state).toBe("locked");
  });

  it("maps placement across pre-A1 -> A1-1, B1-1..B2-8, and B2+ -> B2-8 with 'beyond this course' note", () => {
    expect(B_EXTENDED_PLACEMENT_BANK.length).toBeGreaterThanOrEqual(45);

    // Below A1 (pre-A1) -> A1-1
    const preA1State = {
      ...createInitialPlacementState(6),
      currentBand: "pre-A1" as const,
      perSkillEstimates: {
        reading: {
          band: "pre-A1" as const,
          scorePct: 30,
          confidence: 0.7,
          advisoryOnly: false,
          updatedAt: new Date().toISOString(),
        },
      },
    };
    const preA1Attempt = finalizeBPlacementAttempt(
      preA1State,
      {},
      "att-pre-a1",
      new Date().toISOString(),
      B_PLACEMENT_STAGE_TAG_BY_ID,
    );
    expect(preA1Attempt.overallStartStage).toBe("A1-1");

    // Mid-B1: B1-1..B1-3 mastered, B1-4 missed -> B1-4
    let b1State = createInitialPlacementState(10);
    for (const item of B1_STAGE_PLACEMENT_ITEMS.slice(0, 6)) {
      b1State = recordPlacementAnswer(b1State, item, item.answer);
    }
    const b1s4 = B1_STAGE_PLACEMENT_ITEMS[6]!;
    b1State = recordPlacementAnswer(
      b1State,
      b1s4,
      b1s4.options.find((o) => o !== b1s4.answer)!,
    );
    const b1Fixed = {
      ...b1State,
      currentBand: "B1" as const,
      perSkillEstimates: {
        reading: {
          band: "B1" as const,
          scorePct: 82,
          confidence: 0.78,
          advisoryOnly: false,
          updatedAt: new Date().toISOString(),
        },
        grammar: {
          band: "B1" as const,
          scorePct: 78,
          confidence: 0.78,
          advisoryOnly: false,
          updatedAt: new Date().toISOString(),
        },
      },
    };
    const b1Attempt = finalizeBPlacementAttempt(
      b1Fixed,
      {},
      "att-b1-4",
      new Date().toISOString(),
      B_PLACEMENT_STAGE_TAG_BY_ID,
    );
    expect(b1Attempt.overallStartStage).toBe("B1-4");
    const savedB1 = savePlacementAttempt(b1Attempt);
    expect(savedB1.activeStageId).toBe("B1-4");
    const catB1 = buildLevelCatalog(savedB1, getStages());
    expect(catB1.find((l) => l.level === "B1")!.unlocked).toBe(true);
    expect(catB1.find((l) => l.level === "B2")!.unlocked).toBe(false);

    // Above B2 (B2+) -> B2-8 with "beyond this course" note
    const beyondState = {
      ...createInitialPlacementState(6),
      currentBand: "B2+" as const,
      perSkillEstimates: {
        reading: {
          band: "B2+" as const,
          scorePct: 96,
          confidence: 0.85,
          advisoryOnly: false,
          updatedAt: new Date().toISOString(),
        },
        grammar: {
          band: "B2+" as const,
          scorePct: 95,
          confidence: 0.85,
          advisoryOnly: false,
          updatedAt: new Date().toISOString(),
        },
      },
    };
    const beyondAttempt = finalizeBPlacementAttempt(
      beyondState,
      {},
      "att-beyond",
      new Date().toISOString(),
      B_PLACEMENT_STAGE_TAG_BY_ID,
    );
    expect(beyondAttempt.overallStartStage).toBe("B2-8");
    expect(
      beyondAttempt.advisoryNotes.some((n) => n.toLowerCase().includes("beyond this course")),
    ).toBe(true);
  });
});
