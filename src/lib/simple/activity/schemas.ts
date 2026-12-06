import { z } from "zod";

export const STUDY_AREAS = [
  "listening",
  "reading",
  "typing",
  "vocabulary",
  "grammar",
  "writing",
  "speaking",
  "exams",
  "mistakes",
  "other",
] as const;

export const studyAreaSchema = z.enum(STUDY_AREAS);
export type StudyArea = z.infer<typeof studyAreaSchema>;

export const ACTIVITY_EVENT_TYPES = [
  "session_start",
  "session_end",
  "session_pause",
  "session_resume",
  "session_exit",
  "session_restart",
  "step_start",
  "step_end",
  "active_time",
  "item_answered",
  "typing_phrase",
  "word_picked",
  "word_added",
  "word_practiced",
  "pronunciation_score",
  "listening_tick",
  "reading_page",
  "writing_submitted",
  "speaking_recorded",
  "exam_finished",
  "mistake_created",
  "mistake_improved",
  "mistake_fixed",
  "route_visit",
  "library_story_opened",
  "grammar_lab_session",
] as const;

export const activityEventTypeSchema = z.enum(ACTIVITY_EVENT_TYPES);
export type ActivityEventType = z.infer<typeof activityEventTypeSchema>;

export const activityEventSchema = z.object({
  id: z.string().min(1),
  ts: z.number().nonnegative(),
  dayKey: z.string().min(10),
  type: activityEventTypeSchema,
  area: studyAreaSchema.default("other"),
  stageId: z.string().optional(),
  step: z.number().int().min(1).max(10).optional(),
  route: z.string().optional(),
  seconds: z.number().nonnegative().optional(),
  timeMs: z.number().nonnegative().optional(),
  correct: z.boolean().optional(),
  itemType: z.string().optional(),
  skill: z.string().optional(),
  ruleId: z.number().int().nullable().optional(),
  ruleTitle: z.string().optional(),
  wordId: z.string().nullable().optional(),
  word: z.string().nullable().optional(),
  prompt: z.string().optional(),
  sentence: z.string().optional(),
  accuracyPct: z.number().min(0).max(100).optional(),
  wpm: z.number().nonnegative().optional(),
  errors: z.number().int().nonnegative().optional(),
  scorePct: z.number().min(0).max(100).optional(),
  pageNumber: z.number().int().positive().optional(),
  wordCount: z.number().int().nonnegative().optional(),
  questionsAnswered: z.number().int().nonnegative().optional(),
  overallPct: z.number().min(0).max(100).optional(),
  bySkill: z.record(z.string(), z.number().min(0).max(100)).optional(),
  speakingSkipped: z.boolean().optional(),
  mistakeId: z.string().optional(),
  mistakeKind: z.string().optional(),
  storyId: z.string().optional(),
  storyTitle: z.string().optional(),
  ruleIds: z.array(z.number().int()).optional(),
  exerciseTypes: z.array(z.string()).optional(),
  movedToStrong: z.boolean().optional(),
  reason: z.string().optional(),
  action: z.enum(["start", "finish"]).optional(),
});

export type ActivityEvent = z.infer<typeof activityEventSchema>;

export const dailyRuleStatSchema = z.object({
  ruleId: z.number().int(),
  ruleTitle: z.string(),
  attempts: z.number().int().nonnegative(),
  correct: z.number().int().nonnegative(),
  accuracyPct: z.number().min(0).max(100),
});
export type DailyRuleStat = z.infer<typeof dailyRuleStatSchema>;

export const dailySkillStatSchema = z.object({
  attempts: z.number().int().nonnegative(),
  correct: z.number().int().nonnegative(),
  accuracyPct: z.number().min(0).max(100),
});
export type DailySkillStat = z.infer<typeof dailySkillStatSchema>;

export const dailyHighlightSchema = z.object({
  label: z.string(),
  detail: z.string(),
  accuracyPct: z.number().min(0).max(100),
  ruleId: z.number().int().nullable().optional(),
  word: z.string().nullable().optional(),
});
export type DailyHighlight = z.infer<typeof dailyHighlightSchema>;

export const dailySuggestionSchema = z.object({
  id: z.string(),
  text: z.string(),
  route: z.string(),
  metric: z.string().optional(),
});
export type DailySuggestion = z.infer<typeof dailySuggestionSchema>;

export const dailyHourBucketSchema = z.object({
  hour: z.number().int().min(0).max(23),
  label: z.string(),
  activeSeconds: z.number().nonnegative(),
  activeMinutes: z.number().nonnegative(),
});
export type DailyHourBucket = z.infer<typeof dailyHourBucketSchema>;

export const dailyComparisonYesterdaySchema = z.object({
  hasYesterdayData: z.boolean(),
  activeMinutesDelta: z.number(),
  accuracyDelta: z.number().nullable(),
  wordsDelta: z.number(),
});

export const dailyComparison7DayAvgSchema = z.object({
  daysCount: z.number().int().nonnegative(),
  avgMinutes: z.number().nonnegative(),
  avgAccuracy: z.number().nullable(),
  activeMinutesDelta: z.number(),
  accuracyDelta: z.number().nullable(),
  wordsDelta: z.number(),
});

export const dailyActivityAggregateSchema = z.object({
  dayKey: z.string().min(10),
  generatedAt: z.string(),
  finishedByUser: z.boolean().default(false),
  goalMinutes: z.number().int().positive(),
  activeMinutes: z.number().nonnegative(),
  activeSeconds: z.number().nonnegative(),
  goalResult: z.enum(["reached", "partly", "not_reached"]),
  verdictLine: z.string(),
  stagesCompleted: z.number().int().nonnegative(),
  stepsCompleted: z.number().int().nonnegative(),
  itemsAnswered: z.number().int().nonnegative(),
  itemsCorrect: z.number().int().nonnegative(),
  overallAccuracyPct: z.number().min(0).max(100),
  wordsLearned: z.number().int().nonnegative(),
  wordsPicked: z.number().int().nonnegative(),
  wordsAdded: z.number().int().nonnegative(),
  wordsPracticed: z.number().int().nonnegative(),
  wordsMovedToStrong: z.array(z.string()).default([]),
  grammarRulesTouched: z.array(dailyRuleStatSchema).default([]),
  typingAccuracyPct: z.number().min(0).max(100),
  typingWpm: z.number().nonnegative(),
  typingPhrasesCount: z.number().int().nonnegative().default(0),
  writingWords: z.number().int().nonnegative(),
  writingQuestionsAnswered: z.number().int().nonnegative(),
  speakingSeconds: z.number().nonnegative(),
  speakingMinutes: z.number().nonnegative(),
  speakingWords: z.number().int().nonnegative(),
  listeningSeconds: z.number().nonnegative().default(0),
  readingPages: z.number().int().nonnegative().default(0),
  mistakesCreated: z.number().int().nonnegative(),
  mistakesImproved: z.number().int().nonnegative(),
  mistakesFixed: z.number().int().nonnegative(),
  streakDays: z.number().int().nonnegative(),
  timeByAreaSec: z.record(z.string(), z.number().nonnegative()).default({}),
  skillAccuracy: z.record(z.string(), dailySkillStatSchema).default({}),
  bestStrengths: z.array(dailyHighlightSchema).default([]),
  worstWeakSpots: z.array(dailyHighlightSchema).default([]),
  whatImproved: z.array(z.string()).default([]),
  whatNeedsWork: z.array(z.string()).default([]),
  tomorrowSuggestions: z.array(dailySuggestionSchema).default([]),
  hourlyTimeline: z.array(dailyHourBucketSchema).default([]),
  comparisonYesterday: dailyComparisonYesterdaySchema,
  comparison7DayAvg: dailyComparison7DayAvgSchema,
});

export type DailyActivityAggregate = z.infer<typeof dailyActivityAggregateSchema>;
