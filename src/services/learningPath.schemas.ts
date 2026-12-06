import { z } from "zod";

export const cefrBandSchema = z.enum(["pre-A1", "A1", "A2", "B1", "B2", "B2+"]);
export type CefrBand = z.infer<typeof cefrBandSchema>;

export const pathLevelSchema = z.enum(["A1", "A2", "B1", "B2"]);
export type PathLevel = z.infer<typeof pathLevelSchema>;

export const skillKeySchema = z.enum([
  "reading",
  "listening",
  "grammar",
  "vocabulary",
  "speaking",
  "writing",
]);
export type SkillKey = z.infer<typeof skillKeySchema>;

export const skillEstimateSchema = z.object({
  band: cefrBandSchema,
  scorePct: z.number().min(0).max(100),
  confidence: z.number().min(0).max(1),
  advisoryOnly: z.boolean().default(false),
  updatedAt: z.string(),
});
export type SkillEstimate = z.infer<typeof skillEstimateSchema>;

/** Explicit optional keys per skill so unassessed skills remain valid under strict TS + Zod 3.25. */
export const skillProfileSchema = z
  .object({
    reading: skillEstimateSchema,
    listening: skillEstimateSchema,
    grammar: skillEstimateSchema,
    vocabulary: skillEstimateSchema,
    speaking: skillEstimateSchema,
    writing: skillEstimateSchema,
  })
  .partial();
export type SkillProfile = z.infer<typeof skillProfileSchema>;

/* ---------------- Placement Test Schemas ---------------- */

export const placementItemTypeSchema = z.enum([
  "multiple_choice",
  "listening_mcq",
  "reading_mcq",
  "cloze",
]);

export const placementItemSchema = z.object({
  id: z.string().min(1),
  skill: z.enum(["reading", "listening", "grammar", "vocabulary"]),
  cefrBand: cefrBandSchema,
  type: placementItemTypeSchema,
  stimulus: z.string().min(1),
  passage: z.string().optional(),
  audioRef: z.string().nullable().default(null),
  options: z.array(z.string().min(1)).min(2),
  answer: z.string().min(1),
});
export type PlacementItem = z.infer<typeof placementItemSchema>;

export const placementWritingTaskSchema = z.object({
  id: z.string().min(1),
  skill: z.literal("writing"),
  prompt: z.string().min(1),
  minWords: z.number().int().positive(),
  targetHints: z.array(z.string()),
});

export const placementSpeakingTaskSchema = z.object({
  id: z.string().min(1),
  skill: z.literal("speaking"),
  prompt: z.string().min(1),
  sampleResponse: z.string().min(1),
  minWords: z.number().int().positive(),
});

export const placementStepHistorySchema = z.object({
  itemId: z.string().min(1),
  skill: skillKeySchema,
  band: cefrBandSchema,
  correct: z.boolean(),
  scorePct: z.number().min(0).max(100),
});

export const placementAdaptiveStateSchema = z.object({
  currentBand: cefrBandSchema,
  staircaseHistory: z.array(placementStepHistorySchema),
  perSkillEstimates: skillProfileSchema,
  answeredIds: z.array(z.string()),
  stopRule: z.object({
    maxItems: z.number().int().positive(),
    minItemsPerCoreSkill: z.number().int().positive(),
    stopReason: z.enum(["in_progress", "max_items", "converged", "completed"]),
  }),
  confidence: z.number().min(0).max(1),
  completed: z.boolean(),
});
export type PlacementAdaptiveState = z.infer<typeof placementAdaptiveStateSchema>;

export const placementAttemptSchema = z.object({
  id: z.string().min(1),
  completedAt: z.string(),
  skillProfile: skillProfileSchema,
  overallStartStage: z.string().min(1),
  reinforcementSkill: skillKeySchema,
  advisoryNotes: z.array(z.string()),
});
export type PlacementAttempt = z.infer<typeof placementAttemptSchema>;

/* ---------------- AI Whiteboard Card Schemas ---------------- */

export const boardExplanationCardSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("explanation"),
  title: z.string().min(1),
  ruleSummary: z.string().min(1),
  examples: z
    .array(
      z.object({
        en: z.string().min(1),
        highlight: z.string().optional(),
        note: z.string().optional(),
      }),
    )
    .min(1),
  arabicHint: z.string().nullable().default(null),
});

export const boardComparisonCardSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("comparison"),
  title: z.string().min(1),
  leftLabel: z.string().min(1),
  rightLabel: z.string().min(1),
  rows: z
    .array(
      z.object({
        left: z.string().min(1),
        right: z.string().min(1),
        difference: z.string().min(1),
      }),
    )
    .min(1),
});

export const boardSoundWordCardSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("sound_word"),
  word: z.string().min(1),
  ipa: z.string().nullable().default(null),
  englishDefinition: z.string().min(1),
  synonyms: z.array(z.string()),
  sentence: z.string().min(1),
  arabicHint: z.string().nullable().default(null),
  audioRef: z.string().nullable().default(null),
});

export const boardExerciseCardSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("exercise"),
  format: z.enum(["multiple_choice", "fill_blank", "order_words"]),
  prompt: z.string().min(1),
  options: z.array(z.string()),
  correctAnswer: z.string().min(1),
  explanation: z.string().min(1),
});

export const boardWordFamilyCardSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("word_family"),
  baseWord: z.string().min(1),
  members: z
    .array(
      z.object({
        word: z.string().min(1),
        affix: z.string().min(1),
        partOfSpeech: z.string().min(1),
        dictionaryVerified: z.literal(true),
      }),
    )
    .min(1),
});

export const boardCardSchema = z.discriminatedUnion("kind", [
  boardExplanationCardSchema,
  boardComparisonCardSchema,
  boardSoundWordCardSchema,
  boardExerciseCardSchema,
  boardWordFamilyCardSchema,
]);
export type BoardCard = z.infer<typeof boardCardSchema>;

/* ---------------- Unit Payloads & Stage Units ---------------- */

export const storySegmentRefSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  start_ms: z.number().int().nonnegative(),
  end_ms: z.number().int().positive(),
  confidence: z.number().min(0).max(1),
});
export type StorySegmentRef = z.infer<typeof storySegmentRefSchema>;

export const tapWordEntrySchema = z.object({
  word: z.string().min(1),
  normalized: z.string().min(1),
  englishDefinition: z.string().min(1),
  synonyms: z.array(z.string()),
  arabicHint: z.string().nullable().default(null),
  sentence: z.string().min(1),
  wordAudioRef: z.string().nullable().default(null),
  sentenceAudioRef: z.string().nullable().default(null),
});
export type TapWordEntry = z.infer<typeof tapWordEntrySchema>;

export const mcqQuestionSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(1),
  options: z.array(z.string().min(1)).min(2),
  correctAnswer: z.string().min(1),
  explanation: z.string().min(1),
});

export const grammarPayloadSchema = z.object({
  kind: z.literal("grammar_rule"),
  grammarTopic: z.string().min(1),
  boardCards: z.array(boardCardSchema).min(1),
  quizItems: z.array(mcqQuestionSchema).min(1),
});

export const personalWordPracticeItemSchema = z.object({
  id: z.string().min(1),
  word: z.string().min(1),
  partOfSpeech: z.string().min(1),
  definition: z.string().min(1),
  synonyms: z.array(z.string()),
  arabicHint: z.string().nullable().default(null),
  exampleSentences: z.array(z.string().min(1)).min(1),
  audioRef: z.string().nullable().default(null),
  practiceSteps: z.tuple([
    z.literal("listen"),
    z.literal("spell"),
    z.literal("speak"),
    z.literal("sentences"),
    z.literal("test"),
  ]),
});
export type PersonalWordPracticeItem = z.infer<typeof personalWordPracticeItemSchema>;

export const personalWordsPayloadSchema = z.object({
  kind: z.literal("personal_words"),
  maxWords: z.literal(3),
  coreStageWords: z.array(personalWordPracticeItemSchema).min(1),
});

export const listeningGuidedPayloadSchema = z.object({
  kind: z.literal("listening_guided"),
  source: z.literal("story_segments"),
  storyId: z.string().min(1),
  storyTitle: z.string().min(1),
  isMockTiming: z.boolean().default(true),
  audioRef: z.string().nullable().default(null),
  segments: z.array(storySegmentRefSchema).min(1),
  comprehensionQuestions: z.array(mcqQuestionSchema).min(3).max(5),
  glossary: z.array(tapWordEntrySchema),
  dictationSentences: z.array(z.string().min(1)).default([]),
});

export const shadowingPayloadSchema = z.object({
  kind: z.literal("shadowing"),
  storyId: z.string().min(1),
  maxAttempts: z.number().int().min(1).max(10).default(3),
  passThresholdPct: z.number().min(50).max(100).default(75),
  sentences: z
    .array(
      z.object({
        id: z.string().min(1),
        text: z.string().min(1),
        audioRef: z.string().nullable().default(null),
      }),
    )
    .min(1),
});

export const listeningFinalPayloadSchema = z.object({
  kind: z.literal("listening_final"),
  source: z.literal("story_segments"),
  storyId: z.string().min(1),
  storyTitle: z.string().min(1),
  audioRef: z.string().nullable().default(null),
  segments: z.array(storySegmentRefSchema).min(1),
  summaryPrompt: z.string().min(1),
  checkQuestion: mcqQuestionSchema,
});

export const blockItemSchema = z.object({
  id: z.string().min(1),
  frame: z.string().min(1),
  arabicHint: z.string().nullable().default(null),
  exampleSentence: z.string().min(1),
  slots: z.array(
    z.object({
      slotName: z.string().min(1),
      allowedWords: z.array(z.string().min(1)).min(1),
    }),
  ),
  templateTokens: z.array(z.string().min(1)).min(2),
});
export type BlockItem = z.infer<typeof blockItemSchema>;

export const blocksPayloadSchema = z.object({
  kind: z.literal("blocks"),
  blocks: z.array(blockItemSchema).min(1),
  drillLevels: z.tuple([
    z.literal("order_template"),
    z.literal("fill_with_my_words"),
    z.literal("free_sentence"),
  ]),
});

export const readingPayloadSchema = z.object({
  kind: z.literal("reading"),
  title: z.string().min(1),
  text: z.string().min(1),
  tokens: z.array(z.string()),
  coverageMetadata: z.object({
    targetMinPct: z.literal(95),
    targetMaxPct: z.literal(98),
    verifiedPct: z.number().min(0).max(100),
    unknownWords: z.array(z.string()),
  }),
  glossary: z.array(tapWordEntrySchema),
  comprehensionQuestions: z.array(mcqQuestionSchema).min(1),
});

export const writingPayloadSchema = z.object({
  kind: z.literal("writing"),
  prompt: z.string().min(1),
  minWords: z.number().int().positive(),
  rubric: z.array(z.string().min(1)).min(1),
  modelAnswer: z.string().min(1),
  targetBlocks: z.array(z.string()),
  arabicHint: z.string().nullable().default(null),
});

export const wordFamilyPayloadSchema = z.object({
  kind: z.literal("word_family"),
  availableFromLevel: z.enum(["A2", "B1", "B2"]),
  affixes: z.array(z.string().min(1)).min(1),
  items: z
    .array(
      z.object({
        baseWord: z.string().min(1),
        affix: z.string().min(1),
        derivedWord: z.string().min(1),
        partOfSpeech: z.string().min(1),
        example: z.string().min(1),
      }),
    )
    .min(1),
});

export const fsrsReviewPayloadSchema = z.object({
  kind: z.literal("fsrs_review"),
  itemTypes: z.array(z.enum(["word", "phrase", "block"])).min(1),
  targetCount: z.number().int().positive(),
});

export const stageTestPartKindSchema = z.enum([
  "stage_test_reading",
  "stage_test_listening",
  "stage_test_grammar_vocab",
  "stage_test_writing",
  "stage_test_speaking",
]);
export type StageTestPartKind = z.infer<typeof stageTestPartKindSchema>;

export const stageTestPartPayloadSchema = z.object({
  kind: stageTestPartKindSchema,
  skillPart: z.enum(["reading", "listening", "grammar_vocab", "writing", "speaking"]),
  minSkillPct: z.literal(60),
  minOverallPct: z.literal(80),
  passageOrStimulus: z.string().min(1),
  questions: z.array(mcqQuestionSchema).default([]),
  retakeQuestions: z.array(mcqQuestionSchema).default([]),
  rubricPrompt: z.string().optional(),
  minWords: z.number().int().positive().optional(),
});

export const unitPayloadSchema = z.discriminatedUnion("kind", [
  grammarPayloadSchema,
  personalWordsPayloadSchema,
  listeningGuidedPayloadSchema,
  shadowingPayloadSchema,
  listeningFinalPayloadSchema,
  blocksPayloadSchema,
  readingPayloadSchema,
  writingPayloadSchema,
  wordFamilyPayloadSchema,
  fsrsReviewPayloadSchema,
  stageTestPartPayloadSchema,
]);
export type UnitPayload = z.infer<typeof unitPayloadSchema>;

export const unitKindSchema = z.enum([
  "grammar_rule",
  "personal_words",
  "listening_guided",
  "shadowing",
  "listening_final",
  "blocks",
  "reading",
  "writing",
  "stage_test_reading",
  "stage_test_listening",
  "stage_test_grammar_vocab",
  "stage_test_writing",
  "stage_test_speaking",
  "word_family",
  "fsrs_review",
]);
export type UnitKind = z.infer<typeof unitKindSchema>;

export const priorityBucketSchema = z.enum([
  "due_review",
  "core_stage",
  "weakest_skill",
  "enrichment",
]);
export type PriorityBucket = z.infer<typeof priorityBucketSchema>;

export const stageUnitSchema = z.object({
  id: z.string().min(1),
  stageId: z.string().min(1),
  orderIndex: z.number().int().nonnegative(),
  prerequisiteUnitIds: z.array(z.string()),
  kind: unitKindSchema,
  priorityBucket: priorityBucketSchema,
  skillFocus: skillKeySchema,
  title: z.string().min(1),
  estimatedMin: z.number().int().min(5).max(20),
  completed: z.boolean().default(false),
  dueCount: z.number().int().nonnegative().optional(),
  payload: unitPayloadSchema,
});
export type StageUnit = z.infer<typeof stageUnitSchema>;

export const stageDefinitionSchema = z.object({
  id: z.string().min(1),
  level: pathLevelSchema,
  stageNumber: z.number().int().positive(),
  title: z.string().min(1),
  description: z.string().min(1),
  wordFamilyEnabled: z.boolean(),
  units: z.array(stageUnitSchema).min(1),
});
export type StageDefinition = z.infer<typeof stageDefinitionSchema>;

/* ---------------- Scheduler Input / Output Schemas ---------------- */

export const schedulerInputSchema = z.object({
  dailyBudgetMin: z.number().int().min(30).max(360),
  minutesStudiedToday: z.number().int().nonnegative().default(0),
  completedTodayUnitIds: z.array(z.string()).default([]),
  weakestSkills: z.array(skillKeySchema),
  dueReviewUnits: z.array(stageUnitSchema),
  coreStageUnits: z.array(stageUnitSchema),
  enrichmentUnits: z.array(stageUnitSchema),
  breakEveryMin: z.number().int().min(60).max(90).default(75),
  breakDurationMin: z.number().int().min(5).max(15).default(10),
  missedDaysSinceLastStudy: z.number().int().nonnegative().default(0),
});
export type SchedulerInput = z.infer<typeof schedulerInputSchema>;

export const scheduledItemSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("unit"),
    unit: stageUnitSchema,
    allocatedMin: z.number().int().min(5).max(20),
    reason: priorityBucketSchema,
  }),
  z.object({
    type: z.literal("break"),
    durationMin: z.number().int().positive(),
    afterStudyMin: z.number().int().positive(),
    message: z.string().min(1),
  }),
]);
export type ScheduledItem = z.infer<typeof scheduledItemSchema>;

export const schedulerOutputSchema = z.object({
  dailyBudgetMin: z.number().int().min(30).max(360),
  remainingBudgetMin: z.number().int().nonnegative(),
  todayPlan: z.array(scheduledItemSchema),
  plannedStudyMin: z.number().int().nonnegative(),
  plannedBreakMin: z.number().int().nonnegative(),
  unusedBudgetMin: z.number().int().nonnegative(),
  deferredUnitIds: z.array(z.string()),
  remainingStageMin: z.number().int().nonnegative(),
  daysToCompleteStage: z.number().int().nonnegative(),
  rescheduledWithoutPenalty: z.boolean(),
});
export type SchedulerOutput = z.infer<typeof schedulerOutputSchema>;

/* ---------------- FSRS, AI Summary & Quota Schemas ---------------- */

export const fsrsItemTypeSchema = z.enum(["word", "phrase", "block"]);
export type FsrsItemType = z.infer<typeof fsrsItemTypeSchema>;

export const fsrsCardRecordSchema = z.object({
  id: z.string().min(1),
  itemType: fsrsItemTypeSchema,
  itemId: z.string().min(1),
  label: z.string().min(1),
  promptHint: z.string().optional(),
  dueAt: z.string(),
  stability: z.number().nonnegative(),
  difficulty: z.number().nonnegative(),
  scheduledDays: z.number().nonnegative(),
  learningSteps: z.number().int().nonnegative(),
  reps: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
  state: z.enum(["New", "Learning", "Review", "Relearning"]),
  lastReviewAt: z.string().nullable(),
});
export type FsrsCardRecord = z.infer<typeof fsrsCardRecordSchema>;

export const learnerSummaryForAiSchema = z.object({
  stageCode: z.string().min(1),
  skillLevels: z
    .object({
      reading: cefrBandSchema,
      listening: cefrBandSchema,
      grammar: cefrBandSchema,
      vocabulary: cefrBandSchema,
      speaking: cefrBandSchema,
      writing: cefrBandSchema,
    })
    .partial(),
  weakSkills: z.array(skillKeySchema).max(2),
  topErrorTypes: z.array(z.string()).max(5),
  targetWords: z.array(z.string()).max(10),
  interests: z.array(z.string()).max(5),
});
export type LearnerSummaryForAi = z.infer<typeof learnerSummaryForAiSchema>;

export const aiQuotaStateSchema = z.object({
  utcDay: z.string(),
  callsUsed: z.number().int().nonnegative(),
  dailyLimit: z.number().int().positive(),
  cacheHits: z.number().int().nonnegative(),
  restingUntilIso: z.string().nullable(),
  lastErrorKind: z.enum(["none", "quota_cap", "rate_limit_429"]).default("none"),
});
export type AiQuotaState = z.infer<typeof aiQuotaStateSchema>;
