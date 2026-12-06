export type StageStepDef = {
  step: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
  key:
    | "listen"
    | "subtitles"
    | "pick_words"
    | "practice_words"
    | "write"
    | "read"
    | "grammar"
    | "free_writing"
    | "free_speaking"
    | "final_exam";
  titleEn: string;
  titleAr: string;
  defaultMinutes: number;
};

export const STAGE_STEPS_BASE: readonly StageStepDef[] = [
  { step: 1, key: "listen", titleEn: "Listen", titleAr: "استمع", defaultMinutes: 4 },
  {
    step: 2,
    key: "subtitles",
    titleEn: "Listen + subtitles",
    titleAr: "استمع مع الترجمة",
    defaultMinutes: 6,
  },
  { step: 3, key: "pick_words", titleEn: "Pick words", titleAr: "اختر كلمات", defaultMinutes: 3 },
  {
    step: 4,
    key: "practice_words",
    titleEn: "Practice words",
    titleAr: "تدرّب على الكلمات",
    defaultMinutes: 8,
  },
  {
    step: 5,
    key: "write",
    titleEn: "Write",
    titleAr: "الكتابة",
    defaultMinutes: 6,
  },
  {
    step: 6,
    key: "read",
    titleEn: "Read",
    titleAr: "القراءة",
    defaultMinutes: 6,
  },
  { step: 7, key: "grammar", titleEn: "Grammar", titleAr: "القواعد", defaultMinutes: 6 },
  {
    step: 8,
    key: "free_writing",
    titleEn: "Free writing",
    titleAr: "كتابة حرة",
    defaultMinutes: 6,
  },
  {
    step: 9,
    key: "free_speaking",
    titleEn: "Free speaking",
    titleAr: "تحدث حر",
    defaultMinutes: 5,
  },
  {
    step: 10,
    key: "final_exam",
    titleEn: "Final exam",
    titleAr: "الاختبار النهائي",
    defaultMinutes: 10,
  },
] as const;

export const TOTAL_STAGE_STEPS = STAGE_STEPS_BASE.length;

/**
 * Single configurable compact-stage assumption for 30-minute daily goals.
 * Steps 2, 4, 5, 6, 7, 10 run at ~half their minutes, and Free Writing (8) / Free Speaking (9)
 * alternate on odd/even study days.
 */
export const COMPACT_STAGE = {
  thresholdMaxMinutes: 35,
  coreSteps: [2, 4, 5, 6, 7, 10] as readonly number[],
  minuteMultiplier: 0.5,
  minMinutesPerStep: 2,
  alternateOddDayStep: 8 as const,
  alternateEvenDayStep: 9 as const,
  alternateStepMinutes: 3,
} as const;

export const MIN_STEP_MINUTES = 2;
export const DAILY_GOAL_PRESETS = [30, 60, 120, 180, 240, 360] as const;

export interface PlannedStageStep extends StageStepDef {
  plannedMinutes: number;
}

export interface StageDayPlan {
  goalMinutes: number;
  stagesToday: number;
  perStageMinutes: number;
  isCompact: boolean;
  steps: PlannedStageStep[];
}

export function clampDailyGoalMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return 60;
  return Math.max(30, Math.min(360, Math.round(minutes)));
}

export function computeStagesToday(goalMinutes: number): number {
  const clamped = clampDailyGoalMinutes(goalMinutes);
  return Math.max(1, Math.round(clamped / 60));
}

export function formatGoalLabel(minutes: number): string {
  const m = clampDailyGoalMinutes(minutes);
  if (m < 60) return `${m}m`;
  if (m % 60 === 0) return `${m / 60}h`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function buildStagePlan(goalMinutes: number, studyDayOrdinal = 1): StageDayPlan {
  const clamped = clampDailyGoalMinutes(goalMinutes);
  const stagesToday = computeStagesToday(clamped);

  if (clamped <= COMPACT_STAGE.thresholdMaxMinutes) {
    const altStep =
      studyDayOrdinal % 2 === 1
        ? COMPACT_STAGE.alternateOddDayStep
        : COMPACT_STAGE.alternateEvenDayStep;

    const compactSet = new Set<number>([...COMPACT_STAGE.coreSteps, altStep]);
    const steps: PlannedStageStep[] = STAGE_STEPS_BASE.filter((s) => compactSet.has(s.step)).map(
      (s) => {
        const raw =
          s.step === altStep
            ? COMPACT_STAGE.alternateStepMinutes
            : Math.round(s.defaultMinutes * COMPACT_STAGE.minuteMultiplier);
        return {
          ...s,
          plannedMinutes: Math.max(COMPACT_STAGE.minMinutesPerStep, raw),
        };
      },
    );

    const perStageMinutes = steps.reduce((acc, s) => acc + s.plannedMinutes, 0);
    return {
      goalMinutes: clamped,
      stagesToday: 1,
      perStageMinutes,
      isCompact: true,
      steps,
    };
  }

  const perStageMinutes = Math.max(30, Math.round(clamped / stagesToday));
  const baseTotal = STAGE_STEPS_BASE.reduce((sum, s) => sum + s.defaultMinutes, 0);
  const scale = perStageMinutes / baseTotal;

  const steps: PlannedStageStep[] = STAGE_STEPS_BASE.map((s) => ({
    ...s,
    plannedMinutes: Math.max(MIN_STEP_MINUTES, Math.round(s.defaultMinutes * scale)),
  }));

  return {
    goalMinutes: clamped,
    stagesToday,
    perStageMinutes: steps.reduce((acc, s) => acc + s.plannedMinutes, 0),
    isCompact: false,
    steps,
  };
}

export function getGreetingTimeSlot(hour: number): "morning" | "afternoon" | "evening" {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  return "evening";
}

export interface StageResumeSummary {
  stageId: string;
  stageNumber: number;
  stageTitle: string;
  stepNumber: number;
  stepTitle: string;
  itemIndex: number;
  itemTotal: number;
  headline: string;
}

export function describeStageResume(
  session:
    | {
        stageId: string;
        currentStep: number;
        completed?: boolean | undefined;
        currentItemIndex?: number | undefined;
        currentItemTotal?: number | undefined;
      }
    | null
    | undefined,
  story?: { partNumber?: number | undefined; title?: string | undefined } | null,
  lang: "en" | "ar" = "en",
): StageResumeSummary | null {
  if (!session || session.completed) return null;
  const def = STAGE_STEPS_BASE.find((s) => s.step === session.currentStep) ?? STAGE_STEPS_BASE[0]!;
  const stageNumber = story?.partNumber ?? 1;
  const stageTitle = story?.title ?? `Stage ${stageNumber}`;
  const stepTitle = lang === "ar" ? def.titleAr : def.titleEn;
  const itemTotal = session.currentItemTotal ?? 0;
  const itemIndex = Math.max(1, Math.min(itemTotal || 1, session.currentItemIndex ?? 1));

  const headline =
    lang === "ar"
      ? itemTotal > 0
        ? `المرحلة ${stageNumber} · الخطوة ${session.currentStep} ${stepTitle} · ${itemIndex} من ${itemTotal}`
        : `المرحلة ${stageNumber} · الخطوة ${session.currentStep} ${stepTitle}`
      : itemTotal > 0
        ? `Stage ${stageNumber} · Step ${session.currentStep} ${stepTitle} · Item ${itemIndex} of ${itemTotal}`
        : `Stage ${stageNumber} · Step ${session.currentStep} ${stepTitle}`;

  return {
    stageId: session.stageId,
    stageNumber,
    stageTitle,
    stepNumber: session.currentStep,
    stepTitle,
    itemIndex,
    itemTotal,
    headline,
  };
}
