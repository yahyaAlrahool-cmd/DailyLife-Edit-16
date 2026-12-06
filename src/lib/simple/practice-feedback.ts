import { logPerfEvent } from "@/lib/simple/perf-logger";
import type { ExplanationResult } from "@/lib/simple/explain/types";

export const MISSING_EXPLANATION_TEXT = "No explanation yet";

export interface PracticeFeedbackResolution {
  isCorrect: boolean;
  userAnswer: string;
  correctAnswer: string;
  whyRight: string;
  whyWrong: string;
  why?: string | null;
  tip?: string | null;
  patternTag?: string | null;
  arWhy?: string | null;
  arWhySource?: "verified" | "draft";
  isFallback?: boolean;
  hasModuleWhyRight: boolean;
  hasModuleWhyWrong: boolean;
  /** 3D scoring rule: any wrong answer scores 0; only first-try correct scores 100. */
  score: 0 | 100;
}

export interface ResolvePracticeFeedbackInput {
  source: string;
  itemId: string;
  prompt: string;
  isCorrect: boolean;
  userAnswer: string;
  correctAnswer: string;
  /** Explicit explanation sourced strictly from module content (never invented). */
  moduleWhyRight?: string | null;
  /** Explicit why-wrong note sourced strictly from module content (never invented). */
  moduleWhyWrong?: string | null;
  /** Plain-code 3A explainer output when resolving a wrong answer via explainWrongAnswer. */
  explainer?: ExplanationResult | null;
  /** True only when this item has not already been attempted before. */
  isFirstAttempt?: boolean;
}

const loggedMissingKeys = new Set<string>();

function normalizeModuleText(val: string | null | undefined): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function logMissingExplanationInDev(info: {
  source: string;
  itemId: string;
  field: "whyRight" | "whyWrong";
  prompt: string;
}): void {
  const dedupeKey = `${info.source}:${info.itemId}:${info.field}`;
  logPerfEvent("practice:missingExplanation", `${dedupeKey} (${info.prompt.slice(0, 60)})`);
  if (import.meta.env.DEV && !loggedMissingKeys.has(dedupeKey)) {
    loggedMissingKeys.add(dedupeKey);
    console.warn("[practice-feedback] Missing module explanation:", info);
  }
}

export function clearLoggedMissingExplanationsForTest(): void {
  loggedMissingKeys.clear();
}

/**
 * Resolves instant practice feedback strictly from module content or 3A plain-code explainers.
 * Never fabricates synthetic explanations or leaks generic rule summaries.
 */
export function resolvePracticeFeedback(
  input: ResolvePracticeFeedbackInput,
): PracticeFeedbackResolution {
  const firstAttempt = input.isFirstAttempt ?? true;
  const score: 0 | 100 = input.isCorrect && firstAttempt ? 100 : 0;

  if (!input.isCorrect && input.explainer) {
    const exp = input.explainer;
    return {
      isCorrect: false,
      userAnswer: input.userAnswer,
      correctAnswer: input.correctAnswer,
      whyRight: normalizeModuleText(input.moduleWhyRight) ?? exp.why,
      whyWrong: exp.why,
      why: exp.why,
      tip: exp.tip,
      patternTag: exp.patternTag,
      arWhy: exp.arWhy ?? null,
      ...(exp.arWhySource ? { arWhySource: exp.arWhySource } : {}),
      isFallback: Boolean(exp.isFallback),
      hasModuleWhyRight: !exp.isFallback,
      hasModuleWhyWrong: !exp.isFallback,
      score,
    };
  }

  const rightText = normalizeModuleText(input.moduleWhyRight);
  const wrongText = normalizeModuleText(input.moduleWhyWrong);

  if (!rightText) {
    logMissingExplanationInDev({
      source: input.source,
      itemId: input.itemId,
      field: "whyRight",
      prompt: input.prompt,
    });
  }

  if (!input.isCorrect && !wrongText) {
    logMissingExplanationInDev({
      source: input.source,
      itemId: input.itemId,
      field: "whyWrong",
      prompt: input.prompt,
    });
  }

  return {
    isCorrect: input.isCorrect,
    userAnswer: input.userAnswer,
    correctAnswer: input.correctAnswer,
    whyRight: rightText ?? MISSING_EXPLANATION_TEXT,
    whyWrong: wrongText ?? MISSING_EXPLANATION_TEXT,
    hasModuleWhyRight: rightText !== null,
    hasModuleWhyWrong: wrongText !== null,
    score,
  };
}

/**
 * Preserves Part 3D scoring invariant in practice mode:
 * wrong answers ALWAYS score 0, and prior wrong attempts lock the score at 0.
 */
export function computePracticeItemScore(input: {
  isCorrect: boolean;
  priorWrongAttempt?: boolean;
}): 0 | 100 {
  if (!input.isCorrect || input.priorWrongAttempt) return 0;
  return 100;
}
