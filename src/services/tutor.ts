import {
  buildAiCacheKey,
  createMemoryAiQuotaStorage,
  DEFAULT_AI_DAILY_LIMIT,
  getOrInitQuotaState,
  isTutorResting,
  runWithAiQuota,
  TUTOR_RESTING_MESSAGE,
} from "@/lib/path/ai-quota";
import { evaluateShadowingAttempt } from "@/lib/path/shadowing";
import {
  askMockTutorWhiteboard,
  buildCompactLearnerSummary,
  correctWritingMock,
  getAiQuotaSnapshot,
  getLearningPathState,
  simulateAi429Cooldown,
} from "@/services/learningPath";
import type { AiQuotaState, BoardCard, LearnerSummaryForAi } from "@/services/learningPath.schemas";
import {
  tutorChatResponseSchema,
  tutorSpeakingFeedbackResponseSchema,
  tutorWritingCorrectionResponseSchema,
  type TutorChatInput,
  type TutorChatResponse,
  type TutorServiceEnvelope,
  type TutorSpeakingFeedbackResponse,
  type TutorWhiteboardResponse,
  type TutorWritingCorrectionResponse,
} from "@/services/tutor.schemas";
import {
  tutorChatFn,
  tutorCorrectWritingFn,
  tutorQuotaStatusFn,
  tutorSpeakingFeedbackFn,
  tutorWhiteboardFn,
} from "@/services/tutor.rpc";

export const TUTOR_QUOTA_ADAPTER_NOTICE =
  "Server counter resets on restart (replace with DB later).";
export const DEFAULT_TUTOR_TIMEOUT_MS = 12_000;

let tutorTimeoutMs = DEFAULT_TUTOR_TIMEOUT_MS;

export function setTutorRequestTimeoutMs(ms: number): void {
  tutorTimeoutMs = Math.max(10, Math.round(ms));
}

export function getTutorRequestTimeoutMs(): number {
  return tutorTimeoutMs;
}

export function isLiveAiTutorEnabled(): boolean {
  const flag = import.meta.env["VITE_ENABLE_LIVE_AI_TUTOR"];
  return flag === "true" || flag === true;
}

export type TutorCallOutcome = "none" | "success" | "fail";

export interface TutorClientDiagnosticsSnapshot {
  flagEnabled: boolean;
  lastCallAtIso: string | null;
  lastCallOutcome: TutorCallOutcome;
  lastCallError: string | null;
  callsToday: number;
  dailyLimit: number;
}

const localChatAndSpeakingQuotaStorage = createMemoryAiQuotaStorage();
const liveQuotaStorage = createMemoryAiQuotaStorage();
const diagnosticListeners = new Set<(snap: TutorClientDiagnosticsSnapshot) => void>();

let clientDiagnostics: TutorClientDiagnosticsSnapshot = {
  flagEnabled: isLiveAiTutorEnabled(),
  lastCallAtIso: null,
  lastCallOutcome: "none",
  lastCallError: null,
  callsToday: 0,
  dailyLimit: DEFAULT_AI_DAILY_LIMIT,
};

function notifyTutorDiagnostics(): void {
  const snapshot: TutorClientDiagnosticsSnapshot = {
    ...clientDiagnostics,
    flagEnabled: isLiveAiTutorEnabled(),
  };
  for (const listener of diagnosticListeners) {
    listener(snapshot);
  }
}

export function getTutorDiagnosticsSnapshot(): TutorClientDiagnosticsSnapshot {
  return {
    ...clientDiagnostics,
    flagEnabled: isLiveAiTutorEnabled(),
  };
}

export function subscribeTutorDiagnostics(
  listener: (snap: TutorClientDiagnosticsSnapshot) => void,
): () => void {
  diagnosticListeners.add(listener);
  return () => {
    diagnosticListeners.delete(listener);
  };
}

export function resetTutorClientStateForTest(): void {
  tutorTimeoutMs = DEFAULT_TUTOR_TIMEOUT_MS;
  localChatAndSpeakingQuotaStorage.saveQuotaState({
    utcDay: new Date().toISOString().slice(0, 10),
    callsUsed: 0,
    dailyLimit: DEFAULT_AI_DAILY_LIMIT,
    cacheHits: 0,
    restingUntilIso: null,
    lastErrorKind: "none",
  });
  liveQuotaStorage.saveQuotaState({
    utcDay: new Date().toISOString().slice(0, 10),
    callsUsed: 0,
    dailyLimit: DEFAULT_AI_DAILY_LIMIT,
    cacheHits: 0,
    restingUntilIso: null,
    lastErrorKind: "none",
  });
  clientDiagnostics = {
    flagEnabled: isLiveAiTutorEnabled(),
    lastCallAtIso: null,
    lastCallOutcome: "none",
    lastCallError: null,
    callsToday: 0,
    dailyLimit: DEFAULT_AI_DAILY_LIMIT,
  };
  notifyTutorDiagnostics();
}

function recordTutorCallDiagnostics(params: {
  outcome: TutorCallOutcome;
  error: string | null;
  quota: AiQuotaState;
}): void {
  clientDiagnostics = {
    flagEnabled: isLiveAiTutorEnabled(),
    lastCallAtIso: new Date().toISOString(),
    lastCallOutcome: params.outcome,
    lastCallError: params.error,
    callsToday: params.quota.callsUsed,
    dailyLimit: params.quota.dailyLimit,
  };
  notifyTutorDiagnostics();
}

function getSyncedLiveQuota(now: Date = new Date()): AiQuotaState {
  return getOrInitQuotaState(
    liveQuotaStorage,
    now.toISOString().slice(0, 10),
    DEFAULT_AI_DAILY_LIMIT,
  );
}

function syncLiveQuotaState(quota: AiQuotaState): void {
  liveQuotaStorage.saveQuotaState(quota);
}

class TutorTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Tutor request timed out after ${timeoutMs}ms`);
    this.name = "TutorTimeoutError";
  }
}

async function runWithTimeout<T>(factory: () => Promise<T>, timeoutMs: number): Promise<T> {
  let timerId: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      factory(),
      new Promise<never>((_, reject) => {
        timerId = setTimeout(() => {
          reject(new TutorTimeoutError(timeoutMs));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

async function callLiveRpcWithTimeoutAndRetry<T>(
  invoke: () => Promise<TutorServiceEnvelope<T>>,
): Promise<
  | { kind: "ok"; envelope: TutorServiceEnvelope<T> }
  | { kind: "resting"; quota: AiQuotaState }
  | { kind: "failed"; reason: "timeout" | "error" }
> {
  const existingQuota = getSyncedLiveQuota();
  if (isTutorResting(existingQuota)) {
    const restingQuota: AiQuotaState = {
      ...existingQuota,
      lastErrorKind:
        existingQuota.callsUsed >= existingQuota.dailyLimit ? "quota_cap" : "rate_limit_429",
    };
    syncLiveQuotaState(restingQuota);
    return { kind: "resting", quota: restingQuota };
  }

  let lastReason: "timeout" | "error" = "error";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const envelope = await runWithTimeout(invoke, tutorTimeoutMs);
      syncLiveQuotaState(envelope.quota);
      return { kind: "ok", envelope };
    } catch (err) {
      lastReason = err instanceof TutorTimeoutError ? "timeout" : "error";
    }
  }
  return { kind: "failed", reason: lastReason };
}

function buildSummaryForStage(stageCode?: string): LearnerSummaryForAi {
  const state = getLearningPathState();
  const base = buildCompactLearnerSummary(state);
  if (!stageCode || stageCode === base.stageCode) return base;
  return { ...base, stageCode };
}

function buildLocalChatFallback(input: {
  message: string;
  summary: LearnerSummaryForAi;
}): TutorChatResponse {
  const cleanMsg = input.message.trim();
  const lower = cleanMsg.toLowerCase();
  const stage = input.summary.stageCode;
  const target = input.summary.targetWords.slice(0, 3);

  if (lower.includes("whiteboard") || lower.includes("explain") || lower.includes("rule")) {
    return tutorChatResponseSchema.parse({
      replyText: `Here is a Stage ${stage} whiteboard tip for your question.`,
      followUpQuestion: `Would you like to write one sentence for Stage ${stage}?`,
      suggestedWords: target,
      cards: [
        {
          id: `local-chat-card-${Date.now()}`,
          kind: "explanation",
          title: `Stage ${stage} Practice Guide`,
          ruleSummary:
            "Keep sentences concise (Subject + Verb + Object) and practice one target word in context.",
          examples: [
            {
              en: "Could you explain that example one more time, please?",
              highlight: "Could you",
              note: "Polite classroom question",
            },
          ],
          arabicHint: null,
        } satisfies BoardCard,
      ],
    });
  }

  return tutorChatResponseSchema.parse({
    replyText: `Great effort at Stage ${stage}! Let's practice "${target[0] ?? "everyday phrases"}" in a short, clear sentence.`,
    followUpQuestion: `Can you ask or answer one question using "${target[0] ?? "please"}"?`,
    suggestedWords: target,
    cards: [],
  });
}

function buildLocalSpeakingFeedback(input: {
  targetSentence: string;
  spokenTranscript: string;
  attemptNumber: number;
  maxAttempts: number;
  passThresholdPct: number;
}): TutorSpeakingFeedbackResponse {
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

  const tips: string[] = [
    evalRes.passed
      ? "Clear pace and strong word match — ready for the next sentence."
      : "Slow down slightly and pronounce each word ending cleanly.",
  ];
  if (missingWords.length > 0) {
    tips.push(`Focus on: ${missingWords.slice(0, 4).join(", ")}.`);
  }

  return tutorSpeakingFeedbackResponseSchema.parse({
    score: evalRes.similarityPct,
    wordDiffs: evalRes.wordDiffs,
    tips,
  });
}

export async function requestTutorChat(input: {
  message: string;
  history?: TutorChatInput["history"];
  stageCode?: string;
  currentUnitText?: string;
}): Promise<TutorServiceEnvelope<TutorChatResponse>> {
  const summary = buildSummaryForStage(input.stageCode);
  let liveFailureReason: "timeout" | "error" | null = null;

  if (isLiveAiTutorEnabled()) {
    const rpcOutcome = await callLiveRpcWithTimeoutAndRetry(() =>
      tutorChatFn({
        data: {
          message: input.message.trim().slice(0, 1200) || "Hello",
          history: (input.history ?? []).slice(-6).map((m) => ({
            role: m.role,
            text: m.text.trim().slice(0, 1200) || "...",
          })),
          summary,
          currentUnitText: input.currentUnitText?.slice(0, 1500),
          scopeKey: summary.stageCode.slice(0, 80) || "default-learner",
        },
      }),
    );

    if (rpcOutcome.kind === "resting") {
      recordTutorCallDiagnostics({
        outcome: "fail",
        error: rpcOutcome.quota.lastErrorKind,
        quota: rpcOutcome.quota,
      });
      return {
        status: "resting",
        data: buildLocalChatFallback({ message: input.message, summary }),
        quota: rpcOutcome.quota,
        fromCache: false,
        usedMock: true,
        fallbackMessage: TUTOR_RESTING_MESSAGE,
        notice: TUTOR_RESTING_MESSAGE,
      };
    }

    if (rpcOutcome.kind === "ok") {
      const env = rpcOutcome.envelope;
      recordTutorCallDiagnostics({
        outcome: env.status === "ok" && !env.usedMock ? "success" : "fail",
        error: env.status === "resting" ? env.quota.lastErrorKind : (env.notice ?? null),
        quota: env.quota,
      });
      return env;
    }

    liveFailureReason = rpcOutcome.reason;
  }

  const cacheKey = buildAiCacheKey({
    kind: "tutor_chat",
    stageCode: summary.stageCode,
    promptOrInput: input.message,
    summaryHash: summary.weakSkills.join(","),
  });
  const res = await runWithAiQuota<TutorChatResponse>({
    storage: localChatAndSpeakingQuotaStorage,
    cacheKey,
    dailyLimit: DEFAULT_AI_DAILY_LIMIT,
    execute: async () => ({
      ok: true,
      data: buildLocalChatFallback({ message: input.message, summary }),
    }),
  });

  const liveUnavailableNotice = isLiveAiTutorEnabled()
    ? liveFailureReason === "timeout"
      ? "Live AI tutor timed out — using prepared exercise fallback."
      : "Live AI tutor unavailable — using prepared exercise fallback."
    : undefined;

  if (isLiveAiTutorEnabled()) {
    recordTutorCallDiagnostics({
      outcome: "fail",
      error: liveFailureReason ?? "error",
      quota: res.quota,
    });
  }

  if (res.status === "resting") {
    return {
      status: "resting",
      data: buildLocalChatFallback({ message: input.message, summary }),
      quota: res.quota,
      fromCache: false,
      usedMock: true,
      fallbackMessage: res.fallbackMessage,
      ...(liveUnavailableNotice ? { notice: liveUnavailableNotice } : {}),
    };
  }

  return {
    status: "ok",
    data: res.data,
    quota: res.quota,
    fromCache: res.fromCache,
    usedMock: true,
    ...(liveUnavailableNotice ? { notice: liveUnavailableNotice } : {}),
  };
}

export async function requestTutorWhiteboard(input: {
  prompt: string;
  stageCode?: string;
  currentUnitText?: string;
}): Promise<TutorServiceEnvelope<TutorWhiteboardResponse>> {
  const summary = buildSummaryForStage(input.stageCode);
  let liveFailureReason: "timeout" | "error" | null = null;

  if (isLiveAiTutorEnabled()) {
    const rpcOutcome = await callLiveRpcWithTimeoutAndRetry(() =>
      tutorWhiteboardFn({
        data: {
          prompt: input.prompt.trim().slice(0, 800) || "Explain this stage",
          summary,
          currentUnitText: input.currentUnitText?.slice(0, 1500),
          scopeKey: summary.stageCode.slice(0, 80) || "default-learner",
        },
      }),
    );

    if (rpcOutcome.kind === "resting") {
      recordTutorCallDiagnostics({
        outcome: "fail",
        error: rpcOutcome.quota.lastErrorKind,
        quota: rpcOutcome.quota,
      });
      return {
        status: "resting",
        data: { replyText: TUTOR_RESTING_MESSAGE, cards: [] },
        quota: rpcOutcome.quota,
        fromCache: false,
        usedMock: true,
        fallbackMessage: TUTOR_RESTING_MESSAGE,
        notice: TUTOR_RESTING_MESSAGE,
      };
    }

    if (rpcOutcome.kind === "ok") {
      const env = rpcOutcome.envelope;
      recordTutorCallDiagnostics({
        outcome: env.status === "ok" && !env.usedMock ? "success" : "fail",
        error: env.status === "resting" ? env.quota.lastErrorKind : (env.notice ?? null),
        quota: env.quota,
      });
      return env;
    }

    liveFailureReason = rpcOutcome.reason;
  }

  const res = await askMockTutorWhiteboard(input.prompt);
  const liveUnavailableNotice = isLiveAiTutorEnabled()
    ? liveFailureReason === "timeout"
      ? "Live AI tutor timed out — using prepared whiteboard fallback."
      : "Live AI tutor unavailable — using prepared whiteboard fallback."
    : undefined;

  if (isLiveAiTutorEnabled()) {
    recordTutorCallDiagnostics({
      outcome: "fail",
      error: liveFailureReason ?? "error",
      quota: res.quota,
    });
  }

  if (res.status === "resting") {
    return {
      status: "resting",
      data: {
        replyText: res.fallbackMessage,
        cards: [],
      },
      quota: res.quota,
      fromCache: false,
      usedMock: true,
      fallbackMessage: res.fallbackMessage,
      ...(liveUnavailableNotice ? { notice: liveUnavailableNotice } : {}),
    };
  }
  return {
    status: "ok",
    data: {
      replyText: res.replyText,
      cards: res.cards,
    },
    quota: res.quota,
    fromCache: res.fromCache,
    usedMock: true,
    ...(liveUnavailableNotice ? { notice: liveUnavailableNotice } : {}),
  };
}

export async function requestWritingCorrection(input: {
  draft: string;
  targetBlocks: readonly string[];
  minWords: number;
  stageCode?: string;
  currentUnitText?: string;
}): Promise<
  TutorServiceEnvelope<TutorWritingCorrectionResponse> & {
    quota: AiQuotaState;
  }
> {
  const summary = buildSummaryForStage(input.stageCode);
  let liveFailureReason: "timeout" | "error" | null = null;

  if (isLiveAiTutorEnabled()) {
    const rpcOutcome = await callLiveRpcWithTimeoutAndRetry(() =>
      tutorCorrectWritingFn({
        data: {
          draft: input.draft.trim().slice(0, 2000) || "No draft provided.",
          targetBlocks: [...input.targetBlocks].slice(0, 8),
          minWords: Math.min(400, Math.max(1, Math.round(input.minWords))),
          summary,
          currentUnitText: input.currentUnitText?.slice(0, 1500),
          scopeKey: summary.stageCode.slice(0, 80) || "default-learner",
        },
      }),
    );

    if (rpcOutcome.kind === "resting") {
      recordTutorCallDiagnostics({
        outcome: "fail",
        error: rpcOutcome.quota.lastErrorKind,
        quota: rpcOutcome.quota,
      });
      const fallback = tutorWritingCorrectionResponseSchema.parse({
        correctedText: input.draft.trim() || "Review the model answer below.",
        errors: [],
        rewriteTask: "Try rewriting your sentence with one extra detail.",
        praise: "Good draft! Keep practicing your sentences.",
        passedRubric: false,
      });
      return {
        status: "resting",
        data: fallback,
        quota: rpcOutcome.quota,
        fromCache: false,
        usedMock: true,
        fallbackMessage: TUTOR_RESTING_MESSAGE,
        notice: TUTOR_RESTING_MESSAGE,
      };
    }

    if (rpcOutcome.kind === "ok") {
      const env = rpcOutcome.envelope;
      recordTutorCallDiagnostics({
        outcome: env.status === "ok" && !env.usedMock ? "success" : "fail",
        error: env.status === "resting" ? env.quota.lastErrorKind : (env.notice ?? null),
        quota: env.quota,
      });
      return env;
    }

    liveFailureReason = rpcOutcome.reason;
  }

  const res = await correctWritingMock({
    draft: input.draft,
    targetBlocks: input.targetBlocks,
    minWords: input.minWords,
  });

  const liveUnavailableNotice = isLiveAiTutorEnabled()
    ? liveFailureReason === "timeout"
      ? "Live AI tutor timed out — using basic writing check."
      : "Live AI tutor unavailable — using basic writing check."
    : undefined;

  if (isLiveAiTutorEnabled()) {
    recordTutorCallDiagnostics({
      outcome: "fail",
      error: liveFailureReason ?? "error",
      quota: res.quota,
    });
  }

  if (res.status === "resting") {
    const emptyFallback = tutorWritingCorrectionResponseSchema.parse({
      correctedText: input.draft.trim() || "Review the model answer below.",
      errors: [],
      rewriteTask: "Try rewriting your sentence with one extra detail.",
      praise: "Good draft! Keep practicing your sentences.",
      passedRubric: false,
    });
    return {
      status: "resting",
      data: emptyFallback,
      quota: res.quota,
      fromCache: false,
      usedMock: true,
      fallbackMessage: res.fallbackMessage,
      ...(liveUnavailableNotice ? { notice: liveUnavailableNotice } : {}),
    };
  }

  const mapped = tutorWritingCorrectionResponseSchema.parse({
    correctedText: res.correction.correctedText,
    errors: res.correction.issues.map((iss) => ({
      original: iss.span,
      fixed: iss.fix,
      reason: iss.reason,
      type: "grammar",
    })),
    rewriteTask:
      res.correction.issues.length === 0
        ? "Rewrite your paragraph once more from memory to reinforce clean phrasing."
        : `Fix the ${res.correction.issues.length} highlighted point${res.correction.issues.length === 1 ? "" : "s"} and rewrite cleanly.`,
    praise: res.correction.praise,
    passedRubric: res.correction.passedRubric,
  });

  return {
    status: "ok",
    data: mapped,
    quota: res.quota,
    fromCache: res.fromCache,
    usedMock: true,
    ...(liveUnavailableNotice ? { notice: liveUnavailableNotice } : {}),
  };
}

export async function requestSpeakingFeedback(input: {
  targetSentence: string;
  spokenTranscript: string;
  attemptNumber: number;
  maxAttempts: number;
  passThresholdPct: number;
  stageCode?: string;
  currentUnitText?: string;
}): Promise<TutorServiceEnvelope<TutorSpeakingFeedbackResponse>> {
  const summary = buildSummaryForStage(input.stageCode);
  let liveFailureReason: "timeout" | "error" | null = null;

  if (isLiveAiTutorEnabled()) {
    const rpcOutcome = await callLiveRpcWithTimeoutAndRetry(() =>
      tutorSpeakingFeedbackFn({
        data: {
          targetSentence: input.targetSentence.trim().slice(0, 600) || "Say a sentence.",
          spokenTranscript: input.spokenTranscript.slice(0, 600),
          attemptNumber: Math.max(1, Math.round(input.attemptNumber)),
          maxAttempts: Math.max(1, Math.round(input.maxAttempts)),
          passThresholdPct: Math.min(100, Math.max(50, input.passThresholdPct)),
          summary,
          currentUnitText: input.currentUnitText?.slice(0, 1500),
          scopeKey: summary.stageCode.slice(0, 80) || "default-learner",
        },
      }),
    );

    if (rpcOutcome.kind === "resting") {
      recordTutorCallDiagnostics({
        outcome: "fail",
        error: rpcOutcome.quota.lastErrorKind,
        quota: rpcOutcome.quota,
      });
      return {
        status: "resting",
        data: buildLocalSpeakingFeedback(input),
        quota: rpcOutcome.quota,
        fromCache: false,
        usedMock: true,
        fallbackMessage: TUTOR_RESTING_MESSAGE,
        notice: TUTOR_RESTING_MESSAGE,
      };
    }

    if (rpcOutcome.kind === "ok") {
      const env = rpcOutcome.envelope;
      recordTutorCallDiagnostics({
        outcome: env.status === "ok" && !env.usedMock ? "success" : "fail",
        error: env.status === "resting" ? env.quota.lastErrorKind : (env.notice ?? null),
        quota: env.quota,
      });
      return env;
    }

    liveFailureReason = rpcOutcome.reason;
  }

  const fallback = buildLocalSpeakingFeedback(input);
  const quota = getAiQuotaSnapshot();
  const liveUnavailableNotice = isLiveAiTutorEnabled()
    ? liveFailureReason === "timeout"
      ? "Live AI tutor timed out — using local speaking check."
      : "Live AI tutor unavailable — using local speaking check."
    : undefined;

  if (isLiveAiTutorEnabled()) {
    recordTutorCallDiagnostics({
      outcome: "fail",
      error: liveFailureReason ?? "error",
      quota,
    });
  }

  return {
    status: "ok",
    data: fallback,
    quota,
    fromCache: false,
    usedMock: true,
    ...(liveUnavailableNotice ? { notice: liveUnavailableNotice } : {}),
  };
}

export async function fetchTutorQuotaStatus(stageCode?: string): Promise<AiQuotaState> {
  if (isLiveAiTutorEnabled()) {
    try {
      const quota = await runWithTimeout(
        () => tutorQuotaStatusFn({ data: { scopeKey: stageCode ?? "default-learner" } }),
        tutorTimeoutMs,
      );
      syncLiveQuotaState(quota);
      return quota;
    } catch {
      // Fall back to local snapshot
    }
  }
  return getAiQuotaSnapshot();
}

export { getAiQuotaSnapshot, simulateAi429Cooldown, TUTOR_RESTING_MESSAGE };
