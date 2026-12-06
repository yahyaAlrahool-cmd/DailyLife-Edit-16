import { z } from "zod";

export const reviewStatusSchema = z.enum(["draft", "needs_review", "approved", "rejected"]);

export const specCoreWordSchema = z.object({
  id: z.string().min(1),
  word: z.string().min(1),
  partOfSpeech: z.string().min(1),
  arabicHint: z.string().nullable().default(null),
});

export const specBlockSchema = z.object({
  id: z.string().min(1),
  frame: z.string().min(1),
  arabicHint: z.string().nullable().default(null),
});

export const stageSpecSchema = z.object({
  stageId: z.string().min(1),
  level: z.enum(["A1", "A2", "B1", "B2"]),
  stageNumber: z.number().int().positive(),
  title: z.string().min(1),
  goal: z.string().min(1),
  grammarTopic: z.string().min(1),
  storyTheme: z.string().min(1),
  canDoStatements: z.array(z.string().min(1)).min(3),
  properNouns: z.array(z.string().min(1)).default([]),
  coreWords: z.array(specCoreWordSchema).min(12).max(20),
  blocks: z.array(specBlockSchema).min(6).max(10),
  knownBaseWords: z.array(z.string().min(1)).min(20),
  approvedExtraWords: z.array(z.string().min(1)).default([]),
});

export const mcqQuestionSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(1),
  options: z.array(z.string().min(1)).min(2),
  correctAnswer: z.string().min(1),
  explanation: z.string().min(1),
});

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

export const boardCardSchema = z.discriminatedUnion("kind", [
  boardExplanationCardSchema,
  boardComparisonCardSchema,
  boardSoundWordCardSchema,
  boardExerciseCardSchema,
]);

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
  exampleSentences: z.array(z.string().min(1)).min(2).max(3),
  audioRef: z.string().nullable().default(null),
  practiceSteps: z.tuple([
    z.literal("listen"),
    z.literal("spell"),
    z.literal("speak"),
    z.literal("sentences"),
    z.literal("test"),
  ]),
});

export const personalWordsPayloadSchema = z.object({
  kind: z.literal("personal_words"),
  maxWords: z.literal(3),
  coreStageWords: z.array(personalWordPracticeItemSchema).min(12).max(20),
});

export const storySegmentRefSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  start_ms: z.number().int().nonnegative(),
  end_ms: z.number().int().positive(),
  confidence: z.number().min(0).max(1),
});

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
  slots: z
    .array(
      z.object({
        slotName: z.string().min(1),
        allowedWords: z.array(z.string().min(1)).min(1),
      }),
    )
    .min(1),
  templateTokens: z.array(z.string().min(1)).min(2),
});

export const blocksPayloadSchema = z.object({
  kind: z.literal("blocks"),
  blocks: z.array(blockItemSchema).min(6),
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

export const stageTestPartPayloadSchema = z.object({
  kind: z.enum([
    "stage_test_reading",
    "stage_test_listening",
    "stage_test_grammar_vocab",
    "stage_test_writing",
    "stage_test_speaking",
  ]),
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
  stageTestPartPayloadSchema,
]);

export const generatedUnitFileSchema = z.object({
  unitId: z.string().min(1),
  stageId: z.string().min(1),
  orderIndex: z.number().int().nonnegative(),
  prerequisiteUnitIds: z.array(z.string()),
  kind: z.string().min(1),
  priorityBucket: z.enum(["due_review", "core_stage", "weakest_skill", "enrichment"]),
  skillFocus: z.enum(["reading", "listening", "grammar", "vocabulary", "speaking", "writing"]),
  title: z.string().min(1),
  estimatedMin: z.number().int().min(5).max(20),
  reviewStatus: reviewStatusSchema,
  generatedAt: z.string().optional(),
  model: z.string().optional(),
  promptHash: z.string().optional(),
  payload: unitPayloadSchema,
});
