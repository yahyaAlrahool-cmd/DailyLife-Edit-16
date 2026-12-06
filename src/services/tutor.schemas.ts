import { z } from "zod";
import {
  aiQuotaStateSchema,
  boardCardSchema,
  learnerSummaryForAiSchema,
} from "@/services/learningPath.schemas";

export const tutorChatMessageSchema = z.object({
  role: z.enum(["learner", "tutor"]),
  text: z.string().min(1).max(1200),
});

export const tutorChatInputSchema = z.object({
  message: z.string().min(1).max(1200),
  history: z.array(tutorChatMessageSchema).max(10).default([]),
  summary: learnerSummaryForAiSchema,
  currentUnitText: z.string().max(1500).optional(),
  scopeKey: z.string().min(1).max(80).default("default-learner"),
});
export type TutorChatInput = z.infer<typeof tutorChatInputSchema>;

export const tutorChatResponseSchema = z.object({
  replyText: z.string().min(1),
  followUpQuestion: z.string().nullable().default(null),
  suggestedWords: z.array(z.string().min(1)).max(6).default([]),
  cards: z.array(boardCardSchema).max(3).default([]),
});
export type TutorChatResponse = z.infer<typeof tutorChatResponseSchema>;

export const tutorWhiteboardInputSchema = z.object({
  prompt: z.string().min(1).max(800),
  summary: learnerSummaryForAiSchema,
  currentUnitText: z.string().max(1500).optional(),
  scopeKey: z.string().min(1).max(80).default("default-learner"),
});
export type TutorWhiteboardInput = z.infer<typeof tutorWhiteboardInputSchema>;

export const tutorWhiteboardResponseSchema = z.object({
  replyText: z.string().min(1),
  cards: z.array(boardCardSchema).min(1).max(4),
});
export type TutorWhiteboardResponse = z.infer<typeof tutorWhiteboardResponseSchema>;

export const tutorCorrectWritingInputSchema = z.object({
  draft: z.string().min(1).max(2000),
  targetBlocks: z.array(z.string()).max(8).default([]),
  minWords: z.number().int().positive().max(400).default(15),
  summary: learnerSummaryForAiSchema,
  currentUnitText: z.string().max(1500).optional(),
  scopeKey: z.string().min(1).max(80).default("default-learner"),
});
export type TutorCorrectWritingInput = z.infer<typeof tutorCorrectWritingInputSchema>;

export const tutorWritingErrorSchema = z.object({
  original: z.string().min(1),
  fixed: z.string().min(1),
  reason: z.string().min(1),
  type: z.string().min(1),
});
export type TutorWritingError = z.infer<typeof tutorWritingErrorSchema>;

export const tutorWritingCorrectionResponseSchema = z.object({
  correctedText: z.string().min(1),
  errors: z.array(tutorWritingErrorSchema),
  rewriteTask: z.string().min(1),
  praise: z.string().default("Good effort — review the feedback below and rewrite cleanly."),
  passedRubric: z.boolean().default(false),
});
export type TutorWritingCorrectionResponse = z.infer<
  typeof tutorWritingCorrectionResponseSchema
>;

export const tutorSpeakingFeedbackInputSchema = z.object({
  targetSentence: z.string().min(1).max(600),
  spokenTranscript: z.string().max(600),
  attemptNumber: z.number().int().positive().default(1),
  maxAttempts: z.number().int().positive().default(3),
  passThresholdPct: z.number().min(50).max(100).default(75),
  summary: learnerSummaryForAiSchema,
  currentUnitText: z.string().max(1500).optional(),
  scopeKey: z.string().min(1).max(80).default("default-learner"),
});
export type TutorSpeakingFeedbackInput = z.infer<typeof tutorSpeakingFeedbackInputSchema>;

export const tutorWordDiffSchema = z.object({
  expected: z.string().nullable(),
  spoken: z.string().nullable(),
  status: z.enum(["matched", "substituted", "missing", "extra"]),
});

export const tutorSpeakingFeedbackResponseSchema = z.object({
  score: z.number().min(0).max(100),
  wordDiffs: z.array(tutorWordDiffSchema),
  tips: z.array(z.string().min(1)).min(1).max(5),
});
export type TutorSpeakingFeedbackResponse = z.infer<
  typeof tutorSpeakingFeedbackResponseSchema
>;

export const tutorQuotaStatusInputSchema = z.object({
  scopeKey: z.string().min(1).max(80).default("default-learner"),
});

export type TutorServiceEnvelope<T> = {
  status: "ok" | "resting";
  data: T;
  quota: z.infer<typeof aiQuotaStateSchema>;
  fromCache: boolean;
  usedMock: boolean;
  fallbackMessage?: string;
  notice?: string;
};
