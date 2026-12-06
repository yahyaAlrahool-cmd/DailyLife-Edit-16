import {
  DEFAULT_DAY_START_HOUR,
  getDayKeyAgeDays,
  getStudyDayKey,
} from "@/lib/simple/activity/day-boundary";
import type {
  ActivityEvent,
  ActivityEventType,
  DailyActivityAggregate,
  StudyArea,
} from "@/lib/simple/activity/schemas";

export const RAW_EVENT_RETENTION_DAYS = 30;
export const DAILY_AGGREGATE_RETENTION_DAYS = 365;
export const MAX_RAW_EVENTS_SAFETY_CAP = 20_000;

export interface CreateActivityEventInput {
  type: ActivityEventType;
  area?: StudyArea;
  stageId?: string;
  step?: number;
  route?: string;
  seconds?: number;
  timeMs?: number;
  correct?: boolean;
  itemType?: string;
  skill?: string;
  ruleId?: number | null;
  ruleTitle?: string;
  wordId?: string | null;
  word?: string | null;
  prompt?: string;
  sentence?: string;
  accuracyPct?: number;
  wpm?: number;
  errors?: number;
  scorePct?: number;
  pageNumber?: number;
  wordCount?: number;
  questionsAnswered?: number;
  overallPct?: number;
  bySkill?: Record<string, number>;
  speakingSkipped?: boolean;
  mistakeId?: string;
  mistakeKind?: string;
  storyId?: string;
  storyTitle?: string;
  ruleIds?: number[];
  exerciseTypes?: string[];
  movedToStrong?: boolean;
  reason?: string;
  action?: "start" | "finish";
  ts?: number;
  dayStartHour?: number;
  dayKeyOverride?: string;
}

export function createActivityEvent(input: CreateActivityEventInput): ActivityEvent {
  const ts = typeof input.ts === "number" && Number.isFinite(input.ts) ? input.ts : Date.now();
  const dayKey =
    input.dayKeyOverride ??
    getStudyDayKey(ts, input.dayStartHour ?? DEFAULT_DAY_START_HOUR);

  return {
    id: `act-${input.type}-${ts}-${Math.random().toString(36).slice(2, 8)}`,
    ts,
    dayKey,
    type: input.type,
    area: input.area ?? "other",
    ...(input.stageId !== undefined ? { stageId: input.stageId } : {}),
    ...(input.step !== undefined ? { step: input.step } : {}),
    ...(input.route !== undefined ? { route: input.route } : {}),
    ...(input.seconds !== undefined ? { seconds: Math.max(0, input.seconds) } : {}),
    ...(input.timeMs !== undefined ? { timeMs: Math.max(0, Math.round(input.timeMs)) } : {}),
    ...(input.correct !== undefined ? { correct: input.correct } : {}),
    ...(input.itemType !== undefined ? { itemType: input.itemType } : {}),
    ...(input.skill !== undefined ? { skill: input.skill } : {}),
    ...(input.ruleId !== undefined ? { ruleId: input.ruleId } : {}),
    ...(input.ruleTitle !== undefined ? { ruleTitle: input.ruleTitle } : {}),
    ...(input.wordId !== undefined ? { wordId: input.wordId } : {}),
    ...(input.word !== undefined ? { word: input.word } : {}),
    ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
    ...(input.sentence !== undefined ? { sentence: input.sentence } : {}),
    ...(input.accuracyPct !== undefined
      ? { accuracyPct: Math.min(100, Math.max(0, Math.round(input.accuracyPct))) }
      : {}),
    ...(input.wpm !== undefined ? { wpm: Math.max(0, Math.round(input.wpm)) } : {}),
    ...(input.errors !== undefined ? { errors: Math.max(0, Math.round(input.errors)) } : {}),
    ...(input.scorePct !== undefined
      ? { scorePct: Math.min(100, Math.max(0, Math.round(input.scorePct))) }
      : {}),
    ...(input.pageNumber !== undefined ? { pageNumber: Math.max(1, input.pageNumber) } : {}),
    ...(input.wordCount !== undefined
      ? { wordCount: Math.max(0, Math.round(input.wordCount)) }
      : {}),
    ...(input.questionsAnswered !== undefined
      ? { questionsAnswered: Math.max(0, Math.round(input.questionsAnswered)) }
      : {}),
    ...(input.overallPct !== undefined
      ? { overallPct: Math.min(100, Math.max(0, Math.round(input.overallPct))) }
      : {}),
    ...(input.bySkill !== undefined ? { bySkill: input.bySkill } : {}),
    ...(input.speakingSkipped !== undefined ? { speakingSkipped: input.speakingSkipped } : {}),
    ...(input.mistakeId !== undefined ? { mistakeId: input.mistakeId } : {}),
    ...(input.mistakeKind !== undefined ? { mistakeKind: input.mistakeKind } : {}),
    ...(input.storyId !== undefined ? { storyId: input.storyId } : {}),
    ...(input.storyTitle !== undefined ? { storyTitle: input.storyTitle } : {}),
    ...(input.ruleIds !== undefined ? { ruleIds: input.ruleIds } : {}),
    ...(input.exerciseTypes !== undefined ? { exerciseTypes: input.exerciseTypes } : {}),
    ...(input.movedToStrong !== undefined ? { movedToStrong: input.movedToStrong } : {}),
    ...(input.reason !== undefined ? { reason: input.reason } : {}),
    ...(input.action !== undefined ? { action: input.action } : {}),
  };
}

export function pruneActivityEvents(
  events: readonly ActivityEvent[],
  nowMs = Date.now(),
  dayStartHour = DEFAULT_DAY_START_HOUR,
  retentionDays = RAW_EVENT_RETENTION_DAYS,
): ActivityEvent[] {
  const refDayKey = getStudyDayKey(nowMs, dayStartHour);
  const kept = events.filter((ev) => {
    const age = getDayKeyAgeDays(ev.dayKey, refDayKey);
    return age >= 0 && age < retentionDays;
  });
  if (kept.length <= MAX_RAW_EVENTS_SAFETY_CAP) {
    return kept;
  }
  return kept.slice(kept.length - MAX_RAW_EVENTS_SAFETY_CAP);
}

export function pruneDailyAggregates(
  aggregates: Record<string, DailyActivityAggregate>,
  nowMs = Date.now(),
  dayStartHour = DEFAULT_DAY_START_HOUR,
  retentionDays = DAILY_AGGREGATE_RETENTION_DAYS,
): Record<string, DailyActivityAggregate> {
  const refDayKey = getStudyDayKey(nowMs, dayStartHour);
  const next: Record<string, DailyActivityAggregate> = {};
  for (const [dayKey, agg] of Object.entries(aggregates)) {
    const age = getDayKeyAgeDays(dayKey, refDayKey);
    if (age >= -1 && age < retentionDays) {
      next[dayKey] = agg;
    }
  }
  return next;
}
