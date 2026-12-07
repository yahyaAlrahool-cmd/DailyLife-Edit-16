import { z } from "zod";
import { fsrsCardRecordSchema } from "@/services/learningPath.schemas";
import { activityEventSchema, dailyActivityAggregateSchema } from "@/lib/simple/activity/schemas";

export * from "@/lib/simple/activity/schemas";

/* ---------------- External JSON Data Schemas (public/data/*.json) ---------------- */

export const word350PosSchema = z.enum(["core", "noun", "verb", "adjective"]);
export type Word350Pos = z.infer<typeof word350PosSchema>;

export const word350EntrySchema = z.object({
  id: z.string().min(1),
  word: z.string().min(1),
  pos: word350PosSchema,
  arMeaning: z.string().nullable(),
  exampleEn: z.string().nullable(),
  exampleAr: z.string().nullable(),
  needsReview: z.boolean(),
  synonyms: z.array(z.string().min(1)).optional(),
});
export type Word350Entry = z.infer<typeof word350EntrySchema>;
export const words350FileSchema = z.array(word350EntrySchema).min(1);

export const oxfordWordSchema = z.object({
  word: z.string().min(1),
  pos: z.string().min(1),
  cefr: z.enum(["A1", "A2", "B1", "B2", "C1"]),
});
export type OxfordWord = z.infer<typeof oxfordWordSchema>;
export const oxfordLevelsFileSchema = z.array(oxfordWordSchema).min(1);

export const grammarExampleSchema = z.object({
  en: z.string().min(1),
  ar: z.string().nullable(),
});
export type GrammarExample = z.infer<typeof grammarExampleSchema>;

export const grammarRuleSchema = z.object({
  id: z.number().int().min(1).max(17),
  titleEn: z.string().min(1),
  titleAr: z.string().nullable(),
  formula: z.string().min(1),
  usage: z.string().min(1),
  examples: z.array(grammarExampleSchema).min(1),
});
export type GrammarRule = z.infer<typeof grammarRuleSchema>;
export const grammarRulesFileSchema = z.array(grammarRuleSchema).length(17);

export const authoredGrammarItemSchema = z
  .object({
    id: z.string().min(1),
    ruleId: z.number().int().min(1).max(17),
    ruleTitle: z.string().min(1).optional(),
    type: z.enum(["fill_gap", "word_order", "scramble", "fix_error"]),
    prompt: z.string().min(1),
    hint: z.string().optional(),
    options: z.array(z.string().min(1)).min(2),
    correctAnswer: z.string().min(1),
    explanation: z.string().optional(),
    wrongReasons: z.record(z.string(), z.string().min(1)),
  })
  .superRefine((item, ctx) => {
    const correctNorm = item.correctAnswer.trim().toLowerCase();
    for (const opt of item.options) {
      if (opt.trim().toLowerCase() === correctNorm) continue;
      const reason = item.wrongReasons[opt]?.trim();
      if (!reason) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["wrongReasons", opt],
          message: `Authored distractor "${opt}" must include a non-empty whyWrong explanation.`,
        });
      }
    }
  });
export type AuthoredGrammarItemRecord = z.infer<typeof authoredGrammarItemSchema>;

export const weeklyPlanDaySchema = z.object({
  week: z.number().int().min(1).max(4),
  day: z.number().int().min(1).max(7),
  words: z.string().min(1),
  grammar: z.string().min(1),
  practice: z.string().min(1),
  minutes: z.number().int().positive(),
});
export type WeeklyPlanDay = z.infer<typeof weeklyPlanDaySchema>;

export const weeklyPlanFileSchema = z.object({
  title: z.string().min(1),
  subtitle: z.string().min(1),
  days: z.array(weeklyPlanDaySchema).min(7),
});
export type WeeklyPlanData = z.infer<typeof weeklyPlanFileSchema>;

export const catalogTypeSchema = z.enum(["story", "book", "podcast", "grammar", "other"]);
export type CatalogType = z.infer<typeof catalogTypeSchema>;

export const catalogItemSchema = z.object({
  id: z.string().min(1),
  type: catalogTypeSchema,
  title: z.string().min(1),
  level: z.enum(["A1", "A2", "B1", "B2"]).nullable(),
  series: z.string().nullable(),
  parts: z.array(z.string().min(1)),
  audioUrl: z.string().nullable(),
  coverUrl: z.string().nullable(),
  chapters: z
    .array(
      z.object({
        title: z.string().min(1),
        partIds: z.array(z.string().min(1)),
      }),
    )
    .optional(),
});
export type CatalogItem = z.infer<typeof catalogItemSchema>;
export const catalogFileSchema = z.array(catalogItemSchema).min(1);

export const storySentenceSchema = z.object({
  text: z.string().min(1),
  startMs: z.number().nonnegative().nullable().default(null),
  endMs: z.number().nonnegative().nullable().default(null),
  newWords: z.array(z.string()).default([]),
  arabic: z.string().nullable().default(null),
});
export type StorySentence = z.infer<typeof storySentenceSchema>;

export const storyPageSchema = z.object({
  pageNumber: z.number().int().positive(),
  text: z.string().min(1),
  imageUrl: z.string().nullable().default(null),
  phrases: z.array(z.string().min(1)).default([]),
});
export type StoryPage = z.infer<typeof storyPageSchema>;

export const storyPartSchema = z.object({
  id: z.string().min(1),
  storyId: z.string().min(1),
  partNumber: z.number().int().positive(),
  title: z.string().min(1),
  level: z.enum(["A1", "A2", "B1", "B2"]),
  audioUrl: z.string().nullable().default(null),
  coverUrl: z.string().nullable().optional(),
  durationSec: z.number().positive().nullable().optional().default(null),
  sentences: z.array(storySentenceSchema).min(1),
  pages: z.array(storyPageSchema).default([]),
  writingQuestions: z.array(z.string().min(1)).default([]),
  speakingPrompt: z
    .string()
    .default("Talk about what happened in this part and use the new words."),
  grammarStageId: z.number().int().min(1).max(116).default(1),
});
export type StoryPart = z.infer<typeof storyPartSchema>;

/* ---------------- SimpleStore Persistence Schemas ---------------- */

export const motionSettingSchema = z.enum(["always", "device", "reduce"]);
export type MotionSetting = z.infer<typeof motionSettingSchema>;

export const pickWordsLayoutSchema = z.enum(["pages", "scroll"]);
export type PickWordsLayout = z.infer<typeof pickWordsLayoutSchema>;

export const skipIntervalSecSchema = z.union([
  z.literal(5),
  z.literal(10),
  z.literal(15),
  z.literal(30),
]);
export type SkipIntervalSec = z.infer<typeof skipIntervalSecSchema>;

export const simpleSettingsSchema = z.object({
  dailyGoalMinutes: z.number().int().min(30).max(360).default(120),
  dayStartHour: z.number().int().min(0).max(12).default(4),
  uiLang: z.enum(["en", "ar"]).default("en"),
  showArabic: z.boolean().default(true),
  showDraftArabic: z.boolean().default(true),
  showVerifiedArabic: z.boolean().default(true),
  autoAdvance: z.boolean().default(true),
  fullscreenSessions: z.boolean().default(true),
  motion: motionSettingSchema.optional().default("always"),
  reduceMotion: z.boolean().default(false),
  audioSpeed: z.union([z.literal(0.75), z.literal(1), z.literal(1.25)]).default(1),
  skipIntervalSec: skipIntervalSecSchema.optional().default(5),
  textSizeLevel: z.number().int().min(1).max(15).optional().default(5),
  pickWordsLayout: pickWordsLayoutSchema.optional().default("pages"),
});
export type SimpleSettings = z.infer<typeof simpleSettingsSchema>;

export const wordStatusSchema = z.enum(["New", "Learning", "Strong", "Due"]);
export type WordStatus = z.infer<typeof wordStatusSchema>;

export const wordSourceTagSchema = z.object({
  stageId: z.string().min(1),
  part: z.number().int().positive(),
  stepName: z.string().min(1),
  sentenceText: z.string().optional(),
});
export type WordSourceTag = z.infer<typeof wordSourceTagSchema>;

export const myWordRecordSchema = z.object({
  id: z.string().min(1),
  word: z.string().min(1),
  pos: z.string().default("word"),
  meaningEn: z.string().min(1),
  meaningAr: z.string().nullable().default(null),
  examples: z.array(z.string().min(1)).default([]),
  audioUrl: z.string().nullable().default(null),
  source: wordSourceTagSchema,
  status: wordStatusSchema.default("New"),
  fsrsCard: fsrsCardRecordSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MyWordRecord = z.infer<typeof myWordRecordSchema>;

export const speakingReportSchema = z.object({
  transcript: z.string(),
  strengths: z.array(z.string()),
  needsWork: z.array(z.string()),
  doNext: z.array(z.string()),
  source: z.enum(["tutor", "local_fallback"]),
  createdAt: z.string(),
});
export type SpeakingReport = z.infer<typeof speakingReportSchema>;

export const stepStatSchema = z.object({
  step: z.number().int().min(1).max(10),
  name: z.string(),
  elapsedSec: z.number().nonnegative(),
  accuracyPct: z.number().min(0).max(100),
  completed: z.boolean(),
});
export type StepStat = z.infer<typeof stepStatSchema>;

export const skillAccuracySchema = z.object({
  listening: z.number().min(0).max(100),
  words: z.number().min(0).max(100),
  reading: z.number().min(0).max(100),
  grammar: z.number().min(0).max(100),
  writing: z.number().min(0).max(100),
  speaking: z.number().min(0).max(100),
});
export type SkillAccuracy = z.infer<typeof skillAccuracySchema>;

export const stageReportRecordSchema = z.object({
  sessionId: z.string().min(1),
  stageId: z.string().min(1),
  stageTitle: z.string().min(1),
  completedAt: z.string(),
  totalDurationSec: z.number().nonnegative(),
  overallAccuracyPct: z.number().min(0).max(100),
  typingAccuracyPct: z.number().min(0).max(100),
  typingWpm: z.number().nonnegative(),
  missedWords: z.array(z.string()),
  missedSentences: z.array(z.string()),
  grammarByRule: z.record(z.string(), z.number().min(0).max(100)),
  examBySkill: skillAccuracySchema,
  speakingReport: speakingReportSchema.nullable(),
  strengths: z.array(z.string()),
  weaknesses: z.array(z.string()),
  nearImprovements: z.array(z.string()),
  farImprovements: z.array(z.string()),
  stepStats: z.array(stepStatSchema),
  newMistakesCount: z.number().int().nonnegative().optional(),
  speakingSkipped: z.boolean().optional(),
});
export type StageReportRecord = z.infer<typeof stageReportRecordSchema>;

export const examAnswerRecordSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("mcq"),
    index: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal("typed"),
    text: z.string(),
    errorCount: z.number().int().nonnegative().optional(),
    complete: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("order"),
    tokens: z.array(z.string()),
    text: z.string(),
  }),
  z.object({
    kind: z.literal("writing"),
    text: z.string(),
  }),
  z.object({
    kind: z.literal("speaking"),
    transcript: z.string(),
    skipped: z.boolean().optional(),
  }),
]);
export type ExamAnswerRecord = z.infer<typeof examAnswerRecordSchema>;

export const stageStepResumeSchema = z.object({
  listenElapsedMs: z.number().nonnegative().optional(),
  subtitleIndex: z.number().int().nonnegative().optional(),
  wordPracticeIndex: z.number().int().nonnegative().optional(),
  writeSentenceIndex: z.number().int().nonnegative().optional(),
  completedWriteIndices: z.array(z.number().int().nonnegative()).optional(),
  step5Mode: z.enum(["read", "type", "readAlong"]).optional(),
  step5PageIndex: z.number().int().nonnegative().optional(),
  typingSource: z.enum(["phrases", "sentences"]).optional(),
  typingPromptIndex: z.number().int().nonnegative().optional(),
  typingValue: z.string().optional(),
  completedTypingIndices: z.array(z.number().int().nonnegative()).optional(),
  grammarShowingIntro: z.boolean().optional(),
  grammarItemIndex: z.number().int().nonnegative().optional(),
  examQuestionIndex: z.number().int().nonnegative().optional(),
  examAnswers: z
    .record(z.string(), z.union([z.number().int().nonnegative(), examAnswerRecordSchema]))
    .optional(),
});
export type StageStepResume = z.infer<typeof stageStepResumeSchema>;

export const stageSessionStateSchema = z.object({
  stageId: z.string().min(1),
  currentStep: z.number().int().min(1).max(10).default(1),
  startedAt: z.string(),
  updatedAt: z.string(),
  activeElapsedSec: z.number().nonnegative().default(0),
  pickedWords: z.array(z.string()).default([]),
  practicedWords: z.array(z.string()).default([]),
  typingAccuracyPct: z.number().min(0).max(100).default(100),
  typingWpm: z.number().nonnegative().default(0),
  missedWords: z.array(z.string()).default([]),
  missedSentences: z.array(z.string()).default([]),
  grammarCorrectCount: z.number().int().nonnegative().default(0),
  grammarTotalCount: z.number().int().nonnegative().default(0),
  writingDrafts: z.array(z.string()).default([]),
  speakingTranscript: z.string().default(""),
  speakingElapsedSec: z.number().nonnegative().default(0),
  speakingReport: speakingReportSchema.nullable().default(null),
  stepStats: z.array(stepStatSchema).default([]),
  examResultBySkill: skillAccuracySchema.nullable().default(null),
  completed: z.boolean().default(false),
  currentItemIndex: z.number().int().nonnegative().optional(),
  currentItemTotal: z.number().int().nonnegative().optional(),
  stepState: stageStepResumeSchema.optional(),
});
export type StageSessionState = z.infer<typeof stageSessionStateSchema>;

export const grammarRuleLessonPageSchema = z.enum([
  "overview",
  "discover",
  "categories",
  "practice",
  "quick_check",
  "complete",
]);
export type GrammarRuleLessonPage = z.infer<typeof grammarRuleLessonPageSchema>;

export const grammarRuleLessonStageSchema = z.enum([
  "discover",
  "categories",
  "practice",
  "quick_check",
]);
export type GrammarRuleLessonStage = z.infer<typeof grammarRuleLessonStageSchema>;

export const grammarRuleLessonProgressSchema = z.object({
  ruleId: z.number().int().min(1).max(17),
  currentPage: grammarRuleLessonPageSchema.default("overview"),
  completedStages: z.array(grammarRuleLessonStageSchema).default([]),
  practiceCompletedIndices: z.array(z.number().int().nonnegative()).default([]),
  quickCheckScore: z.number().int().min(0).max(5).nullable().default(null),
  quickCheckPassed: z.boolean().default(false),
  ruleCompleted: z.boolean().default(false),
  elapsedSec: z.number().nonnegative().default(0),
  updatedAt: z.string().optional(),
});
export type GrammarRuleLessonProgress = z.infer<typeof grammarRuleLessonProgressSchema>;

export const grammarProgressStateSchema = z.object({
  completedGrammarStageIds: z.array(z.number().int().min(1).max(116)).default([]),
  ruleAccuracy: z.record(z.string(), z.number().min(0).max(100)).default({}),
  ruleAttempts: z.record(z.string(), z.number().int().nonnegative()).default({}),
  ruleFsrsCards: z.record(z.string(), fsrsCardRecordSchema).default({}),
  ruleLessons: z.record(z.string(), grammarRuleLessonProgressSchema).optional(),
});
export type GrammarProgressState = z.infer<typeof grammarProgressStateSchema>;

export const simpleProgressSchema = z.object({
  currentLevel: z.enum(["A1", "A2", "B1", "B2"]).default("A1"),
  currentStageNumber: z.number().int().positive().default(1),
  activeStageId: z.string().default("my-first-day-p1"),
  completedStageIds: z.array(z.string()).default([]),
  streakDays: z.number().int().nonnegative().default(0),
  lastStudyUtcDay: z.string().nullable().default(null),
  minutesByDay: z.record(z.string(), z.number().nonnegative()).default({}),
  completedPlanDays: z.array(z.string()).default([]),
  dismissedReportDayKey: z.string().nullable().default(null),
  placementResult: z
    .object({
      completedAt: z.string(),
      overallStartStage: z.string(),
      placedLevel: z.enum(["A1", "A2", "B1", "B2"]),
      placedStageNumber: z.number().int().positive(),
      reinforcementSkill: z.string(),
      advisoryNotes: z.array(z.string()),
      skillSummary: z.record(
        z.string(),
        z.object({
          band: z.string(),
          scorePct: z.number(),
          advisoryOnly: z.boolean(),
        }),
      ),
    })
    .nullable()
    .optional()
    .default(null),
  devUnlockAllStages: z.boolean().default(false),
  devFpsOverlay: z.boolean().default(false),
});
export type SimpleProgress = z.infer<typeof simpleProgressSchema>;

export const mistakeKindSchema = z.enum([
  "grammar",
  "wordQuiz",
  "exam",
  "listening",
  "order",
  "scramble",
  "typing",
  "pronunciation",
  "word",
  "reading",
  "block",
]);
export type MistakeKind = z.infer<typeof mistakeKindSchema>;

export const mistakeStatusSchema = z.enum(["Open", "Improving", "Fixed"]);
export type MistakeStatus = z.infer<typeof mistakeStatusSchema>;

export const mistakeItemSnapshotSchema = z.object({
  exerciseType: z
    .enum([
      "fill_gap",
      "word_order",
      "scramble",
      "fix_error",
      "word_quiz",
      "exam_mcq",
      "typing",
      "pronunciation",
    ])
    .default("fill_gap"),
  prompt: z.string(),
  options: z.array(z.string()).default([]),
  correctAnswer: z.string(),
  orderedTokens: z.array(z.string()).optional(),
  scrambledLetters: z.array(z.string()).optional(),
  sentence: z.string().optional(),
  audioText: z.string().optional(),
  hint: z.string().optional(),
  formula: z.string().optional(),
  wrongReasons: z.record(z.string(), z.string()).optional(),
  word: z.string().optional(),
});
export type MistakeItemSnapshot = z.infer<typeof mistakeItemSnapshotSchema>;

export const mistakeRecordSchema = z.object({
  id: z.string().min(1),
  kind: mistakeKindSchema,
  prompt: z.string().min(1),
  userAnswer: z.string().min(1),
  correctAnswer: z.string().min(1),
  whyWrong: z.string().nullable().default(null),
  whyRight: z.string().nullable().default(null),
  why: z.string().nullable().default(null),
  tip: z.string().nullable().default(null),
  patternTag: z.string().nullable().default(null),
  arWhy: z.string().nullable().default(null),
  ruleId: z.number().int().nullable().default(null),
  wordId: z.string().nullable().default(null),
  word: z.string().nullable().default(null),
  stageId: z.string().nullable().default(null),
  sourceLabel: z.string().min(1),
  itemSnapshot: mistakeItemSnapshotSchema.nullable().default(null),
  count: z.number().int().positive().default(1),
  timesWrong: z.number().int().positive().default(1),
  lastWrongDate: z.string().optional(),
  status: mistakeStatusSchema.default("Open"),
  correctStreakDays: z.array(z.string()).default([]),
  fsrsCard: fsrsCardRecordSchema.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MistakeRecord = z.infer<typeof mistakeRecordSchema>;

export const simpleStoreSnapshotSchema = z.object({
  version: z.literal(2).default(2),
  settings: simpleSettingsSchema,
  progress: simpleProgressSchema,
  myWords: z.array(myWordRecordSchema).default([]),
  stageStates: z.record(z.string(), stageSessionStateSchema).default({}),
  reports: z.array(stageReportRecordSchema).default([]),
  grammar: grammarProgressStateSchema,
  mistakes: z.array(mistakeRecordSchema).default([]),
  activityEvents: z.array(activityEventSchema).default([]),
  dailyAggregates: z.record(z.string(), dailyActivityAggregateSchema).default({}),
});
export type SimpleStoreSnapshot = z.infer<typeof simpleStoreSnapshotSchema>;
