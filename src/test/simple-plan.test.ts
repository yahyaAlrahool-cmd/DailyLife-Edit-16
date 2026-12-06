import { describe, expect, it } from "vitest";
import {
  COMPACT_STAGE,
  MIN_STEP_MINUTES,
  buildStagePlan,
  clampDailyGoalMinutes,
  computeStagesToday,
} from "@/lib/simple/plan";

describe("Simple Mode daily goal planner", () => {
  it("computes stagesToday = max(1, round(goal / 60)) across 30m to 6h", () => {
    expect(computeStagesToday(30)).toBe(1);
    expect(computeStagesToday(60)).toBe(1);
    expect(computeStagesToday(120)).toBe(2);
    expect(computeStagesToday(180)).toBe(3);
    expect(computeStagesToday(240)).toBe(4);
    expect(computeStagesToday(360)).toBe(6);
  });

  it("clamps goal minutes cleanly between 30 and 360", () => {
    expect(clampDailyGoalMinutes(10)).toBe(30);
    expect(clampDailyGoalMinutes(500)).toBe(360);
    expect(clampDailyGoalMinutes(90)).toBe(90);
  });

  it("uses COMPACT_STAGE for 30m goal and alternates writing/speaking across odd/even days", () => {
    const day1 = buildStagePlan(30, 1);
    const day2 = buildStagePlan(30, 2);

    expect(day1.isCompact).toBe(true);
    expect(day1.stagesToday).toBe(1);
    expect(day1.steps.some((s) => s.step === COMPACT_STAGE.alternateOddDayStep)).toBe(true);
    expect(day1.steps.some((s) => s.step === COMPACT_STAGE.alternateEvenDayStep)).toBe(false);

    expect(day2.steps.some((s) => s.step === COMPACT_STAGE.alternateEvenDayStep)).toBe(true);
    expect(day2.steps.some((s) => s.step === COMPACT_STAGE.alternateOddDayStep)).toBe(false);

    for (const step of day1.steps) {
      expect(step.plannedMinutes).toBeGreaterThanOrEqual(MIN_STEP_MINUTES);
    }
  });

  it("scales all 10 steps proportionally with a 2-minute minimum floor for 1h..6h goals", () => {
    for (const goal of [60, 120, 180, 240, 360]) {
      const plan = buildStagePlan(goal, 1);
      expect(plan.isCompact).toBe(false);
      expect(plan.steps).toHaveLength(10);
      for (const step of plan.steps) {
        expect(step.plannedMinutes).toBeGreaterThanOrEqual(MIN_STEP_MINUTES);
      }
      expect(plan.perStageMinutes).toBeGreaterThanOrEqual(55);
      expect(plan.perStageMinutes).toBeLessThanOrEqual(65);
    }
  });
});
