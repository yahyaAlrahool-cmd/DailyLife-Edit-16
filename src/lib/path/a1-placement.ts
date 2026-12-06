import { PLACEMENT_STAGE_TAG_BY_ID } from "@/content/a1/placement-bank";
import { bandToIndex, finalizePlacementAttempt, indexToBand } from "@/lib/path/placement";
import {
  placementAttemptSchema,
  type CefrBand,
  type PlacementAdaptiveState,
  type PlacementAttempt,
  type SkillKey,
  type SkillProfile,
} from "@/services/learningPath.schemas";

const A1_STAGE_IDS = [
  "A1-1",
  "A1-2",
  "A1-3",
  "A1-4",
  "A1-5",
  "A1-6",
  "A1-7",
  "A1-8",
] as const;

export type A1StageCode = (typeof A1_STAGE_IDS)[number];

function computeOverallBandFromState(state: PlacementAdaptiveState): CefrBand {
  const entries = (
    Object.entries(state.perSkillEstimates) as Array<
      [SkillKey, NonNullable<SkillProfile[SkillKey]>]
    >
  ).filter(([, v]) => Boolean(v));
  const coreEntries = entries.filter(([k]) => k !== "writing" && k !== "speaking");
  const pool = coreEntries.length > 0 ? coreEntries : entries;

  const avgIdx =
    pool.length > 0
      ? pool.reduce((sum, [, est]) => sum + bandToIndex(est.band), 0) / pool.length
      : bandToIndex(state.currentBand);

  return indexToBand(Math.floor(avgIdx));
}

/**
 * Maps an adaptive placement history to a concrete A1-1..A1-8 start stage,
 * or to A2-1 (locked preview) when the learner scores cleanly above A1.
 */
export function resolveA1StartStage(
  state: PlacementAdaptiveState,
  stageTagById: Record<string, string> = PLACEMENT_STAGE_TAG_BY_ID,
): {
  startStage: string;
  band: CefrBand;
  isAboveA1Preview: boolean;
  isBelowA1: boolean;
} {
  const overallBand = computeOverallBandFromState(state);

  if (overallBand === "pre-A1") {
    return {
      startStage: "A1-1",
      band: overallBand,
      isAboveA1Preview: false,
      isBelowA1: true,
    };
  }

  if (bandToIndex(overallBand) >= bandToIndex("A2")) {
    return {
      startStage: "A2-1",
      band: overallBand,
      isAboveA1Preview: true,
      isBelowA1: false,
    };
  }

  // Within A1 band: find highest consecutive A1 stage mastered cleanly, plus A1 accuracy fallback
  const byStage = new Map<number, { asked: number; correct: number }>();
  for (const step of state.staircaseHistory) {
    const tag = stageTagById[step.itemId];
    if (!tag || !tag.startsWith("A1-")) continue;
    const stageNum = Number(tag.slice(3));
    if (!Number.isInteger(stageNum) || stageNum < 1 || stageNum > 8) continue;
    const prev = byStage.get(stageNum) ?? { asked: 0, correct: 0 };
    byStage.set(stageNum, {
      asked: prev.asked + 1,
      correct: prev.correct + (step.correct ? 1 : 0),
    });
  }

  const a1Rows = state.staircaseHistory.filter((h) => h.band === "A1");
  const a1CorrectCount = a1Rows.filter((h) => h.correct).length;
  const a1Accuracy = a1Rows.length > 0 ? a1CorrectCount / a1Rows.length : 0;

  let highestMasteredStage = 0;
  for (let s = 1; s <= 8; s++) {
    const stat = byStage.get(s);
    if (stat && stat.correct === stat.asked && stat.asked > 0) {
      highestMasteredStage = s;
    } else if (stat && stat.correct < stat.asked) {
      break;
    }
  }

  let targetStageNumber = 1;
  if (highestMasteredStage > 0) {
    targetStageNumber = Math.min(8, highestMasteredStage + 1);
  } else if (a1Rows.length > 0) {
    targetStageNumber = Math.max(1, Math.min(8, Math.round(1 + a1Accuracy * 7)));
  }

  return {
    startStage: `A1-${targetStageNumber}`,
    band: "A1",
    isAboveA1Preview: false,
    isBelowA1: false,
  };
}

/**
 * Extends finalizePlacementAttempt with granular A1-1..A1-8 start stage placement
 * and A2+ locked-preview mapping without modifying placement.ts.
 */
export function finalizeA1PlacementAttempt(
  state: PlacementAdaptiveState,
  productive: {
    writingText?: string;
    speakingText?: string;
  } = {},
  attemptId = `placement-${Date.now()}`,
  nowIso: string = new Date().toISOString(),
  stageTagById: Record<string, string> = PLACEMENT_STAGE_TAG_BY_ID,
): PlacementAttempt {
  const base = finalizePlacementAttempt(state, productive, attemptId, nowIso);
  const mapped = resolveA1StartStage(state, stageTagById);

  const notes = [...base.advisoryNotes];
  if (mapped.isBelowA1) {
    const msg = "Below A1 baseline detected: starting at A1-1 with full foundational support.";
    if (!notes.some((n) => n.includes("A1-1"))) {
      notes.push(msg);
    }
  } else if (mapped.isAboveA1Preview) {
    notes.push(
      `Placed above A1 (${mapped.band}): A2-1 preview is unlocked while full A2-B2 stages remain locked previews.`,
    );
  } else {
    notes.push(`A1 checkpoint mapped your start stage to ${mapped.startStage}.`);
  }

  return placementAttemptSchema.parse({
    ...base,
    overallStartStage: mapped.startStage,
    advisoryNotes: notes,
  });
}
