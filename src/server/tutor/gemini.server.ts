import { z } from "zod";
import {
  DEFAULT_AI_DAILY_LIMIT,
  TUTOR_RESTING_MESSAGE,
  buildAiCacheKey,
  isTutorResting,
} from "@/lib/path/ai-quota";
import { evaluateShadowingAttempt } from "@/lib/path/shadowing";
import { boardCardSchema, type AiQuotaState, type BoardCard } from "@/services/learningPath.schemas";
import {
  TUTOR_GEMINI_API_BASE,
  TUTOR_GEMINI_MODEL,
  TUTOR_SYSTEM_PROMPT,
  buildCompactLearnerPromptContext,
  detectPromptInjection,
  wrapUntrustedLearnerInput,
} from "./config";
import {
  getDefaultServerQuotaStore,
  getServerQuotaSnapshot,
  type ServerAiQuotaStore,
} from "./quota.server";
import {
  tutorChatInputSchema,
  tutorChatResponseSchema,
  tutorCorrectWritingInputSchema,
  tutorSpeakingFeedbackInputSchema,
  tutorSpeakingFeedbackResponseSchema,
  tutorWhiteboardInputSchema,
  tutorWhiteboardResponseSchema,
  tutorWritingCorrectionResponseSchema,
  type TutorChatInput,
  type TutorChatResponse,
  type TutorCorrectWritingInput,
  type TutorServiceEnvelope,
  type TutorSpeakingFeedbackInput,
  type TutorSpeakingFeedbackResponse,
  type TutorWhiteboardInput,
  type TutorWhiteboardResponse,
  type TutorWritingCorrectionResponse,
} from "./schemas";

export type TutorServerDeps = {
  apiKey?: string | undefined;
  fetchImpl?: typeof fetch;
  store?: ServerAiQuotaStore;
  dailyLimit?: number;
  backoffBaseMs?: number;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

function resolveServerApiKey(deps?: TutorServerDeps): string | null {
  if (deps && "apiKey" in deps) {
    return deps.apiKey?.trim() || null;
  }
  const envKey = typeof process !== "undefined" ? process.env["GEMINI_API_KEY"] : undefined;
  return envKey?.trim() || null;
}

function extractJsonText(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

/* ---------------- Deterministic Mock Fallbacks (zero secrets / offline safe) ---------------- */

export function buildMockWhiteboardFallback(
  input: TutorWhiteboardInput,
): TutorWhiteboardResponse {
  const lower = input.prompt.toLowerCase();
  const card: BoardCard =
    lower.includes("want") || lower.includes("polite")
      ? {
          id: "tutor-wb-polite",
          kind: "comparison",
          title: "Polite vs. Direct (Tutor Whiteboard)",
          leftLabel: "Polite",
          rightLabel: "Direct",
          rows: [
            {
              left: "Can I have warm bread, please?",
              right: "I want bread.",
              difference: "Use 'Can I have' or 'Could I' for polite requests.",
            },
            {
              left: "Could you clarify the schedule?",
              right: "Tell me the time.",
              difference: "'Could you clarify' sounds courteous at B1–B2.",
            },
          ],
        }
      : {
          id: `tutor-wb-${input.summary.stageCode.toLowerCase()}`,
          kind: "explanation",
          title: `Stage ${input.summary.stageCode} Quick Guide`,
          ruleSummary:
            "Keep sentences clear: Subject + Verb + Object, and match your stage's target vocabulary.",
          examples: [
            {
              en: "I'm looking for fresh bread at the market.",
              highlight: "looking for",
              note: "Everyday request",
            },
            {
              en: "Could you repeat that sentence slowly, please?",
              highlight: "Could you",
              note: "Polite clarification",
            },
          ],
          arabicHint: null,
        };

  return tutorWhiteboardResponseSchema.parse({
    replyText: `Here is a whiteboard guide for "${input.prompt.trim()}" tuned to Stage ${input.summary.stageCode}.`,
    cards: [boardCardSchema.parse(card)],
  });
}

export function buildMockChatFallback(input: TutorChatInput): TutorChatResponse {
  const cleanMsg = input.message.trim();
  const lower = cleanMsg.toLowerCase();
  const stage = input.summary.stageCode;
  const wordHint = input.summary.targetWords.slice(0, 3);

  if (lower.includes("whiteboard") || lower.includes("explain") || lower.includes("rule")) {
    const wb = buildMockWhiteboardFallback({
      prompt: cleanMsg,
      summary: input.summary,
      currentUnitText: input.currentUnitText,
      scopeKey: input.scopeKey,
    });
    return tutorChatResponseSchema.parse({
      replyText: wb.replyText,
      followUpQuestion: `Would you like to try one sentence for Stage ${stage}?`,
      suggestedWords: wordHint,
      cards: wb.cards,
    });
  }

  return tutorChatResponseSchema.parse({
    replyText: `Great practice at Stage ${stage}! Keep your sentence short and clear. Let's focus on "${wordHint[0] ?? "everyday words"}" in context.`,
    followUpQuestion: `Can you write one short question using "${wordHint[0] ?? "please"}"?`,
    suggestedWords: wordHint,
    cards: [],
  });
}

export function buildMockWritingCorrectionFallback(
  input: TutorCorrectWritingInput,
): TutorWritingCorrectionResponse {
  const trimmed = input.draft.trim();
  const words = trimmed.split(/\s+/).filter(Boolean);
  const errors: TutorWritingCorrectionResponse["errors"] = [];

  let corrected = trimmed;
  if (/\bi\b/.test(corrected)) {
    errors.push({
      original: "i",
      fixed: "I",
      reason: "The pronoun 'I' is always capitalized in English.",
      type: "capitalization",
    });
    corrected = corrected.replace(/\bi\b/g, "I");
  }
  if (corrected.length > 0 && /^[a-z]/.test(corrected)) {
    errors.push({
      original: corrected.slice(0, 1),
      fixed: corrected.slice(0, 1).toUpperCase(),
      reason: "Start every sentence with a capital letter.",
      type: "capitalization",
    });
    corrected = corrected.charAt(0).toUpperCase() + corrected.slice(1);
  }
  if (corrected.length > 0 && !/[.!?]$/.test(corrected)) {
    errors.push({
      original: corrected.slice(-6),
      fixed: `${corrected.slice(-6)}.`,
      reason: "End every sentence with '.', '?', or '!'.",
      type: "punctuation",
    });
    corrected = `${corrected}.`;
  }
  if (words.length < input.minWords) {
    errors.push({
      original: `${words.length} words`,
      fixed: `At least ${input.minWords} words`,
      reason: `Add one concrete detail so your draft reaches ${input.minWords} words.`,
      type: "length",
    });
  }
  const usedBlock = input.targetBlocks.some((b) =>
    trimmed.toLowerCase().includes(b.toLowerCase()),
  );
  if (!usedBlock && input.targetBlocks.length > 0) {
    errors.push({
      original: "missing target phrase",
      fixed: `Include "${input.targetBlocks[0]}"`,
      reason: "Using one stage sentence block makes your writing natural.",
      type: "structure",
    });
  }

  return tutorWritingCorrectionResponseSchema.parse({
    correctedText: corrected || "I walk to the market. Can I have fresh bread, please?",
    errors,
    rewriteTask:
      errors.length === 0
        ? "Rewrite your paragraph once more from memory to lock in the clean phrasing."
        : `Fix the ${errors.length} highlighted point${errors.length === 1 ? "" : "s"} and rewrite your answer cleanly.`,
    praise:
      errors.length === 0
        ? "Clean capitalization, punctuation, word count, and sentence blocks!"
        : "Good effort — review each reason below and rewrite cleanly.",
    passedRubric: errors.length === 0,
  });
}

export function buildMockSpeakingFeedbackFallback(
  input: TutorSpeakingFeedbackInput,
): TutorSpeakingFeedbackResponse {
  const evalRes = evaluateShadowingAttempt({
    targetSentence: input.targetSentence,
    spokenTranscript: input.spokenTranscript,
    attemptNumber: input.attemptNumber,
    maxAttempts: input.maxAttempts,
    passThresholdPct: input.passThresholdPct,
  });

  const missingWords = evalRes.wordDiffs
    .filter((d) => d.status === "missing" || d.status === "substituted")
    .map((d) => d.expected)
    .filter((w): w is string => Boolean(w));

  const tips: string[] = [];
  if (evalRes.passed) {
    tips.push("Clear pace and word match — ready for the next sentence.");
  } else {
    tips.push("Slow down slightly and pronounce each word ending cleanly.");
  }
  if (missingWords.length > 0) {
    tips.push(`Focus on these target words: ${missingWords.slice(0, 4).join(", ")}.`);
  }

  return tutorSpeakingFeedbackResponseSchema.parse({
    score: evalRes.similarityPct,
    wordDiffs: evalRes.wordDiffs,
    tips,
  });
}

/* ---------------- Gemini REST Caller with 429 Backoff + 1 JSON Retry ---------------- */

async function callGeminiJsonWithRetry<T>(params: {
  prompt: string;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  apiKey: string;
  fetchImpl: typeof fetch;
  backoffBaseMs: number;
  sleep: (ms: number) => Promise<void>;
}): Promise<
  | { kind: "ok"; data: T }
  | { kind: "rate_limit_429" }
  | { kind: "invalid_output" }
  | { kind: "network_error"; message: string }
> {
  const endpoint = `${TUTOR_GEMINI_API_BASE}/${TUTOR_GEMINI_MODEL}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

  const invokeOnce = async (
    userPrompt: string,
  ): Promise<
    | { kind: "text"; text: string }
    | { kind: "rate_limit_429" }
    | { kind: "network_error"; message: string }
  > => {
    const max429Attempts = 3;
    for (let attempt = 0; attempt < max429Attempts; attempt++) {
      let res: Response;
      try {
        res = await params.fetchImpl(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: TUTOR_SYSTEM_PROMPT }],
            },
            contents: [{ role: "user", parts: [{ text: userPrompt }] }],
            generationConfig: {
              temperature: 0.35,
              maxOutputTokens: 700,
              responseMimeType: "application/json",
            },
          }),
        });
      } catch (err) {
        return {
          kind: "network_error",
          message: err instanceof Error ? err.message : "Network error calling Gemini",
        };
      }

      if (res.status === 429) {
        if (attempt < max429Attempts - 1) {
          const waitMs = Math.max(0, params.backoffBaseMs) * Math.pow(2, attempt);
          if (waitMs > 0) await params.sleep(waitMs);
          continue;
        }
        return { kind: "rate_limit_429" };
      }

      if (!res.ok) {
        return { kind: "network_error", message: `Gemini HTTP ${res.status}` };
      }

      const body = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = body.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      return { kind: "text", text: rawText };
    }
    return { kind: "rate_limit_429" };
  };

  // Attempt 1
  const first = await invokeOnce(params.prompt);
  if (first.kind !== "text") return first;

  try {
    const parsedJson = JSON.parse(extractJsonText(first.text)) as unknown;
    const checked = params.schema.safeParse(parsedJson);
    if (checked.success) return { kind: "ok", data: checked.data };
  } catch {
    // fall through to single repair retry
  }

  // Attempt 2 (exactly ONE retry for invalid JSON / schema mismatch)
  const repairPrompt = [
    params.prompt,
    "",
    "CORRECTION: Your previous response was invalid JSON or did not match the schema.",
    `Previous raw output: ${first.text.slice(0, 400)}`,
    "Return ONLY valid raw JSON matching the required keys and types.",
  ].join("\n");

  const second = await invokeOnce(repairPrompt);
  if (second.kind !== "text") return second;

  try {
    const parsedJson = JSON.parse(extractJsonText(second.text)) as unknown;
    const checked = params.schema.safeParse(parsedJson);
    if (checked.success) return { kind: "ok", data: checked.data };
  } catch {
    // fallback below
  }

  return { kind: "invalid_output" };
}

/* ---------------- Shared Pipeline (Cache -> Quota -> Guard -> Live/Fallback) ---------------- */

async function executeTutorTask<T>(params: {
  kind: string;
  scopeKey: string;
  stageCode: string;
  promptOrInput: string;
  summaryHash: string;
  untrustedInputs: string[];
  modelPrompt: string;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  buildFallback: () => T;
  buildInjectionResponse?: () => T;
  deps?: TutorServerDeps | undefined;
}): Promise<TutorServiceEnvelope<T>> {
  const store = params.deps?.store ?? getDefaultServerQuotaStore();
  const now = (params.deps?.now ?? (() => new Date()))();
  const utcDay = now.toISOString().slice(0, 10);
  const dailyLimit = params.deps?.dailyLimit ?? DEFAULT_AI_DAILY_LIMIT;
  const sleep = params.deps?.sleep ?? defaultSleep;
  const backoffBaseMs = params.deps?.backoffBaseMs ?? 120;
  const fetchImpl = params.deps?.fetchImpl ?? fetch;

  const currentQuota = store.getQuota(params.scopeKey, utcDay, dailyLimit);
  const cacheKey = buildAiCacheKey({
    kind: params.kind,
    stageCode: params.stageCode,
    promptOrInput: params.promptOrInput,
    summaryHash: params.summaryHash,
  });

  // 1. Prompt-injection guard (never forward override attempts to Gemini)
  if (params.untrustedInputs.some((txt) => detectPromptInjection(txt))) {
    const safeData = params.buildInjectionResponse
      ? params.buildInjectionResponse()
      : params.buildFallback();
    return {
      status: "ok",
      data: safeData,
      quota: currentQuota,
      fromCache: false,
      usedMock: true,
      notice: "Blocked off-topic instruction attempt; redirected to English learning.",
    };
  }

  // 2. Prompt-hash cache hit (0 quota used, 0 network calls)
  const cached = store.getCached<T>(cacheKey);
  if (cached !== null) {
    const validatedCached = params.schema.safeParse(cached);
    if (validatedCached.success) {
      const nextQuota = store.saveQuota(params.scopeKey, {
        ...currentQuota,
        cacheHits: currentQuota.cacheHits + 1,
      });
      return {
        status: "ok",
        data: validatedCached.data,
        quota: nextQuota,
        fromCache: true,
        usedMock: false,
      };
    }
  }

  // 3. Quota cap or 429 cooldown check
  if (isTutorResting(currentQuota, now)) {
    const nextQuota = store.saveQuota(params.scopeKey, {
      ...currentQuota,
      lastErrorKind:
        currentQuota.callsUsed >= currentQuota.dailyLimit ? "quota_cap" : "rate_limit_429",
    });
    return {
      status: "resting",
      data: params.buildFallback(),
      quota: nextQuota,
      fromCache: false,
      usedMock: true,
      fallbackMessage: TUTOR_RESTING_MESSAGE,
    };
  }

  // 4. Missing GEMINI_API_KEY -> automatic mock fallback (no network call)
  const apiKey = resolveServerApiKey(params.deps);
  if (!apiKey) {
    const fallbackData = params.buildFallback();
    store.setCached(cacheKey, fallbackData);
    const nextQuota = store.saveQuota(params.scopeKey, {
      ...currentQuota,
      callsUsed: currentQuota.callsUsed + 1,
      lastErrorKind: "none",
    });
    return {
      status: "ok",
      data: fallbackData,
      quota: nextQuota,
      fromCache: false,
      usedMock: true,
      notice: "GEMINI_API_KEY not configured — using prepared tutor fallback.",
    };
  }

  // 5. Call Gemini Flash-Lite with schema validation + 1 retry on bad JSON + 429 backoff
  const result = await callGeminiJsonWithRetry({
    prompt: params.modelPrompt,
    schema: params.schema,
    apiKey,
    fetchImpl,
    backoffBaseMs,
    sleep,
  });

  if (result.kind === "rate_limit_429") {
    const restingUntilIso = new Date(now.getTime() + 15 * 60_000).toISOString();
    const nextQuota = store.saveQuota(params.scopeKey, {
      ...currentQuota,
      callsUsed: currentQuota.callsUsed + 1,
      restingUntilIso,
      lastErrorKind: "rate_limit_429",
    });
    return {
      status: "resting",
      data: params.buildFallback(),
      quota: nextQuota,
      fromCache: false,
      usedMock: true,
      fallbackMessage: TUTOR_RESTING_MESSAGE,
    };
  }

  if (result.kind === "ok") {
    store.setCached(cacheKey, result.data);
    const nextQuota = store.saveQuota(params.scopeKey, {
      ...currentQuota,
      callsUsed: currentQuota.callsUsed + 1,
      lastErrorKind: "none",
    });
    return {
      status: "ok",
      data: result.data,
      quota: nextQuota,
      fromCache: false,
      usedMock: false,
    };
  }

  // 6. Invalid output after 1 retry or network error -> graceful deterministic fallback
  const fallbackData = params.buildFallback();
  const nextQuota = store.saveQuota(params.scopeKey, {
    ...currentQuota,
    callsUsed: currentQuota.callsUsed + 1,
  });
  return {
    status: "ok",
    data: fallbackData,
    quota: nextQuota,
    fromCache: false,
    usedMock: true,
    notice:
      result.kind === "invalid_output"
        ? "Used prepared fallback after invalid model JSON."
        : "Used prepared fallback while model service was unreachable.",
  };
}

/* ---------------- Public Server Handlers ---------------- */

export async function callTutorChatServer(
  rawInput: TutorChatInput,
  deps?: TutorServerDeps,
): Promise<TutorServiceEnvelope<TutorChatResponse>> {
  const input = tutorChatInputSchema.parse(rawInput);
  const contextBlock = buildCompactLearnerPromptContext(input.summary, input.currentUnitText);
  const historyLines = input.history
    .slice(-6)
    .map((m) => `${m.role}: ${wrapUntrustedLearnerInput("history_turn", m.text, 400)}`)
    .join("\n");

  const modelPrompt = [
    "Task: Reply concisely as a CEFR-aware English Tutor to the learner's message.",
    "Return JSON with exact shape:",
    '{ "replyText": string, "followUpQuestion": string | null, "suggestedWords": string[], "cards": BoardCard[] }',
    "BoardCard kinds allowed: explanation, comparison, sound_word, exercise, word_family.",
    "",
    "Learner summary:",
    contextBlock,
    historyLines ? `Recent turns:\n${historyLines}` : "",
    wrapUntrustedLearnerInput("learner_message", input.message),
  ]
    .filter(Boolean)
    .join("\n");

  return executeTutorTask({
    kind: "tutor_chat",
    scopeKey: input.scopeKey,
    stageCode: input.summary.stageCode,
    promptOrInput: `${input.message}|${input.history.map((h) => h.text).join("|")}`,
    summaryHash: input.summary.weakSkills.join(","),
    untrustedInputs: [input.message, ...input.history.map((h) => h.text)],
    modelPrompt,
    schema: tutorChatResponseSchema,
    buildFallback: () => buildMockChatFallback(input),
    buildInjectionResponse: () =>
      tutorChatResponseSchema.parse({
        replyText: `Let's keep our focus on Stage ${input.summary.stageCode} English practice. Tell me one thing you did today using simple past or present tense!`,
        followUpQuestion: "Would you like a short vocabulary or grammar exercise?",
        suggestedWords: input.summary.targetWords.slice(0, 3),
        cards: [],
      }),
    deps,
  });
}

export async function callTutorWhiteboardServer(
  rawInput: TutorWhiteboardInput,
  deps?: TutorServerDeps,
): Promise<TutorServiceEnvelope<TutorWhiteboardResponse>> {
  const input = tutorWhiteboardInputSchema.parse(rawInput);
  const contextBlock = buildCompactLearnerPromptContext(input.summary, input.currentUnitText);

  const modelPrompt = [
    "Task: Create 1 concise reply and 1-2 whiteboard teaching cards for this English question.",
    "Return JSON with exact shape: { \"replyText\": string, \"cards\": BoardCard[] }.",
    "Each card must match one of: explanation, comparison, sound_word, exercise, word_family.",
    "",
    "Learner summary:",
    contextBlock,
    wrapUntrustedLearnerInput("whiteboard_question", input.prompt),
  ].join("\n");

  return executeTutorTask({
    kind: "tutor_whiteboard",
    scopeKey: input.scopeKey,
    stageCode: input.summary.stageCode,
    promptOrInput: input.prompt,
    summaryHash: input.summary.weakSkills.join(","),
    untrustedInputs: [input.prompt],
    modelPrompt,
    schema: tutorWhiteboardResponseSchema,
    buildFallback: () => buildMockWhiteboardFallback(input),
    buildInjectionResponse: () =>
      tutorWhiteboardResponseSchema.parse({
        replyText: `Let's stay focused on Stage ${input.summary.stageCode} English rules. Here is a quick sentence-pattern card.`,
        cards: buildMockWhiteboardFallback({
          ...input,
          prompt: "sentence pattern",
        }).cards,
      }),
    deps,
  });
}

export async function callTutorCorrectWritingServer(
  rawInput: TutorCorrectWritingInput,
  deps?: TutorServerDeps,
): Promise<TutorServiceEnvelope<TutorWritingCorrectionResponse>> {
  const input = tutorCorrectWritingInputSchema.parse(rawInput);
  const contextBlock = buildCompactLearnerPromptContext(input.summary, input.currentUnitText);

  const modelPrompt = [
    "Task: Gently correct the learner's English draft for their CEFR stage.",
    `Target blocks: ${input.targetBlocks.join(" | ") || "none"}. Minimum words: ${input.minWords}.`,
    "Return JSON with exact keys:",
    '{ "correctedText": string, "errors": [{ "original": string, "fixed": string, "reason": string, "type": string }], "rewriteTask": string, "praise": string, "passedRubric": boolean }',
    "",
    "Learner summary:",
    contextBlock,
    wrapUntrustedLearnerInput("writing_draft", input.draft, 2000),
  ].join("\n");

  return executeTutorTask({
    kind: "writing_correction",
    scopeKey: input.scopeKey,
    stageCode: input.summary.stageCode,
    promptOrInput: `${input.draft}|${input.targetBlocks.join(",")}|${input.minWords}`,
    summaryHash: input.summary.weakSkills.join(","),
    untrustedInputs: [input.draft],
    modelPrompt,
    schema: tutorWritingCorrectionResponseSchema,
    buildFallback: () => buildMockWritingCorrectionFallback(input),
    deps,
  });
}

export async function callTutorSpeakingFeedbackServer(
  rawInput: TutorSpeakingFeedbackInput,
  deps?: TutorServerDeps,
): Promise<TutorServiceEnvelope<TutorSpeakingFeedbackResponse>> {
  const input = tutorSpeakingFeedbackInputSchema.parse(rawInput);
  const contextBlock = buildCompactLearnerPromptContext(input.summary, input.currentUnitText);

  const modelPrompt = [
    "Task: Give short, encouraging speaking feedback comparing the spoken transcript to the target English sentence.",
    "Return JSON with exact keys:",
    '{ "score": number (0-100), "wordDiffs": [{ "expected": string | null, "spoken": string | null, "status": "matched" | "substituted" | "missing" | "extra" }], "tips": string[] }',
    "",
    "Learner summary:",
    contextBlock,
    `Target sentence: ${input.targetSentence}`,
    wrapUntrustedLearnerInput("spoken_transcript", input.spokenTranscript, 600),
  ].join("\n");

  return executeTutorTask({
    kind: "speaking_feedback",
    scopeKey: input.scopeKey,
    stageCode: input.summary.stageCode,
    promptOrInput: `${input.targetSentence}|${input.spokenTranscript}`,
    summaryHash: input.summary.weakSkills.join(","),
    untrustedInputs: [input.spokenTranscript],
    modelPrompt,
    schema: tutorSpeakingFeedbackResponseSchema,
    buildFallback: () => buildMockSpeakingFeedbackFallback(input),
    deps,
  });
}

export async function callTutorQuotaStatusServer(
  scopeKey = "default-learner",
  deps?: TutorServerDeps,
): Promise<AiQuotaState> {
  const store = deps?.store ?? getDefaultServerQuotaStore();
  const now = (deps?.now ?? (() => new Date()))();
  return getServerQuotaSnapshot(scopeKey, store, now, deps?.dailyLimit ?? DEFAULT_AI_DAILY_LIMIT);
}
