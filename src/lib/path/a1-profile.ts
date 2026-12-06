import type {
  CefrBand,
  PlacementAttempt,
  SkillKey,
  StageDefinition,
} from "@/services/learningPath.schemas";

export type StageTestPartEvaluation = {
  completedAll: boolean;
  overallPct: number;
  minSkillOk: boolean;
  passed: boolean;
  parts: Array<{
    unitId: string;
    title: string;
    skill: SkillKey;
    scorePct: number | null;
  }>;
};

export type StageProgressSummary = {
  stageId: string;
  stageNumber: number;
  title: string;
  completedUnits: number;
  totalUnits: number;
  completionPct: number;
  testCompleted: boolean;
  testPassed: boolean;
  testOverallPct: number | null;
  skillScores: Partial<Record<SkillKey, number>>;
};

export type A1ProfileSummary = {
  stageProgress: StageProgressSummary[];
  perSkillScores: Partial<Record<SkillKey, { avgScorePct: number; attempts: number; band: CefrBand }>>;
  weakestSkills: SkillKey[];
  passedStageIds: string[];
};

const CORE_SKILLS: readonly SkillKey[] = [
  "reading",
  "listening",
  "grammar",
  "vocabulary",
  "writing",
  "speaking",
];

function evaluateStageParts(
  unitScores: Record<string, number>,
  stage: StageDefinition,
): StageTestPartEvaluation {
  const testParts = stage.units.filter((u) => u.kind.startsWith("stage_test_"));
  const parts = testParts.map((u) => ({
    unitId: u.id,
    title: u.title,
    skill: u.skillFocus,
    scorePct: unitScores[u.id] ?? null,
  }));
  const completedAll = parts.length > 0 && parts.every((p) => p.scorePct !== null);
  const numericScores = parts.map((p) => p.scorePct ?? 0);
  const overallPct =
    numericScores.length > 0
      ? Math.round(numericScores.reduce((a, b) => a + b, 0) / numericScores.length)
      : 0;
  const minSkillOk = parts.every((p) => (p.scorePct ?? 0) >= 60);
  const passed = completedAll && overallPct >= 80 && minSkillOk;

  return { completedAll, overallPct, minSkillOk, passed, parts };
}

function scoreToA1SubBand(scorePct: number): CefrBand {
  if (scorePct >= 90) return "A2";
  if (scorePct >= 60) return "A1";
  return "pre-A1";
}

export function computeStageProgressList(
  input: {
    completedUnitIds: readonly string[];
    unitScores: Record<string, number>;
  },
  stages: readonly StageDefinition[],
): StageProgressSummary[] {
  const completedSet = new Set(input.completedUnitIds);

  return stages
    .filter((s) => s.level === "A1")
    .sort((a, b) => a.stageNumber - b.stageNumber)
    .map((stage) => {
      const visibleUnits = stage.units.filter((u) => u.kind !== "word_family");
      const completedUnits = visibleUnits.filter((u) => completedSet.has(u.id)).length;
      const totalUnits = visibleUnits.length;
      const completionPct =
        totalUnits > 0 ? Math.round((completedUnits / totalUnits) * 100) : 0;

      const testEval = evaluateStageParts(input.unitScores, stage);
      const skillScores: Partial<Record<SkillKey, number>> = {};

      for (const unit of stage.units) {
        const score = input.unitScores[unit.id];
        if (score === undefined) continue;
        if (unit.kind === "stage_test_reading") skillScores.reading = score;
        else if (unit.kind === "stage_test_listening") skillScores.listening = score;
        else if (unit.kind === "stage_test_grammar_vocab") {
          skillScores.grammar = score;
          skillScores.vocabulary = score;
        } else if (unit.kind === "stage_test_writing") skillScores.writing = score;
        else if (unit.kind === "stage_test_speaking") skillScores.speaking = score;
      }

      return {
        stageId: stage.id,
        stageNumber: stage.stageNumber,
        title: stage.title,
        completedUnits,
        totalUnits,
        completionPct,
        testCompleted: testEval.completedAll,
        testPassed: testEval.passed,
        testOverallPct: testEval.completedAll ? testEval.overallPct : null,
        skillScores,
      };
    });
}

export function computePerSkillScoresFromStageTests(
  unitScores: Record<string, number>,
  stages: readonly StageDefinition[],
): Partial<Record<SkillKey, { avgScorePct: number; attempts: number; band: CefrBand }>> {
  const sums = new Map<SkillKey, { total: number; count: number }>();

  for (const stage of stages) {
    for (const unit of stage.units) {
      if (!unit.kind.startsWith("stage_test_")) continue;
      const score = unitScores[unit.id];
      if (score === undefined) continue;

      const targetSkills: SkillKey[] =
        unit.kind === "stage_test_grammar_vocab"
          ? ["grammar", "vocabulary"]
          : [unit.skillFocus];

      for (const skill of targetSkills) {
        const prev = sums.get(skill) ?? { total: 0, count: 0 };
        sums.set(skill, { total: prev.total + score, count: prev.count + 1 });
      }
    }
  }

  const out: Partial<Record<SkillKey, { avgScorePct: number; attempts: number; band: CefrBand }>> =
    {};
  for (const skill of CORE_SKILLS) {
    const agg = sums.get(skill);
    if (!agg || agg.count === 0) continue;
    const avgScorePct = Math.round(agg.total / agg.count);
    out[skill] = {
      avgScorePct,
      attempts: agg.count,
      band: scoreToA1SubBand(avgScorePct),
    };
  }
  return out;
}

export function deriveWeakestSkills(
  input: {
    unitScores: Record<string, number>;
    placementAttempt: PlacementAttempt | null;
  },
  stages: readonly StageDefinition[],
): SkillKey[] {
  const perSkill = computePerSkillScoresFromStageTests(input.unitScores, stages);
  const scoredEntries = (
    Object.entries(perSkill) as Array<[SkillKey, NonNullable<(typeof perSkill)[SkillKey]>]>
  ).sort((a, b) => a[1].avgScorePct - b[1].avgScorePct);

  const weakest: SkillKey[] = [];
  for (const [skill] of scoredEntries) {
    if (!weakest.includes(skill)) weakest.push(skill);
    if (weakest.length >= 2) break;
  }

  if (weakest.length < 2 && input.placementAttempt) {
    const fallback = input.placementAttempt.reinforcementSkill;
    if (!weakest.includes(fallback)) weakest.push(fallback);
  }

  for (const defaultWeak of ["listening", "speaking"] as const) {
    if (weakest.length >= 2) break;
    if (!weakest.includes(defaultWeak)) weakest.push(defaultWeak);
  }

  return weakest.slice(0, 2);
}

export function buildA1ProfileSummary(
  state: {
    completedUnitIds: readonly string[];
    unitScores: Record<string, number>;
    placementAttempt: PlacementAttempt | null;
  },
  stages: readonly StageDefinition[],
): A1ProfileSummary {
  const stageProgress = computeStageProgressList(state, stages);
  const perSkillScores = computePerSkillScoresFromStageTests(state.unitScores, stages);
  const weakestSkills = deriveWeakestSkills(state, stages);
  const passedStageIds = stageProgress.filter((s) => s.testPassed).map((s) => s.stageId);

  return {
    stageProgress,
    perSkillScores,
    weakestSkills,
    passedStageIds,
  };
}
