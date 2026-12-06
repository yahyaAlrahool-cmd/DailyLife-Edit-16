import {
  schedulerInputSchema,
  schedulerOutputSchema,
  type PriorityBucket,
  type ScheduledItem,
  type SchedulerInput,
  type SchedulerOutput,
  type StageUnit,
} from "@/services/learningPath.schemas";

function prerequisitesMet(unit: StageUnit, completedOrPlanned: ReadonlySet<string>): boolean {
  return unit.prerequisiteUnitIds.every((reqId) => completedOrPlanned.has(reqId));
}

function estimateDays(remainingMin: number, dailyBudgetMin: number): number {
  if (remainingMin <= 0) return 0;
  return Math.max(1, Math.ceil(remainingMin / Math.max(30, dailyBudgetMin)));
}

/**
 * Pure deterministic Learning Path scheduler.
 * - Priority: due_review -> core_stage -> weakest_skill -> enrichment
 * - Never breaks prerequisiteUnitIds inside a stage
 * - Accounts for minutesStudiedToday & completedTodayUnitIds (mid-day budget changes)
 * - At small budgets (<= 35 min), schedules due reviews first and at most 1-2 core units
 * - On missed days, halves daily new-unit load without penalty or deleting anything
 * - Inserts break cards every breakEveryMin (60-90, default 75) ON TOP of study minutes
 */
export function scheduleLearningDay(rawInput: SchedulerInput): SchedulerOutput {
  const input = schedulerInputSchema.parse(rawInput);

  const remainingBudgetMin = Math.max(0, input.dailyBudgetMin - input.minutesStudiedToday);
  const completedSet = new Set<string>(input.completedTodayUnitIds);

  const markCompleted = (units: readonly StageUnit[]) => {
    for (const u of units) {
      if (u.completed) completedSet.add(u.id);
    }
  };
  markCompleted(input.dueReviewUnits);
  markCompleted(input.coreStageUnits);
  markCompleted(input.enrichmentUnits);

  const duePending = input.dueReviewUnits
    .filter((u) => !completedSet.has(u.id))
    .sort((a, b) => a.orderIndex - b.orderIndex || a.id.localeCompare(b.id));

  const corePending = input.coreStageUnits
    .filter((u) => !completedSet.has(u.id))
    .sort((a, b) => a.orderIndex - b.orderIndex || a.id.localeCompare(b.id));

  const enrichmentPending = input.enrichmentUnits
    .filter((u) => !completedSet.has(u.id))
    .sort((a, b) => {
      const aWeak = input.weakestSkills.indexOf(a.skillFocus);
      const bWeak = input.weakestSkills.indexOf(b.skillFocus);
      const aRank = aWeak === -1 ? 99 : aWeak;
      const bRank = bWeak === -1 ? 99 : bWeak;
      return aRank - bRank || a.orderIndex - b.orderIndex || a.id.localeCompare(b.id);
    });

  const allPendingMap = new Map<string, StageUnit>();
  for (const u of [...duePending, ...corePending, ...enrichmentPending]) {
    allPendingMap.set(u.id, u);
  }

  const rescheduledWithoutPenalty = input.missedDaysSinceLastStudy > 0;
  const isSmallBudget = input.dailyBudgetMin <= 35;

  // On missed days, ease back in by capping new core units to half the usual budget (min 15 min)
  const coreCapMin = rescheduledWithoutPenalty
    ? Math.max(15, Math.floor(remainingBudgetMin * 0.5))
    : remainingBudgetMin;

  // At 30 min budgets, allow due reviews first, then at most 2 core units
  const maxCoreUnitsForDay = isSmallBudget ? 2 : Number.POSITIVE_INFINITY;

  let studyMinutesLeft = remainingBudgetMin;
  let coreMinutesUsed = 0;
  let coreUnitsCount = 0;
  let plannedStudyMin = 0;
  let plannedBreakMin = 0;
  let sinceLastBreakMin = 0;

  const scheduledSet = new Set<string>(completedSet);
  const scheduledUnitIds = new Set<string>();
  const todayPlan: ScheduledItem[] = [];

  const weakestSet = new Set(input.weakestSkills.slice(0, 2));

  const tryAddUnit = (unit: StageUnit, bucket: PriorityBucket): boolean => {
    if (scheduledUnitIds.has(unit.id)) return false;
    if (unit.estimatedMin > studyMinutesLeft) return false;
    if (!prerequisitesMet(unit, scheduledSet)) return false;

    if (bucket === "core_stage") {
      if (coreUnitsCount >= maxCoreUnitsForDay) return false;
      if (coreMinutesUsed + unit.estimatedMin > coreCapMin && coreUnitsCount > 0) return false;
    }

    // Insert break ON TOP of study minutes if previous cumulative study already hit breakEveryMin
    if (sinceLastBreakMin >= input.breakEveryMin) {
      todayPlan.push({
        type: "break",
        durationMin: input.breakDurationMin,
        afterStudyMin: plannedStudyMin,
        message: `Take a ${input.breakDurationMin}-minute break (rest eyes & stretch).`,
      });
      plannedBreakMin += input.breakDurationMin;
      sinceLastBreakMin = 0;
    }

    todayPlan.push({
      type: "unit",
      unit,
      allocatedMin: unit.estimatedMin,
      reason: bucket,
    });
    scheduledUnitIds.add(unit.id);
    scheduledSet.add(unit.id);
    studyMinutesLeft -= unit.estimatedMin;
    plannedStudyMin += unit.estimatedMin;
    sinceLastBreakMin += unit.estimatedMin;

    if (bucket === "core_stage") {
      coreMinutesUsed += unit.estimatedMin;
      coreUnitsCount += 1;
    }
    return true;
  };

  // 1. Due reviews first
  for (const unit of duePending) {
    tryAddUnit(unit, "due_review");
  }

  // 2. Core stage units in strict prerequisite order (multiple passes to unlock chained units)
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const unit of corePending) {
      if (tryAddUnit(unit, "core_stage")) {
        progressed = true;
      }
    }
  }

  // 3. Weakest-skill targeted units (from remaining enrichment or eligible units targeting weak skills)
  for (const unit of enrichmentPending) {
    if (weakestSet.has(unit.skillFocus)) {
      tryAddUnit(unit, "weakest_skill");
    }
  }

  // 4. Remaining enrichment units
  for (const unit of enrichmentPending) {
    tryAddUnit(unit, "enrichment");
  }

  const deferredUnitIds: string[] = [];
  for (const u of [...duePending, ...corePending, ...enrichmentPending]) {
    if (!scheduledUnitIds.has(u.id)) {
      deferredUnitIds.push(u.id);
    }
  }

  const remainingStageMin = corePending.reduce((sum, u) => sum + u.estimatedMin, 0);
  const daysToCompleteStage = estimateDays(remainingStageMin, input.dailyBudgetMin);

  return schedulerOutputSchema.parse({
    dailyBudgetMin: input.dailyBudgetMin,
    remainingBudgetMin,
    todayPlan,
    plannedStudyMin,
    plannedBreakMin,
    unusedBudgetMin: Math.max(0, remainingBudgetMin - plannedStudyMin),
    deferredUnitIds,
    remainingStageMin,
    daysToCompleteStage,
    rescheduledWithoutPenalty,
  });
}
