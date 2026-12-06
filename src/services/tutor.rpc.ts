import { createServerFn } from "@tanstack/react-start";
import {
  tutorChatInputSchema,
  tutorCorrectWritingInputSchema,
  tutorQuotaStatusInputSchema,
  tutorSpeakingFeedbackInputSchema,
  tutorWhiteboardInputSchema,
} from "@/services/tutor.schemas";

export const tutorChatFn = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) => tutorChatInputSchema.parse(raw))
  .handler(async ({ data }) => {
    const { callTutorChatServer } = await import("@/server/tutor/gemini.server");
    return callTutorChatServer(data);
  });

export const tutorWhiteboardFn = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) => tutorWhiteboardInputSchema.parse(raw))
  .handler(async ({ data }) => {
    const { callTutorWhiteboardServer } = await import("@/server/tutor/gemini.server");
    return callTutorWhiteboardServer(data);
  });

export const tutorCorrectWritingFn = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) => tutorCorrectWritingInputSchema.parse(raw))
  .handler(async ({ data }) => {
    const { callTutorCorrectWritingServer } = await import("@/server/tutor/gemini.server");
    return callTutorCorrectWritingServer(data);
  });

export const tutorSpeakingFeedbackFn = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) => tutorSpeakingFeedbackInputSchema.parse(raw))
  .handler(async ({ data }) => {
    const { callTutorSpeakingFeedbackServer } = await import("@/server/tutor/gemini.server");
    return callTutorSpeakingFeedbackServer(data);
  });

export const tutorQuotaStatusFn = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) => tutorQuotaStatusInputSchema.parse(raw))
  .handler(async ({ data }) => {
    const { callTutorQuotaStatusServer } = await import("@/server/tutor/gemini.server");
    return callTutorQuotaStatusServer(data.scopeKey);
  });
