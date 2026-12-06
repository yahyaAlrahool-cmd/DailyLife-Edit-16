import { describe, expect, it } from "vitest";
import { scheduleLearningDay } from "./scheduler";
import type { StageUnit } from "@/services/learningPath.schemas";

function makeUnit(
  id: string,
  opts: {
    orderIndex?: number;
    estimatedMin?: number;
    prereqs?: string[];
    completed?: boolean;
    skillFocus?: StageUnit["skillFocus"];
    priorityBucket?: StageUnit["priorityBucket"];
  } = {},
): StageUnit {
  return {
    id,
    stageId: "A1-1",
    orderIndex: opts.orderIndex ?? 0,
    prerequisiteUnitIds: opts.prereqs ?? [],
    kind: "fsrs_review",
    priorityBucket: opts.priorityBucket ?? "core_stage",
    skillFocus: opts.skillFocus ?? "grammar",
    title: `Unit ${id}`,
    estimatedMin: opts.estimatedMin ?? 10,
    completed: opts.completed ?? false,
    payload: {
      kind: "fsrs_review",
      itemTypes: ["word"],
      targetCount: 5,
    },
  };
}

function buildCoreStageUnits(count = 8, eachMin = 10): StageUnit[] {
  const units: StageUnit[] = [];
  for (let i = 0; i < count; i++) {
    units.push(
      makeUnit(`core-${i + 1}`, {
        orderIndex: i,
        estimatedMin: eachMin,
        prereqs: i === 0 ? [] : [`core-${i}`],
        priorityBucket: "core_stage",
      }),
    );
  }
  return units;
}

describe("scheduleLearningDay", () => {
  it("respects small 30-min budget: due reviews first, at most 1-2 core units, never exceeds budget", () => {
    const due = [makeUnit("due-1", { estimatedMin: 10, priorityBucket: "due_review" })];
    const core = buildCoreStageUnits(8, 10);
    const enrichment = [makeUnit("enr-1", { estimatedMin: 10, priorityBucket: "enrichment" })];

    const out = scheduleLearningDay({
      dailyBudgetMin: 30,
      minutesStudiedToday: 0,
      completedTodayUnitIds: [],
      weakestSkills: ["listening"],
      dueReviewUnits: due,
      coreStageUnits: core,
      enrichmentUnits: enrichment,
      breakEveryMin: 75,
      breakDurationMin: 10,
      missedDaysSinceLastStudy: 0,
    });

    const scheduledUnits = out.todayPlan.filter((x) => x.type === "unit");
    expect(out.plannedStudyMin).toBeLessThanOrEqual(30);
    expect(scheduledUnits.map((u) => u.unit.id)).toEqual(["due-1", "core-1", "core-2"]);
    expect(out.unusedBudgetMin).toBe(0);
    expect(out.daysToCompleteStage).toBe(3); // 80 min / 30 min = ceil(2.67) = 3
  });

  it("handles 65-min budget and reports unusedBudgetMin when leftover is smaller than next unit", () => {
    const core = [
      makeUnit("core-1", { orderIndex: 0, estimatedMin: 15 }),
      makeUnit("core-2", { orderIndex: 1, estimatedMin: 20, prereqs: ["core-1"] }),
      makeUnit("core-3", { orderIndex: 2, estimatedMin: 20, prereqs: ["core-2"] }),
      makeUnit("core-4", { orderIndex: 3, estimatedMin: 15, prereqs: ["core-3"] }),
    ];

    const out = scheduleLearningDay({
      dailyBudgetMin: 65,
      minutesStudiedToday: 0,
      completedTodayUnitIds: [],
      weakestSkills: ["reading"],
      dueReviewUnits: [],
      coreStageUnits: core,
      enrichmentUnits: [],
      breakEveryMin: 75,
      breakDurationMin: 10,
      missedDaysSinceLastStudy: 0,
    });

    expect(out.plannedStudyMin).toBe(55);
    expect(out.unusedBudgetMin).toBe(10);
    expect(out.deferredUnitIds).toEqual(["core-4"]);
  });

  it("inserts breaks ON TOP of study minutes every 75 min at 180 and 360 min budgets", () => {
    const core = buildCoreStageUnits(12, 15); // 180 min total
    const enrichment = [
      makeUnit("enr-1", {
        estimatedMin: 20,
        skillFocus: "listening",
        priorityBucket: "enrichment",
      }),
      makeUnit("enr-2", { estimatedMin: 20, skillFocus: "speaking", priorityBucket: "enrichment" }),
    ];

    const out180 = scheduleLearningDay({
      dailyBudgetMin: 180,
      minutesStudiedToday: 0,
      completedTodayUnitIds: [],
      weakestSkills: ["listening"],
      dueReviewUnits: [],
      coreStageUnits: core,
      enrichmentUnits: enrichment,
      breakEveryMin: 75,
      breakDurationMin: 10,
      missedDaysSinceLastStudy: 0,
    });

    const breaks180 = out180.todayPlan.filter((x) => x.type === "break");
    expect(out180.plannedStudyMin).toBe(180);
    expect(breaks180.length).toBe(2); // after 75m and 150m
    expect(out180.plannedBreakMin).toBe(20);

    const manyCore = buildCoreStageUnits(24, 15); // 360 min
    const out360 = scheduleLearningDay({
      dailyBudgetMin: 360,
      minutesStudiedToday: 0,
      completedTodayUnitIds: [],
      weakestSkills: ["writing"],
      dueReviewUnits: [],
      coreStageUnits: manyCore,
      enrichmentUnits: [],
      breakEveryMin: 75,
      breakDurationMin: 10,
      missedDaysSinceLastStudy: 0,
    });
    expect(out360.plannedStudyMin).toBe(360);
    expect(out360.todayPlan.filter((x) => x.type === "break").length).toBe(4);
  });

  it("re-plans only remaining minutes/units on mid-day budget changes", () => {
    const core = buildCoreStageUnits(6, 15); // 90 min
    const out = scheduleLearningDay({
      dailyBudgetMin: 60,
      minutesStudiedToday: 30,
      completedTodayUnitIds: ["core-1", "core-2"],
      weakestSkills: ["grammar"],
      dueReviewUnits: [],
      coreStageUnits: core,
      enrichmentUnits: [],
      breakEveryMin: 75,
      breakDurationMin: 10,
      missedDaysSinceLastStudy: 0,
    });

    const ids = out.todayPlan.filter((x) => x.type === "unit").map((x) => x.unit.id);
    expect(out.remainingBudgetMin).toBe(30);
    expect(out.plannedStudyMin).toBe(30);
    expect(ids).toEqual(["core-3", "core-4"]);
  });

  it("reschedules missed days without penalty or deleting units, easing new core load", () => {
    const due = [makeUnit("due-1", { estimatedMin: 10, priorityBucket: "due_review" })];
    const core = buildCoreStageUnits(6, 15);

    const out = scheduleLearningDay({
      dailyBudgetMin: 90,
      minutesStudiedToday: 0,
      completedTodayUnitIds: [],
      weakestSkills: ["listening"],
      dueReviewUnits: due,
      coreStageUnits: core,
      enrichmentUnits: [],
      breakEveryMin: 75,
      breakDurationMin: 10,
      missedDaysSinceLastStudy: 3,
    });

    expect(out.rescheduledWithoutPenalty).toBe(true);
    const coreScheduled = out.todayPlan.filter(
      (x) => x.type === "unit" && x.reason === "core_stage",
    );
    expect(coreScheduled.length).toBeLessThanOrEqual(3); // capped to 50% of 90 = 45 min
    expect(out.deferredUnitIds.length).toBeGreaterThan(0); // deferred, never deleted
  });

  it("enforces prerequisite chains even if a later unit is smaller", () => {
    const core = [
      makeUnit("u1", { orderIndex: 0, estimatedMin: 20, prereqs: [] }),
      makeUnit("u2", { orderIndex: 1, estimatedMin: 10, prereqs: ["u1"] }),
    ];

    // If u1 doesn't fit, u2 cannot leapfrog u1
    const out = scheduleLearningDay({
      dailyBudgetMin: 30,
      minutesStudiedToday: 15, // remaining = 15 (< u1's 20)
      completedTodayUnitIds: [],
      weakestSkills: [],
      dueReviewUnits: [],
      coreStageUnits: core,
      enrichmentUnits: [],
      breakEveryMin: 75,
      breakDurationMin: 10,
      missedDaysSinceLastStudy: 0,
    });

    expect(out.todayPlan).toEqual([]);
    expect(out.unusedBudgetMin).toBe(15);
  });

  it("returns empty plan cleanly when nothing is pending", () => {
    const out = scheduleLearningDay({
      dailyBudgetMin: 60,
      minutesStudiedToday: 0,
      completedTodayUnitIds: [],
      weakestSkills: [],
      dueReviewUnits: [],
      coreStageUnits: [],
      enrichmentUnits: [],
      breakEveryMin: 75,
      breakDurationMin: 10,
      missedDaysSinceLastStudy: 0,
    });

    expect(out.todayPlan).toEqual([]);
    expect(out.plannedStudyMin).toBe(0);
    expect(out.daysToCompleteStage).toBe(0);
    expect(out.unusedBudgetMin).toBe(60);
  });
});
