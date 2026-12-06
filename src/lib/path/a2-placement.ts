import { A2_PLACEMENT_STAGE_TAG_BY_ID } from "@/content/a2/placement-bank";
import { bandToIndex, finalizePlacementAttempt, indexToBand } from "@/lib/path/placement";
import {
  placementAttemptSchema,
  type CefrBand,
  type PlacementAdaptiveState,
  type PlacementAttempt,
  type SkillKey,
  type SkillProfile,
} from "@/services/learningPath.schemas";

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

function resolveBandStageNumber(
  state: PlacementAdaptiveState,
  prefix: "A1-" | "A2-",
  band: "A1" | "A2",
  stageTagById: Record<string, string>,
): number {
  const byStage = new Map<number, { asked: number; correct: number }>();
  for (const step of state.staircaseHistory) {
    const tag = stageTagById[step.itemId];
    if (!tag || !tag.startsWith(prefix)) continue;
    const stageNum = Number(tag.slice(prefix.length));
    if (!Number.isInteger(stageNum) || stageNum < 1 || stageNum > 8) continue;
    const prev = byStage.get(stageNum) ?? { asked: 0, correct: 0 };
    byStage.set(stageNum, {
      asked: prev.asked + 1,
      correct: prev.correct + (step.correct ? 1 : 0),
    });
  }

  let highestMastered = 0;
  for (let s = 1; s <= 8; s++) {
    const stat = byStage.get(s);
    if (stat && stat.correct === stat.asked && stat.asked > 0) {
      highestMastered = s;
    } else if (stat && stat.correct < stat.asked) {
      break;
    }
  }

  if (highestMastered > 0) {
    return Math.min(8, highestMastered + 1);
  }

  const bandRows = state.staircaseHistory.filter((h) => h.band === band);
  if (bandRows.length > 0) {
    const accuracy = bandRows.filter((h) => h.correct).length / bandRows.length;
    return Math.max(1, Math.min(8, Math.round(1 + accuracy * 7)));
  }

  return 1;
}

/**
 * Maps an adaptive placement history to A1-1..A1-8, A2-1..A2-8,
 * or B1-1 (locked preview) when the learner scores cleanly above A2.
 */
export function resolveA2StartStage(
  state: PlacementAdaptiveState,
  stageTagById: Record<string, string> = A2_PLACEMENT_STAGE_TAG_BY_ID,
): {
  startStage: string;
  band: CefrBand;
  isAboveA2Preview: boolean;
  isBelowA1: boolean;
} {
  const overallBand = computeOverallBandFromState(state);

  if (overallBand === "pre-A1") {
    return {
      startStage: "A1-1",
      band: overallBand,
      isAboveA2Preview: false,
      isBelowA1: true,
    };
  }

  if (bandToIndex(overallBand) >= bandToIndex("B1")) {
    return {
      startStage: "B1-1",
      band: overallBand,
      isAboveA2Preview: true,
      isBelowA1: false,
    };
  }

  if (overallBand === "A2") {
    const num = resolveBandStageNumber(state, "A2-", "A2", stageTagById);
    return {
      startStage: `A2-${num}`,
      band: "A2",
      isAboveA2Preview: false,
      isBelowA1: false,
    };
  }

  const a1Num = resolveBandStageNumber(state, "A1-", "A1", stageTagById);
  return {
    startStage: `A1-${a1Num}`,
    band: "A1",
    isAboveA2Preview: false,
    isBelowA1: false,
  };
}

/**
 * Extends finalizePlacementAttempt across A1-1..A2-8 plus B1-1 locked preview.
 */
export function finalizeA2PlacementAttempt(
  state: PlacementAdaptiveState,
  productive: {
    writingText?: string;
    speakingText?: string;
  } = {},
  attemptId = `placement-${Date.now()}`,
  nowIso: string = new Date().toISOString(),
  stageTagById: Record<string, string> = A2_PLACEMENT_STAGE_TAG_BY_ID,
): PlacementAttempt {
  const base = finalizePlacementAttempt(state, productive, attemptId, nowIso);
  const mapped = resolveA2StartStage(state, stageTagById);

  const notes = [...base.advisoryNotes];
  if (mapped.isBelowA1) {
    const msg = "Below A1 baseline detected: starting at A1-1 with full foundational support.";
    if (!notes.some((n) => n.includes("A1-1"))) {
      notes.push(msg);
    }
  } else if (mapped.isAboveA2Preview) {
    notes.push(
      `Placed above A2 (${mapped.band}): B1-1 is shown as a locked preview while B1-B2 levels remain previews.`,
    );
  } else {
    notes.push(`${mapped.band} checkpoint mapped your start stage to ${mapped.startStage}.`);
  }

  return placementAttemptSchema.parse({
    ...base,
    overallStartStage: mapped.startStage,
    advisoryNotes: notes,
  });
}
