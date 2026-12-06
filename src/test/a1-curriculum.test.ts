import { beforeEach, describe, expect, it } from "vitest";
import { A1_CURRICULUM, a1CurriculumSchema } from "@/content/a1/curriculum";
import {
  A1_STAGE_CONTENTS,
  A1_STAGES,
  getA1EarlierCoreWords,
  validateAllA1Stages,
} from "@/content/a1";
import { A1_STAGE_PLACEMENT_ITEMS, PLACEMENT_STAGE_TAG_BY_ID } from "@/content/a1/placement-bank";
import { finalizeA1PlacementAttempt } from "@/lib/path/a1-placement";
import {
  createInitialPlacementState,
  recordPlacementAnswer,
} from "@/lib/path/placement";
import { buildLevelCatalog } from "@/lib/path-catalog";
import {
  buildCompactLearnerSummary,
  completeStageUnit,
  computeTodaySchedule,
  getLearningPathProfileSummary,
  getLearningPathState,
  getStageById,
  getStages,
  getUnitById,
  resetMockLearningPath,
} from "@/services/learningPath";

beforeEach(() => {
  resetMockLearningPath();
});

describe("A1 Curriculum & Content Validation (A1-1 to A1-8)", () => {
  it("validates A1_CURRICULUM schema with 8 stages, core words, 6 blocks, and 80/60 unlock rules", () => {
    const parsed = a1CurriculumSchema.safeParse(A1_CURRICULUM);
    expect(parsed.success).toBe(true);
    expect(A1_CURRICULUM.stages).toHaveLength(8);
    expect(A1_CURRICULUM.reviewStatus).toBe("draft");

    for (let i = 0; i < A1_CURRICULUM.stages.length; i++) {
      const stage = A1_CURRICULUM.stages[i]!;
      expect(stage.id).toBe(`A1-${i + 1}`);
      expect(stage.stageNumber).toBe(i + 1);
      expect(stage.coreWords.length).toBeGreaterThanOrEqual(14);
      expect(stage.coreWords.length).toBeLessThanOrEqual(18);
      expect(stage.blocks).toHaveLength(6);
      expect(stage.unlockRule.minOverallPct).toBe(80);
      expect(stage.unlockRule.minSkillPct).toBe(60);
      expect(stage.unlockRule.previousStageId).toBe(i === 0 ? null : `A1-${i}`);
    }
  });

  it("validates all 8 A1 stages strictly (Zod, >=95% reading, block slots, >=20% cumulative reuse, <=12-word sentences, zero duplicates)", () => {
    const reports = validateAllA1Stages();
    expect(reports).toHaveLength(8);

    const failingReports = reports
      .filter((r) => !r.result.ok)
      .map((r) => `${r.id}: ${r.result.errors.join(" | ")}`);
    expect(failingReports).toEqual([]);

    for (const report of reports) {
      expect(report.result.ok, `${report.id} must pass validation`).toBe(true);
      expect(report.result.readingCoveragePct).toBeGreaterThanOrEqual(95);
      expect(report.result.storyWordCount).toBeGreaterThanOrEqual(90);
      expect(report.result.storyWordCount).toBeLessThanOrEqual(150);
      expect(report.result.readingWordCount).toBeGreaterThanOrEqual(85);
      expect(report.result.readingWordCount).toBeLessThanOrEqual(130);

      if (report.stageNumber >= 2) {
        const minNeeded = Math.ceil(report.result.earlierWordCount * 0.2);
        expect(report.result.readingWordsReused.length).toBeGreaterThanOrEqual(minNeeded);
        expect(report.result.blockWordsReused.length).toBeGreaterThanOrEqual(minNeeded);
      }
    }

    for (const content of A1_STAGE_CONTENTS) {
      expect(content.reviewStatus).toBe("draft");
      expect(content.arabicHint).toBeNull();
      expect(content.timingSource).toBe("mock-timings until stories pipeline");
      expect(content.writing.arabicHint).toBeNull();
      expect(content.coreWords.every((w) => w.arabicHint === null)).toBe(true);
    }
  });

  it("assembles all 8 stages with 9 logical steps (13 units each) and loads them through learningPath service", () => {
    expect(A1_STAGES).toHaveLength(8);
    expect(getA1EarlierCoreWords(1)).toHaveLength(0);
    expect(getA1EarlierCoreWords(8)).toHaveLength(112);

    const expectedKinds = [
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

    const serviceStages = getStages();
    for (let n = 1; n <= 8; n++) {
      const id = `A1-${n}`;
      const stage = getStageById(id);
      expect(stage).not.toBeNull();
      expect(serviceStages.some((s) => s.id === id)).toBe(true);
      expect(stage!.units).toHaveLength(13);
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

describe("Sequential Unlock Rules, A1 Placement & Skill Profile", () => {
  it("shows 8 A1 tiles, keeps A1-2 locked until A1-1 passes >=80% overall AND >=60% per skill, and keeps A2-B2 locked", () => {
    const initialCatalog = buildLevelCatalog(getLearningPathState(), getStages());
    const a1Level = initialCatalog.find((l) => l.level === "A1")!;
    const a2Level = initialCatalog.find((l) => l.level === "A2")!;
    const b1Level = initialCatalog.find((l) => l.level === "B1")!;
    const b2Level = initialCatalog.find((l) => l.level === "B2")!;

    expect(a1Level.unlocked).toBe(true);
    expect(a1Level.tiles).toHaveLength(8);
    expect(a1Level.tiles[0]!.state).toBe("in_progress");
    for (let i = 1; i < 8; i++) {
      expect(a1Level.tiles[i]!.state).toBe("locked");
    }
    expect(a2Level.unlocked).toBe(false);
    expect(b1Level.unlocked).toBe(false);
    expect(b2Level.unlocked).toBe(false);

    // Overall 90% BUT speaking 50% (<60%) -> A1-2 MUST stay locked
    completeStageUnit("a1-1-t1-reading", 5, 100);
    completeStageUnit("a1-1-t2-listening", 5, 100);
    completeStageUnit("a1-1-t3-grammar-vocab", 5, 100);
    completeStageUnit("a1-1-t4-writing", 5, 100);
    completeStageUnit("a1-1-t5-speaking", 5, 50);

    const afterFailSkill = buildLevelCatalog(getLearningPathState(), getStages())
      .find((l) => l.level === "A1")!;
    expect(afterFailSkill.tiles[1]!.state).toBe("locked");

    // Fix speaking to 70% (overall 94%, min skill 70%) -> A1-2 unlocks, A1-3 stays locked
    completeStageUnit("a1-1-t5-speaking", 5, 70);
    const afterPassA1 = buildLevelCatalog(getLearningPathState(), getStages())
      .find((l) => l.level === "A1")!;
    expect(afterPassA1.tiles[0]!.state).toBe("completed");
    expect(afterPassA1.tiles[1]!.state).toBe("available");
    expect(afterPassA1.tiles[2]!.state).toBe("locked");

    // Passing all stages up through A1-8 unlocks Level A2 preview
    for (let s = 2; s <= 8; s++) {
      const slug = `a1-${s}`;
      completeStageUnit(`${slug}-t1-reading`, 5, 85);
      completeStageUnit(`${slug}-t2-listening`, 5, 85);
      completeStageUnit(`${slug}-t3-grammar-vocab`, 5, 85);
      completeStageUnit(`${slug}-t4-writing`, 5, 85);
      completeStageUnit(`${slug}-t5-speaking`, 5, 85);
    }
    const afterPassAllA1 = buildLevelCatalog(getLearningPathState(), getStages());
    expect(afterPassAllA1.find((l) => l.level === "A2")!.unlocked).toBe(true);
    expect(afterPassAllA1.find((l) => l.level === "B1")!.unlocked).toBe(false);
  });

  it("maps below-A1 to A1-1, mid-A1 checkpoints to A1-1..A1-8, and above-A1 to A2-1 preview", () => {
    // Below A1 (pre-A1) -> A1-1
    let lowState = createInitialPlacementState(4);
    lowState = recordPlacementAnswer(
      lowState,
      {
        id: "pre-1",
        skill: "vocabulary",
        cefrBand: "pre-A1",
        type: "multiple_choice",
        stimulus: "Drink?",
        audioRef: null,
        options: ["water", "bag"],
        answer: "water",
      },
      "bag",
    );
    const lowAttempt = finalizeA1PlacementAttempt(lowState, {});
    expect(lowAttempt.overallStartStage).toBe("A1-1");

    // A1 stages 1..3 mastered, stage 4 missed -> starts at A1-4
    let midState = createInitialPlacementState(10);
    for (const item of A1_STAGE_PLACEMENT_ITEMS.slice(0, 6)) {
      midState = recordPlacementAnswer(midState, item, item.answer);
    }
    const s4Item = A1_STAGE_PLACEMENT_ITEMS[6]!;
    midState = recordPlacementAnswer(
      midState,
      s4Item,
      s4Item.options.find((o) => o !== s4Item.answer)!,
    );
    // Keep overall band at A1 by overriding currentBand/perSkillEstimates realistically
    const midFixed = {
      ...midState,
      currentBand: "A1" as const,
      perSkillEstimates: {
        grammar: {
          band: "A1" as const,
          scorePct: 75,
          confidence: 0.75,
          advisoryOnly: false,
          updatedAt: new Date().toISOString(),
        },
        reading: {
          band: "A1" as const,
          scorePct: 70,
          confidence: 0.5,
          advisoryOnly: false,
          updatedAt: new Date().toISOString(),
        },
      },
    };
    const midAttempt = finalizeA1PlacementAttempt(
      midFixed,
      {},
      "att-mid",
      new Date().toISOString(),
      PLACEMENT_STAGE_TAG_BY_ID,
    );
    expect(midAttempt.overallStartStage).toBe("A1-4");

    // Above A1 -> A2-1 preview
    const highState = {
      ...createInitialPlacementState(4),
      currentBand: "A2" as const,
      perSkillEstimates: {
        reading: {
          band: "A2" as const,
          scorePct: 90,
          confidence: 0.8,
          advisoryOnly: false,
          updatedAt: new Date().toISOString(),
        },
        grammar: {
          band: "A2" as const,
          scorePct: 85,
          confidence: 0.8,
          advisoryOnly: false,
          updatedAt: new Date().toISOString(),
        },
      },
    };
    const highAttempt = finalizeA1PlacementAttempt(highState, {});
    expect(highAttempt.overallStartStage).toBe("A2-1");
  });

  it("tracks per-stage progress, per-skill scores from stage tests, and feeds weakest skill to scheduler", () => {
    // New learner Continue strip starts with first unfinished core unit, never FSRS Review
    const initialSchedule = computeTodaySchedule(getLearningPathState());
    const firstUnit = initialSchedule.todayPlan.find((p) => p.type === "unit");
    expect(firstUnit?.type === "unit" && firstUnit.unit.id).toBe("a1-1-u1-grammar");

    // Record stage test scores with listening weakest (62%)
    completeStageUnit("a1-1-t1-reading", 5, 92);
    completeStageUnit("a1-1-t2-listening", 5, 62);
    completeStageUnit("a1-1-t3-grammar-vocab", 5, 88);
    completeStageUnit("a1-1-t4-writing", 5, 85);
    completeStageUnit("a1-1-t5-speaking", 5, 84);

    const state = getLearningPathState();
    const profile = getLearningPathProfileSummary(state);
    expect(profile.passedStageIds).toEqual(["A1-1"]);
    expect(profile.weakestSkills[0]).toBe("listening");
    expect(profile.perSkillScores.listening?.avgScorePct).toBe(62);
    expect(profile.perSkillScores.reading?.avgScorePct).toBe(92);

    const summary = buildCompactLearnerSummary(state);
    expect(summary.weakSkills[0]).toBe("listening");
    expect(summary.skillLevels.reading).toBe("A2");
    expect(summary.skillLevels.listening).toBe("A1");
  });
});
