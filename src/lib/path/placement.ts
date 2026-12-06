import {
  cefrBandSchema,
  placementAdaptiveStateSchema,
  placementAttemptSchema,
  type CefrBand,
  type PlacementAdaptiveState,
  type PlacementAttempt,
  type PlacementItem,
  type SkillKey,
  type SkillProfile,
} from "@/services/learningPath.schemas";

const BAND_ORDER: readonly CefrBand[] = ["pre-A1", "A1", "A2", "B1", "B2", "B2+"];
const CORE_SKILLS = ["reading", "listening", "grammar", "vocabulary"] as const;

export function bandToIndex(band: CefrBand): number {
  return BAND_ORDER.indexOf(band);
}

export function indexToBand(idx: number): CefrBand {
  const clamped = Math.max(0, Math.min(BAND_ORDER.length - 1, Math.round(idx)));
  return BAND_ORDER[clamped] ?? "A1";
}

export function createInitialPlacementState(maxItems = 16): PlacementAdaptiveState {
  return placementAdaptiveStateSchema.parse({
    currentBand: "A1",
    staircaseHistory: [],
    perSkillEstimates: {},
    answeredIds: [],
    stopRule: {
      maxItems,
      minItemsPerCoreSkill: 2,
      stopReason: "in_progress",
    },
    confidence: 0,
    completed: false,
  });
}

function estimateSkillFromHistory(
  history: PlacementAdaptiveState["staircaseHistory"],
  skill: SkillKey,
  nowIso: string,
) {
  const rows = history.filter((h) => h.skill === skill);
  if (rows.length === 0) return undefined;

  let weightedSum = 0;
  let totalWeight = 0;
  let correctCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const w = 1 + i * 0.25; // later staircase steps carry slightly higher weight
    const idx = bandToIndex(row.band);
    const effective = row.correct ? idx + 0.35 : idx - 0.65;
    weightedSum += effective * w;
    totalWeight += w;
    if (row.correct) correctCount += 1;
  }

  const avgIdx = totalWeight > 0 ? weightedSum / totalWeight : 1;
  const band = indexToBand(avgIdx);
  const scorePct = Math.round((correctCount / rows.length) * 100);
  const confidence = Math.min(1, Number((rows.length / 4).toFixed(2)));

  return {
    band,
    scorePct,
    confidence,
    advisoryOnly: false,
    updatedAt: nowIso,
  };
}

function hasDirectionReversals(history: PlacementAdaptiveState["staircaseHistory"]): number {
  if (history.length < 4) return 0;
  let reversals = 0;
  for (let i = 1; i < history.length; i++) {
    const prev = history[i - 1];
    const curr = history[i];
    if (prev && curr && prev.correct !== curr.correct) {
      reversals += 1;
    }
  }
  return reversals;
}

export function selectNextPlacementItem(
  state: PlacementAdaptiveState,
  itemBank: readonly PlacementItem[],
): PlacementItem | null {
  if (state.completed) return null;
  if (state.answeredIds.length >= state.stopRule.maxItems) return null;

  const answered = new Set(state.answeredIds);
  const available = itemBank.filter((it) => !answered.has(it.id));
  if (available.length === 0) return null;

  // Balance coverage across the 4 auto-scored skills first
  const skillCounts = CORE_SKILLS.map((skill) => ({
    skill,
    count: state.staircaseHistory.filter((h) => h.skill === skill).length,
  })).sort((a, b) => a.count - b.count);

  const targetBandIdx = bandToIndex(state.currentBand);

  for (const { skill } of skillCounts) {
    const skillPool = available.filter((it) => it.skill === skill);
    if (skillPool.length === 0) continue;
    const sorted = [...skillPool].sort(
      (a, b) =>
        Math.abs(bandToIndex(a.cefrBand) - targetBandIdx) -
        Math.abs(bandToIndex(b.cefrBand) - targetBandIdx),
    );
    const chosen = sorted[0];
    if (chosen) return chosen;
  }

  return available[0] ?? null;
}

export function recordPlacementAnswer(
  state: PlacementAdaptiveState,
  item: PlacementItem,
  selectedAnswer: string,
  nowIso: string = new Date().toISOString(),
): PlacementAdaptiveState {
  const correct = selectedAnswer.trim().toLowerCase() === item.answer.trim().toLowerCase();
  const nextHistory = [
    ...state.staircaseHistory,
    {
      itemId: item.id,
      skill: item.skill,
      band: item.cefrBand,
      correct,
      scorePct: correct ? 100 : 0,
    },
  ];
  const nextAnswered = [...state.answeredIds, item.id];

  const curIdx = bandToIndex(item.cefrBand);
  const nextBand = indexToBand(correct ? curIdx + 1 : curIdx - 1);

  const perSkillEstimates: SkillProfile = { ...state.perSkillEstimates };
  for (const skill of CORE_SKILLS) {
    const est = estimateSkillFromHistory(nextHistory, skill, nowIso);
    if (est) {
      perSkillEstimates[skill] = est;
    }
  }

  const minCount = Math.min(
    ...CORE_SKILLS.map((s) => nextHistory.filter((h) => h.skill === s).length),
  );
  const reversals = hasDirectionReversals(nextHistory);

  let stopReason: PlacementAdaptiveState["stopRule"]["stopReason"] = "in_progress";
  let completed = false;

  if (nextAnswered.length >= state.stopRule.maxItems) {
    stopReason = "max_items";
    completed = true;
  } else if (
    minCount >= state.stopRule.minItemsPerCoreSkill &&
    reversals >= 3 &&
    nextAnswered.length >= 10
  ) {
    stopReason = "converged";
    completed = true;
  }

  const confidence = Math.min(
    1,
    Number(
      (
        0.35 +
        (nextAnswered.length / state.stopRule.maxItems) * 0.55 -
        (reversals >= 4 ? 0.1 : 0)
      ).toFixed(2),
    ),
  );

  return placementAdaptiveStateSchema.parse({
    currentBand: nextBand,
    staircaseHistory: nextHistory,
    perSkillEstimates,
    answeredIds: nextAnswered,
    stopRule: {
      ...state.stopRule,
      stopReason,
    },
    confidence: Math.max(0.1, confidence),
    completed,
  });
}

/**
 * Deterministic fixed rubric for short placement writing/speaking tasks.
 * Always marked advisoryOnly = true so learner knows human/AI nuance is separate.
 */
export function scoreProductivePlacementTask(input: {
  skill: "writing" | "speaking";
  responseText: string;
  targetHints?: readonly string[];
  nowIso?: string;
}) {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const words = input.responseText
    .toLowerCase()
    .replace(/[^a-z'\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  const wordCount = words.length;
  const uniqueRatio = wordCount > 0 ? new Set(words).size / wordCount : 0;
  const sentences = input.responseText
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter(Boolean).length;
  const hints = input.targetHints ?? [];
  const hintHits = hints.filter((h) =>
    input.responseText.toLowerCase().includes(h.toLowerCase()),
  ).length;

  let points = 0;
  if (wordCount >= 6) points += 25;
  if (wordCount >= 18) points += 20;
  if (wordCount >= 35) points += 15;
  if (uniqueRatio >= 0.6 && wordCount >= 6) points += 15;
  if (sentences >= 2) points += 15;
  if (hints.length > 0 && hintHits > 0) points += 10;
  else if (hints.length === 0 && wordCount >= 10) points += 10;

  const scorePct = Math.min(100, points);
  let band: CefrBand = "pre-A1";
  if (scorePct >= 88) band = "B2";
  else if (scorePct >= 72) band = "B1";
  else if (scorePct >= 52) band = "A2";
  else if (scorePct >= 28) band = "A1";

  return {
    band,
    scorePct,
    confidence: 0.55,
    advisoryOnly: true,
    updatedAt: nowIso,
  };
}

export function bandToStartStage(band: CefrBand): string {
  switch (band) {
    case "pre-A1":
    case "A1":
      return "A1-1";
    case "A2":
      return "A2-1";
    case "B1":
      return "B1-1";
    case "B2":
    case "B2+":
      return "B2-1";
  }
}

export function finalizePlacementAttempt(
  state: PlacementAdaptiveState,
  productive: {
    writingText?: string;
    speakingText?: string;
  } = {},
  attemptId = `placement-${Date.now()}`,
  nowIso: string = new Date().toISOString(),
): PlacementAttempt {
  const profile: SkillProfile = { ...state.perSkillEstimates };

  if (productive.writingText !== undefined && productive.writingText.trim().length > 0) {
    profile.writing = scoreProductivePlacementTask({
      skill: "writing",
      responseText: productive.writingText,
      nowIso,
    });
  }
  if (productive.speakingText !== undefined && productive.speakingText.trim().length > 0) {
    profile.speaking = scoreProductivePlacementTask({
      skill: "speaking",
      responseText: productive.speakingText,
      nowIso,
    });
  }

  const entries = (
    Object.entries(profile) as Array<[SkillKey, NonNullable<SkillProfile[SkillKey]>]>
  ).filter(([, v]) => Boolean(v));

  // Determine overall starting band conservatively from core auto-scored skills
  const coreEntries = entries.filter(([k]) => k !== "writing" && k !== "speaking");
  const pool = coreEntries.length > 0 ? coreEntries : entries;

  const avgIdx =
    pool.length > 0
      ? pool.reduce((sum, [, est]) => sum + bandToIndex(est.band), 0) / pool.length
      : bandToIndex(state.currentBand);

  const overallBand = indexToBand(Math.floor(avgIdx));

  // Weakest skill gets priority reinforcement
  let reinforcementSkill: SkillKey = "listening";
  if (entries.length > 0) {
    const sortedWeakest = [...entries].sort(
      (a, b) => bandToIndex(a[1].band) - bandToIndex(b[1].band) || a[1].scorePct - b[1].scorePct,
    );
    reinforcementSkill = sortedWeakest[0]?.[0] ?? "listening";
  }

  const advisoryNotes: string[] = [];
  if (profile.writing?.advisoryOnly || profile.speaking?.advisoryOnly) {
    advisoryNotes.push(
      "Writing and speaking scores use a fixed local rubric and are advisory only.",
    );
  }
  if (overallBand === "pre-A1") {
    advisoryNotes.push("Starting at A1-1 with extra foundational word and listening scaffolding.");
  }
  if (overallBand === "B2+") {
    advisoryNotes.push("Strong placement above B2; starting at B2-1 with advanced enrichment.");
  }

  return placementAttemptSchema.parse({
    id: attemptId,
    completedAt: nowIso,
    skillProfile: profile,
    overallStartStage: bandToStartStage(overallBand),
    reinforcementSkill,
    advisoryNotes,
  });
}

export { cefrBandSchema };
