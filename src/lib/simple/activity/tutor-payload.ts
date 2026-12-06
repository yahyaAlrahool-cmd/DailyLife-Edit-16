import type { DailyActivityAggregate } from "@/lib/simple/activity/schemas";

export interface EndOfDayTutorPayload {
  dayKey: string;
  goalMinutes: number;
  activeMinutes: number;
  goalResult: DailyActivityAggregate["goalResult"];
  overallAccuracyPct: number;
  stagesCompleted: number;
  stepsCompleted: number;
  itemsAnswered: number;
  wordsLearned: number;
  wordsPracticed: number;
  typingWpm: number;
  typingAccuracyPct: number;
  writingWords: number;
  speakingMinutes: number;
  mistakesCreated: number;
  mistakesImproved: number;
  mistakesFixed: number;
  streakDays: number;
  timeByAreaMinutes: Record<string, number>;
  grammarRulesTouched: Array<{
    ruleId: number;
    ruleTitle: string;
    accuracyPct: number;
  }>;
  bestStrengths: Array<{ label: string; accuracyPct: number }>;
  worstWeakSpots: Array<{ label: string; detail: string; accuracyPct: number }>;
  whatImproved: string[];
  whatNeedsWork: string[];
  tomorrowSuggestions: string[];
  comparisonYesterday: {
    hasYesterdayData: boolean;
    activeMinutesDelta: number;
    accuracyDelta: number | null;
  };
}

/**
 * Builds a strict summary-only payload for future Part 6 tutor integration.
 * Never includes raw ActivityEvent logs, exact timestamps, or transcripts.
 */
export function buildEndOfDayTutorPayload(
  aggregate: DailyActivityAggregate,
): EndOfDayTutorPayload {
  const timeByAreaMinutes: Record<string, number> = {};
  for (const [area, sec] of Object.entries(aggregate.timeByAreaSec)) {
    const mins = Math.round(sec / 60);
    if (mins > 0) {
      timeByAreaMinutes[area] = mins;
    }
  }

  return {
    dayKey: aggregate.dayKey,
    goalMinutes: aggregate.goalMinutes,
    activeMinutes: aggregate.activeMinutes,
    goalResult: aggregate.goalResult,
    overallAccuracyPct: aggregate.overallAccuracyPct,
    stagesCompleted: aggregate.stagesCompleted,
    stepsCompleted: aggregate.stepsCompleted,
    itemsAnswered: aggregate.itemsAnswered,
    wordsLearned: aggregate.wordsLearned,
    wordsPracticed: aggregate.wordsPracticed,
    typingWpm: aggregate.typingWpm,
    typingAccuracyPct: aggregate.typingAccuracyPct,
    writingWords: aggregate.writingWords,
    speakingMinutes: aggregate.speakingMinutes,
    mistakesCreated: aggregate.mistakesCreated,
    mistakesImproved: aggregate.mistakesImproved,
    mistakesFixed: aggregate.mistakesFixed,
    streakDays: aggregate.streakDays,
    timeByAreaMinutes,
    grammarRulesTouched: aggregate.grammarRulesTouched.map((r) => ({
      ruleId: r.ruleId,
      ruleTitle: r.ruleTitle,
      accuracyPct: r.accuracyPct,
    })),
    bestStrengths: aggregate.bestStrengths.slice(0, 3).map((s) => ({
      label: s.label,
      accuracyPct: s.accuracyPct,
    })),
    worstWeakSpots: aggregate.worstWeakSpots.slice(0, 3).map((w) => ({
      label: w.label,
      detail: w.detail,
      accuracyPct: w.accuracyPct,
    })),
    whatImproved: aggregate.whatImproved.slice(0, 4),
    whatNeedsWork: aggregate.whatNeedsWork.slice(0, 4),
    tomorrowSuggestions: aggregate.tomorrowSuggestions.slice(0, 4).map((s) => s.text),
    comparisonYesterday: {
      hasYesterdayData: aggregate.comparisonYesterday.hasYesterdayData,
      activeMinutesDelta: aggregate.comparisonYesterday.activeMinutesDelta,
      accuracyDelta: aggregate.comparisonYesterday.accuracyDelta,
    },
  };
}
